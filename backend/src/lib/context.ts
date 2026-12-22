// backend/src/lib/context.ts
// Spektr RMM — Shared Server Context, Auth Middlewares & Utilities
import { Pool } from 'mysql2/promise';
import { getDB } from './database';
import { getCache, CacheClient } from './redis';
import { sendMail } from './mailer';
import { signCommand, verifyCommand } from './hmac';
import { isTokenRevoked } from './sessions';
import { recordAuthEvent, recordOfflineAlert } from './metrics';
import { WsClusterBus } from './ws-bus';
import { OfflineAlertCorrelator } from './alert-correlator';
import jwt from 'jsonwebtoken';
import { TOTP, Secret } from 'otpauth';
import { randomBytes, randomInt, randomUUID, createHash } from 'crypto';
import { join } from 'path';

export { getDB } from './database';
export { getCache } from './redis';
export { sendMail, welcomeEmailHtml } from './mailer';
export { signCommand, verifyCommand } from './hmac';
export * from './schemas';

export const db: Pool = getDB();
export const cache: CacheClient = getCache();
export const wsBus = new WsClusterBus(cache);

export const n = (v: any): any => (v === undefined || v === '' ? null : v);
export const JWT_SECRET = (() => {
  if (process.env.JWT_SECRET) return process.env.JWT_SECRET;
  if (process.env.NODE_ENV === 'production') {
    throw new Error('FATAL: JWT_SECRET deve ser configurado via variável de ambiente em produção.');
  }
  return randomBytes(32).toString('hex');
})();
export const JWT_EXPIRY = process.env.JWT_EXPIRY ?? '24h';

export const CODE_AGENT_VERSION = '2.50.66';
export const AGENT_VERSION = (() => {
  const envVer = process.env.AGENT_VERSION;
  if (envVer && envVer !== '2.50.0' && envVer !== CODE_AGENT_VERSION) {
    console.warn(`[WARN] AGENT_VERSION no .env (${envVer}) difere do código (${CODE_AGENT_VERSION}). Usando código.`);
  }
  return CODE_AGENT_VERSION;
})();

export const PLAN_FEATURES: Record<string, string[]> = {
  'Básico':        ['machines','inventory','telemetry','map'],
  'Intermediário': ['machines','inventory','telemetry','map','terminal','deploy','scripts','patches','usb','processes'],
  'Premium':       ['machines','inventory','telemetry','map','terminal','deploy','scripts','patches','usb','rdp','ai','reports','audit','processes','resilience'],
  'Enterprise':    ['machines','inventory','telemetry','map','terminal','deploy','scripts','patches','usb','rdp','ai','reports','audit','processes','resilience'],
  'default':       ['machines','inventory','telemetry','map'],
};

