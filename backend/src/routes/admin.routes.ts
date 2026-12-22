// backend/src/routes/admin.routes.ts
// Spektr RMM — SuperAdmin Management (Clients, Plans, Billing, Users & Global Control)
import { FastifyPluginAsync } from 'fastify';
import { randomUUID, createHash, randomBytes } from 'crypto';
import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import {
  db,
  cache,
  requireSuperAdmin,
  agentSockets,
  validate,
  insertAudit,
  getClientIp,
  JWT_SECRET,
  resolvePlanSlug,
  PLAN_FEATURES,
  ClientUpsertSchema,
  ClientUserCreateSchema,
  ClientKeySchema,
  PlanCreateSchema,
  PlanUpdateSchema,
  PaymentCreateSchema,
  PaymentUpdateSchema,
  AdminResetPasswordSchema,
  AdminUserStatusSchema,
  AdminImpersonateSchema,
  sendMail,
  welcomeEmailHtml,
  generatePassword,
  n,
  toPt,
  PLAN_TO_PT,
  AGENT_VERSION,
} from '../lib/context';

export const adminRoutes: FastifyPluginAsync = async (app) => {
  // ══════════════════════════════════════════════════════════════
  // SUPER ADMIN — Dashboard Metrics
  // ══════════════════════════════════════════════════════════════
  app.get('/api/admin/dashboard', { preHandler: requireSuperAdmin }, async () => {
    let clients = { total: 0, active: 0, inactive: 0 };
    try {
      const [[res]] = await db.execute(`
        SELECT COUNT(*) as total, SUM(is_active=1) as active, SUM(is_active=0) as inactive
        FROM clients
        WHERE id != 'default' AND deleted_at IS NULL
      `) as any;
      if (res) clients = res;
    } catch (_) {}

    let machines = { total: 0, online: 0 };
    try {
      const [[res]] = await db.execute(`
        SELECT COUNT(*) as total, SUM(status='online') as online
        FROM machines WHERE deleted_at IS NULL AND status != 'archived'
      `) as any;
      if (res) machines = res;
    } catch {
      try {
        const [[res]] = await db.execute(`
          SELECT COUNT(*) as total, SUM(status='online') as online
          FROM machines
        `) as any;
        if (res) machines = res;
      } catch (_) {}
    }

    let revenue = { mrr: 0 };
    try {
      const [[res]] = await db.execute(`
        SELECT COALESCE(SUM(monthly_value), 0) as mrr
        FROM clients WHERE is_active=1 AND id != 'default' AND deleted_at IS NULL
      `) as any;
      if (res) revenue = res;
    } catch (_) {}

    let overdue = { count: 0 };
    try {
      const [[res]] = await db.execute(`
        SELECT COUNT(DISTINCT client_id) as count
        FROM client_payments WHERE status='overdue' AND client_id != 'default'
      `) as any;
      if (res) overdue = res;
    } catch (_) {}

    let recent: any[] = [];
    try {
      const [res] = await db.execute(`
        SELECT id, name, contact_email as email, is_active, plan, monthly_value, created_at
        FROM clients WHERE id != 'default' AND deleted_at IS NULL ORDER BY created_at DESC LIMIT 6
      `) as any;
      if (res) recent = res;
    } catch {
      try {
        const [res] = await db.execute(`
          SELECT id, name, contact_email as email, is_active, plan, created_at
          FROM clients WHERE id != 'default' ORDER BY created_at DESC LIMIT 6
        `) as any;
        if (res) recent = res;
      } catch (_) {}
    }

    return { clients, machines, revenue, overdue, recent_clients: recent };
  });

  // ══════════════════════════════════════════════════════════════
  // SUPER ADMIN — Clientes
  // ══════════════════════════════════════════════════════════════
  app.get('/api/admin/clients', { preHandler: requireSuperAdmin }, async () => {
    try {
      const [rows] = await db.execute(`
        SELECT
          c.id, c.name, c.contact_email, c.contact_phone, c.cnpj,
          c.plan, c.is_active, c.monthly_value, c.payment_day, c.payment_method,
          c.contract_start, c.contract_end, c.responsible_name, c.responsible_phone,
          c.notes, c.created_at,
          (SELECT COUNT(*) FROM machines m WHERE m.client_id=c.id AND m.deleted_at IS NULL)             AS machines_count,
          (SELECT COUNT(*) FROM machines m WHERE m.client_id=c.id AND m.status='online' AND m.deleted_at IS NULL) AS machines_online,
          (SELECT COUNT(*) FROM client_payments cp WHERE cp.client_id=c.id AND cp.status='overdue')      AS payments_overdue
        FROM clients c
        WHERE c.id != 'default' AND c.deleted_at IS NULL
        ORDER BY c.is_active DESC, c.name ASC
      `) as any;
      return rows;
    } catch (_) {
      try {
        const [rows] = await db.execute(`
          SELECT
            c.id, c.name, c.contact_email, c.contact_phone, c.cnpj,
            c.plan, c.is_active, c.created_at,
            (SELECT COUNT(*) FROM machines m WHERE m.client_id=c.id)             AS machines_count,
            (SELECT COUNT(*) FROM machines m WHERE m.client_id=c.id AND m.status='online') AS machines_online,
            0 AS payments_overdue
          FROM clients c
          WHERE c.id != 'default'
          ORDER BY c.is_active DESC, c.name ASC
        `) as any;
        return rows;
      } catch {
        return [];
      }
    }
  });

  app.get('/api/admin/clients/:id', { preHandler: requireSuperAdmin }, async (req: any, reply) => {
    const { id } = req.params;
    const [clientRows] = await db.execute(
      `SELECT id, name, cnpj, plan, max_devices, contact_email, contact_phone, timezone, is_active,
              monthly_value, payment_day, payment_method, contract_start, contract_end,
              responsible_name, responsible_phone, notes, created_at, updated_at, deleted_at
       FROM clients WHERE id=?`,
      [id]
    ) as any;
    const client = (clientRows as any[])[0];
    if (!client) return reply.status(404).send({ error: 'Not found' });

    let payments: any[] = [];
    try {
      const [r] = await db.execute(
        `SELECT id, client_id, reference, due_date, amount, payment_method, status, paid_date, notes, created_at
         FROM client_payments WHERE client_id=? ORDER BY due_date DESC LIMIT 36`,
        [id]
      ) as any;
      payments = r as any[];
    } catch (err: any) {
      req.log?.warn?.(`[ADMIN] Falha ao listar client_payments de ${id}: ${err?.message || err}`);
    }

    let users: any[] = [];
    try {
      const [r] = await db.execute(
        `SELECT id,name,email,role,created_at FROM users WHERE client_id=? AND deleted_at IS NULL ORDER BY name`, [id]) as any;
      users = r as any[];
    } catch (_) {}

    let keys: any[] = [];
    try {
      const [r] = await db.execute(
        `SELECT id,name,key_value,is_active,created_at FROM agent_keys WHERE client_id=? ORDER BY created_at DESC`, [id]) as any;
      keys = r as any[];
    } catch (_) {}

    let machines: any[] = [];
    try {
      const [r] = await db.execute(
        `SELECT id,hostname,os_name,os_version,status,last_seen
         FROM machines WHERE client_id=? AND deleted_at IS NULL
         ORDER BY last_seen DESC LIMIT 30`, [id]) as any;
      machines = r as any[];
    } catch (_) {}

    let asaasInvoices: any[] = [];
    try {
      const [r] = await db.execute(
        `SELECT id, asaas_payment_id, billing_type, value_brl, status, due_date, paid_at, invoice_url, created_at
         FROM billing_invoices WHERE client_id=? ORDER BY created_at DESC LIMIT 36`,
        [id]
      ) as any;
      asaasInvoices = r as any[];
    } catch (_) {}

    let asaasNfse: any[] = [];
    try {
      const [r] = await db.execute(
        `SELECT id, asaas_invoice_id, asaas_payment_id, value_brl, effective_date, status, nfse_number, pdf_url, xml_url, created_at
         FROM billing_nfse WHERE client_id=? ORDER BY created_at DESC LIMIT 36`,
        [id]
      ) as any;
      asaasNfse = r as any[];
    } catch (_) {}

    return { ...client, payments, asaas_invoices: asaasInvoices, asaas_nfse: asaasNfse, users, keys, machines };
  });

  app.post('/api/admin/clients', { preHandler: requireSuperAdmin }, async (req: any, reply) => {
    const v = validate(ClientUpsertSchema, req.body);
    if ('error' in v) return reply.status(400).send({ error: v.error });
    const {
      name, contact_email, contact_phone, cnpj,
      plan, monthly_value, payment_day, payment_method,
      contract_start, contract_end,
      responsible_name, responsible_phone, notes,
    } = v.data;
    const id = randomUUID();
    const keyValue = createHash('sha256').update(`${id}${Date.now()}${randomUUID()}`).digest('hex').slice(0, 32);
    const keyId = randomUUID();
    const keyHash = createHash('sha256').update(keyValue).digest('hex');
    const userId = randomUUID();
    const password = generatePassword();
    const pwdHash = await bcrypt.hash(password, 10);

    const conn = await db.getConnection();
    try {
      await conn.beginTransaction();
      await conn.execute(`
        INSERT INTO clients
          (id,name,contact_email,contact_phone,cnpj,plan,monthly_value,
           payment_day,payment_method,contract_start,contract_end,
           responsible_name,responsible_phone,notes,api_key_hash,is_active)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,1)
      `, [id, name, contact_email, n(contact_phone), n(cnpj), toPt(plan),
         Number(monthly_value) || 0, Number(payment_day) || 10,
         payment_method || 'boleto', n(contract_start), n(contract_end),
         n(responsible_name), n(responsible_phone), n(notes), keyHash]);
      await conn.execute(`INSERT INTO agent_keys (id,client_id,key_value,name) VALUES (?,?,?,?)`, [keyId, id, keyValue, 'Default']);
      await conn.execute(`INSERT INTO users (id,client_id,email,name,pwd_hash,role,must_change_password) VALUES (?,?,?,?,?,'owner',1)`,
        [userId, id, contact_email, n(responsible_name) ?? name, pwdHash]);
      await conn.commit();
    } catch (e: any) {
      await conn.rollback();
      if (e.code === 'ER_DUP_ENTRY') {
        const field = String(e.sqlMessage || '').includes('uq_users_email') ? 'E-mail' : 'CNPJ';
        return reply.status(409).send({ error: `${field} já cadastrado para outro cliente/usuário.` });
      }
      req.log.error(e);
      return reply.status(500).send({ error: 'Falha ao criar cliente.' });
    } finally {
      conn.release();
    }

    const emailSent = await sendMail(contact_email, 'Seu acesso à Spektr RMM', welcomeEmailHtml(name, contact_email, password));
    return { id, key_value: keyValue, user_id: userId, initial_password: password, email_sent: emailSent };
  });

  app.patch('/api/admin/clients/:id', { preHandler: requireSuperAdmin }, async (req: any, reply) => {
    const { id } = req.params;
    const v = validate(ClientUpsertSchema, req.body);
    if ('error' in v) return reply.status(400).send({ error: v.error });
    const {
      name, contact_email, contact_phone, cnpj,
      plan, monthly_value, payment_day, payment_method,
      contract_start, contract_end, is_active,
      responsible_name, responsible_phone, notes,
    } = v.data;
    await db.execute(`
      UPDATE clients SET
        name=?, contact_email=?, contact_phone=?, cnpj=?,
        plan=?, monthly_value=?, payment_day=?, payment_method=?,
        contract_start=?, contract_end=?, is_active=?,
        responsible_name=?, responsible_phone=?, notes=?,
        updated_at=NOW()
      WHERE id=?
    `, [name, contact_email, n(contact_phone), n(cnpj),
       toPt(plan), Number(monthly_value) || 0, Number(payment_day) || 10,
       payment_method || 'boleto', n(contract_start), n(contract_end),
       is_active != null ? is_active : 1,
       n(responsible_name), n(responsible_phone), n(notes), id]);
    return { ok: true };
  });

  app.delete('/api/admin/clients/:id', { preHandler: requireSuperAdmin }, async (req: any) => {
    await db.execute('UPDATE clients SET is_active=0,updated_at=NOW() WHERE id=?', [req.params.id]);
    return { ok: true };
  });

  // Criar usuário para cliente
  app.post('/api/admin/clients/:id/users', { preHandler: requireSuperAdmin }, async (req: any, reply) => {
    const v = validate(ClientUserCreateSchema, req.body);
    if ('error' in v) return reply.status(400).send({ error: v.error });
    const { email, name, role } = v.data;
    const password = v.data.password || generatePassword();
    const hash = await bcrypt.hash(password, 10);
    const userId = randomUUID();
    try {
      await db.execute(`INSERT INTO users (id,client_id,email,name,pwd_hash,role,must_change_password) VALUES (?,?,?,?,?,?,1)`,
        [userId, req.params.id, email, name, hash, role ?? 'admin']);
    } catch (e: any) {
      if (e.code === 'ER_DUP_ENTRY') return reply.status(409).send({ error: 'E-mail já cadastrado para outro usuário.' });
      throw e;
    }
    const [clientRows] = await db.execute('SELECT name FROM clients WHERE id=?', [req.params.id]) as any;
    const clientName = clientRows[0]?.name ?? name;
    const emailSent = await sendMail(email, 'Seu acesso à Spektr RMM', welcomeEmailHtml(clientName, email, password));
    return { id: userId, initial_password: password, email_sent: emailSent };
  });

  // Direito ao esquecimento (LGPD art. 18, VI)
  app.post('/api/admin/users/:id/forget', { preHandler: requireSuperAdmin }, async (req: any, reply) => {
    const { id } = req.params;
    const [users] = await db.execute('SELECT id FROM users WHERE id=?', [id]) as any;
    if (!users.length) return reply.status(404).send({ error: 'Usuário não encontrado' });
    const anonEmail = `anonimizado-${id.slice(0, 8)}@removido.local`;
    await db.execute(
      `UPDATE users SET email=?, name='Usuário removido (LGPD)', pwd_hash=?, totp_secret=NULL, mfa_method=NULL, is_active=0, deleted_at=NOW() WHERE id=?`,
      [anonEmail, await bcrypt.hash(randomBytes(32).toString('hex'), 10), id]
    );
    return { ok: true };
  });

  // Gerar nova agent_key
  app.post('/api/admin/clients/:id/keys', { preHandler: requireSuperAdmin }, async (req: any, reply) => {
    const v = validate(ClientKeySchema, req.body);
    if ('error' in v) return reply.status(400).send({ error: v.error });
    const { name } = v.data;
    const keyValue = createHash('sha256').update(`${req.params.id}${Date.now()}${randomUUID()}`).digest('hex').slice(0, 32);
    const keyId = randomUUID();
    await db.execute(`INSERT INTO agent_keys (id,client_id,key_value,name) VALUES (?,?,?,?)`,
      [keyId, req.params.id, keyValue, name ?? 'Nova chave']);
    return { id: keyId, key_value: keyValue };
  });

  // ══════════════════════════════════════════════════════════════
  // PÚBLICO — Catálogo de Planos Ativos (Site Institucional)
  // ══════════════════════════════════════════════════════════════
  app.get('/api/public/plans', {
    config: { rateLimit: { max: 120, timeWindow: '1 minute' } },
  }, async () => {
    const [rows] = await db.execute(
      `SELECT id, slug, name, price_monthly, max_machines, features, is_active
       FROM plans
       WHERE COALESCE(is_active, 1) = 1
       ORDER BY CASE slug WHEN 'basic' THEN 1 WHEN 'intermediate' THEN 2 WHEN 'premium' THEN 3 WHEN 'enterprise' THEN 4 ELSE 5 END, price_monthly ASC`
    ).catch(() => [[]]) as any;

    return {
      plans: (Array.isArray(rows) ? rows : []).map((p: any) => {
        let features: any = [];
        try { features = typeof p.features === 'string' ? JSON.parse(p.features || '[]') : (p.features ?? []); } catch (_) {}
        return {
          id: p.id,
          slug: p.slug,
          name: p.name,
          price_monthly: Number(p.price_monthly ?? 0),
          max_machines: Number(p.max_machines ?? 0),
          features,
        };
      }),
    };
  });

  // ══════════════════════════════════════════════════════════════
  // SUPER ADMIN — Planos (Listar, Criar, Editar, Ativar/Inativar, Remover)
  // ══════════════════════════════════════════════════════════════
  app.get('/api/admin/plans', { preHandler: requireSuperAdmin }, async () => {
    const [rows] = await db.execute(
      `SELECT id, slug, name, price_monthly, max_machines, features, COALESCE(is_active, 1) AS is_active, created_at, updated_at
       FROM plans
       ORDER BY COALESCE(is_active, 1) DESC,
                CASE slug WHEN 'basic' THEN 1 WHEN 'intermediate' THEN 2 WHEN 'premium' THEN 3 WHEN 'enterprise' THEN 4 ELSE 5 END,
                price_monthly ASC`
    ) as any;
    if (!Array.isArray(rows) || rows.length === 0) return [];
    const result = await Promise.all((rows as any[]).map(async (p: any) => {
      if (!p || !p.slug) return null;
      const ptSlug = PLAN_TO_PT[p.slug] ?? p.slug;
      let activeCount = 0, totalCount = 0;
      try {
        const [ar] = await db.execute(
          `SELECT COUNT(*) as c FROM clients WHERE (plan=? OR plan=?) AND is_active=1 AND id != 'default' AND deleted_at IS NULL`,
          [ptSlug, p.slug]
        ) as any;
        const [tr] = await db.execute(
          `SELECT COUNT(*) as c FROM clients WHERE (plan=? OR plan=?) AND id != 'default' AND deleted_at IS NULL`,
          [ptSlug, p.slug]
        ) as any;
        activeCount = Number((ar as any[])[0]?.c ?? 0);
        totalCount = Number((tr as any[])[0]?.c ?? 0);
      } catch (_) {}
      let features: any = [];
      try { features = typeof p.features === 'string' ? JSON.parse(p.features || '[]') : (p.features ?? []); } catch (_) {}
      return { ...p, is_active: Number(p.is_active ?? 1), features, active_clients: activeCount, total_clients: totalCount };
    }));
    return result.filter(Boolean);
  });

  app.post('/api/admin/plans', { preHandler: requireSuperAdmin }, async (req: any, reply) => {
    const v = validate(PlanCreateSchema, req.body);
    if ('error' in v) return reply.status(400).send({ error: v.error });
    const { name, max_machines, price_monthly, features, is_active } = v.data;
    const rawSlug = v.data.slug || name
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 36);
    const slug = rawSlug || `plano_${Date.now().toString(36)}`;
    const id = `plan_${slug.slice(0, 20)}_${randomBytes(3).toString('hex')}`;
    try {
      await db.execute(
        `INSERT INTO plans (id, slug, name, price_monthly, max_machines, features, is_active)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [id, slug, name, Number(price_monthly) || 0, Number(max_machines) || 0, JSON.stringify(features ?? []), is_active ? 1 : 0]
      );
    } catch (err: any) {
      if (err?.code === 'ER_DUP_ENTRY') {
        return reply.status(409).send({ error: `Já existe um plano com o identificador "${slug}".` });
      }
      throw err;
    }
    await insertAudit({
      userId: req.user.id,
      clientId: 'system',
      action: 'admin_plan_created',
      resource: id,
      details: { slug, name, price_monthly, max_machines },
      ip: getClientIp(req),
    }).catch(() => {});
    return reply.status(201).send({ ok: true, id, slug });
  });

  app.patch('/api/admin/plans/:id', { preHandler: requireSuperAdmin }, async (req: any, reply) => {
    const v = validate(PlanUpdateSchema, req.body);
    if ('error' in v) return reply.status(400).send({ error: v.error });
    const { name, max_machines, price_monthly, features, is_active } = v.data;
    if (is_active !== undefined) {
      await db.execute(
        `UPDATE plans SET name=?, max_machines=?, price_monthly=?, features=?, is_active=?, updated_at=NOW() WHERE id=?`,
        [name, max_machines, price_monthly, features ? JSON.stringify(features) : null, is_active ? 1 : 0, req.params.id]
      );
    } else {
      await db.execute(
        `UPDATE plans SET name=?, max_machines=?, price_monthly=?, features=?, updated_at=NOW() WHERE id=?`,
        [name, max_machines, price_monthly, features ? JSON.stringify(features) : null, req.params.id]
      );
    }
    await insertAudit({
      userId: req.user.id,
      clientId: 'system',
      action: 'admin_plan_updated',
      resource: req.params.id,
      details: { name, price_monthly, max_machines, is_active },
      ip: getClientIp(req),
    }).catch(() => {});
    return { ok: true };
  });

  app.patch('/api/admin/plans/:id/status', { preHandler: requireSuperAdmin }, async (req: any, reply) => {
    const isActive = (req.body as any)?.is_active ? 1 : 0;
    const [res] = await db.execute(
      `UPDATE plans SET is_active=?, updated_at=NOW() WHERE id=?`,
      [isActive, req.params.id]
    ) as any;
    if ((res?.affectedRows ?? 0) === 0) return reply.status(404).send({ error: 'Plano não encontrado.' });
    await insertAudit({
      userId: req.user.id,
      clientId: 'system',
      action: isActive ? 'admin_plan_activated' : 'admin_plan_deactivated',
      resource: req.params.id,
      ip: getClientIp(req),
    }).catch(() => {});
    return { ok: true, is_active: Boolean(isActive) };
  });

  app.delete('/api/admin/plans/:id', { preHandler: requireSuperAdmin }, async (req: any, reply) => {
    const [planRows] = await db.execute(
      `SELECT id, slug, name FROM plans WHERE id=? LIMIT 1`,
      [req.params.id]
    ) as any;
    const plan = planRows?.[0];
    if (!plan) return reply.status(404).send({ error: 'Plano não encontrado.' });

    const ptSlug = PLAN_TO_PT[plan.slug] ?? plan.slug;
    const [linked] = await db.execute(
      `SELECT COUNT(*) AS c FROM clients WHERE (plan=? OR plan=?) AND id != 'default' AND deleted_at IS NULL`,
      [ptSlug, plan.slug]
    ) as any;
    if (Number(linked?.[0]?.c ?? 0) > 0) {
      return reply.status(409).send({
        error: `Não é possível remover "${plan.name}": existem ${linked[0].c} cliente(s) vinculados. Inative o plano ou migre os clientes primeiro.`,
      });
    }

    await db.execute(`DELETE FROM plans WHERE id=?`, [plan.id]);
    await insertAudit({
      userId: req.user.id,
      clientId: 'system',
      action: 'admin_plan_deleted',
      resource: plan.id,
      details: { slug: plan.slug, name: plan.name },
      ip: getClientIp(req),
    }).catch(() => {});
    return { ok: true };
  });

  // ══════════════════════════════════════════════════════════════
  // SUPER ADMIN — Pagamentos
  // ══════════════════════════════════════════════════════════════
  app.get('/api/admin/clients/:id/payments', { preHandler: requireSuperAdmin }, async (req: any) => {
    const [rows] = await db.execute(
      `SELECT id, client_id, reference, due_date, amount, payment_method, status, paid_date, notes, created_at
       FROM client_payments WHERE client_id=? ORDER BY due_date DESC`,
      [req.params.id]
    ) as any;
    return rows;
  });

  app.post('/api/admin/clients/:id/payments', { preHandler: requireSuperAdmin }, async (req: any, reply) => {
    const v = validate(PaymentCreateSchema, req.body);
    if ('error' in v) return reply.status(400).send({ error: v.error });
    const { reference, due_date, amount, payment_method, notes } = v.data;
    const safeRef = (reference || '').trim() || String(due_date).slice(0, 7);
    const numAmt = Number(amount);
    if (!Number.isFinite(numAmt) || numAmt <= 0) {
      return reply.status(400).send({ error: 'Valor da cobrança deve ser maior que zero.' });
    }
    const pid = randomUUID();
    await db.execute(
      `INSERT INTO client_payments (id,client_id,reference,due_date,amount,payment_method,notes) VALUES (?,?,?,?,?,?,?)`,
      [pid, req.params.id, safeRef, due_date, numAmt, payment_method || null, notes || null]);
    return { id: pid };
  });

  app.patch('/api/admin/clients/:id/payments/:pid', { preHandler: requireSuperAdmin }, async (req: any, reply) => {
    const v = validate(PaymentUpdateSchema, req.body);
    if ('error' in v) return reply.status(400).send({ error: v.error });
    const { status, paid_date, notes } = v.data;
    await db.execute(
      `UPDATE client_payments SET status=?,paid_date=?,notes=? WHERE id=? AND client_id=?`,
      [status, paid_date || null, notes || null, req.params.pid, req.params.id]);
    return { ok: true };
  });

  app.delete('/api/admin/clients/:id/payments/:pid', { preHandler: requireSuperAdmin }, async (req: any, reply) => {
    const [res] = await db.execute(
      `DELETE FROM client_payments WHERE id=? AND client_id=?`,
      [req.params.pid, req.params.id]
    ) as any;
    if ((res?.affectedRows ?? 0) === 0) {
      return reply.status(404).send({ error: 'Cobrança não encontrada.' });
    }
    return { ok: true };
  });

  // ══════════════════════════════════════════════════════════════
  // SUPER ADMIN — Financeiro Global (Faturas Cross-Tenant + Geração em Lote)
  // ══════════════════════════════════════════════════════════════
  app.get('/api/admin/payments', { preHandler: requireSuperAdmin }, async (req: any) => {
    const statusFilter = String(req.query?.status ?? '').trim();
    const refFilter = String(req.query?.reference ?? '').trim();
    const where: string[] = ['1=1'];
    const params: any[] = [];
    if (statusFilter && ['pending', 'paid', 'overdue', 'cancelled'].includes(statusFilter)) {
      where.push('cp.status = ?');
      params.push(statusFilter);
    }
    if (refFilter) {
      where.push('cp.reference = ?');
      params.push(refFilter);
    }

    const [rows] = await db.execute(
      `SELECT cp.id, cp.client_id, c.name AS client_name, c.plan AS client_plan,
              cp.reference, cp.due_date, cp.amount, cp.payment_method,
              CASE WHEN cp.status='pending' AND cp.due_date < CURDATE() THEN 'overdue' ELSE cp.status END AS status,
              cp.paid_date, cp.notes, cp.created_at
       FROM client_payments cp
       INNER JOIN clients c ON c.id = cp.client_id
       WHERE ${where.join(' AND ')}
       ORDER BY cp.due_date DESC, cp.created_at DESC
       LIMIT 250`,
      params
    ).catch(() => [[]]) as any;

    const list = Array.isArray(rows) ? rows : [];
    const summary = list.reduce(
      (acc: { paid: number; pending: number; overdue: number; paid_count: number; pending_count: number; overdue_count: number }, r: any) => {
        const amt = Number(r.amount ?? 0);
        if (r.status === 'paid') { acc.paid += amt; acc.paid_count++; }
        else if (r.status === 'overdue') { acc.overdue += amt; acc.overdue_count++; }
        else if (r.status === 'pending') { acc.pending += amt; acc.pending_count++; }
        return acc;
      },
      { paid: 0, pending: 0, overdue: 0, paid_count: 0, pending_count: 0, overdue_count: 0 }
    );

    const [monthly] = await db.execute(
      `SELECT reference,
              COALESCE(SUM(CASE WHEN status='paid' THEN amount ELSE 0 END), 0) AS paid_amount,
              COALESCE(SUM(CASE WHEN status IN ('pending','overdue') THEN amount ELSE 0 END), 0) AS open_amount,
              COUNT(*) AS total_invoices
       FROM client_payments
       WHERE reference IS NOT NULL AND reference != ''
       GROUP BY reference
       ORDER BY reference DESC
       LIMIT 6`
    ).catch(() => [[]]) as any;

    return {
      payments: list,
      summary,
      monthly: Array.isArray(monthly) ? monthly.reverse() : [],
    };
  });

  app.post('/api/admin/payments/generate-monthly', { preHandler: requireSuperAdmin }, async (req: any) => {
    const now = new Date();
    const defaultRef = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    const reference = /^\d{4}-\d{2}$/.test(String(req.body?.reference ?? ''))
      ? String(req.body.reference)
      : defaultRef;
    const [yearStr, monthStr] = reference.split('-');

    const [activeClients] = await db.execute(
      `SELECT id, name, monthly_value, payment_day, payment_method
       FROM clients
       WHERE is_active = 1 AND deleted_at IS NULL AND COALESCE(monthly_value, 0) > 0`
    ) as any;

    let created = 0;
    let skipped = 0;
    for (const c of Array.isArray(activeClients) ? activeClients : []) {
      const [exists] = await db.execute(
        `SELECT id FROM client_payments WHERE client_id=? AND reference=? LIMIT 1`,
        [c.id, reference]
      ) as any;
      if (exists?.length) {
        skipped++;
        continue;
      }
      const day = Math.min(28, Math.max(1, Number(c.payment_day) || 10));
      const dueDate = `${yearStr}-${monthStr}-${String(day).padStart(2, '0')}`;
      await db.execute(
        `INSERT INTO client_payments (id, client_id, reference, due_date, amount, payment_method, status, notes)
         VALUES (?, ?, ?, ?, ?, ?, 'pending', 'Gerada em lote pelo Painel Gerencial')`,
        [randomUUID(), c.id, reference, dueDate, Number(c.monthly_value), c.payment_method || 'boleto']
      );
      created++;
    }
    return { ok: true, reference, created, skipped };
  });

  // ══════════════════════════════════════════════════════════════
  // SUPER ADMIN — Funil de Pilotos / Trials (14 dias)
  // ══════════════════════════════════════════════════════════════
  app.get('/api/admin/trials', { preHandler: requireSuperAdmin }, async () => {
    const [rows] = await db.execute(
      `SELECT c.id, c.name, c.contact_email, c.contact_phone, c.cnpj, c.plan, c.max_devices,
              c.monthly_value, c.is_active, c.created_at,
              (SELECT COUNT(*) FROM machines m WHERE m.client_id=c.id AND m.deleted_at IS NULL) AS machines_count,
              (SELECT COUNT(*) FROM machines m WHERE m.client_id=c.id AND m.status='online' AND m.deleted_at IS NULL) AS machines_online
       FROM clients c
       WHERE c.deleted_at IS NULL
         AND c.id != 'default'
         AND (COALESCE(c.monthly_value, 0) = 0 OR c.max_devices <= 10)
       ORDER BY c.created_at DESC`
    ).catch(() => [[]]) as any;

    const nowMs = Date.now();
    return (Array.isArray(rows) ? rows : []).map((c: any) => {
      const createdMs = c.created_at ? new Date(c.created_at).getTime() : nowMs;
      const daysElapsed = Math.max(0, Math.floor((nowMs - createdMs) / 86_400_000));
      const daysRemaining = Math.max(0, 14 - daysElapsed);
      return {
        ...c,
        days_elapsed: daysElapsed,
        days_remaining: daysRemaining,
        trial_status: !c.is_active ? 'suspended' : daysRemaining === 0 ? 'expired' : 'active',
      };
    });
  });

  // ══════════════════════════════════════════════════════════════
  // SUPER ADMIN — Saúde da Plataforma, Versões, Upsell & Renovações (NOC)
  // ══════════════════════════════════════════════════════════════
  app.get('/api/admin/platform-health', { preHandler: requireSuperAdmin }, async () => {
    let dbOk = true;
    try { await db.execute('SELECT 1'); } catch { dbOk = false; }
    let redisOk = false;
    try {
      await cache.setex('admin:health:ping', 15, '1');
      redisOk = true;
    } catch { redisOk = false; }

    const [[agentVersions], [upsellCandidates], [expiringContracts], [clientFleet]]: any = await Promise.all([
      db.execute(
        `SELECT COALESCE(NULLIF(agent_version,''), 'desconhecida') AS version,
                COUNT(*) AS total,
                SUM(status='online') AS online_count
         FROM machines
         WHERE deleted_at IS NULL AND status != 'archived'
         GROUP BY version
         ORDER BY total DESC`
      ).catch(() => [[]]),
      db.execute(
        `SELECT c.id, c.name, c.plan, c.max_devices, c.monthly_value,
                COUNT(m.id) AS machines_count
         FROM clients c
         LEFT JOIN machines m ON m.client_id = c.id AND m.deleted_at IS NULL AND m.status != 'archived'
         WHERE c.is_active = 1 AND c.deleted_at IS NULL AND c.id != 'default' AND c.max_devices > 0
         GROUP BY c.id, c.name, c.plan, c.max_devices, c.monthly_value
         HAVING machines_count >= GREATEST(1, FLOOR(c.max_devices * 0.8))
         ORDER BY (machines_count / c.max_devices) DESC`
      ).catch(() => [[]]),
      db.execute(
        `SELECT id, name, plan, monthly_value, contract_end,
                DATEDIFF(contract_end, CURDATE()) AS days_to_end
         FROM clients
         WHERE is_active = 1 AND deleted_at IS NULL AND id != 'default'
           AND contract_end IS NOT NULL
           AND contract_end <= DATE_ADD(CURDATE(), INTERVAL 45 DAY)
         ORDER BY contract_end ASC`
      ).catch(() => [[]]),
      db.execute(
        `SELECT COUNT(*) AS total_machines,
                SUM(status='online') AS online_machines,
                SUM(uptime_hours >= 336 AND status='online') AS high_uptime_machines,
                SUM(agent_version IS NOT NULL AND agent_version != '' AND agent_version != ?) AS outdated_machines
         FROM machines
         WHERE deleted_at IS NULL AND status != 'archived'`,
        [AGENT_VERSION]
      ).catch(() => [[{ total_machines: 0, online_machines: 0, high_uptime_machines: 0, outdated_machines: 0 }]]),
    ]);

    const openSockets = Array.from(agentSockets.values()).filter((s: any) => s && s.readyState === 1).length;
    return {
      services: {
        api: true,
        mysql: dbOk,
        redis: redisOk,
        ws_connected_agents: openSockets,
        target_agent_version: AGENT_VERSION,
        uptime_seconds: Math.round(process.uptime()),
      },
      fleet: clientFleet?.[0] ?? { total_machines: 0, online_machines: 0, high_uptime_machines: 0, outdated_machines: 0 },
      agent_versions: Array.isArray(agentVersions) ? agentVersions : [],
      upsell_radar: Array.isArray(upsellCandidates) ? upsellCandidates : [],
      expiring_contracts: Array.isArray(expiringContracts) ? expiringContracts : [],
    };
  });

  // ══════════════════════════════════════════════════════════════
  // SUPER ADMIN — Usuários Globais, Reset 2FA/Senha & Impersonate Auditado
  // ══════════════════════════════════════════════════════════════
  app.get('/api/admin/users', { preHandler: requireSuperAdmin }, async (req: any) => {
    const q = String(req.query?.search ?? '').trim();
    const clientId = String(req.query?.client_id ?? '').trim();
    const role = String(req.query?.role ?? '').trim();
    const mfa = String(req.query?.mfa ?? '').trim();
    const status = String(req.query?.status ?? '').trim();

    const where: string[] = ['u.deleted_at IS NULL'];
    const params: any[] = [];

    if (q) {
      where.push('(u.name LIKE ? OR u.email LIKE ? OR c.name LIKE ?)');
      const like = `%${q}%`;
      params.push(like, like, like);
    }
    if (clientId) {
      where.push('u.client_id = ?');
      params.push(clientId);
    }
    if (role && ['superadmin', 'owner', 'admin', 'technician', 'viewer'].includes(role)) {
      where.push('u.role = ?');
      params.push(role);
    }
    if (mfa === 'enabled') {
      where.push('(u.totp_secret IS NOT NULL OR u.mfa_method IS NOT NULL)');
    } else if (mfa === 'disabled') {
      where.push('(u.totp_secret IS NULL AND u.mfa_method IS NULL)');
    }
    if (status === 'active') {
      where.push('u.is_active = 1');
    } else if (status === 'inactive') {
      where.push('u.is_active = 0');
    }

    const [rows] = await db.execute(
      `SELECT u.id, u.client_id, c.name AS client_name, c.plan AS client_plan,
              u.name, u.email, u.role, u.is_active, u.mfa_method,
              (u.totp_secret IS NOT NULL OR u.mfa_method IS NOT NULL) AS mfa_enabled,
              u.must_change_password, u.last_login, u.created_at
       FROM users u
       LEFT JOIN clients c ON c.id = u.client_id
       WHERE ${where.join(' AND ')}
       ORDER BY u.is_active DESC, u.last_login DESC, u.created_at DESC
       LIMIT 250`,
      params
    ).catch(() => [[]]) as any;

    const list = Array.isArray(rows) ? rows : [];
    const summary = list.reduce(
      (acc: { total: number; active: number; inactive: number; mfa_enabled: number; superadmins: number }, u: any) => {
        acc.total++;
        if (u.is_active) acc.active++;
        else acc.inactive++;
        if (u.mfa_enabled) acc.mfa_enabled++;
        if (u.role === 'superadmin') acc.superadmins++;
        return acc;
      },
      { total: 0, active: 0, inactive: 0, mfa_enabled: 0, superadmins: 0 }
    );

    return { users: list, summary };
  });

  app.post('/api/admin/users/:id/reset-2fa', { preHandler: requireSuperAdmin }, async (req: any, reply) => {
    const { id } = req.params;
    const [rows] = await db.execute(
      `SELECT id, client_id, email, name, role FROM users WHERE id=? AND deleted_at IS NULL LIMIT 1`,
      [id]
    ) as any;
    const target = rows?.[0];
    if (!target) return reply.status(404).send({ error: 'Usuário não encontrado.' });
    if (target.role === 'superadmin') {
      return reply.status(403).send({ error: 'Reset de 2FA não permitido para contas Superadmin por este fluxo.' });
    }

    await db.execute(
      `UPDATE users SET totp_secret=NULL, mfa_method=NULL, updated_at=NOW() WHERE id=?`,
      [id]
    );

    await insertAudit({
      userId: req.user.id,
      clientId: target.client_id ?? 'system',
      action: 'admin_reset_2fa',
      resource: target.id,
      details: { target_email: target.email, target_name: target.name, actor_email: req.user.email },
      ip: getClientIp(req),
    });

    return { ok: true };
  });

  app.post('/api/admin/users/:id/reset-password', { preHandler: requireSuperAdmin }, async (req: any, reply) => {
    const { id } = req.params;
    const v = validate(AdminResetPasswordSchema, req.body);
    if ('error' in v) return reply.status(400).send({ error: v.error });

    const [rows] = await db.execute(
      `SELECT u.id, u.client_id, u.email, u.name, u.role, c.name AS client_name
       FROM users u
       LEFT JOIN clients c ON c.id = u.client_id
       WHERE u.id=? AND u.deleted_at IS NULL LIMIT 1`,
      [id]
    ) as any;
    const target = rows?.[0];
    if (!target) return reply.status(404).send({ error: 'Usuário não encontrado.' });
    if (target.role === 'superadmin') {
      return reply.status(403).send({ error: 'Reset emergencial de senha não permitido para contas Superadmin.' });
    }

    const tempPassword = generatePassword();
    const pwdHash = await bcrypt.hash(tempPassword, 12);
    await db.execute(
      `UPDATE users SET pwd_hash=?, must_change_password=1, updated_at=NOW() WHERE id=?`,
      [pwdHash, id]
    );

    let emailSent = false;
    if (v.data.send_email) {
      emailSent = await sendMail(
        target.email,
        'Spektr RMM — Senha temporária de emergência',
        welcomeEmailHtml(target.client_name ?? target.name, target.email, tempPassword)
      ).catch(() => false);
    }

    await insertAudit({
      userId: req.user.id,
      clientId: target.client_id ?? 'system',
      action: 'admin_reset_password',
      resource: target.id,
      details: { target_email: target.email, actor_email: req.user.email, email_sent: emailSent },
      ip: getClientIp(req),
    });

    return { ok: true, temporary_password: tempPassword, email_sent: emailSent };
  });

  app.patch('/api/admin/users/:id/status', { preHandler: requireSuperAdmin }, async (req: any, reply) => {
    const { id } = req.params;
    const v = validate(AdminUserStatusSchema, req.body);
    if ('error' in v) return reply.status(400).send({ error: v.error });

    const [rows] = await db.execute(
      `SELECT id, client_id, email, name, role FROM users WHERE id=? AND deleted_at IS NULL LIMIT 1`,
      [id]
    ) as any;
    const target = rows?.[0];
    if (!target) return reply.status(404).send({ error: 'Usuário não encontrado.' });
    if (target.role === 'superadmin' || target.id === req.user.id) {
      return reply.status(403).send({ error: 'Não é permitido alterar o status de contas Superadmin.' });
    }

    await db.execute(
      `UPDATE users SET is_active=?, updated_at=NOW() WHERE id=?`,
      [v.data.is_active ? 1 : 0, id]
    );

    await insertAudit({
      userId: req.user.id,
      clientId: target.client_id ?? 'system',
      action: v.data.is_active ? 'admin_activate_user' : 'admin_deactivate_user',
      resource: target.id,
      details: { target_email: target.email, actor_email: req.user.email, is_active: v.data.is_active },
      ip: getClientIp(req),
    });

    return { ok: true, is_active: v.data.is_active };
  });

  app.post('/api/admin/users/:id/impersonate', { preHandler: requireSuperAdmin }, async (req: any, reply) => {
    const { id } = req.params;
    const v = validate(AdminImpersonateSchema, req.body);
    if ('error' in v) return reply.status(400).send({ error: v.error });

    const [rows] = await db.execute(
      `SELECT id, client_id, email, name, role, is_active
       FROM users
       WHERE id=? AND deleted_at IS NULL LIMIT 1`,
      [id]
    ) as any;
    const target = rows?.[0];
    if (!target) return reply.status(404).send({ error: 'Usuário não encontrado.' });
    if (!target.is_active) return reply.status(400).send({ error: 'Usuário inativo não pode ser impersonado.' });
    if (target.role === 'superadmin') {
      return reply.status(403).send({ error: 'Impersonate não permitido para contas Superadmin.' });
    }
    if (!target.client_id) {
      return reply.status(400).send({ error: 'Usuário sem empresa vinculada.' });
    }

    const [clients] = await db.execute(
      `SELECT id, name, plan, max_devices FROM clients WHERE id=? LIMIT 1`,
      [target.client_id]
    ) as any;
    const client = clients?.[0] ?? null;
    const planSlug = resolvePlanSlug(client?.plan);
    const features = PLAN_FEATURES[planSlug] ?? PLAN_FEATURES['Básico'];
    const ttlMinutes = 30;
    const startedAt = new Date();
    const expiresAt = new Date(startedAt.getTime() + ttlMinutes * 60_000);

    const token = jwt.sign(
      {
        id: target.id,
        email: target.email,
        name: target.name,
        role: target.role,
        client_id: target.client_id,
        impersonated_by: req.user.id,
        impersonated_by_email: req.user.email,
      },
      JWT_SECRET,
      { expiresIn: `${ttlMinutes}m` }
    );

    await insertAudit({
      userId: req.user.id,
      clientId: target.client_id,
      action: 'admin_impersonate',
      resource: target.id,
      details: {
        actor_email: req.user.email,
        actor_name: req.user.name,
        target_email: target.email,
        target_name: target.name,
        target_role: target.role,
        client_name: client?.name ?? null,
        reason: v.data.reason,
        ttl_minutes: ttlMinutes,
      },
      ip: getClientIp(req),
    });

    return {
      token,
      expires_in_minutes: ttlMinutes,
      user: {
        id: target.id,
        email: target.email,
        name: target.name,
        role: target.role,
        client_id: target.client_id,
        plan: planSlug,
        features,
      },
      client,
      plan: client ? { slug: client.plan, max_devices: client.max_devices } : null,
      impersonation: {
        actor_id: req.user.id,
        actor_email: req.user.email,
        actor_name: req.user.name,
        target_id: target.id,
        target_email: target.email,
        target_name: target.name,
        client_name: client?.name ?? 'Empresa',
        reason: v.data.reason,
        started_at: startedAt.toISOString(),
        expires_at: expiresAt.toISOString(),
      },
    };
  });

  // ══════════════════════════════════════════════════════════════
  // SUPER ADMIN — Forçar Atualização em Massa de Agentes
  // ══════════════════════════════════════════════════════════════
  // ══════════════════════════════════════════════════════════════
  // SUPER ADMIN — Frota Global Multi-Tenant (Clientes + Máquinas)
  // ══════════════════════════════════════════════════════════════
  app.get('/api/admin/fleet', { preHandler: requireSuperAdmin }, async (req: any) => {
    const clientId = String(req.query?.client_id ?? '').trim();
    const status = String(req.query?.status ?? '').trim();
    const search = String(req.query?.search ?? '').trim();

    const where: string[] = ['m.deleted_at IS NULL', "m.status != 'archived'"];
    const params: any[] = [];
    if (clientId) {
      where.push('m.client_id = ?');
      params.push(clientId);
    }
    if (status === 'online') {
      where.push("m.status = 'online'");
    } else if (status === 'offline') {
      where.push("m.status != 'online'");
    }
    if (search) {
      where.push('(m.hostname LIKE ? OR m.ip_address LIKE ? OR m.public_ip LIKE ? OR m.os_name LIKE ? OR c.name LIKE ?)');
      const like = `%${search}%`;
      params.push(like, like, like, like, like);
    }

    const [machines] = await db.execute(
      `SELECT m.id, m.client_id, COALESCE(c.name, 'Sem organização') AS client_name,
              COALESCE(c.plan, 'basico') AS client_plan, COALESCE(c.is_active, 1) AS client_active,
              m.hostname, m.os_name, m.os_version,
              m.ip_address AS ip_local, m.public_ip AS ip_public,
              m.agent_version, m.status, m.last_seen,
              COALESCE(m.uptime_hours, 0) * 3600 AS uptime_seconds,
              m.\`current_user\`
       FROM machines m
       LEFT JOIN clients c ON c.id = m.client_id
       WHERE ${where.join(' AND ')}
       ORDER BY FIELD(m.status, 'online', 'offline'), c.name ASC, m.hostname ASC
       LIMIT 500`,
      params
    ).catch((err: any) => {
      req.log?.error?.(`[ADMIN_FLEET] Erro ao listar máquinas: ${err?.message || err}`);
      return [[]];
    }) as any;

    const [byClient] = await db.execute(
      `SELECT c.id AS client_id, c.name AS client_name, c.plan AS client_plan, c.is_active,
              COUNT(m.id) AS total,
              SUM(CASE WHEN m.id IS NOT NULL AND m.status='online' THEN 1 ELSE 0 END) AS online,
              SUM(CASE WHEN m.id IS NOT NULL AND m.status!='online' THEN 1 ELSE 0 END) AS offline,
              SUM(CASE WHEN m.id IS NOT NULL AND (m.agent_version IS NULL OR m.agent_version = '' OR m.agent_version != ?) THEN 1 ELSE 0 END) AS outdated
       FROM clients c
       LEFT JOIN machines m ON m.client_id = c.id AND m.deleted_at IS NULL AND m.status != 'archived'
       WHERE c.deleted_at IS NULL
       GROUP BY c.id, c.name, c.plan, c.is_active
       HAVING c.id != 'default' OR COUNT(m.id) > 0
       ORDER BY total DESC, c.name ASC`,
      [AGENT_VERSION]
    ).catch((err: any) => {
      req.log?.error?.(`[ADMIN_FLEET] Erro ao resumir clientes: ${err?.message || err}`);
      return [[]];
    }) as any;

    return {
      target_agent_version: AGENT_VERSION,
      machines: Array.isArray(machines) ? machines : [],
      clients_summary: Array.isArray(byClient) ? byClient : [],
    };
  });

  app.post('/api/admin/agents/force-update', { preHandler: requireSuperAdmin }, async () => {
    let notified = 0;
    await db.execute("UPDATE machines SET agent_update_target=NULL WHERE agent_update_target < '2.50.50' OR agent_update_target = agent_version").catch(() => {});
    for (const socket of agentSockets.values()) {
      try {
        socket.send(JSON.stringify({ type: 'check_update' }));
        notified++;
      } catch {}
    }
    return { ok: true, notified };
  });
};
