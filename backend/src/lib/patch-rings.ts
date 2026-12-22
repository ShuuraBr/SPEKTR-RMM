// backend/src/lib/patch-rings.ts
// Spektr RMM — Progressive Ring-Based Patch Rollout Engine (Canary -> Pilot -> Production)
import { randomUUID } from 'crypto';
import { db, dispatchOrQueueCommand, insertAudit } from './context';
import { emitWebhookEvent } from './webhooks';

export type PatchRingName = 'canary' | 'pilot' | 'production';
export const RING_ORDER: readonly PatchRingName[] = ['canary', 'pilot', 'production'] as const;

export interface RingStageStats {
  total: number;
  success: number;
  failed: number;
  pending: number;
}

export interface RingHealthDecision {
  decision: 'wait' | 'promote' | 'halt';
  failureRatePct: number;
  reason: string;
}

/**
 * Evaluates whether the current patch ring stage should wait, promote to the next ring,
 * or halt the rollout due to elevated failure rate.
 */
export function evaluateRingHealth(
  stats: RingStageStats,
  maxFailurePct = 10,
  stageStartedAtMs?: number,
  bakeMinutes = 60,
  nowMs = Date.now()
): RingHealthDecision {
  if (stats.total <= 0) {
    return { decision: 'promote', failureRatePct: 0, reason: 'Anel sem endpoints atribuídos (avanço automático)' };
  }

  const failureRatePct = Number(((stats.failed / stats.total) * 100).toFixed(2));
  if (failureRatePct > maxFailurePct) {
    return {
      decision: 'halt',
      failureRatePct,
      reason: `Taxa de falha ${failureRatePct}% excedeu o limite seguro (${maxFailurePct}%)`,
    };
  }

  if (stats.pending > 0) {
    return {
      decision: 'wait',
      failureRatePct,
      reason: `${stats.pending}/${stats.total} tarefas ainda pendentes no anel atual`,
    };
  }

  if (stageStartedAtMs && bakeMinutes > 0) {
    const elapsedMs = nowMs - stageStartedAtMs;
    const requiredMs = bakeMinutes * 60_000;
    if (elapsedMs < requiredMs) {
      const remainingMin = Math.ceil((requiredMs - elapsedMs) / 60_000);
      return {
        decision: 'wait',
        failureRatePct,
        reason: `Período de observação (bake) ativo — restam ~${remainingMin} min`,
      };
    }
  }

  return {
    decision: 'promote',
    failureRatePct,
    reason: `Anel aprovado (${stats.success}/${stats.total} sucesso, ${failureRatePct}% falha)`,
  };
}

/**
 * Partitions a list of machine IDs into Canary / Pilot / Production rings.
 * Explicit assignments take priority; unassigned machines follow deterministic % split.
 */
export function partitionMachinesIntoRings(
  machineIds: string[],
  explicitRings: Record<string, PatchRingName> = {},
  ratios: { canaryPct?: number; pilotPct?: number } = {}
): Record<PatchRingName, string[]> {
  const result: Record<PatchRingName, string[]> = { canary: [], pilot: [], production: [] };
  const unassigned: string[] = [];

  for (const id of machineIds) {
    const assigned = explicitRings[id];
    if (assigned && RING_ORDER.includes(assigned)) {
      result[assigned].push(id);
    } else {
      unassigned.push(id);
    }
  }

  if (unassigned.length === 0) return result;

  const canaryPct = Math.max(0, Math.min(ratios.canaryPct ?? 10, 50));
  const pilotPct = Math.max(0, Math.min(ratios.pilotPct ?? 25, 70));

  const canaryTarget = unassigned.length >= 3 ? Math.max(1, Math.round((unassigned.length * canaryPct) / 100)) : 0;
  const pilotTarget = unassigned.length >= 2 ? Math.max(1, Math.round((unassigned.length * pilotPct) / 100)) : 0;

  let idx = 0;
  for (; idx < canaryTarget && idx < unassigned.length; idx++) {
    result.canary.push(unassigned[idx]);
  }
  for (; idx < canaryTarget + pilotTarget && idx < unassigned.length; idx++) {
    result.pilot.push(unassigned[idx]);
  }
  for (; idx < unassigned.length; idx++) {
    result.production.push(unassigned[idx]);
  }

  return result;
}

export function nextRing(current: PatchRingName): PatchRingName | null {
  const idx = RING_ORDER.indexOf(current);
  if (idx < 0 || idx >= RING_ORDER.length - 1) return null;
  return RING_ORDER[idx + 1];
}

export async function dispatchRingStage(params: {
  rolloutId: string;
  clientId: string | null;
  name: string;
  ring: PatchRingName;
  patchKind: 'windows' | 'third_party';
  machineIds: string[];
  targets: string[]; // kb_numbers or package_ids
}): Promise<{ jobId: string; delivered: number; queued: number }> {
  const jobId = randomUUID();
  await db.execute(
    `INSERT INTO patch_jobs (id, client_id, name, machine_ids, kb_numbers) VALUES (?, ?, ?, ?, ?)`,
    [
      jobId,
      params.clientId,
      `[${params.ring.toUpperCase()}] ${params.name}`,
      JSON.stringify(params.machineIds),
      JSON.stringify(params.targets),
    ]
  );

  let delivered = 0;
  let queued = 0;
  for (const machineId of params.machineIds) {
    if (params.patchKind === 'windows') {
      for (const kb of params.targets) {
        await db.execute(
          `INSERT INTO patch_results (id, job_id, machine_id, kb_number) VALUES (?, ?, ?, ?)`,
          [randomUUID(), jobId, machineId, kb]
        );
      }
      const res = await dispatchOrQueueCommand(machineId, params.clientId, 'install_patches', {
        job_id: jobId,
        kb_numbers: params.targets,
      });
      if (res.delivered) delivered++;
      else if (res.queued) queued++;
    } else {
      for (const pkg of params.targets) {
        await db.execute(
          `INSERT INTO third_party_patch_results (id, job_id, machine_id, package_id) VALUES (?, ?, ?, ?)`,
          [randomUUID(), jobId, machineId, pkg]
        );
      }
      const res = await dispatchOrQueueCommand(machineId, params.clientId, 'winget_upgrade', {
        job_id: jobId,
        package_ids: params.targets,
      });
      if (res.delivered) delivered++;
      else if (res.queued) queued++;
    }
  }

  return { jobId, delivered, queued };
}