export function resolvePlanSlug(rawPlan: string | null | undefined): string {
  const p = (rawPlan ?? '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  if (p === 'premium') return 'Premium';
  if (p.startsWith('interm')) return 'Intermediário';
  if (p.startsWith('enterprise') || p.startsWith('empresarial')) return 'Enterprise';
  return 'Básico';
}

export const PLAN_TO_PT: Record<string, string> = {
  basic: 'basico', intermediate: 'intermediario',
  premium: 'premium', enterprise: 'empresarial',
  basico: 'basico', intermediario: 'intermediario',
  empresarial: 'empresarial',
};
export function toPt(p: string) { return PLAN_TO_PT[p] ?? p ?? 'basico'; }

export const AGENT_EXE_PATH = process.env.AGENT_EXE_PATH ?? join(process.cwd(), 'agent-binary', 'spektr-agent.exe');
export const DESKTOP_EXE_PATH = process.env.DESKTOP_EXE_PATH ?? join(process.cwd(), 'desktop-binary', 'spektr-desktop.exe');

// Sockets & State
export const agentSockets = new Map<string, any>();
export const sessionCallbacks = new Map<string, any>();
export const rdpBinarySockets = new Map<string, any>();
export const rdpLastKeyframe = new Map<string, Buffer>();
export const offlineAlertTimers = new Map<string, NodeJS.Timeout>();
export const OFFLINE_ALERT_DELAY_MS = 2 * 60 * 1000;

let aiWorkerInstance: any = null;
export function getAiWorker(): any { return aiWorkerInstance; }
export function setAiWorker(worker: any) { aiWorkerInstance = worker; }

export const agentRequests = new Map<string, {
  resolve: (value: any) => void;
  reject: (reason?: any) => void;
  timer: ReturnType<typeof setTimeout>;
}>();

export function initWsClusterBus(log?: { info: (m: string) => void; warn: (m: string) => void }): Promise<void> {
  return wsBus.start({
    log,
    onRemoteCommand: async (env) => {
      const sock = agentSockets.get(env.machineId);
      if (!sock || sock.readyState !== sock.OPEN) {
        if (env.kind === 'rpc' && env.replyTo && env.requestId) {
          await wsBus.publishRpcError(env.replyTo, env.requestId, 'Agente offline');
        }
        return;
      }
      if (env.kind === 'rpc' && env.replyTo && env.requestId) {
        wsBus.trackRemoteRpc(env.requestId, env.replyTo);
        const signed = signCommand(env.commandType, { ...env.payload, request_id: env.requestId });
        sock.send(JSON.stringify(signed));
        return;
      }
      const signed = signCommand(env.commandType, env.payload);
      sock.send(JSON.stringify(signed));
    },
    onRemoteRpcReply: (reply) => {
      const pending = agentRequests.get(reply.requestId);
      if (!pending) return;
      clearTimeout(pending.timer);
      agentRequests.delete(reply.requestId);
      if (reply.error) pending.reject(new Error(reply.error));
      else pending.resolve(reply.payload);
    },
  });
}

export async function agentRequest(machineId: string, msgType: string, payload: any = {}, timeoutMs = 15000): Promise<any> {
  const socket = agentSockets.get(machineId);
  if (socket && socket.readyState === socket.OPEN) {
    const requestId = randomBytes(16).toString('hex');
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        agentRequests.delete(requestId);
        reject(new Error('Timeout aguardando resposta do agente'));
      }, timeoutMs);
      agentRequests.set(requestId, { resolve, reject, timer });
      const signed = signCommand(msgType, { ...payload, request_id: requestId });
      socket.send(JSON.stringify(signed));
    });
  }

  // Multi-instance Redis Pub/Sub relay fallback
  if (wsBus.isClusterReady()) {
    const owner = await wsBus.getOwner(machineId);
    if (owner && owner !== wsBus.instanceId) {
      const requestId = randomBytes(16).toString('hex');
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          agentRequests.delete(requestId);
          reject(new Error('Timeout aguardando resposta do agente (cluster)'));
        }, timeoutMs);
        agentRequests.set(requestId, { resolve, reject, timer });
        wsBus.publishCommand(owner, {
          kind: 'rpc',
          machineId,
          commandType: msgType,
          payload,
          requestId,
          replyTo: wsBus.instanceId,
        }).then((sent) => {
          if (!sent) {
            clearTimeout(timer);
            agentRequests.delete(requestId);
            reject(new Error('Agente offline'));
          }
        }).catch((err) => {
          clearTimeout(timer);
          agentRequests.delete(requestId);
          reject(err);
        });
      });
    }
  }

  return Promise.reject(new Error('Agente offline'));
}

// ── Persistent Offline Command Queue ──────────────────────────
export interface DispatchResult {
  delivered: boolean;
  queued: boolean;
  queue_id?: string;
}

/**
 * Envia comando imediatamente se o agente estiver conectado via WebSocket (nesta ou em outra réplica).
 * Caso contrário, persiste na tabela `agent_command_queue` para entrega automática
 * com assinatura HMAC fresca assim que o agente reconectar.
 */
export async function dispatchOrQueueCommand(
  machineId: string,
  clientId: string | null,
  commandType: string,
  payload: Record<string, any>,
  ttlHours = 168
): Promise<DispatchResult> {
  const socket = agentSockets.get(machineId);
  if (socket && socket.readyState === socket.OPEN) {
    try {
      const signed = signCommand(commandType, payload);
      socket.send(JSON.stringify(signed));
      return { delivered: true, queued: false };
    } catch {
      // Fallback silencioso para fila persistente caso o socket tenha caído no instante do envio
    }
  }

  if (wsBus.isClusterReady()) {
    const owner = await wsBus.getOwner(machineId);
    if (owner && owner !== wsBus.instanceId) {
      const relayed = await wsBus.publishCommand(owner, {
        kind: 'command',
        machineId,
        commandType,
        payload,
      });
      if (relayed) {
        return { delivered: true, queued: false };
      }
    }
  }

  const queueId = randomUUID();
  await db.execute(
    `INSERT INTO agent_command_queue (id, machine_id, client_id, command_type, payload, status, expires_at)
     VALUES (?, ?, ?, ?, ?, 'queued', DATE_ADD(NOW(), INTERVAL ? HOUR))`,
    [queueId, machineId, clientId, commandType, JSON.stringify(payload), ttlHours]
  );
  return { delivered: false, queued: true, queue_id: queueId };
}

