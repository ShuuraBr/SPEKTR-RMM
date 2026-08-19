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

export function authHeaders(extra: Record<string, string> = {}): Record<string, string> {
  const token = getToken();
  return {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...extra,
  };
}

export async function authFetch(path: string, opts: RequestInit = {}): Promise<Response> {
  const token = getToken();
  const url = path.startsWith('http') ? path : `${API}${path}`;
  return fetch(url, {
    ...opts,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(opts.headers ?? {}),
    },
  });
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