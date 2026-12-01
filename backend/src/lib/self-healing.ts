// backend/src/lib/self-healing.ts
// Spektr RMM — Autonomous Conditional Self-Healing Engine
import { randomUUID, createHash } from 'crypto';
import { db, dispatchOrQueueCommand } from './context';
import { emitWebhookEvent } from './webhooks';

interface SelfHealingRule {
  id: string;
  client_id: string | null;
  name: string;
  metric: 'cpu_pct' | 'ram_pct' | 'disk_pct';
  threshold: number;
  action_type: 'clean_temp' | 'restart_service' | 'run_script';
  action_target: string | null;
  target_machine_id: string | null;
  cooldown_minutes: number;
  notify_on_trigger: number;
  enabled: number;
}

const CLEAN_TEMP_POWERSHELL = `
$before = (Get-PSDrive C -ErrorAction SilentlyContinue).Free
$targets = @("$env:TEMP", "C:\\Windows\\Temp", "C:\\Windows\\SoftwareDistribution\\Download")
foreach ($dir in $targets) {
  if (Test-Path $dir) {
    Get-ChildItem -Path $dir -Recurse -Force -ErrorAction SilentlyContinue |
      Where-Object { -not $_.PSIsContainer -and $_.LastWriteTime -lt (Get-Date).AddDays(-2) } |
      Remove-Item -Force -ErrorAction SilentlyContinue
  }
}
$after = (Get-PSDrive C -ErrorAction SilentlyContinue).Free
$freedMB = [math]::Round(($after - $before) / 1MB, 1)
Write-Output "[SPEKTR SELF-HEALING] Limpeza concluida. Espaco liberado: \${freedMB} MB"
`.trim();

// Cache leve em memória (60s) para avaliar telemetria com latência zero
let cachedRules: SelfHealingRule[] = [];
let rulesLoadedAt = 0;
const cooldownMap = new Map<string, number>(); // `${ruleId}:${machineId}` -> timestamp ms

export function invalidateSelfHealingCache() {
  rulesLoadedAt = 0;
}

async function getActiveRules(): Promise<SelfHealingRule[]> {
  const now = Date.now();
  if (now - rulesLoadedAt < 60_000 && rulesLoadedAt > 0) {
    return cachedRules;
  }
  try {
    const [rows] = await db.execute(
      `SELECT id, client_id, name, metric, threshold, action_type, action_target, target_machine_id, cooldown_minutes, notify_on_trigger, enabled
       FROM self_healing_rules
       WHERE enabled = 1`
    ) as any;
    cachedRules = Array.isArray(rows) ? rows : [];
    rulesLoadedAt = now;
  } catch {
    // Tabela pode ainda estar sendo alinhada no startup
  }
  return cachedRules;
}

function extractMaxDiskPct(diskUsageRaw: any): number {
  if (!diskUsageRaw) return 0;
  try {
    const obj = typeof diskUsageRaw === 'string' ? JSON.parse(diskUsageRaw) : diskUsageRaw;
    if (Array.isArray(obj)) {
      return obj.reduce((max, item) => Math.max(max, Number(item?.used_pct ?? item?.pct ?? 0)), 0);
    }
    if (typeof obj === 'object') {
      return Object.values(obj).reduce((max: number, v: any) => Math.max(max, Number(v ?? 0)), 0);
    }
  } catch {}
  return 0;
}

/**
 * Avalia telemetria recém-chegada contra regras ativas de auto-remediação.
 * Totalmente assíncrono e com cooldown por (regra, máquina) para evitar loops.
 */
