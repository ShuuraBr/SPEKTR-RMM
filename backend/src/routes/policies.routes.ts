// backend/src/routes/policies.routes.ts
// Spektr RMM — USB & General Security Policies
import { FastifyPluginAsync } from 'fastify';
import { randomUUID, createHash } from 'crypto';
import {
  db, requireAuth, validate,
  UsbPolicyCreateSchema, PolicyCreateSchema,
  agentSockets, signCommand,
} from '../lib/context';

export const policiesRoutes: FastifyPluginAsync = async (app) => {
  // ── USB Policies ──────────────────────────────────────────────
  app.get('/api/usb/policies', { preHandler: requireAuth }, async (req: any) => {
    const cid = req.user.role === 'superadmin' ? null : req.user.client_id;
    const [r] = await db.execute(
      `SELECT p.*,m.hostname as machine_name,mg.name as group_name FROM usb_policies p LEFT JOIN machines m ON m.id=p.target_machine_id LEFT JOIN machine_groups mg ON mg.id=p.target_group_id ${cid ? 'WHERE p.client_id=?' : ''} ORDER BY p.created_at DESC`,
      cid ? [cid] : []
    ) as any;
    return r;
  });

  app.post('/api/usb/policies', { preHandler: requireAuth }, async (req: any, reply) => {
    const v = validate(UsbPolicyCreateSchema, req.body);
    if ('error' in v) return reply.status(400).send({ error: v.error });
    const { name, description, action, target_type, target_machine_id, target_group_id, schedule_type, scheduled_at, cron_expression } = v.data;
    const id = randomUUID();
    const cid = req.user.client_id ?? null;
    await db.execute(
      `INSERT INTO usb_policies (id,client_id,name,description,action,target_type,target_machine_id,target_group_id,schedule_type,scheduled_at,cron_expression) VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
      [id, cid, name, description ?? null, action, target_type, target_machine_id ?? null, target_group_id ?? null, schedule_type ?? null, scheduled_at || null, cron_expression || null]
    );
    return { id };
  });

  app.patch('/api/usb/policies/:id/toggle', { preHandler: requireAuth }, async (req: any, reply) => {
    const cid = req.user.role === 'superadmin' ? null : req.user.client_id;
    const [res] = await db.execute(
      `UPDATE usb_policies SET enabled=NOT enabled WHERE id=? ${cid ? 'AND client_id=?' : ''}`,
      cid ? [req.params.id, cid] : [req.params.id]
    ) as any;
    if (res.affectedRows === 0) return reply.status(404).send({ error: 'Política não encontrada' });
    return { ok: true };
  });

  app.delete('/api/usb/policies/:id', { preHandler: requireAuth }, async (req: any, reply) => {
    const cid = req.user.role === 'superadmin' ? null : req.user.client_id;
    const [res] = await db.execute(
      `DELETE FROM usb_policies WHERE id=? ${cid ? 'AND client_id=?' : ''}`,
      cid ? [req.params.id, cid] : [req.params.id]
    ) as any;
    if (res.affectedRows === 0) return reply.status(404).send({ error: 'Política não encontrada' });
    return { ok: true };
  });

  app.post('/api/usb/policies/:id/apply', { preHandler: requireAuth }, async (req: any, reply) => {
    const cid = req.user.role === 'superadmin' ? null : req.user.client_id;
    const [policies] = await db.execute(
      `SELECT id, client_id, name, description, action, target_type, target_machine_id, target_group_id, schedule_type, scheduled_at, cron_expression, enabled, last_applied_at, created_at
       FROM usb_policies WHERE id=? ${cid ? 'AND client_id=?' : ''}`,
      cid ? [req.params.id, cid] : [req.params.id]
    ) as any;
    if (!policies.length) return reply.status(404).send({ error: 'Política não encontrada' });
    const policy = policies[0];
    let machineIds: string[] = [];

    if (policy.target_type === 'all') {
      const [ms] = await db.execute(
        `SELECT id FROM machines WHERE deleted_at IS NULL AND status!='inactive' ${cid ? 'AND client_id=?' : ''}`,
        cid ? [cid] : []
      ) as any;
      machineIds = ms.map((m: any) => m.id);
    } else if (policy.target_type === 'group' && policy.target_group_id) {
      const [ms] = await db.execute(
        `SELECT mgm.machine_id FROM machine_group_members mgm INNER JOIN machine_groups mg ON mg.id=mgm.group_id WHERE mgm.group_id=? ${cid ? 'AND mg.client_id=?' : ''}`,
        cid ? [policy.target_group_id, cid] : [policy.target_group_id]
      ) as any;
      machineIds = ms.map((m: any) => m.machine_id);
    } else if (policy.target_machine_id) {
      if (cid) {
        const [m] = await db.execute(`SELECT id FROM machines WHERE id=? AND client_id=?`, [policy.target_machine_id, cid]) as any;
        if (m.length) machineIds = [policy.target_machine_id];
      } else {
        machineIds = [policy.target_machine_id];
      }
    }

    const results: any[] = [];
    for (const machineId of machineIds) {
      const socket = agentSockets.get(machineId);
      const hash = createHash('sha256').update(`${req.params.id}|${machineId}|${policy.action}|${new Date().toISOString()}`).digest('hex');
      const actionType = policy.action === 'block' ? 'block_usb' : 'unblock_usb';
      if (socket) {
        const signed = signCommand(actionType, { machine_id: machineId });
        socket.send(JSON.stringify(signed));
        await db.execute(
          `INSERT INTO usb_policy_logs (id,policy_id,machine_id,action,triggered_by,trigger_type,success,integrity_hash) VALUES (?,?,?,?,'admin','manual',1,?)`,
          [randomUUID(), req.params.id, machineId, policy.action, hash]
        );
        results.push({ machine_id: machineId, success: true });
      } else {
        await db.execute(
          `INSERT INTO usb_policy_logs (id,policy_id,machine_id,action,triggered_by,trigger_type,success,error_msg,integrity_hash) VALUES (?,?,?,?,'admin','manual',0,'Agente offline',?)`,
          [randomUUID(), req.params.id, machineId, policy.action, hash]
        );
        results.push({ machine_id: machineId, success: false });
      }
    }
    await db.execute('UPDATE usb_policies SET last_applied_at=NOW() WHERE id=?', [req.params.id]);
    return { applied: results.length, results };
  });

  app.get('/api/usb/logs', { preHandler: requireAuth }, async (req: any) => {
    const cid = req.user.role === 'superadmin' ? null : req.user.client_id;
    const { machine_id, limit } = req.query as any;
    let q = `SELECT l.*,m.hostname,p.name as policy_name FROM usb_policy_logs l LEFT JOIN machines m ON m.id=l.machine_id LEFT JOIN usb_policies p ON p.id=l.policy_id WHERE 1=1`;
    const p: any[] = [];
    if (cid) {
      q += ' AND m.client_id=?';
      p.push(cid);
    }
    if (machine_id) {
      q += ' AND l.machine_id=?';
      p.push(machine_id);
    }
    q += ` ORDER BY l.applied_at DESC LIMIT ${Number(limit ?? 100)}`;
    const [r] = await db.execute(q, p) as any;
    return r;
  });

  // ── General Policies (firewall, screen lock, etc.) ────────────
  app.get('/api/policies', { preHandler: requireAuth }, async (req: any) => {
    const cid = req.user.role === 'superadmin' ? null : req.user.client_id;
    const [rows] = await db.execute(
      `SELECT id, client_id, name, description, policy_type, action, target_type, target_machine_id, target_group_id, enabled, last_applied_at, created_at
       FROM general_policies ${cid ? 'WHERE client_id=?' : ''} ORDER BY created_at DESC`,
      cid ? [cid] : []
    ) as any;
    return rows;
  });

  app.post('/api/policies', { preHandler: requireAuth }, async (req: any, reply) => {
    const v = validate(PolicyCreateSchema, req.body);
    if ('error' in v) return reply.status(400).send({ error: v.error });
    const { name, description, policy_type, action, target_type, target_machine_id, target_group_id } = v.data;
    const id = randomUUID();
    const cid = req.user.client_id;
    await db.execute(
      `INSERT INTO general_policies (id,client_id,name,description,policy_type,action,target_type,target_machine_id,target_group_id) VALUES (?,?,?,?,?,?,?,?,?)`,
      [id, cid, name, description ?? null, policy_type ?? 'firewall', action, target_type ?? 'all', target_machine_id ?? null, target_group_id ?? null]
    );
    return { id };
  });

  app.patch('/api/policies/:id/toggle', { preHandler: requireAuth }, async (req: any, reply) => {
    const cid = req.user.role === 'superadmin' ? null : req.user.client_id;
    const [res] = await db.execute(
      `UPDATE general_policies SET enabled=NOT enabled WHERE id=? ${cid ? 'AND client_id=?' : ''}`,
      cid ? [req.params.id, cid] : [req.params.id]
    ) as any;
    if (res.affectedRows === 0) return reply.status(404).send({ error: 'Política não encontrada' });
    return { ok: true };
  });

  app.delete('/api/policies/:id', { preHandler: requireAuth }, async (req: any, reply) => {
    const cid = req.user.role === 'superadmin' ? null : req.user.client_id;
    const [res] = await db.execute(
      `DELETE FROM general_policies WHERE id=? ${cid ? 'AND client_id=?' : ''}`,
      cid ? [req.params.id, cid] : [req.params.id]
    ) as any;
    if (res.affectedRows === 0) return reply.status(404).send({ error: 'Política não encontrada' });
    return { ok: true };
  });

  app.post('/api/policies/:id/apply', { preHandler: requireAuth }, async (req: any, reply) => {
    const cid = req.user.role === 'superadmin' ? null : req.user.client_id;
    const [policies] = await db.execute(
      `SELECT id, client_id, name, description, policy_type, action, target_type, target_machine_id, target_group_id, enabled, last_applied_at, created_at
       FROM general_policies WHERE id=? ${cid ? 'AND client_id=?' : ''}`,
      cid ? [req.params.id, cid] : [req.params.id]
    ) as any;
    if (!policies.length) return reply.status(404).send({ error: 'Not found' });
    const policy = policies[0];
    let machineIds: string[] = [];

    if (policy.target_type === 'all') {
      const [ms] = await db.execute(
        `SELECT id FROM machines WHERE deleted_at IS NULL AND status!='inactive' ${cid ? 'AND client_id=?' : ''}`,
        cid ? [cid] : []
      ) as any;
      machineIds = ms.map((m: any) => m.id);
    } else if (policy.target_type === 'group' && policy.target_group_id) {
      const [ms] = await db.execute(
        `SELECT machine_id FROM machine_group_members WHERE group_id=?`,
        [policy.target_group_id]
      ) as any;
      machineIds = ms.map((m: any) => m.machine_id);
    } else if (policy.target_machine_id) {
      machineIds = [policy.target_machine_id];
    }

    const results: any[] = [];
    for (const machineId of machineIds) {
      const socket = agentSockets.get(machineId);
      if (socket) {
        const signed = signCommand('apply_general_policy', {
          policy_id: req.params.id,
          policy_type: policy.policy_type,
          action: policy.action,
        });
        socket.send(JSON.stringify(signed));
        results.push({ machine_id: machineId, success: true });
      } else {
        results.push({ machine_id: machineId, success: false, error: 'Agente offline' });
      }
    }
    await db.execute('UPDATE general_policies SET last_applied_at=NOW() WHERE id=?', [req.params.id]);
    return { applied: results.length, results };
  });
};
