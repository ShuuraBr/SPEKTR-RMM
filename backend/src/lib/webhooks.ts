// backend/src/lib/webhooks.ts
// Spektr RMM — Real-Time Webhook Dispatcher (WhatsApp, Teams, Slack & Generic)
// Hardened with HMAC-SHA256 signing, exponential backoff retries & DLQ persistence.
import { createHmac, randomUUID, timingSafeEqual } from 'crypto';
import { db } from './context';
import { isSafeWebhookUrl } from './url-safety';
import { recordWebhookDelivery } from './metrics';

export { isSafeWebhookUrl };

export type WebhookEventType =
  | 'machine_offline'
  | 'resilience_event'
  | 'self_healing'
  | 'hardware_change'
  | 'test';

export interface WebhookPayloadInput {
  clientId?: string | null;
  event: WebhookEventType;
  severity: 'info' | 'warning' | 'critical';
  title: string;
  message: string;
  machineId?: string;
  hostname?: string;
  metadata?: Record<string, any>;
}

export interface WebhookDeliveryOptions {
  maxAttempts?: number;
  baseDelayMs?: number;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
  persistDelivery?: boolean;
}

export interface WebhookDeliveryResult {
  ok: boolean;
  status: number;
  attempts: number;
  delivery_id: string;
  dead_letter: boolean;
  error?: string;
}

/**
 * Generates an HMAC-SHA256 signature for webhook receivers (`X-Spektr-Signature`).
 * Canonical message: `${timestamp}.${rawBody}` (prevents replay + body tampering).
 */
export function signWebhookPayload(secret: string, timestamp: string, rawBody: string): string {
  const mac = createHmac('sha256', secret)
    .update(`${timestamp}.${rawBody}`)
    .digest('hex');
  return `sha256=${mac}`;
}

/**
 * Constant-time verification helper for webhook receivers and unit tests.
 */
