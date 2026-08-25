// Spektr RMM — Backend API v3.0.0 — Multi-tenant + JWT Auth
import 'dotenv/config';
import Fastify from 'fastify';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import websocket from '@fastify/websocket';
import { createPool, Pool } from 'mysql2/promise';
import { createHash, randomUUID, randomBytes, randomInt } from 'crypto';
import { createReadStream, existsSync, readFileSync } from 'fs';
import { join } from 'path';
import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import { TOTP, Secret } from 'otpauth';
import QRCode from 'qrcode';
import nodemailer from 'nodemailer';
import { AIPredictiveWorker, setDbPool } from './workers/ai-worker';
import { CronJob } from 'cron';
import { z } from 'zod';

const db: Pool = createPool({
  host: process.env.DB_HOST!, port: Number(process.env.DB_PORT ?? 3306),
  user: process.env.DB_USER!, password: process.env.DB_PASSWORD!,
  database: process.env.DB_NAME ?? 'railway',
  waitForConnections: true, connectionLimit: 10, timezone: '+00:00',
});

const n = (v: any): any => (v === undefined || v === '' ? null : v);
const JWT_SECRET     = process.env.JWT_SECRET!;
const JWT_EXPIRY     = process.env.JWT_EXPIRY ?? '24h';
// Versão do agente — sempre lida do código, não do .env (evita dessincronização).
// Se AGENT_VERSION estiver no .env, deve ser removido para usar a versão correta.
// IMPORTANTE: bump manual — ficou parada em '2.50.4' por 7 versões (real chegou
// a 2.50.11) sem ninguém notar, porque nada quebra visivelmente: os agentes só
// silenciosamente param de se auto-atualizar (comparação de versão nunca bate
// do jeito certo). Sempre atualizar junto com AgentVersion em agent/main.go.
const CODE_AGENT_VERSION = '2.50.41';
const AGENT_VERSION = (() => {
  const envVer = process.env.AGENT_VERSION;
  if (envVer && envVer !== '2.50.0' && envVer !== CODE_AGENT_VERSION) {
    console.warn(`[WARN] AGENT_VERSION no .env (${envVer}) difere do código (${CODE_AGENT_VERSION}). Usando código.`);
  }
  return CODE_AGENT_VERSION; // Sempre usa a versão do código
})();

// Plan feature flags — which modules each plan includes
const PLAN_FEATURES: Record<string, string[]> = {
  'Básico':        ['machines','inventory','telemetry','map'],
  'Intermediário': ['machines','inventory','telemetry','map','terminal','deploy','scripts','patches','usb','processes'],
  'Premium':       ['machines','inventory','telemetry','map','terminal','deploy','scripts','patches','usb','rdp','ai','reports','audit','processes','resilience'],
  'Enterprise':    ['machines','inventory','telemetry','map','terminal','deploy','scripts','patches','usb','rdp','ai','reports','audit','processes','resilience'],
  'default':       ['machines','inventory','telemetry','map'],
};
// clients.plan stores the plans.slug value ('basic'/'intermediate'/
// 'premium'/'enterprise', set by the admin's plan <select>, which is
// populated directly from plans.slug) — normalizes that (or a legacy
// accented Portuguese value) into the PLAN_FEATURES key. Used by both
// finishLogin() and GET /api/auth/me; used to live duplicated in each
// with 'enterprise' missing from the checks entirely, so every
// Enterprise/Empresarial client silently fell through to 'Básico'
// (the *least* privileged plan) for actual feature access — the badge
// elsewhere displayed "Empresarial" correctly since that's a separate
// lookup table, so this only showed up as broken access, never as a
// wrong label.
function resolvePlanSlug(rawPlan: string | null | undefined): string {
  const p = (rawPlan ?? '').trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  if (p === 'premium') return 'Premium';
  if (p.startsWith('interm')) return 'Intermediário';
  if (p.startsWith('enterprise') || p.startsWith('empresarial')) return 'Enterprise';
  return 'Básico';
}
// Hostinger only deploys the contents of backend/ (as cwd) — no sibling
// agent/ folder exists at runtime — so the binary has to live inside
// backend/ itself, not one level up in the monorepo.
const AGENT_EXE_PATH = process.env.AGENT_EXE_PATH ?? join(process.cwd(), 'agent-binary', 'spektr-agent.exe');

const agentSockets     = new Map<string, any>();
const sessionCallbacks = new Map<string, any>();
const offlineAlertTimers = new Map<string, NodeJS.Timeout>();
const OFFLINE_ALERT_DELAY_MS = 2 * 60 * 1000; // debounce: agent restarts reconnect within ~15s normally

// Mapeamento de planos EN→PT-BR (plans.slug → clients.plan ENUM)
const PLAN_TO_PT: Record<string, string> = {
  basic: 'basico', intermediate: 'intermediario',
  premium: 'premium', enterprise: 'empresarial',
  basico: 'basico', intermediario: 'intermediario',
  empresarial: 'empresarial',
};
function toPt(p: string) { return PLAN_TO_PT[p] ?? p ?? 'basico'; }

// ── JWT helpers ───────────────────────────────────────────────
function signToken(payload: object) {
  return jwt.sign(payload, JWT_SECRET, { expiresIn: JWT_EXPIRY } as any);
}
function verifyToken(token: string): any {
  return jwt.verify(token, JWT_SECRET);
}

// ── Bot protection (Cloudflare Turnstile) ────────────────────────
// TURNSTILE_SECRET_KEY unset = protection off (e.g. local dev before the
// Cloudflare widget is configured) — fails open on purpose so login isn't
// bricked while the keys are being set up, not because it's optional in
// production. Once the env var is set, an invalid/missing token is rejected.
async function verifyTurnstile(token: string | undefined, remoteIp: string): Promise<boolean> {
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
    // Cloudflare unreachable — fail closed, an unverifiable login attempt
    // is treated the same as a failed one rather than silently let through.
    return false;
  }
}

// ── Input validation (zod) ───────────────────────────────────────────────
// Applied to every route that writes to the database from req.body. Unknown
// extra keys are silently stripped (zod's default z.object behavior, not
// .strict()) rather than rejected, since some frontend forms send a superset
// of fields the route actually reads.
function validate<T extends z.ZodTypeAny>(schema: T, body: unknown): { data: z.infer<T> } | { error: string } {
  const result = schema.safeParse(body ?? {});
  if (!result.success) {
    const issue = result.error.issues[0];
    return { error: `${issue.path.join('.') || 'body'}: ${issue.message}` };
  }
  return { data: result.data };
}

const optStr = z.string().trim().optional().nullable();
const optNum = z.coerce.number().optional().nullable();
const idList = z.array(z.string().min(1));

const LoginSchema = z.object({
  email: z.string().trim().email('Email inválido'),
  password: z.string().min(1, 'Senha obrigatória'),
  turnstile_token: z.string().optional(),
});
const TwoFaLoginVerifySchema = z.object({
  pending_token: z.string().min(1),
  code: z.string().min(1),
});
const ClientPlanSchema = z.object({
  plan: z.enum(['Básico', 'Intermediário', 'Premium']),
});
const ChangePasswordSchema = z.object({
  current_password: z.string().min(1),
  new_password: z.string().min(8, 'A nova senha precisa ter ao menos 8 caracteres'),
});
const TwoFaConfirmSchema = z.object({
  secret: z.string().min(1),
  code: z.string().min(1),
});
const TwoFaConfirmEmailSchema = z.object({
  confirm_token: z.string().min(1),
  code: z.string().min(1),
});
const TwoFaDisableSchema = z.object({
  password: z.string().min(1),
});

const ClientUpsertSchema = z.object({
  name: z.string().trim().min(1, 'Nome obrigatório'),
  contact_email: z.string().trim().email('Email inválido'),
  contact_phone: optStr,
  cnpj: optStr,
  plan: z.string().trim().min(1),
  monthly_value: optNum,
  payment_day: optNum,
  payment_method: optStr,
  contract_start: optStr,
  contract_end: optStr,
  is_active: z.union([z.boolean(), z.number()]).optional(),
  responsible_name: optStr,
  responsible_phone: optStr,
  notes: optStr,
});
const ClientUserCreateSchema = z.object({
  email: z.string().trim().email('Email inválido'),
  name: z.string().trim().min(1),
  role: z.string().trim().optional(),
  password: z.string().min(8).optional(),
});
const ClientKeySchema = z.object({
  name: optStr,
});
const PlanUpdateSchema = z.object({
  name: optStr,
  max_machines: optNum,
  price_monthly: optNum,
  features: z.any().optional(),
});
const PaymentCreateSchema = z.object({
  reference: z.string().trim().min(1),
  due_date: z.string().min(1),
  amount: z.coerce.number(),
  payment_method: optStr,
  notes: optStr,
});
const PaymentUpdateSchema = z.object({
  status: z.string().trim().min(1),
  paid_date: optStr,
  notes: optStr,
});
const MachineLocationSchema = z.object({
  latitude: z.coerce.number(),
  longitude: z.coerce.number(),
});
const AgentUpdateNotifySchema = z.object({
  current: z.string().min(1),
  latest: z.string().min(1),
});
const AiResolveSchema = z.object({
  notes: optStr,
});
const TerminalStartSchema = z.object({
  shell: optStr,
  mode: optStr,
  operator_name: optStr,
});
const TerminalCommandSchema = z.object({
  session_id: z.string().min(1),
  command: z.string().min(1),
  sequence: z.coerce.number(),
});
const TerminalEndSchema = z.object({
  session_id: z.string().min(1),
});
const DeploySchema = z.object({
  name: z.string().trim().min(1),
  source_type: z.string().trim().min(1),
  source_url: z.string().trim().min(1),
  args: optStr,
  machine_ids: idList.min(1, 'Selecione ao menos uma máquina'),
});
const GroupCreateSchema = z.object({
  name: z.string().trim().min(1),
  description: optStr,
  machine_ids: idList.optional(),
  address: optStr,
  latitude: optNum,
  longitude: optNum,
});
const GroupUpdateSchema = z.object({
  name: optStr,
  description: optStr,
  address: optStr,
  latitude: optNum,
  longitude: optNum,
});
const GroupMachinesSchema = z.object({
  machine_ids: idList,
});
const ScriptUpsertSchema = z.object({
  name: z.string().trim().min(1),
  description: optStr,
  shell: optStr,
  content: z.string().min(1, 'Conteúdo do script obrigatório'),
});
const ScriptRunSchema = z.object({
  machine_ids: idList.min(1, 'Selecione ao menos uma máquina'),
  schedule_id: optStr,
});
const ScheduleCreateSchema = z.object({
  script_id: z.string().min(1),
  name: z.string().trim().min(1),
  schedule_type: z.string().trim().min(1),
  interval_minutes: optNum,
  fixed_cron: optStr,
  target_type: z.string().trim().min(1),
  target_group_id: optStr,
  target_machine_ids: z.array(z.string()).optional(),
});
const UsbPolicyCreateSchema = z.object({
  name: z.string().trim().min(1),
  description: optStr,
  action: z.enum(['block', 'unblock']),
  target_type: z.string().trim().min(1),
  target_machine_id: optStr,
  target_group_id: optStr,
  schedule_type: optStr,
  scheduled_at: optStr,
  cron_expression: optStr,
});
const PolicyCreateSchema = z.object({
  name: z.string().trim().min(1),
  description: optStr,
  policy_type: optStr,
  action: z.string().trim().min(1),
  target_type: optStr,
  target_machine_id: optStr,
  target_group_id: optStr,
});
const PatchJobCreateSchema = z.object({
  name: z.string().trim().min(1),
  machine_ids: idList.min(1),
  kb_numbers: z.array(z.string().min(1)).min(1),
});
const RdpStartSchema = z.object({
  mode: optStr,
  operator_name: optStr,
  monitor_idx: optNum,
  scale: optNum,
});
const RdpInputSchema = z.object({
  session_id: z.string().min(1),
  input_type: z.string().min(1),
  data: z.any(),
});
const RdpClipboardGetSchema = z.object({
  session_id: z.string().min(1),
});
const RdpClipboardSetSchema = z.object({
  session_id: z.string().min(1),
  text: optStr,
});
const RdpStopSchema = z.object({
  session_id: optStr,
});
const RdpMonitorSchema = z.object({
  session_id: z.string().min(1),
  monitor_idx: z.coerce.number(),
});
const ResilienceRuleSchema = z.object({
  name: z.string().trim().min(1),
  service_name: z.string().trim().min(1),
  auto_restart: z.union([z.boolean(), z.number()]).optional(),
});

// ── TOTP (2FA) helpers ──────────────────────────────────────────
function makeTotp(email: string, base32Secret?: string) {
  return new TOTP({
    issuer: 'Spektr RMM',
    label: email,
    algorithm: 'SHA1',
    digits: 6,
    period: 30,
    secret: base32Secret ? Secret.fromBase32(base32Secret) : new Secret({ size: 20 }),
  });
}
function verifyTotpCode(base32Secret: string, code: string): boolean {
  const totp = makeTotp('', base32Secret);
  return totp.validate({ token: code.replace(/\s/g, ''), window: 1 }) !== null;
}

// Shared by /api/auth/login (no 2FA) and /api/auth/2fa/login-verify (after code check)
async function finishLogin(user: any) {
  await db.execute('UPDATE users SET last_login=NOW() WHERE id=?', [user.id]);
  let client = null;
  let plan = null;
  if (user.client_id) {
    const [clients] = await db.execute(`SELECT id,name,plan,max_devices FROM clients WHERE id=?`,[user.client_id]) as any;
    if (clients.length) { client = clients[0]; plan = { slug: client.plan, max_devices: client.max_devices }; }
  }
  const token = signToken({ id: user.id, email: user.email, name: user.name, role: user.role, client_id: user.client_id ?? null });
  const planSlug: string = resolvePlanSlug(client?.plan);
  const features: string[] = PLAN_FEATURES[planSlug] ?? PLAN_FEATURES['Básico'];
  const isSuperAdmin = user.role === 'superadmin';
  return {
    token,
    user: { id: user.id, email: user.email, name: user.name, role: user.role, client_id: user.client_id, plan: planSlug, features: isSuperAdmin ? Object.values(PLAN_FEATURES).flat().filter((v,i,a)=>a.indexOf(v)===i) : features },
    client, plan,
    must_change_password: !!user.must_change_password,
    // One combined gate for both the LGPD data-processing notice and
    // Terms of Service acceptance — shown as a single screen. Existing
    // users who already accepted the LGPD banner before ToS tracking
    // existed will still have tos_accepted_at NULL, so they're correctly
    // re-prompted once when this ships.
    consent_required: !user.lgpd_consent_at || !user.tos_accepted_at,
  };
}

// ── SMTP mailer ───────────────────────────────────────────────
const mailer = process.env.SMTP_HOST ? nodemailer.createTransport({
  host: process.env.SMTP_HOST,
  port: Number(process.env.SMTP_PORT ?? 465),
  secure: Number(process.env.SMTP_PORT ?? 465) === 465,
  auth: { user: process.env.SMTP_USER ?? '', pass: process.env.SMTP_PASSWORD ?? '' },
}) : null;

let aiWorker: AIPredictiveWorker | null = null;

async function sendMail(to: string, subject: string, html: string) {
  if (!mailer) { console.warn(`[MAIL] SMTP não configurado — email "${subject}" não enviado para ${to}`); return false; }
  try {
    await mailer.sendMail({ from: process.env.SMTP_FROM ?? 'no-reply@objetivaatacadista.com.br', to, subject, html });
    return true;
  } catch (err) {
    console.error('[MAIL] Falha ao enviar email:', err);
    return false;
  }
}

function generatePassword(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789!@#$';
  return Array.from(randomBytes(14)).map(b => chars[b % chars.length]).join('');
}

function welcomeEmailHtml(clientName: string, email: string, password: string) {
  const loginUrl = (process.env.CORS_ORIGIN ?? 'https://spektrpanel.objetivaatacadista.com.br').split(',')[0].trim();
  return `
    <div style="font-family: Arial, sans-serif; max-width: 480px; margin: 0 auto; color: #1a1a2e;">
      <h2>Bem-vindo à Spektr RMM</h2>
      <p>A conta da <strong>${clientName}</strong> foi criada na plataforma Spektr RMM.</p>
      <p>Use as credenciais abaixo para o primeiro acesso:</p>
      <table style="background:#f5f5f5; border-radius:8px; padding:4px; width:100%; border-collapse:collapse;">
        <tr><td style="padding:8px;"><strong>E-mail:</strong></td><td style="padding:8px;">${email}</td></tr>
        <tr><td style="padding:8px;"><strong>Senha:</strong></td><td style="padding:8px; font-family:monospace;">${password}</td></tr>
      </table>
      <p style="margin-top:16px;">Recomendamos trocar a senha após o primeiro login, em <em>Configurações → Segurança</em>.</p>
      <p><a href="${loginUrl}" style="background:#f59e0b; color:#0a0f1e; padding:10px 20px; border-radius:8px; text-decoration:none; display:inline-block; margin-top:8px; font-weight:bold;">Acessar o painel</a></p>
    </div>
  `;
}

function generateOtpCode(): string {
  return String(randomInt(0, 1000000)).padStart(6, '0');
}

