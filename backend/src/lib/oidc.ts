// backend/src/lib/oidc.ts
// Spektr RMM — Enterprise SSO OIDC Helper (Microsoft Entra ID, Google Workspace & Generic OIDC)
// Uses OAuth 2.0 Authorization Code + PKCE (S256) + State + Nonce with zero extra npm deps.
import { createHash, randomBytes } from 'crypto';
import { isSafeWebhookUrl } from './url-safety';

export type SsoProviderType = 'entra' | 'google' | 'oidc';

export interface OidcProviderConfig {
  id: string;
  client_id: string; // Spektr tenant id
  provider_type: SsoProviderType;
  issuer_url: string;
  oauth_client_id: string;
  oauth_client_secret: string;
  allowed_domains?: string[] | null;
  auto_provision: boolean;
  default_role: 'admin' | 'technician' | 'viewer';
}

export interface OidcDiscoveryDoc {
  issuer: string;
  authorization_endpoint: string;
  token_endpoint: string;
  userinfo_endpoint?: string;
}

export interface OidcIdentityClaims {
  sub: string;
  email: string;
  email_verified?: boolean;
  name?: string;
  nonce?: string;
  iss?: string;
  aud?: string | string[];
}

export function generatePkcePair(): { verifier: string; challenge: string } {
  const verifier = randomBytes(32).toString('base64url');
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  return { verifier, challenge };
}

