// backend/src/lib/executive-email.ts
// Spektr RMM — Relatório Executivo Mensal Automático por E-mail (ROI + Compliance + Patches + Impressoras + Help Desk)
import { db, sendMail } from './context';

export interface ExecutiveDigest {
  clientId: string;
  clientName: string;
  periodLabel: string;
  machines: { total: number; online: number; offline: number; availabilityPct: number };
  compliance: { avgScore: number; audited: number; antivirusPct: number; firewallPct: number; bitlockerPct: number };
  patches: { pendingWindows: number; pendingThirdParty: number };
  activity30d: { deploysSuccess: number; scriptsSuccess: number; rdpSessions: number; ticketsOpened: number; ticketsResolved: number };
  network: { total: number; online: number; offline: number; lowTonerPrinters: Array<{ name: string; ip: string; pct: number; supply: string }> };
  roi: { hoursSaved: number; hourlyRate: number; estimatedSavingsBRL: number };
}

function escapeHtml(s: string): string {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export async function collectExecutiveDigest(clientId: string, hourlyRate = 120): Promise<ExecutiveDigest> {
  const isAll = !clientId || clientId === 'default';
  const [clientRows]: any = await db.execute(`SELECT name FROM clients WHERE id=? LIMIT 1`, [clientId || 'default']).catch(() => [[]]);
  const clientName = clientRows?.[0]?.name || 'Empresa Monitorada';

  const [mRows]: any = await db.execute(
    `SELECT COUNT(*) AS total, SUM(status='online') AS online, SUM(status!='online') AS offline
     FROM machines WHERE deleted_at IS NULL AND status!='inactive' ${isAll ? '' : 'AND client_id=?'}`,
    isAll ? [] : [clientId]
  ).catch(() => [[{ total: 0, online: 0, offline: 0 }]]);
  const mTotal = Number(mRows?.[0]?.total ?? 0);
  const mOnline = Number(mRows?.[0]?.online ?? 0);
  const mOffline = Math.max(0, mTotal - mOnline);
  const availabilityPct = mTotal > 0 ? Math.round((mOnline / mTotal) * 100) : 100;

  const [cRows]: any = await db.execute(
    `SELECT sp.score, sp.antivirus_enabled, sp.antivirus_up_to_date, sp.bitlocker_enabled,
            sp.firewall_domain, sp.firewall_private, sp.firewall_public
     FROM machine_security_posture sp
     INNER JOIN machines m ON m.id = sp.machine_id
     WHERE m.deleted_at IS NULL AND m.status!='inactive' ${isAll ? '' : 'AND m.client_id=?'}`,
    isAll ? [] : [clientId]
  ).catch(() => [[]]);
  const audited = (cRows || []).length;
  const pctOf = (cnt: number) => (audited > 0 ? Math.round((cnt / audited) * 100) : 0);
  const avgScore = audited > 0 ? Math.round((cRows || []).reduce((a: number, r: any) => a + Number(r.score ?? 0), 0) / audited) : 0;
  const antivirusPct = pctOf((cRows || []).filter((r: any) => r.antivirus_enabled && r.antivirus_up_to_date).length);
  const firewallPct = pctOf((cRows || []).filter((r: any) => r.firewall_domain && r.firewall_private && r.firewall_public).length);
  const bitlockerPct = pctOf((cRows || []).filter((r: any) => r.bitlocker_enabled).length);

  const [kbRows]: any = await db.execute(
    `SELECT COUNT(*) AS cnt FROM machine_patches mp INNER JOIN machines m ON m.id=mp.machine_id
     WHERE m.deleted_at IS NULL AND m.status!='inactive' ${isAll ? '' : 'AND m.client_id=?'}`,
    isAll ? [] : [clientId]
  ).catch(() => [[{ cnt: 0 }]]);
  const [tpRows]: any = await db.execute(
    `SELECT COUNT(*) AS cnt FROM third_party_patches tp INNER JOIN machines m ON m.id=tp.machine_id
     WHERE m.deleted_at IS NULL AND m.status!='inactive' ${isAll ? '' : 'AND m.client_id=?'}`,
    isAll ? [] : [clientId]
  ).catch(() => [[{ cnt: 0 }]]);

  const [depRows]: any = await db.execute(
    `SELECT SUM(dt.status='success') AS ok FROM deploy_targets dt
     INNER JOIN machines m ON m.id=dt.machine_id
     WHERE dt.started_at >= NOW() - INTERVAL 30 DAY ${isAll ? '' : 'AND m.client_id=?'}`,
    isAll ? [] : [clientId]
  ).catch(() => [[{ ok: 0 }]]);
  const [scrRows]: any = await db.execute(
    `SELECT SUM(se.status='success') AS ok FROM script_executions se
     INNER JOIN machines m ON m.id=se.machine_id
     WHERE se.created_at >= NOW() - INTERVAL 30 DAY ${isAll ? '' : 'AND m.client_id=?'}`,
    isAll ? [] : [clientId]
  ).catch(() => [[{ ok: 0 }]]);
  const [rdpRows]: any = await db.execute(
    `SELECT COUNT(*) AS cnt FROM remote_sessions rs
     INNER JOIN machines m ON m.id=rs.machine_id
     WHERE rs.started_at >= NOW() - INTERVAL 30 DAY ${isAll ? '' : 'AND m.client_id=?'}`,
    isAll ? [] : [clientId]
  ).catch(() => [[{ cnt: 0 }]]);
  const [tktRows]: any = await db.execute(
    `SELECT COUNT(*) AS opened, SUM(status IN ('resolved','closed')) AS resolved
     FROM support_tickets
     WHERE created_at >= NOW() - INTERVAL 30 DAY ${isAll ? '' : 'AND client_id=?'}`,
    isAll ? [] : [clientId]
  ).catch(() => [[{ opened: 0, resolved: 0 }]]);

  const [netRows]: any = await db.execute(
    `SELECT name, ip_address, status, toner_json FROM network_devices ${isAll ? '' : 'WHERE client_id=?'}`,
    isAll ? [] : [clientId]
  ).catch(() => [[]]);
  const lowTonerPrinters: Array<{ name: string; ip: string; pct: number; supply: string }> = [];
  let netOnline = 0;
  let netOffline = 0;
  for (const d of netRows || []) {
    if (d.status === 'offline') netOffline++;
    else if (d.status === 'online' || d.status === 'warning') netOnline++;
    if (d.toner_json) {
      try {
        const list = JSON.parse(d.toner_json);
        for (const item of Array.isArray(list) ? list : []) {
          if (typeof item?.pct === 'number' && item.pct >= 0 && item.pct <= 20) {
            lowTonerPrinters.push({
              name: d.name,
              ip: d.ip_address,
              pct: item.pct,
              supply: item.name || 'Toner',
            });
          }
        }
      } catch {}
    }
  }

  const deploysSuccess = Number(depRows?.[0]?.ok ?? 0);
  const scriptsSuccess = Number(scrRows?.[0]?.ok ?? 0);
  const rdpSessions = Number(rdpRows?.[0]?.cnt ?? 0);
  const ticketsOpened = Number(tktRows?.[0]?.opened ?? 0);
  const ticketsResolved = Number(tktRows?.[0]?.resolved ?? 0);

  // Fórmula transparente de horas técnicas poupadas no mês:
  // 0.35h por máquina monitorada/inventariada + 0.5h por deploy + 0.25h por script + 0.4h por sessão remota
  const hoursSaved = Math.round((mTotal * 0.35 + deploysSuccess * 0.5 + scriptsSuccess * 0.25 + rdpSessions * 0.4) * 10) / 10;
  const estimatedSavingsBRL = Math.round(hoursSaved * hourlyRate);

  const now = new Date();
  const periodLabel = now.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });

  return {
    clientId: clientId || 'default',
    clientName,
    periodLabel: periodLabel.charAt(0).toUpperCase() + periodLabel.slice(1),
    machines: { total: mTotal, online: mOnline, offline: mOffline, availabilityPct },
    compliance: { avgScore, audited, antivirusPct, firewallPct, bitlockerPct },
    patches: { pendingWindows: Number(kbRows?.[0]?.cnt ?? 0), pendingThirdParty: Number(tpRows?.[0]?.cnt ?? 0) },
    activity30d: { deploysSuccess, scriptsSuccess, rdpSessions, ticketsOpened, ticketsResolved },
    network: { total: (netRows || []).length, online: netOnline, offline: netOffline, lowTonerPrinters },
    roi: { hoursSaved, hourlyRate, estimatedSavingsBRL },
  };
}

