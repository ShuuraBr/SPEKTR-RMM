import test from 'node:test';
import assert from 'node:assert/strict';
import { getApiBase, authHeaders } from '../lib/auth.ts';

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
