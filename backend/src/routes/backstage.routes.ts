// backend/src/routes/backstage.routes.ts
// Spektr RMM — Backstage (File Explorer, Services, Registry sem interromper o usuário) & Maintenance Windows
import { FastifyPluginAsync } from 'fastify';
import { randomUUID } from 'crypto';
import {
  db,
  requireAuth,
  agentRequest,
  insertAudit,
  validate,
  BackstagePathSchema,
  BackstageUploadSchema,
  BackstageServiceControlSchema,
  BackstageRegistrySetSchema,
  MaintenanceWindowCreateSchema,
  MaintenanceWindowToggleSchema,
} from '../lib/context';
import { executeMaintenanceWindow, MaintenanceWindowRow } from '../lib/maintenance';

export const backstageRoutes: FastifyPluginAsync = async (app) => {
  async function assertMachineOwnership(machineId: string, user: any, reply: any): Promise<boolean> {
    if (user?.role === 'superadmin') return true;
    const [rows]: any = await db.execute('SELECT client_id FROM machines WHERE id=?', [machineId]);
    if (!rows?.length) {
      reply.status(404).send({ ok: false, error: 'Máquina não encontrada' });
      return false;
    }
    if (rows[0].client_id !== user?.client_id) {
      reply.status(403).send({ ok: false, error: 'Acesso negado a esta máquina' });
      return false;
    }
    return true;
  }
  // ══════════════════════════════════════════════════════════════
  // BACKSTAGE — FILE EXPLORER REMOTO
  // ══════════════════════════════════════════════════════════════
  app.get('/api/machines/:id/backstage/fs', { preHandler: requireAuth }, async (req: any, reply) => {
    const { id } = req.params;
    if (!await assertMachineOwnership(id, req.user, reply)) return;
    const path = typeof req.query?.path === 'string' ? req.query.path : '';
    try {
      const result = await agentRequest(id, 'backstage_op', { op: 'fs_list', path }, 15000);
      return reply.send(result);
    } catch (e: any) {
      return reply.status(504).send({ ok: false, error: e.message });
    }
  });

  app.post('/api/machines/:id/backstage/fs/download', { preHandler: requireAuth }, async (req: any, reply) => {
    const { id } = req.params;
    if (!await assertMachineOwnership(id, req.user, reply)) return;
    const v = validate(BackstagePathSchema, req.body);
    if ('error' in v) return reply.status(400).send({ ok: false, error: v.error });
    try {
      const result = await agentRequest(id, 'backstage_op', { op: 'fs_download', path: v.data.path }, 25000);
      await insertAudit({
        userId: req.user?.id ?? 'system',
        clientId: req.user?.client_id ?? 'system',
        action: 'backstage_fs_download',
        resource: id,
        details: { path: v.data.path, ok: Boolean(result?.ok) },
        ip: req.ip,
      }).catch(() => {});
      return reply.send(result);
    } catch (e: any) {
      return reply.status(504).send({ ok: false, error: e.message });
    }
  });

  app.post('/api/machines/:id/backstage/fs/upload', { preHandler: requireAuth }, async (req: any, reply) => {
    const { id } = req.params;
    if (!await assertMachineOwnership(id, req.user, reply)) return;
    const v = validate(BackstageUploadSchema, req.body);
    if ('error' in v) return reply.status(400).send({ ok: false, error: v.error });
    try {
      const result = await agentRequest(
        id,
        'backstage_op',
        { op: 'fs_upload', dir: v.data.dir, filename: v.data.filename, content_base64: v.data.content_base64 },
        30000
      );
      await insertAudit({
        userId: req.user?.id ?? 'system',
        clientId: req.user?.client_id ?? 'system',
        action: 'backstage_fs_upload',
        resource: id,
        details: { dir: v.data.dir, filename: v.data.filename, ok: Boolean(result?.ok) },
        ip: req.ip,
      }).catch(() => {});
      return reply.send(result);
    } catch (e: any) {
      return reply.status(504).send({ ok: false, error: e.message });
    }
  });

  app.post('/api/machines/:id/backstage/fs/mkdir', { preHandler: requireAuth }, async (req: any, reply) => {
    const { id } = req.params;
    if (!await assertMachineOwnership(id, req.user, reply)) return;
    const v = validate(BackstagePathSchema, req.body);
    if ('error' in v) return reply.status(400).send({ ok: false, error: v.error });
    try {
      const result = await agentRequest(id, 'backstage_op', { op: 'fs_mkdir', path: v.data.path }, 15000);
      await insertAudit({
        userId: req.user?.id ?? 'system',
        clientId: req.user?.client_id ?? 'system',
        action: 'backstage_fs_mkdir',
        resource: id,
        details: { path: v.data.path, ok: Boolean(result?.ok) },
        ip: req.ip,
      }).catch(() => {});
      return reply.send(result);
    } catch (e: any) {
      return reply.status(504).send({ ok: false, error: e.message });
    }
  });

  app.delete('/api/machines/:id/backstage/fs', { preHandler: requireAuth }, async (req: any, reply) => {
    const { id } = req.params;
    if (!await assertMachineOwnership(id, req.user, reply)) return;
    const v = validate(BackstagePathSchema, req.body ?? { path: req.query?.path });
    if ('error' in v) return reply.status(400).send({ ok: false, error: v.error });
    try {
      const result = await agentRequest(id, 'backstage_op', { op: 'fs_delete', path: v.data.path }, 15000);
      await insertAudit({
        userId: req.user?.id ?? 'system',
        clientId: req.user?.client_id ?? 'system',
        action: 'backstage_fs_delete',
        resource: id,
        details: { path: v.data.path, ok: Boolean(result?.ok) },
        ip: req.ip,
      }).catch(() => {});
      return reply.send(result);
    } catch (e: any) {
      return reply.status(504).send({ ok: false, error: e.message });
    }
  });

  // ══════════════════════════════════════════════════════════════
  // BACKSTAGE — SERVIÇOS WINDOWS (SCM NATIVO)
  // ══════════════════════════════════════════════════════════════
  app.get('/api/machines/:id/backstage/services', { preHandler: requireAuth }, async (req: any, reply) => {
    const { id } = req.params;
    if (!await assertMachineOwnership(id, req.user, reply)) return;
    try {
      const result = await agentRequest(id, 'backstage_op', { op: 'svc_list' }, 20000);
      return reply.send(result);
    } catch (e: any) {
      return reply.status(504).send({ ok: false, error: e.message });
    }
  });

  app.post('/api/machines/:id/backstage/services/control', { preHandler: requireAuth }, async (req: any, reply) => {
    const { id } = req.params;
    if (!await assertMachineOwnership(id, req.user, reply)) return;
    const v = validate(BackstageServiceControlSchema, req.body);
    if ('error' in v) return reply.status(400).send({ ok: false, error: v.error });
    try {
      const result = await agentRequest(
        id,
        'backstage_op',
        { op: 'svc_control', name: v.data.name, action: v.data.action },
        25000
      );
      await insertAudit({
        userId: req.user?.id ?? 'system',
        clientId: req.user?.client_id ?? 'system',
        action: `backstage_service_${v.data.action}`,
        resource: id,
        details: { service: v.data.name, ok: Boolean(result?.ok), status: result?.status },
        ip: req.ip,
      }).catch(() => {});
      return reply.send(result);
    } catch (e: any) {
      return reply.status(504).send({ ok: false, error: e.message });
    }
  });

  // ══════════════════════════════════════════════════════════════
  // BACKSTAGE — REGISTRO DO WINDOWS (REGEDIT NATIVO)
  // ══════════════════════════════════════════════════════════════
  app.get('/api/machines/:id/backstage/registry', { preHandler: requireAuth }, async (req: any, reply) => {
    const { id } = req.params;
    if (!await assertMachineOwnership(id, req.user, reply)) return;
    const key = typeof req.query?.key === 'string' && req.query.key.trim()
      ? req.query.key.trim()
      : 'HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Run';
    try {
      const result = await agentRequest(id, 'backstage_op', { op: 'reg_list', key }, 15000);
      return reply.send(result);
    } catch (e: any) {
      return reply.status(504).send({ ok: false, error: e.message });
    }
  });

  app.post('/api/machines/:id/backstage/registry', { preHandler: requireAuth }, async (req: any, reply) => {
    const { id } = req.params;
    if (!await assertMachineOwnership(id, req.user, reply)) return;
    const v = validate(BackstageRegistrySetSchema, req.body);
    if ('error' in v) return reply.status(400).send({ ok: false, error: v.error });
    try {
      const result = await agentRequest(
        id,
        'backstage_op',
        { op: 'reg_set', key: v.data.key, name: v.data.name, type: v.data.type, value: v.data.value },
        15000
      );
      await insertAudit({
        userId: req.user?.id ?? 'system',
        clientId: req.user?.client_id ?? 'system',
        action: 'backstage_registry_set',
        resource: id,
        details: { key: v.data.key, name: v.data.name, type: v.data.type, ok: Boolean(result?.ok) },
        ip: req.ip,
      }).catch(() => {});
      return reply.send(result);
    } catch (e: any) {
      return reply.status(504).send({ ok: false, error: e.message });
    }
  });

  // ══════════════════════════════════════════════════════════════
  // MAINTENANCE WINDOWS (JANELAS DE MANUTENÇÃO AGENDADAS)
  // ══════════════════════════════════════════════════════════════
  app.get('/api/maintenance-windows', { preHandler: requireAuth }, async (req: any, reply) => {
    const mwCols = 'id, client_id, name, target_type, target_value, days_of_week, start_hour, start_minute, duration_minutes, action_type, allow_reboot, is_active, last_run_at, created_at';
    const isSuper = req.user?.role === 'superadmin';
    const [rows]: any = isSuper
      ? await db.execute(`SELECT ${mwCols} FROM maintenance_windows ORDER BY created_at DESC LIMIT 100`)
      : await db.execute(
          `SELECT ${mwCols} FROM maintenance_windows WHERE client_id=? ORDER BY created_at DESC LIMIT 100`,
          [req.user?.client_id ?? 'default']
        );
    return reply.send(rows || []);
  });

  app.post('/api/maintenance-windows', { preHandler: requireAuth }, async (req: any, reply) => {
    const v = validate(MaintenanceWindowCreateSchema, req.body);
    if ('error' in v) return reply.status(400).send({ error: v.error });
    const d = v.data;
    const id = randomUUID();
    const clientId = req.user?.client_id ?? 'default';
    await db.execute(
      `INSERT INTO maintenance_windows
       (id, client_id, name, target_type, target_value, days_of_week, start_hour, start_minute, duration_minutes, action_type, allow_reboot, is_active)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
      [
        id,
        clientId,
        d.name,
        d.target_type,
        d.target_value ?? null,
        d.days_of_week.join(','),
        d.start_hour,
        d.start_minute,
        d.duration_minutes,
        d.action_type,
        d.allow_reboot ? 1 : 0,
      ]
    );
    await insertAudit({
      userId: req.user?.id ?? 'system',
      clientId,
      action: 'maintenance_window_create',
      resource: id,
      details: { name: d.name, action_type: d.action_type, days: d.days_of_week, hour: d.start_hour, minute: d.start_minute },
      ip: req.ip,
    }).catch(() => {});
    return reply.status(201).send({ id, ok: true });
  });

  app.patch('/api/maintenance-windows/:id', { preHandler: requireAuth }, async (req: any, reply) => {
    const v = validate(MaintenanceWindowToggleSchema, req.body);
    if ('error' in v) return reply.status(400).send({ error: v.error });
    const isSuper = req.user?.role === 'superadmin';
    if (isSuper) {
      await db.execute(`UPDATE maintenance_windows SET is_active=? WHERE id=?`, [v.data.is_active ? 1 : 0, req.params.id]);
    } else {
      await db.execute(
        `UPDATE maintenance_windows SET is_active=? WHERE id=? AND client_id=?`,
        [v.data.is_active ? 1 : 0, req.params.id, req.user?.client_id ?? 'default']
      );
    }
    return reply.send({ ok: true, is_active: v.data.is_active });
  });

  app.delete('/api/maintenance-windows/:id', { preHandler: requireAuth }, async (req: any, reply) => {
    const isSuper = req.user?.role === 'superadmin';
    if (isSuper) {
      await db.execute(`DELETE FROM maintenance_windows WHERE id=?`, [req.params.id]);
    } else {
      await db.execute(
        `DELETE FROM maintenance_windows WHERE id=? AND client_id=?`,
        [req.params.id, req.user?.client_id ?? 'default']
      );
    }
    return reply.send({ ok: true });
  });

  app.post('/api/maintenance-windows/:id/run-now', { preHandler: requireAuth }, async (req: any, reply) => {
    const mwCols = 'id, client_id, name, target_type, target_value, days_of_week, start_hour, start_minute, duration_minutes, action_type, allow_reboot, is_active, last_run_at, created_at';
    const isSuper = req.user?.role === 'superadmin';
    const [rows]: any = isSuper
      ? await db.execute(`SELECT ${mwCols} FROM maintenance_windows WHERE id=?`, [req.params.id])
      : await db.execute(
          `SELECT ${mwCols} FROM maintenance_windows WHERE id=? AND client_id=?`,
          [req.params.id, req.user?.client_id ?? 'default']
        );
    const win = rows?.[0] as MaintenanceWindowRow | undefined;
    if (!win) return reply.status(404).send({ error: 'Janela de manutenção não encontrada' });
    const summary = await executeMaintenanceWindow(win, app.log, req.user?.email ?? req.user?.id ?? 'manual');
    return reply.send({ ok: true, ...summary });
  });
};
