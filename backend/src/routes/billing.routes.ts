// backend/src/routes/billing.routes.ts
// Spektr RMM — Asaas Automated Billing & Fiscal Routes
// Supports PIX, Boleto, Credit Card, Payment Links, Recurring Subscriptions & NFS-e
import { FastifyPluginAsync } from 'fastify';
import { randomUUID } from 'crypto';
import {
  db, requireAuth, requireSuperAdmin, validate, insertAudit, getClientIp,
  AsaasSubscribeSchema, AsaasChargeCreateSchema, AsaasPaymentLinkCreateSchema, AsaasNfseCreateSchema,
  toPt,
} from '../lib/context';
import {
  AsaasClient,
  getAsaasConfigFromEnv,
  verifyAsaasWebhookToken,
  mapAsaasEventToBillingAction,
  sanitizeCpfCnpj,
} from '../lib/asaas';
import { emitWebhookEvent } from '../lib/webhooks';

function defaultNextDueDate(daysAhead = 3): string {
  const d = new Date(Date.now() + daysAhead * 86_400_000);
  return d.toISOString().slice(0, 10);
}

function todayISO(): string {
  return new Date().toISOString().slice(0, 10);
}

export const billingRoutes: FastifyPluginAsync = async (app) => {
  async function requireBillingAdmin(req: any, reply: any) {
    await requireAuth(req, reply);
    if (reply.sent) return;
    if (!['superadmin', 'owner', 'admin'].includes(req.user?.role)) {
      return reply.status(403).send({ error: 'Apenas Administradores podem gerenciar faturamento.' });
    }
  }

  async function resolveClientForAsaas(clientId: string, overrideCpfCnpj?: string) {
    const [cRows] = await db.execute(
      `SELECT id, name, cnpj, contact_email, contact_phone FROM clients WHERE id=? LIMIT 1`,
      [clientId]
    ) as any;
    const client = cRows?.[0];
    if (!client) return null;
    const doc = sanitizeCpfCnpj(overrideCpfCnpj || client.cnpj);
    return { ...client, resolvedDoc: doc };
  }

  // ══════════════════════════════════════════════════════════════
  // FOUNDER / SUPERADMIN — CENTRAL FINANCEIRA & FISCAL ASAAS
  // ══════════════════════════════════════════════════════════════
  app.get('/api/admin/billing/overview', { preHandler: requireSuperAdmin }, async () => {
    const cfg = getAsaasConfigFromEnv();
    const [subs, invoices, links, nfse] = await Promise.all([
      db.execute(
        `SELECT s.id, s.client_id, c.name as client_name, s.asaas_subscription_id, s.plan_slug,
                s.billing_type, s.cycle, s.value_brl, s.status, s.next_due_date, s.last_payment_url, s.created_at
         FROM billing_subscriptions s
         LEFT JOIN clients c ON c.id = s.client_id
         ORDER BY s.created_at DESC LIMIT 100`
      ).catch(() => [[]]),
      db.execute(
        `SELECT i.id, i.client_id, c.name as client_name, i.subscription_id, i.asaas_payment_id,
                i.billing_type, i.value_brl, i.status, i.due_date, i.paid_at, i.invoice_url, i.created_at
         FROM billing_invoices i
         LEFT JOIN clients c ON c.id = i.client_id
         ORDER BY i.created_at DESC LIMIT 150`
      ).catch(() => [[]]),
      db.execute(
        `SELECT l.id, l.client_id, c.name as client_name, l.asaas_link_id, l.name, l.description,
                l.billing_type, l.charge_type, l.value_brl, l.url, l.active, l.created_at
         FROM billing_payment_links l
         LEFT JOIN clients c ON c.id = l.client_id
         ORDER BY l.created_at DESC LIMIT 100`
      ).catch(() => [[]]),
      db.execute(
        `SELECT n.id, n.client_id, c.name as client_name, n.asaas_invoice_id, n.asaas_payment_id,
                n.service_description, n.municipal_service_name, n.municipal_service_code, n.value_brl,
                n.effective_date, n.status, n.nfse_number, n.pdf_url, n.xml_url, n.error_message, n.created_at
         FROM billing_nfse n
         LEFT JOIN clients c ON c.id = n.client_id
         ORDER BY n.created_at DESC LIMIT 100`
      ).catch(() => [[]]),
    ]);

    return {
      gateway_configured: Boolean(cfg),
      env: cfg?.env ?? (process.env.ASAAS_ENV === 'production' ? 'production' : 'sandbox'),
      webhook_configured: Boolean(process.env.ASAAS_WEBHOOK_TOKEN?.trim()),
      subscriptions: (subs as any)[0] ?? [],
      invoices: (invoices as any)[0] ?? [],
      payment_links: (links as any)[0] ?? [],
      nfse: (nfse as any)[0] ?? [],
    };
  });

  // Gerar Cobrança Avulsa (PIX / Boleto / Cartão / Escolha do Cliente)
  app.post('/api/admin/billing/charges', { preHandler: requireSuperAdmin }, async (req: any, reply) => {
    const asaasCfg = getAsaasConfigFromEnv();
    if (!asaasCfg) {
      return reply.status(503).send({ error: 'Gateway Asaas não configurado (defina ASAAS_API_KEY no servidor).' });
    }
    const v = validate(AsaasChargeCreateSchema, req.body);
    if ('error' in v) return reply.status(400).send({ error: v.error });

    const client = await resolveClientForAsaas(v.data.client_id, v.data.cpf_cnpj);
    if (!client) return reply.status(404).send({ error: 'Cliente não encontrado.' });
    if (client.resolvedDoc.length < 11) {
      return reply.status(400).send({ error: 'Cliente sem CPF/CNPJ válido. Informe o CPF/CNPJ no formulário ou cadastro do cliente.' });
    }

    const asaas = new AsaasClient(asaasCfg);
    const dueDate = v.data.due_date ?? defaultNextDueDate(5);

    try {
      const customer = await asaas.findOrCreateCustomer({
        name: client.name,
        email: client.contact_email || req.user.email,
        cpfCnpj: client.resolvedDoc,
        phone: client.contact_phone || undefined,
        externalReference: client.id,
      });

      const payment = await asaas.createPayment({
        customer: customer.id,
        billingType: v.data.billing_type,
        value: v.data.value_brl,
        dueDate,
        description: v.data.description,
        externalReference: client.id,
      });

      let pix: { encodedImage: string; payload: string; expirationDate: string } | null = null;
      let boleto: { identificationField: string; nossoNumero?: string; barCode?: string } | null = null;

      if (v.data.billing_type === 'PIX' || v.data.billing_type === 'UNDEFINED') {
        pix = await asaas.getPixQrCode(payment.id).catch(() => null);
      }
      if (v.data.billing_type === 'BOLETO' || v.data.billing_type === 'UNDEFINED') {
        boleto = await asaas.getPaymentIdentificationField(payment.id).catch(() => null);
      }

      const invoiceUrl = payment.invoiceUrl || payment.bankSlipUrl || null;
      const localId = randomUUID();
      await db.execute(
        `INSERT INTO billing_invoices
           (id, client_id, subscription_id, asaas_payment_id, billing_type, value_brl, status, due_date, invoice_url)
         VALUES (?, ?, NULL, ?, ?, ?, 'pending', ?, ?)`,
        [localId, client.id, payment.id, v.data.billing_type, v.data.value_brl, dueDate, invoiceUrl]
      );

      await insertAudit({
        userId: req.user.id,
        clientId: client.id,
        action: 'billing_charge_created',
        resource: payment.id,
        details: { billing_type: v.data.billing_type, value_brl: v.data.value_brl, due_date: dueDate, description: v.data.description },
        ip: getClientIp(req),
      }).catch(() => {});

      return reply.status(201).send({
        ok: true,
        id: localId,
        asaas_payment_id: payment.id,
        status: payment.status,
        due_date: dueDate,
        invoice_url: payment.invoiceUrl ?? null,
        bank_slip_url: payment.bankSlipUrl ?? null,
        pix,
        boleto,
      });
    } catch (err: any) {
      return reply.status(502).send({ error: `Erro Asaas ao gerar cobrança: ${err?.message || 'falha de comunicação'}` });
    }
  });

  // Buscar QR Code PIX e Linha Digitável sob demanda para uma cobrança existente
  app.get('/api/admin/billing/charges/:asaasPaymentId/artifact', { preHandler: requireSuperAdmin }, async (req: any, reply) => {
    const asaasCfg = getAsaasConfigFromEnv();
    if (!asaasCfg) return reply.status(503).send({ error: 'Gateway Asaas não configurado.' });
    const paymentId = String(req.params.asaasPaymentId || '').trim();
    const asaas = new AsaasClient(asaasCfg);
    const [pix, boleto] = await Promise.all([
      asaas.getPixQrCode(paymentId).catch(() => null),
      asaas.getPaymentIdentificationField(paymentId).catch(() => null),
    ]);
    return { asaas_payment_id: paymentId, pix, boleto };
  });

  // Cancelar cobrança pendente/vencida no Asaas
  app.delete('/api/admin/billing/charges/:id', { preHandler: requireSuperAdmin }, async (req: any, reply) => {
    const asaasCfg = getAsaasConfigFromEnv();
    if (!asaasCfg) return reply.status(503).send({ error: 'Gateway Asaas não configurado.' });

    const [rows] = await db.execute(
      `SELECT id, client_id, asaas_payment_id, status FROM billing_invoices WHERE id=? LIMIT 1`,
      [req.params.id]
    ) as any;
    const row = rows?.[0];
    if (!row) return reply.status(404).send({ error: 'Cobrança não encontrada.' });
    if (row.status === 'paid') {
      return reply.status(400).send({ error: 'Cobrança já paga. Use a opção Estornar.' });
    }

    const asaas = new AsaasClient(asaasCfg);
    try {
      await asaas.deletePayment(row.asaas_payment_id);
    } catch (err: any) {
      return reply.status(502).send({ error: `Erro Asaas ao cancelar cobrança: ${err?.message || 'falha'}` });
    }

    await db.execute(`UPDATE billing_invoices SET status='cancelled', updated_at=NOW() WHERE id=?`, [row.id]);
    await insertAudit({
      userId: req.user.id,
      clientId: row.client_id,
      action: 'billing_charge_cancelled',
      resource: row.asaas_payment_id,
      ip: getClientIp(req),
    }).catch(() => {});
    return { ok: true, id: row.id, status: 'cancelled' };
  });

  // Estornar cobrança paga no Asaas
  app.post('/api/admin/billing/charges/:id/refund', { preHandler: requireSuperAdmin }, async (req: any, reply) => {
    const asaasCfg = getAsaasConfigFromEnv();
    if (!asaasCfg) return reply.status(503).send({ error: 'Gateway Asaas não configurado.' });

    const [rows] = await db.execute(
      `SELECT id, client_id, asaas_payment_id, status FROM billing_invoices WHERE id=? LIMIT 1`,
      [req.params.id]
    ) as any;
    const row = rows?.[0];
    if (!row) return reply.status(404).send({ error: 'Cobrança não encontrada.' });

    const asaas = new AsaasClient(asaasCfg);
    try {
      await asaas.refundPayment(row.asaas_payment_id);
    } catch (err: any) {
      return reply.status(502).send({ error: `Erro Asaas ao estornar cobrança: ${err?.message || 'falha'}` });
    }

    await db.execute(`UPDATE billing_invoices SET status='refunded', updated_at=NOW() WHERE id=?`, [row.id]);
    await insertAudit({
      userId: req.user.id,
      clientId: row.client_id,
      action: 'billing_charge_refunded',
      resource: row.asaas_payment_id,
      ip: getClientIp(req),
    }).catch(() => {});
    return { ok: true, id: row.id, status: 'refunded' };
  });

  // Cancelar assinatura específica no Asaas pelo ID local
  app.delete('/api/admin/billing/subscriptions/:id', { preHandler: requireSuperAdmin }, async (req: any, reply) => {
    const asaasCfg = getAsaasConfigFromEnv();
    if (!asaasCfg) return reply.status(503).send({ error: 'Gateway Asaas não configurado.' });

    const [rows] = await db.execute(
      `SELECT id, client_id, asaas_subscription_id FROM billing_subscriptions WHERE id=? LIMIT 1`,
      [req.params.id]
    ) as any;
    const row = rows?.[0];
    if (!row) return reply.status(404).send({ error: 'Assinatura não encontrada.' });

    const asaas = new AsaasClient(asaasCfg);
    try {
      await asaas.cancelSubscription(row.asaas_subscription_id);
    } catch (err: any) {
      return reply.status(502).send({ error: `Erro Asaas ao cancelar assinatura: ${err?.message || 'falha'}` });
    }

    await db.execute(`UPDATE billing_subscriptions SET status='cancelled', updated_at=NOW() WHERE id=?`, [row.id]);
    await insertAudit({
      userId: req.user.id,
      clientId: row.client_id,
      action: 'billing_subscription_cancelled',
      resource: row.asaas_subscription_id,
      ip: getClientIp(req),
    }).catch(() => {});
    return { ok: true, id: row.id, status: 'cancelled' };
  });

  // Desativar / excluir Link de Pagamento no Asaas
  app.delete('/api/admin/billing/payment-links/:id', { preHandler: requireSuperAdmin }, async (req: any, reply) => {
    const asaasCfg = getAsaasConfigFromEnv();
    if (!asaasCfg) return reply.status(503).send({ error: 'Gateway Asaas não configurado.' });

    const [rows] = await db.execute(
      `SELECT id, client_id, asaas_link_id FROM billing_payment_links WHERE id=? LIMIT 1`,
      [req.params.id]
    ) as any;
    const row = rows?.[0];
    if (!row) return reply.status(404).send({ error: 'Link de pagamento não encontrado.' });

    const asaas = new AsaasClient(asaasCfg);
    try {
      await asaas.deletePaymentLink(row.asaas_link_id);
    } catch (err: any) {
      return reply.status(502).send({ error: `Erro Asaas ao desativar link: ${err?.message || 'falha'}` });
    }

    await db.execute(`UPDATE billing_payment_links SET active=0 WHERE id=?`, [row.id]);
    await insertAudit({
      userId: req.user.id,
      clientId: row.client_id || 'system',
      action: 'billing_payment_link_deleted',
      resource: row.asaas_link_id,
      ip: getClientIp(req),
    }).catch(() => {});
    return { ok: true, id: row.id, active: false };
  });

  // Gerar Link de Pagamento (checkout Asaas compartilhável)
  app.post('/api/admin/billing/payment-links', { preHandler: requireSuperAdmin }, async (req: any, reply) => {
    const asaasCfg = getAsaasConfigFromEnv();
    if (!asaasCfg) return reply.status(503).send({ error: 'Gateway Asaas não configurado.' });
    const v = validate(AsaasPaymentLinkCreateSchema, req.body);
    if ('error' in v) return reply.status(400).send({ error: v.error });

    const asaas = new AsaasClient(asaasCfg);
    try {
      const link = await asaas.createPaymentLink({
        name: v.data.name,
        description: v.data.description,
        value: v.data.value_brl,
        billingType: v.data.billing_type,
        chargeType: v.data.charge_type,
        subscriptionCycle: v.data.cycle,
        dueDateLimitDays: v.data.due_date_limit_days,
      });

      const localId = randomUUID();
      await db.execute(
        `INSERT INTO billing_payment_links
           (id, client_id, asaas_link_id, name, description, billing_type, charge_type, value_brl, url, active)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
        [
          localId, v.data.client_id || null, link.id, v.data.name,
          v.data.description || null, v.data.billing_type, v.data.charge_type,
          v.data.value_brl, link.url,
        ]
      );

      await insertAudit({
        userId: req.user.id,
        clientId: v.data.client_id || 'system',
        action: 'billing_payment_link_created',
        resource: link.id,
        details: { name: v.data.name, value_brl: v.data.value_brl, url: link.url },
        ip: getClientIp(req),
      }).catch(() => {});

      return reply.status(201).send({
        ok: true,
        id: localId,
        asaas_link_id: link.id,
        url: link.url,
        name: link.name,
      });
    } catch (err: any) {
      return reply.status(502).send({ error: `Erro Asaas ao criar link de pagamento: ${err?.message || 'falha'}` });
    }
  });

  // Emitir / Agendar Nota Fiscal de Serviço Eletrônica (NFS-e)
  app.post('/api/admin/billing/nfse', { preHandler: requireSuperAdmin }, async (req: any, reply) => {
    const asaasCfg = getAsaasConfigFromEnv();
    if (!asaasCfg) return reply.status(503).send({ error: 'Gateway Asaas não configurado.' });
    const v = validate(AsaasNfseCreateSchema, req.body);
    if ('error' in v) return reply.status(400).send({ error: v.error });

    const client = await resolveClientForAsaas(v.data.client_id, v.data.cpf_cnpj);
    if (!client) return reply.status(404).send({ error: 'Cliente não encontrado.' });

    const asaas = new AsaasClient(asaasCfg);
    const effectiveDate = v.data.effective_date ?? todayISO();

    try {
      let customerId: string | undefined;
      if (!v.data.asaas_payment_id) {
        if (client.resolvedDoc.length < 11) {
          return reply.status(400).send({ error: 'Informe CPF/CNPJ válido do cliente para emissão avulsa de NFS-e.' });
        }
        const customer = await asaas.findOrCreateCustomer({
          name: client.name,
          email: client.contact_email || req.user.email,
          cpfCnpj: client.resolvedDoc,
          phone: client.contact_phone || undefined,
          externalReference: client.id,
        });
        customerId = customer.id;
      }

      let nfse = await asaas.scheduleInvoice({
        payment: v.data.asaas_payment_id || undefined,
        customer: customerId,
        serviceDescription: v.data.service_description,
        observations: v.data.observations,
        value: v.data.value_brl,
        effectiveDate,
        municipalServiceCode: v.data.municipal_service_code,
        municipalServiceName: v.data.municipal_service_name,
        taxes: {
          retainIss: v.data.retain_iss,
          iss: v.data.iss_pct,
          cofins: 0,
          csll: 0,
          inss: 0,
          ir: 0,
          pis: 0,
        },
      });

      if (v.data.emit_now && nfse.status === 'SCHEDULED') {
        nfse = await asaas.authorizeInvoice(nfse.id).catch(() => nfse);
      }

      const localId = randomUUID();
      await db.execute(
        `INSERT INTO billing_nfse
           (id, client_id, asaas_invoice_id, asaas_payment_id, service_description, municipal_service_name,
            municipal_service_code, value_brl, effective_date, status, nfse_number, pdf_url, xml_url, error_message)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          localId, client.id, nfse.id, v.data.asaas_payment_id || null,
          v.data.service_description, v.data.municipal_service_name,
          v.data.municipal_service_code || null, v.data.value_brl, effectiveDate,
          nfse.status || 'SCHEDULED', nfse.number || null, nfse.pdfUrl || null,
          nfse.xmlUrl || null, nfse.statusDescription || null,
        ]
      );

      await insertAudit({
        userId: req.user.id,
        clientId: client.id,
        action: 'billing_nfse_created',
        resource: nfse.id,
        details: { value_brl: v.data.value_brl, status: nfse.status, asaas_payment_id: v.data.asaas_payment_id || null },
        ip: getClientIp(req),
      }).catch(() => {});

      return reply.status(201).send({
        ok: true,
        id: localId,
        asaas_invoice_id: nfse.id,
        status: nfse.status,
        nfse_number: nfse.number ?? null,
        pdf_url: nfse.pdfUrl ?? null,
        xml_url: nfse.xmlUrl ?? null,
      });
    } catch (err: any) {
      return reply.status(502).send({ error: `Erro Asaas ao emitir NFS-e: ${err?.message || 'verifique dados fiscais no painel Asaas'}` });
    }
  });

  app.post('/api/admin/billing/nfse/:id/sync', { preHandler: requireSuperAdmin }, async (req: any, reply) => {
    const asaasCfg = getAsaasConfigFromEnv();
    if (!asaasCfg) return reply.status(503).send({ error: 'Gateway Asaas não configurado.' });

    const [rows] = await db.execute(`SELECT id, asaas_invoice_id FROM billing_nfse WHERE id=? LIMIT 1`, [req.params.id]) as any;
    const row = rows?.[0];
    if (!row) return reply.status(404).send({ error: 'NFS-e não encontrada.' });

    const asaas = new AsaasClient(asaasCfg);
    const live = await asaas.getInvoice(row.asaas_invoice_id);
    await db.execute(
      `UPDATE billing_nfse
       SET status=?, nfse_number=COALESCE(?, nfse_number), pdf_url=COALESCE(?, pdf_url),
           xml_url=COALESCE(?, xml_url), error_message=?, updated_at=NOW()
       WHERE id=?`,
      [live.status, live.number ?? null, live.pdfUrl ?? null, live.xmlUrl ?? null, live.statusDescription ?? null, row.id]
    );
    return { ok: true, status: live.status, nfse_number: live.number ?? null, pdf_url: live.pdfUrl ?? null, xml_url: live.xmlUrl ?? null };
  });

  app.post('/api/admin/billing/nfse/:id/cancel', { preHandler: requireSuperAdmin }, async (req: any, reply) => {
    const asaasCfg = getAsaasConfigFromEnv();
    if (!asaasCfg) return reply.status(503).send({ error: 'Gateway Asaas não configurado.' });

    const [rows] = await db.execute(`SELECT id, client_id, asaas_invoice_id FROM billing_nfse WHERE id=? LIMIT 1`, [req.params.id]) as any;
    const row = rows?.[0];
    if (!row) return reply.status(404).send({ error: 'NFS-e não encontrada.' });

    const asaas = new AsaasClient(asaasCfg);
    const res = await asaas.cancelInvoice(row.asaas_invoice_id);
    await db.execute(`UPDATE billing_nfse SET status=?, updated_at=NOW() WHERE id=?`, [res.status || 'CANCELED', row.id]);
    await insertAudit({
      userId: req.user.id,
      clientId: row.client_id,
      action: 'billing_nfse_cancelled',
      resource: row.asaas_invoice_id,
      ip: getClientIp(req),
    }).catch(() => {});
    return { ok: true, status: res.status || 'CANCELED' };
  });

  // ══════════════════════════════════════════════════════════════
  // ASSINATURA POR TENANT & WEBHOOK ASAAS
  // ══════════════════════════════════════════════════════════════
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

    const client = await resolveClientForAsaas(targetClientId, v.data.cpf_cnpj);
    if (!client) return reply.status(404).send({ error: 'Organização não encontrada' });

    const asaas = new AsaasClient(asaasCfg);
    const nextDueDate = v.data.next_due_date ?? defaultNextDueDate();

    try {
      const customer = await asaas.findOrCreateCustomer({
        name: client.name,
        email: client.contact_email || req.user.email,
        cpfCnpj: client.resolvedDoc,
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
      let bankSlipUrl: string | null = null;
      let pixQr: { encodedImage: string; payload: string; expirationDate: string } | null = null;
      let boleto: { identificationField: string; nossoNumero?: string; barCode?: string } | null = null;
      let firstPaymentId: string | null = null;

      const payments = await asaas.listSubscriptionPayments(sub.id).catch(() => ({ data: [] }));
      const first = payments.data?.[0];
      if (first) {
        firstPaymentId = first.id;
        paymentUrl = first.invoiceUrl || first.bankSlipUrl || null;
        bankSlipUrl = first.bankSlipUrl || null;
        if (v.data.billing_type === 'PIX') {
          pixQr = await asaas.getPixQrCode(first.id).catch(() => null);
        } else if (v.data.billing_type === 'BOLETO') {
          boleto = await asaas.getPaymentIdentificationField(first.id).catch(() => null);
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
        bank_slip_url: bankSlipUrl,
        pix: pixQr,
        boleto,
      });
    } catch (err: any) {
      return reply.status(502).send({ error: `Erro na API Asaas: ${err?.message || 'falha de comunicação'}` });
    }
  });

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

  // Webhook Asaas (autenticado por asaas-access-token em tempo constante)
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
    const invoiceObj = body.invoice ?? {};
    const action = mapAsaasEventToBillingAction(event);

    if (action === 'ignore') {
      return { ok: true, ignored: event };
    }

    // Atualizações automáticas de NFS-e (PDF, XML, Número, Status)
    if (action === 'nfse_updated' && invoiceObj?.id) {
      await db.execute(
        `UPDATE billing_nfse
         SET status=?, nfse_number=COALESCE(?, nfse_number), pdf_url=COALESCE(?, pdf_url),
             xml_url=COALESCE(?, xml_url), error_message=?, updated_at=NOW()
         WHERE asaas_invoice_id=?`,
        [
          invoiceObj.status || event.replace('INVOICE_', ''),
          invoiceObj.number ?? null,
          invoiceObj.pdfUrl ?? null,
          invoiceObj.xmlUrl ?? null,
          invoiceObj.statusDescription ?? null,
          String(invoiceObj.id),
        ]
      ).catch(() => {});
      return { ok: true, action };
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
    } else if (action === 'cancel_invoice' && asaasPayId) {
      await db.execute(
        `UPDATE billing_invoices SET status='cancelled', updated_at=NOW() WHERE asaas_payment_id=?`,
        [asaasPayId]
      );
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