export function verifyWebhookSignature(
  secret: string,
  timestamp: string,
  rawBody: string,
  signature: string,
  maxSkewSeconds = 300,
  nowSeconds = Math.floor(Date.now() / 1000)
): boolean {
  if (!secret || !timestamp || !signature) return false;
  const tsNum = Number(timestamp);
  if (!Number.isFinite(tsNum) || Math.abs(nowSeconds - tsNum) > maxSkewSeconds) {
    return false;
  }
  const expected = signWebhookPayload(secret, timestamp, rawBody);
  const a = Buffer.from(signature);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

/**
 * Only transient failures (network/timeout, 408, 429, 5xx) should be retried.
 * 4xx config errors (400/401/403/404/422) fail immediately to avoid hammering endpoints.
 */
export function isRetryableWebhookStatus(status: number): boolean {
  return status === 0 || status === 408 || status === 429 || (status >= 500 && status <= 599);
}

export function computeRetryDelayMs(attempt: number, baseDelayMs = 400): number {
  const clampedAttempt = Math.max(1, Math.min(attempt, 6));
  return Math.min(baseDelayMs * Math.pow(2, clampedAttempt - 1), 15_000);
}

function resolveSigningSecret(secretHeader?: string | null): string | null {
  if (secretHeader && secretHeader.trim()) {
    const val = secretHeader.trim();
    if (val.includes(':')) {
      const idx = val.indexOf(':');
      const v = val.slice(idx + 1).trim();
      if (v) return v;
    }
    return val;
  }
  const globalSecret = process.env.WEBHOOK_SIGNING_SECRET?.trim();
  return globalSecret || null;
}

function severityColorHex(sev: 'info' | 'warning' | 'critical'): string {
  if (sev === 'critical') return 'EF4444';
  if (sev === 'warning') return 'F59E0B';
  return '00965E';
}

function severityEmoji(sev: 'info' | 'warning' | 'critical'): string {
  if (sev === 'critical') return '🚨';
  if (sev === 'warning') return '⚠️';
  return '✅';
}

function buildChannelBody(
  channel: string,
  whatsappTarget: string | null | undefined,
  input: WebhookPayloadInput
): Record<string, any> {
  const ts = new Date().toISOString();
  const emoji = severityEmoji(input.severity);
  const hostLine = input.hostname ? ` | Máquina: ${input.hostname}` : '';

  if (channel === 'slack') {
    return {
      text: `${emoji} *[Spektr RMM]* ${input.title}${hostLine}\n${input.message}`,
      attachments: [
        {
          color: `#${severityColorHex(input.severity)}`,
          fields: [
            { title: 'Evento', value: input.event, short: true },
            ...(input.hostname ? [{ title: 'Endpoint', value: input.hostname, short: true }] : []),
          ],
          footer: 'Spektr RMM • Alerta em Tempo Real',
          ts: Math.floor(Date.now() / 1000),
        },
      ],
    };
  }

  if (channel === 'teams') {
    return {
      '@type': 'MessageCard',
      '@context': 'http://schema.org/extensions',
      themeColor: severityColorHex(input.severity),
      summary: `[Spektr RMM] ${input.title}`,
      sections: [
        {
          activityTitle: `${emoji} Spektr RMM — ${input.title}`,
          activitySubtitle: `${input.hostname ? `Máquina: ${input.hostname} • ` : ''}${new Date().toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' })}`,
          text: input.message,
          facts: [
            { name: 'Evento', value: input.event },
            { name: 'Severidade', value: input.severity.toUpperCase() },
            ...(input.machineId ? [{ name: 'Machine ID', value: input.machineId }] : []),
          ],
          markdown: true,
        },
      ],
    };
  }

  if (channel === 'whatsapp') {
    const text = `${emoji} *Spektr RMM — ${input.title}*\n${input.hostname ? `💻 *Máquina:* ${input.hostname}\n` : ''}${input.message}\n🕒 _${new Date().toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' })}_`;
    return {
      // Compatível com Evolution API / Z-API / n8n / gateways WhatsApp corporativos
      number: whatsappTarget || undefined,
      phone: whatsappTarget || undefined,
      text,
      message: text,
      event: input.event,
      severity: input.severity,
      hostname: input.hostname ?? null,
      machine_id: input.machineId ?? null,
      metadata: input.metadata ?? {},
      timestamp: ts,
    };
  }

  // generic (GLPI / Jira / Movidesk / n8n / Zapier / API própria)
  return {
    source: 'spektr-rmm',
    event: input.event,
    severity: input.severity,
    title: input.title,
    message: input.message,
    machine_id: input.machineId ?? null,
    hostname: input.hostname ?? null,
    metadata: input.metadata ?? {},
    timestamp: ts,
  };
}

function sleep(ms: number): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function deliverSingleWebhook(
  hook: {
    id: string;
    channel: string;
    webhook_url: string;
    secret_header?: string | null;
    whatsapp_target?: string | null;
  },
  input: WebhookPayloadInput,
  opts: WebhookDeliveryOptions = {}
): Promise<WebhookDeliveryResult> {
  const deliveryId = randomUUID();
  const maxAttempts = Math.max(1, Math.min(opts.maxAttempts ?? 3, 5));
  const baseDelayMs = opts.baseDelayMs ?? 400;
  const timeoutMs = opts.timeoutMs ?? 6000;
  const doFetch = opts.fetchImpl ?? fetch;
  const persist = opts.persistDelivery ?? true;

  if (!isSafeWebhookUrl(hook.webhook_url)) {
    recordWebhookDelivery(hook.channel, 'blocked');
    return {
      ok: false,
      status: 0,
      attempts: 0,
      delivery_id: deliveryId,
      dead_letter: false,
      error: 'URL bloqueada por política anti-SSRF',
    };
  }

  const bodyObj = buildChannelBody(hook.channel, hook.whatsapp_target, input);
  const rawBody = JSON.stringify(bodyObj);
  const signingSecret = resolveSigningSecret(hook.secret_header);

  const baseHeaders: Record<string, string> = {
    'Content-Type': 'application/json',
    'User-Agent': 'Spektr-RMM-Webhook/2.50',
    'X-Spektr-Delivery': deliveryId,
    'X-Spektr-Event': input.event,
  };

  if (hook.secret_header && hook.secret_header.trim()) {
    const val = hook.secret_header.trim();
    if (val.includes(':')) {
      const idx = val.indexOf(':');
      const k = val.slice(0, idx).trim();
      const v = val.slice(idx + 1).trim();
      if (k && v) baseHeaders[k] = v;
    } else if (hook.channel === 'whatsapp') {
      baseHeaders['apikey'] = val;
    } else {
      baseHeaders['Authorization'] = `Bearer ${val}`;
    }
  }

  let lastStatus = 0;
  let lastError: string | undefined;
  let attempts = 0;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    attempts = attempt;
    const timestamp = String(Math.floor(Date.now() / 1000));
    const headers: Record<string, string> = {
      ...baseHeaders,
      'X-Spektr-Timestamp': timestamp,
      'X-Spektr-Attempt': String(attempt),
    };
    if (signingSecret) {
      headers['X-Spektr-Signature'] = signWebhookPayload(signingSecret, timestamp, rawBody);
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const resp = await doFetch(hook.webhook_url, {
        method: 'POST',
        headers,
        body: rawBody,
        signal: controller.signal,
      });
      lastStatus = resp.status;
      if (resp.ok) {
        lastError = undefined;
        recordWebhookDelivery(hook.channel, attempt > 1 ? 'retried_success' : 'success');
        if (persist) {
          await db.execute(
            `UPDATE notification_webhooks SET last_status_code=?, last_error=NULL, last_triggered_at=NOW() WHERE id=?`,
            [resp.status, hook.id]
          ).catch(() => {});
          await db.execute(
            `INSERT INTO webhook_deliveries
               (id, webhook_id, client_id, event, status, attempts, http_status, error_message, payload_json, delivered_at)
             VALUES (?, ?, ?, ?, 'delivered', ?, ?, NULL, ?, NOW())`,
            [deliveryId, hook.id, input.clientId ?? null, input.event, attempt, resp.status, JSON.stringify(input).slice(0, 8000)]
          ).catch(() => {});
        }
        return {
          ok: true,
          status: resp.status,
          attempts: attempt,
          delivery_id: deliveryId,
          dead_letter: false,
        };
      }

      lastError = `HTTP ${resp.status}`;
      if (!isRetryableWebhookStatus(resp.status)) {
        break;
      }
    } catch (err: any) {
      lastStatus = 0;
      lastError = err?.name === 'AbortError' ? `Timeout (${Math.round(timeoutMs / 1000)}s)` : (err?.message || 'Erro de rede');
    } finally {
      clearTimeout(timer);
    }

    if (attempt < maxAttempts) {
      await sleep(computeRetryDelayMs(attempt, baseDelayMs));
    }
  }

  const deadLetter = input.event !== 'test';
  recordWebhookDelivery(hook.channel, deadLetter ? 'dead_letter' : 'failed');

  if (persist) {
    await db.execute(
      `UPDATE notification_webhooks SET last_status_code=?, last_error=?, last_triggered_at=NOW() WHERE id=?`,
      [lastStatus, (lastError ?? 'Erro desconhecido').slice(0, 500), hook.id]
    ).catch(() => {});

    await db.execute(
      `INSERT INTO webhook_deliveries
         (id, webhook_id, client_id, event, status, attempts, http_status, error_message, payload_json, delivered_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`,
      [
        deliveryId,
        hook.id,
        input.clientId ?? null,
        input.event,
        deadLetter ? 'dead_letter' : 'failed',
        attempts,
        lastStatus,
        (lastError ?? 'Erro desconhecido').slice(0, 500),
        JSON.stringify(input).slice(0, 8000),
      ]
    ).catch(() => {});
  }

  return {
    ok: false,
    status: lastStatus,
    attempts,
    delivery_id: deliveryId,
    dead_letter: deadLetter,
    error: lastError,
  };
}

/**
 * Dispara o evento em paralelo para todos os webhooks ativos do cliente que assinam aquele evento.
 */
export async function emitWebhookEvent(input: WebhookPayloadInput): Promise<void> {
  try {
    const cid = input.clientId ?? null;
    const [hooks] = await db.execute(
      `SELECT id, channel, webhook_url, secret_header, whatsapp_target, events
       FROM notification_webhooks
       WHERE enabled = 1 AND (client_id IS NULL OR client_id = ?)`,
      [cid ?? 'default']
    ) as any;

    if (!hooks?.length) return;

    const matching = hooks.filter((h: any) => {
      try {
        const list = typeof h.events === 'string' ? JSON.parse(h.events) : h.events;
        return Array.isArray(list) && list.includes(input.event);
      } catch {
        return false;
      }
    });

    if (!matching.length) return;
    await Promise.allSettled(matching.map((h: any) => deliverSingleWebhook(h, input)));
  } catch {
    // Nunca deixar falha de webhook quebrar o fluxo principal de telemetria/alertas
  }
}
