// frontend/lib/auth.ts
const API = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001';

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

export async function authFetch(path: string, opts: RequestInit = {}): Promise<Response> {
  const token = getToken();
  const url = path.startsWith('http') ? path : `${API}${path}`;
  const res = await fetch(url, {
    ...opts,
    headers: {
      ...(opts.body ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(opts.headers ?? {}),
    },
  });
  // Token ausente/expirado/inválido — o middleware só checa se o cookie
  // existe, não se ainda é válido, então isso é a única linha de defesa
  // real contra ficar preso numa casca de dashboard autenticado sem dados.
  if (res.status === 401) {
    localStorage.clear();
    document.cookie = 'spektr_token=; path=/; max-age=0';
    window.location.href = '/login';
  }
  return res;
}

export async function apiFetch<T = any>(path: string, opts: RequestInit = {}): Promise<T> {
  const res = await authFetch(path, opts);
  if (res.status === 401) {
    // Token expirado — redireciona para login
    localStorage.clear();
    window.location.href = '/login';
    throw new Error('Sessão expirada');
  }
  if (!res.ok) throw new Error(await res.text());
  return res.json();
}