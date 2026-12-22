import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getApiBase,
  authHeaders,
  authFetch,
  startImpersonationSession,
  getImpersonationMeta,
  restoreSuperadminSession,
} from '../lib/auth.ts';

test('getApiBase respects NEXT_PUBLIC_API_URL and falls back to localhost:3001 on server', () => {
  const prev = process.env.NEXT_PUBLIC_API_URL;
  try {
    delete process.env.NEXT_PUBLIC_API_URL;
    assert.equal(getApiBase(), 'http://localhost:3001');

    process.env.NEXT_PUBLIC_API_URL = 'https://custom-api.example.com';
    assert.equal(getApiBase(), 'https://custom-api.example.com');
  } finally {
    if (prev === undefined) delete process.env.NEXT_PUBLIC_API_URL;
    else process.env.NEXT_PUBLIC_API_URL = prev;
  }
});

test('getApiBase resolves objetivaatacadista.com.br corporate domain automatically', () => {
  const prevEnv = process.env.NEXT_PUBLIC_API_URL;
  const prevWindow = (globalThis as { window?: unknown }).window;
  try {
    delete process.env.NEXT_PUBLIC_API_URL;
    (globalThis as { window?: unknown }).window = {
      location: { hostname: 'spektr.objetivaatacadista.com.br' },
    };
    assert.equal(getApiBase(), 'https://api-spektr.objetivaatacadista.com.br');
  } finally {
    if (prevEnv === undefined) delete process.env.NEXT_PUBLIC_API_URL;
    else process.env.NEXT_PUBLIC_API_URL = prevEnv;
    if (prevWindow === undefined) delete (globalThis as { window?: unknown }).window;
    else (globalThis as { window?: unknown }).window = prevWindow;
  }
});

test('authHeaders omits Content-Type when hasBody is false to avoid Fastify empty JSON body error', () => {
  const headersNoBody = authHeaders({ 'X-Custom': '1' }, false);
  assert.equal(headersNoBody['Content-Type'], undefined);
  assert.equal(headersNoBody['X-Custom'], '1');

  const headersWithBody = authHeaders({}, true);
  assert.equal(headersWithBody['Content-Type'], 'application/json');
});

test('startImpersonationSession backs up and restoreSuperadminSession restores superadmin credentials', () => {
  const ls = new Map<string, string>();
  const ss = new Map<string, string>();
  const makeStorage = (map: Map<string, string>) => ({
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => { map.set(k, String(v)); },
    removeItem: (k: string) => { map.delete(k); },
    clear: () => { map.clear(); },
  });
  const g = globalThis as Record<string, unknown>;
  const prevWin = g.window;
  const prevLs = g.localStorage;
  const prevSs = g.sessionStorage;
  const prevDoc = g.document;
  try {
    g.window = {};
    g.localStorage = makeStorage(ls);
    g.sessionStorage = makeStorage(ss);
    g.document = { cookie: '' };

    ls.set('spektr_token', 'super-tok');
    ls.set('spektr_user', JSON.stringify({ id: 'sa1', role: 'superadmin' }));

    startImpersonationSession({
      token: 'imp-tok',
      user: { id: 'u1', role: 'admin', client_id: 'c1' },
      client: { id: 'c1', name: 'Acme' },
      impersonation: {
        actor_id: 'sa1',
        actor_email: 'root@spektr.local',
        actor_name: 'Founder',
        target_id: 'u1',
        target_email: 'u1@acme.com',
        target_name: 'Alice',
        client_name: 'Acme',
        reason: 'Chamado #100',
        started_at: '2026-12-22T10:00:00Z',
        expires_at: '2026-12-22T10:30:00Z',
      },
      expires_in_minutes: 30,
    });

    assert.equal(ls.get('spektr_token'), 'imp-tok');
    assert.equal(getImpersonationMeta()?.client_name, 'Acme');

    assert.equal(restoreSuperadminSession(), true);
    assert.equal(ls.get('spektr_token'), 'super-tok');
    assert.equal(getImpersonationMeta(), null);
    assert.equal(restoreSuperadminSession(), false);
  } finally {
    if (prevWin === undefined) delete g.window; else g.window = prevWin;
    if (prevLs === undefined) delete g.localStorage; else g.localStorage = prevLs;
    if (prevSs === undefined) delete g.sessionStorage; else g.sessionStorage = prevSs;
    if (prevDoc === undefined) delete g.document; else g.document = prevDoc;
  }
});

test('authFetch silently rotates refresh_token on 401 and retries original request', async () => {
  const ls = new Map<string, string>();
  const ss = new Map<string, string>();
  const makeStorage = (map: Map<string, string>) => ({
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => { map.set(k, String(v)); },
    removeItem: (k: string) => { map.delete(k); },
    clear: () => { map.clear(); },
  });
  const g = globalThis as Record<string, unknown>;
  const prevWin = g.window;
  const prevLs = g.localStorage;
  const prevSs = g.sessionStorage;
  const prevDoc = g.document;
  const prevFetch = g.fetch;
  const prevEnv = process.env.NEXT_PUBLIC_API_URL;

  try {
    process.env.NEXT_PUBLIC_API_URL = 'https://api.test.local';
    g.window = { location: { hostname: 'app.test.local', href: '' } };
    g.localStorage = makeStorage(ls);
    g.sessionStorage = makeStorage(ss);
    g.document = { cookie: '' };

    ls.set('spektr_token', 'expired-jwt');
    ls.set('spektr_refresh_token', 'valid-refresh-token-123456');

    const calls: Array<{ url: string; auth?: string }> = [];
    g.fetch = async (url: string, init?: RequestInit) => {
      const headers = (init?.headers ?? {}) as Record<string, string>;
      calls.push({ url, auth: headers.Authorization });
      if (url.endsWith('/api/auth/refresh')) {
        return new Response(JSON.stringify({ token: 'fresh-jwt', refresh_token: 'rotated-refresh-token-789' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (headers.Authorization === 'Bearer expired-jwt') {
        return new Response('Unauthorized', { status: 401 });
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    };

    const res = await authFetch('/api/machines');
    assert.equal(res.status, 200);
    assert.equal(calls.length, 3);
    assert.equal(calls[1].url, 'https://api.test.local/api/auth/refresh');
    assert.equal(calls[2].auth, 'Bearer fresh-jwt');
    assert.equal(ls.get('spektr_token'), 'fresh-jwt');
    assert.equal(ls.get('spektr_refresh_token'), 'rotated-refresh-token-789');
  } finally {
    if (prevEnv === undefined) delete process.env.NEXT_PUBLIC_API_URL; else process.env.NEXT_PUBLIC_API_URL = prevEnv;
    if (prevWin === undefined) delete g.window; else g.window = prevWin;
    if (prevLs === undefined) delete g.localStorage; else g.localStorage = prevLs;
    if (prevSs === undefined) delete g.sessionStorage; else g.sessionStorage = prevSs;
    if (prevDoc === undefined) delete g.document; else g.document = prevDoc;
    g.fetch = prevFetch;
  }
});
