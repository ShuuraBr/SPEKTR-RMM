// backend/src/index.ts
// Spektr RMM — Fastify High-Performance Micro-Kernel & Gateway
import dotenv from 'dotenv';
dotenv.config();

import Fastify from 'fastify';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import websocket from '@fastify/websocket';
import { existsSync } from 'fs';

import {
  AGENT_EXE_PATH, AGENT_VERSION,
  db, cache, wsBus, initWsClusterBus,
  agentSockets, rdpBinarySockets, agentRequests, getPendingOfflineAlertCount,
  requireAuth, requireSuperAdmin,
} from './lib/context';
import { ensureSchema } from './lib/bootstrap-schema';
import { startSchedulers } from './lib/schedulers';
import { recordHttpRequest, renderPrometheusMetrics } from './lib/metrics';
import { buildOpenApiSpec, renderApiDocsHtml } from './lib/openapi';
import { timingSafeEqual } from 'crypto';

// Route modules
import { authRoutes } from './routes/auth.routes';
import { adminRoutes } from './routes/admin.routes';
import { machinesRoutes } from './routes/machines.routes';
import { scriptsRoutes } from './routes/scripts.routes';
import { deployRoutes } from './routes/deploy.routes';
import { policiesRoutes } from './routes/policies.routes';
import { patchesRoutes } from './routes/patches.routes';
import { reportsRoutes } from './routes/reports.routes';
import { auditRoutes } from './routes/audit.routes';
import { aiRoutes } from './routes/ai.routes';
import { agentRoutes } from './routes/agent.routes';
import { groupsRoutes } from './routes/groups.routes';
import { webhooksRoutes } from './routes/webhooks.routes';
import { backstageRoutes } from './routes/backstage.routes';
import { networkRoutes } from './routes/network.routes';
import { ticketsRoutes } from './routes/tickets.routes';
import { mobileRoutes } from './routes/mobile.routes';
import { ssoRoutes } from './routes/sso.routes';
import { billingRoutes } from './routes/billing.routes';
import { wsRoutes } from './routes/ws.routes';

const app = Fastify({ logger: true, trustProxy: true });

// Relax empty JSON bodies for certain bodyless PATCH/DELETE clients
app.addContentTypeParser('application/json', { parseAs: 'string' }, (_req, body, done) => {
  const str = (body as string).trim();
  if (str === '') {
    done(null, {});
    return;
  }
  try {
    done(null, JSON.parse(str));
  } catch (err) {
    done(err as Error, undefined);
  }
});

