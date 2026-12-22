// frontend/lib/auth.ts

export function getApiBase(): string {
  if (process.env.NEXT_PUBLIC_API_URL) {
    return process.env.NEXT_PUBLIC_API_URL;
  }
  if (typeof window !== 'undefined') {
    const host = window.location.hostname;
    if (host.includes('objetivaatacadista.com.br')) {
      return 'https://api-spektr.objetivaatacadista.com.br';
    }
  }
  return 'http://localhost:3001';
}

const API = getApiBase();

export function getToken(): string | null {
  if (typeof window === 'undefined') return null;
  // 1. localStorage (mesmo origin)
  const ls = localStorage.getItem('spektr_token');
  if (ls) return ls;
  // 2. cookie (funciona quando redireciona entre localhost e IP)
  const match = document.cookie.match(/(?:^|;\s*)spektr_token=([^;]+)/);
  if (match) {
    // Re-salva no localStorage para próximas chamadas
    localStorage.setItem('spektr_token', match[1]);
    return match[1];
  }
  return null;
}

// Content-Type: application/json with no body (bodyless PATCH/DELETE calls,
// e.g. restore/reactivate/kill actions) makes Fastify reject the request
// with 400 FST_ERR_CTP_EMPTY_JSON_BODY before the route handler ever runs —
// only set it when there's actually a body being sent.
export function authHeaders(extra: Record<string, string> = {}, hasBody = false): Record<string, string> {
  const token = getToken();
  return {
    ...(hasBody ? { 'Content-Type': 'application/json' } : {}),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...extra,
  };
}

export function getRefreshToken(): string | null {
  if (typeof window === 'undefined') return null;
  return localStorage.getItem('spektr_refresh_token');
}

export function saveSessionTokens(token: string, refreshToken?: string | null): void {
  if (typeof window === 'undefined') return;
  localStorage.setItem('spektr_token', token);
  if (refreshToken) {
    localStorage.setItem('spektr_refresh_token', refreshToken);
  }
  document.cookie = `spektr_token=${token}; path=/; max-age=86400; SameSite=Lax`;
}

export async function logoutSession(logoutAll = false): Promise<void> {
  if (typeof window === 'undefined') return;
  const token = getToken();
  const refreshToken = getRefreshToken();
  const apiBase = getApiBase();
  if (token) {
    await fetch(`${apiBase}${logoutAll ? '/api/auth/logout-all' : '/api/auth/logout'}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(refreshToken ? { refresh_token: refreshToken } : {}),
    }).catch(() => {});
  }
  localStorage.clear();
  document.cookie = 'spektr_token=; path=/; max-age=0';
}

const IMPERSONATION_KEY = 'spektr_impersonation';
const SUPERADMIN_BACKUP_KEY = 'spektr_superadmin_backup';

export interface ImpersonationMeta {
  actor_id: string;
  actor_email: string;
  actor_name: string;
  target_id: string;
  target_email: string;
  target_name: string;
  client_name: string;
  reason: string;
  started_at: string;
  expires_at: string;
}

export function getImpersonationMeta(): ImpersonationMeta | null {
  if (typeof window === 'undefined' || typeof sessionStorage === 'undefined') return null;
  try {
    const raw = sessionStorage.getItem(IMPERSONATION_KEY);
    return raw ? (JSON.parse(raw) as ImpersonationMeta) : null;
  } catch {
    return null;
  }
}

export function startImpersonationSession(payload: {
  token: string;
  user: any;
  client: any;
  impersonation: ImpersonationMeta;
  expires_in_minutes?: number;
}): void {
  if (typeof window === 'undefined' || typeof sessionStorage === 'undefined') return;
  if (!sessionStorage.getItem(SUPERADMIN_BACKUP_KEY)) {
    const backup = {
      token: localStorage.getItem('spektr_token'),
      refresh_token: localStorage.getItem('spektr_refresh_token'),
      user: localStorage.getItem('spektr_user'),
      client: localStorage.getItem('spektr_client'),
    };
    sessionStorage.setItem(SUPERADMIN_BACKUP_KEY, JSON.stringify(backup));
  }
  sessionStorage.setItem(IMPERSONATION_KEY, JSON.stringify(payload.impersonation));
  localStorage.setItem('spektr_token', payload.token);
  localStorage.removeItem('spektr_refresh_token');
  localStorage.setItem('spektr_user', JSON.stringify(payload.user));
  if (payload.client) {
    localStorage.setItem('spektr_client', JSON.stringify(payload.client));
  } else {
    localStorage.removeItem('spektr_client');
  }
  const maxAge = Math.max(60, Number(payload.expires_in_minutes ?? 30) * 60);
  document.cookie = `spektr_token=${payload.token}; path=/; max-age=${maxAge}; SameSite=Lax`;
}

export function restoreSuperadminSession(): boolean {
  if (typeof window === 'undefined' || typeof sessionStorage === 'undefined') return false;
  try {
    const raw = sessionStorage.getItem(SUPERADMIN_BACKUP_KEY);
    if (!raw) return false;
    const backup = JSON.parse(raw) as { token: string | null; refresh_token?: string | null; user: string | null; client: string | null };
    if (!backup.token || !backup.user) return false;
    localStorage.setItem('spektr_token', backup.token);
    if (backup.refresh_token) localStorage.setItem('spektr_refresh_token', backup.refresh_token);
    else localStorage.removeItem('spektr_refresh_token');
    localStorage.setItem('spektr_user', backup.user);
    if (backup.client) localStorage.setItem('spektr_client', backup.client);
    else localStorage.removeItem('spektr_client');
    document.cookie = `spektr_token=${backup.token}; path=/; max-age=86400; SameSite=Lax`;
    sessionStorage.removeItem(SUPERADMIN_BACKUP_KEY);
    sessionStorage.removeItem(IMPERSONATION_KEY);
    return true;
  } catch {
    return false;
  }
}

let inflightRefresh: Promise<string | null> | null = null;

async function refreshAccessToken(apiBase: string): Promise<string | null> {
  const rt = getRefreshToken();
  if (!rt) return null;
  if (inflightRefresh) return inflightRefresh;

  inflightRefresh = (async () => {
    try {
      const resp = await fetch(`${apiBase}/api/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refresh_token: rt }),
      });
      if (!resp.ok) return null;
      const data = await resp.json();
      if (!data?.token) return null;
      saveSessionTokens(data.token, data.refresh_token);
      if (data.user) localStorage.setItem('spektr_user', JSON.stringify(data.user));
      if (data.client) localStorage.setItem('spektr_client', JSON.stringify(data.client));
      return String(data.token);
    } catch {
      return null;
    } finally {
      inflightRefresh = null;
    }
  })();

  return inflightRefresh;
}