/**
 * Descarrega comandos enfileirados (FIFO) para uma máquina recém-conectada,
 * gerando assinatura HMAC com timestamp atual para evitar rejeição por anti-replay.
 */
export async function flushQueuedCommands(machineId: string, socket: any, log?: any): Promise<number> {
  if (!socket || socket.readyState !== socket.OPEN) return 0;
  try {
    await db.execute(
      `UPDATE agent_command_queue SET status='expired' WHERE machine_id=? AND status='queued' AND expires_at <= NOW()`,
      [machineId]
    ).catch(() => {});

    const [rows] = await db.execute(
      `SELECT id, command_type, payload, attempts, max_attempts
       FROM agent_command_queue
       WHERE machine_id=? AND status='queued' AND expires_at > NOW()
       ORDER BY created_at ASC
       LIMIT 50`,
      [machineId]
    ) as any;

    if (!rows?.length) return 0;

    let sent = 0;
    for (const row of rows) {
      if (socket.readyState !== socket.OPEN) break;
      try {
        const parsedPayload = typeof row.payload === 'string' ? JSON.parse(row.payload) : row.payload;
        const signed = signCommand(row.command_type, parsedPayload);
        socket.send(JSON.stringify(signed));
        await db.execute(
          `UPDATE agent_command_queue SET status='dispatched', attempts=attempts+1, dispatched_at=NOW() WHERE id=?`,
          [row.id]
        );
        sent++;
      } catch (err: any) {
        const nextAttempts = Number(row.attempts ?? 0) + 1;
        const nextStatus = nextAttempts >= Number(row.max_attempts ?? 3) ? 'failed' : 'queued';
        await db.execute(
          `UPDATE agent_command_queue SET status=?, attempts=? WHERE id=?`,
          [nextStatus, nextAttempts, row.id]
        ).catch(() => {});
        log?.warn(`[QUEUE] Falha ao entregar comando ${row.id} (${row.command_type}) para ${machineId}: ${err?.message || err}`);
      }
    }
    if (sent > 0) {
      log?.info(`[QUEUE] ${machineId} recebeu ${sent} comando(s) represado(s) da fila offline`);
    }
    return sent;
  } catch (err: any) {
    log?.warn(`[QUEUE] Erro ao consultar fila offline de ${machineId}: ${err?.message || err}`);
    return 0;
  }
}

// ── JWT Helpers ───────────────────────────────────────────────
export function signToken(payload: object) {
  return jwt.sign({ ...payload, jti: randomUUID() }, JWT_SECRET, { expiresIn: JWT_EXPIRY } as any);
}
export function verifyToken(token: string): any {
  return jwt.verify(token, JWT_SECRET);
}

// ── Cloudflare & Edge Client IP Resolver ──────────────────────
export function getClientIp(req: any): string {
  return (req?.headers?.['cf-connecting-ip'] as string) ||
         (req?.headers?.['x-real-ip'] as string) ||
         req?.ip ||
         '127.0.0.1';
}

// ── Turnstile ─────────────────────────────────────────────────
export async function verifyTurnstile(token: string | undefined, remoteIp: string): Promise<boolean> {
  const secret = process.env.TURNSTILE_SECRET_KEY;
  if (!secret) return true;
  if (!token) return false;
  try {
    const resp = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ secret, response: token, remoteip: remoteIp }),
    });
    const data = await resp.json() as { success: boolean };
    return !!data.success;
  } catch {
    return false;
  }
}

// ── TOTP ──────────────────────────────────────────────────────
export function makeTotp(email: string, base32Secret?: string): TOTP {
  return new TOTP({
    issuer: 'Spektr RMM',
    label: email,
    algorithm: 'SHA1',
    digits: 6,
    period: 30,
    secret: base32Secret ? Secret.fromBase32(base32Secret) : new Secret({ size: 20 }),
  });
}
export function verifyTotpCode(base32Secret: string, code: string): boolean {
  const totp = makeTotp('', base32Secret);
  return totp.validate({ token: code.replace(/\s/g, ''), window: 1 }) !== null;
}

export function generateOtpCode(): string {
  return String(randomInt(0, 1000000)).padStart(6, '0');
}

export function generatePassword(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789!@#$';
  return Array.from(randomBytes(14)).map(b => chars[b % chars.length]).join('');
}

