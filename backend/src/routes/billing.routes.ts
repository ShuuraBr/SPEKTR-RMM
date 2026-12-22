// backend/src/routes/billing.routes.ts
// Spektr RMM — Asaas Automated Billing Routes (PIX Recorrente, Boleto & Cartão BR)
import { FastifyPluginAsync } from 'fastify';
import { randomUUID } from 'crypto';
import {
  db, requireAuth, validate, insertAudit, getClientIp,
  AsaasSubscribeSchema, toPt,
} from '../lib/context';
import {
  AsaasClient,
  getAsaasConfigFromEnv,
  verifyAsaasWebhookToken,
  mapAsaasEventToBillingAction,
} from '../lib/asaas';
import { emitWebhookEvent } from '../lib/webhooks';

function defaultNextDueDate(): string {
  const d = new Date(Date.now() + 3 * 86_400_000);
  return d.toISOString().slice(0, 10);
}

export const billingRoutes: FastifyPluginAsync = async (app) => {
  async function requireBillingAdmin(req: any, reply: any) {
    await requireAuth(req, reply);
    if (reply.sent) return;
    if (!['superadmin', 'owner', 'admin'].includes(req.user?.role)) {
      return reply.status(403).send({ error: 'Apenas Administradores podem gerenciar faturamento.' });
    }
  }

  // ── Consultar assinatura e faturas do tenant ─────────────────
  app.get('/api/billing/subscription', { preHandler: requireBillingAdmin }, async (req: any, reply) => {
    const targetClientId =
      req.user.role === 'superadmin' && req.query?.client_id
        ? String(req.query.client_id)
        : req.user.client_id;
    if (!targetClientId) return reply.status(400).send({ error: 'client_id obrigatório' });

    const [subs] = await db.execute(
      `SELECT id, client_id, gateway, asaas_customer_id, asaas_subscription_id, plan_slug,
              billing_type, cycle, value_brl, status, next_due_date, last_payment_url, created_at, updated_at
       FROM billing_subscriptions
       WHERE client_id=?
       ORDER BY created_at DESC LIMIT 1`,
      [targetClientId]
    ) as any;

    const [invoices] = await db.execute(
      `SELECT id, subscription_id, asaas_payment_id, billing_type, value_brl, status,
              due_date, paid_at, invoice_url, created_at
       FROM billing_invoices
       WHERE client_id=?
       ORDER BY created_at DESC LIMIT 24`,
      [targetClientId]
    ) as any;

    return {
      gateway_configured: Boolean(getAsaasConfigFromEnv()),
      subscription: subs?.[0] ?? null,
      invoices: invoices ?? [],
    };
  });

  // ── Criar assinatura recorrente no Asaas (PIX / Boleto / Cartão) ──
  app.post('/api/billing/asaas/subscribe', { preHandler: requireBillingAdmin }, async (req: any, reply) => {
    const asaasCfg = getAsaasConfigFromEnv();
    if (!asaasCfg) {
      return reply.status(503).send({ error: 'Gateway Asaas não configurado (defina ASAAS_API_KEY no servidor).' });
    }

    const v = validate(AsaasSubscribeSchema, req.body);
    if ('error' in v) return reply.status(400).send({ error: v.error });

    const targetClientId =
      req.user.role === 'superadmin' && v.data.client_id
        ? v.data.client_id
        : req.user.client_id;
    if (!targetClientId) return reply.status(400).send({ error: 'Organização (client_id) obrigatória.' });

    const [cRows] = await db.execute(
      `SELECT id, name, contact_email, contact_phone FROM clients WHERE id=? LIMIT 1`,
      [targetClientId]
    ) as any;
    const client = cRows?.[0];
    if (!client) return reply.status(404).send({ error: 'Organização não encontrada' });

    const asaas = new AsaasClient(asaasCfg);
    const nextDueDate = v.data.next_due_date ?? defaultNextDueDate();

    try {
      const customer = await asaas.createCustomer({
        name: client.name,
        email: client.contact_email || req.user.email,
        cpfCnpj: v.data.cpf_cnpj,
        phone: client.contact_phone || undefined,
        externalReference: targetClientId,
      });

      const sub = await asaas.createSubscription({
        customer: customer.id,
        billingType: v.data.billing_type,
        value: v.data.value_brl,
        nextDueDate,
        cycle: v.data.cycle,
        description: `Spektr RMM — Plano ${v.data.plan_slug} (${client.name})`,
        externalReference: targetClientId,
      });

      let paymentUrl: string | null = null;
      let pixQr: { encodedImage: string; payload: string; expirationDate: string } | null = null;
      let firstPaymentId: string | null = null;

      const payments = await asaas.listSubscriptionPayments(sub.id).catch(() => ({ data: [] }));
      const first = payments.data?.[0];
      if (first) {
        firstPaymentId = first.id;
        paymentUrl = first.invoiceUrl || first.bankSlipUrl || null;
        if (v.data.billing_type === 'PIX') {
          pixQr = await asaas.getPixQrCode(first.id).catch(() => null);
        }
      }

      const localSubId = randomUUID();
      await db.execute(
        `INSERT INTO billing_subscriptions
           (id, client_id, gateway, asaas_customer_id, asaas_subscription_id, plan_slug,
            billing_type, cycle, value_brl, status, next_due_date, last_payment_url)
         VALUES (?, ?, 'asaas', ?, ?, ?, ?, ?, ?, 'pending', ?, ?)`,
        [
          localSubId, targetClientId, customer.id, sub.id, v.data.plan_slug,
          v.data.billing_type, v.data.cycle, v.data.value_brl, nextDueDate, paymentUrl,
        ]
      );

      if (firstPaymentId) {
        await db.execute(
          `INSERT IGNORE INTO billing_invoices
             (id, client_id, subscription_id, asaas_payment_id, billing_type, value_brl, status, due_date, invoice_url)
           VALUES (?, ?, ?, ?, ?, ?, 'pending', ?, ?)`,
          [
            randomUUID(), targetClientId, localSubId, firstPaymentId,
            v.data.billing_type, v.data.value_brl, nextDueDate, paymentUrl,
          ]
        ).catch(() => {});
      }

      await insertAudit({
        userId: req.user.id,
        clientId: targetClientId,
        action: 'billing_subscription_created',
        resource: sub.id,
        details: { plan: v.data.plan_slug, billing_type: v.data.billing_type, value_brl: v.data.value_brl },
        ip: getClientIp(req),
      }).catch(() => {});

      return reply.status(201).send({
        ok: true,
        id: localSubId,
        asaas_subscription_id: sub.id,
        status: 'pending',
        next_due_date: nextDueDate,
        payment_url: paymentUrl,
        pix: pixQr,
      });
    } catch (err: any) {
      return reply.status(502).send({ error: `Erro na API Asaas: ${err?.message || 'falha de comunicação'}` });
    }
  });

  // ── Cancelar assinatura no Asaas ─────────────────────────────
  app.post('/api/billing/asaas/cancel', { preHandler: requireBillingAdmin }, async (req: any, reply) => {
    const asaasCfg = getAsaasConfigFromEnv();
    if (!asaasCfg) return reply.status(503).send({ error: 'Gateway Asaas não configurado.' });

    const targetClientId =
      req.user.role === 'superadmin' && (req.body as any)?.client_id
        ? String((req.body as any).client_id)
        : req.user.client_id;
    if (!targetClientId) return reply.status(400).send({ error: 'client_id obrigatório' });

    const [subs] = await db.execute(
      `SELECT id, asaas_subscription_id FROM billing_subscriptions
       WHERE client_id=? AND status IN ('pending','active','overdue')
       ORDER BY created_at DESC LIMIT 1`,
      [targetClientId]
    ) as any;
    const sub = subs?.[0];
    if (!sub) return reply.status(404).send({ error: 'Nenhuma assinatura ativa encontrada' });

    const asaas = new AsaasClient(asaasCfg);
    await asaas.cancelSubscription(sub.asaas_subscription_id);
    await db.execute(`UPDATE billing_subscriptions SET status='cancelled', updated_at=NOW() WHERE id=?`, [sub.id]);

    await insertAudit({
      userId: req.user.id,
      clientId: targetClientId,
      action: 'billing_subscription_cancelled',
      resource: sub.asaas_subscription_id,
      ip: getClientIp(req),
    }).catch(() => {});

    return { ok: true, cancelled: sub.asaas_subscription_id };
  });

  // ── Webhook Asaas (autenticado por asaas-access-token em tempo constante) ──
  app.post('/api/billing/asaas/webhook', {
    config: { rateLimit: { max: 120, timeWindow: '1 minute' } },
  }, async (req: any, reply) => {
    const expectedToken = process.env.ASAAS_WEBHOOK_TOKEN?.trim();
    const receivedToken = String(req.headers['asaas-access-token'] ?? '').trim();
    if (!verifyAsaasWebhookToken(receivedToken, expectedToken)) {
      return reply.status(401).send({ error: 'Token de webhook Asaas inválido' });
    }

    const body = (req.body ?? {}) as Record<string, any>;
    const event = String(body.event ?? '');
    const payment = body.payment ?? {};
    const subscriptionObj = body.subscription ?? {};
    const action = mapAsaasEventToBillingAction(event);

    if (action === 'ignore') {
      return { ok: true, ignored: event };
    }

    const asaasSubId = String(payment.subscription || subscriptionObj.id || '').trim();
    const asaasPayId = String(payment.id || '').trim();
    let clientId = String(payment.externalReference || subscriptionObj.externalReference || '').trim();
    let localSub: any = null;

    if (asaasSubId) {
      const [sRows] = await db.execute(
        `SELECT id, client_id, plan_slug, value_brl FROM billing_subscriptions WHERE asaas_subscription_id=? LIMIT 1`,
        [asaasSubId]
      ) as any;
      localSub = sRows?.[0] ?? null;
      if (localSub?.client_id) clientId = localSub.client_id;
    }

    if (!clientId) {
      return { ok: true, unmatched: true };
    }

    const val = Number(payment.value ?? localSub?.value_brl ?? 0);
    const dueDate = payment.dueDate ? String(payment.dueDate).slice(0, 10) : null;
    const invoiceUrl = payment.invoiceUrl || payment.bankSlipUrl || null;
    const billingType = String(payment.billingType || 'PIX');

    if (action === 'activate_and_mark_paid') {
      if (asaasPayId) {
        await db.execute(
          `INSERT INTO billing_invoices
             (id, client_id, subscription_id, asaas_payment_id, billing_type, value_brl, status, due_date, paid_at, invoice_url)
           VALUES (?, ?, ?, ?, ?, ?, 'paid', ?, NOW(), ?)
           ON DUPLICATE KEY UPDATE status='paid', paid_at=NOW(), invoice_url=COALESCE(VALUES(invoice_url), invoice_url), updated_at=NOW()`,
          [randomUUID(), clientId, localSub?.id ?? null, asaasPayId, billingType, val, dueDate, invoiceUrl]
        );
      }
      if (localSub) {
        await db.execute(
          `UPDATE billing_subscriptions SET status='active', last_payment_url=COALESCE(?, last_payment_url), updated_at=NOW() WHERE id=?`,
          [invoiceUrl, localSub.id]
        );
        await db.execute(
          `UPDATE clients SET is_active=1, plan=?, monthly_value=?, updated_at=NOW() WHERE id=?`,
          [toPt(localSub.plan_slug), val || localSub.value_brl, clientId]
        );
      } else {
        await db.execute(`UPDATE clients SET is_active=1, updated_at=NOW() WHERE id=?`, [clientId]);
      }

      await insertAudit({
        userId: 'asaas-webhook',
        clientId,
        action: 'billing_payment_confirmed',
        resource: asaasPayId || asaasSubId,
        details: { event, value_brl: val, billing_type: billingType },
        ip: getClientIp(req),
      }).catch(() => {});
    } else if (action === 'mark_overdue') {
      if (asaasPayId) {
        await db.execute(
          `INSERT INTO billing_invoices
             (id, client_id, subscription_id, asaas_payment_id, billing_type, value_brl, status, due_date, invoice_url)
           VALUES (?, ?, ?, ?, ?, ?, 'overdue', ?, ?)
           ON DUPLICATE KEY UPDATE status='overdue', updated_at=NOW()`,
          [randomUUID(), clientId, localSub?.id ?? null, asaasPayId, billingType, val, dueDate, invoiceUrl]
        );
      }
      if (localSub) {
        await db.execute(`UPDATE billing_subscriptions SET status='overdue', updated_at=NOW() WHERE id=?`, [localSub.id]);
      }
      if (process.env.ASAAS_AUTO_SUSPEND_OVERDUE === 'true') {
        await db.execute(`UPDATE clients SET is_active=0, updated_at=NOW() WHERE id=?`, [clientId]);
      }
      await emitWebhookEvent({
        clientId,
        event: 'resilience_event',
        severity: 'warning',
        title: '💳 Fatura Spektr em Atraso (Asaas)',
        message: `Cobrança ${asaasPayId || asaasSubId} no valor de R$ ${val.toFixed(2)} encontra-se vencida.`,
        metadata: { asaas_payment_id: asaasPayId, event, invoice_url: invoiceUrl },
      });
    } else if (action === 'void_invoice' && asaasPayId) {
      await db.execute(
        `UPDATE billing_invoices SET status='refunded', updated_at=NOW() WHERE asaas_payment_id=?`,
        [asaasPayId]
      );
    } else if (action === 'cancel_subscription' && localSub) {
      await db.execute(`UPDATE billing_subscriptions SET status='cancelled', updated_at=NOW() WHERE id=?`, [localSub.id]);
    } else if (action === 'record_pending' && asaasPayId) {
      await db.execute(
        `INSERT IGNORE INTO billing_invoices
           (id, client_id, subscription_id, asaas_payment_id, billing_type, value_brl, status, due_date, invoice_url)
         VALUES (?, ?, ?, ?, ?, ?, 'pending', ?, ?)`,
        [randomUUID(), clientId, localSub?.id ?? null, asaasPayId, billingType, val, dueDate, invoiceUrl]
      );
    }

    return { ok: true, action };
  });
};
