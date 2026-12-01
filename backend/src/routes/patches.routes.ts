// backend/src/routes/patches.routes.ts
// Spektr RMM — Windows Patch Management & 3rd-Party Winget Patching
import { FastifyPluginAsync } from 'fastify';
import { randomUUID } from 'crypto';
import {
  db, requireAuth, validate,
  PatchJobCreateSchema, ThirdPartyScanSchema, ThirdPartyUpgradeSchema,
  dispatchOrQueueCommand,
} from '../lib/context';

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
};
