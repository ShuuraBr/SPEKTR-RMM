import test from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import { timingSafeEqual } from 'crypto';
import { buildOpenApiSpec, renderApiDocsHtml } from '../src/lib/openapi';
import { renderPrometheusMetrics, recordHttpRequest, resetMetrics } from '../src/lib/metrics';
import { billingRoutes } from '../src/routes/billing.routes';
import { ssoRoutes } from '../src/routes/sso.routes';
import { patchesRoutes } from '../src/routes/patches.routes';
import { ticketsRoutes } from '../src/routes/tickets.routes';
import { authRoutes } from '../src/routes/auth.routes';
import { webhooksRoutes } from '../src/routes/webhooks.routes';
import { requireSuperAdmin } from '../src/lib/context';

async function buildTestApp() {
  const app = Fastify({ logger: false });

  app.get('/health', async () => ({ status: 'ok', version: '2.50.66' }));

  app.get('/metrics', async (req: any, reply) => {
    const metricsToken = process.env.METRICS_TOKEN?.trim();
    const authHeader = (req.headers['authorization'] as string | undefined) ?? '';
    let authorized = false;
    if (metricsToken && authHeader.startsWith('Bearer ')) {
      const provided = Buffer.from(authHeader.slice(7));
      const expected = Buffer.from(metricsToken);
      if (provided.length === expected.length && timingSafeEqual(provided, expected)) {
        authorized = true;
      }
    }
    if (!authorized) {
      await requireSuperAdmin(req, reply);
      if (reply.sent) return;
    }
    return reply.type('text/plain; version=0.0.4; charset=utf-8').send(
      renderPrometheusMetrics({
        wsAgentsConnected: 2,
        rdpSessionsActive: 0,
        agentRequestsInflight: 0,
        offlineTimersPending: 0,
        cacheAvailable: true,
      })
    );
  });

  app.get('/openapi.json', async () => buildOpenApiSpec('2.50.66', 'https://api.test.local'));
  app.get('/docs', async (_req, reply) => reply.type('text/html').send(renderApiDocsHtml('/openapi.json', '2.50.66')));

  await app.register(authRoutes);
  await app.register(billingRoutes);
  await app.register(ssoRoutes);
  await app.register(patchesRoutes);
  await app.register(ticketsRoutes);
  await app.register(webhooksRoutes);
  await app.ready();
  return app;
}

test('HTTP integration: /health, /openapi.json, /docs and protected /metrics enforce auth properly', async () => {
  const prevToken = process.env.METRICS_TOKEN;
  process.env.METRICS_TOKEN = 'test-metrics-secret-999';
  resetMetrics();
  recordHttpRequest('GET', '/health', 200, 4.2);

  const app = await buildTestApp();
  try {
    const health = await app.inject({ method: 'GET', url: '/health' });
    assert.equal(health.statusCode, 200);
    assert.equal(health.json().status, 'ok');

    const unauthMetrics = await app.inject({ method: 'GET', url: '/metrics' });
    assert.equal(unauthMetrics.statusCode, 401);

    const authMetrics = await app.inject({
      method: 'GET',
      url: '/metrics',
      headers: { authorization: 'Bearer test-metrics-secret-999' },
    });
    assert.equal(authMetrics.statusCode, 200);
    assert.match(authMetrics.body, /spektr_ws_agents_connected 2/);

    const openapi = await app.inject({ method: 'GET', url: '/openapi.json' });
    assert.equal(openapi.statusCode, 200);
    assert.equal(openapi.json().openapi, '3.1.0');

    const docs = await app.inject({ method: 'GET', url: '/docs' });
    assert.equal(docs.statusCode, 200);
    assert.match(docs.body, /OpenAPI 3\.1 Reference/);
  } finally {
    await app.close();
    if (prevToken === undefined) delete process.env.METRICS_TOKEN;
    else process.env.METRICS_TOKEN = prevToken;
  }
});

test('HTTP integration: protected Wave 1-3 endpoints reject unauthenticated callers and validate payloads', async () => {
  const prevAsaasWebhook = process.env.ASAAS_WEBHOOK_TOKEN;
  process.env.ASAAS_WEBHOOK_TOKEN = 'asaas-wh-test-secret';

  const app = await buildTestApp();
  try {
    // Unauthenticated callers must receive 401 on protected routes
    for (const req of [
      { method: 'GET' as const, url: '/api/patches/rings' },
      { method: 'GET' as const, url: '/api/patches/rollouts' },
      { method: 'GET' as const, url: '/api/sso/providers' },
      { method: 'GET' as const, url: '/api/billing/subscription' },
      { method: 'GET' as const, url: '/api/tickets/sla-summary' },
      { method: 'POST' as const, url: '/api/auth/logout-all', payload: {} },
    ]) {
      const res = await app.inject(req);
      assert.equal(res.statusCode, 401, `Expected 401 for ${req.method} ${req.url}, got ${res.statusCode}`);
    }

    // Refresh token schema validation rejects short/missing token with 400
    const badRefresh = await app.inject({
      method: 'POST',
      url: '/api/auth/refresh',
      payload: { refresh_token: 'short' },
    });
    assert.equal(badRefresh.statusCode, 400);

    // Asaas webhook rejects missing/invalid token with 401, accepts valid token for ignored event with 200
    const badWebhook = await app.inject({
      method: 'POST',
      url: '/api/billing/asaas/webhook',
      headers: { 'asaas-access-token': 'wrong' },
      payload: { event: 'PAYMENT_CONFIRMED' },
    });
    assert.equal(badWebhook.statusCode, 401);

    const okIgnored = await app.inject({
      method: 'POST',
      url: '/api/billing/asaas/webhook',
      headers: { 'asaas-access-token': 'asaas-wh-test-secret' },
      payload: { event: 'SOME_UNHANDLED_EVENT' },
    });
    assert.equal(okIgnored.statusCode, 200);
    assert.equal(okIgnored.json().ok, true);

    // Public SSO discover returns empty list when email has no domain
    const discover = await app.inject({
      method: 'GET',
      url: '/api/auth/sso/discover?email=invalid',
    });
    assert.equal(discover.statusCode, 200);
    assert.deepEqual(discover.json().providers, []);
  } finally {
    await app.close();
    if (prevAsaasWebhook === undefined) delete process.env.ASAAS_WEBHOOK_TOKEN;
    else process.env.ASAAS_WEBHOOK_TOKEN = prevAsaasWebhook;
  }
});
