// backend/src/routes/audit.routes.ts
// Spektr RMM — Immutable Audit Trail & Cryptographic Chain Verification
import { FastifyPluginAsync } from 'fastify';
import { createHash } from 'crypto';
import { db, requireAuth } from '../lib/context';

export const auditRoutes: FastifyPluginAsync = async (app) => {
  app.get('/api/audit/logs', { preHandler: requireAuth }, async (req: any) => {
    const cid = req.user.role === 'superadmin' ? null : req.user.client_id;
    const limit = Math.min(parseInt((req.query as any).limit ?? '200'), 500);

    // Terminal sessions
    const [sessions] = await db.execute(`
      SELECT rs.id, 'terminal' as action_type, rs.technician_id as operator,
        rs.session_type as detail, m.hostname,
        TIMESTAMPDIFF(SECOND, rs.started_at, IFNULL(rs.ended_at, NOW())) as duration_seconds,
        rs.status, rs.started_at as occurred_at, rs.log_hash as integrity_hash,
        NULL as success
      FROM remote_sessions rs
      LEFT JOIN machines m ON m.id = rs.machine_id
      WHERE 1=1 ${cid ? 'AND m.client_id COLLATE utf8mb4_unicode_ci =?' : ''}
      ORDER BY rs.started_at DESC LIMIT 100
    `, cid ? [cid] : []) as any;

    // Script executions
    const [scripts] = await db.execute(`
      SELECT se.id, 'script' as action_type, 'system' as operator,
        s.name as detail, m.hostname,
        NULL as duration_seconds,
        se.status, se.created_at as occurred_at, se.integrity_hash,
        CASE se.status WHEN 'done' THEN 1 WHEN 'error' THEN 0 ELSE NULL END as success
      FROM script_executions se
      LEFT JOIN scripts s ON s.id = se.script_id
      LEFT JOIN machines m ON m.id COLLATE utf8mb4_unicode_ci = se.machine_id
      WHERE 1=1 ${cid ? 'AND m.client_id COLLATE utf8mb4_unicode_ci =?' : ''}
      ORDER BY se.created_at DESC LIMIT 100
    `, cid ? [cid] : []) as any;

    // USB actions
    const [usb] = await db.execute(`
      SELECT ul.id, 'usb' as action_type, ul.triggered_by as operator,
        CONCAT(ul.action, ' — ', p.name) as detail, m.hostname,
        NULL as duration_seconds, 'completed' as status,
        ul.created_at as occurred_at, ul.integrity_hash,
        ul.success
      FROM usb_policy_logs ul
      LEFT JOIN usb_policies p ON p.id = ul.policy_id
      LEFT JOIN machines m ON m.id = ul.machine_id
      WHERE 1=1 ${cid ? 'AND m.client_id COLLATE utf8mb4_unicode_ci =?' : ''}
      ORDER BY ul.created_at DESC LIMIT 100
    `, cid ? [cid] : []) as any;

    // Deploy jobs
    const [deploys] = await db.execute(`
      SELECT dj.id, 'deploy' as action_type, dj.created_by as operator,
        dj.name as detail, m.hostname,
        NULL as duration_seconds, dt.status,
        dj.created_at as occurred_at, NULL as integrity_hash,
        CASE dt.status WHEN 'done' THEN 1 WHEN 'error' THEN 0 ELSE NULL END as success
      FROM deploy_jobs dj
      LEFT JOIN deploy_targets dt ON dt.job_id = dj.id
      LEFT JOIN machines m ON m.id = dt.machine_id
      WHERE 1=1 ${cid ? 'AND m.client_id COLLATE utf8mb4_unicode_ci =?' : ''}
      ORDER BY dj.created_at DESC LIMIT 100
    `, cid ? [cid] : []) as any;

    // Merge and sort
    const all = [...(sessions as any[]), ...(scripts as any[]), ...(usb as any[]), ...(deploys as any[])]
      .sort((a: any, b: any) => new Date(b.occurred_at).getTime() - new Date(a.occurred_at).getTime())
      .slice(0, limit);

    // Add sequential integrity (chain hash over sorted entries)
    let prevHash = '0000000000000000';
    for (const entry of all) {
      const data = `${prevHash}|${entry.id}|${entry.action_type}|${entry.occurred_at}|${entry.hostname}|${entry.detail}`;
      const chainHash = createHash('sha256').update(data).digest('hex').slice(0, 16);
      entry.chain_hash = chainHash;
      prevHash = chainHash;
    }

    return all;
  });

  app.get('/api/audit', { preHandler: requireAuth }, async (req: any, reply) => {
    const cid = req.user.role === 'superadmin' ? null : req.user.client_id;
    const limit = Math.min(Number((req.query as any).limit ?? 100), 1000);
    const offset = Number((req.query as any).offset ?? 0);
    const resource = (req.query as any).resource || (req.query as any).machine;
    const action = (req.query as any).action;

    let whereClause = '';
    const params: any[] = [];
    const conditions: string[] = [];

    if (cid) {
      conditions.push('client_id = ?');
      params.push(cid);
    }

    if (resource && resource !== 'all') {
      conditions.push('(resource_id LIKE ? OR details LIKE ?)');
      params.push(`%${resource}%`, `%${resource}%`);
    }
    if (action && action !== 'all') {
      conditions.push('action = ?');
      params.push(action);
    }

    if (conditions.length > 0) {
      whereClause = ' WHERE ' + conditions.join(' AND ');
    }

    const query = `SELECT id, actor_type, actor_id, actor_id as user_id, actor_name, client_id, action, resource_id, resource_id as resource, details, actor_ip, actor_ip as ip, integrity_hash, created_at FROM audit_log ${whereClause} ORDER BY id DESC LIMIT ? OFFSET ?`;
    const countQuery = `SELECT COUNT(*) as n FROM audit_log ${whereClause}`;

    const [rows]: any = await db.execute(query, [...params, limit, offset]);
    const [total]: any = await db.execute(countQuery, params);
    return reply.send({ events: rows, total: total[0]?.n ?? 0 });
  });

  // Lista de máquinas distintas presentes nos logs de auditoria
  app.get('/api/audit/machines', { preHandler: requireAuth }, async (req: any) => {
    const cid = req.user.role === 'superadmin' ? null : req.user.client_id;
    const [rows]: any = await db.execute(
      `SELECT DISTINCT resource_id as machine_name FROM audit_log WHERE resource_id IS NOT NULL AND resource_id != '' ${cid ? 'AND client_id = ?' : ''} ORDER BY resource_id ASC LIMIT 100`,
      cid ? [cid] : []
    );
    return rows.map((r: any) => r.machine_name);
  });

  app.get('/api/audit/verify', { preHandler: requireAuth }, async (req: any) => {
    const cid = req.user.role === 'superadmin' ? null : req.user.client_id;
    const [rows]: any = await db.execute(
      `SELECT id, integrity_hash, prev_hash FROM audit_log ${cid ? 'WHERE client_id = ?' : ''} ORDER BY id ASC`,
      cid ? [cid] : []
    );
    if (rows.length === 0) return { valid: true, brokenAt: null };
    let expectedPrev = '0'.repeat(64);
    for (const row of rows) {
      if ((row.prev_hash ?? '') !== expectedPrev) return { valid: false, brokenAt: row.id };
      expectedPrev = row.integrity_hash ?? '';
    }
    return { valid: true, brokenAt: null };
  });
};