/**
 * Background tick (every 5 min): checks active ring rollouts and promotes or halts automatically.
 */
export async function advanceEligibleRingRollouts(log?: { info: (m: string) => void; warn: (m: string) => void }): Promise<void> {
  try {
    const [rollouts] = await db.execute(
      `SELECT id, client_id, name, patch_kind, targets_json, rings_json, current_ring,
              current_job_id, max_failure_pct, bake_minutes, stage_started_at
       FROM patch_ring_rollouts
       WHERE status = 'running'`
    ) as any;

    if (!rollouts?.length) return;

    for (const r of rollouts) {
      try {
        const table = r.patch_kind === 'third_party' ? 'third_party_patch_results' : 'patch_results';
        const [aggRows] = await db.execute(
          `SELECT COUNT(*) as total,
                  COALESCE(SUM(CASE WHEN status='success' THEN 1 ELSE 0 END), 0) as success,
                  COALESCE(SUM(CASE WHEN status='error' THEN 1 ELSE 0 END), 0) as failed,
                  COALESCE(SUM(CASE WHEN status='pending' THEN 1 ELSE 0 END), 0) as pending
           FROM ${table}
           WHERE job_id=?`,
          [r.current_job_id]
        ) as any;

        const agg = aggRows?.[0] ?? { total: 0, success: 0, failed: 0, pending: 0 };
        const stats: RingStageStats = {
          total: Number(agg.total ?? 0),
          success: Number(agg.success ?? 0),
          failed: Number(agg.failed ?? 0),
          pending: Number(agg.pending ?? 0),
        };
        const stageStartMs = r.stage_started_at ? new Date(r.stage_started_at).getTime() : undefined;
        const evalRes = evaluateRingHealth(stats, Number(r.max_failure_pct ?? 10), stageStartMs, Number(r.bake_minutes ?? 60));

        if (evalRes.decision === 'wait') continue;

        if (evalRes.decision === 'halt') {
          await db.execute(
            `UPDATE patch_ring_rollouts SET status='halted', halt_reason=?, updated_at=NOW() WHERE id=?`,
            [evalRes.reason, r.id]
          );
          log?.warn(`[PATCH-RINGS] Rollout ${r.id} (${r.name}) HALTED in ${r.current_ring}: ${evalRes.reason}`);
          await emitWebhookEvent({
            clientId: r.client_id,
            event: 'resilience_event',
            severity: 'critical',
            title: `🛑 Rollout de Patch Pausado (${r.current_ring.toUpperCase()}): ${r.name}`,
            message: `${evalRes.reason}. Próximos anéis foram bloqueados automaticamente para proteger a produção.`,
            metadata: { rollout_id: r.id, ring: r.current_ring, failure_rate_pct: evalRes.failureRatePct },
          });
          continue;
        }

        // Promote to next ring or finish rollout
        const rings = typeof r.rings_json === 'string' ? JSON.parse(r.rings_json) : r.rings_json;
        const targets = typeof r.targets_json === 'string' ? JSON.parse(r.targets_json) : r.targets_json;
        let nextStage = nextRing(r.current_ring as PatchRingName);

        while (nextStage && (!Array.isArray(rings[nextStage]) || rings[nextStage].length === 0)) {
          nextStage = nextRing(nextStage);
        }

        if (!nextStage) {
          await db.execute(
            `UPDATE patch_ring_rollouts SET status='completed', completed_at=NOW(), updated_at=NOW() WHERE id=?`,
            [r.id]
          );
          log?.info(`[PATCH-RINGS] Rollout ${r.id} (${r.name}) completed across all rings.`);
          continue;
        }

        const dispatched = await dispatchRingStage({
          rolloutId: r.id,
          clientId: r.client_id,
          name: r.name,
          ring: nextStage,
          patchKind: r.patch_kind,
          machineIds: rings[nextStage],
          targets,
        });

        await db.execute(
          `UPDATE patch_ring_rollouts
           SET current_ring=?, current_job_id=?, stage_started_at=NOW(), updated_at=NOW()
           WHERE id=?`,
          [nextStage, dispatched.jobId, r.id]
        );

        await insertAudit({
          userId: 'system',
          clientId: r.client_id ?? 'system',
          action: 'patch_ring_promoted',
          resource: r.id,
          details: { from: r.current_ring, to: nextStage, job_id: dispatched.jobId, machines: rings[nextStage].length },
          ip: '127.0.0.1',
        }).catch(() => {});

        log?.info(`[PATCH-RINGS] Rollout ${r.id} promoted ${r.current_ring} -> ${nextStage} (${rings[nextStage].length} machines)`);
      } catch (err: any) {
        log?.warn(`[PATCH-RINGS] Error evaluating rollout ${r.id}: ${err?.message || err}`);
      }
    }
  } catch (err: any) {
    log?.warn(`[PATCH-RINGS] Tick error: ${err?.message || err}`);
  }
}
