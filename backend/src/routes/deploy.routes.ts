// backend/src/routes/deploy.routes.ts
// Spektr RMM — Software Deployment Jobs
import { FastifyPluginAsync } from 'fastify';
import { randomUUID } from 'crypto';
import { db, requireAuth, validate, DeploySchema, agentSockets, signCommand } from '../lib/context';

export const deployRoutes: FastifyPluginAsync = async (app) => {
  app.post('/api/deploy', { preHandler: requireAuth }, async (req: any, reply) => {
    const v = validate(DeploySchema, req.body);
    if ('error' in v) return reply.status(400).send({ error: v.error });
    const { name, source_type, source_url, args, machine_ids } = v.data;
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
      `INSERT INTO deploy_jobs (id,client_id,name,source_type,source_url,args,created_by) VALUES (?,?,?,?,?,?,?)`,
      [jobId, req.user.client_id ?? null, name, source_type, source_url, args ?? '', req.user.id]
    );
    for (const machineId of machine_ids) {
      await db.execute(`INSERT INTO deploy_targets (job_id,machine_id,status) VALUES (?,?,'pending')`, [jobId, machineId]);
      const socket = agentSockets.get(machineId);
      if (socket) {
        const signed = signCommand('deploy', { job_id: jobId, name, source_url, args: args ?? '' });
        socket.send(JSON.stringify(signed));
      }
    }
    return { job_id: jobId };
  });

  app.get('/api/deploy', { preHandler: requireAuth }, async (req: any) => {
    const cid = req.user.role === 'superadmin' ? null : req.user.client_id;
    const [jobs] = await db.execute(
      `SELECT j.*,COUNT(t.id) as total,SUM(t.status='success') as success,SUM(t.status='error') as errors,SUM(t.status IN ('pending','downloading','installing')) as pending FROM deploy_jobs j LEFT JOIN deploy_targets t ON t.job_id=j.id ${cid ? 'WHERE j.client_id=?' : ''} GROUP BY j.id ORDER BY j.created_at DESC LIMIT 50`,
      cid ? [cid] : []
    ) as any;
    return jobs;
  });

  app.get('/api/deploy/:jobId', { preHandler: requireAuth }, async (req: any) => {
    const cid = req.user.role === 'superadmin' ? null : req.user.client_id;
    const [targets] = await db.execute(
      `SELECT t.*,m.hostname FROM deploy_targets t INNER JOIN deploy_jobs j ON j.id=t.job_id LEFT JOIN machines m ON m.id=t.machine_id WHERE t.job_id=? ${cid ? 'AND j.client_id=?' : ''}`,
      cid ? [req.params.jobId, cid] : [req.params.jobId]
    ) as any;
    return targets;
  });
};
