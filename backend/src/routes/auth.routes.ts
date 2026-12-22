// backend/src/routes/auth.routes.ts
// Spektr RMM — Authentication, 2FA & LGPD Routes
import { FastifyPluginAsync } from 'fastify';
import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import QRCode from 'qrcode';
import { createHash, randomBytes, randomUUID } from 'crypto';
import { Secret } from 'otpauth';
import {
  db, cache, requireAuth, validate, insertAudit, getClientIp,
  LoginSchema, TwoFaLoginVerifySchema, ClientPlanSchema, RegisterPilotSchema,
  ChangePasswordSchema, TwoFaConfirmSchema, TwoFaConfirmEmailSchema, TwoFaDisableSchema,
  RefreshTokenSchema, LogoutSchema,
  CompanyUserCreateSchema, CompanyUserUpdateSchema,
  JWT_SECRET, signToken, verifyTurnstile, makeTotp, verifyTotpCode,
  generateOtpCode, generatePassword, sendMail, welcomeEmailHtml, resolvePlanSlug, PLAN_FEATURES,
} from '../lib/context';
import {
  issueRefreshToken, rotateRefreshToken, revokeRefreshToken,
  revokeTokenJti, revokeAllUserSessions,
} from '../lib/sessions';
import { recordAuthEvent } from '../lib/metrics';

function otpEmailHtml(code: string) {
  return `
    <div style="font-family: Arial, sans-serif; max-width: 480px; margin: 0 auto; color: #1a1a2e;">
      <h2>Código de acesso</h2>
      <p>Use o código abaixo para concluir seu login na Spektr RMM:</p>
      <p style="font-size: 32px; font-weight: bold; letter-spacing: 8px; text-align:center; background:#f5f5f5; border-radius:8px; padding:16px;">${code}</p>
      <p style="color:#666; font-size:13px;">Válido por 5 minutos. Se não foi você, ignore este email.</p>
    </div>
  `;
}

const ALL_PLATFORM_FEATURES: string[] = Object.values(PLAN_FEATURES)
  .flat()
  .filter((v, i, a) => a.indexOf(v) === i);

async function finishLogin(user: any, clientIp = '127.0.0.1', userAgent = '') {
  await db.execute('UPDATE users SET last_login=NOW() WHERE id=?', [user.id]);
  recordAuthEvent('login');
  await insertAudit({
    userId: user.id,
    clientId: user.client_id ?? 'system',
    action: 'login',
    resource: user.email,
    details: { role: user.role, name: user.name },
    ip: clientIp,
  }).catch(() => {});
  const isSuperAdmin = user.role === 'superadmin';
  let client = null;
  let plan = null;
  if (!isSuperAdmin && user.client_id) {
    const [clients] = await db.execute(`SELECT id,name,plan,max_devices FROM clients WHERE id=?`, [user.client_id]) as any;
    if (clients.length) {
      client = clients[0];
      plan = { slug: client.plan, max_devices: client.max_devices };
    }
  }
  const token = signToken({ id: user.id, email: user.email, name: user.name, role: user.role, client_id: user.client_id ?? null });
  let refreshToken: string | undefined;
  try {
    const issued = await issueRefreshToken(
      { userId: user.id, clientId: user.client_id ?? null, ip: clientIp, userAgent },
      db
    );
    refreshToken = issued.refreshToken;
  } catch {
    // Non-fatal if user_refresh_tokens table is still initializing
  }
  const planSlug: string | null = isSuperAdmin ? null : resolvePlanSlug(client?.plan);
  const features: string[] = isSuperAdmin
    ? ALL_PLATFORM_FEATURES
    : (PLAN_FEATURES[planSlug ?? 'Básico'] ?? PLAN_FEATURES['Básico']);
  return {
    token,
    ...(refreshToken ? { refresh_token: refreshToken } : {}),
    user: {
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      client_id: isSuperAdmin ? null : user.client_id,
      plan: planSlug,
      features,
    },
    client,
    plan,
    must_change_password: !!user.must_change_password,
    consent_required: !user.lgpd_consent_at || !user.tos_accepted_at,
  };
}

