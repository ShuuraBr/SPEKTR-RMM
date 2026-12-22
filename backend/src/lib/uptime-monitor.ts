// backend/src/lib/uptime-monitor.ts
// Spektr RMM — Proactive Continuous Uptime Alerting (> 14 days / 336h default)

export const DEFAULT_UPTIME_ALERT_HOURS = 14 * 24; // 336 hours (14 days)
export const UPTIME_COOLDOWN_MS = 24 * 60 * 60 * 1000; // 24h per machine

export interface UptimeCandidate {
  id: string;
  hostname: string;
  client_id: string | null;
  contact_email?: string | null;
  uptime_hours: number;
}

export function formatUptimeDays(hours: number): string {
  const safeHours = Math.max(0, Number(hours) || 0);
  const days = (safeHours / 24).toFixed(1).replace('.', ',');
  return `${days} dias (${Math.round(safeHours)}h)`;
}

export function selectAlertableMachines(
  rows: UptimeCandidate[],
  thresholdHours: number,
  lastAlertedMap: Map<string, number>,
  nowMs = Date.now(),
  cooldownMs = UPTIME_COOLDOWN_MS
): Map<string, UptimeCandidate[]> {
  const byClient = new Map<string, UptimeCandidate[]>();

  for (const row of rows) {
    const hrs = Number(row.uptime_hours ?? 0);
    if (!Number.isFinite(hrs) || hrs < thresholdHours) continue;

    const prev = lastAlertedMap.get(row.id) ?? 0;
    if (prev > 0 && nowMs - prev < cooldownMs) continue;

    const cid = row.client_id ?? 'default';
    const list = byClient.get(cid) ?? [];
    list.push({ ...row, uptime_hours: hrs });
    byClient.set(cid, list);
  }

  for (const list of byClient.values()) {
    list.sort((a, b) => b.uptime_hours - a.uptime_hours);
  }

  return byClient;
}

const alertedAtByMachine = new Map<string, number>();

export async function checkHighUptimeAlerts(logger?: { info: (m: string) => void; error: (m: string) => void }): Promise<number> {
  const thresholdHours = Number(process.env.UPTIME_ALERT_HOURS ?? DEFAULT_UPTIME_ALERT_HOURS);
  const [{ db, sendMail, alertEmailHtml, insertAudit }, { emitWebhookEvent }] = await Promise.all([
    import('./context'),
    import('./webhooks'),
  ]);

  try {
    const [rows] = await db.execute(
      `SELECT m.id, m.hostname, m.client_id, m.uptime_hours, c.contact_email
       FROM machines m
       LEFT JOIN clients c ON c.id = m.client_id
       WHERE m.deleted_at IS NULL
         AND m.status = 'online'
         AND m.uptime_hours IS NOT NULL
         AND m.uptime_hours >= ?`,
      [thresholdHours]
    ) as any;

    const candidates: UptimeCandidate[] = Array.isArray(rows) ? rows : [];
    const nowMs = Date.now();
    const grouped = selectAlertableMachines(candidates, thresholdHours, alertedAtByMachine, nowMs);
    if (grouped.size === 0) return 0;

    let alertedCount = 0;
    for (const [clientId, list] of grouped.entries()) {
      const contactEmail = list.find((m) => m.contact_email)?.contact_email ?? null;
      const summaryLines = list.slice(0, 15).map(
        (m) => `• <strong>${m.hostname}</strong>: ${formatUptimeDays(m.uptime_hours)} sem reinicialização`
      );
      if (list.length > 15) {
        summaryLines.push(`… e mais ${list.length - 15} máquina(s).`);
      }

      if (contactEmail) {
        await sendMail(
          contactEmail,
          `⏱️ Alerta Preventivo: ${list.length} máquina(s) com uptime > ${Math.round(thresholdHours / 24)} dias`,
          alertEmailHtml(
            `Manutenção Preventiva — Uptime Elevado (> ${Math.round(thresholdHours / 24)} dias)`,
            [
              'As estações abaixo ultrapassaram o limite recomendado de tempo contínuo ligado. Recomenda-se agendar reinicialização preventiva em uma Janela de Manutenção:',
              ...summaryLines,
            ],
            '#f59e0b'
          )
        ).catch(() => {});
      }

      await emitWebhookEvent({
        clientId,
        event: 'resilience_event',
        severity: 'warning',
        title: `⏱️ Uptime > ${Math.round(thresholdHours / 24)} dias (${list.length} máquina(s))`,
        message: list.slice(0, 5).map((m) => `${m.hostname}: ${formatUptimeDays(m.uptime_hours)}`).join(' | '),
        machineId: list[0].id,
        hostname: list[0].hostname,
        metadata: { count: list.length, threshold_hours: thresholdHours },
      }).catch(() => {});

      await insertAudit({
        userId: 'system',
        clientId,
        action: 'uptime_threshold_alert',
        resource: list[0].id,
        details: { threshold_hours: thresholdHours, machines: list.map((m) => ({ id: m.id, hostname: m.hostname, uptime_hours: m.uptime_hours })) },
        ip: '127.0.0.1',
      }).catch(() => {});

      for (const m of list) {
        alertedAtByMachine.set(m.id, nowMs);
        alertedCount++;
      }
    }

    logger?.info(`[UPTIME_MONITOR] Alertadas ${alertedCount} máquina(s) com uptime >= ${thresholdHours}h`);
    return alertedCount;
  } catch (err) {
    logger?.error(`[UPTIME_MONITOR] Falha na verificação diária de uptime: ${err}`);
    return 0;
  }
}