// ── Auth Middlewares ──────────────────────────────────────────
export async function requireAuth(req: any, reply: any) {
  const auth = req.headers['authorization'] as string;
  if (!auth?.startsWith('Bearer ')) return reply.status(401).send({ error: 'Token required' });
  let decoded: any;
  try {
    decoded = verifyToken(auth.slice(7));
  } catch {
    return reply.status(401).send({ error: 'Invalid token' });
  }
  if (await isTokenRevoked(decoded, cache)) {
    recordAuthEvent('revoked_rejected');
    return reply.status(401).send({ error: 'Sessão revogada. Faça login novamente.' });
  }
  req.user = decoded;
}

export async function requireSuperAdmin(req: any, reply: any) {
  await requireAuth(req, reply);
  if (req.user?.role !== 'superadmin') return reply.status(403).send({ error: 'Superadmin only' });
}

// ── Offline Alerts & Resilience ───────────────────────────────
export function alertEmailHtml(title: string, lines: string[], color: string) {
  return `
    <div style="font-family: Arial, sans-serif; max-width: 480px; margin: 0 auto; color: #1a1a2e;">
      <h2 style="color:${color};">${title}</h2>
      ${lines.map(l => `<p>${l}</p>`).join('')}
      <p style="color:#999; font-size:12px; margin-top:16px;">Alerta automático — Spektr RMM</p>
    </div>
  `;
}

const offlineAlertCorrelator = new OfflineAlertCorrelator({
  debounceMs: OFFLINE_ALERT_DELAY_MS,
  correlationWindowMs: Number(process.env.OFFLINE_CORRELATION_WINDOW_MS ?? 10_000),
  correlationThreshold: Number(process.env.OFFLINE_CORRELATION_THRESHOLD ?? 3),
  resolveMachine: async (machineId) => {
    const [rows] = await db.execute(
      `SELECT m.id, m.hostname, m.status, m.client_id, m.ip_local, m.ip_public, c.contact_email
       FROM machines m LEFT JOIN clients c ON c.id=m.client_id WHERE m.id=?`,
      [machineId]
    ) as any;
    const m = rows?.[0];
    if (!m || m.status !== 'offline') return null;
    return {
      machineId: m.id,
      hostname: m.hostname,
      clientId: m.client_id ?? 'default',
      contactEmail: m.contact_email ?? null,
      ipLocal: m.ip_local ?? null,
      ipPublic: m.ip_public ?? null,
    };
  },
  onSingleAlert: async (m) => {
    recordOfflineAlert('individual');
    if (m.contactEmail) {
      await sendMail(
        m.contactEmail,
        `⚠️ Máquina offline: ${m.hostname}`,
        alertEmailHtml('Máquina offline', [
          `A máquina <strong>${m.hostname}</strong> está desconectada há mais de 2 minutos.`,
        ], '#ef4444')
      );
    }
    const { emitWebhookEvent } = await import('./webhooks');
    await emitWebhookEvent({
      clientId: m.clientId,
      event: 'machine_offline',
      severity: 'critical',
      title: `Máquina Offline: ${m.hostname}`,
      message: `A máquina ${m.hostname} está desconectada há mais de 2 minutos.`,
      machineId: m.machineId,
      hostname: m.hostname,
    });
  },
  onCorrelatedOutage: async (incident) => {
    recordOfflineAlert('correlated');
    const hostnames = incident.machines.map((m) => m.hostname);
    const previewHosts = hostnames.slice(0, 12).join(', ') + (hostnames.length > 12 ? ` (+${hostnames.length - 12})` : '');
    const title = `Queda Correlacionada (${incident.machines.length} máquinas) — ${incident.subnetLabel}`;
    const summary = `${incident.machines.length} máquinas desconectaram simultaneamente em ${incident.subnetLabel}. Provável falha de switch, energia ou link WAN. Afetadas: ${previewHosts}.`;

    if (incident.contactEmail) {
      await sendMail(
        incident.contactEmail,
        `🚨 ${title}`,
        alertEmailHtml(title, [
          `Detectamos <strong>${incident.machines.length} máquinas offline simultaneamente</strong> em <strong>${incident.subnetLabel}</strong>.`,
          `Causa provável: falha de link WAN, switch ou queda de energia (alertas individuais consolidados para evitar spam).`,
          `<strong>Máquinas afetadas:</strong> ${previewHosts}`,
        ], '#ef4444')
      );
    }

    const { emitWebhookEvent } = await import('./webhooks');
    await emitWebhookEvent({
      clientId: incident.clientId,
      event: 'machine_offline',
      severity: 'critical',
      title,
      message: summary,
      hostname: incident.subnetLabel,
      metadata: {
        correlated: true,
        group_key: incident.groupKey,
        subnet_label: incident.subnetLabel,
        affected_count: incident.machines.length,
        machine_ids: incident.machines.map((m) => m.machineId),
        hostnames,
      },
    });

    await insertAudit({
      userId: 'system',
      clientId: incident.clientId,
      action: 'correlated_outage_alert',
      resource: incident.groupKey,
      details: { subnet: incident.subnetLabel, affected_count: incident.machines.length, hostnames },
      ip: '127.0.0.1',
    }).catch(() => {});
  },
});

