// backend/src/lib/webhooks.ts
// Spektr RMM — Real-Time Webhook Dispatcher (WhatsApp, Microsoft Teams, Slack & Generic)
import { db } from './context';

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

/**
 * Proteção Anti-SSRF: bloqueia hosts locais, loopback e IPs privados/metadata cloud.
 */
export function isSafeWebhookUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host === '0.0.0.0' ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      host.startsWith('169.254.') ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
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

export async function deliverSingleWebhook(
  hook: {
    id: string;
    channel: string;
    webhook_url: string;
    secret_header?: string | null;
    whatsapp_target?: string | null;
  },
  input: WebhookPayloadInput
): Promise<{ ok: boolean; status: number; error?: string }> {
  if (!isSafeWebhookUrl(hook.webhook_url)) {
    return { ok: false, status: 0, error: 'URL bloqueada por política anti-SSRF' };
  }

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'User-Agent': 'Spektr-RMM-Webhook/2.50',
  };
  if (hook.secret_header && hook.secret_header.trim()) {
    const val = hook.secret_header.trim();
    if (val.includes(':')) {
      const idx = val.indexOf(':');
      const k = val.slice(0, idx).trim();
      const v = val.slice(idx + 1).trim();
      if (k && v) headers[k] = v;
    } else if (hook.channel === 'whatsapp') {
      headers['apikey'] = val;
    } else {
      headers['Authorization'] = `Bearer ${val}`;
    }
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6000);
  try {
    const body = buildChannelBody(hook.channel, hook.whatsapp_target, input);
    const resp = await fetch(hook.webhook_url, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    const ok = resp.ok;
    const errText = ok ? null : `HTTP ${resp.status}`;
    await db.execute(
      `UPDATE notification_webhooks SET last_status_code=?, last_error=?, last_triggered_at=NOW() WHERE id=?`,
      [resp.status, errText, hook.id]
    ).catch(() => {});
    return { ok, status: resp.status, error: errText ?? undefined };
  } catch (err: any) {
    const msg = err?.name === 'AbortError' ? 'Timeout (6s)' : (err?.message || 'Erro de rede');
    await db.execute(
      `UPDATE notification_webhooks SET last_status_code=0, last_error=?, last_triggered_at=NOW() WHERE id=?`,
      [msg.slice(0, 500), hook.id]
    ).catch(() => {});
    return { ok: false, status: 0, error: msg };
  } finally {
    clearTimeout(timer);
  }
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
