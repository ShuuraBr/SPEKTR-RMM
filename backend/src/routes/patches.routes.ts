// backend/src/routes/patches.routes.ts
// Spektr RMM — Windows Patch Management
import { FastifyPluginAsync } from 'fastify';
import { randomUUID } from 'crypto';
import {
  db, requireAuth, validate,
  PatchJobCreateSchema,
  agentSockets, signCommand,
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
      `SELECT m.id,m.hostname,m.status,COUNT(p.id) as total_patches,SUM(p.severity='Critical') as critical,SUM(p.severity='Important') as important,SUM(p.severity='Moderate') as moderate,SUM(p.severity='Low') as low FROM machines m LEFT JOIN patch_inventory p ON p.machine_id=m.id WHERE m.deleted_at IS NULL AND m.status!='inactive' ${cid ? 'AND m.client_id=?' : ''} GROUP BY m.id,m.hostname,m.status ORDER BY critical DESC,important DESC,m.hostname`,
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
    for (const machineId of machine_ids) {
      for (const kb of kb_numbers) {
        await db.execute(
          `INSERT INTO patch_results (id,job_id,machine_id,kb_number) VALUES (?,?,?,?)`,
          [randomUUID(), jobId, machineId, kb]
        );
      }
      const socket = agentSockets.get(machineId);
      if (socket) {
        const signed = signCommand('install_patches', { job_id: jobId, kb_numbers });
        socket.send(JSON.stringify(signed));
      }
    }
    return { job_id: jobId };
  });

  app.get('/api/patches/jobs', { preHandler: requireAuth }, async (req: any) => {
    const cid = req.user.role === 'superadmin' ? null : req.user.client_id;
    const [r] = await db.execute(
      `SELECT j.*,COUNT(r.id) as total,SUM(r.status='success') as success,SUM(r.status='error') as errors,SUM(r.status='pending') as pending,SUM(r.reboot_required=1) as reboot_required FROM patch_jobs j LEFT JOIN patch_results r ON r.job_id=j.id ${cid ? 'WHERE j.client_id=?' : ''} GROUP BY j.id ORDER BY j.created_at DESC LIMIT 50`,
      cid ? [cid] : []
    ) as any;
    return r;
  });

  app.get('/api/patches/jobs/:jobId', { preHandler: requireAuth }, async (req: any) => {
    const cid = req.user.role === 'superadmin' ? null : req.user.client_id;
    const [r] = await db.execute(
      `SELECT r.*,m.hostname FROM patch_results r INNER JOIN patch_jobs j ON j.id=r.job_id LEFT JOIN machines m ON m.id=r.machine_id WHERE r.job_id=? ${cid ? 'AND j.client_id=?' : ''} ORDER BY m.hostname,r.kb_number`,
      cid ? [req.params.jobId, cid] : [req.params.jobId]
    ) as any;
    return r;
  });
};