export function getPendingOfflineAlertCount(): number {
  return offlineAlertCorrelator.pendingCount;
}

export function scheduleOfflineAlert(machineId: string) {
  offlineAlertCorrelator.schedule(machineId);
}

export function cancelOfflineAlert(machineId: string) {
  offlineAlertCorrelator.cancel(machineId);
}

export async function sendResilienceAlert(machineId: string, service: string, event: string) {
  const [rows] = await db.execute(
    `SELECT m.hostname, m.client_id, c.contact_email FROM machines m LEFT JOIN clients c ON c.id=m.client_id WHERE m.id=?`,
    [machineId]
  ) as any;
  const m = rows[0];
  if (!m) return;
  if (m.contact_email) {
    if (event === 'down') {
      await sendMail(m.contact_email, `⚠️ Serviço parado: ${service} em ${m.hostname}`,
        alertEmailHtml('Serviço parado', [
          `O serviço <strong>${service}</strong> na máquina <strong>${m.hostname}</strong> parou e não está configurado para reiniciar automaticamente.`,
        ], '#ef4444'));
    } else if (event === 'auto_restarted') {
      await sendMail(m.contact_email, `🔄 Serviço reiniciado automaticamente: ${service} em ${m.hostname}`,
        alertEmailHtml('Serviço reiniciado automaticamente', [
          `O serviço <strong>${service}</strong> na máquina <strong>${m.hostname}</strong> parou e foi reiniciado automaticamente pela regra de resiliência.`,
        ], '#f59e0b'));
    } else if (event === 'recovered') {
      await sendMail(m.contact_email, `✅ Serviço normalizado: ${service} em ${m.hostname}`,
        alertEmailHtml('Serviço normalizado', [
          `O serviço <strong>${service}</strong> na máquina <strong>${m.hostname}</strong> voltou a funcionar normalmente.`,
        ], '#10b981'));
    }
  }
  const { emitWebhookEvent } = await import('./webhooks');
  const sev = event === 'down' ? 'critical' : event === 'auto_restarted' ? 'warning' : 'info';
  const title = event === 'down'
    ? `Serviço Parado: ${service}`
    : event === 'auto_restarted'
      ? `Serviço Reiniciado Automaticamente: ${service}`
      : `Serviço Normalizado: ${service}`;
  await emitWebhookEvent({
    clientId: m.client_id,
    event: 'resilience_event',
    severity: sev,
    title,
    message: `Evento "${event}" no serviço Windows "${service}" na máquina ${m.hostname}.`,
    machineId,
    hostname: m.hostname,
    metadata: { service, resilience_event: event },
  });
}

export async function insertAudit(event: {
  userId: string;
  clientId: string;
  action: string;
  resource: string;
  details?: any;
  ip: string;
}) {
  try {
    const [last]: any = await db.execute('SELECT integrity_hash FROM audit_log ORDER BY id DESC LIMIT 1');
    const prevHash = (last[0]?.integrity_hash as string) ?? '0'.repeat(64);
    const payload = JSON.stringify({ ...event, prevHash, ts: new Date().toISOString() });
    const hash = createHash('sha256').update(payload).digest('hex') ?? '';
    await db.execute(
      `INSERT INTO audit_log (actor_type, actor_id, actor_ip, action, resource_id, machine_id, client_id, details, integrity_hash, prev_hash, created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,NOW())`,
      [
        event.userId === 'system' ? 'system' : 'user',
        event.userId,
        event.ip,
        event.action,
        event.resource,
        event.resource,
        event.clientId,
        JSON.stringify(event.details ?? {}),
        hash,
        prevHash,
      ]
    );
  } catch (e) {
    console.error('[AUDIT] Erro ao gravar audit log:', e);
  }
}