function otpEmailHtml(code: string) {
  return `
    <div style="font-family: Arial, sans-serif; max-width: 480px; margin: 0 auto; color: #1a1a2e;">
      <h2>Código de acesso</h2>
      <p>Use o código abaixo para concluir seu login na Spektr RMM:</p>
      <p style="font-size: 32px; font-weight: bold; letter-spacing: 8px; text-align:center; background:#f5f5f5; border-radius:8px; padding:16px;">${code}</p>
      <p style="color:#666; font-size:13px;">Válido por 5 minutos. Se não foi você, ignore este email.</p>
    </div>
  `;
}

function alertEmailHtml(title: string, lines: string[], color: string) {
  return `
    <div style="font-family: Arial, sans-serif; max-width: 480px; margin: 0 auto; color: #1a1a2e;">
      <h2 style="color:${color};">${title}</h2>
      ${lines.map(l => `<p>${l}</p>`).join('')}
      <p style="color:#999; font-size:12px; margin-top:16px;">Alerta automático — Spektr RMM</p>
    </div>
  `;
}

// Debounced: cancel if the machine reconnects before OFFLINE_ALERT_DELAY_MS
// elapses (routine restarts/updates reconnect in ~15s and shouldn't page anyone).
function scheduleOfflineAlert(machineId: string) {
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

function cancelOfflineAlert(machineId: string) {
  const existing = offlineAlertTimers.get(machineId);
  if (existing) { clearTimeout(existing); offlineAlertTimers.delete(machineId); }
}

async function sendResilienceAlert(machineId: string, service: string, event: string) {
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

// ── Auth middleware ───────────────────────────────────────────
async function requireAuth(req: any, reply: any) {
  const auth = req.headers['authorization'] as string;
  if (!auth?.startsWith('Bearer ')) return reply.status(401).send({ error: 'Token required' });
  try { req.user = verifyToken(auth.slice(7)); }
  catch { return reply.status(401).send({ error: 'Invalid token' }); }
}
async function requireSuperAdmin(req: any, reply: any) {
  await requireAuth(req, reply);
  if (req.user?.role !== 'superadmin') return reply.status(403).send({ error: 'Superadmin only' });
}

// ── saveInventory ─────────────────────────────────────────────
async function saveInventory(machineId: string, inv: any, clientId: string) {
  const now = new Date();
  await db.execute(`
    INSERT INTO machines
      (id,client_id,hostname,os_name,os_version,os_arch,cpu_model,ram_total_mb,
       hardware_hash,previous_hash,hash_changed_at,agent_version,agent_key,last_seen,status)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,'agent',NOW(),'online')
    ON DUPLICATE KEY UPDATE
      hostname=IF(VALUES(hostname) IS NOT NULL AND VALUES(hostname)!='',VALUES(hostname),hostname),os_name=IF(VALUES(os_name) IS NOT NULL,VALUES(os_name),os_name),cpu_model=IF(VALUES(cpu_model) IS NOT NULL,VALUES(cpu_model),cpu_model),
      ram_total_mb=IF(VALUES(ram_total_mb) IS NOT NULL,VALUES(ram_total_mb),ram_total_mb),
      previous_hash=hardware_hash,
      hardware_hash=IF(VALUES(hardware_hash) IS NOT NULL AND VALUES(hardware_hash)!='',VALUES(hardware_hash),hardware_hash),
      hash_changed_at=IF(hardware_hash!=VALUES(hardware_hash),NOW(),hash_changed_at),
      agent_version=VALUES(agent_version),last_seen=NOW(),status='online',
      agent_update_target=CASE WHEN agent_update_target=VALUES(agent_version) THEN NULL ELSE agent_update_target END
  `, [machineId,clientId,n(inv.hostname)??machineId.split('-').slice(0,-1).join('-'),n(inv.os),n(inv.os_version),n(inv.os_arch),
      n(inv.cpu?.name),n(inv.total_ram_mb),n(inv.hardware_hash)??'',
      n(inv.prev_hash)??'',inv.hash_changed?now:null,n(inv.agent_version)]);

  await db.execute('DELETE FROM bios_inventory WHERE machine_id=?',[machineId]);
  if (inv.bios) await db.execute(`INSERT INTO bios_inventory (machine_id,manufacturer,version,serial_number,release_date,collected_at) VALUES (?,?,?,?,?,?)`,
    [machineId,n(inv.bios.manufacturer),n(inv.bios.version),n(inv.bios.serial_number),n(inv.bios.release_date),now]);
  await db.execute('DELETE FROM baseboard_inventory WHERE machine_id=?',[machineId]);
  if (inv.baseboard) await db.execute(`INSERT INTO baseboard_inventory (machine_id,manufacturer,product,serial_number,version,collected_at) VALUES (?,?,?,?,?,?)`,
    [machineId,n(inv.baseboard.manufacturer),n(inv.baseboard.product),n(inv.baseboard.serial_number),n(inv.baseboard.version),now]);
  await db.execute('DELETE FROM cpu_inventory WHERE machine_id=?',[machineId]);
  if (inv.cpu) await db.execute(`INSERT INTO cpu_inventory (machine_id,name,manufacturer,processor_id,cores,logical_cores,max_clock_mhz,architecture,socket,collected_at) VALUES (?,?,?,?,?,?,?,?,?,?)`,
    [machineId,n(inv.cpu.name),n(inv.cpu.manufacturer),n(inv.cpu.processor_id),n(inv.cpu.cores),n(inv.cpu.logical_cores),n(inv.cpu.max_clock_mhz),n(inv.cpu.architecture),n(inv.cpu.socket),now]);
  await db.execute('DELETE FROM ram_inventory WHERE machine_id=?',[machineId]);
  if (inv.ram?.length) for (const slot of inv.ram)
    await db.execute(`INSERT INTO ram_inventory (machine_id,slot,bank,capacity_mb,speed_mhz,manufacturer,serial_number,part_number,memory_type,voltage_v,collected_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
      [machineId,n(slot.slot),n(slot.bank),n(slot.capacity_mb),n(slot.speed_mhz),n(slot.manufacturer),n(slot.serial_number),n(slot.part_number),n(slot.type),n(slot.voltage_v),now]);
  await db.execute('DELETE FROM disk_inventory WHERE machine_id=?',[machineId]);
  if (inv.disks?.length) for (const disk of inv.disks)
    await db.execute(`INSERT INTO disk_inventory (machine_id,device_id,model,serial_number,size_gb,interface_type,media_type,firmware,health_status,temperature_c,power_on_hours,wear_pct,smart_reallocated_sectors,smart_read_errors,collected_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [machineId,n(disk.device_id),n(disk.model),n(disk.serial_number),n(disk.size_gb),n(disk.bus_type),n(disk.media_type),n(disk.firmware),n(disk.health_status)??"Unknown",n(disk.temperature_c),n(disk.power_on_hours),n(disk.wear_pct),n(disk.read_errors)??0,n(disk.write_errors)??0,now]);
  await db.execute('DELETE FROM gpu_inventory WHERE machine_id=?',[machineId]);
  if (inv.gpus?.length) for (const gpu of inv.gpus)
    await db.execute(`INSERT INTO gpu_inventory (machine_id,name,vram_mb,driver_version,pnp_device_id,collected_at) VALUES (?,?,?,?,?,?)`,
      [machineId,n(gpu.name),n(gpu.vram_mb),n(gpu.driver_version),n(gpu.pnp_device_id),now]);
  await db.execute('DELETE FROM network_inventory WHERE machine_id=?',[machineId]);
  if (inv.network?.length) for (const nic of inv.network) {
    if (!nic.mac) continue;
    await db.execute(`INSERT INTO network_inventory (machine_id,mac_address,description,ip_addresses,gateway,collected_at) VALUES (?,?,?,?,?,?)`,
      [machineId,n(nic.mac),n(nic.description),JSON.stringify(nic.ips??[]),n(nic.gateway),now]);
  }
  if (inv.software?.length) {
    await db.execute('DELETE FROM software_inventory WHERE machine_id=?',[machineId]);
    for (const sw of inv.software) {
      let installDate: Date|null = null;
      if (sw.install_date?.length>=8) { try { const d=sw.install_date.replace(/\D/g,''); const dt=new Date(`${d.slice(0,4)}-${d.slice(4,6)}-${d.slice(6,8)}`); if (!isNaN(dt.getTime())) installDate=dt; } catch { installDate=null; } }
      await db.execute(`INSERT INTO software_inventory (machine_id,name,version,publisher,install_date,size_kb,detected_at) VALUES (?,?,?,?,?,?,?)`,
        [machineId,n(sw.name),n(sw.version),n(sw.publisher),installDate,sw.size_kb??0,now]);
    }
  }
  // Save volumes (logical disk partitions with usage)
  app.log.info(`[VOL] ${machineId}: ${inv.volumes?.length ?? 0} partitions received`);
  if (inv.volumes?.length) {
    const volJson = JSON.stringify(inv.volumes);
    await db.execute('UPDATE machines SET volumes=? WHERE id=?', [volJson, machineId]);
    app.log.info(`[VOL] ${machineId}: saved OK`);
  }
  // Save Windows license snapshot — agent always collects this (queryLicense()),
  // but the backend never persisted it, so the inventory page's License tab
  // showed "Instale o agente v2.45+" for every machine regardless of version.
  if (inv.license) {
    await db.execute('UPDATE machines SET license=? WHERE id=?', [JSON.stringify(inv.license), machineId]);
  }

  await db.execute(`INSERT INTO hardware_hash_history (machine_id,hash,previous_hash,change_detected,recorded_at) VALUES (?,?,?,?,?)`,
    [machineId,n(inv.hardware_hash),n(inv.prev_hash),inv.hash_changed?1:0,now]);
  if (inv.hash_changed) await db.execute(`INSERT INTO maintenance_history (machine_id,event_type,description,hash_before,hash_after,occurred_at) VALUES (?,'hardware_change','Hardware change detected by agent',?,?,?)`,
    [machineId,n(inv.prev_hash),n(inv.hardware_hash),now]);
  if (inv.geo) {
    await db.execute(`UPDATE machines SET public_ip=?,city=?,region=?,country=?,country_code=?,isp=?,
      latitude=CASE WHEN ?='gps' THEN ? WHEN location_source='gps' THEN latitude WHEN (latitude IS NULL OR latitude=0) THEN ? ELSE latitude END,
      longitude=CASE WHEN ?='gps' THEN ? WHEN location_source='gps' THEN longitude WHEN (longitude IS NULL OR longitude=0) THEN ? ELSE longitude END,
      location_source=CASE WHEN ?='gps' THEN 'gps' WHEN location_source='gps' THEN 'gps' ELSE 'ip' END WHERE id=?`,
      [n(inv.geo.public_ip),n(inv.geo.city),n(inv.geo.region),n(inv.geo.country),n(inv.geo.country_code),n(inv.geo.isp),
       n(inv.geo.source),inv.geo.latitude??null,inv.geo.latitude??null,
       n(inv.geo.source),inv.geo.longitude??null,inv.geo.longitude??null,
       n(inv.geo.source),machineId]);
  }
}

async function saveTelemetry(machineId: string, tel: any) {
  await db.execute(`INSERT INTO telemetry (machine_id,cpu_usage_pct,cpu_temp_c,ram_used_mb,ram_total_mb,ram_usage_pct,disk_usage,net_sent_kbps,net_recv_kbps,disk_read_mbps,disk_write_mbps,uptime_hours,recorded_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,NOW())`,
    [machineId,n(tel.cpu_usage_pct),n(tel.cpu_temp_c),n(tel.ram_used_mb),n(tel.ram_total_mb),n(tel.ram_usage_pct),tel.disk_usage_pct?JSON.stringify(tel.disk_usage_pct):null,n(tel.net_sent_kbps),n(tel.net_recv_kbps),n(tel.disk_read_mbps),n(tel.disk_write_mbps),n(tel.uptime_hours)]);
  // Atualiza usuário logado e histórico de logins. A empty string means the
  // agent genuinely detected nobody logged in — but if it's an empty string
  // from a transient detection miss (WMI momentarily unavailable, a timed-out
  // fallback), we don't want that to blank out a previously-known-good value
  // for one bad cycle. COALESCE-style: only overwrite when non-empty.
  const cu = tel.current_user || null;
  const ll = tel.last_logins?.length ? JSON.stringify(tel.last_logins) : null;
  // agent_version só vinha do inventário completo (a cada 6h), então o painel
  // podia ficar mostrando a versão antiga por até 6h depois de um auto-update
  // real ter acontecido. Telemetria roda a cada ~60s, então usá-la pra isso
  // também deixa o painel muito mais próximo do tempo real — e junto, limpa
  // agent_update_target assim que a versão reportada bate com o alvo, o que
  // é o sinal de "terminou de atualizar".
  const av = tel.agent_version ?? null;
  // Upsert básico para garantir que a máquina existe mesmo antes do inventário
  await db.execute(
    `INSERT INTO machines (id, client_id, hostname, hardware_hash, previous_hash, agent_key, last_seen, status, agent_version) VALUES (?, 'default', ?, '', '', 'agent', NOW(), 'online', ?)
     ON DUPLICATE KEY UPDATE last_seen=NOW(), status='online',
       \`current_user\`=COALESCE(?, \`current_user\`), last_logins=?,
       agent_version=COALESCE(?, agent_version),
       agent_update_target=CASE WHEN agent_update_target=? THEN NULL ELSE agent_update_target END`,
    [machineId, machineId, av, cu, ll, av, av]
  );
}

// ─────────────────────────────────────────────────────────────
// trustProxy é essencial: a Hostinger termina TLS numa proxy na frente do
// processo Node, então sem isso req.ip sempre resolve pro IP interno da
// proxy — rate limit (e qualquer coisa por IP) vira um balde único
// compartilhado por TODO o tráfego, de todos os clientes, ao mesmo tempo.
const app = Fastify({ logger: true, trustProxy: true });

// Some client on at least one machine consistently sends
// "Content-Type: application/json" on bodyless PATCH/DELETE calls (restore,
// kill process, etc.) despite the frontend code never setting it there —
// most likely HTTPS traffic inspection (e.g. Bitdefender) on that network
// adding the header in transit. Fastify's default JSON parser rejects an
// empty body under that content-type with FST_ERR_CTP_EMPTY_JSON_BODY
// before any route handler runs, which silently broke those actions for
// that client with no way to see why. Treating an empty/whitespace body as
// {} instead of erroring is a defensible relaxation regardless of the
// cause — bodyless requests are legitimate everywhere else in this API.
app.addContentTypeParser('application/json', { parseAs: 'string' }, (req, body, done) => {
  const str = (body as string).trim();
  if (str === '') { done(null, {}); return; }
  try { done(null, JSON.parse(str)); } catch (err) { done(err as Error, undefined); }
});

async function main() {
  // ── Garantir que colunas NOT NULL tenham DEFAULT correto ────────────────
  await db.execute("ALTER TABLE audit_log MODIFY COLUMN hash VARCHAR(64) NULL DEFAULT ''").catch(()=>{});
  await db.execute("ALTER TABLE audit_log MODIFY COLUMN prev_hash VARCHAR(64) NULL DEFAULT ''").catch(()=>{});
  await db.execute("ALTER TABLE machines MODIFY COLUMN hardware_hash VARCHAR(64) NULL DEFAULT ''").catch(()=>{});
  await db.execute("ALTER TABLE machines MODIFY COLUMN previous_hash VARCHAR(64) NULL DEFAULT ''").catch(()=>{});
  await db.execute("ALTER TABLE machines MODIFY COLUMN agent_key VARCHAR(64) NULL DEFAULT 'agent'").catch(()=>{});
  await db.execute("ALTER TABLE machines MODIFY COLUMN os_name VARCHAR(200) NULL").catch(()=>{});
  await db.execute("ALTER TABLE machines MODIFY COLUMN os_version VARCHAR(100) NULL").catch(()=>{});
  await db.execute("ALTER TABLE machines MODIFY COLUMN os_arch VARCHAR(50) NULL").catch(()=>{});
  await db.execute("ALTER TABLE machines MODIFY COLUMN cpu_model VARCHAR(200) NULL").catch(()=>{});
  await db.execute("ALTER TABLE machines MODIFY COLUMN ram_total_mb BIGINT NULL").catch(()=>{});
  await db.execute("ALTER TABLE machines MODIFY COLUMN agent_version VARCHAR(20) NULL").catch(()=>{});

  await db.execute(`CREATE TABLE IF NOT EXISTS resilience_rules (
    id VARCHAR(36) PRIMARY KEY, machine_id VARCHAR(64) NOT NULL,
    name VARCHAR(120) NOT NULL, service_name VARCHAR(120) NOT NULL,
    auto_restart TINYINT(1) DEFAULT 1,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_rr_machine (machine_id)
  )`).catch(()=>{});

  const corsOrigins = (process.env.CORS_ORIGIN ?? 'http://localhost:3002')
    .split(',').map(s => s.trim()).filter(Boolean);
  await app.register(cors, { origin: corsOrigins, credentials: true });
  await app.register(helmet, {
    contentSecurityPolicy: false,
    // API-only process (no HTML served here — CSP belongs on the frontend
    // that actually renders documents) but HSTS still matters: it tells the
    // browser to never downgrade this origin to plain HTTP again, closing
    // the window an active MITM could otherwise use on the first request.
    hsts: { maxAge: 15552000, includeSubDomains: true },
  });
  await app.register(rateLimit, { max: 300, timeWindow: '1 minute' });
  await app.register(websocket);

  // trustProxy (above) makes req.protocol reflect the real original scheme
  // behind Hostinger's TLS-terminating proxy, so this only fires for an
  // actual plain-HTTP request — never for normal HTTPS traffic, which
  // arrives here as internal HTTP after termination. Gated on hostname
  // rather than NODE_ENV: backend/.env has NODE_ENV=development even
  // though it points at the production DB, and we can't confirm Hostinger
  // sets it correctly on deploy — checking for localhost/LAN is the only
  // signal that's actually reliable for "this is local dev, don't redirect".
  const isLocalHost = (host: string) =>
    host === 'localhost' || host.startsWith('127.') || host.startsWith('192.168.') || host.startsWith('0.0.0.0');
  app.addHook('onRequest', async (req, reply) => {
    if (req.protocol !== 'https' && !isLocalHost(req.hostname)) {
      return reply.redirect(`https://${req.hostname}${req.url}`, 308);
    }
  });

  app.get('/health', async () => ({ status: 'ok', version: '2.50.0', time: new Date().toISOString() }));

  // ══════════════════════════════════════════════════════════════
  // AUTH
  // ══════════════════════════════════════════════════════════════
  app.post('/api/auth/login', { config: { rateLimit: { max: 5, timeWindow: '1 minute' } } }, async (req: any, reply) => {
    const v = validate(LoginSchema, req.body);
    if ('error' in v) return reply.status(400).send({ error: v.error });
    const { email, password, turnstile_token } = v.data;
    if (!(await verifyTurnstile(turnstile_token, req.ip))) {
      return reply.status(403).send({ error: 'Verificação anti-bot falhou, recarregue a página' });
    }
    const [users] = await db.execute(`SELECT * FROM users WHERE email=? AND is_active=1 AND deleted_at IS NULL`, [email]) as any;
    if (!users.length) return reply.status(401).send({ error: 'Credenciais inválidas' });
    const user = users[0];
    const valid = await bcrypt.compare(password, user.pwd_hash);
    if (!valid) return reply.status(401).send({ error: 'Credenciais inválidas' });
    if (user.mfa_method === 'email') {
      const code = generateOtpCode();
      const codeHash = createHash('sha256').update(code).digest('hex');
      const pending_token = jwt.sign({ id: user.id, pending2fa: true, method: 'email', codeHash }, JWT_SECRET, { expiresIn: '5m' });
      await sendMail(user.email, 'Seu código de acesso — Spektr RMM', otpEmailHtml(code));
      return { requires_2fa: true, pending_token, method: 'email' };
    }
    if (user.mfa_method === 'totp' && user.totp_secret) {
      const pending_token = jwt.sign({ id: user.id, pending2fa: true, method: 'totp' }, JWT_SECRET, { expiresIn: '5m' });
      return { requires_2fa: true, pending_token, method: 'totp' };
    }
    return finishLogin(user);
  });

  app.post('/api/auth/2fa/login-verify', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (req: any, reply) => {
    const v = validate(TwoFaLoginVerifySchema, req.body);
    if ('error' in v) return reply.status(400).send({ error: v.error });
    const { pending_token, code } = v.data;
    let payload: any;
    try { payload = jwt.verify(pending_token, JWT_SECRET); }
    catch { return reply.status(401).send({ error: 'Sessão de login expirada, faça login novamente' }); }
    if (!payload?.pending2fa) return reply.status(401).send({ error: 'Token inválido' });

    if (payload.method === 'email') {
      const codeHash = createHash('sha256').update(String(code).replace(/\s/g,'')).digest('hex');
      if (codeHash !== payload.codeHash) return reply.status(401).send({ error: 'Código incorreto' });
      const [users2] = await db.execute(`SELECT * FROM users WHERE id=? AND is_active=1 AND deleted_at IS NULL`, [payload.id]) as any;
      if (!users2.length) return reply.status(401).send({ error: 'Usuário inválido' });
      return finishLogin(users2[0]);
    }

    const [users2] = await db.execute(`SELECT * FROM users WHERE id=? AND is_active=1 AND deleted_at IS NULL`, [payload.id]) as any;
    if (!users2.length || !users2[0].totp_secret) return reply.status(401).send({ error: 'Usuário inválido' });
    const user2 = users2[0];
    if (!verifyTotpCode(user2.totp_secret, code)) return reply.status(401).send({ error: 'Código incorreto' });
    return finishLogin(user2);
  });
  app.get('/api/auth/me', { preHandler: requireAuth }, async (req: any) => {
    // Use explicit columns to avoid u.plan vs c.plan conflict (u.* would shadow c.plan)
    const [rows] = await db.execute(
      `SELECT u.id,u.email,u.name,u.role,u.client_id,u.last_login,
              c.name as client_name, COALESCE(c.plan,'Básico') as plan, c.max_devices
       FROM users u LEFT JOIN clients c ON c.id=u.client_id WHERE u.id=?`,
      [req.user.id]
    ) as any;
    const u = rows[0];
    if (!u) return null;
    const plan: string = resolvePlanSlug(u.plan);
    const features: string[] = PLAN_FEATURES[plan] ?? PLAN_FEATURES['Básico'];
    return { ...u, plan, features };
  });
  // Client can change their own plan
  app.patch('/api/client/plan', { preHandler: requireAuth }, async (req: any, reply) => {
    const v = validate(ClientPlanSchema, req.body);
    if ('error' in v) return reply.status(400).send({ error: v.error });
    const { plan } = v.data;
    if (!req.user.client_id) return {error:'Sem cliente associado'};
    await db.execute('UPDATE clients SET plan=? WHERE id=?', [plan, req.user.client_id]);
    const features = PLAN_FEATURES[plan] ?? PLAN_FEATURES['Básico'];
    return { plan, features };
  });


  app.post('/api/auth/change-password', { preHandler: requireAuth }, async (req: any, reply) => {
    const v = validate(ChangePasswordSchema, req.body);
    if ('error' in v) return reply.status(400).send({ error: v.error });
    const { current_password, new_password } = v.data;
    const [users] = await db.execute('SELECT * FROM users WHERE id=?',[req.user.id]) as any;
    if (!users.length) return reply.status(404).send({ error: 'Usuário não encontrado' });
    const valid = await bcrypt.compare(current_password, users[0].pwd_hash);
    if (!valid) return reply.status(401).send({ error: 'Senha atual incorreta' });
    const hash = await bcrypt.hash(new_password, 10);
    await db.execute('UPDATE users SET pwd_hash=?, must_change_password=0 WHERE id=?',[hash, req.user.id]);
    return { ok: true };
  });

  // ══════════════════════════════════════════════════════════════
  // 2FA — autenticador (TOTP) ou código por email
  // ══════════════════════════════════════════════════════════════
  app.get('/api/auth/2fa/status', { preHandler: requireAuth }, async (req: any) => {
    const [rows] = await db.execute('SELECT mfa_method FROM users WHERE id=?', [req.user.id]) as any;
    const method = rows[0]?.mfa_method ?? null;
    return { enabled: !!method, method };
  });

  // Generates a new secret (not yet saved) and a QR code to scan. The client
  // sends the same secret back on /confirm along with a valid code — nothing
  // is persisted until that round-trip proves the user's app is in sync.
  app.post('/api/auth/2fa/setup', { preHandler: requireAuth }, async (req: any) => {
    const totp = makeTotp(req.user.email);
    const secret = (totp.secret as InstanceType<typeof Secret>).base32;
    const qr_data_url = await QRCode.toDataURL(totp.toString());
    return { secret, qr_data_url };
  });

  app.post('/api/auth/2fa/confirm', { preHandler: requireAuth }, async (req: any, reply) => {
    const v = validate(TwoFaConfirmSchema, req.body);
    if ('error' in v) return reply.status(400).send({ error: v.error });
    const { secret, code } = v.data;
    if (!verifyTotpCode(secret, code)) return reply.status(401).send({ error: 'Código incorreto' });
    await db.execute('UPDATE users SET totp_secret=?, mfa_method=\'totp\' WHERE id=?', [secret, req.user.id]);
    return { ok: true };
  });

  // Email 2FA enrollment: sends a code, client proves receipt on /confirm-email
  // before mfa_method actually flips — same "prove the round-trip works
  // before activating" principle as the TOTP flow above.
  app.post('/api/auth/2fa/setup-email', { preHandler: requireAuth }, async (req: any, reply) => {
    const code = generateOtpCode();
    const codeHash = createHash('sha256').update(code).digest('hex');
    const confirm_token = jwt.sign({ id: req.user.id, purpose: 'email2fa_confirm', codeHash }, JWT_SECRET, { expiresIn: '10m' });
    const sent = await sendMail(req.user.email, 'Confirme seu email para 2FA — Spektr RMM', otpEmailHtml(code));
    if (!sent) return reply.status(500).send({ error: 'Falha ao enviar email. Verifique a configuração SMTP.' });
    return { confirm_token };
  });

  app.post('/api/auth/2fa/confirm-email', { preHandler: requireAuth }, async (req: any, reply) => {
    const v = validate(TwoFaConfirmEmailSchema, req.body);
    if ('error' in v) return reply.status(400).send({ error: v.error });
    const { confirm_token, code } = v.data;
    let payload: any;
    try { payload = jwt.verify(confirm_token, JWT_SECRET); }
    catch { return reply.status(401).send({ error: 'Código expirado, peça um novo' }); }
    if (payload?.purpose !== 'email2fa_confirm' || payload.id !== req.user.id) return reply.status(401).send({ error: 'Token inválido' });
    const codeHash = createHash('sha256').update(String(code).replace(/\s/g,'')).digest('hex');
    if (codeHash !== payload.codeHash) return reply.status(401).send({ error: 'Código incorreto' });
    await db.execute('UPDATE users SET mfa_method=\'email\', totp_secret=NULL WHERE id=?', [req.user.id]);
    return { ok: true };
  });

  app.post('/api/auth/2fa/disable', { preHandler: requireAuth }, async (req: any, reply) => {
    const v = validate(TwoFaDisableSchema, req.body);
    if ('error' in v) return reply.status(400).send({ error: v.error });
    const { password } = v.data;
    const [users] = await db.execute('SELECT * FROM users WHERE id=?',[req.user.id]) as any;
    if (!users.length) return reply.status(404).send({ error: 'Usuário não encontrado' });
    const valid = await bcrypt.compare(password, users[0].pwd_hash);
    if (!valid) return reply.status(401).send({ error: 'Senha incorreta' });
    await db.execute('UPDATE users SET totp_secret=NULL, mfa_method=NULL WHERE id=?', [req.user.id]);
    return { ok: true };
  });

  // ══════════════════════════════════════════════════════════════
  // LGPD — consentimento, exportação de dados
  // ══════════════════════════════════════════════════════════════
  app.post('/api/auth/consent', { preHandler: requireAuth }, async (req: any) => {
    await db.execute('UPDATE users SET lgpd_consent_at=NOW(), tos_accepted_at=NOW() WHERE id=?', [req.user.id]);
    return { ok: true };
  });

  // Self-service data export (LGPD art. 18) — everything the platform holds
  // that's tied to this specific user's identity.
  app.get('/api/auth/me/export', { preHandler: requireAuth }, async (req: any) => {
    const [users] = await db.execute(
      `SELECT id,email,name,role,client_id,mfa_method,last_login,created_at,lgpd_consent_at,tos_accepted_at FROM users WHERE id=?`,
      [req.user.id]
    ) as any;
    const [auditEntries] = await db.execute(
      `SELECT action,resource_type,resource_id,actor_ip,created_at FROM audit_log WHERE actor_id=? ORDER BY created_at DESC LIMIT 500`,
      [req.user.id]
    ) as any;
    let client = null;
    if (req.user.client_id) {
      const [rows] = await db.execute(`SELECT name,contact_email,contact_phone,cnpj FROM clients WHERE id=?`, [req.user.client_id]) as any;
      client = rows[0] ?? null;
    }
    return {
      exported_at: new Date().toISOString(),
      user: users[0] ?? null,
      client,
      audit_trail: auditEntries,
    };
  });

  // ══════════════════════════════════════════════════════════════
  // SUPER ADMIN — Dashboard
  // ══════════════════════════════════════════════════════════════
  app.get('/api/admin/dashboard', { preHandler: requireSuperAdmin }, async () => {
    const [[clients]]  = await db.execute(`
      SELECT COUNT(*) as total, SUM(is_active=1) as active, SUM(is_active=0) as inactive
      FROM clients
    `) as any;
    const [[machines]] = await db.execute(`
      SELECT COUNT(*) as total, SUM(status='online') as online
      FROM machines WHERE deleted_at IS NULL
    `) as any;
    const [[revenue]]  = await db.execute(`
      SELECT COALESCE(SUM(monthly_value), 0) as mrr
      FROM clients WHERE is_active=1
    `) as any;
    const [[overdue]]  = await db.execute(`
      SELECT COUNT(DISTINCT client_id) as count
      FROM client_payments WHERE status='overdue'
    `) as any;
    const [recent] = await db.execute(`
      SELECT id, name, contact_email as email, is_active, plan, monthly_value, created_at
      FROM clients ORDER BY created_at DESC LIMIT 6
    `) as any;
    return { clients, machines, revenue, overdue, recent_clients: recent };
  });

  // ══════════════════════════════════════════════════════════════
  // SUPER ADMIN — Clientes
  // ══════════════════════════════════════════════════════════════
  app.get('/api/admin/clients', { preHandler: requireSuperAdmin }, async () => {
    const [rows] = await db.execute(`
      SELECT
        c.id, c.name, c.contact_email, c.contact_phone, c.cnpj,
        c.plan, c.is_active, c.monthly_value, c.payment_day, c.payment_method,
        c.contract_start, c.contract_end, c.responsible_name, c.responsible_phone,
        c.notes, c.created_at,
        (SELECT COUNT(*) FROM machines m WHERE m.client_id=c.id AND m.deleted_at IS NULL)             AS machines_count,
        (SELECT COUNT(*) FROM machines m WHERE m.client_id=c.id AND m.status='online' AND m.deleted_at IS NULL) AS machines_online,
        (SELECT COUNT(*) FROM client_payments cp WHERE cp.client_id=c.id AND cp.status='overdue')      AS payments_overdue
      FROM clients c
      ORDER BY c.is_active DESC, c.name ASC
    `) as any;
    return rows;
  });

  app.get('/api/admin/clients/:id', { preHandler: requireSuperAdmin }, async (req: any, reply) => {
    const { id } = req.params;
    const [clientRows] = await db.execute(`SELECT * FROM clients WHERE id=?`,[id]) as any;
    const client = (clientRows as any[])[0];
    if (!client) return reply.status(404).send({ error: 'Not found' });

    let payments: any[] = [];
    try {
      const [r] = await db.execute(
        `SELECT * FROM client_payments WHERE client_id=? ORDER BY due_date DESC LIMIT 36`,[id]) as any;
      payments = r as any[];
    } catch (_) { /* tabela client_payments ainda não existe */ }

    let users: any[] = [];
    try {
      const [r] = await db.execute(
        `SELECT id,name,email,role,created_at FROM users WHERE client_id=? AND deleted_at IS NULL ORDER BY name`,[id]) as any;
      users = r as any[];
    } catch (_) {}

    let keys: any[] = [];
    try {
      const [r] = await db.execute(
        `SELECT id,name,key_value,is_active,created_at FROM agent_keys WHERE client_id=? ORDER BY created_at DESC`,[id]) as any;
      keys = r as any[];
    } catch (_) {}

    let machines: any[] = [];
    try {
      const [r] = await db.execute(
        `SELECT id,hostname,os_name,os_version,status,last_seen
         FROM machines WHERE client_id=? AND deleted_at IS NULL
         ORDER BY last_seen DESC LIMIT 30`,[id]) as any;
      machines = r as any[];
    } catch (_) {}

    return { ...client, payments, users, keys, machines };
  });

  app.post('/api/admin/clients', { preHandler: requireSuperAdmin }, async (req: any, reply) => {
    const v = validate(ClientUpsertSchema, req.body);
    if ('error' in v) return reply.status(400).send({ error: v.error });
    const {
      name, contact_email, contact_phone, cnpj,
      plan, monthly_value, payment_day, payment_method,
      contract_start, contract_end,
      responsible_name, responsible_phone, notes,
    } = v.data;
    const id = randomUUID();
    const keyValue = createHash('sha256').update(`${id}${Date.now()}${randomUUID()}`).digest('hex').slice(0,32);
    const keyId    = randomUUID();
    const keyHash  = createHash('sha256').update(keyValue).digest('hex');
    const userId = randomUUID();
    const password = generatePassword();
    const pwdHash = await bcrypt.hash(password, 10);

    // Client + agent key + owner user must land together — previously these
    // were 3 separate db.execute() calls with no transaction, so a failure
    // on the LAST one (e.g. contact_email colliding with users.uq_users_email,
    // which happens whenever a client's contact email is already used by
    // another account) left a client permanently stuck in the DB with no
    // owner user and no way to log in, and no UI to fix it after the fact.
    const conn = await db.getConnection();
    try {
      await conn.beginTransaction();
      await conn.execute(`
        INSERT INTO clients
          (id,name,contact_email,contact_phone,cnpj,plan,monthly_value,
           payment_day,payment_method,contract_start,contract_end,
           responsible_name,responsible_phone,notes,api_key_hash,is_active)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,1)
      `,[id,name,contact_email,n(contact_phone),n(cnpj),toPt(plan),
         Number(monthly_value)||0, Number(payment_day)||10,
         payment_method||'boleto', n(contract_start), n(contract_end),
         n(responsible_name), n(responsible_phone), n(notes), keyHash]);
      await conn.execute(`INSERT INTO agent_keys (id,client_id,key_value,name) VALUES (?,?,?,?)`,[keyId,id,keyValue,'Default']);
      // Primeiro login do cliente — criado junto, credenciais mandadas por email
      await conn.execute(`INSERT INTO users (id,client_id,email,name,pwd_hash,role,must_change_password) VALUES (?,?,?,?,?,'owner',1)`,
        [userId, id, contact_email, n(responsible_name) ?? name, pwdHash]);
      await conn.commit();
    } catch (e: any) {
      await conn.rollback();
      if (e.code === 'ER_DUP_ENTRY') {
        const field = String(e.sqlMessage||'').includes('uq_users_email') ? 'E-mail' : 'CNPJ';
        return reply.status(409).send({ error: `${field} já cadastrado para outro cliente/usuário.` });
      }
      req.log.error(e);
      return reply.status(500).send({ error: 'Falha ao criar cliente.' });
    } finally {
      conn.release();
    }

    const emailSent = await sendMail(contact_email, 'Seu acesso à Spektr RMM', welcomeEmailHtml(name, contact_email, password));

    return { id, key_value: keyValue, user_id: userId, initial_password: password, email_sent: emailSent };
  });

  app.patch('/api/admin/clients/:id', { preHandler: requireSuperAdmin }, async (req: any, reply) => {
    const { id } = req.params;
    const v = validate(ClientUpsertSchema, req.body);
    if ('error' in v) return reply.status(400).send({ error: v.error });
    const {
      name, contact_email, contact_phone, cnpj,
      plan, monthly_value, payment_day, payment_method,
      contract_start, contract_end, is_active,
      responsible_name, responsible_phone, notes,
    } = v.data;
    await db.execute(`
      UPDATE clients SET
        name=?, contact_email=?, contact_phone=?, cnpj=?,
        plan=?, monthly_value=?, payment_day=?, payment_method=?,
        contract_start=?, contract_end=?, is_active=?,
        responsible_name=?, responsible_phone=?, notes=?,
        updated_at=NOW()
      WHERE id=?
    `,[name, contact_email, n(contact_phone), n(cnpj),
       toPt(plan), Number(monthly_value)||0, Number(payment_day)||10,
       payment_method||'boleto', n(contract_start), n(contract_end),
       is_active!=null ? is_active : 1,
       n(responsible_name), n(responsible_phone), n(notes), id]);
    return { ok: true };
  });

  app.delete('/api/admin/clients/:id', { preHandler: requireSuperAdmin }, async (req: any) => {
    await db.execute('UPDATE clients SET is_active=0,updated_at=NOW() WHERE id=?',[req.params.id]);
    return { ok: true };
  });

  // Criar usuário para cliente
  app.post('/api/admin/clients/:id/users', { preHandler: requireSuperAdmin }, async (req: any, reply) => {
    const v = validate(ClientUserCreateSchema, req.body);
    if ('error' in v) return reply.status(400).send({ error: v.error });
    const { email, name, role } = v.data;
    const password = v.data.password || generatePassword();
    const hash   = await bcrypt.hash(password, 10);
    const userId = randomUUID();
    try {
      await db.execute(`INSERT INTO users (id,client_id,email,name,pwd_hash,role,must_change_password) VALUES (?,?,?,?,?,?,1)`,
        [userId, req.params.id, email, name, hash, role ?? 'admin']);
    } catch (e: any) {
      if (e.code === 'ER_DUP_ENTRY') return reply.status(409).send({ error: 'E-mail já cadastrado para outro usuário.' });
      throw e;
    }
    const [clientRows] = await db.execute('SELECT name FROM clients WHERE id=?', [req.params.id]) as any;
    const clientName = clientRows[0]?.name ?? name;
    const emailSent = await sendMail(email, 'Seu acesso à Spektr RMM', welcomeEmailHtml(clientName, email, password));
    return { id: userId, initial_password: password, email_sent: emailSent };
  });

  // Direito ao esquecimento (LGPD art. 18, VI) — anonimiza os dados
  // pessoais do usuário sem apagar a linha, pra não quebrar referências
  // (remote_sessions.technician_id, audit_log.actor_id, etc.). O audit_log
  // em si NUNCA é tocado aqui — é imutável por design (triggers de banco
  // bloqueiam UPDATE/DELETE) e existe justamente pra rastreabilidade legal,
  // que tem base legal própria pra continuar existindo mesmo após o pedido.
  app.post('/api/admin/users/:id/forget', { preHandler: requireSuperAdmin }, async (req: any, reply) => {
    const { id } = req.params;
    const [users] = await db.execute('SELECT id FROM users WHERE id=?', [id]) as any;
    if (!users.length) return reply.status(404).send({ error: 'Usuário não encontrado' });
    const anonEmail = `anonimizado-${id.slice(0,8)}@removido.local`;
    await db.execute(
      `UPDATE users SET email=?, name='Usuário removido (LGPD)', pwd_hash=?, totp_secret=NULL, mfa_method=NULL, is_active=0, deleted_at=NOW() WHERE id=?`,
      [anonEmail, await bcrypt.hash(randomBytes(32).toString('hex'), 10), id]
    );
    return { ok: true };
  });

  // Gerar nova agent_key
  app.post('/api/admin/clients/:id/keys', { preHandler: requireSuperAdmin }, async (req: any, reply) => {
    const v = validate(ClientKeySchema, req.body);
    if ('error' in v) return reply.status(400).send({ error: v.error });
    const { name } = v.data;
    const keyValue = createHash('sha256').update(`${req.params.id}${Date.now()}${randomUUID()}`).digest('hex').slice(0,32);
    const keyId    = randomUUID();
    await db.execute(`INSERT INTO agent_keys (id,client_id,key_value,name) VALUES (?,?,?,?)`,
      [keyId, req.params.id, keyValue, name ?? 'Nova chave']);
    return { id: keyId, key_value: keyValue };
  });

  // ══════════════════════════════════════════════════════════════
  // SUPER ADMIN — Planos
  // (FIX: conta clientes por plano com mapeamento correto EN→PT-BR)
  // ══════════════════════════════════════════════════════════════
  app.get('/api/admin/plans', { preHandler: requireSuperAdmin }, async () => {
    const [rows] = await db.execute(`SELECT * FROM plans ORDER BY price_monthly ASC`) as any;
    if (!Array.isArray(rows) || rows.length === 0) return [];
    const result = await Promise.all((rows as any[]).map(async (p: any) => {
      if (!p || !p.slug) return null;
      const ptSlug = PLAN_TO_PT[p.slug] ?? p.slug;
      let activeCount = 0, totalCount = 0;
      try {
        const [ar] = await db.execute(
          `SELECT COUNT(*) as c FROM clients WHERE plan=? AND is_active=1`,[ptSlug]) as any;
        const [tr] = await db.execute(
          `SELECT COUNT(*) as c FROM clients WHERE plan=?`,[ptSlug]) as any;
        activeCount = Number((ar as any[])[0]?.c ?? 0);
        totalCount  = Number((tr as any[])[0]?.c ?? 0);
      } catch (_) { /* colunas ainda não migradas */ }
      let features: any = {};
      try { features = typeof p.features === 'string' ? JSON.parse(p.features || '{}') : (p.features ?? {}); } catch (_) {}
      return { ...p, features, active_clients: activeCount, total_clients: totalCount };
    }));
    return result.filter(Boolean);
  });

  app.patch('/api/admin/plans/:id', { preHandler: requireSuperAdmin }, async (req: any, reply) => {
    const v = validate(PlanUpdateSchema, req.body);
    if ('error' in v) return reply.status(400).send({ error: v.error });
    const { name, max_machines, price_monthly, features } = v.data;
    await db.execute(`UPDATE plans SET name=?,max_machines=?,price_monthly=?,features=? WHERE id=?`,
      [name, max_machines, price_monthly, features ? JSON.stringify(features) : null, req.params.id]);
    return { ok: true };
  });

  // ══════════════════════════════════════════════════════════════
  // SUPER ADMIN — Pagamentos
  // ══════════════════════════════════════════════════════════════
  app.get('/api/admin/clients/:id/payments', { preHandler: requireSuperAdmin }, async (req: any) => {
    const [rows] = await db.execute(
      `SELECT * FROM client_payments WHERE client_id=? ORDER BY due_date DESC`,[req.params.id]) as any;
    return rows;
  });

  app.post('/api/admin/clients/:id/payments', { preHandler: requireSuperAdmin }, async (req: any, reply) => {
    const v = validate(PaymentCreateSchema, req.body);
    if ('error' in v) return reply.status(400).send({ error: v.error });
    const { reference, due_date, amount, payment_method, notes } = v.data;
    const pid = randomUUID();
    await db.execute(
      `INSERT INTO client_payments (id,client_id,reference,due_date,amount,payment_method,notes) VALUES (?,?,?,?,?,?,?)`,
      [pid, req.params.id, reference, due_date, Number(amount), payment_method||null, notes||null]);
    return { id: pid };
  });

  // PATCH por client_id + payment_id (rota esperada pelo admin_page.tsx)
  app.patch('/api/admin/clients/:id/payments/:pid', { preHandler: requireSuperAdmin }, async (req: any, reply) => {
    const v = validate(PaymentUpdateSchema, req.body);
    if ('error' in v) return reply.status(400).send({ error: v.error });
    const { status, paid_date, notes } = v.data;
    await db.execute(
      `UPDATE client_payments SET status=?,paid_date=?,notes=? WHERE id=? AND client_id=?`,
      [status, paid_date||null, notes||null, req.params.pid, req.params.id]);
    return { ok: true };
  });

  // ══════════════════════════════════════════════════════════════
  // MÁQUINAS (tenant-aware)
  // ══════════════════════════════════════════════════════════════
  app.get('/api/machines', { preHandler: requireAuth }, async (req: any) => {
    const cid = req.user.role === 'superadmin' ? null : req.user.client_id;
    const [rows] = await db.execute(`
      SELECT id,hostname,os_name,os_version,cpu_model,ram_total_mb,hardware_hash,status,last_seen,created_at
      FROM machines WHERE deleted_at IS NULL AND status!='inactive' ${cid ? 'AND client_id=?' : ''}
      ORDER BY last_seen DESC
    `, cid ? [cid] : []);
    return rows;
  });

  app.get('/api/machines/inactive', { preHandler: requireAuth }, async (req: any) => {
    const cid = req.user.role === 'superadmin' ? null : req.user.client_id;
    const [rows] = await db.execute(`
      SELECT id,hostname,os_name,cpu_model,ram_total_mb,status,last_seen,deleted_at,created_at
      FROM machines WHERE (status='inactive' OR deleted_at IS NOT NULL) ${cid ? 'AND client_id=?' : ''}
      ORDER BY updated_at DESC
    `, cid ? [cid] : []);
    return rows;
  });

  app.get('/api/machines/locations', { preHandler: requireAuth }, async (req: any) => {
    const cid = req.user.role === 'superadmin' ? null : req.user.client_id;
    const cidFilter = cid ? 'AND m.client_id COLLATE utf8mb4_unicode_ci =?' : '';
    const [rows] = await db.execute(`
      SELECT m.id,m.hostname,m.status,m.public_ip,m.city,m.region,m.country,m.country_code,m.isp,m.last_seen,
        -- Priority: Group > GPS > IP
        COALESCE(
          (SELECT mg2.latitude  FROM machine_groups mg2 INNER JOIN machine_group_members mgm2 ON mgm2.group_id=mg2.id WHERE mgm2.machine_id=m.id AND mg2.latitude  IS NOT NULL LIMIT 1),
          CASE WHEN m.latitude  IS NOT NULL AND m.latitude !=0 THEN m.latitude  END
        ) as latitude,
        COALESCE(
          (SELECT mg2.longitude FROM machine_groups mg2 INNER JOIN machine_group_members mgm2 ON mgm2.group_id=mg2.id WHERE mgm2.machine_id=m.id AND mg2.longitude IS NOT NULL LIMIT 1),
          CASE WHEN m.longitude IS NOT NULL AND m.longitude!=0 THEN m.longitude END
        ) as longitude,
        CASE
          WHEN (SELECT mg2.latitude FROM machine_groups mg2 INNER JOIN machine_group_members mgm2 ON mgm2.group_id=mg2.id WHERE mgm2.machine_id=m.id AND mg2.latitude IS NOT NULL LIMIT 1) IS NOT NULL THEN 'group'
          WHEN m.latitude IS NOT NULL AND m.latitude!=0 AND m.location_source='gps' THEN 'gps'
          ELSE 'ip'
        END as location_source,
        (SELECT mg2.name    FROM machine_groups mg2 INNER JOIN machine_group_members mgm2 ON mgm2.group_id=mg2.id WHERE mgm2.machine_id=m.id AND mg2.latitude IS NOT NULL LIMIT 1) as group_name,
        (SELECT mg2.address FROM machine_groups mg2 INNER JOIN machine_group_members mgm2 ON mgm2.group_id=mg2.id WHERE mgm2.machine_id=m.id AND mg2.latitude IS NOT NULL LIMIT 1) as group_address
      FROM machines m
      WHERE m.deleted_at IS NULL AND m.status!='inactive' ${cidFilter}
        AND ((m.latitude IS NOT NULL AND m.latitude!=0) OR EXISTS (SELECT 1 FROM machine_groups mg3 INNER JOIN machine_group_members mgm3 ON mgm3.group_id=mg3.id WHERE mgm3.machine_id=m.id AND mg3.latitude IS NOT NULL))
      ORDER BY m.last_seen DESC
    `, cid ? [cid] : []) as any;
    return rows;
  });

  app.get('/api/machines/:id', { preHandler: requireAuth }, async (req: any, reply) => {
    const { id } = req.params;
    const cid = req.user.role === 'superadmin' ? null : req.user.client_id;
    const [machines] = await db.execute(`SELECT * FROM machines WHERE id=? ${cid?'AND client_id=?':''}`, cid?[id,cid]:[id]) as any;
    if (!machines.length) return reply.status(404).send({ error: 'Not found' });
    const [cpu]      = await db.execute('SELECT * FROM cpu_inventory WHERE machine_id=?',[id]) as any;
    const [bios]     = await db.execute('SELECT * FROM bios_inventory WHERE machine_id=?',[id]) as any;
    const [board]    = await db.execute('SELECT * FROM baseboard_inventory WHERE machine_id=?',[id]) as any;
    const [ram]      = await db.execute('SELECT * FROM ram_inventory WHERE machine_id=? ORDER BY slot',[id]) as any;
    const [disks]    = await db.execute('SELECT * FROM disk_inventory WHERE machine_id=? ORDER BY size_gb DESC',[id]) as any;
    const [gpus]     = await db.execute('SELECT * FROM gpu_inventory WHERE machine_id=?',[id]) as any;
    const [network]  = await db.execute('SELECT * FROM network_inventory WHERE machine_id=?',[id]) as any;
    const [software] = await db.execute('SELECT * FROM software_inventory WHERE machine_id=? ORDER BY name',[id]) as any;
    const m = machines[0];
    // Parse volumes — MySQL2 may auto-parse JSON columns or return raw string
    let volumes: any[] = [];
    if (m.volumes) {
      if (Array.isArray(m.volumes)) {
        volumes = m.volumes;
      } else if (typeof m.volumes === 'string') {
        try { volumes = JSON.parse(m.volumes); } catch {}
      }
    }
    let license: any = null;
    if (m.license) {
      license = typeof m.license === 'string' ? (() => { try { return JSON.parse(m.license); } catch { return null; } })() : m.license;
    }
    return { machine:m, cpu:cpu[0], bios:bios[0], baseboard:board[0], ram, disks, gpus, network, software, volumes, license };
  });

  app.get('/api/machines/:id/telemetry', { preHandler: requireAuth }, async (req: any) => {
    const { id } = req.params;
    const [rows] = await db.execute(`SELECT cpu_usage_pct,cpu_temp_c,ram_used_mb,ram_total_mb,ram_usage_pct,disk_usage,net_sent_kbps,net_recv_kbps,disk_read_mbps,disk_write_mbps,recorded_at FROM telemetry WHERE machine_id=? ORDER BY recorded_at DESC LIMIT 60`,[id]);
    return rows;
  });

  app.patch('/api/machines/:id/deactivate', { preHandler: requireAuth }, async (req: any) => {
    await db.execute("UPDATE machines SET status='inactive',updated_at=NOW() WHERE id=?",[req.params.id]);
    return { ok: true };
  });
  app.patch('/api/machines/:id/restore', { preHandler: requireAuth }, async (req: any) => {
    await db.execute("UPDATE machines SET status='offline',deleted_at=NULL,updated_at=NOW() WHERE id=?",[req.params.id]);
    return { ok: true };
  });
  app.delete('/api/machines/:id', { preHandler: requireAuth }, async (req: any) => {
    await db.execute("UPDATE machines SET deleted_at=NOW(),updated_at=NOW() WHERE id=?",[req.params.id]);
    return { ok: true };
  });
  app.patch('/api/machines/:id/location', { preHandler: requireAuth }, async (req: any, reply) => {
    const v = validate(MachineLocationSchema, req.body);
    if ('error' in v) return reply.status(400).send({ error: v.error });
    const { latitude, longitude } = v.data;
    await db.execute("UPDATE machines SET latitude=?,longitude=?,location_source='gps' WHERE id=?",[latitude,longitude,req.params.id]);
    return { ok: true };
  });

  // ══════════════════════════════════════════════════════════════
  // AGENT KEYS / DOWNLOAD
  // ══════════════════════════════════════════════════════════════
  app.get('/api/agent/keys', { preHandler: requireAuth }, async (req: any) => {
    const cid = req.user.client_id;
    if (!cid) return [];
    const [rows] = await db.execute(`SELECT * FROM agent_keys WHERE client_id=? AND is_active=1`,[cid]) as any;
    return rows;
  });
  app.get('/api/agent/version', async (req: any) => {
    const host = (req.headers['host'] as string) ?? `localhost:${process.env.PORT??3001}`;
    // trustProxy is on, so req.protocol correctly reflects the original
    // scheme (https) behind Hostinger's proxy even though this process
    // itself only listens on plain HTTP internally. Was hardcoded to
    // 'http://', which combined with the agent now hitting this over the
    // standard HTTPS port (not the raw WS port) meant the returned
    // download_url pointed at a port nothing actually serves.
    return { version: AGENT_VERSION, download_url: `${req.protocol}://${host}/api/agent/download` };
  });
  // Agent update available notification
  app.post('/api/machines/:id/agent-update', { preHandler: requireAuth }, async (req: any, reply) => {
    const v = validate(AgentUpdateNotifySchema, req.body);
    if ('error' in v) return reply.status(400).send({ error: v.error });
    const { current, latest } = v.data;
    const machineId = req.params.id;
    await db.execute('UPDATE machines SET agent_version=? WHERE id=?', [current, machineId]);
    return { ok: true };
  });
  // Push an immediate update-check to every connected agent, instead of waiting
  // for their 5-minute poll or the next backend restart/reconnect cycle.
  app.post('/api/admin/agents/force-update', { preHandler: requireSuperAdmin }, async () => {
    let notified = 0;
    for (const socket of agentSockets.values()) {
      try { socket.send(JSON.stringify({ type: 'check_update' })); notified++; } catch {}
    }
    return { ok: true, notified };
  });



  // ══════════════════════════════════════════════════════════════
  // IA, GRUPOS, SCRIPTS, DEPLOY, AGENDAMENTOS, RELATÓRIOS,
  // USB, PATCHES, RDP — inalterados
  // ══════════════════════════════════════════════════════════════
  app.get('/api/ai/predictions', { preHandler: requireAuth }, async (req: any) => {
    const cid=req.user.role==='superadmin'?null:req.user.client_id;
    const priority=(req.query as any).priority; const resolved=(req.query as any).resolved==='true';
    let q=`SELECT ap.*,m.hostname,m.status as machine_status FROM ai_predictions ap INNER JOIN machines m ON m.id=ap.machine_id WHERE ap.is_resolved=?`;
    const p:any[]=[resolved?1:0];
    if (cid){q+=' AND m.client_id COLLATE utf8mb4_unicode_ci =?';p.push(cid);}
    if (priority){q+=' AND ap.priority=?';p.push(priority);}
    q+=' ORDER BY ap.risk_score DESC,ap.generated_at DESC LIMIT 100';
    const [rows]=await db.execute(q,p) as any; return {predictions:rows,total:rows.length};
  });
  app.patch('/api/ai/predictions/:id/resolve', { preHandler: requireAuth }, async (req: any, reply) => {
    const v = validate(AiResolveSchema, req.body);
    if ('error' in v) return reply.status(400).send({ error: v.error });
    const { notes } = v.data;
    await db.execute('UPDATE ai_predictions SET is_resolved=1,resolved_at=NOW(),resolution_notes=? WHERE id=?',[notes??null,req.params.id]);
    return {success:true};
  });
  app.post('/api/ai/trigger', { preHandler: requireAuth }, async (req: any, reply) => {
    if (!aiWorker) return reply.status(503).send({ error: 'IA preditiva não configurada (GEMINI_API_KEY ausente no servidor).' });
    aiWorker.runNow().catch((err: any) => app.log.error(`[AI] Ciclo manual falhou: ${err}`));
    return { message: 'Análise iniciada — os resultados aparecem em alguns segundos/minutos.' };
  });

  app.post('/api/machines/:id/terminal/start', { preHandler: requireAuth }, async (req: any, reply) => {
    const {id}=req.params;
    const v = validate(TerminalStartSchema, req.body);
    if ('error' in v) return reply.status(400).send({ error: v.error });
    const {shell,mode,operator_name}=v.data;
    const socket=agentSockets.get(id); if (!socket) return reply.status(404).send({error:'Agente offline'});
    const sessionId=randomUUID();
    const hash=createHash('sha256').update(`${sessionId}|${id}|${operator_name}|${new Date().toISOString()}`).digest('hex');
    await db.execute(`INSERT INTO remote_sessions (id,machine_id,technician_id,session_type,ip_address,log_hash,status) VALUES (?,?,?,'terminal','127.0.0.1',?,'active')`,
      [sessionId,id,req.user.id??'admin',hash]);
    sessionCallbacks.set(sessionId+':pending',{socket,shell,mode,operator_name:operator_name??req.user.name??'Administrador'});
    return {session_id:sessionId};
  });
  app.post('/api/machines/:id/terminal/command', { preHandler: requireAuth }, async (req: any, reply) => {
    const {id}=req.params;
    const v = validate(TerminalCommandSchema, req.body);
    if ('error' in v) return reply.status(400).send({ error: v.error });
    const {session_id,command,sequence}=v.data;
    const socket=agentSockets.get(id); if (!socket) return reply.status(404).send({error:'Agente offline'});
    socket.send(JSON.stringify({type:'remote_command',payload:{session_id,command,sequence}}));
    const hash=createHash('sha256').update(`${session_id}|${sequence}|${command}|${new Date().toISOString()}`).digest('hex');
    await db.execute(`INSERT INTO remote_commands (session_id,sequence,command_text,integrity_hash) VALUES (?,?,?,?)`,[session_id,sequence,command,hash]);
    return {ok:true};
  });
  app.post('/api/machines/:id/terminal/end', { preHandler: requireAuth }, async (req: any, reply) => {
    const {id}=req.params;
    const v = validate(TerminalEndSchema, req.body);
    if ('error' in v) return reply.status(400).send({ error: v.error });
    const {session_id}=v.data;
    const socket=agentSockets.get(id); if (socket) socket.send(JSON.stringify({type:'remote_shell_end',payload:{session_id}}));
    await db.execute(`UPDATE remote_sessions SET ended_at=NOW(),status='completed' WHERE id=?`,[session_id]);
    return {ok:true};
  });
  app.get('/api/machines/:id/terminal/sessions', { preHandler: requireAuth }, async (req: any) => {
    const [rows]=await db.execute(`SELECT id,technician_id as operator_name,session_type as shell_type,status as mode,started_at,ended_at,TIMESTAMPDIFF(SECOND,started_at,IFNULL(ended_at,NOW())) as duration_seconds,0 as commands_count FROM remote_sessions WHERE machine_id=? ORDER BY started_at DESC LIMIT 50`,[req.params.id]);
    return rows;
  });

  app.post('/api/deploy', { preHandler: requireAuth }, async (req: any, reply) => {
    const v = validate(DeploySchema, req.body);
    if ('error' in v) return reply.status(400).send({ error: v.error });
    const {name,source_type,source_url,args,machine_ids}=v.data;
    const jobId=randomUUID();
    await db.execute(`INSERT INTO deploy_jobs (id,name,source_type,source_url,args,created_by) VALUES (?,?,?,?,?,?)`,[jobId,name,source_type,source_url,args??'',req.user.id]);
    for (const machineId of machine_ids) {
      await db.execute(`INSERT INTO deploy_targets (job_id,machine_id,status) VALUES (?,?,'pending')`,[jobId,machineId]);
      const socket=agentSockets.get(machineId); if (socket) socket.send(JSON.stringify({type:'deploy',payload:{job_id:jobId,name,source_url,args:args??''}}));
    }
    return {job_id:jobId};
  });
  app.get('/api/deploy', { preHandler: requireAuth }, async () => {
    const [jobs]=await db.execute(`SELECT j.*,COUNT(t.id) as total,SUM(t.status='success') as success,SUM(t.status='error') as errors,SUM(t.status IN ('pending','downloading','installing')) as pending FROM deploy_jobs j LEFT JOIN deploy_targets t ON t.job_id=j.id GROUP BY j.id ORDER BY j.created_at DESC LIMIT 50`) as any;
    return jobs;
  });
  app.get('/api/deploy/:jobId', { preHandler: requireAuth }, async (req: any) => {
    const [targets]=await db.execute(`SELECT t.*,m.hostname FROM deploy_targets t LEFT JOIN machines m ON m.id=t.machine_id WHERE t.job_id=?`,[req.params.jobId]) as any;
    return targets;
  });

  app.get('/api/groups', { preHandler: requireAuth }, async (req: any) => {
    const cid=req.user.role==='superadmin'?null:req.user.client_id;
    const [groups]=await db.execute(`SELECT g.*,COUNT(m.machine_id) as member_count FROM machine_groups g LEFT JOIN machine_group_members m ON m.group_id=g.id ${cid?'WHERE g.client_id=?':''} GROUP BY g.id ORDER BY g.name`,cid?[cid]:[]) as any;
    return groups;
  });
  app.post('/api/groups', { preHandler: requireAuth }, async (req: any, reply) => {
    const v = validate(GroupCreateSchema, req.body);
    if ('error' in v) return reply.status(400).send({ error: v.error });
    const {name,description,machine_ids,address,latitude,longitude}=v.data;
    const id=randomUUID(); const cid=req.user.client_id;
    await db.execute('INSERT INTO machine_groups (id,client_id,name,description,address,latitude,longitude) VALUES (?,?,?,?,?,?,?)',[id,cid,name,description??null,address??null,latitude??null,longitude??null]);
    if (machine_ids?.length) for (const mid of machine_ids) await db.execute('INSERT IGNORE INTO machine_group_members (group_id,machine_id) VALUES (?,?)',[id,mid]);
    return {id};
  });
  app.delete('/api/groups/:id', { preHandler: requireAuth }, async (req: any) => {
    await db.execute('DELETE FROM machine_group_members WHERE group_id=?',[req.params.id]);
    await db.execute('DELETE FROM machine_groups WHERE id=?',[req.params.id]);
    return {ok:true};
  });
  app.get('/api/groups/:id/machines', { preHandler: requireAuth }, async (req: any) => {
    const [rows]=await db.execute(`SELECT m.id,m.hostname,m.status,m.os_name,m.cpu_model FROM machines m INNER JOIN machine_group_members mg ON mg.machine_id=m.id WHERE mg.group_id=?`,[req.params.id]) as any;
    return rows;
  });
  // PATCH /api/groups/:id — update name, description, address, lat, lng
  app.patch('/api/groups/:id', { preHandler: requireAuth }, async (req: any, reply) => {
    const v = validate(GroupUpdateSchema, req.body);
    if ('error' in v) return reply.status(400).send({ error: v.error });
    const {name, description, address, latitude, longitude} = v.data;
    await db.execute(
      'UPDATE machine_groups SET name=?, description=?, address=?, latitude=?, longitude=? WHERE id=?',
      [name ?? null, description ?? null, address ?? null, latitude ?? null, longitude ?? null, req.params.id]
    );
    return {ok: true};
  });

  app.post('/api/groups/:id/machines', { preHandler: requireAuth }, async (req: any, reply) => {
    const v = validate(GroupMachinesSchema, req.body);
    if ('error' in v) return reply.status(400).send({ error: v.error });
    const {machine_ids}=v.data;
    // Replace: delete all existing members, then re-insert
    await db.execute('DELETE FROM machine_group_members WHERE group_id=?', [req.params.id]);
    if (machine_ids?.length) {
      for (const mid of machine_ids) {
        await db.execute('INSERT IGNORE INTO machine_group_members (group_id,machine_id) VALUES (?,?)', [req.params.id, mid]);
      }
    }
    return {ok:true};
  });
  app.delete('/api/groups/:id/machines/:machineId', { preHandler: requireAuth }, async (req: any) => {
    await db.execute('DELETE FROM machine_group_members WHERE group_id=? AND machine_id=?',[req.params.id,req.params.machineId]);
    return {ok:true};
  });

  app.get('/api/scripts', { preHandler: requireAuth }, async () => { const [r]=await db.execute('SELECT * FROM scripts ORDER BY created_at DESC') as any; return r; });
  app.post('/api/scripts', { preHandler: requireAuth }, async (req: any, reply) => {
    const v = validate(ScriptUpsertSchema, req.body);
    if ('error' in v) return reply.status(400).send({ error: v.error });
    const {name,description,shell,content}=v.data; const id=randomUUID();
    await db.execute('INSERT INTO scripts (id,name,description,shell,content) VALUES (?,?,?,?,?)',[id,name,description??null,shell??'powershell',content]);
    return {id};
  });
  app.put('/api/scripts/:id', { preHandler: requireAuth }, async (req: any, reply) => {
    const v = validate(ScriptUpsertSchema, req.body);
    if ('error' in v) return reply.status(400).send({ error: v.error });
    const {name,description,shell,content}=v.data;
    await db.execute('UPDATE scripts SET name=?,description=?,shell=?,content=? WHERE id=?',[name,description??null,shell,content,req.params.id]);
    return {ok:true};
  });
  app.delete('/api/scripts/:id', { preHandler: requireAuth }, async (req: any) => { await db.execute('DELETE FROM scripts WHERE id=?',[req.params.id]); return {ok:true}; });
  app.get('/api/scripts/:id/executions', { preHandler: requireAuth }, async (req: any) => {
    const [r]=await db.execute(`SELECT se.*,m.hostname FROM script_executions se LEFT JOIN machines m ON m.id=se.machine_id WHERE se.script_id=? ORDER BY se.created_at DESC LIMIT 100`,[req.params.id]) as any; return r;
  });
  app.post('/api/scripts/:id/run', { preHandler: requireAuth }, async (req: any, reply) => {
    const v = validate(ScriptRunSchema, req.body);
    if ('error' in v) return reply.status(400).send({ error: v.error });
    const {machine_ids,schedule_id}=v.data;
    const [scripts]=await db.execute('SELECT * FROM scripts WHERE id=?',[req.params.id]) as any;
    if (!scripts.length) return {error:'Not found'};
    const script=scripts[0]; const execIds:string[]=[];
    for (const machineId of machine_ids) {
      const execId=randomUUID(); const hash=createHash('sha256').update(`${execId}|${req.params.id}|${machineId}|${new Date().toISOString()}`).digest('hex');
      await db.execute("INSERT INTO script_executions (id,schedule_id,script_id,machine_id,integrity_hash,status) VALUES (?,?,?,?,?,'pending')",[execId,schedule_id??null,req.params.id,machineId,hash]);
      const socket=agentSockets.get(machineId); if (socket) socket.send(JSON.stringify({type:'run_script',payload:{exec_id:execId,shell:script.shell,content:script.content}}));
      execIds.push(execId);
    }
    return {exec_ids:execIds};
  });

  app.get('/api/schedules', { preHandler: requireAuth }, async () => {
    const [r]=await db.execute(`SELECT ss.*,s.name as script_name,s.shell,mg.name as group_name FROM script_schedules ss LEFT JOIN scripts s ON s.id=ss.script_id LEFT JOIN machine_groups mg ON mg.id=ss.target_group_id ORDER BY ss.created_at DESC`) as any; return r;
  });
  app.post('/api/schedules', { preHandler: requireAuth }, async (req: any, reply) => {
    const v = validate(ScheduleCreateSchema, req.body);
    if ('error' in v) return reply.status(400).send({ error: v.error });
    const {script_id,name,schedule_type,interval_minutes,fixed_cron,target_type,target_group_id,target_machine_ids}=v.data;
    const id=randomUUID(); const next_run_at=schedule_type==='interval'&&interval_minutes?new Date(Date.now()+interval_minutes*60000):null;
    await db.execute(`INSERT INTO script_schedules (id,script_id,name,schedule_type,interval_minutes,fixed_cron,target_type,target_group_id,target_machine_ids,next_run_at) VALUES (?,?,?,?,?,?,?,?,?,?)`,[id,script_id,name,schedule_type,interval_minutes??null,fixed_cron??null,target_type,target_group_id??null,target_machine_ids?JSON.stringify(target_machine_ids):null,next_run_at]);
    return {id};
  });
  app.patch('/api/schedules/:id/toggle', { preHandler: requireAuth }, async (req: any) => { await db.execute('UPDATE script_schedules SET enabled=NOT enabled WHERE id=?',[req.params.id]); return {ok:true}; });
  app.delete('/api/schedules/:id', { preHandler: requireAuth }, async (req: any) => { await db.execute('DELETE FROM script_schedules WHERE id=?',[req.params.id]); return {ok:true}; });

  app.get('/api/reports/overview', { preHandler: requireAuth }, async (req: any) => {
    const cid=req.user.role==='superadmin'?null:req.user.client_id;
    const [machines]=await db.execute(
      `SELECT COUNT(*) as total,SUM(status='online') as online,SUM(status='offline') as offline FROM machines WHERE deleted_at IS NULL AND status!='inactive' ${cid ? 'AND client_id=?' : ''}`,
      cid ? [cid] : []
    ) as any;
    const [telemetry]=await db.execute(
      `SELECT AVG(t.cpu_usage_pct) as avg_cpu,MAX(t.cpu_usage_pct) as max_cpu,AVG(t.ram_usage_pct) as avg_ram
       FROM telemetry t ${cid ? 'INNER JOIN machines m ON m.id=t.machine_id' : ''}
       WHERE t.recorded_at>=NOW()-INTERVAL 24 HOUR ${cid ? 'AND m.client_id=?' : ''}`,
      cid ? [cid] : []
    ) as any;
    const [alerts]=await db.execute(
      `SELECT COUNT(*) as total FROM ai_predictions ap ${cid ? 'INNER JOIN machines m ON m.id=ap.machine_id' : ''}
       WHERE ap.is_resolved=0 ${cid ? 'AND m.client_id=?' : ''}`,
      cid ? [cid] : []
    ) as any;
    const [deploys]=await db.execute(
      `SELECT COUNT(*) as total,SUM(dt.status='success') as success,SUM(dt.status='error') as errors
       FROM deploy_targets dt ${cid ? 'INNER JOIN machines m ON m.id=dt.machine_id' : ''}
       WHERE dt.started_at>=NOW()-INTERVAL 7 DAY ${cid ? 'AND m.client_id=?' : ''}`,
      cid ? [cid] : []
    ) as any;
    const [scripts]=await db.execute(
      `SELECT COUNT(*) as total,SUM(se.status='success') as success,SUM(se.status='error') as errors
       FROM script_executions se ${cid ? 'INNER JOIN machines m ON m.id=se.machine_id' : ''}
       WHERE se.created_at>=NOW()-INTERVAL 7 DAY ${cid ? 'AND m.client_id=?' : ''}`,
      cid ? [cid] : []
    ) as any;
    return {machines:machines[0],telemetry:telemetry[0],alerts:alerts[0],deploys:deploys[0],scripts:scripts[0]};
  });
  app.get('/api/reports/telemetry', { preHandler: requireAuth }, async (req: any) => {
    const cid=req.user.role==='superadmin'?null:req.user.client_id;
    const {machine_id,period}=req.query as any; const hours=period==='7d'?168:period==='30d'?720:24;
    let q=`SELECT t.machine_id,AVG(t.cpu_usage_pct) as cpu,AVG(t.ram_usage_pct) as ram,DATE_FORMAT(t.recorded_at,'%Y-%m-%d %H:00:00') as hour
           FROM telemetry t ${cid ? 'INNER JOIN machines m ON m.id=t.machine_id' : ''}
           WHERE t.recorded_at>=NOW()-INTERVAL ${hours} HOUR`;
    const p:any[]=[];
    if (cid) { q+=' AND m.client_id=?'; p.push(cid); }
    if (machine_id){q+=' AND t.machine_id=?';p.push(machine_id);}
    q+=' GROUP BY t.machine_id,hour ORDER BY hour ASC';
    const [r]=await db.execute(q,p) as any; return r;
  });
  app.get('/api/reports/inventory', { preHandler: requireAuth }, async (req: any) => {
    const cid=req.user.role==='superadmin'?null:req.user.client_id;
    const [r]=await db.execute(
      `SELECT m.id,m.hostname,m.os_name,m.status,m.last_seen,c.name as cpu_name,c.cores,c.logical_cores,m.ram_total_mb,
              (SELECT ROUND(SUM(size_gb),1) FROM disk_inventory d WHERE d.machine_id=m.id) as total_disk_gb,
              (SELECT COUNT(*) FROM software_inventory s WHERE s.machine_id=m.id) as software_count,m.agent_version
       FROM machines m LEFT JOIN cpu_inventory c ON c.machine_id=m.id
       WHERE m.deleted_at IS NULL AND m.status!='inactive' ${cid ? 'AND m.client_id=?' : ''}
       ORDER BY m.hostname`,
      cid ? [cid] : []
    ) as any; return r;
  });
  app.get('/api/reports/rankings', { preHandler: requireAuth }, async (req: any) => {
    const cid=req.user.role==='superadmin'?null:req.user.client_id;
    const p = cid ? [cid] : [];
    const [cpu]=await db.execute(`SELECT m.hostname,m.id,AVG(t.cpu_usage_pct) as value FROM telemetry t INNER JOIN machines m ON m.id=t.machine_id WHERE t.recorded_at>=NOW()-INTERVAL 24 HOUR ${cid?'AND m.client_id=?':''} GROUP BY m.id,m.hostname ORDER BY value DESC LIMIT 10`,p) as any;
    const [ram]=await db.execute(`SELECT m.hostname,m.id,AVG(t.ram_usage_pct) as value FROM telemetry t INNER JOIN machines m ON m.id=t.machine_id WHERE t.recorded_at>=NOW()-INTERVAL 24 HOUR ${cid?'AND m.client_id=?':''} GROUP BY m.id,m.hostname ORDER BY value DESC LIMIT 10`,p) as any;
    const [disk]=await db.execute(`SELECT m.hostname,m.id,ROUND(SUM(d.size_gb),1) as value FROM disk_inventory d INNER JOIN machines m ON m.id=d.machine_id ${cid?'WHERE m.client_id=?':''} GROUP BY m.id,m.hostname ORDER BY value DESC LIMIT 10`,p) as any;
    const [offline]=await db.execute(`SELECT hostname,id,last_seen,TIMESTAMPDIFF(HOUR,last_seen,NOW()) as hours_offline FROM machines WHERE status='offline' AND deleted_at IS NULL ${cid?'AND client_id=?':''} ORDER BY hours_offline DESC LIMIT 10`,p) as any;
    const [sw]=await db.execute(`SELECT m.hostname,m.id,COUNT(s.id) as value FROM software_inventory s INNER JOIN machines m ON m.id=s.machine_id ${cid?'WHERE m.client_id=?':''} GROUP BY m.id,m.hostname ORDER BY value DESC LIMIT 10`,p) as any;
    return {cpu,ram,disk,offline,software:sw};
  });
  app.get('/api/reports/compare', { preHandler: requireAuth }, async (req: any) => {
    const cid=req.user.role==='superadmin'?null:req.user.client_id;
    const {ids}=req.query as any; if (!ids) return [];
    const machineIds=ids.split(',');
    const params:any[]=[...machineIds]; if (cid) params.push(cid);
    const [r]=await db.execute(
      `SELECT m.id,m.hostname,m.os_name,m.status,c.name as cpu_name,c.cores,m.ram_total_mb,ROUND(SUM(d.size_gb),1) as total_disk_gb,AVG(t.cpu_usage_pct) as avg_cpu_24h,AVG(t.ram_usage_pct) as avg_ram_24h,COUNT(DISTINCT s.id) as software_count
       FROM machines m LEFT JOIN cpu_inventory c ON c.machine_id=m.id LEFT JOIN disk_inventory d ON d.machine_id=m.id
       LEFT JOIN telemetry t ON t.machine_id=m.id AND t.recorded_at>=NOW()-INTERVAL 24 HOUR LEFT JOIN software_inventory s ON s.machine_id=m.id
       WHERE m.id IN (${machineIds.map(()=>'?').join(',')}) ${cid ? 'AND m.client_id=?' : ''}
       GROUP BY m.id,m.hostname,m.os_name,m.status,c.name,c.cores,m.ram_total_mb`,
      params
    ) as any; return r;
  });
  app.get('/api/reports/history', { preHandler: requireAuth }, async (req: any) => {
    const cid=req.user.role==='superadmin'?null:req.user.client_id;
    const {type,days}=req.query as any; const d=Number(days??7);
    if (type==='deploys'){
      const [r]=await db.execute(
        `SELECT j.name,j.created_at,m.hostname,t.status,t.exit_code,t.started_at,t.finished_at
         FROM deploy_jobs j LEFT JOIN deploy_targets t ON t.job_id=j.id LEFT JOIN machines m ON m.id=t.machine_id
         WHERE j.created_at>=NOW()-INTERVAL ${d} DAY ${cid ? 'AND m.client_id=?' : ''}
         ORDER BY j.created_at DESC LIMIT 200`,
        cid ? [cid] : []
      ) as any; return r;
    }
    const [r]=await db.execute(
      `SELECT sc.name as script_name,s.shell,m.hostname,se.status,se.exit_code,se.output,se.started_at,se.finished_at
       FROM script_executions se LEFT JOIN scripts s ON s.id=se.script_id LEFT JOIN script_schedules sc ON sc.id=se.schedule_id LEFT JOIN machines m ON m.id=se.machine_id
       WHERE se.created_at>=NOW()-INTERVAL ${d} DAY ${cid ? 'AND m.client_id=?' : ''}
       ORDER BY se.created_at DESC LIMIT 200`,
      cid ? [cid] : []
    ) as any; return r;
  });

  app.get('/api/usb/policies', { preHandler: requireAuth }, async () => {
    const [r]=await db.execute(`SELECT p.*,m.hostname as machine_name,mg.name as group_name FROM usb_policies p LEFT JOIN machines m ON m.id=p.target_machine_id LEFT JOIN machine_groups mg ON mg.id=p.target_group_id ORDER BY p.created_at DESC`) as any; return r;
  });
  app.post('/api/usb/policies', { preHandler: requireAuth }, async (req: any, reply) => {
    const v = validate(UsbPolicyCreateSchema, req.body);
    if ('error' in v) return reply.status(400).send({ error: v.error });
    const {name,description,action,target_type,target_machine_id,target_group_id,schedule_type,scheduled_at,cron_expression}=v.data;
    const id=randomUUID();
    await db.execute(`INSERT INTO usb_policies (id,name,description,action,target_type,target_machine_id,target_group_id,schedule_type,scheduled_at,cron_expression) VALUES (?,?,?,?,?,?,?,?,?,?)`,[id,name,description??null,action,target_type,target_machine_id??null,target_group_id??null,schedule_type??null,scheduled_at||null,cron_expression||null]);
    return {id};
  });
  app.patch('/api/usb/policies/:id/toggle', { preHandler: requireAuth }, async (req: any) => { await db.execute('UPDATE usb_policies SET enabled=NOT enabled WHERE id=?',[req.params.id]); return {ok:true}; });
  app.delete('/api/usb/policies/:id', { preHandler: requireAuth }, async (req: any) => { await db.execute('DELETE FROM usb_policies WHERE id=?',[req.params.id]); return {ok:true}; });
  app.post('/api/usb/policies/:id/apply', { preHandler: requireAuth }, async (req: any) => {
    const [policies]=await db.execute('SELECT * FROM usb_policies WHERE id=?',[req.params.id]) as any;
    if (!policies.length) return {error:'Not found'};
    const policy=policies[0]; let machineIds:string[]=[];
    if (policy.target_type==='all'){const [ms]=await db.execute("SELECT id FROM machines WHERE deleted_at IS NULL AND status!='inactive'") as any; machineIds=ms.map((m:any)=>m.id);}
    else if (policy.target_type==='group'&&policy.target_group_id){const [ms]=await db.execute('SELECT machine_id FROM machine_group_members WHERE group_id=?',[policy.target_group_id]) as any; machineIds=ms.map((m:any)=>m.machine_id);}
    else if (policy.target_machine_id) machineIds=[policy.target_machine_id];
    const results:any[]=[];
    for (const machineId of machineIds) {
      const socket=agentSockets.get(machineId); const hash=createHash('sha256').update(`${req.params.id}|${machineId}|${policy.action}|${new Date().toISOString()}`).digest('hex');
      if (socket){socket.send(JSON.stringify({type:policy.action==='block'?'block_usb':'unblock_usb'}));await db.execute(`INSERT INTO usb_policy_logs (id,policy_id,machine_id,action,triggered_by,trigger_type,success,integrity_hash) VALUES (?,?,?,?,'admin','manual',1,?)`,[randomUUID(),req.params.id,machineId,policy.action,hash]);results.push({machine_id:machineId,success:true});}
      else{await db.execute(`INSERT INTO usb_policy_logs (id,policy_id,machine_id,action,triggered_by,trigger_type,success,error_msg,integrity_hash) VALUES (?,?,?,?,'admin','manual',0,'Agente offline',?)`,[randomUUID(),req.params.id,machineId,policy.action,hash]);results.push({machine_id:machineId,success:false});}
    }
    await db.execute('UPDATE usb_policies SET last_applied_at=NOW() WHERE id=?',[req.params.id]);
    return {applied:results.length,results};
  });
  app.get('/api/usb/logs', { preHandler: requireAuth }, async (req: any) => {
    const {machine_id,limit}=req.query as any;
    let q=`SELECT l.*,m.hostname,p.name as policy_name FROM usb_policy_logs l LEFT JOIN machines m ON m.id=l.machine_id LEFT JOIN usb_policies p ON p.id=l.policy_id WHERE 1=1`;
    const p:any[]=[]; if (machine_id){q+=' AND l.machine_id=?';p.push(machine_id);}
    q+=` ORDER BY l.applied_at DESC LIMIT ${Number(limit??100)}`;
    const [r]=await db.execute(q,p) as any; return r;
  });

  app.get('/api/patches', { preHandler: requireAuth }, async (req: any) => {
    const {machine_id}=req.query as any;
    let q=`SELECT p.*,m.hostname FROM patch_inventory p LEFT JOIN machines m ON m.id=p.machine_id WHERE 1=1`;
    const p:any[]=[]; if (machine_id){q+=' AND p.machine_id=?';p.push(machine_id);}
    q+=" ORDER BY FIELD(p.severity,'Critical','Important','Moderate','Low','Unspecified'),p.detected_at DESC";
    const [r]=await db.execute(q,p) as any; return r;
  });
  // ── General Policies (firewall, screen lock, etc.) ─────────────────────
  app.get('/api/policies', { preHandler: requireAuth }, async (req: any) => {
    const cid = req.user.role === 'superadmin' ? null : req.user.client_id;
    const [rows] = await db.execute(
      `SELECT * FROM general_policies ${cid ? 'WHERE client_id=?' : ''} ORDER BY created_at DESC`,
      cid ? [cid] : []
    ) as any;
    return rows;
  });

  app.post('/api/policies', { preHandler: requireAuth }, async (req: any, reply) => {
    const v = validate(PolicyCreateSchema, req.body);
    if ('error' in v) return reply.status(400).send({ error: v.error });
    const { name, description, policy_type, action, target_type, target_machine_id, target_group_id } = v.data;
    const id = randomUUID();
    const cid = req.user.client_id;
    await db.execute(
      `INSERT INTO general_policies (id,client_id,name,description,policy_type,action,target_type,target_machine_id,target_group_id) VALUES (?,?,?,?,?,?,?,?,?)`,
      [id, cid, name, description ?? null, policy_type ?? 'firewall', action, target_type ?? 'all', target_machine_id ?? null, target_group_id ?? null]
    );
    return { id, ok: true };
  });

  app.patch('/api/policies/:id/toggle', { preHandler: requireAuth }, async (req: any) => {
    await db.execute('UPDATE general_policies SET enabled=NOT enabled WHERE id=?', [req.params.id]);
    return { ok: true };
  });

  app.delete('/api/policies/:id', { preHandler: requireAuth }, async (req: any) => {
    await db.execute('DELETE FROM general_policies WHERE id=?', [req.params.id]);
    return { ok: true };
  });

  app.post('/api/policies/:id/apply', { preHandler: requireAuth }, async (req: any) => {
    const [rows] = await db.execute('SELECT * FROM general_policies WHERE id=?', [req.params.id]) as any;
    if (!rows.length) return { error: 'Not found' };
    const policy = rows[0];
    let machineIds: string[] = [];
    if (policy.target_type === 'all') {
      const [ms] = await db.execute("SELECT id FROM machines WHERE deleted_at IS NULL AND status!='inactive'") as any;
      machineIds = ms.map((m: any) => m.id);
    } else if (policy.target_type === 'group' && policy.target_group_id) {
      const [ms] = await db.execute('SELECT machine_id FROM machine_group_members WHERE group_id=?', [policy.target_group_id]) as any;
      machineIds = ms.map((m: any) => m.machine_id);
    } else if (policy.target_machine_id) {
      machineIds = [policy.target_machine_id];
    }
    const results: any[] = [];
    for (const machineId of machineIds) {
      const socket = agentSockets.get(machineId);
      if (socket) {
        socket.send(JSON.stringify({ type: 'apply_policy', payload: { policy_type: policy.policy_type, action: policy.action } }));
        results.push({ machine_id: machineId, success: true });
      } else {
        results.push({ machine_id: machineId, success: false });
      }
    }
    await db.execute('UPDATE general_policies SET last_applied_at=NOW() WHERE id=?', [req.params.id]);
    return { ok: true, results };
  });

  // ── Audit Trail ──────────────────────────────────────────────────
  app.get('/api/audit/logs', { preHandler: requireAuth }, async (req: any) => {
    const cid = req.user.role === 'superadmin' ? null : req.user.client_id;
    const limit = Math.min(parseInt((req.query as any).limit ?? '200'), 500);
    const machineFilter = cid ? 'AND m.client_id COLLATE utf8mb4_unicode_ci =?' : '';
    const params = cid ? [cid, cid, cid, cid] : [];

    // Terminal sessions
    const [sessions] = await db.execute(`
      SELECT rs.id, 'terminal' as action_type, rs.technician_id as operator,
        rs.session_type as detail, m.hostname,
        TIMESTAMPDIFF(SECOND, rs.started_at, IFNULL(rs.ended_at, NOW())) as duration_seconds,
        rs.status, rs.started_at as occurred_at, rs.log_hash as integrity_hash,
        NULL as success
      FROM remote_sessions rs
      LEFT JOIN machines m ON m.id = rs.machine_id
      WHERE 1=1 ${cid ? 'AND m.client_id COLLATE utf8mb4_unicode_ci =?' : ''}
      ORDER BY rs.started_at DESC LIMIT 100
    `, cid ? [cid] : []) as any;

    // Script executions
    const [scripts] = await db.execute(`
      SELECT se.id, 'script' as action_type, 'system' as operator,
        s.name as detail, m.hostname,
        NULL as duration_seconds,
        se.status, se.created_at as occurred_at, se.integrity_hash,
        CASE se.status WHEN 'done' THEN 1 WHEN 'error' THEN 0 ELSE NULL END as success
      FROM script_executions se
      LEFT JOIN scripts s ON s.id = se.script_id
      LEFT JOIN machines m ON m.id COLLATE utf8mb4_unicode_ci = se.machine_id
      WHERE 1=1 ${cid ? 'AND m.client_id COLLATE utf8mb4_unicode_ci =?' : ''}
      ORDER BY se.created_at DESC LIMIT 100
    `, cid ? [cid] : []) as any;

    // USB actions
    const [usb] = await db.execute(`
      SELECT ul.id, 'usb' as action_type, ul.triggered_by as operator,
        CONCAT(ul.action, ' — ', p.name) as detail, m.hostname,
        NULL as duration_seconds, 'completed' as status,
        ul.created_at as occurred_at, ul.integrity_hash,
        ul.success
      FROM usb_policy_logs ul
      LEFT JOIN usb_policies p ON p.id = ul.policy_id
      LEFT JOIN machines m ON m.id = ul.machine_id
      WHERE 1=1 ${cid ? 'AND m.client_id COLLATE utf8mb4_unicode_ci =?' : ''}
      ORDER BY ul.created_at DESC LIMIT 100
    `, cid ? [cid] : []) as any;

    // Deploy jobs
    const [deploys] = await db.execute(`
      SELECT dj.id, 'deploy' as action_type, dj.created_by as operator,
        dj.name as detail, m.hostname,
        NULL as duration_seconds, dt.status,
        dj.created_at as occurred_at, NULL as integrity_hash,
        CASE dt.status WHEN 'done' THEN 1 WHEN 'error' THEN 0 ELSE NULL END as success
      FROM deploy_jobs dj
      LEFT JOIN deploy_targets dt ON dt.job_id = dj.id
      LEFT JOIN machines m ON m.id = dt.machine_id
      WHERE 1=1 ${cid ? 'AND m.client_id COLLATE utf8mb4_unicode_ci =?' : ''}
      ORDER BY dj.created_at DESC LIMIT 100
    `, cid ? [cid] : []) as any;

    // Merge and sort
    const all = [...(sessions as any[]), ...(scripts as any[]), ...(usb as any[]), ...(deploys as any[])]
      .sort((a: any, b: any) => new Date(b.occurred_at).getTime() - new Date(a.occurred_at).getTime())
      .slice(0, limit);

    // Add sequential integrity (chain hash over sorted entries)
    let prevHash = '0000000000000000';
    for (const entry of all) {
      const data = `${prevHash}|${entry.id}|${entry.action_type}|${entry.occurred_at}|${entry.hostname}|${entry.detail}`;
      const chainHash = createHash('sha256').update(data).digest('hex').slice(0, 16);
      entry.chain_hash = chainHash;
      prevHash = chainHash;
    }

    return all;
  });

  app.get('/api/audit', { preHandler: requireAuth }, async (req: any, reply) => {
  const limit = Math.min(Number((req.query as any).limit ?? 100), 1000);
  const offset = Number((req.query as any).offset ?? 0);
  const [rows]: any = await db.execute(
    'SELECT id, actor_id as user_id, action, resource_id as resource, details, actor_ip as ip, created_at FROM audit_log ORDER BY id DESC LIMIT ? OFFSET ?',
    [limit, offset]);
  const [total]: any = await db.execute('SELECT COUNT(*) as n FROM audit_log');
  return reply.send({ events: rows, total: total[0]?.n ?? 0 });
});

app.get('/api/audit/verify', { preHandler: requireAuth }, async (req: any) => {
    // Was a hardcoded stub (always {verified:true}) that also didn't match
    // what the frontend reads (it expects {valid, brokenAt}, not
    // {verified}) — every load showed "Cadeia CORROMPIDA no ID null"
    // regardless of actual state, since d.valid was always undefined.
    //
    // Real check: each row's prev_hash must equal the previous row's hash
    // (the genesis row's prev_hash must be 64 zeros). insertAudit() never
    // persists the exact timestamp string it hashed, only NOW() in
    // created_at, so the hash itself can't be recomputed and re-verified
    // after the fact — only the prev_hash -> hash linkage can be, which is
    // still real tamper-evidence: deleting or altering a row breaks the
    // chain for the row after it.
    const [rows]: any = await db.execute('SELECT id, integrity_hash, prev_hash FROM audit_log ORDER BY id ASC');
    if (rows.length === 0) return { valid: true, brokenAt: null };
    let expectedPrev = '0'.repeat(64);
    for (const row of rows) {
      if ((row.prev_hash ?? '') !== expectedPrev) return { valid: false, brokenAt: row.id };
      expectedPrev = row.integrity_hash ?? '';
    }
    return { valid: true, brokenAt: null };
  });

  app.get('/api/patches/summary', { preHandler: requireAuth }, async () => {
    const [r]=await db.execute(`SELECT m.id,m.hostname,m.status,COUNT(p.id) as total_patches,SUM(p.severity='Critical') as critical,SUM(p.severity='Important') as important,SUM(p.severity='Moderate') as moderate,SUM(p.severity='Low') as low FROM machines m LEFT JOIN patch_inventory p ON p.machine_id=m.id WHERE m.deleted_at IS NULL AND m.status!='inactive' GROUP BY m.id,m.hostname,m.status ORDER BY critical DESC,important DESC,m.hostname`) as any; return r;
  });
  app.post('/api/patches/jobs', { preHandler: requireAuth }, async (req: any, reply) => {
    const v = validate(PatchJobCreateSchema, req.body);
    if ('error' in v) return reply.status(400).send({ error: v.error });
    const {name,machine_ids,kb_numbers}=v.data; const jobId=randomUUID();
    await db.execute(`INSERT INTO patch_jobs (id,name,machine_ids,kb_numbers) VALUES (?,?,?,?)`,[jobId,name,JSON.stringify(machine_ids),JSON.stringify(kb_numbers)]);
    for (const machineId of machine_ids) {
      for (const kb of kb_numbers) await db.execute(`INSERT INTO patch_results (id,job_id,machine_id,kb_number) VALUES (?,?,?,?)`,[randomUUID(),jobId,machineId,kb]);
      const socket=agentSockets.get(machineId); if (socket) socket.send(JSON.stringify({type:'install_patches',payload:{job_id:jobId,kb_numbers}}));
    }
    return {job_id:jobId};
  });
  app.get('/api/patches/jobs', { preHandler: requireAuth }, async () => {
    const [r]=await db.execute(`SELECT j.*,COUNT(r.id) as total,SUM(r.status='success') as success,SUM(r.status='error') as errors,SUM(r.status='pending') as pending,SUM(r.reboot_required=1) as reboot_required FROM patch_jobs j LEFT JOIN patch_results r ON r.job_id=j.id GROUP BY j.id ORDER BY j.created_at DESC LIMIT 50`) as any; return r;
  });
  app.get('/api/patches/jobs/:jobId', { preHandler: requireAuth }, async (req: any) => {
    const [r]=await db.execute(`SELECT r.*,m.hostname FROM patch_results r LEFT JOIN machines m ON m.id=r.machine_id WHERE r.job_id=? ORDER BY m.hostname,r.kb_number`,[req.params.jobId]) as any; return r;
  });

  app.post('/api/machines/:id/rdp/start', { preHandler: requireAuth }, async (req: any, reply) => {
    const {id}=req.params;
    const v = validate(RdpStartSchema, req.body);
    if ('error' in v) return reply.status(400).send({ error: v.error });
    const {mode,operator_name,monitor_idx,scale}=v.data;
    const socket=agentSockets.get(id); if (!socket) return reply.status(404).send({error:'Agente offline'});
    const sessionId=randomUUID();
    // Log RDP session to audit trail
    await db.execute(
      `INSERT INTO remote_sessions (id,machine_id,technician_id,session_type,ip_address,log_hash,status) VALUES (?,?,?,'rdp','127.0.0.1',?,?)`,
      [sessionId, req.params.id, req.user?.id ?? 'system', sessionId.slice(0,16), mode ?? 'silent']
    ).catch(() => {});
    socket.send(JSON.stringify({type:'rdp_start',payload:{session_id:sessionId,mode:mode??'silent',operator_name:operator_name??req.user.name??'Administrador',monitor_idx:monitor_idx??0,scale:scale??100}}));
    return {session_id:sessionId};
  });
  app.post('/api/machines/:id/rdp/input', { preHandler: requireAuth }, async (req: any, reply) => {
    const {id}=req.params;
    const v = validate(RdpInputSchema, req.body);
    if ('error' in v) return reply.status(400).send({ error: v.error });
    const {session_id,input_type,data}=v.data;
    const socket=agentSockets.get(id); if (!socket) return reply.status(404).send({error:'Agente offline'});
    socket.send(JSON.stringify({type:'rdp_input',payload:{session_id,input_type,data}})); return {ok:true};
  });
  // Clipboard sync: get pulls the remote machine's clipboard text (arrives
  // async via the rdp_clipboard SSE event, same channel as rdp_ready), set
  // pushes the browser's clipboard text onto the remote machine.
  app.post('/api/machines/:id/rdp/clipboard/get', { preHandler: requireAuth }, async (req: any, reply) => {
    const {id}=req.params;
    const v = validate(RdpClipboardGetSchema, req.body);
    if ('error' in v) return reply.status(400).send({ error: v.error });
    const {session_id}=v.data;
    const socket=agentSockets.get(id); if (!socket) return reply.status(404).send({error:'Agente offline'});
    socket.send(JSON.stringify({type:'rdp_clipboard_get',payload:{session_id}})); return {ok:true};
  });
  app.post('/api/machines/:id/rdp/clipboard/set', { preHandler: requireAuth }, async (req: any, reply) => {
    const {id}=req.params;
    const v = validate(RdpClipboardSetSchema, req.body);
    if ('error' in v) return reply.status(400).send({ error: v.error });
    const {session_id,text}=v.data;
    const socket=agentSockets.get(id); if (!socket) return reply.status(404).send({error:'Agente offline'});
    socket.send(JSON.stringify({type:'rdp_clipboard_set',payload:{session_id,text:text??''}})); return {ok:true};
  });
  app.post('/api/machines/:id/rdp/stop', { preHandler: requireAuth }, async (req: any, reply) => {
    const v = validate(RdpStopSchema, req.body);
    if ('error' in v) return reply.status(400).send({ error: v.error });
    const { session_id: stopSid } = v.data;
    const socket=agentSockets.get(req.params.id);
    if (socket) socket.send(JSON.stringify({type:'rdp_stop',payload:{session_id:stopSid}}));
    if (stopSid) await db.execute(`UPDATE remote_sessions SET ended_at=NOW(),status='completed' WHERE id=?`,[stopSid]).catch(()=>{});
    return {ok:true};
  });
  // Reinicialização segura do agente (processo filho detachado)
  app.post('/api/machines/:id/restart', { preHandler: requireAuth, config: { rawBody: true } }, async (req: any, reply) => {
    const socket = agentSockets.get(req.params.id);
    if (!socket) return reply.code(404).send({ error: 'Agente offline' });
    socket.send(JSON.stringify({ type: 'restart_service', payload: {} }));
    return { ok: true, message: 'Reinicialização agendada — o serviço será reiniciado em ~3s' };
  });

  app.post('/api/machines/:id/rdp/monitor', { preHandler: requireAuth }, async (req: any, reply) => {
    const {id}=req.params;
    const v = validate(RdpMonitorSchema, req.body);
    if ('error' in v) return reply.status(400).send({ error: v.error });
    const {session_id,monitor_idx}=v.data;
    const socket=agentSockets.get(id); if (!socket) return reply.status(404).send({error:'Agente offline'});
    socket.send(JSON.stringify({type:'rdp_monitor',payload:{session_id,monitor_idx}})); return {ok:true};
  });


  // ══════════════════════════════════════════════════════════════
  // DOWNLOAD DO AGENTE COM CONFIG EMBUTIDA
  // ══════════════════════════════════════════════════════════════

  // GET /api/agent/download/:keyId — serve o exe com config da chave embutida no final
  // Client sees their own agent keys
  app.get('/api/my/keys', { preHandler: requireAuth }, async (req: any, reply: any) => {
    const cid = req.user.client_id;
    if (!cid) return reply.code(403).send({ error: 'Not a client user' });
    const [keys] = await db.execute(
      `SELECT id, name, key_value, is_active, created_at FROM agent_keys WHERE client_id=? ORDER BY created_at DESC`,
      [cid]
    ) as any;
    return keys;
  });

  app.get('/api/agent/download/:keyId', async (req: any, reply) => {
    const { keyId } = req.params;

    if (!existsSync(AGENT_EXE_PATH)) {
      return reply.status(404).send({ error: 'Agent binary não encontrado. Compile o agente primeiro.' });
    }

    const [keys] = await db.execute(`
      SELECT ak.key_value, ak.name, c.name as client_name
      FROM agent_keys ak
      JOIN clients c ON c.id = ak.client_id
      WHERE ak.id = ? AND ak.is_active = 1 AND c.is_active = 1
    `, [keyId]) as any;

    if (!(keys as any[]).length) {
      return reply.status(404).send({ error: 'Chave não encontrada ou inativa' });
    }

    const key   = (keys as any[])[0];
    const proto = (req.headers['x-forwarded-proto'] as string) ?? 'http';
    const host  = (req.headers['host'] as string) ?? `localhost:${process.env.PORT ?? 3001}`;
    const wsURL = `${proto}://${host}`.replace('https://', 'wss://').replace('http://', 'ws://') + '/ws';

    // Config JSON que será embutida no binário
    const embeddedCfg = JSON.stringify({
      server_url: wsURL,
      api_key:    key.key_value,
      machine_id: '',
    });

    // Marcador: \x00SPEKTR: (null byte + "SPEKTR:")
    const MARKER    = Buffer.from([0x00, 0x53, 0x50, 0x45, 0x4B, 0x54, 0x52, 0x3A]);
    const exeBase   = readFileSync(AGENT_EXE_PATH);
    const configBuf = Buffer.from(embeddedCfg, 'utf8');
    const output    = Buffer.concat([exeBase, MARKER, configBuf]);

    const safeName = (key.client_name as string).replace(/[^a-zA-Z0-9_-]/g, '_');
    reply.header('Content-Type',        'application/octet-stream');
    reply.header('Content-Disposition', `attachment; filename="Spektr-Agent-${safeName}.exe"`);
    reply.header('Content-Length',      String(output.length));
    return reply.send(output);
  });

  // GET /api/agent/download — download genérico (sem config embutida)
  app.get('/api/agent/download', async (req: any, reply) => {
    if (!existsSync(AGENT_EXE_PATH)) return reply.status(404).send({ error: 'Agent binary not found' });
    reply.header('Content-Type', 'application/octet-stream');
    reply.header('Content-Disposition', 'attachment; filename="spektr-agent.exe"');
    return reply.send(createReadStream(AGENT_EXE_PATH));
  });

  // ══════════════════════════════════════════════════════════════
  // WEBSOCKET — Agent connection
  // ══════════════════════════════════════════════════════════════
  app.get('/ws', { websocket: true }, async (socket, req) => {
    const machineId = req.headers['x-machine-id'] as string;
    const apiKey    = req.headers['x-api-key'] as string;
    if (!machineId || !apiKey) { socket.close(1008,'Missing credentials'); return; }
    const [keys] = await db.execute(`SELECT ak.*,c.is_active as client_active FROM agent_keys ak INNER JOIN clients c ON c.id=ak.client_id WHERE ak.key_value=? AND ak.is_active=1`,[apiKey]) as any;
    let clientId = 'default';
    if (keys.length) {
      clientId = keys[0].client_id;
      if (!keys[0].client_active) { socket.close(1008,'Client inactive'); return; }
    } else if (apiKey !== 'dev-key-123') {
      socket.close(1008,'Invalid API key'); return;
    }
    app.log.info(`[WS] Agent connected: ${machineId} (client: ${clientId})`);
        // Trigger immediate update check on agent
        setTimeout(() => { try { socket.send(JSON.stringify({ type: 'check_update' })); } catch {} }, 3000);
    agentSockets.set(machineId, socket);
    cancelOfflineAlert(machineId);
    // agentSockets held onto sockets purely based on the 'close' event ever
    // firing — but a connection can go silently dead (network drop, NAT/
    // proxy killing an idle TCP stream) without either side's socket
    // object noticing for minutes: confirmed live, an agent's own read
    // timed out ~6 minutes after its last successful exchange. During that
    // whole window, agentSockets.get(machineId) still returned this same
    // socket, .send() succeeded (no error — it just goes into the void),
    // and callers like /api/policies/:id/apply reported success despite
    // nothing actually reaching the agent. Tracking last-seen activity and
    // force-closing once it's stale (a couple of missed pings' worth)
    // means agentSockets reflects reality much sooner than waiting on
    // whatever the OS/network eventually decides to report.
    let lastSeen = Date.now();
    socket.on('message', async (raw: Buffer) => {
      lastSeen = Date.now();
      try {
        const msg = JSON.parse(raw.toString());
        switch (msg.type) {
          case 'inventory': await saveInventory(machineId, msg.payload, clientId); app.log.info(`[INV] ${machineId}`); break;
          case 'agent_update_available':
            await db.execute('UPDATE machines SET agent_version=?, agent_update_target=? WHERE id=?', [msg.payload?.current ?? '', msg.payload?.latest ?? null, machineId]);
            app.log.info(`[UPDATE_AVAIL] ${machineId}: ${msg.payload?.current} -> ${msg.payload?.latest}`);
            break;
          case 'telemetry': await saveTelemetry(machineId, msg.payload); break;
          case 'debug_heartbeat':
            await db.execute('UPDATE machines SET debug_heartbeat=? WHERE id=?', [JSON.stringify(msg.payload), machineId]);
            break;
          case 'remote_shell_ready': case 'remote_shell_auth_result': case 'remote_command_output': {
            const sid=msg.payload?.session_id; if (sid){const cb=sessionCallbacks.get(sid); if (cb) cb(msg);}
            if (msg.type==='remote_command_output') await db.execute(`UPDATE remote_commands SET output=?,exit_code=?,duration_ms=? WHERE session_id=? AND sequence=?`,[msg.payload?.output??'',msg.payload?.exit_code??0,msg.payload?.duration_ms??0,msg.payload?.session_id,msg.payload?.sequence]).catch(()=>{});
            break;
          }
          case 'deploy_result': await db.execute(`UPDATE deploy_targets SET status=?,exit_code=?,error_msg=?,finished_at=NOW() WHERE job_id=? AND machine_id=?`,[msg.payload.status,msg.payload.exit_code??null,msg.payload.error_msg??null,msg.payload.job_id,machineId]); break;
          case 'deploy_progress': await db.execute(`UPDATE deploy_targets SET status=?,started_at=IF(started_at IS NULL,NOW(),started_at) WHERE job_id=? AND machine_id=?`,[msg.payload.status,msg.payload.job_id,machineId]); break;
          case 'script_result': await db.execute('UPDATE script_executions SET status=?,output=?,exit_code=?,finished_at=NOW() WHERE id=?',[msg.payload.status,msg.payload.output??'',msg.payload.exit_code??0,msg.payload.exec_id]); break;
          case 'script_progress': await db.execute("UPDATE script_executions SET status='running',started_at=IF(started_at IS NULL,NOW(),started_at) WHERE id=?",[msg.payload.exec_id]); break;
          case 'usb_blocked': case 'usb_unblocked': app.log.info(`[USB] ${machineId} → ${msg.type}`); break;
          case 'patch_inventory': {
            const {patches}=msg.payload; await db.execute('DELETE FROM patch_inventory WHERE machine_id=?',[machineId]);
            for (const p of patches) await db.execute('INSERT INTO patch_inventory (id,machine_id,kb_number,title,severity,size_mb,category,description,is_mandatory) VALUES (?,?,?,?,?,?,?,?,?) ON DUPLICATE KEY UPDATE title=VALUES(title),severity=VALUES(severity),detected_at=NOW()',[randomUUID(),machineId,p.kb,p.title,p.severity??'Unspecified',p.size_mb??null,p.category??null,p.description??null,p.is_mandatory?1:0]);
            app.log.info(`[PATCH] ${machineId} — ${patches.length} patches`); break;
          }
          case 'patch_result': {
            const {job_id,kb_number,status,output,exit_code,reboot_required}=msg.payload;
            await db.execute('UPDATE patch_results SET status=?,output=?,exit_code=?,reboot_required=?,installed_at=NOW() WHERE job_id=? AND machine_id=? AND kb_number=?',[status,output??'',exit_code??0,reboot_required?1:0,job_id,machineId,kb_number]);
            if (status==='success') await db.execute('DELETE FROM patch_inventory WHERE machine_id=? AND kb_number=?',[machineId,kb_number]); break;
          }
          case 'rdp_auth_result': case 'rdp_ready': { const sid=msg.payload?.session_id; app.log.info(`[RDP] ${machineId} ${msg.type} session=${sid}`); if (sid){const cb=sessionCallbacks.get(sid); if (cb) cb(msg);} break; }
          case 'rdp_debug': {
            const d = msg.payload;
            if (d?.status === 'helper_ok') {
              app.log.info(`[RDP] ${machineId} helper_ok session=${d.session_id}`);
            } else if (d?.status === 'helper_failed') {
              app.log.warn(`[RDP] ${machineId} helper_FAILED session=${d.session_id} error=${d.error}`);
            } else {
              app.log.info(`[RDP] ${machineId} debug: ${JSON.stringify(d)}`);
            }
            break;
          }
          case 'rdp_frame': { const cb=sessionCallbacks.get(msg.payload?.session_id+':frame'); if (cb) cb(msg.payload); break; }
          case 'rdp_clipboard': { const sid=msg.payload?.session_id; if (sid){const cb=sessionCallbacks.get(sid); if (cb) cb(msg);} break; }
          case 'process_list': case 'kill_ack': {
            const reqId = msg.payload?.req_id;
            const pending = reqId ? agentRequests.get(reqId) : null;
            if (pending) { clearTimeout(pending.timer); agentRequests.delete(reqId); pending.resolve(msg.payload); }
            break;
          }
          case 'pong': break;
          case 'resilience_event': {
            const { service, event } = msg.payload ?? {};
            app.log.info(`[RESILIENCE] ${machineId} ${service} -> ${event}`);
            if (service && event) sendResilienceAlert(machineId, service, event).catch(() => {});
            break;
          }
          default: app.log.warn(`[WS] Unknown: ${msg.type}`);
        }
      } catch (err) { app.log.error(`[WS] Error: ${err}`); }
    });
    socket.on('close', () => {
      app.log.info(`[WS] Disconnected: ${machineId}`);
      agentSockets.delete(machineId);
      db.execute('UPDATE machines SET status=? WHERE id=?',['offline',machineId]).catch(()=>{});
      scheduleOfflineAlert(machineId);
    });
    const ping=setInterval(()=>{
      if (socket.readyState!==socket.OPEN) return;
      if (Date.now() - lastSeen > 70_000) {
        app.log.warn(`[WS] ${machineId} sem atividade há mais de 70s — encerrando conexão zumbi`);
        socket.terminate();
        return;
      }
      socket.send(JSON.stringify({type:'ping'}));
    },30_000);
    socket.on('close',()=>clearInterval(ping));
  });

  // ── SSE streams ───────────────────────────────────────────────
  app.get('/api/machines/:id/rdp/stream/:sessionId', async (req: any, reply) => {
    const {sessionId}=req.params;
    reply.raw.writeHead(200,{'Content-Type':'text/event-stream','Cache-Control':'no-cache','Connection':'keep-alive','Access-Control-Allow-Origin':'*'});
    const send=(data:any)=>reply.raw.write(`data: ${JSON.stringify(data)}\n\n`);
    sessionCallbacks.set(sessionId+':frame',send); sessionCallbacks.set(sessionId,send);
    req.raw.on('close',()=>{ sessionCallbacks.delete(sessionId+':frame'); sessionCallbacks.delete(sessionId); });
    const ka=setInterval(()=>reply.raw.write(': keepalive\n\n'),15_000); req.raw.on('close',()=>clearInterval(ka));
  });
  // Input via WebSocket — mousemove/keydown can fire dozens of times/sec;
  // POSTing each one (full HTTP request + JWT verify) was the main source
  // of perceived RDP input lag. One persistent, auth-once connection
  // forwards straight to the agent socket with no per-event overhead.
  app.get('/api/machines/:id/rdp/input-ws/:sessionId', { websocket: true }, (socket, req: any) => {
    const { id, sessionId } = req.params;
    const token = (req.query as any)?.token;
    try { verifyToken(token); } catch { socket.close(1008, 'Unauthorized'); return; }
    socket.on('message', (raw: Buffer) => {
      const agentSocket = agentSockets.get(id);
      if (!agentSocket) return;
      try {
        const { input_type, data } = JSON.parse(raw.toString());
        agentSocket.send(JSON.stringify({ type: 'rdp_input', payload: { session_id: sessionId, input_type, data } }));
      } catch {}
    });
  });

  app.get('/api/machines/:id/terminal/stream/:sessionId', async (req: any, reply) => {
    const {sessionId}=req.params;
    reply.raw.writeHead(200,{'Content-Type':'text/event-stream','Cache-Control':'no-cache','Connection':'keep-alive','Access-Control-Allow-Origin':'*'});
    const send=(data:any)=>reply.raw.write(`data: ${JSON.stringify(data)}\n\n`);
    const pending=sessionCallbacks.get(sessionId+':pending') as any;
    if (pending){sessionCallbacks.delete(sessionId+':pending'); pending.socket.send(JSON.stringify({type:'remote_shell_request',payload:{session_id:sessionId,shell:pending.shell,mode:pending.mode,operator_name:pending.operator_name}}));}
    sessionCallbacks.set(sessionId,send);
    req.raw.on('close',()=>sessionCallbacks.delete(sessionId));
    const ka=setInterval(()=>reply.raw.write(': keepalive\n\n'),15_000); req.raw.on('close',()=>clearInterval(ka));
  });

  const port = Number(process.env.PORT ?? 3001);
// ─── Request-Response para comunicação síncrona com agentes ─────────────────
const agentRequests = new Map<string, {resolve: (value: any) => void, reject: (reason?: any) => void, timer: ReturnType<typeof setTimeout>}>();

function agentRequest(machineId: string, msgType: string, payload: any = {}, timeoutMs = 15000): Promise<any> {
  const socket = agentSockets.get(machineId);
  if (!socket) throw new Error('Agente offline');
  const reqId = randomUUID();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { agentRequests.delete(reqId); reject(new Error('Timeout')); }, timeoutMs);
    agentRequests.set(reqId, { resolve, reject, timer });
    socket.send(JSON.stringify({ type: msgType, payload: { ...payload, req_id: reqId } }));
  });
}

// ─── Audit helpers ────────────────────────────────────────────────────────────
async function insertAudit(event: { userId: string; clientId: string; action: string; resource: string; details?: any; ip: string }) {
  try {
    // Real columns are actor_id/actor_ip/resource_id/integrity_hash, not
    // the user_id/ip/resource/hash this originally assumed — confirmed via
    // DESCRIBE audit_log in production, which never had those names. Every
    // call site here passes a machine ID as `resource`, so it doubles as
    // both resource_id and machine_id.
    const [last]: any = await db.execute('SELECT integrity_hash FROM audit_log ORDER BY id DESC LIMIT 1');
    const prevHash = (last[0]?.integrity_hash as string) ?? '0'.repeat(64);
    const payload = JSON.stringify({ ...event, prevHash, ts: new Date().toISOString() });
    const hash = createHash('sha256').update(payload).digest('hex') ?? '';
    await db.execute(
      'INSERT INTO audit_log (actor_type, actor_id, actor_ip, action, resource_id, machine_id, client_id, details, integrity_hash, prev_hash, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,NOW())',
      [event.userId === 'system' ? 'system' : 'user', event.userId, event.ip, event.action, event.resource, event.resource, event.clientId, JSON.stringify(event.details ?? {}), hash, prevHash]
    );
  } catch(e) { app.log.error('[AUDIT] ' + e); }
}

// ─── Gerenciador de Processos ─────────────────────────────────────────────────
app.get('/api/machines/:id/processes', { preHandler: requireAuth }, async (req: any, reply) => {
  const { id } = req.params;
  try {
    const result = await agentRequest(id, 'get_processes', {}, 20000);
    return reply.send(result);
  } catch (e: any) { return reply.status(504).send({ error: e.message }); }
});

app.delete('/api/machines/:id/processes/:pid', { preHandler: requireAuth }, async (req: any, reply) => {
  const { id, pid } = req.params;
  try {
    const result = await agentRequest(id, 'kill_process', { pid: Number(pid) }, 10000);
    await insertAudit({ userId: req.user?.id ?? 'system', clientId: req.user?.client_id ?? 'system',
      action: 'kill_process', resource: id, details: { pid: Number(pid) }, ip: req.ip });
    return reply.send(result);
  } catch (e: any) { return reply.status(504).send({ error: e.message }); }
});

// ─── Mecanismo de Resiliência ─────────────────────────────────────────────────
app.get('/api/machines/:id/resilience', { preHandler: requireAuth }, async (req: any, reply) => {
  const { id } = req.params;
  try {
    const [rows]: any = await db.execute('SELECT * FROM resilience_rules WHERE machine_id=? ORDER BY name', [id]);
    return reply.send(rows);
  } catch { return reply.send([]); }
});

app.post('/api/machines/:id/resilience', { preHandler: requireAuth }, async (req: any, reply) => {
  const { id } = req.params;
  const v = validate(ResilienceRuleSchema, req.body);
  if ('error' in v) return reply.status(400).send({ error: v.error });
  const { name, service_name, auto_restart } = v.data;
  const ruleId = randomUUID();
  await db.execute('INSERT INTO resilience_rules (id, machine_id, name, service_name, auto_restart) VALUES (?,?,?,?,?) ON DUPLICATE KEY UPDATE name=name',
    [ruleId, id, name, service_name, auto_restart ? 1 : 0]);
  const socket = agentSockets.get(id);
  if (socket) {
    const [rules]: any = await db.execute('SELECT * FROM resilience_rules WHERE machine_id=?', [id]);
    socket.send(JSON.stringify({ type: 'set_resilience_rules', payload: rules }));
  }
  await insertAudit({ userId: req.user?.id ?? 'system', clientId: req.user?.client_id ?? 'system',
    action: 'add_resilience_rule', resource: id, details: { name, service_name }, ip: req.ip });
  return reply.status(201).send({ id: ruleId });
});

app.delete('/api/machines/:id/resilience/:ruleId', { preHandler: requireAuth }, async (req: any, reply) => {
  const { id, ruleId } = req.params;
  await db.execute('DELETE FROM resilience_rules WHERE id=? AND machine_id=?', [ruleId, id]);
  const socket = agentSockets.get(id);
  if (socket) {
    const [rules]: any = await db.execute('SELECT * FROM resilience_rules WHERE machine_id=?', [id]);
    socket.send(JSON.stringify({ type: 'set_resilience_rules', payload: rules }));
  }
  return reply.send({ ok: true });
});

// Handle process_list + kill_ack responses from agents

  if (process.env.GEMINI_API_KEY) {
    setDbPool(db);
    aiWorker = new AIPredictiveWorker();
    aiWorker.start();
    app.log.info('[AI] Worker preditivo iniciado (Gemini)');
  } else {
    app.log.warn('[AI] GEMINI_API_KEY não configurada — IA preditiva desativada');
  }

  // LGPD — retenção de dados: expurga telemetria bruta com mais de
  // RETENTION_DAYS (padrão 90). Não toca em audit_log (imutável por
  // trigger) nem em inventário (é estado atual sobrescrito a cada coleta,
  // não histórico acumulado).
  const RETENTION_DAYS = Number(process.env.TELEMETRY_RETENTION_DAYS ?? 90);
  new CronJob('0 3 * * *', async () => {
    try {
      const [result] = await db.execute(
        `DELETE FROM telemetry WHERE recorded_at < NOW() - INTERVAL ? DAY`, [RETENTION_DAYS]
      ) as any;
      if (result.affectedRows) app.log.info(`[LGPD] Expurgo de telemetria: ${result.affectedRows} linhas removidas (retenção ${RETENTION_DAYS}d)`);
    } catch (err) { app.log.error(`[LGPD] Expurgo falhou: ${err}`); }
  }, null, true, 'America/Sao_Paulo');

  // agentSockets is in-memory and starts empty on every process boot (every
  // redeploy kills the old process without a chance to mark its connected
  // machines offline first). Without this, a machine can sit at
  // status='online' in the DB — last write from before the restart —
  // while this fresh process has no live socket for it at all, so RDP/
  // terminal/etc. all 404 with "Agente offline" despite the dashboard
  // showing it green. Agents reconnect within ~15-20s and flip back to
  // online for real via saveInventory.
  await db.execute(`UPDATE machines SET status='offline' WHERE status='online'`).catch(() => {});

  await app.listen({ port, host: '0.0.0.0' });
  console.log(`\n🚀 Spektr API v2.50.0 escutando em 0.0.0.0:${port}\n`);
  console.log(`[AGENT_EXE_PATH] cwd=${process.cwd()} path=${AGENT_EXE_PATH} exists=${existsSync(AGENT_EXE_PATH)}`);
}

main().catch(err => { console.error(err); process.exit(1); });