// backend/src/routes/scripts.routes.ts
// Spektr RMM — Remote Scripts & Automation Schedules
import { FastifyPluginAsync } from 'fastify';
import { randomUUID, createHash } from 'crypto';
import {
  db, requireAuth, validate,
  ScriptUpsertSchema, ScriptRunSchema, ScheduleCreateSchema,
  dispatchOrQueueCommand,
} from '../lib/context';

export const scriptsRoutes: FastifyPluginAsync = async (app) => {
  async function requireAdminOrOwner(req: any, reply: any) {
    await requireAuth(req, reply);
    if (reply.sent) return;
    const role = req.user?.role;
    if (!['superadmin', 'owner', 'admin'].includes(role)) {
      return reply.status(403).send({
        error: 'Acesso restrito. Apenas Administradores têm permissão para criar, alterar ou executar scripts remotos.',
      });
    }
  }

  app.get('/api/scripts', { preHandler: requireAuth }, async (req: any) => {
    const cid = req.user.role === 'superadmin' ? null : req.user.client_id;
    const [r] = await db.execute(
      `SELECT id, client_id, name, description, shell, content, created_at
       FROM scripts ${cid ? 'WHERE client_id = ?' : ''} ORDER BY created_at DESC`,
      cid ? [cid] : []
    ) as any;
    return r;
  });

  app.post('/api/scripts', { preHandler: requireAdminOrOwner }, async (req: any, reply) => {
    const v = validate(ScriptUpsertSchema, req.body);
    if ('error' in v) return reply.status(400).send({ error: v.error });
    const { name, description, shell, content } = v.data;
    const id = randomUUID();
    const cid = req.user.client_id ?? null;
    await db.execute(
      'INSERT INTO scripts (id,client_id,name,description,shell,content) VALUES (?,?,?,?,?,?)',
      [id, cid, name, description ?? null, shell ?? 'powershell', content]
    );
    return { id };
  });

  app.put('/api/scripts/:id', { preHandler: requireAdminOrOwner }, async (req: any, reply) => {
    const v = validate(ScriptUpsertSchema, req.body);
    if ('error' in v) return reply.status(400).send({ error: v.error });
    const { name, description, shell, content } = v.data;
    const cid = req.user.role === 'superadmin' ? null : req.user.client_id;
    const [res] = await db.execute(
      `UPDATE scripts SET name=?,description=?,shell=?,content=? WHERE id=? ${cid ? 'AND client_id=?' : ''}`,
      cid ? [name, description ?? null, shell, content, req.params.id, cid] : [name, description ?? null, shell, content, req.params.id]
    ) as any;
    if (res.affectedRows === 0) return reply.status(404).send({ error: 'Script não encontrado ou sem permissão' });
    return { ok: true };
  });

  app.delete('/api/scripts/:id', { preHandler: requireAdminOrOwner }, async (req: any, reply) => {
    const cid = req.user.role === 'superadmin' ? null : req.user.client_id;
    const [res] = await db.execute(
      `DELETE FROM scripts WHERE id=? ${cid ? 'AND client_id=?' : ''}`,
      cid ? [req.params.id, cid] : [req.params.id]
    ) as any;
    if (res.affectedRows === 0) return reply.status(404).send({ error: 'Script não encontrado ou sem permissão' });
    return { ok: true };
  });

  app.get('/api/scripts/:id/executions', { preHandler: requireAuth }, async (req: any) => {
    const cid = req.user.role === 'superadmin' ? null : req.user.client_id;
    const [r] = await db.execute(
      `SELECT se.*,m.hostname FROM script_executions se INNER JOIN scripts s ON s.id=se.script_id LEFT JOIN machines m ON m.id=se.machine_id WHERE se.script_id=? ${cid ? 'AND s.client_id=?' : ''} ORDER BY se.created_at DESC LIMIT 100`,
      cid ? [req.params.id, cid] : [req.params.id]
    ) as any;
    return r;
  });

  app.post('/api/scripts/:id/run', { preHandler: requireAdminOrOwner }, async (req: any, reply) => {
    const v = validate(ScriptRunSchema, req.body);
    if ('error' in v) return reply.status(400).send({ error: v.error });
    const { machine_ids, schedule_id } = v.data;
    const cid = req.user.role === 'superadmin' ? null : req.user.client_id;
    const [scripts] = await db.execute(
      `SELECT id, client_id, name, shell, content
       FROM scripts WHERE id=? ${cid ? 'AND client_id=?' : ''}`,
      cid ? [req.params.id, cid] : [req.params.id]
    ) as any;
    if (!scripts.length) return reply.status(404).send({ error: 'Script não encontrado' });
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
    const script = scripts[0];
    const execIds: string[] = [];
    let deliveredCount = 0;
    let queuedCount = 0;
    for (const machineId of machine_ids) {
      const execId = randomUUID();
      const contentHash = createHash('sha256').update(script.content).digest('hex');
      const hash = createHash('sha256').update(`${execId}|${req.params.id}|${machineId}|${contentHash}|${new Date().toISOString()}`).digest('hex');
      await db.execute(
        "INSERT INTO script_executions (id,schedule_id,script_id,machine_id,integrity_hash,status) VALUES (?,?,?,?,?,'pending')",
        [execId, schedule_id ?? null, req.params.id, machineId, hash]
      );
      const res = await dispatchOrQueueCommand(machineId, cid, 'run_script', {
        exec_id: execId,
        shell: script.shell,
        content: script.content,
        content_hash: contentHash,
      });
      if (res.delivered) deliveredCount++;
      else if (res.queued) queuedCount++;
      execIds.push(execId);
    }
    return { exec_ids: execIds, delivered_count: deliveredCount, queued_count: queuedCount };
  });

  app.get('/api/schedules', { preHandler: requireAuth }, async (req: any) => {
    const cid = req.user.role === 'superadmin' ? null : req.user.client_id;
    const [r] = await db.execute(
      `SELECT ss.*,s.name as script_name,s.shell,mg.name as group_name FROM script_schedules ss LEFT JOIN scripts s ON s.id=ss.script_id LEFT JOIN machine_groups mg ON mg.id=ss.target_group_id ${cid ? 'WHERE ss.client_id=?' : ''} ORDER BY ss.created_at DESC`,
      cid ? [cid] : []
    ) as any;
    return r;
  });

  app.post('/api/schedules', { preHandler: requireAdminOrOwner }, async (req: any, reply) => {
    const v = validate(ScheduleCreateSchema, req.body);
    if ('error' in v) return reply.status(400).send({ error: v.error });
    const { script_id, name, schedule_type, interval_minutes, fixed_cron, target_type, target_group_id, target_machine_ids } = v.data;
    const cid = req.user.client_id ?? null;
    const id = randomUUID();
    const next_run_at = schedule_type === 'interval' && interval_minutes ? new Date(Date.now() + interval_minutes * 60000) : null;
    await db.execute(
      `INSERT INTO script_schedules (id,client_id,script_id,name,schedule_type,interval_minutes,fixed_cron,target_type,target_group_id,target_machine_ids,next_run_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
      [id, cid, script_id, name, schedule_type, interval_minutes ?? null, fixed_cron ?? null, target_type, target_group_id ?? null, target_machine_ids ? JSON.stringify(target_machine_ids) : null, next_run_at]
    );
    return { id };
  });

  app.patch('/api/schedules/:id/toggle', { preHandler: requireAdminOrOwner }, async (req: any, reply) => {
    const cid = req.user.role === 'superadmin' ? null : req.user.client_id;
    const [res] = await db.execute(
      `UPDATE script_schedules SET enabled=NOT enabled WHERE id=? ${cid ? 'AND client_id=?' : ''}`,
      cid ? [req.params.id, cid] : [req.params.id]
    ) as any;
    if (res.affectedRows === 0) return reply.status(404).send({ error: 'Agendamento não encontrado' });
    return { ok: true };
  });

  app.delete('/api/schedules/:id', { preHandler: requireAdminOrOwner }, async (req: any, reply) => {
    const cid = req.user.role === 'superadmin' ? null : req.user.client_id;
    const [res] = await db.execute(
      `DELETE FROM script_schedules WHERE id=? ${cid ? 'AND client_id=?' : ''}`,
      cid ? [req.params.id, cid] : [req.params.id]
    ) as any;
    if (res.affectedRows === 0) return reply.status(404).send({ error: 'Agendamento não encontrado' });
    return { ok: true };
  });
};
