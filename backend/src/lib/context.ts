// backend/src/lib/context.ts
// Spektr RMM — Shared Server Context, Auth Middlewares & Utilities
import { Pool } from 'mysql2/promise';
import { getDB } from './database';
import { getCache, CacheClient } from './redis';
import { sendMail } from './mailer';
import { signCommand, verifyCommand } from './hmac';
import jwt from 'jsonwebtoken';
import { TOTP, Secret } from 'otpauth';
import { randomBytes, randomInt, createHash } from 'crypto';
import { join } from 'path';

export { getDB } from './database';
export { getCache } from './redis';
export { sendMail, welcomeEmailHtml } from './mailer';
export { signCommand, verifyCommand } from './hmac';
export * from './schemas';

export const db: Pool = getDB();
export const cache: CacheClient = getCache();

export const n = (v: any): any => (v === undefined || v === '' ? null : v);
export const JWT_SECRET = process.env.JWT_SECRET ?? 'spektr-dev-secret-key-change-in-production';
export const JWT_EXPIRY = process.env.JWT_EXPIRY ?? '24h';

export const CODE_AGENT_VERSION = '2.50.48';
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

export function agentRequest(machineId: string, msgType: string, payload: any = {}, timeoutMs = 15000): Promise<any> {
  const socket = agentSockets.get(machineId);
  if (!socket) return Promise.reject(new Error('Agente offline'));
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

// ── JWT Helpers ───────────────────────────────────────────────
export function signToken(payload: object) {
  return jwt.sign(payload, JWT_SECRET, { expiresIn: JWT_EXPIRY } as any);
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
  try { req.user = verifyToken(auth.slice(7)); }
  catch { return reply.status(401).send({ error: 'Invalid token' }); }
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

export function scheduleOfflineAlert(machineId: string) {
  const existing = offlineAlertTimers.get(machineId);
  if (existing) clearTimeout(existing);
  const timer = setTimeout(async () => {
    offlineAlertTimers.delete(machineId);
    const [rows] = await db.execute(
      `SELECT m.hostname, m.status, c.contact_email FROM machines m LEFT JOIN clients c ON c.id=m.client_id WHERE m.id=?`,
      [machineId]
    ) as any;
    const m = rows[0];
    if (!m || m.status !== 'offline' || !m.contact_email) return;
    await sendMail(m.contact_email, `⚠️ Máquina offline: ${m.hostname}`,
      alertEmailHtml('Máquina offline', [
        `A máquina <strong>${m.hostname}</strong> está desconectada há mais de 2 minutos.`,
      ], '#ef4444'));
  }, OFFLINE_ALERT_DELAY_MS);
  offlineAlertTimers.set(machineId, timer);
}

export function cancelOfflineAlert(machineId: string) {
  const existing = offlineAlertTimers.get(machineId);
  if (existing) { clearTimeout(existing); offlineAlertTimers.delete(machineId); }
}

export async function sendResilienceAlert(machineId: string, service: string, event: string) {
  const [rows] = await db.execute(
    `SELECT m.hostname, c.contact_email FROM machines m LEFT JOIN clients c ON c.id=m.client_id WHERE m.id=?`,
    [machineId]
  ) as any;
  const m = rows[0];
  if (!m?.contact_email) return;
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

