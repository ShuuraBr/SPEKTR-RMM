// backend/src/lib/maintenance.ts
// Spektr RMM — Scheduled Maintenance Windows Engine (Patching & Hygiene fora do expediente)
import { createHash, randomUUID } from 'crypto';
import { db, dispatchOrQueueCommand, insertAudit } from './context';
import { tryWakeMachineSilently } from '../routes/network.routes';

export interface MaintenanceWindowRow {
  id: string;
  client_id: string;
  name: string;
  target_type: 'all' | 'group' | 'machine';
  target_value: string | null;
  days_of_week: string; // ex: "0" (Dom) ou "0,6" (Dom,Sáb)
  start_hour: number;
  start_minute: number;
  duration_minutes: number;
  action_type: 'winget_upgrade_all' | 'windows_update' | 'clean_temp' | 'reboot';
  allow_reboot: number;
  is_active: number;
  last_run_at: Date | string | null;
}

const CLEAN_TEMP_SCRIPT = `$ErrorActionPreference = 'SilentlyContinue'
$paths = @("$env:TEMP\\*", "C:\\Windows\\Temp\\*", "C:\\Windows\\SoftwareDistribution\\Download\\*")
foreach ($p in $paths) { Remove-Item -Path $p -Recurse -Force -ErrorAction SilentlyContinue }
Write-Output "[MAINTENANCE] Limpeza de arquivos temporários concluída em $(Get-Date -Format 's')"`;

async function resolveTargetMachines(win: MaintenanceWindowRow): Promise<Array<{ id: string; client_id: string | null; hostname: string }>> {
  const isGlobal = !win.client_id || win.client_id === 'default';
  if (win.target_type === 'machine' && win.target_value) {
    const [rows]: any = isGlobal
      ? await db.execute(
          `SELECT id, client_id, hostname FROM machines WHERE id=? AND status NOT IN ('inactive','archived')`,
          [win.target_value]
        )
      : await db.execute(
          `SELECT id, client_id, hostname FROM machines WHERE id=? AND client_id=? AND status NOT IN ('inactive','archived')`,
          [win.target_value, win.client_id]
        );
    return rows || [];
  }

  if (win.target_type === 'group' && win.target_value) {
    const [rows]: any = isGlobal
      ? await db.execute(
          `SELECT m.id, m.client_id, m.hostname FROM machines m
           INNER JOIN machine_group_members mgm ON mgm.machine_id = m.id
           WHERE mgm.group_id=? AND m.status NOT IN ('inactive','archived')`,
          [win.target_value]
        )
      : await db.execute(
          `SELECT m.id, m.client_id, m.hostname FROM machines m
           INNER JOIN machine_group_members mgm ON mgm.machine_id = m.id
           WHERE mgm.group_id=? AND m.client_id=? AND m.status NOT IN ('inactive','archived')`,
          [win.target_value, win.client_id]
        );
    return rows || [];
  }

  const [rows]: any = isGlobal
    ? await db.execute(`SELECT id, client_id, hostname FROM machines WHERE status NOT IN ('inactive','archived')`)
    : await db.execute(
        `SELECT id, client_id, hostname FROM machines WHERE client_id=? AND status NOT IN ('inactive','archived')`,
        [win.client_id]
      );
  return rows || [];
}