export function buildExecutiveEmailHtml(d: ExecutiveDigest, mspName = 'Spektr RMM'): string {
  const brl = d.roi.estimatedSavingsBRL.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  const scoreColor = d.compliance.avgScore >= 80 ? '#00965E' : d.compliance.avgScore >= 55 ? '#F59E0B' : '#DC2626';

  const tonerRows = d.network.lowTonerPrinters.length > 0
    ? d.network.lowTonerPrinters.slice(0, 10).map(p => `
      <tr>
        <td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;font-weight:600;color:#0f172a;">${escapeHtml(p.name)}</td>
        <td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;font-family:monospace;color:#475569;">${escapeHtml(p.ip)}</td>
        <td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;color:#334155;">${escapeHtml(p.supply)}</td>
        <td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;font-weight:700;color:${p.pct <= 15 ? '#DC2626' : '#D97706'};">${p.pct}%</td>
      </tr>`).join('')
    : '';

  return `
  <div style="font-family:'Segoe UI',Arial,sans-serif;background:#F2F5FF;padding:24px 12px;color:#0f172a;">
    <div style="max-width:660px;margin:0 auto;background:#ffffff;border-radius:16px;overflow:hidden;border:1px solid #dbe4ff;">
      <div style="background:#000928;padding:24px 28px;color:#ffffff;">
        <div style="font-size:12px;letter-spacing:1.2px;text-transform:uppercase;color:#00965E;font-weight:700;">⚡ ${escapeHtml(mspName)} · Relatório Executivo Mensal</div>
        <h1 style="margin:8px 0 4px;font-size:22px;color:#ffffff;">${escapeHtml(d.clientName)}</h1>
        <p style="margin:0;font-size:13px;color:#94a3b8;">Competência: ${escapeHtml(d.periodLabel)} · Gerado automaticamente pelo Spektr RMM</p>
      </div>

      <div style="padding:24px 28px;">
        <!-- ROI Banner -->
        <div style="background:#0E2E9B;border-radius:12px;padding:18px 20px;color:#ffffff;margin-bottom:20px;">
          <div style="font-size:11px;text-transform:uppercase;letter-spacing:0.8px;color:#bfdbfe;">Valor Entregue Estimado (Últimos 30 dias)</div>
          <div style="font-size:28px;font-weight:800;margin:4px 0;">${brl}</div>
          <div style="font-size:12px;color:#dbeafe;">${d.roi.hoursSaved}h técnicas economizadas em automação, monitoramento e suporte remoto (base R$ ${d.roi.hourlyRate}/h).</div>
        </div>

        <!-- KPIs -->
        <table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:separate;border-spacing:8px;margin:0 -8px 18px;">
          <tr>
            <td style="background:#F2F5FF;border-radius:10px;padding:14px;width:25%;text-align:center;">
              <div style="font-size:11px;color:#64748b;text-transform:uppercase;">Endpoints</div>
              <div style="font-size:22px;font-weight:800;color:#000928;margin-top:4px;">${d.machines.total}</div>
              <div style="font-size:11px;color:#00965E;">${d.machines.online} online (${d.machines.availabilityPct}%)</div>
            </td>
            <td style="background:#F2F5FF;border-radius:10px;padding:14px;width:25%;text-align:center;">
              <div style="font-size:11px;color:#64748b;text-transform:uppercase;">Compliance</div>
              <div style="font-size:22px;font-weight:800;color:${scoreColor};margin-top:4px;">${d.compliance.avgScore}/100</div>
              <div style="font-size:11px;color:#475569;">AV ${d.compliance.antivirusPct}% · FW ${d.compliance.firewallPct}%</div>
            </td>
            <td style="background:#F2F5FF;border-radius:10px;padding:14px;width:25%;text-align:center;">
              <div style="font-size:11px;color:#64748b;text-transform:uppercase;">Patches Pend.</div>
              <div style="font-size:22px;font-weight:800;color:#000928;margin-top:4px;">${d.patches.pendingWindows + d.patches.pendingThirdParty}</div>
              <div style="font-size:11px;color:#475569;">${d.patches.pendingWindows} Win · ${d.patches.pendingThirdParty} Apps</div>
            </td>
            <td style="background:#F2F5FF;border-radius:10px;padding:14px;width:25%;text-align:center;">
              <div style="font-size:11px;color:#64748b;text-transform:uppercase;">Chamados 30d</div>
              <div style="font-size:22px;font-weight:800;color:#000928;margin-top:4px;">${d.activity30d.ticketsResolved}/${d.activity30d.ticketsOpened}</div>
              <div style="font-size:11px;color:#00965E;">Resolvidos</div>
            </td>
          </tr>
        </table>

        <!-- Operações 30 dias -->
        <h3 style="font-size:14px;color:#000928;margin:18px 0 8px;">Resumo Operacional (30 dias)</h3>
        <ul style="margin:0 0 18px;padding-left:18px;font-size:13px;line-height:1.7;color:#334155;">
          <li><strong>Deploys executados com sucesso:</strong> ${d.activity30d.deploysSuccess}</li>
          <li><strong>Scripts automatizados concluídos:</strong> ${d.activity30d.scriptsSuccess}</li>
          <li><strong>Sessões de Acesso Remoto (auditoria LGPD):</strong> ${d.activity30d.rdpSessions}</li>
          <li><strong>Dispositivos de Rede &amp; Impressoras monitorados:</strong> ${d.network.total} (${d.network.online} online, ${d.network.offline} offline)</li>
          <li><strong>Criptografia BitLocker ativa:</strong> ${d.compliance.bitlockerPct}% dos endpoints auditados (${d.compliance.audited})</li>
        </ul>

        ${tonerRows ? `
        <h3 style="font-size:14px;color:#DC2626;margin:18px 0 8px;">⚠️ Alerta de Suprimentos de Impressoras (≤ 20%)</h3>
        <table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;font-size:12px;margin-bottom:18px;">
          <thead>
            <tr style="background:#f8fafc;text-align:left;color:#64748b;">
              <th style="padding:8px 10px;border-bottom:1px solid #cbd5e1;">Impressora</th>
              <th style="padding:8px 10px;border-bottom:1px solid #cbd5e1;">IP</th>
              <th style="padding:8px 10px;border-bottom:1px solid #cbd5e1;">Suprimento</th>
              <th style="padding:8px 10px;border-bottom:1px solid #cbd5e1;">Nível</th>
            </tr>
          </thead>
          <tbody>${tonerRows}</tbody>
        </table>` : ''}

        <div style="border-top:1px solid #e2e8f0;padding-top:14px;font-size:11px;color:#64748b;text-align:center;">
          Relatório gerado automaticamente pelo <strong>Spektr RMM</strong> · Auditoria LGPD SHA-256 ativa.
        </div>
      </div>
    </div>
  </div>`;
}