export async function evaluateSelfHealing(machineId: string, tel: any): Promise<void> {
  const rules = await getActiveRules();
  if (!rules.length) return;

  const cpuPct = Number(tel?.cpu_usage_pct ?? 0);
  const ramPct = Number(tel?.ram_usage_pct ?? 0);
  const diskPct = extractMaxDiskPct(tel?.disk_usage_pct);

  // Buscar client_id e hostname somente se alguma regra disparar potencialmente
  const potential = rules.filter(r => {
    if (r.target_machine_id && r.target_machine_id !== machineId) return false;
    const val = r.metric === 'cpu_pct' ? cpuPct : r.metric === 'ram_pct' ? ramPct : diskPct;
    return val >= Number(r.threshold);
  });

  if (!potential.length) return;

  const [mRows] = await db.execute(
    `SELECT client_id, hostname FROM machines WHERE id=? LIMIT 1`,
    [machineId]
  ) as any;
  const machine = mRows?.[0];
  if (!machine) return;

  const now = Date.now();
  for (const rule of potential) {
    if (rule.client_id && rule.client_id !== machine.client_id) continue;

    const cdKey = `${rule.id}:${machineId}`;
    const lastRun = cooldownMap.get(cdKey) ?? 0;
    const cooldownMs = Math.max(5, Number(rule.cooldown_minutes ?? 30)) * 60_000;
    if (now - lastRun < cooldownMs) continue;

    cooldownMap.set(cdKey, now);

    const metricVal = rule.metric === 'cpu_pct' ? cpuPct : rule.metric === 'ram_pct' ? ramPct : diskPct;
    let actionLabel: string = rule.action_type;
    let details = '';

    try {
      if (rule.action_type === 'clean_temp') {
        const execId = randomUUID();
        const contentHash = createHash('sha256').update(CLEAN_TEMP_POWERSHELL).digest('hex');
        await dispatchOrQueueCommand(machineId, machine.client_id, 'run_script', {
          exec_id: execId,
          shell: 'powershell',
          content: CLEAN_TEMP_POWERSHELL,
          content_hash: contentHash,
        }, 4);
        actionLabel = 'clean_temp';
        details = 'Script automático de limpeza de Temp/WindowsUpdate disparado';
      } else if (rule.action_type === 'restart_service' && rule.action_target) {
        await dispatchOrQueueCommand(machineId, machine.client_id, 'restart_service', {
          service_name: rule.action_target.trim(),
        }, 4);
        actionLabel = `restart_service:${rule.action_target.trim()}`;
        details = `Reinício automático do serviço ${rule.action_target.trim()} disparado`;
      } else if (rule.action_type === 'run_script' && rule.action_target) {
        const [sRows] = await db.execute(
          `SELECT id, name, shell, content FROM scripts WHERE id=? AND (client_id IS NULL OR client_id=?) LIMIT 1`,
          [rule.action_target.trim(), machine.client_id]
        ) as any;
        const script = sRows?.[0];
        if (!script) {
          details = `Script ${rule.action_target} não encontrado`;
        } else {
          const execId = randomUUID();
          const contentHash = createHash('sha256').update(script.content).digest('hex');
          const integrityHash = createHash('sha256')
            .update(`${execId}|${script.id}|${machineId}|${contentHash}|${new Date().toISOString()}`)
            .digest('hex');
          await db.execute(
            `INSERT INTO script_executions (id, script_id, machine_id, integrity_hash, status) VALUES (?,?,?,?,'pending')`,
            [execId, script.id, machineId, integrityHash]
          ).catch(() => {});
          await dispatchOrQueueCommand(machineId, machine.client_id, 'run_script', {
            exec_id: execId,
            shell: script.shell || 'powershell',
            content: script.content,
            content_hash: contentHash,
          }, 4);
          actionLabel = `run_script:${script.name}`;
          details = `Script "${script.name}" disparado automaticamente`;
        }
      }

      await db.execute(
        `INSERT INTO self_healing_logs (id, rule_id, client_id, machine_id, metric, metric_value, action_dispatched, status, details)
         VALUES (?,?,?,?,?,?,?,'triggered',?)`,
        [randomUUID(), rule.id, machine.client_id, machineId, rule.metric, metricVal, actionLabel.slice(0, 80), details]
      ).catch(() => {});

      await db.execute(`UPDATE self_healing_rules SET last_triggered_at=NOW() WHERE id=?`, [rule.id]).catch(() => {});

      if (rule.notify_on_trigger) {
        const metricLabel = rule.metric === 'cpu_pct' ? 'CPU' : rule.metric === 'ram_pct' ? 'RAM' : 'Disco';
        emitWebhookEvent({
          clientId: machine.client_id,
          event: 'self_healing',
          severity: 'warning',
          title: `Auto-Remediação Acionada: ${rule.name}`,
          message: `${metricLabel} atingiu ${metricVal.toFixed(1)}% (limite ${rule.threshold}%). Ação executada: ${details}`,
          machineId,
          hostname: machine.hostname,
          metadata: { rule_id: rule.id, metric: rule.metric, value: metricVal, action: actionLabel },
        }).catch(() => {});
      }
    } catch (err: any) {
      await db.execute(
        `INSERT INTO self_healing_logs (id, rule_id, client_id, machine_id, metric, metric_value, action_dispatched, status, details)
         VALUES (?,?,?,?,?,?,?,'error',?)`,
        [randomUUID(), rule.id, machine.client_id, machineId, rule.metric, metricVal, actionLabel.slice(0, 80), String(err?.message || err)]
      ).catch(() => {});
    }
  }
}