export async function executeMaintenanceWindow(
  win: MaintenanceWindowRow,
  logger?: { info: (m: string) => void; error: (m: string) => void },
  triggeredBy = 'scheduler'
): Promise<{ machines: number; delivered: number; queued: number }> {
  const targets = await resolveTargetMachines(win);
  let delivered = 0;
  let queued = 0;

  for (const m of targets) {
    try {
      let res: { delivered: boolean; queued: boolean } | null = null;
      if (win.action_type === 'winget_upgrade_all') {
        const [tpRows]: any = await db.execute(
          `SELECT package_id FROM machine_third_party_patches WHERE machine_id=?`,
          [m.id]
        ).catch(() => [[]]);
        const pkgIds: string[] = (tpRows || []).map((r: any) => r.package_id).filter(Boolean);
        res = await dispatchOrQueueCommand(
          m.id,
          m.client_id,
          'winget_upgrade',
          { job_id: `mw-${win.id.slice(0, 8)}-${Date.now()}`, package_ids: pkgIds },
          Math.max(2, Math.ceil((win.duration_minutes || 120) / 60))
        );
      } else if (win.action_type === 'windows_update') {
        const [kbRows]: any = await db.execute(
          `SELECT kb_number FROM machine_patches WHERE machine_id=?`,
          [m.id]
        ).catch(() => [[]]);
        const kbs: string[] = (kbRows || []).map((r: any) => r.kb_number).filter(Boolean);
        if (kbs.length === 0) continue;
        res = await dispatchOrQueueCommand(
          m.id,
          m.client_id,
          'install_patches',
          { job_id: `mw-${win.id.slice(0, 8)}-${Date.now()}`, kb_numbers: kbs },
          Math.max(2, Math.ceil((win.duration_minutes || 120) / 60))
        );
      } else if (win.action_type === 'clean_temp') {
        const hash = createHash('sha256').update(CLEAN_TEMP_SCRIPT).digest('hex');
        res = await dispatchOrQueueCommand(
          m.id,
          m.client_id,
          'run_script',
          { exec_id: randomUUID(), shell: 'powershell', content: CLEAN_TEMP_SCRIPT, content_hash: hash },
          4
        );
      } else if (win.action_type === 'reboot' && win.allow_reboot) {
        res = await dispatchOrQueueCommand(
          m.id,
          m.client_id,
          'reboot_machine',
          {},
          2
        );
      }

      if (res?.delivered) delivered++;
      else if (res?.queued) {
        queued++;
        // Best-effort WoL via agente vizinho para acordar máquina offline durante a janela de manutenção
        tryWakeMachineSilently(m.id, m.client_id).catch(() => {});
      }
    } catch (e) {
      logger?.error(`[MAINTENANCE] Falha ao despachar para ${m.hostname}: ${e}`);
    }
  }

  await db.execute(`UPDATE maintenance_windows SET last_run_at=NOW() WHERE id=?`, [win.id]).catch(() => {});
  await insertAudit({
    userId: triggeredBy,
    clientId: win.client_id || 'system',
    action: 'maintenance_window_run',
    resource: win.id,
    details: {
      name: win.name,
      action_type: win.action_type,
      machines: targets.length,
      delivered,
      queued,
    },
    ip: '127.0.0.1',
  }).catch(() => {});

  logger?.info(
    `[MAINTENANCE] Janela "${win.name}" (${win.action_type}) executada: ${targets.length} alvos (${delivered} online, ${queued} na fila offline)`
  );
  return { machines: targets.length, delivered, queued };
}

/**
 * Avaliado a cada minuto no fuso America/Sao_Paulo.
 * Executa janelas ativas cujo dia da semana, hora e minuto correspondem ao momento atual
 * e que não rodaram nos últimos 55 minutos.
 */
export async function checkMaintenanceWindows(logger?: { info: (m: string) => void; error: (m: string) => void }) {
  try {
    const nowStr = new Date().toLocaleString('en-US', { timeZone: 'America/Sao_Paulo' });
    const spNow = new Date(nowStr);
    const dow = spNow.getDay(); // 0=Dom .. 6=Sab
    const hour = spNow.getHours();
    const minute = spNow.getMinutes();

    const [rows]: any = await db.execute(
      `SELECT id, client_id, name, target_type, target_value, days_of_week,
              start_hour, start_minute, duration_minutes, action_type,
              allow_reboot, is_active, last_run_at
       FROM maintenance_windows
       WHERE is_active=1 AND start_hour=? AND start_minute=?`,
      [hour, minute]
    );
    if (!Array.isArray(rows) || rows.length === 0) return;

    for (const win of rows as MaintenanceWindowRow[]) {
      const days = String(win.days_of_week || '')
        .split(',')
        .map((d) => Number(d.trim()))
        .filter((n) => !Number.isNaN(n));
      if (!days.includes(dow)) continue;

      if (win.last_run_at) {
        const diffMs = Date.now() - new Date(win.last_run_at).getTime();
        if (diffMs < 55 * 60 * 1000) continue;
      }
      await executeMaintenanceWindow(win, logger, 'scheduler');
    }
  } catch (err) {
    logger?.error(`[MAINTENANCE] Erro no tick do agendador: ${err}`);
  }
}