export async function authFetch(path: string, opts: RequestInit = {}): Promise<Response> {
  const token = getToken();
  const apiBase = getApiBase();
  let url = path;

  if (!path.startsWith('http')) {
    url = `${apiBase}${path.startsWith('/') ? '' : '/'}${path}`;
  } else if (path.includes('localhost:3001') && typeof window !== 'undefined' && window.location.hostname.includes('objetivaatacadista.com.br')) {
    url = path.replace('http://localhost:3001', 'https://api-spektr.objetivaatacadista.com.br');
  } else if (path.includes('apispektr.objetivaatacadista.com.br')) {
    url = path.replace('apispektr.objetivaatacadista.com.br', 'api-spektr.objetivaatacadista.com.br');
  }

  const doRequest = (bearer: string | null) =>
    fetch(url, {
      ...opts,
      headers: {
        ...(opts.body ? { 'Content-Type': 'application/json' } : {}),
        ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}),
        ...(opts.headers ?? {}),
      },
    });

  let res = await doRequest(token);

  // Token ausente/expirado/inválido — tenta rotação silenciosa via refresh token antes de deslogar.
  if (res.status === 401 && !url.includes('/api/auth/refresh') && !getImpersonationMeta()) {
    const freshToken = await refreshAccessToken(apiBase);
    if (freshToken) {
      res = await doRequest(freshToken);
    }
  }

  if (res.status === 401) {
    if (restoreSuperadminSession()) {
      window.location.href = '/admin';
      return res;
    }
    localStorage.clear();
    document.cookie = 'spektr_token=; path=/; max-age=0';
    window.location.href = '/login';
  }
  return res;
}

export async function apiFetch<T>(path: string, opts: RequestInit = {}): Promise<T> {
  const res = await authFetch(path, opts);
  if (res.status === 401) {
    if (restoreSuperadminSession()) {
      window.location.href = '/admin';
      throw new Error('Sessão de suporte expirada');
    }
    // Token expirado — redireciona para login
    localStorage.clear();
    window.location.href = '/login';
    throw new Error('Sessão expirada');
  }
  if (!res.ok) throw new Error(await res.text());
  return res.json();
}