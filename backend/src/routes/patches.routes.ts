// backend/src/routes/patches.routes.ts
// Spektr RMM — Windows Patch Management & 3rd-Party Winget Patching
import { FastifyPluginAsync } from 'fastify';
import { randomUUID } from 'crypto';
import {
  db, requireAuth, validate,
  PatchJobCreateSchema, ThirdPartyScanSchema, ThirdPartyUpgradeSchema,
  PatchRingAssignSchema, PatchRingRolloutCreateSchema,
  dispatchOrQueueCommand,
} from '../lib/context';
import {
  partitionMachinesIntoRings, dispatchRingStage, nextRing,
  RING_ORDER, type PatchRingName,
} from '../lib/patch-rings';

export const patchesRoutes: FastifyPluginAsync = async (app) => {
  app.get('/api/patches', { preHandler: requireAuth }, async (req: any) => {
    const cid = req.user.role === 'superadmin' ? null : req.user.client_id;
    const { machine_id } = req.query as any;
    let q = `SELECT p.*,m.hostname FROM patch_inventory p INNER JOIN machines m ON m.id=p.machine_id WHERE m.deleted_at IS NULL`;
    const p: any[] = [];
    if (cid) {
      q += ' AND m.client_id=?';
      p.push(cid);
    }
    if (machine_id) {
      q += ' AND p.machine_id=?';
      p.push(machine_id);
    }
    q += " ORDER BY FIELD(p.severity,'Critical','Important','Moderate','Low','Unspecified'),p.detected_at DESC";
    const [r] = await db.execute(q, p) as any;
    return r;
  });

  app.get('/api/patches/summary', { preHandler: requireAuth }, async (req: any) => {
    const cid = req.user.role === 'superadmin' ? null : req.user.client_id;
    const [r] = await db.execute(
      `SELECT m.id,m.hostname,m.status,
              COUNT(DISTINCT p.id) as total_patches,
              SUM(CASE WHEN p.severity='Critical' THEN 1 ELSE 0 END) as critical,
              SUM(CASE WHEN p.severity='Important' THEN 1 ELSE 0 END) as important,
              SUM(CASE WHEN p.severity='Moderate' THEN 1 ELSE 0 END) as moderate,
              SUM(CASE WHEN p.severity='Low' THEN 1 ELSE 0 END) as low,
              (SELECT COUNT(*) FROM third_party_patches tp WHERE tp.machine_id = m.id) as third_party_count
       FROM machines m
       LEFT JOIN patch_inventory p ON p.machine_id=m.id
       WHERE m.deleted_at IS NULL AND m.status!='inactive' ${cid ? 'AND m.client_id=?' : ''}
       GROUP BY m.id,m.hostname,m.status
       ORDER BY critical DESC,important DESC,third_party_count DESC,m.hostname`,
      cid ? [cid] : []
    ) as any;
    return r;
  });

  app.post('/api/patches/jobs', { preHandler: requireAuth }, async (req: any, reply) => {
    const v = validate(PatchJobCreateSchema, req.body);
    if ('error' in v) return reply.status(400).send({ error: v.error });
    const { name, machine_ids, kb_numbers } = v.data;
    const cid = req.user.role === 'superadmin' ? null : req.user.client_id;
    if (cid && machine_ids.length) {
      const [owned] = await db.query(
        `SELECT id FROM machines WHERE id IN (?) AND client_id = ?`,
        [machine_ids, cid]
      ) as any;
      const ownedIds = new Set((owned ?? []).map((m: any) => m.id));
      const unauthorized = machine_ids.filter((id: string) => !ownedIds.has(id));
      if (unauthorized.length > 0) {
        return reply.status(403).send({ error: 'Uma ou mais máquinas selecionadas não pertencem à sua organização' });
      }
    }
    const jobId = randomUUID();
    await db.execute(
      `INSERT INTO patch_jobs (id,client_id,name,machine_ids,kb_numbers) VALUES (?,?,?,?,?)`,
      [jobId, cid, name, JSON.stringify(machine_ids), JSON.stringify(kb_numbers)]
    );
    let deliveredCount = 0;
    let queuedCount = 0;
    for (const machineId of machine_ids) {
      for (const kb of kb_numbers) {
        await db.execute(
          `INSERT INTO patch_results (id,job_id,machine_id,kb_number) VALUES (?,?,?,?)`,
          [randomUUID(), jobId, machineId, kb]
        );
      }
      const res = await dispatchOrQueueCommand(machineId, cid, 'install_patches', {
        job_id: jobId,
        kb_numbers,
      });
      if (res.delivered) deliveredCount++;
      else if (res.queued) queuedCount++;
    }
    return { job_id: jobId, delivered_count: deliveredCount, queued_count: queuedCount };
  });

  app.get('/api/patches/jobs', { preHandler: requireAuth }, async (req: any) => {
    const cid = req.user.role === 'superadmin' ? null : req.user.client_id;
    const [r] = await db.execute(
      `SELECT j.*,
              (COUNT(DISTINCT r.id) + COUNT(DISTINCT tpr.id)) as total,
              (COALESCE(SUM(CASE WHEN r.status='success' THEN 1 ELSE 0 END), 0) + COALESCE(SUM(CASE WHEN tpr.status='success' THEN 1 ELSE 0 END), 0)) as success,
              (COALESCE(SUM(CASE WHEN r.status='error' THEN 1 ELSE 0 END), 0) + COALESCE(SUM(CASE WHEN tpr.status='error' THEN 1 ELSE 0 END), 0)) as errors,
              (COALESCE(SUM(CASE WHEN r.status='pending' THEN 1 ELSE 0 END), 0) + COALESCE(SUM(CASE WHEN tpr.status='pending' THEN 1 ELSE 0 END), 0)) as pending,
              COALESCE(SUM(CASE WHEN r.reboot_required=1 THEN 1 ELSE 0 END), 0) as reboot_required
       FROM patch_jobs j
       LEFT JOIN patch_results r ON r.job_id=j.id
       LEFT JOIN third_party_patch_results tpr ON tpr.job_id=j.id
       ${cid ? 'WHERE j.client_id=?' : ''}
       GROUP BY j.id
       ORDER BY j.created_at DESC LIMIT 50`,
      cid ? [cid] : []
    ) as any;
    return r;
  });

  app.get('/api/patches/jobs/:jobId', { preHandler: requireAuth }, async (req: any) => {
    const cid = req.user.role === 'superadmin' ? null : req.user.client_id;
    const [winRows] = await db.execute(
      `SELECT r.id, r.machine_id, m.hostname, r.kb_number, r.status, r.output, r.exit_code, r.reboot_required, r.installed_at
       FROM patch_results r
       INNER JOIN patch_jobs j ON j.id=r.job_id
       LEFT JOIN machines m ON m.id=r.machine_id
       WHERE r.job_id=? ${cid ? 'AND j.client_id=?' : ''}
       ORDER BY m.hostname, r.kb_number`,
      cid ? [req.params.jobId, cid] : [req.params.jobId]
    ) as any;
    if (winRows?.length) return winRows;
    const [tpRows] = await db.execute(
      `SELECT tpr.id, tpr.machine_id, m.hostname, tpr.package_id as kb_number, tpr.status, tpr.output, tpr.exit_code, 0 as reboot_required, tpr.updated_at as installed_at
       FROM third_party_patch_results tpr
       INNER JOIN patch_jobs j ON j.id=tpr.job_id
       LEFT JOIN machines m ON m.id=tpr.machine_id
       WHERE tpr.job_id=? ${cid ? 'AND j.client_id=?' : ''}
       ORDER BY m.hostname, tpr.package_id`,
      cid ? [req.params.jobId, cid] : [req.params.jobId]
    ) as any;
    return tpRows;
  });

  // ── 3rd-Party Apps Patch Management (Winget) ────────────────
  app.get('/api/patches/third-party', { preHandler: requireAuth }, async (req: any) => {
    const cid = req.user.role === 'superadmin' ? null : req.user.client_id;
    const { machine_id } = req.query as any;
    let q = `SELECT tp.*, m.hostname, m.status as machine_status
             FROM third_party_patches tp
             INNER JOIN machines m ON m.id = tp.machine_id
             WHERE m.deleted_at IS NULL`;
    const p: any[] = [];
    if (cid) {
      q += ' AND m.client_id=?';
      p.push(cid);
    }
    if (machine_id) {
      q += ' AND tp.machine_id=?';
      p.push(machine_id);
    }
    q += ' ORDER BY m.hostname ASC, tp.name ASC';
    const [r] = await db.execute(q, p) as any;
    return r;
  });

  app.post('/api/patches/third-party/scan', { preHandler: requireAuth }, async (req: any, reply) => {
    const v = validate(ThirdPartyScanSchema, req.body);
    if ('error' in v) return reply.status(400).send({ error: v.error });
    const { machine_ids } = v.data;
    const cid = req.user.role === 'superadmin' ? null : req.user.client_id;
    if (cid && machine_ids.length) {
      const [owned] = await db.query(
        `SELECT id FROM machines WHERE id IN (?) AND client_id = ?`,
        [machine_ids, cid]
      ) as any;
      const ownedIds = new Set((owned ?? []).map((m: any) => m.id));
      const unauthorized = machine_ids.filter((id: string) => !ownedIds.has(id));
      if (unauthorized.length > 0) {
        return reply.status(403).send({ error: 'Uma ou mais máquinas selecionadas não pertencem à sua organização' });
      }
    }
    let deliveredCount = 0;
    let queuedCount = 0;
    for (const machineId of machine_ids) {
      const res = await dispatchOrQueueCommand(machineId, cid, 'scan_third_party_patches', {
        requested_by: req.user.id,
      }, 24);
      if (res.delivered) deliveredCount++;
      else if (res.queued) queuedCount++;
    }
    return { ok: true, delivered_count: deliveredCount, queued_count: queuedCount };
  });

  app.post('/api/patches/third-party/upgrade', { preHandler: requireAuth }, async (req: any, reply) => {
    const v = validate(ThirdPartyUpgradeSchema, req.body);
    if ('error' in v) return reply.status(400).send({ error: v.error });
    const { name, machine_ids, package_ids } = v.data;
    const cid = req.user.role === 'superadmin' ? null : req.user.client_id;
    if (cid && machine_ids.length) {
      const [owned] = await db.query(
        `SELECT id FROM machines WHERE id IN (?) AND client_id = ?`,
        [machine_ids, cid]
      ) as any;
      const ownedIds = new Set((owned ?? []).map((m: any) => m.id));
      const unauthorized = machine_ids.filter((id: string) => !ownedIds.has(id));
      if (unauthorized.length > 0) {
        return reply.status(403).send({ error: 'Uma ou mais máquinas selecionadas não pertencem à sua organização' });
      }
    }
    const jobId = randomUUID();
    const jobName = name || `Atualização 3rd-Party (${package_ids.includes('*') ? 'Todos os Apps' : package_ids.join(', ')})`;
    await db.execute(
      `INSERT INTO patch_jobs (id,client_id,name,machine_ids,kb_numbers) VALUES (?,?,?,?,?)`,
      [jobId, cid, jobName, JSON.stringify(machine_ids), JSON.stringify(package_ids)]
    );
    let deliveredCount = 0;
    let queuedCount = 0;
    for (const machineId of machine_ids) {
      for (const pkgId of package_ids) {
        await db.execute(
          `INSERT INTO third_party_patch_results (id,job_id,machine_id,package_id,status) VALUES (?,?,?,?,'pending')`,
          [randomUUID(), jobId, machineId, pkgId]
        );
      }
      const res = await dispatchOrQueueCommand(machineId, cid, 'winget_upgrade', {
        job_id: jobId,
        package_ids,
      });
      if (res.delivered) deliveredCount++;
      else if (res.queued) queuedCount++;
    }
    return { job_id: jobId, delivered_count: deliveredCount, queued_count: queuedCount };
  });

  app.get('/api/patches/third-party/results', { preHandler: requireAuth }, async (req: any) => {
    const cid = req.user.role === 'superadmin' ? null : req.user.client_id;
    const [r] = await db.execute(
      `SELECT tpr.*, m.hostname, j.name as job_name
       FROM third_party_patch_results tpr
       INNER JOIN patch_jobs j ON j.id = tpr.job_id
       LEFT JOIN machines m ON m.id = tpr.machine_id
       ${cid ? 'WHERE j.client_id=?' : ''}
       ORDER BY tpr.updated_at DESC
       LIMIT 100`,
      cid ? [cid] : []
    ) as any;
    return r;
  });

  // ── Patching em Anéis (Canary -> Piloto -> Produção) ─────────
  app.get('/api/patches/rings', { preHandler: requireAuth }, async (req: any) => {
    const cid = req.user.role === 'superadmin' ? null : req.user.client_id;
    const [rows] = await db.execute(
      `SELECT m.id as machine_id, m.hostname, m.status, COALESCE(pra.ring, 'production') as ring, pra.updated_at
       FROM machines m
       LEFT JOIN patch_ring_assignments pra ON pra.machine_id = m.id
       WHERE m.deleted_at IS NULL AND m.status != 'archived' ${cid ? 'AND m.client_id=?' : ''}
       ORDER BY FIELD(COALESCE(pra.ring, 'production'), 'canary', 'pilot', 'production'), m.hostname`,
      cid ? [cid] : []
    ) as any;
    return rows ?? [];
  });

  app.put('/api/patches/rings/:machineId', { preHandler: requireAuth }, async (req: any, reply) => {
    const v = validate(PatchRingAssignSchema, req.body);
    if ('error' in v) return reply.status(400).send({ error: v.error });
    const cid = req.user.role === 'superadmin' ? null : req.user.client_id;
    const [mRows] = await db.execute(
      `SELECT id, client_id FROM machines WHERE id=? ${cid ? 'AND client_id=?' : ''} LIMIT 1`,
      cid ? [req.params.machineId, cid] : [req.params.machineId]
    ) as any;
    const m = mRows?.[0];
    if (!m) return reply.status(404).send({ error: 'Máquina não encontrada' });

    await db.execute(
      `INSERT INTO patch_ring_assignments (machine_id, client_id, ring)
       VALUES (?, ?, ?)
       ON DUPLICATE KEY UPDATE ring=VALUES(ring), updated_at=NOW()`,
      [m.id, m.client_id ?? cid ?? null, v.data.ring]
    );
    return { ok: true, machine_id: m.id, ring: v.data.ring };
  });

  app.get('/api/patches/rollouts', { preHandler: requireAuth }, async (req: any) => {
    const cid = req.user.role === 'superadmin' ? null : req.user.client_id;
    const [rows] = await db.execute(
      `SELECT id, client_id, name, patch_kind, targets_json, rings_json, current_ring,
              current_job_id, status, max_failure_pct, bake_minutes, halt_reason,
              stage_started_at, completed_at, created_at, updated_at
       FROM patch_ring_rollouts
       ${cid ? 'WHERE client_id=?' : ''}
       ORDER BY created_at DESC LIMIT 50`,
      cid ? [cid] : []
    ) as any;
    return (rows ?? []).map((r: any) => ({
      ...r,
      targets: typeof r.targets_json === 'string' ? JSON.parse(r.targets_json) : r.targets_json,
      rings: typeof r.rings_json === 'string' ? JSON.parse(r.rings_json) : r.rings_json,
    }));
  });

  app.post('/api/patches/rollouts', { preHandler: requireAuth }, async (req: any, reply) => {
    const v = validate(PatchRingRolloutCreateSchema, req.body);
    if ('error' in v) return reply.status(400).send({ error: v.error });
    const cid = req.user.role === 'superadmin' ? null : req.user.client_id;

    if (cid) {
      const [owned] = await db.query(`SELECT id FROM machines WHERE id IN (?) AND client_id=?`, [v.data.machine_ids, cid]) as any;
      const ownedSet = new Set((owned ?? []).map((x: any) => x.id));
      if (v.data.machine_ids.some((id: string) => !ownedSet.has(id))) {
        return reply.status(403).send({ error: 'Uma ou mais máquinas não pertencem à sua organização' });
      }
    }

    const [assignedRows] = await db.query(
      `SELECT machine_id, ring FROM patch_ring_assignments WHERE machine_id IN (?)`,
      [v.data.machine_ids]
    ) as any;
    const explicitRings: Record<string, PatchRingName> = {};
    for (const row of (assignedRows ?? [])) {
      explicitRings[row.machine_id] = row.ring;
    }

    const rings = partitionMachinesIntoRings(v.data.machine_ids, explicitRings, {
      canaryPct: v.data.canary_pct,
      pilotPct: v.data.pilot_pct,
    });

    const firstRing = RING_ORDER.find((rn) => rings[rn].length > 0) ?? 'production';
    const rolloutId = randomUUID();
    const dispatched = await dispatchRingStage({
      rolloutId,
      clientId: cid,
      name: v.data.name,
      ring: firstRing,
      patchKind: v.data.patch_kind,
      machineIds: rings[firstRing],
      targets: v.data.targets,
    });

    await db.execute(
      `INSERT INTO patch_ring_rollouts
         (id, client_id, name, patch_kind, targets_json, rings_json, current_ring,
          current_job_id, status, max_failure_pct, bake_minutes, stage_started_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'running', ?, ?, NOW())`,
      [
        rolloutId, cid, v.data.name, v.data.patch_kind,
        JSON.stringify(v.data.targets), JSON.stringify(rings),
        firstRing, dispatched.jobId, v.data.max_failure_pct, v.data.bake_minutes,
      ]
    );

    return reply.status(201).send({
      id: rolloutId,
      current_ring: firstRing,
      current_job_id: dispatched.jobId,
      rings,
      delivered_count: dispatched.delivered,
      queued_count: dispatched.queued,
    });
  });

  app.post('/api/patches/rollouts/:id/halt', { preHandler: requireAuth }, async (req: any, reply) => {
    const cid = req.user.role === 'superadmin' ? null : req.user.client_id;
    const [res] = await db.execute(
      `UPDATE patch_ring_rollouts SET status='halted', halt_reason='Pausado manualmente por operador', updated_at=NOW()
       WHERE id=? AND status='running' ${cid ? 'AND client_id=?' : ''}`,
      cid ? [req.params.id, cid] : [req.params.id]
    ) as any;
    if (res.affectedRows === 0) return reply.status(404).send({ error: 'Rollout ativo não encontrado' });
    return { ok: true, status: 'halted' };
  });

  app.post('/api/patches/rollouts/:id/promote', { preHandler: requireAuth }, async (req: any, reply) => {
    const cid = req.user.role === 'superadmin' ? null : req.user.client_id;
    const [rows] = await db.execute(
      `SELECT id, client_id, name, patch_kind, targets_json, rings_json, current_ring, status
       FROM patch_ring_rollouts WHERE id=? ${cid ? 'AND client_id=?' : ''} LIMIT 1`,
      cid ? [req.params.id, cid] : [req.params.id]
    ) as any;
    const r = rows?.[0];
    if (!r || !['running', 'halted'].includes(r.status)) {
      return reply.status(404).send({ error: 'Rollout elegível não encontrado' });
    }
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
      return { ok: true, status: 'completed' };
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
       SET status='running', current_ring=?, current_job_id=?, halt_reason=NULL, stage_started_at=NOW(), updated_at=NOW()
       WHERE id=?`,
      [nextStage, dispatched.jobId, r.id]
    );
    return { ok: true, current_ring: nextStage, current_job_id: dispatched.jobId, ...dispatched };
  });
};