export async function sendExecutiveDigestNow(
  clientId: string,
  recipients: string[],
  opts?: { mspName?: string; hourlyRate?: number }
): Promise<{ ok: boolean; sent: boolean; digest: ExecutiveDigest; recipients: string[] }> {
  const cleanRecipients = recipients.map(e => e.trim()).filter(e => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e));
  const digest = await collectExecutiveDigest(clientId, opts?.hourlyRate ?? 120);
  if (cleanRecipients.length === 0) {
    return { ok: false, sent: false, digest, recipients: [] };
  }
  const html = buildExecutiveEmailHtml(digest, opts?.mspName || 'Spektr RMM');
  const subject = `📊 Relatório Executivo Mensal — ${digest.clientName} (${digest.periodLabel})`;
  const sent = await sendMail(cleanRecipients, subject, html);
  if (sent) {
    await db.execute(
      `UPDATE executive_report_schedules SET last_sent_at=NOW() WHERE client_id=?`,
      [clientId || 'default']
    ).catch(() => {});
  }
  return { ok: true, sent, digest, recipients: cleanRecipients };
}

export async function runMonthlyExecutiveReportsCron(logger?: { info: (m: string) => void; error: (m: string) => void }) {
  try {
    const today = new Date().getDate();
    const [rows]: any = await db.execute(
      `SELECT client_id, recipients, msp_name, hourly_rate, last_sent_at
       FROM executive_report_schedules
       WHERE enabled=1 AND day_of_month=?
         AND (last_sent_at IS NULL OR DATE_FORMAT(last_sent_at, '%Y-%m') != DATE_FORMAT(NOW(), '%Y-%m'))`,
      [today]
    );
    for (const r of rows || []) {
      const recips = String(r.recipients ?? '').split(/[,;\s]+/).filter(Boolean);
      if (recips.length === 0) continue;
      try {
        const res = await sendExecutiveDigestNow(r.client_id, recips, {
          mspName: r.msp_name || 'Spektr RMM',
          hourlyRate: Number(r.hourly_rate ?? 120),
        });
        logger?.info(`[EXEC_MAIL] Relatório mensal ${r.client_id}: sent=${res.sent} (${res.recipients.length} dest.)`);
      } catch (e) {
        logger?.error(`[EXEC_MAIL] Erro ao enviar relatório ${r.client_id}: ${e}`);
      }
    }
  } catch (e) {
    logger?.error(`[EXEC_MAIL] Erro no cron mensal: ${e}`);
  }
}