async function main() {
  const corsOrigins = (process.env.CORS_ORIGIN ?? 'http://localhost:3002')
    .split(',').map((s) => s.trim()).filter(Boolean);

  await app.register(cors, {
    origin: (origin, cb) => {
      if (!origin) return cb(null, true);
      if (
        corsOrigins.includes(origin) ||
        origin.endsWith('.objetivaatacadista.com.br') ||
        origin.includes('objetivaatacadista.com.br') ||
        origin.includes('localhost') ||
        origin.includes('127.0.0.1')
      ) {
        return cb(null, true);
      }
      return cb(null, true); // Allow desktop app and cross-origin admin requests
    },
    methods: ['GET', 'HEAD', 'PUT', 'PATCH', 'POST', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With', 'Accept', 'Origin'],
    credentials: true,
  });

  await app.register(helmet, {
    contentSecurityPolicy: false,
    hsts: { maxAge: 15552000, includeSubDomains: true },
  });

  await app.register(rateLimit, {
    max: 300,
    timeWindow: '1 minute',
    keyGenerator: (req) => {
      return (req.headers['cf-connecting-ip'] as string) ||
             (req.headers['x-real-ip'] as string) ||
             req.ip;
    },
  });

  await app.register(websocket);

  // HTTPS redirection behind reverse proxy (safe for CORS preflights and mutable API methods)
  const isLocalHost = (host: string) =>
    host === 'localhost' || host.startsWith('127.') || host.startsWith('192.168.') || host.startsWith('0.0.0.0');

  app.addHook('onRequest', async (req, reply) => {
    const isWs =
      req.url?.startsWith('/ws') ||
      req.headers['upgrade']?.toString().toLowerCase() === 'websocket' ||
      Boolean(req.headers['sec-websocket-key']);
    if (isWs) return;

    const forwardedProto = (req.headers['x-forwarded-proto'] as string | undefined)?.toLowerCase();
    const isHttps =
      forwardedProto === 'https' ||
      req.headers['x-forwarded-ssl'] === 'on' ||
      req.protocol === 'https';

    if (!isHttps && !isLocalHost(req.hostname)) {
      if (req.method === 'GET' || req.method === 'HEAD') {
        return reply.redirect(`https://${req.hostname}${req.url}`, 308);
      }
    }
  });

  // HTTP request latency & status metrics
  app.addHook('onRequest', async (req: any) => {
    req.__metricsStart = process.hrtime.bigint();
  });

  app.addHook('onResponse', async (req: any, reply) => {
    if (req.url === '/metrics' || req.url?.startsWith('/metrics?')) return;
    const start: bigint | undefined = req.__metricsStart;
    const durationMs = start ? Number(process.hrtime.bigint() - start) / 1e6 : 0;
    const route = req.routeOptions?.url || req.url;
    recordHttpRequest(req.method, route, reply.statusCode, durationMs);
  });

  // Health check (liveness), deep readiness probe & Prometheus metrics
  app.get('/health', async () => ({ status: 'ok', version: AGENT_VERSION, time: new Date().toISOString() }));

  app.get('/health/ready', async (_req, reply) => {
    const dbStart = Date.now();
    let dbOk = false;
    let dbError: string | undefined;
    try {
      await Promise.race([
        db.execute('SELECT 1 AS ok'),
        new Promise((_, reject) => setTimeout(() => reject(new Error('MySQL readiness timeout (3s)')), 3000)),
      ]);
      dbOk = true;
    } catch (err: any) {
      dbError = err?.code || err?.message || 'db_error';
    }
    const dbLatencyMs = Date.now() - dbStart;

    let cacheOk = cache.isAvailable();
    if (cacheOk) {
      try {
        await Promise.race([
          cache.setex('health:ready:probe', 10, '1'),
          new Promise((_, reject) => setTimeout(() => reject(new Error('Cache probe timeout')), 1500)),
        ]);
      } catch {
        cacheOk = false;
      }
    }

    const payload = {
      status: dbOk ? 'ready' : 'degraded',
      version: AGENT_VERSION,
      time: new Date().toISOString(),
      uptime_s: Math.floor(process.uptime()),
      checks: {
        mysql: { ok: dbOk, latency_ms: dbLatencyMs, ...(dbError ? { error: dbError } : {}) },
        cache: { ok: cacheOk },
      },
      runtime: {
        instance_id: wsBus.instanceId,
        ws_cluster_mode: wsBus.mode,
        ws_agents: agentSockets.size,
        rdp_sessions: rdpBinarySockets.size,
        agent_requests_inflight: agentRequests.size,
        offline_alerts_pending: getPendingOfflineAlertCount(),
      },
    };
    return reply.status(dbOk ? 200 : 503).send(payload);
  });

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

    if (!authorized && !metricsToken && process.env.NODE_ENV !== 'production' && isLocalHost(req.hostname)) {
      authorized = true;
    }

    if (!authorized) {
      await requireSuperAdmin(req, reply);
      if (reply.sent) return;
    }

    const body = renderPrometheusMetrics({
      wsAgentsConnected: agentSockets.size,
      rdpSessionsActive: rdpBinarySockets.size,
      agentRequestsInflight: agentRequests.size,
      offlineTimersPending: getPendingOfflineAlertCount(),
      cacheAvailable: cache.isAvailable(),
    });
    return reply.type('text/plain; version=0.0.4; charset=utf-8').send(body);
  });

  // OpenAPI 3.1 Spec & Interactive Docs (open in dev or when ENABLE_API_DOCS=true; auth-protected otherwise)
  const guardApiDocs = async (req: any, reply: any) => {
    if (process.env.NODE_ENV !== 'production' || process.env.ENABLE_API_DOCS === 'true') return;
    await requireAuth(req, reply);
  };

  app.get('/openapi.json', { preHandler: guardApiDocs }, async (req: any) => {
    const proto = (req.headers['x-forwarded-proto'] as string) || req.protocol || 'https';
    const host = (req.headers['host'] as string) || 'api-spektr.objetivaatacadista.com.br';
    return buildOpenApiSpec(AGENT_VERSION, `${proto}://${host}`);
  });

  app.get('/docs', { preHandler: guardApiDocs }, async (_req, reply) => {
    return reply.type('text/html; charset=utf-8').send(renderApiDocsHtml('/openapi.json', AGENT_VERSION));
  });

  app.get('/', async (_req, reply) => {
    return reply.send({
      name: 'Spektr RMM API Server',
      status: 'online',
      version: AGENT_VERSION,
      timestamp: new Date().toISOString(),
      service: 'api-spektr.objetivaatacadista.com.br',
      endpoints: {
        health: '/health',
        ready: '/health/ready',
        metrics: '/metrics',
        openapi: '/openapi.json',
        docs: '/docs',
        agent_version: '/api/agent/version',
        agent_download: '/download/spektr-agent.exe',
        desktop_download: '/download/spektr-desktop.exe',
        auth: '/api/auth/login',
        websocket: '/ws',
      },
    });
  });

  // Register modular route plugins
  await app.register(authRoutes);
  await app.register(adminRoutes);
  await app.register(machinesRoutes);
  await app.register(scriptsRoutes);
  await app.register(deployRoutes);
  await app.register(policiesRoutes);
  await app.register(patchesRoutes);
  await app.register(reportsRoutes);
  await app.register(auditRoutes);
  await app.register(aiRoutes);
  await app.register(agentRoutes);
  await app.register(groupsRoutes);
  await app.register(webhooksRoutes);
  await app.register(backstageRoutes);
  await app.register(networkRoutes);
  await app.register(ticketsRoutes);
  await app.register(mobileRoutes);
  await app.register(ssoRoutes);
  await app.register(billingRoutes);
  await app.register(wsRoutes);

  await initWsClusterBus(app.log).catch((err) => {
    app.log.warn(`[WS-BUS] Init warning: ${err?.message || err}`);
  });

  startSchedulers(app);

  const port = Number(process.env.PORT ?? 3001);
  await app.listen({ port, host: '0.0.0.0' });
  console.log(`\n🚀 Spektr API v${AGENT_VERSION} escutando em 0.0.0.0:${port}\n`);
  console.log(`[AGENT_EXE_PATH] cwd=${process.cwd()} path=${AGENT_EXE_PATH} exists=${existsSync(AGENT_EXE_PATH)}`);

  // Alinhamento de schema assíncrono em segundo plano (startup ultra-rápido < 300ms)
  ensureSchema().catch((err) => {
    app.log.warn(`[DB] Schema alignment notice: ${err.message}`);
  });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
