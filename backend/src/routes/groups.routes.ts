// backend/src/routes/groups.routes.ts
// Spektr RMM — Machine Groups Management
import { FastifyPluginAsync } from 'fastify';
import { randomUUID } from 'crypto';
import { db, requireAuth, validate, GroupCreateSchema, GroupUpdateSchema, GroupMachinesSchema } from '../lib/context';

export const groupsRoutes: FastifyPluginAsync = async (app) => {
  app.get('/api/groups', { preHandler: requireAuth }, async (req: any) => {
    const cid = req.user.role === 'superadmin' ? null : req.user.client_id;
    const [groups] = await db.execute(
      `SELECT g.*,COUNT(m.machine_id) as member_count FROM machine_groups g LEFT JOIN machine_group_members m ON m.group_id COLLATE utf8mb4_unicode_ci = g.id COLLATE utf8mb4_unicode_ci ${cid ? 'WHERE g.client_id COLLATE utf8mb4_unicode_ci = ?' : ''} GROUP BY g.id ORDER BY g.name`,
      cid ? [cid] : []
    ) as any;
    return groups;
  });

  app.post('/api/groups', { preHandler: requireAuth }, async (req: any, reply) => {
    const v = validate(GroupCreateSchema, req.body);
    if ('error' in v) return reply.status(400).send({ error: v.error });
    const { name, description, machine_ids, address, latitude, longitude } = v.data;
    const id = randomUUID();
    let cid: string | null = req.user.client_id ?? null;
    if (!cid && machine_ids?.length) {
      const [mRows] = await db.execute('SELECT client_id FROM machines WHERE id=? LIMIT 1', [machine_ids[0]]) as any;
      cid = mRows?.[0]?.client_id ?? null;
    }
    await db.execute(
      'INSERT INTO machine_groups (id,client_id,name,description,address,latitude,longitude) VALUES (?,?,?,?,?,?,?)',
      [id, cid, name, description ?? null, address ?? null, latitude ?? null, longitude ?? null]
    );
    if (machine_ids?.length) {
      for (const mid of machine_ids) {
        await db.execute('INSERT IGNORE INTO machine_group_members (group_id,machine_id) VALUES (?,?)', [id, mid]);
      }
    }
    return { id };
  });

  app.delete('/api/groups/:id', { preHandler: requireAuth }, async (req: any) => {
    const cid = req.user.role === 'superadmin' ? null : req.user.client_id;
    await db.execute('DELETE FROM machine_group_members WHERE group_id COLLATE utf8mb4_unicode_ci = ?', [req.params.id]);
    await db.execute(`DELETE FROM machine_groups WHERE id COLLATE utf8mb4_unicode_ci = ? ${cid ? 'AND (client_id IS NULL OR client_id COLLATE utf8mb4_unicode_ci = ?)' : ''}`, cid ? [req.params.id, cid] : [req.params.id]);
    return { ok: true };
  });

  app.get('/api/groups/:id/machines', { preHandler: requireAuth }, async (req: any) => {
    const [rows] = await db.execute(
      `SELECT m.id,m.hostname,m.status,m.os_name,m.cpu_model FROM machines m INNER JOIN machine_group_members mg ON mg.machine_id COLLATE utf8mb4_unicode_ci = m.id COLLATE utf8mb4_unicode_ci WHERE mg.group_id COLLATE utf8mb4_unicode_ci = ?`,
      [req.params.id]
    ) as any;
    return rows;
  });

  app.patch('/api/groups/:id', { preHandler: requireAuth }, async (req: any, reply) => {
    const v = validate(GroupUpdateSchema, req.body);
    if ('error' in v) return reply.status(400).send({ error: v.error });
    const { name, description, address, latitude, longitude } = v.data;
    const cid = req.user.role === 'superadmin' ? null : req.user.client_id;
    await db.execute(
      `UPDATE machine_groups SET name=COALESCE(?, name), description=?, address=?, latitude=?, longitude=? WHERE id COLLATE utf8mb4_unicode_ci = ? ${cid ? 'AND (client_id IS NULL OR client_id COLLATE utf8mb4_unicode_ci = ?)' : ''}`,
      cid
        ? [name ?? null, description ?? null, address ?? null, latitude ?? null, longitude ?? null, req.params.id, cid]
        : [name ?? null, description ?? null, address ?? null, latitude ?? null, longitude ?? null, req.params.id]
    );
    return { ok: true };
  });

  app.post('/api/groups/:id/machines', { preHandler: requireAuth }, async (req: any, reply) => {
    const v = validate(GroupMachinesSchema, req.body);
    if ('error' in v) return reply.status(400).send({ error: v.error });
    const { machine_ids } = v.data;
    await db.execute('DELETE FROM machine_group_members WHERE group_id COLLATE utf8mb4_unicode_ci = ?', [req.params.id]);
    if (machine_ids?.length) {
      for (const mid of machine_ids) {
        await db.execute('INSERT IGNORE INTO machine_group_members (group_id,machine_id) VALUES (?,?)', [req.params.id, mid]);
      }
    }
    return { ok: true };
  });

  app.delete('/api/groups/:id/machines/:machineId', { preHandler: requireAuth }, async (req: any) => {
    await db.execute('DELETE FROM machine_group_members WHERE group_id COLLATE utf8mb4_unicode_ci = ? AND machine_id COLLATE utf8mb4_unicode_ci = ?', [req.params.id, req.params.machineId]);
    return { ok: true };
  });
};
