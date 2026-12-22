// backend/src/routes/admin.routes.ts
// Spektr RMM — SuperAdmin Management (Clients, Plans, Billing, Users & Global Control)
import { FastifyPluginAsync } from 'fastify';
import { randomUUID, createHash, randomBytes } from 'crypto';
import bcrypt from 'bcrypt';
import {
  db,
  requireSuperAdmin,
  agentSockets,
  validate,
  ClientUpsertSchema,
  ClientUserCreateSchema,
  ClientKeySchema,
  PlanUpdateSchema,
  PaymentCreateSchema,
  PaymentUpdateSchema,
  sendMail,
  welcomeEmailHtml,
  generatePassword,
  n,
  toPt,
  PLAN_TO_PT,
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
      `) as any;
      if (res) clients = res;
    } catch (_) {}

    let machines = { total: 0, online: 0 };
    try {
      const [[res]] = await db.execute(`
        SELECT COUNT(*) as total, SUM(status='online') as online
        FROM machines WHERE deleted_at IS NULL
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
        FROM clients WHERE is_active=1
      `) as any;
      if (res) revenue = res;
    } catch (_) {}

    let overdue = { count: 0 };
    try {
      const [[res]] = await db.execute(`
        SELECT COUNT(DISTINCT client_id) as count
        FROM client_payments WHERE status='overdue'
      `) as any;
      if (res) overdue = res;
    } catch (_) {}

    let recent: any[] = [];
    try {
      const [res] = await db.execute(`
        SELECT id, name, contact_email as email, is_active, plan, monthly_value, created_at
        FROM clients ORDER BY created_at DESC LIMIT 6
      `) as any;
      if (res) recent = res;
    } catch {
      try {
        const [res] = await db.execute(`
          SELECT id, name, contact_email as email, is_active, plan, created_at
          FROM clients ORDER BY created_at DESC LIMIT 6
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
        `SELECT id, client_id, reference, due_date, amount, payment_method, status, paid_date, notes, created_at, updated_at
         FROM client_payments WHERE client_id=? ORDER BY due_date DESC LIMIT 36`,
        [id]
      ) as any;
      payments = r as any[];
    } catch (_) {}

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

    return { ...client, payments, users, keys, machines };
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
  // SUPER ADMIN — Planos
  // ══════════════════════════════════════════════════════════════
  app.get('/api/admin/plans', { preHandler: requireSuperAdmin }, async () => {
    const [rows] = await db.execute(
      `SELECT id, slug, name, price_monthly, max_machines, features, created_at, updated_at
       FROM plans
       ORDER BY CASE slug WHEN 'basic' THEN 1 WHEN 'intermediate' THEN 2 WHEN 'premium' THEN 3 WHEN 'enterprise' THEN 4 ELSE 5 END, price_monthly ASC`
    ) as any;
    if (!Array.isArray(rows) || rows.length === 0) return [];
    const result = await Promise.all((rows as any[]).map(async (p: any) => {
      if (!p || !p.slug) return null;
      const ptSlug = PLAN_TO_PT[p.slug] ?? p.slug;
      let activeCount = 0, totalCount = 0;
      try {
        const [ar] = await db.execute(
          `SELECT COUNT(*) as c FROM clients WHERE plan=? AND is_active=1`, [ptSlug]) as any;
        const [tr] = await db.execute(
          `SELECT COUNT(*) as c FROM clients WHERE plan=?`, [ptSlug]) as any;
        activeCount = Number((ar as any[])[0]?.c ?? 0);
        totalCount = Number((tr as any[])[0]?.c ?? 0);
      } catch (_) {}
      let features: any = {};
      try { features = typeof p.features === 'string' ? JSON.parse(p.features || '{}') : (p.features ?? {}); } catch (_) {}
      return { ...p, features, active_clients: activeCount, total_clients: totalCount };
    }));
    return result.filter(Boolean);
  });

  app.patch('/api/admin/plans/:id', { preHandler: requireSuperAdmin }, async (req: any, reply) => {
    const v = validate(PlanUpdateSchema, req.body);
    if ('error' in v) return reply.status(400).send({ error: v.error });
    const { name, max_machines, price_monthly, features } = v.data;
    await db.execute(`UPDATE plans SET name=?,max_machines=?,price_monthly=?,features=? WHERE id=?`,
      [name, max_machines, price_monthly, features ? JSON.stringify(features) : null, req.params.id]);
    return { ok: true };
  });

  // ══════════════════════════════════════════════════════════════
  // SUPER ADMIN — Pagamentos
  // ══════════════════════════════════════════════════════════════
  app.get('/api/admin/clients/:id/payments', { preHandler: requireSuperAdmin }, async (req: any) => {
    const [rows] = await db.execute(
      `SELECT id, client_id, reference, due_date, amount, payment_method, status, paid_date, notes, created_at, updated_at
       FROM client_payments WHERE client_id=? ORDER BY due_date DESC`,
      [req.params.id]
    ) as any;
    return rows;
  });

  app.post('/api/admin/clients/:id/payments', { preHandler: requireSuperAdmin }, async (req: any, reply) => {
    const v = validate(PaymentCreateSchema, req.body);
    if ('error' in v) return reply.status(400).send({ error: v.error });
    const { reference, due_date, amount, payment_method, notes } = v.data;
    const pid = randomUUID();
    await db.execute(
      `INSERT INTO client_payments (id,client_id,reference,due_date,amount,payment_method,notes) VALUES (?,?,?,?,?,?,?)`,
      [pid, req.params.id, reference, due_date, Number(amount), payment_method || null, notes || null]);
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

  // ══════════════════════════════════════════════════════════════
  // SUPER ADMIN — Forçar Atualização em Massa de Agentes
  // ══════════════════════════════════════════════════════════════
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
