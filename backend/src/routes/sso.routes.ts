// backend/src/routes/sso.routes.ts
// Spektr RMM — Enterprise SSO OIDC Routes (Microsoft Entra ID, Google Workspace & Generic OIDC)
import { FastifyPluginAsync } from 'fastify';
import { randomBytes, randomUUID } from 'crypto';
import bcrypt from 'bcrypt';
import {
  db, cache, requireAuth, validate, insertAudit, getClientIp,
  SsoProviderUpsertSchema, signToken, resolvePlanSlug, PLAN_FEATURES,
} from '../lib/context';
import {
  generatePkcePair,
  normalizeIssuerUrl,
  fetchOidcDiscovery,
  buildOidcAuthorizeUrl,
  exchangeOidcCode,
  validateOidcIdentity,
  type SsoProviderType,
} from '../lib/oidc';
import { issueRefreshToken } from '../lib/sessions';
import { recordAuthEvent } from '../lib/metrics';
import { isSafeWebhookUrl } from '../lib/url-safety';

const STATE_TTL_SECONDS = 600;

export const ssoRoutes: FastifyPluginAsync = async (app) => {
  async function requireAdmin(req: any, reply: any) {
    await requireAuth(req, reply);
    if (reply.sent) return;
    if (!['superadmin', 'owner', 'admin'].includes(req.user?.role)) {
      return reply.status(403).send({ error: 'Apenas Administradores podem gerenciar provedores SSO.' });
    }
  }

  function resolveApiOrigin(req: any): string {
    const rawHost = (req.headers['host'] as string) ?? `localhost:${process.env.PORT ?? 3001}`;
    const safeHost = rawHost.includes('objetivaatacadista.com.br') ? 'api-spektr.objetivaatacadista.com.br' : rawHost;
    const proto = rawHost.includes('objetivaatacadista.com.br')
      ? 'https'
      : ((req.headers['x-forwarded-proto'] as string) ?? req.protocol ?? 'http');
    return `${proto}://${safeHost}`;
  }

  function resolveFrontendOrigin(): string {
    return (process.env.FRONTEND_URL || 'https://spektr.objetivaatacadista.com.br').replace(/\/+$/, '');
  }

  // ── Gestão de Provedores SSO (Admin) ─────────────────────────
  app.get('/api/sso/providers', { preHandler: requireAdmin }, async (req: any) => {
    const cid = req.user.role === 'superadmin' ? null : req.user.client_id;
    const [rows] = await db.execute(
      `SELECT id, client_id, provider_type, display_name, issuer_url, oauth_client_id,
              allowed_domains, auto_provision, default_role, enabled, created_at, updated_at
       FROM sso_providers
       ${cid ? 'WHERE client_id=?' : ''}
       ORDER BY created_at DESC`,
      cid ? [cid] : []
    ) as any;
    return (rows ?? []).map((r: any) => ({
      ...r,
      allowed_domains: typeof r.allowed_domains === 'string' ? JSON.parse(r.allowed_domains) : (r.allowed_domains ?? []),
    }));
  });

  app.post('/api/sso/providers', { preHandler: requireAdmin }, async (req: any, reply) => {
    const v = validate(SsoProviderUpsertSchema, req.body);
    if ('error' in v) return reply.status(400).send({ error: v.error });

    const clientId = req.user.client_id ?? (req.body as any)?.client_id;
    if (!clientId) return reply.status(400).send({ error: 'Organização (client_id) obrigatória para configurar SSO.' });

    const issuerUrl = normalizeIssuerUrl(v.data.provider_type as SsoProviderType, v.data.issuer_url);
    if (!isSafeWebhookUrl(issuerUrl)) {
      return reply.status(400).send({ error: 'Issuer URL inválida ou bloqueada por política anti-SSRF.' });
    }

    const id = randomUUID();
    await db.execute(
      `INSERT INTO sso_providers
         (id, client_id, provider_type, display_name, issuer_url, oauth_client_id, oauth_client_secret,
          allowed_domains, auto_provision, default_role, enabled)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         display_name=VALUES(display_name),
         issuer_url=VALUES(issuer_url),
         oauth_client_id=VALUES(oauth_client_id),
         oauth_client_secret=VALUES(oauth_client_secret),
         allowed_domains=VALUES(allowed_domains),
         auto_provision=VALUES(auto_provision),
         default_role=VALUES(default_role),
         enabled=VALUES(enabled),
         updated_at=NOW()`,
      [
        id,
        clientId,
        v.data.provider_type,
        v.data.display_name,
        issuerUrl,
        v.data.oauth_client_id,
        v.data.oauth_client_secret,
        JSON.stringify(v.data.allowed_domains),
        v.data.auto_provision ? 1 : 0,
        v.data.default_role,
        v.data.enabled ? 1 : 0,
      ]
    );

    await insertAudit({
      userId: req.user.id,
      clientId,
      action: 'sso_provider_upsert',
      resource: v.data.provider_type,
      details: { display_name: v.data.display_name, issuer_url: issuerUrl, allowed_domains: v.data.allowed_domains },
      ip: getClientIp(req),
    }).catch(() => {});

    return { ok: true, id, issuer_url: issuerUrl };
  });

  app.delete('/api/sso/providers/:id', { preHandler: requireAdmin }, async (req: any, reply) => {
    const cid = req.user.role === 'superadmin' ? null : req.user.client_id;
    const [res] = await db.execute(
      `DELETE FROM sso_providers WHERE id=? ${cid ? 'AND client_id=?' : ''}`,
      cid ? [req.params.id, cid] : [req.params.id]
    ) as any;
    if (res.affectedRows === 0) return reply.status(404).send({ error: 'Provedor SSO não encontrado' });
    return { ok: true };
  });

  // ── Descoberta pública de SSO por domínio de e-mail ──────────
  app.get('/api/auth/sso/discover', { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (req: any) => {
    const email = String(req.query?.email ?? '').trim().toLowerCase();
    const domain = email.includes('@') ? email.split('@')[1] : '';
    if (!domain) return { providers: [] };

    const [rows] = await db.execute(
      `SELECT id, provider_type, display_name, allowed_domains
       FROM sso_providers
       WHERE enabled = 1`
    ) as any;

    const matching = (rows ?? []).filter((r: any) => {
      try {
        const list = typeof r.allowed_domains === 'string' ? JSON.parse(r.allowed_domains) : (r.allowed_domains ?? []);
        return Array.isArray(list) && list.map((d: string) => d.trim().toLowerCase()).includes(domain);
      } catch {
        return false;
      }
    }).map((r: any) => ({
      id: r.id,
      provider_type: r.provider_type,
      display_name: r.display_name,
      start_url: `/api/auth/sso/${r.id}/start`,
    }));

    return { providers: matching };
  });

  // ── Fluxo OAuth 2.0 + OIDC PKCE ──────────────────────────────
  app.get('/api/auth/sso/:providerId/start', { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }, async (req: any, reply) => {
    const [rows] = await db.execute(
      `SELECT id, client_id, provider_type, issuer_url, oauth_client_id, enabled
       FROM sso_providers WHERE id=? AND enabled=1 LIMIT 1`,
      [req.params.providerId]
    ) as any;
    const provider = rows?.[0];
    if (!provider) return reply.status(404).send({ error: 'Provedor SSO não encontrado ou desativado' });

    try {
      const discovery = await fetchOidcDiscovery(provider.issuer_url);
      const state = randomBytes(24).toString('base64url');
      const nonce = randomBytes(24).toString('base64url');
      const pkce = generatePkcePair();
      const redirectUri = `${resolveApiOrigin(req)}/api/auth/sso/${provider.id}/callback`;

      await cache.setex(
        `sso:state:${state}`,
        STATE_TTL_SECONDS,
        JSON.stringify({
          providerId: provider.id,
          nonce,
          verifier: pkce.verifier,
          redirectUri,
          tokenEndpoint: discovery.token_endpoint,
          userinfoEndpoint: discovery.userinfo_endpoint ?? null,
        })
      );

      const authUrl = buildOidcAuthorizeUrl({
        authorizationEndpoint: discovery.authorization_endpoint,
        oauthClientId: provider.oauth_client_id,
        redirectUri,
        state,
        nonce,
        codeChallenge: pkce.challenge,
        loginHint: typeof req.query?.email === 'string' ? req.query.email.trim() : undefined,
      });

      return reply.redirect(authUrl, 302);
    } catch (err: any) {
      return reply.status(502).send({ error: `Falha ao iniciar SSO OIDC: ${err?.message || 'erro desconhecido'}` });
    }
  });

  app.get('/api/auth/sso/:providerId/callback', { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }, async (req: any, reply) => {
    const frontendBase = resolveFrontendOrigin();
    const failRedirect = (reason: string) =>
      reply.redirect(`${frontendBase}/login?sso_error=${encodeURIComponent(reason)}`, 302);

    const code = String(req.query?.code ?? '').trim();
    const state = String(req.query?.state ?? '').trim();
    const oauthErr = String(req.query?.error ?? '').trim();
    if (oauthErr) return failRedirect(oauthErr);
    if (!code || !state) return failRedirect('Parâmetros OIDC ausentes');

    const rawState = await cache.get(`sso:state:${state}`);
    await cache.del(`sso:state:${state}`).catch(() => {});
    if (!rawState) return failRedirect('Sessão SSO expirada ou inválida');

    let st: any;
    try { st = JSON.parse(rawState); } catch { return failRedirect('Estado SSO corrompido'); }
    if (st.providerId !== req.params.providerId) return failRedirect('Provedor SSO divergente');

    const [pRows] = await db.execute(
      `SELECT id, client_id, provider_type, oauth_client_id, oauth_client_secret,
              allowed_domains, auto_provision, default_role, enabled
       FROM sso_providers WHERE id=? AND enabled=1 LIMIT 1`,
      [st.providerId]
    ) as any;
    const provider = pRows?.[0];
    if (!provider) return failRedirect('Provedor SSO desativado');

    let claims;
    try {
      claims = await exchangeOidcCode({
        tokenEndpoint: st.tokenEndpoint,
        userinfoEndpoint: st.userinfoEndpoint || undefined,
        oauthClientId: provider.oauth_client_id,
        oauthClientSecret: provider.oauth_client_secret,
        redirectUri: st.redirectUri,
        code,
        codeVerifier: st.verifier,
      });
    } catch (err: any) {
      return failRedirect(err?.message || 'Erro ao validar código SSO');
    }

    const allowedDomains = typeof provider.allowed_domains === 'string'
      ? JSON.parse(provider.allowed_domains)
      : (provider.allowed_domains ?? []);

    const verified = validateOidcIdentity(claims, {
      expectedNonce: st.nonce,
      expectedClientId: provider.oauth_client_id,
      allowedDomains,
      requireVerifiedEmail: true,
    });
    if (!verified.ok) return failRedirect(verified.error);

    // Localiza usuário existente ou faz JIT provisioning se habilitado
    const [uRows] = await db.execute(
      `SELECT id, client_id, email, name, role, is_active, deleted_at
       FROM users WHERE email=? LIMIT 1`,
      [verified.email]
    ) as any;

    let user = uRows?.[0];
    if (user) {
      if (!user.is_active || user.deleted_at) return failRedirect('Conta desativada');
      if (user.role !== 'superadmin' && user.client_id && user.client_id !== provider.client_id) {
        return failRedirect('E-mail vinculado a outra organização');
      }
      await db.execute('UPDATE users SET last_login=NOW() WHERE id=?', [user.id]);
    } else {
      if (!provider.auto_provision) {
        return failRedirect('Usuário não cadastrado e provisionamento automático desativado');
      }
      const newUserId = randomUUID();
      const randomPwdHash = await bcrypt.hash(randomBytes(32).toString('hex'), 12);
      await db.execute(
        `INSERT INTO users (id, client_id, email, name, role, pwd_hash, is_active, must_change_password, lgpd_consent_at, tos_accepted_at, last_login)
         VALUES (?, ?, ?, ?, ?, ?, 1, 0, NOW(), NOW(), NOW())`,
        [newUserId, provider.client_id, verified.email, verified.name, provider.default_role || 'technician', randomPwdHash]
      );
      user = {
        id: newUserId,
        client_id: provider.client_id,
        email: verified.email,
        name: verified.name,
        role: provider.default_role || 'technician',
      };
    }

    let client = null;
    if (user.client_id) {
      const [clients] = await db.execute(`SELECT id, name, plan, max_devices FROM clients WHERE id=?`, [user.client_id]) as any;
      client = clients?.[0] ?? null;
    }

    const token = signToken({
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      client_id: user.client_id ?? null,
    });

    let refreshToken = '';
    try {
      const issued = await issueRefreshToken(
        {
          userId: user.id,
          clientId: user.client_id ?? null,
          ip: getClientIp(req),
          userAgent: String(req.headers['user-agent'] ?? ''),
        },
        db
      );
      refreshToken = issued.refreshToken;
    } catch {
      // Non-fatal
    }

    const planSlug = resolvePlanSlug(client?.plan);
    const features = PLAN_FEATURES[planSlug] ?? PLAN_FEATURES['Básico'];
    const publicUser = {
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      client_id: user.client_id,
      plan: planSlug,
      features: user.role === 'superadmin'
        ? Object.values(PLAN_FEATURES).flat().filter((v, i, a) => a.indexOf(v) === i)
        : features,
    };

    recordAuthEvent('login');
    await insertAudit({
      userId: user.id,
      clientId: user.client_id ?? 'system',
      action: 'sso_login',
      resource: provider.provider_type,
      details: { email: user.email, provider_id: provider.id },
      ip: getClientIp(req),
    }).catch(() => {});

    // Pass tokens via URL hash fragment (#...) so they are never transmitted to proxy/HTTP logs
    const hashParams = new URLSearchParams({
      _t: token,
      _u: JSON.stringify(publicUser),
    });
    if (refreshToken) hashParams.set('_rt', refreshToken);

    return reply.redirect(`${frontendBase}/auth#${hashParams.toString()}`, 302);
  });
};
