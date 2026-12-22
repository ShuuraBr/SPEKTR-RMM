// backend/src/routes/webhooks.routes.ts
// Spektr RMM — Notification Webhooks (WhatsApp/Teams/Slack/Generic) & Self-Healing Rules
import { FastifyPluginAsync } from 'fastify';
import { randomUUID } from 'crypto';
import {
  db, requireAuth, validate,
  WebhookCreateSchema, SelfHealingRuleCreateSchema,
} from '../lib/context';
import { deliverSingleWebhook, isSafeWebhookUrl } from '../lib/webhooks';
import { invalidateSelfHealingCache } from '../lib/self-healing';

export const webhooksRoutes: FastifyPluginAsync = async (app) => {
  async function requireAdmin(req: any, reply: any) {
    await requireAuth(req, reply);
    if (reply.sent) return;
    if (!['superadmin', 'owner', 'admin'].includes(req.user?.role)) {
      return reply.status(403).send({ error: 'Apenas Administradores podem gerenciar webhooks e regras de auto-remediação.' });
    }
  }

  // ── Webhooks ─────────────────────────────────────────────────
  app.get('/api/webhooks', { preHandler: requireAuth }, async (req: any) => {
    const cid = req.user.role === 'superadmin' ? null : req.user.client_id;
    const [rows] = await db.execute(
      `SELECT id, client_id, name, channel, webhook_url, whatsapp_target,
              CASE WHEN secret_header IS NOT NULL AND secret_header != '' THEN 1 ELSE 0 END as has_secret,
              events, enabled, last_status_code, last_error, last_triggered_at, created_at
       FROM notification_webhooks
       ${cid ? 'WHERE client_id=?' : ''}
       ORDER BY created_at DESC`,
      cid ? [cid] : []
    ) as any;
    return (rows ?? []).map((r: any) => ({
      ...r,
      events: typeof r.events === 'string' ? JSON.parse(r.events) : r.events,
    }));
  });

  app.post('/api/webhooks', { preHandler: requireAdmin }, async (req: any, reply) => {
    const v = validate(WebhookCreateSchema, req.body);
    if ('error' in v) return reply.status(400).send({ error: v.error });
    const { name, channel, webhook_url, secret_header, whatsapp_target, events } = v.data;

    if (!isSafeWebhookUrl(webhook_url)) {
      return reply.status(400).send({ error: 'URL de webhook bloqueada por política anti-SSRF (use um endereço HTTPS público).' });
    }

    const id = randomUUID();
    const cid = req.user.client_id ?? 'default';
    await db.execute(
      `INSERT INTO notification_webhooks (id, client_id, name, channel, webhook_url, secret_header, whatsapp_target, events)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, cid, name, channel, webhook_url, secret_header ?? null, whatsapp_target ?? null, JSON.stringify(events)]
    );
    return { id };
  });

  app.patch('/api/webhooks/:id/toggle', { preHandler: requireAdmin }, async (req: any, reply) => {
    const cid = req.user.role === 'superadmin' ? null : req.user.client_id;
    const [res] = await db.execute(
      `UPDATE notification_webhooks SET enabled = NOT enabled WHERE id=? ${cid ? 'AND client_id=?' : ''}`,
      cid ? [req.params.id, cid] : [req.params.id]
    ) as any;
    if (res.affectedRows === 0) return reply.status(404).send({ error: 'Webhook não encontrado' });
    return { ok: true };
  });

  app.delete('/api/webhooks/:id', { preHandler: requireAdmin }, async (req: any, reply) => {
    const cid = req.user.role === 'superadmin' ? null : req.user.client_id;
    const [res] = await db.execute(
      `DELETE FROM notification_webhooks WHERE id=? ${cid ? 'AND client_id=?' : ''}`,
      cid ? [req.params.id, cid] : [req.params.id]
    ) as any;
    if (res.affectedRows === 0) return reply.status(404).send({ error: 'Webhook não encontrado' });
    return { ok: true };
  });

  app.post('/api/webhooks/:id/test', { preHandler: requireAdmin }, async (req: any, reply) => {
    const cid = req.user.role === 'superadmin' ? null : req.user.client_id;
    const [rows] = await db.execute(
      `SELECT id, channel, webhook_url, secret_header, whatsapp_target FROM notification_webhooks WHERE id=? ${cid ? 'AND client_id=?' : ''}`,
      cid ? [req.params.id, cid] : [req.params.id]
    ) as any;
    const hook = rows?.[0];
    if (!hook) return reply.status(404).send({ error: 'Webhook não encontrado' });

    const result = await deliverSingleWebhook(hook, {
      clientId: cid,
      event: 'test',
      severity: 'info',
      title: 'Teste de Integração Spektr RMM',
      message: 'Conexão validada com sucesso! Alertas em tempo real estão ativos neste canal.',
      hostname: 'SPEKTR-TEST-NODE',
    }, { maxAttempts: 1 });
    return result;
  });

  app.get('/api/webhooks/:id/deliveries', { preHandler: requireAuth }, async (req: any, reply) => {
    const cid = req.user.role === 'superadmin' ? null : req.user.client_id;
    const [hooks] = await db.execute(
      `SELECT id FROM notification_webhooks WHERE id=? ${cid ? 'AND client_id=?' : ''}`,
      cid ? [req.params.id, cid] : [req.params.id]
    ) as any;
    if (!hooks?.length) return reply.status(404).send({ error: 'Webhook não encontrado' });

    const [rows] = await db.execute(
      `SELECT id, webhook_id, event, status, attempts, http_status, error_message, delivered_at, created_at
       FROM webhook_deliveries
       WHERE webhook_id=?
       ORDER BY created_at DESC
       LIMIT 50`,
      [req.params.id]
    ) as any;
    return rows ?? [];
  });

  app.post('/api/webhooks/deliveries/:deliveryId/replay', { preHandler: requireAdmin }, async (req: any, reply) => {
    const cid = req.user.role === 'superadmin' ? null : req.user.client_id;
    const [rows] = await db.execute(
      `SELECT d.id, d.webhook_id, d.client_id, d.payload_json,
              w.channel, w.webhook_url, w.secret_header, w.whatsapp_target
       FROM webhook_deliveries d
       INNER JOIN notification_webhooks w ON w.id = d.webhook_id
       WHERE d.id=? ${cid ? 'AND w.client_id=?' : ''}`,
      cid ? [req.params.deliveryId, cid] : [req.params.deliveryId]
    ) as any;
    const row = rows?.[0];
    if (!row) return reply.status(404).send({ error: 'Entrega não encontrada' });

    let payload: any;
    try {
      payload = typeof row.payload_json === 'string' ? JSON.parse(row.payload_json) : row.payload_json;
    } catch {
      return reply.status(400).send({ error: 'Payload original indisponível para reenvio' });
    }
    if (!payload?.event || !payload?.title) {
      return reply.status(400).send({ error: 'Payload original incompleto' });
    }

    const result = await deliverSingleWebhook(
      {
        id: row.webhook_id,
        channel: row.channel,
        webhook_url: row.webhook_url,
        secret_header: row.secret_header,
        whatsapp_target: row.whatsapp_target,
      },
      payload
    );
    return { replayed_from: row.id, ...result };
  });

  // ── Self-Healing (Auto-Remediação Condicional) ───────────────
  app.get('/api/self-healing/rules', { preHandler: requireAuth }, async (req: any) => {
    const cid = req.user.role === 'superadmin' ? null : req.user.client_id;
    const [rows] = await db.execute(
      `SELECT r.*, m.hostname as target_hostname
       FROM self_healing_rules r
       LEFT JOIN machines m ON m.id = r.target_machine_id
       ${cid ? 'WHERE r.client_id=?' : ''}
       ORDER BY r.created_at DESC`,
      cid ? [cid] : []
    ) as any;
    return rows;
  });

  app.post('/api/self-healing/rules', { preHandler: requireAdmin }, async (req: any, reply) => {
    const v = validate(SelfHealingRuleCreateSchema, req.body);
    if ('error' in v) return reply.status(400).send({ error: v.error });
    const {
      name, metric, threshold, action_type, action_target,
      target_machine_id, cooldown_minutes, notify_on_trigger,
    } = v.data;

    const cid = req.user.client_id ?? 'default';
    if (target_machine_id && req.user.role !== 'superadmin') {
      const [m] = await db.execute(`SELECT id FROM machines WHERE id=? AND client_id=?`, [target_machine_id, cid]) as any;
      if (!m?.length) return reply.status(403).send({ error: 'Máquina não pertence à sua organização' });
    }

    const id = randomUUID();
    await db.execute(
      `INSERT INTO self_healing_rules
         (id, client_id, name, metric, threshold, action_type, action_target, target_machine_id, cooldown_minutes, notify_on_trigger)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id, cid, name, metric, threshold, action_type,
        action_target?.trim() || null,
        target_machine_id?.trim() || null,
        cooldown_minutes ?? 30,
        notify_on_trigger ? 1 : 0,
      ]
    );
    invalidateSelfHealingCache();
    return { id };
  });

  app.patch('/api/self-healing/rules/:id/toggle', { preHandler: requireAdmin }, async (req: any, reply) => {
    const cid = req.user.role === 'superadmin' ? null : req.user.client_id;
    const [res] = await db.execute(
      `UPDATE self_healing_rules SET enabled = NOT enabled WHERE id=? ${cid ? 'AND client_id=?' : ''}`,
      cid ? [req.params.id, cid] : [req.params.id]
    ) as any;
    if (res.affectedRows === 0) return reply.status(404).send({ error: 'Regra não encontrada' });
    invalidateSelfHealingCache();
    return { ok: true };
  });

  app.delete('/api/self-healing/rules/:id', { preHandler: requireAdmin }, async (req: any, reply) => {
    const cid = req.user.role === 'superadmin' ? null : req.user.client_id;
    const [res] = await db.execute(
      `DELETE FROM self_healing_rules WHERE id=? ${cid ? 'AND client_id=?' : ''}`,
      cid ? [req.params.id, cid] : [req.params.id]
    ) as any;
    if (res.affectedRows === 0) return reply.status(404).send({ error: 'Regra não encontrada' });
    invalidateSelfHealingCache();
    return { ok: true };
  });

  app.get('/api/self-healing/logs', { preHandler: requireAuth }, async (req: any) => {
    const cid = req.user.role === 'superadmin' ? null : req.user.client_id;
    const [rows] = await db.execute(
      `SELECT l.*, m.hostname, r.name as rule_name
       FROM self_healing_logs l
       LEFT JOIN machines m ON m.id = l.machine_id
       LEFT JOIN self_healing_rules r ON r.id = l.rule_id
       ${cid ? 'WHERE l.client_id=?' : ''}
       ORDER BY l.created_at DESC
       LIMIT 100`,
      cid ? [cid] : []
    ) as any;
    return rows;
  });
};