export const authRoutes: FastifyPluginAsync = async (app) => {
  // ══════════════════════════════════════════════════════════════
  // SELF-SERVICE PILOT SIGNUP (14 dias grátis / até 10 endpoints)
  // ══════════════════════════════════════════════════════════════
  app.post('/api/auth/register', { config: { rateLimit: { max: 5, timeWindow: '15 minutes' } } }, async (req: any, reply) => {
    const v = validate(RegisterPilotSchema, req.body);
    if ('error' in v) return reply.status(400).send({ error: v.error });
    const { company_name, name, email, password, cnpj, phone, turnstile_token } = v.data;
    const cleanEmail = email.toLowerCase();
    const clientIp = getClientIp(req);

    if (!(await verifyTurnstile(turnstile_token ?? undefined, clientIp))) {
      return reply.status(403).send({ error: 'Verificação anti-bot falhou, recarregue a página.' });
    }

    const [existing]: any = await db.execute(`SELECT id FROM users WHERE email=? LIMIT 1`, [cleanEmail]);
    if (existing?.length) {
      return reply.status(409).send({ error: 'Este e-mail já está cadastrado. Faça login ou recupere sua senha.' });
    }

    const clientId = randomUUID();
    const userId = randomUUID();
    const keyId = randomUUID();
    const rawAgentKey = randomBytes(16).toString('hex');
    const apiKeyHash = createHash('sha256').update(rawAgentKey).digest('hex');
    const pwdHash = await bcrypt.hash(password, 12);

    await db.execute(
      `INSERT INTO clients (id, name, cnpj, plan, max_devices, api_key_hash, contact_email, is_active)
       VALUES (?, ?, ?, 'profissional', 10, ?, ?, 1)`,
      [clientId, company_name, cnpj || '00.000.000/0000-00', apiKeyHash, cleanEmail]
    );

    await db.execute(
      `INSERT INTO users (id, client_id, email, name, role, pwd_hash, is_active, must_change_password, lgpd_consent_at, tos_accepted_at)
       VALUES (?, ?, ?, ?, 'admin', ?, 1, 0, NOW(), NOW())`,
      [userId, clientId, cleanEmail, name, pwdHash]
    );

    await db.execute(
      `INSERT INTO agent_keys (id, client_id, key_value, label, is_active)
       VALUES (?, ?, ?, 'Chave Inicial (Piloto 14 dias)', 1)`,
      [keyId, clientId, rawAgentKey]
    ).catch(() => {});

    await insertAudit({
      userId,
      clientId,
      action: 'pilot_register',
      resource: cleanEmail,
      details: { company_name, name, phone: phone || null, plan: 'profissional', max_devices: 10 },
      ip: clientIp,
    }).catch(() => {});

    sendMail(
      cleanEmail,
      `⚡ Bem-vindo ao Spektr RMM — Piloto 14 dias ativado (${company_name})`,
      welcomeEmailHtml(company_name, cleanEmail, '(definida por você no cadastro)')
    ).catch(() => {});

    const session = await finishLogin(
      {
        id: userId,
        client_id: clientId,
        email: cleanEmail,
        name,
        role: 'admin',
        must_change_password: 0,
        lgpd_consent_at: new Date(),
        tos_accepted_at: new Date(),
      },
      clientIp,
      String(req.headers['user-agent'] ?? '')
    );

    return reply.status(201).send({
      ...session,
      agent_key: rawAgentKey,
      pilot_days: 14,
      max_devices: 10,
    });
  });

  app.post('/api/auth/login', { config: { rateLimit: { max: 5, timeWindow: '1 minute' } } }, async (req: any, reply) => {
    const v = validate(LoginSchema, req.body);
    if ('error' in v) return reply.status(400).send({ error: v.error });
    const { email, password, turnstile_token } = v.data;
    const clientIp = getClientIp(req);
    if (!(await verifyTurnstile(turnstile_token ?? undefined, clientIp))) {
      return reply.status(403).send({ error: 'Verificação anti-bot falhou, recarregue a página' });
    }
    let users: any[];
    try {
      const [rows] = await db.execute(
        `SELECT id, client_id, email, name, role, pwd_hash, totp_secret, mfa_method, must_change_password, lgpd_consent_at, tos_accepted_at
         FROM users WHERE email=? AND is_active=1 AND deleted_at IS NULL`,
        [email]
      ) as any;
      users = rows;
    } catch (err: any) {
      req.log.error(`[AUTH] Falha ao consultar banco no login: ${err.message}`);
      return reply.status(503).send({
        error: `Falha na conexão com o banco de dados (${err.code ?? err.message}). Verifique a conectividade com o banco de dados.`
      });
    }
    if (!users.length) return reply.status(401).send({ error: 'Credenciais inválidas' });
    const user = users[0];
    const valid = await bcrypt.compare(password, user.pwd_hash);
    if (!valid) return reply.status(401).send({ error: 'Credenciais inválidas' });

    if (user.mfa_method === 'email') {
      const code = generateOtpCode();
      const codeHash = createHash('sha256').update(code).digest('hex');
      const pending_token = jwt.sign({ id: user.id, pending2fa: true, method: 'email', codeHash }, JWT_SECRET, { expiresIn: '5m' });
      await sendMail(user.email, 'Seu código de acesso — Spektr RMM', otpEmailHtml(code));
      return { requires_2fa: true, pending_token, method: 'email' };
    }
    if (user.mfa_method === 'totp' && user.totp_secret) {
      const pending_token = jwt.sign({ id: user.id, pending2fa: true, method: 'totp' }, JWT_SECRET, { expiresIn: '5m' });
      return { requires_2fa: true, pending_token, method: 'totp' };
    }
    return finishLogin(user, clientIp, String(req.headers['user-agent'] ?? ''));
  });

  app.post('/api/auth/2fa/login-verify', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (req: any, reply) => {
    const v = validate(TwoFaLoginVerifySchema, req.body);
    if ('error' in v) return reply.status(400).send({ error: v.error });
    const { pending_token, code } = v.data;
    const clientIp = getClientIp(req);
    let payload: any;
    try {
      payload = jwt.verify(pending_token, JWT_SECRET);
    } catch {
      return reply.status(401).send({ error: 'Sessão de login expirada, faça login novamente' });
    }
    if (!payload?.pending2fa) return reply.status(401).send({ error: 'Token inválido' });

    if (payload.method === 'email') {
      const codeHash = createHash('sha256').update(String(code).replace(/\s/g, '')).digest('hex');
      if (codeHash !== payload.codeHash) return reply.status(401).send({ error: 'Código incorreto' });
      const [users2] = await db.execute(
        `SELECT id, client_id, email, name, role, must_change_password, lgpd_consent_at, tos_accepted_at
         FROM users WHERE id=? AND is_active=1 AND deleted_at IS NULL`,
        [payload.id]
      ) as any;
      if (!users2.length) return reply.status(401).send({ error: 'Usuário inválido' });
      return finishLogin(users2[0], clientIp, String(req.headers['user-agent'] ?? ''));
    }

    const [users2] = await db.execute(
      `SELECT id, client_id, email, name, role, totp_secret, must_change_password, lgpd_consent_at, tos_accepted_at
       FROM users WHERE id=? AND is_active=1 AND deleted_at IS NULL`,
      [payload.id]
    ) as any;
    if (!users2.length || !users2[0].totp_secret) return reply.status(401).send({ error: 'Usuário inválido' });
    const user2 = users2[0];
    if (!verifyTotpCode(user2.totp_secret, code)) return reply.status(401).send({ error: 'Código incorreto' });
    return finishLogin(user2, clientIp, String(req.headers['user-agent'] ?? ''));
  });

  // ── Refresh Token Rotation & Session Revocation ──────────────
  app.post('/api/auth/refresh', { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }, async (req: any, reply) => {
    const v = validate(RefreshTokenSchema, req.body);
    if ('error' in v) return reply.status(400).send({ error: v.error });

    const clientIp = getClientIp(req);
    const userAgent = String(req.headers['user-agent'] ?? '');
    const rotated = await rotateRefreshToken(
      v.data.refresh_token,
      { ip: clientIp, userAgent },
      { dbClient: db, cacheClient: cache }
    );

    if (!rotated.ok) {
      if (rotated.reason === 'reuse_detected' && rotated.userId) {
        await insertAudit({
          userId: rotated.userId,
          clientId: 'system',
          action: 'refresh_token_reuse_detected',
          resource: rotated.familyId ?? rotated.userId,
          details: { action_taken: 'family_and_sessions_revoked' },
          ip: clientIp,
        }).catch(() => {});
      }
      return reply.status(401).send({ error: 'Sessão expirada ou revogada. Faça login novamente.' });
    }

    const [users] = await db.execute(
      `SELECT id, client_id, email, name, role, is_active, deleted_at
       FROM users WHERE id=? AND is_active=1 AND deleted_at IS NULL LIMIT 1`,
      [rotated.userId]
    ) as any;
    const user = users?.[0];
    if (!user) {
      await revokeAllUserSessions(rotated.userId, { cacheClient: cache, dbClient: db });
      return reply.status(401).send({ error: 'Usuário inativo' });
    }

    let client = null;
    let plan = null;
    const isSuperAdmin = user.role === 'superadmin';
    if (!isSuperAdmin && user.client_id) {
      const [clients] = await db.execute(`SELECT id,name,plan,max_devices FROM clients WHERE id=?`, [user.client_id]) as any;
      if (clients.length) {
        client = clients[0];
        plan = { slug: client.plan, max_devices: client.max_devices };
      }
    }

    const token = signToken({
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      client_id: user.client_id ?? null,
    });
    const planSlug: string | null = isSuperAdmin ? null : resolvePlanSlug(client?.plan);
    const features = isSuperAdmin
      ? ALL_PLATFORM_FEATURES
      : (PLAN_FEATURES[planSlug ?? 'Básico'] ?? PLAN_FEATURES['Básico']);
    recordAuthEvent('refresh');

    return {
      token,
      refresh_token: rotated.refreshToken,
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
        client_id: isSuperAdmin ? null : user.client_id,
        plan: planSlug,
        features,
      },
      client,
      plan,
    };
  });

  app.post('/api/auth/logout', { preHandler: requireAuth }, async (req: any) => {
    const parsed = LogoutSchema.safeParse(req.body ?? {});
    await revokeTokenJti(req.user?.jti, req.user?.exp, cache);
    if (parsed.success && parsed.data.refresh_token) {
      await revokeRefreshToken(parsed.data.refresh_token, db);
    }
    recordAuthEvent('logout');
    await insertAudit({
      userId: req.user.id,
      clientId: req.user.client_id ?? 'system',
      action: 'logout',
      resource: req.user.email ?? req.user.id,
      ip: getClientIp(req),
    }).catch(() => {});
    return { ok: true };
  });

  app.post('/api/auth/logout-all', { preHandler: requireAuth }, async (req: any) => {
    await revokeAllUserSessions(req.user.id, { cacheClient: cache, dbClient: db });
    recordAuthEvent('logout_all');
    await insertAudit({
      userId: req.user.id,
      clientId: req.user.client_id ?? 'system',
      action: 'logout_all_sessions',
      resource: req.user.email ?? req.user.id,
      ip: getClientIp(req),
    }).catch(() => {});
    return { ok: true };
  });

  app.get('/api/auth/me', { preHandler: requireAuth }, async (req: any) => {
    const [rows] = await db.execute(
      `SELECT u.id,u.email,u.name,u.role,u.client_id,u.last_login,
              c.name as client_name, COALESCE(c.plan,'Básico') as plan, c.max_devices
       FROM users u LEFT JOIN clients c ON c.id=u.client_id WHERE u.id=?`,
      [req.user.id]
    ) as any;
    const u = rows[0];
    if (!u) return null;
    if (u.role === 'superadmin') {
      return {
        ...u,
        client_id: null,
        client_name: null,
        plan: null,
        max_devices: null,
        features: ALL_PLATFORM_FEATURES,
      };
    }
    const plan: string = resolvePlanSlug(u.plan);
    const features: string[] = PLAN_FEATURES[plan] ?? PLAN_FEATURES['Básico'];
    return { ...u, plan, features };
  });

  app.patch('/api/client/plan', { preHandler: requireAuth }, async (req: any, reply) => {
    const role = req.user?.role;
    if (!['superadmin', 'owner', 'admin'].includes(role)) {
      return reply.status(403).send({ error: 'Apenas Administradores ou Proprietários podem alterar o plano da organização.' });
    }
    if (role === 'superadmin' && (!req.user.client_id || req.user.client_id === 'default')) {
      return reply.status(400).send({ error: 'Conta proprietária da plataforma não possui plano comercial vinculado.' });
    }
    const v = validate(ClientPlanSchema, req.body);
    if ('error' in v) return reply.status(400).send({ error: v.error });
    const { plan } = v.data;
    if (!req.user.client_id) return { error: 'Sem cliente associado' };
    await db.execute('UPDATE clients SET plan=? WHERE id=?', [plan, req.user.client_id]);
    const features = PLAN_FEATURES[plan] ?? PLAN_FEATURES['Básico'];
    return { plan, features };
  });

  app.post('/api/auth/change-password', { preHandler: requireAuth }, async (req: any, reply) => {
    const v = validate(ChangePasswordSchema, req.body);
    if ('error' in v) return reply.status(400).send({ error: v.error });
    const { current_password, new_password } = v.data;
    const [users] = await db.execute(
      'SELECT id, client_id, email, name, role, pwd_hash FROM users WHERE id=?',
      [req.user.id]
    ) as any;
    if (!users.length) return reply.status(404).send({ error: 'Usuário não encontrado' });
    const u = users[0];
    const valid = await bcrypt.compare(current_password, u.pwd_hash);
    if (!valid) return reply.status(401).send({ error: 'Senha atual incorreta' });
    const hash = await bcrypt.hash(new_password, 12);
    await db.execute('UPDATE users SET pwd_hash=?, must_change_password=0 WHERE id=?', [hash, req.user.id]);

    // Revoke all previously issued tokens & refresh sessions, then issue a fresh pair for this caller
    const nowSec = Math.floor(Date.now() / 1000);
    await revokeAllUserSessions(req.user.id, { cacheClient: cache, dbClient: db }, nowSec);
    const freshToken = signToken({
      id: u.id,
      email: u.email,
      name: u.name,
      role: u.role,
      client_id: u.client_id ?? null,
    });
    let freshRefresh: string | undefined;
    try {
      const issued = await issueRefreshToken(
        {
          userId: u.id,
          clientId: u.client_id ?? null,
          ip: getClientIp(req),
          userAgent: String(req.headers['user-agent'] ?? ''),
        },
        db
      );
      freshRefresh = issued.refreshToken;
    } catch {
      // Non-fatal
    }
    return { ok: true, token: freshToken, ...(freshRefresh ? { refresh_token: freshRefresh } : {}) };
  });

  app.get('/api/auth/2fa/status', { preHandler: requireAuth }, async (req: any) => {
    const [rows] = await db.execute('SELECT mfa_method FROM users WHERE id=?', [req.user.id]) as any;
    const method = rows[0]?.mfa_method ?? null;
    return { enabled: !!method, method };
  });

  app.post('/api/auth/2fa/setup', { preHandler: requireAuth }, async (req: any) => {
    const totp = makeTotp(req.user.email);
    const secret = (totp.secret as InstanceType<typeof Secret>).base32;
    const qr_data_url = await QRCode.toDataURL(totp.toString());
    return { secret, qr_data_url };
  });

  app.post('/api/auth/2fa/confirm', { preHandler: requireAuth }, async (req: any, reply) => {
    const v = validate(TwoFaConfirmSchema, req.body);
    if ('error' in v) return reply.status(400).send({ error: v.error });
    const { secret, code } = v.data;
    if (!verifyTotpCode(secret, code)) return reply.status(401).send({ error: 'Código incorreto' });
    await db.execute('UPDATE users SET totp_secret=?, mfa_method=\'totp\' WHERE id=?', [secret, req.user.id]);
    return { ok: true };
  });

  app.post('/api/auth/2fa/setup-email', { preHandler: requireAuth }, async (req: any, reply) => {
    const code = generateOtpCode();
    const codeHash = createHash('sha256').update(code).digest('hex');
    const confirm_token = jwt.sign({ id: req.user.id, purpose: 'email2fa_confirm', codeHash }, JWT_SECRET, { expiresIn: '10m' });
    const sent = await sendMail(req.user.email, 'Confirme seu email para 2FA — Spektr RMM', otpEmailHtml(code));
    if (!sent) return reply.status(500).send({ error: 'Falha ao enviar email. Verifique a configuração SMTP.' });
    return { confirm_token };
  });

  app.post('/api/auth/2fa/confirm-email', { preHandler: requireAuth }, async (req: any, reply) => {
    const v = validate(TwoFaConfirmEmailSchema, req.body);
    if ('error' in v) return reply.status(400).send({ error: v.error });
    const { confirm_token, code } = v.data;
    let payload: any;
    try {
      payload = jwt.verify(confirm_token, JWT_SECRET);
    } catch {
      return reply.status(401).send({ error: 'Código expirado, peça um novo' });
    }
    if (payload?.purpose !== 'email2fa_confirm' || payload.id !== req.user.id) return reply.status(401).send({ error: 'Token inválido' });
    const codeHash = createHash('sha256').update(String(code).replace(/\s/g, '')).digest('hex');
    if (codeHash !== payload.codeHash) return reply.status(401).send({ error: 'Código incorreto' });
    await db.execute('UPDATE users SET mfa_method=\'email\', totp_secret=NULL WHERE id=?', [req.user.id]);
    return { ok: true };
  });

  app.post('/api/auth/2fa/disable', { preHandler: requireAuth }, async (req: any, reply) => {
    const v = validate(TwoFaDisableSchema, req.body);
    if ('error' in v) return reply.status(400).send({ error: v.error });
    const { password } = v.data;
    const [users] = await db.execute('SELECT pwd_hash FROM users WHERE id=?', [req.user.id]) as any;
    if (!users.length) return reply.status(404).send({ error: 'Usuário não encontrado' });
    const valid = await bcrypt.compare(password, users[0].pwd_hash);
    if (!valid) return reply.status(401).send({ error: 'Senha incorreta' });
    await db.execute('UPDATE users SET totp_secret=NULL, mfa_method=NULL WHERE id=?', [req.user.id]);
    return { ok: true };
  });

  app.post('/api/auth/consent', { preHandler: requireAuth }, async (req: any) => {
    await db.execute('UPDATE users SET lgpd_consent_at=NOW(), tos_accepted_at=NOW() WHERE id=?', [req.user.id]);
    return { ok: true };
  });

  app.get('/api/auth/me/export', { preHandler: requireAuth }, async (req: any) => {
    const [users] = await db.execute(
      `SELECT id,email,name,role,client_id,mfa_method,last_login,created_at,lgpd_consent_at,tos_accepted_at FROM users WHERE id=?`,
      [req.user.id]
    ) as any;
    const [auditEntries] = await db.execute(
      `SELECT action,resource_type,resource_id,actor_ip,created_at FROM audit_log WHERE actor_id=? ORDER BY created_at DESC LIMIT 500`,
      [req.user.id]
    ) as any;
    let client = null;
    if (req.user.client_id) {
      const [rows] = await db.execute(`SELECT name,contact_email,contact_phone,cnpj FROM clients WHERE id=?`, [req.user.client_id]) as any;
      client = rows[0] ?? null;
    }
    return {
      exported_at: new Date().toISOString(),
      user: users[0] ?? null,
      client,
      audit_history: auditEntries,
    };
  });

  // ══════════════════════════════════════════════════════════════
  // GESTÃO DE EQUIPE & ACESSOS DA EMPRESA (RBAC Tenant-Scoped)
  // Permite que o Master da Empresa (owner), Admin da Empresa (admin)
  // ou SuperAdmin criem e gerenciem usuários de controle da empresa
  // SEM conceder privilégios de SuperAdmin global.
  // ══════════════════════════════════════════════════════════════
  const MANAGER_ROLES = new Set(['superadmin', 'owner', 'admin']);

  async function resolveCompanyClientId(req: any, requestedClientId?: string | null): Promise<string | null> {
    if (req.user?.role === 'superadmin') {
      const candidate = (requestedClientId || req.user?.client_id || '').trim();
      if (candidate) return candidate;
      const [first] = await db.execute(
        `SELECT id FROM clients WHERE is_active=1 ORDER BY created_at ASC LIMIT 1`
      ) as any;
      return first?.[0]?.id ?? null;
    }
    return req.user?.client_id ?? null;
  }

  function requireCompanyManager(req: any, reply: any): boolean {
    if (!MANAGER_ROLES.has(req.user?.role)) {
      reply.status(403).send({ error: 'Apenas o Master ou Administrador da empresa pode gerenciar acessos.' });
      return false;
    }
    return true;
  }

  // Listar usuários da empresa
  app.get('/api/company/users', { preHandler: requireAuth }, async (req: any, reply) => {
    if (!requireCompanyManager(req, reply)) return;
    const isSuperAdmin = req.user.role === 'superadmin';
    const targetClientId = await resolveCompanyClientId(req, (req.query as any)?.client_id);
    if (!targetClientId) return reply.status(400).send({ error: 'Empresa não associada à conta.' });

    const [clientRows] = await db.execute(
      `SELECT id, name, plan, max_devices FROM clients WHERE id=? LIMIT 1`,
      [targetClientId]
    ) as any;
    const company = clientRows[0] ?? { id: targetClientId, name: 'Empresa', plan: 'empresarial', max_devices: null };

    // Não-superadmin não visualiza contas superadmin globais
    const roleFilter = isSuperAdmin ? '' : `AND role != 'superadmin'`;
    const [users] = await db.execute(
      `SELECT id, name, email, role, is_active, mfa_method, must_change_password, last_login, created_at
       FROM users
       WHERE client_id=? AND deleted_at IS NULL ${roleFilter}
       ORDER BY FIELD(role, 'superadmin', 'owner', 'admin', 'technician', 'viewer'), created_at ASC`,
      [targetClientId]
    ) as any;

    let companies: any[] | undefined;
    if (isSuperAdmin) {
      const [cRows] = await db.execute(
        `SELECT id, name, plan FROM clients WHERE is_active=1 AND id != 'default' AND deleted_at IS NULL ORDER BY name ASC`
      ) as any;
      companies = cRows;
    }

    return {
      company: { ...company, plan: resolvePlanSlug(company.plan) },
      users,
      ...(companies ? { companies } : {}),
    };
  });

  // Criar usuário da empresa (Master / Admin / Técnico / Visualizador)
  app.post('/api/company/users', { preHandler: requireAuth }, async (req: any, reply) => {
    if (!requireCompanyManager(req, reply)) return;
    const v = validate(CompanyUserCreateSchema, req.body);
    if ('error' in v) return reply.status(400).send({ error: v.error });

    const { email, name, role } = v.data;
    const callerRole = req.user.role;
    if (role === 'owner' && callerRole !== 'superadmin') {
      return reply.status(403).send({ error: 'O usuário Master da empresa é criado exclusivamente pela equipe Spektr.' });
    }
    if (role === 'admin' && !['superadmin', 'owner'].includes(callerRole)) {
      return reply.status(403).send({ error: 'Apenas o Master da empresa ou a Spektr pode criar Administradores de apoio.' });
    }

    const targetClientId = await resolveCompanyClientId(req, v.data.client_id);
    if (!targetClientId) return reply.status(400).send({ error: 'Empresa não associada à conta.' });

    const [clientRows] = await db.execute(
      `SELECT id, name FROM clients WHERE id=? AND is_active=1 LIMIT 1`,
      [targetClientId]
    ) as any;
    if (!clientRows.length) return reply.status(404).send({ error: 'Empresa não encontrada ou inativa.' });

    const customPwd = v.data.password && v.data.password.length >= 8 ? v.data.password : null;
    const password = customPwd ?? generatePassword();
    const hash = await bcrypt.hash(password, 10);
    const userId = randomUUID();
    const mustChange = customPwd ? 0 : 1;

    try {
      await db.execute(
        `INSERT INTO users (id, client_id, email, name, pwd_hash, role, is_active, must_change_password)
         VALUES (?, ?, ?, ?, ?, ?, 1, ?)`,
        [userId, targetClientId, email.toLowerCase(), name, hash, role, mustChange]
      );
    } catch (e: any) {
      if (e.code === 'ER_DUP_ENTRY') {
        return reply.status(409).send({ error: 'Este e-mail já está cadastrado na plataforma.' });
      }
      throw e;
    }

    const companyName = clientRows[0].name;
    const emailSent = await sendMail(
      email.toLowerCase(),
      `Seu acesso à Spektr RMM — ${companyName}`,
      welcomeEmailHtml(companyName, email.toLowerCase(), password)
    ).catch(() => false);

    await insertAudit({
      userId: req.user.id,
      clientId: targetClientId,
      action: 'company_user_create',
      resource: userId,
      details: { email: email.toLowerCase(), name, role, company: companyName },
      ip: getClientIp(req),
    }).catch(() => {});

    return reply.status(201).send({
      id: userId,
      name,
      email: email.toLowerCase(),
      role,
      client_id: targetClientId,
      initial_password: password,
      must_change_password: !!mustChange,
      email_sent: !!emailSent,
    });
  });

  // Atualizar papel, nome ou status ativo/suspenso de usuário da empresa
  app.patch('/api/company/users/:id', { preHandler: requireAuth }, async (req: any, reply) => {
    if (!requireCompanyManager(req, reply)) return;
    const v = validate(CompanyUserUpdateSchema, req.body);
    if ('error' in v) return reply.status(400).send({ error: v.error });

    const targetId = req.params.id;
    const callerRole = req.user.role;
    const isSuperAdmin = callerRole === 'superadmin';
    const targetClientId = await resolveCompanyClientId(req, (req.query as any)?.client_id);

    const [rows] = await db.execute(
      `SELECT id, client_id, email, name, role, is_active FROM users WHERE id=? AND deleted_at IS NULL LIMIT 1`,
      [targetId]
    ) as any;
    const target = rows[0];
    if (!target) return reply.status(404).send({ error: 'Usuário não encontrado.' });
    if (!isSuperAdmin && target.client_id !== targetClientId) {
      return reply.status(403).send({ error: 'Acesso negado a usuário de outra empresa.' });
    }
    if (target.role === 'superadmin') {
      return reply.status(403).send({ error: 'Contas SuperAdmin não podem ser alteradas por esta tela.' });
    }
    if (targetId === req.user.id && (v.data.is_active === false || (v.data.role && v.data.role !== target.role))) {
      return reply.status(400).send({ error: 'Você não pode desativar ou rebaixar a própria conta.' });
    }
    if (!isSuperAdmin && (target.role === 'owner' || v.data.role === 'owner')) {
      return reply.status(403).send({ error: 'Contas Master da empresa são gerenciadas exclusivamente pela Spektr.' });
    }
    if (callerRole === 'admin' && (target.role === 'admin' || v.data.role === 'admin')) {
      return reply.status(403).send({ error: 'Apenas o Master da empresa pode gerenciar Administradores de apoio.' });
    }

    const nextName = v.data.name ?? target.name;
    const nextRole = v.data.role ?? target.role;
    const nextActive = v.data.is_active !== undefined ? (v.data.is_active ? 1 : 0) : target.is_active;

    await db.execute(
      `UPDATE users SET name=?, role=?, is_active=? WHERE id=? AND client_id=?`,
      [nextName, nextRole, nextActive, targetId, target.client_id]
    );

    await insertAudit({
      userId: req.user.id,
      clientId: target.client_id,
      action: 'company_user_update',
      resource: targetId,
      details: { email: target.email, from_role: target.role, to_role: nextRole, is_active: !!nextActive },
      ip: getClientIp(req),
    }).catch(() => {});

    return { ok: true, id: targetId, name: nextName, role: nextRole, is_active: !!nextActive };
  });

  // Gerar nova senha temporária para usuário da empresa
  app.post('/api/company/users/:id/reset-password', { preHandler: requireAuth }, async (req: any, reply) => {
    if (!requireCompanyManager(req, reply)) return;
    const targetId = req.params.id;
    const callerRole = req.user.role;
    const isSuperAdmin = callerRole === 'superadmin';
    const targetClientId = await resolveCompanyClientId(req, (req.query as any)?.client_id);

    const [rows] = await db.execute(
      `SELECT u.id, u.client_id, u.email, u.name, u.role, c.name as company_name
       FROM users u LEFT JOIN clients c ON c.id=u.client_id
       WHERE u.id=? AND u.deleted_at IS NULL LIMIT 1`,
      [targetId]
    ) as any;
    const target = rows[0];
    if (!target) return reply.status(404).send({ error: 'Usuário não encontrado.' });
    if (!isSuperAdmin && target.client_id !== targetClientId) {
      return reply.status(403).send({ error: 'Acesso negado.' });
    }
    if (target.role === 'superadmin') {
      return reply.status(403).send({ error: 'Não é permitido redefinir senha de SuperAdmin por esta rota.' });
    }
    if (!isSuperAdmin && target.role === 'owner') {
      return reply.status(403).send({ error: 'A senha do Master da empresa é gerenciada exclusivamente pela Spektr.' });
    }
    if (callerRole === 'admin' && target.role === 'admin') {
      return reply.status(403).send({ error: 'Apenas o Master da empresa pode redefinir a senha de Administradores de apoio.' });
    }

    const tempPassword = generatePassword();
    const hash = await bcrypt.hash(tempPassword, 10);
    await db.execute(
      `UPDATE users SET pwd_hash=?, must_change_password=1 WHERE id=? AND client_id=?`,
      [hash, targetId, target.client_id]
    );

    const emailSent = await sendMail(
      target.email,
      `Senha redefinida — Spektr RMM`,
      welcomeEmailHtml(target.company_name ?? 'Spektr RMM', target.email, tempPassword)
    ).catch(() => false);

    await insertAudit({
      userId: req.user.id,
      clientId: target.client_id,
      action: 'company_user_reset_password',
      resource: targetId,
      details: { email: target.email },
      ip: getClientIp(req),
    }).catch(() => {});

    return { ok: true, temporary_password: tempPassword, email_sent: !!emailSent };
  });

  // Remover acesso (soft-delete) de usuário da empresa
  app.delete('/api/company/users/:id', { preHandler: requireAuth }, async (req: any, reply) => {
    if (!requireCompanyManager(req, reply)) return;
    const targetId = req.params.id;
    const callerRole = req.user.role;
    const isSuperAdmin = callerRole === 'superadmin';
    const targetClientId = await resolveCompanyClientId(req, (req.query as any)?.client_id);

    if (targetId === req.user.id) {
      return reply.status(400).send({ error: 'Você não pode remover a própria conta.' });
    }

    const [rows] = await db.execute(
      `SELECT id, client_id, email, role FROM users WHERE id=? AND deleted_at IS NULL LIMIT 1`,
      [targetId]
    ) as any;
    const target = rows[0];
    if (!target) return reply.status(404).send({ error: 'Usuário não encontrado.' });
    if (!isSuperAdmin && target.client_id !== targetClientId) {
      return reply.status(403).send({ error: 'Acesso negado.' });
    }
    if (target.role === 'superadmin') {
      return reply.status(403).send({ error: 'Contas SuperAdmin não podem ser removidas por esta rota.' });
    }
    if (!isSuperAdmin && target.role === 'owner') {
      return reply.status(403).send({ error: 'Contas Master da empresa só podem ser removidas pela Spektr.' });
    }
    if (callerRole === 'admin' && target.role === 'admin') {
      return reply.status(403).send({ error: 'Apenas o Master da empresa pode remover Administradores de apoio.' });
    }

    await db.execute(
      `UPDATE users SET is_active=0, deleted_at=NOW() WHERE id=? AND client_id=?`,
      [targetId, target.client_id]
    );

    await insertAudit({
      userId: req.user.id,
      clientId: target.client_id,
      action: 'company_user_delete',
      resource: targetId,
      details: { email: target.email, role: target.role },
      ip: getClientIp(req),
    }).catch(() => {});

    return { ok: true };
  });
};
