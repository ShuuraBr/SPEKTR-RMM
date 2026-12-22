// backend/src/routes/tickets.routes.ts
// Spektr RMM — Help Desk Integrado (Chamados abertos pelo Tray Icon do colaborador + gestão 1-clique RDP)
import { FastifyPluginAsync } from 'fastify';
import { randomUUID } from 'crypto';
import {
  db,
  requireAuth,
  insertAudit,
  validate,
  TicketAgentCreateSchema,
  TicketCreateSchema,
  TicketUpdateSchema,
} from '../lib/context';
import { emitWebhookEvent } from '../lib/webhooks';

function generateTicketNumber(): string {
  const now = new Date();
  const ym = `${now.getFullYear().toString().slice(-2)}${String(now.getMonth() + 1).padStart(2, '0')}`;
  const rnd = Math.floor(1000 + Math.random() * 9000);
  return `TKT-${ym}-${rnd}`;
}

export const ticketsRoutes: FastifyPluginAsync = async (app) => {
  // ══════════════════════════════════════════════════════════════
  // 1. ABERTURA DE CHAMADO PELO TRAY ICON DO COLABORADOR (X-Agent-Key)
  // ══════════════════════════════════════════════════════════════
  app.post('/api/tickets/from-agent', {
    config: { rateLimit: { max: 20, timeWindow: '5 minutes' } },
  }, async (req: any, reply) => {
    const agentKey = String(req.headers['x-agent-key'] ?? '').trim();
    if (!agentKey) return reply.status(401).send({ error: 'X-Agent-Key ausente' });

    const v = validate(TicketAgentCreateSchema, req.body);
    if ('error' in v) return reply.status(400).send({ error: v.error });

    // Autentica a chave do agente contra agent_keys (ou MASTER_AGENT_KEY)
    let clientId = 'default';
    let keyValid = Boolean(process.env.MASTER_AGENT_KEY && agentKey === process.env.MASTER_AGENT_KEY);
    if (!keyValid) {
      const [kRows]: any = await db.execute(
        `SELECT client_id FROM agent_keys WHERE key_value=? AND is_active=1 LIMIT 1`,
        [agentKey]
      ).catch(() => [[]]);
      if (kRows?.length) {
        keyValid = true;
        clientId = kRows[0].client_id || 'default';
      }
    }
    if (!keyValid) return reply.status(403).send({ error: 'Chave de agente inválida' });

    // Resolve client_id e hostname reais da máquina, se já cadastrada
    let hostname = v.data.hostname || v.data.machine_id;
    const [mRows]: any = await db.execute(
      `SELECT hostname, client_id FROM machines WHERE id=? LIMIT 1`,
      [v.data.machine_id]
    ).catch(() => [[]]);
    if (mRows?.length) {
      hostname = mRows[0].hostname || hostname;
      if (mRows[0].client_id) clientId = mRows[0].client_id;
    }

    const id = randomUUID();
    const ticketNumber = generateTicketNumber();
    const shot = v.data.screenshot_b64 ? v.data.screenshot_b64.replace(/^data:image\/\w+;base64,/, '') : null;

    await db.execute(
      `INSERT INTO support_tickets
       (id, ticket_number, client_id, machine_id, hostname, requester_name, subject, description, priority, status, screenshot_b64, telemetry_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', ?, ?)`,
      [
        id,
        ticketNumber,
        clientId,
        v.data.machine_id,
        hostname,
        v.data.requester_name,
        v.data.subject,
        v.data.description || '',
        v.data.priority,
        shot,
        v.data.telemetry ? JSON.stringify(v.data.telemetry) : null,
      ]
    );

    await insertAudit({
      userId: `tray:${v.data.requester_name}`,
      clientId,
      action: 'ticket_created',
      resource: id,
      details: { ticket_number: ticketNumber, machine_id: v.data.machine_id, hostname, priority: v.data.priority, subject: v.data.subject },
      ip: req.ip,
    }).catch(() => {});

    emitWebhookEvent({
      clientId,
      event: 'resilience_event',
      severity: v.data.priority === 'critical' ? 'critical' : v.data.priority === 'high' ? 'warning' : 'info',
      title: `🆘 Novo Chamado ${ticketNumber} [${v.data.priority.toUpperCase()}]`,
      message: `${v.data.requester_name} (${hostname}) abriu chamado: "${v.data.subject}"`,
      machineId: v.data.machine_id,
      hostname,
      metadata: { ticket_id: id, ticket_number: ticketNumber, priority: v.data.priority },
    }).catch(() => {});

    return reply.status(201).send({ ok: true, id, ticket_number: ticketNumber });
  });

  // ══════════════════════════════════════════════════════════════
  // 2. RESUMO DE SLA (Critical 1h / High 4h / Normal 24h / Low 72h)
  // ══════════════════════════════════════════════════════════════
  app.get('/api/tickets/sla-summary', { preHandler: requireAuth }, async (req: any) => {
    const isSuper = req.user?.role === 'superadmin';
    const cid = isSuper ? null : (req.user?.client_id ?? 'default');
    const [rows]: any = await db.execute(
      `SELECT priority, status, created_at, resolved_at
       FROM support_tickets
       ${cid ? 'WHERE client_id=?' : ''}
       ORDER BY created_at DESC LIMIT 500`,
      cid ? [cid] : []
    );

    const slaHoursByPriority: Record<string, number> = {
      critical: 1,
      high: 4,
      normal: 24,
      low: 72,
    };
    const now = Date.now();
    let total = 0;
    let openCount = 0;
    let breachedOpen = 0;
    let atRiskOpen = 0;
    let metCount = 0;

    for (const r of (rows ?? [])) {
      total++;
      const slaMs = (slaHoursByPriority[r.priority] ?? 24) * 3_600_000;
      const createdMs = new Date(r.created_at).getTime();
      const dueMs = createdMs + slaMs;
      const isClosed = r.status === 'resolved' || r.status === 'closed';
      if (isClosed) {
        const endMs = r.resolved_at ? new Date(r.resolved_at).getTime() : now;
        if (endMs <= dueMs) metCount++;
      } else {
        openCount++;
        if (now > dueMs) breachedOpen++;
        else if (dueMs - now <= slaMs * 0.25) atRiskOpen++;
        else metCount++;
      }
    }

    const compliancePct = total > 0 ? Number(((metCount / total) * 100).toFixed(1)) : 100;
    return {
      sla_targets_hours: slaHoursByPriority,
      total_evaluated: total,
      open_count: openCount,
      breached_open: breachedOpen,
      at_risk_open: atRiskOpen,
      compliance_pct: compliancePct,
    };
  });

  // ══════════════════════════════════════════════════════════════
  // 3. LISTAR CHAMADOS (MULTI-TENANT)
  // ══════════════════════════════════════════════════════════════
  app.get('/api/tickets', { preHandler: requireAuth }, async (req: any) => {
    const isSuper = req.user?.role === 'superadmin';
    const statusFilter = String(req.query?.status ?? '').trim();
    const where: string[] = [];
    const params: any[] = [];
    if (!isSuper) {
      where.push('t.client_id=?');
      params.push(req.user?.client_id ?? 'default');
    }
    if (statusFilter && ['open', 'in_progress', 'resolved', 'closed'].includes(statusFilter)) {
      where.push('t.status=?');
      params.push(statusFilter);
    }
    const sqlWhere = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const [rows]: any = await db.execute(
      `SELECT t.id, t.ticket_number, t.client_id, t.machine_id, t.hostname, t.requester_name,
              t.subject, t.description, t.priority, t.status, t.assigned_to, t.telemetry_json,
              t.resolution_notes, t.created_at, t.updated_at, t.resolved_at,
              (t.screenshot_b64 IS NOT NULL AND LENGTH(t.screenshot_b64) > 0) AS has_screenshot,
              m.status AS machine_status
       FROM support_tickets t
       LEFT JOIN machines m ON m.id = t.machine_id
       ${sqlWhere}
       ORDER BY FIELD(t.status, 'open', 'in_progress', 'resolved', 'closed'),
                FIELD(t.priority, 'critical', 'high', 'normal', 'low'),
                t.created_at DESC
       LIMIT 200`,
      params
    );
    return (rows || []).map((r: any) => ({
      ...r,
      has_screenshot: Boolean(r.has_screenshot),
      telemetry: r.telemetry_json ? (() => { try { return JSON.parse(r.telemetry_json); } catch { return null; } })() : null,
    }));
  });

  // Carrega screenshot completo sob demanda (evita trafegar MBs na listagem principal — Ultra-Performance!)
  app.get('/api/tickets/:id/screenshot', { preHandler: requireAuth }, async (req: any, reply) => {
    const isSuper = req.user?.role === 'superadmin';
    const [rows]: any = await db.execute(
      `SELECT client_id, screenshot_b64 FROM support_tickets WHERE id=? LIMIT 1`,
      [req.params.id]
    );
    const row = rows?.[0];
    if (!row) return reply.status(404).send({ error: 'Chamado não encontrado' });
    if (!isSuper && row.client_id !== req.user?.client_id) return reply.status(403).send({ error: 'Acesso negado' });
    return { screenshot_b64: row.screenshot_b64 || null };
  });

  // ══════════════════════════════════════════════════════════════
  // 3. CRIAR CHAMADO MANUALMENTE NO PAINEL
  // ══════════════════════════════════════════════════════════════
  app.post('/api/tickets', { preHandler: requireAuth }, async (req: any, reply) => {
    const v = validate(TicketCreateSchema, req.body);
    if ('error' in v) return reply.status(400).send({ error: v.error });

    const id = randomUUID();
    const ticketNumber = generateTicketNumber();
    const clientId = req.user?.client_id ?? 'default';
    let hostname = v.data.hostname || null;
    if (v.data.machine_id && !hostname) {
      const [mRows]: any = await db.execute(`SELECT hostname FROM machines WHERE id=? LIMIT 1`, [v.data.machine_id]).catch(() => [[]]);
      hostname = mRows?.[0]?.hostname ?? v.data.machine_id;
    }

    await db.execute(
      `INSERT INTO support_tickets
       (id, ticket_number, client_id, machine_id, hostname, requester_name, subject, description, priority, status, assigned_to)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', ?)`,
      [
        id,
        ticketNumber,
        clientId,
        v.data.machine_id || null,
        hostname,
        v.data.requester_name,
        v.data.subject,
        v.data.description || '',
        v.data.priority,
        req.user?.name || req.user?.email || null,
      ]
    );
    return reply.status(201).send({ ok: true, id, ticket_number: ticketNumber });
  });

  // ══════════════════════════════════════════════════════════════
  // 4. ATUALIZAR STATUS / ATRIBUIÇÃO / RESOLUÇÃO
  // ══════════════════════════════════════════════════════════════
  app.patch('/api/tickets/:id', { preHandler: requireAuth }, async (req: any, reply) => {
    const isSuper = req.user?.role === 'superadmin';
    const [rows]: any = await db.execute(`SELECT id, client_id, ticket_number FROM support_tickets WHERE id=?`, [req.params.id]);
    const existing = rows?.[0];
    if (!existing) return reply.status(404).send({ error: 'Chamado não encontrado' });
    if (!isSuper && existing.client_id !== req.user?.client_id) return reply.status(403).send({ error: 'Acesso negado' });

    const v = validate(TicketUpdateSchema, req.body);
    if ('error' in v) return reply.status(400).send({ error: v.error });

    const sets: string[] = ['updated_at=NOW()'];
    const params: any[] = [];
    if (v.data.status !== undefined) {
      sets.push('status=?');
      params.push(v.data.status);
      if (v.data.status === 'resolved' || v.data.status === 'closed') {
        sets.push('resolved_at=COALESCE(resolved_at, NOW())');
      } else {
        sets.push('resolved_at=NULL');
      }
    }
    if (v.data.priority !== undefined) {
      sets.push('priority=?');
      params.push(v.data.priority);
    }
    if (v.data.assigned_to !== undefined) {
      sets.push('assigned_to=?');
      params.push(v.data.assigned_to);
    }
    if (v.data.resolution_notes !== undefined) {
      sets.push('resolution_notes=?');
      params.push(v.data.resolution_notes);
    }
    params.push(req.params.id);

    await db.execute(`UPDATE support_tickets SET ${sets.join(', ')} WHERE id=?`, params);
    await insertAudit({
      userId: req.user?.id ?? 'system',
      clientId: existing.client_id,
      action: 'ticket_updated',
      resource: req.params.id,
      details: { ticket_number: existing.ticket_number, ...v.data },
      ip: req.ip,
    }).catch(() => {});

    return { ok: true };
  });

  app.delete('/api/tickets/:id', { preHandler: requireAuth }, async (req: any, reply) => {
    const isSuper = req.user?.role === 'superadmin';
    const [rows]: any = await db.execute(`SELECT id, client_id FROM support_tickets WHERE id=?`, [req.params.id]);
    const existing = rows?.[0];
    if (!existing) return reply.status(404).send({ error: 'Chamado não encontrado' });
    if (!isSuper && existing.client_id !== req.user?.client_id) return reply.status(403).send({ error: 'Acesso negado' });
    await db.execute(`DELETE FROM support_tickets WHERE id=?`, [req.params.id]);
    return { ok: true };
  });
};