export function normalizeIssuerUrl(providerType: SsoProviderType, issuerOrTenant: string): string {
  const raw = issuerOrTenant.trim().replace(/\/+$/, '');
  if (providerType === 'google') {
    return raw || 'https://accounts.google.com';
  }
  if (providerType === 'entra') {
    if (/^https?:\/\//i.test(raw)) return raw;
    return `https://login.microsoftonline.com/${encodeURIComponent(raw)}/v2.0`;
  }
  return raw;
}

export function buildDiscoveryUrl(issuerUrl: string): string {
  const clean = issuerUrl.trim().replace(/\/+$/, '');
  if (clean.endsWith('/.well-known/openid-configuration')) return clean;
  return `${clean}/.well-known/openid-configuration`;
}

export async function fetchOidcDiscovery(
  issuerUrl: string,
  fetchImpl: typeof fetch = fetch
): Promise<OidcDiscoveryDoc> {
  const url = buildDiscoveryUrl(issuerUrl);
  if (!isSafeWebhookUrl(url)) {
    throw new Error('URL de Discovery OIDC bloqueada por política anti-SSRF');
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const resp = await fetchImpl(url, { signal: controller.signal });
    if (!resp.ok) throw new Error(`OIDC discovery falhou: HTTP ${resp.status}`);
    const doc = (await resp.json()) as OidcDiscoveryDoc;
    if (!doc.authorization_endpoint || !doc.token_endpoint) {
      throw new Error('Documento OIDC discovery incompleto');
    }
    if (!isSafeWebhookUrl(doc.token_endpoint)) {
      throw new Error('Token endpoint OIDC bloqueado por política anti-SSRF');
    }
    return doc;
  } finally {
    clearTimeout(timer);
  }
}

export function buildOidcAuthorizeUrl(params: {
  authorizationEndpoint: string;
  oauthClientId: string;
  redirectUri: string;
  state: string;
  nonce: string;
  codeChallenge: string;
  loginHint?: string;
}): string {
  const u = new URL(params.authorizationEndpoint);
  u.searchParams.set('client_id', params.oauthClientId);
  u.searchParams.set('response_type', 'code');
  u.searchParams.set('scope', 'openid email profile');
  u.searchParams.set('redirect_uri', params.redirectUri);
  u.searchParams.set('state', params.state);
  u.searchParams.set('nonce', params.nonce);
  u.searchParams.set('code_challenge', params.codeChallenge);
  u.searchParams.set('code_challenge_method', 'S256');
  if (params.loginHint) u.searchParams.set('login_hint', params.loginHint);
  return u.toString();
}

export function decodeJwtPayload(jwtToken: string): Record<string, any> | null {
  const parts = jwtToken.split('.');
  if (parts.length !== 3) return null;
  try {
    const json = Buffer.from(parts[1], 'base64url').toString('utf8');
    return JSON.parse(json);
  } catch {
    return null;
  }
}

export function validateOidcIdentity(
  claims: OidcIdentityClaims,
  policy: {
    expectedNonce: string;
    expectedClientId: string;
    allowedDomains?: string[] | null;
    requireVerifiedEmail?: boolean;
  }
): { ok: true; email: string; name: string } | { ok: false; error: string } {
  if (!claims.sub || !claims.email) {
    return { ok: false, error: 'Provedor OIDC não retornou e-mail ou identificador (sub).' };
  }
  const email = claims.email.trim().toLowerCase();
  if (!email.includes('@')) {
    return { ok: false, error: 'E-mail OIDC inválido.' };
  }

  if (policy.requireVerifiedEmail !== false && claims.email_verified === false) {
    return { ok: false, error: 'O e-mail corporativo ainda não foi verificado no provedor SSO.' };
  }

  if (claims.nonce && claims.nonce !== policy.expectedNonce) {
    return { ok: false, error: 'Nonce OIDC inválido (possível replay).' };
  }

  if (claims.aud) {
    const audList = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
    if (!audList.includes(policy.expectedClientId)) {
      return { ok: false, error: 'Audience (aud) do ID Token não corresponde ao client_id configurado.' };
    }
  }

  const domains = (policy.allowedDomains ?? []).map((d) => d.trim().toLowerCase().replace(/^@/, '')).filter(Boolean);
  if (domains.length > 0) {
    const emailDomain = email.split('@')[1];
    if (!domains.includes(emailDomain)) {
      return { ok: false, error: `Domínio "${emailDomain}" não autorizado para SSO nesta organização.` };
    }
  }

  const name = (claims.name ?? email.split('@')[0]).trim().slice(0, 120);
  return { ok: true, email, name };
}

export async function exchangeOidcCode(params: {
  tokenEndpoint: string;
  userinfoEndpoint?: string;
  oauthClientId: string;
  oauthClientSecret: string;
  redirectUri: string;
  code: string;
  codeVerifier: string;
  fetchImpl?: typeof fetch;
}): Promise<OidcIdentityClaims> {
  const doFetch = params.fetchImpl ?? fetch;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const resp = await doFetch(params.tokenEndpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code: params.code,
        redirect_uri: params.redirectUri,
        client_id: params.oauthClientId,
        client_secret: params.oauthClientSecret,
        code_verifier: params.codeVerifier,
      }),
      signal: controller.signal,
    });
    if (!resp.ok) {
      throw new Error(`Troca de código OIDC falhou (HTTP ${resp.status})`);
    }
    const tokenData = (await resp.json()) as { access_token?: string; id_token?: string };
    const idClaims = tokenData.id_token ? decodeJwtPayload(tokenData.id_token) : null;

    // Fetch authoritative userinfo from the IdP over TLS using the freshly minted access_token
    let userInfo: Record<string, any> | null = null;
    if (params.userinfoEndpoint && tokenData.access_token && isSafeWebhookUrl(params.userinfoEndpoint)) {
      const uiResp = await doFetch(params.userinfoEndpoint, {
        headers: { Authorization: `Bearer ${tokenData.access_token}` },
        signal: controller.signal,
      });
      if (uiResp.ok) {
        userInfo = (await uiResp.json()) as Record<string, any>;
      }
    }

    const email = userInfo?.email || idClaims?.email || idClaims?.preferred_username || '';
    const sub = userInfo?.sub || idClaims?.sub || '';
    const name = userInfo?.name || idClaims?.name || '';
    const emailVerified = userInfo?.email_verified ?? idClaims?.email_verified;

    return {
      sub,
      email,
      name,
      email_verified: typeof emailVerified === 'boolean' ? emailVerified : undefined,
      nonce: idClaims?.nonce,
      iss: idClaims?.iss,
      aud: idClaims?.aud,
    };
  } finally {
    clearTimeout(timer);
  }
}
