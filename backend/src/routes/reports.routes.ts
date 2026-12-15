// backend/src/routes/reports.routes.ts
// Spektr RMM — Executive & Analytics Reports
import { FastifyPluginAsync } from 'fastify';
import { db, requireAuth, agentSockets, signCommand, validate, insertAudit, ExecutiveScheduleSchema } from '../lib/context';
import { sendExecutiveDigestNow } from '../lib/executive-email';

export const reportsRoutes: FastifyPluginAsync = async (app) => {
  app.get('/api/reports/overview', { preHandler: requireAuth }, async (req: any) => {
    const cid = req.user.role === 'superadmin' ? null : req.user.client_id;
    const [machines] = await db.execute(
      `SELECT COUNT(*) as total,SUM(status='online') as online,SUM(status='offline') as offline FROM machines WHERE deleted_at IS NULL AND status!='inactive' ${cid ? 'AND client_id=?' : ''}`,
      cid ? [cid] : []
    ) as any;
    const [telemetry] = await db.execute(
      `SELECT AVG(t.cpu_usage_pct) as avg_cpu,MAX(t.cpu_usage_pct) as max_cpu,AVG(t.ram_usage_pct) as avg_ram
       FROM telemetry t ${cid ? 'INNER JOIN machines m ON m.id=t.machine_id' : ''}
       WHERE t.recorded_at>=NOW()-INTERVAL 24 HOUR ${cid ? 'AND m.client_id=?' : ''}`,
      cid ? [cid] : []
    ) as any;
    const [alerts] = await db.execute(
      `SELECT COUNT(*) as total FROM ai_predictions ap ${cid ? 'INNER JOIN machines m ON m.id=ap.machine_id' : ''}
       WHERE ap.is_resolved=0 ${cid ? 'AND m.client_id=?' : ''}`,
      cid ? [cid] : []
    ) as any;
    const [deploys] = await db.execute(
      `SELECT COUNT(*) as total,SUM(dt.status='success') as success,SUM(dt.status='error') as errors
       FROM deploy_targets dt ${cid ? 'INNER JOIN machines m ON m.id=dt.machine_id' : ''}
       WHERE dt.started_at>=NOW()-INTERVAL 7 DAY ${cid ? 'AND m.client_id=?' : ''}`,
      cid ? [cid] : []
    ) as any;
    const [scripts] = await db.execute(
      `SELECT COUNT(*) as total,SUM(se.status='success') as success,SUM(se.status='error') as errors
       FROM script_executions se ${cid ? 'INNER JOIN machines m ON m.id=se.machine_id' : ''}
       WHERE se.created_at>=NOW()-INTERVAL 7 DAY ${cid ? 'AND m.client_id=?' : ''}`,
      cid ? [cid] : []
    ) as any;
    return { machines: machines[0], telemetry: telemetry[0], alerts: alerts[0], deploys: deploys[0], scripts: scripts[0] };
  });

  app.get('/api/reports/telemetry', { preHandler: requireAuth }, async (req: any) => {
    const cid = req.user.role === 'superadmin' ? null : req.user.client_id;
    const { machine_id, group_id, period } = req.query as any;
    const hours = period === '7d' ? 168 : period === '30d' ? 720 : 24;
    let join = '';
    const p: any[] = [];
    if (group_id) {
      join = `INNER JOIN machine_group_members mgm ON mgm.machine_id COLLATE utf8mb4_unicode_ci = t.machine_id COLLATE utf8mb4_unicode_ci AND mgm.group_id = ?`;
      p.push(group_id);
    }
    let q = `SELECT t.machine_id,AVG(t.cpu_usage_pct) as cpu,AVG(t.ram_usage_pct) as ram,DATE_FORMAT(t.recorded_at,'%Y-%m-%d %H:00:00') as hour
           FROM telemetry t ${join} ${cid ? 'INNER JOIN machines m ON m.id=t.machine_id' : ''}
           WHERE t.recorded_at>=NOW()-INTERVAL ${hours} HOUR`;
    if (cid) {
      q += ' AND m.client_id=?';
      p.push(cid);
    }
    if (machine_id) {
      q += ' AND t.machine_id=?';
      p.push(machine_id);
    }
    q += ' GROUP BY t.machine_id,hour ORDER BY hour ASC';
    const [r] = await db.execute(q, p) as any;
    return r;
  });

  app.get('/api/reports/inventory', { preHandler: requireAuth }, async (req: any) => {
    const cid = req.user.role === 'superadmin' ? null : req.user.client_id;
    const { scope, group_id, machine_id } = req.query as any;
    let join = '';
    const p: any[] = [];
    if (scope === 'group' && group_id) {
      join = `INNER JOIN machine_group_members mgm ON mgm.machine_id COLLATE utf8mb4_unicode_ci = m.id COLLATE utf8mb4_unicode_ci AND mgm.group_id = ?`;
      p.push(group_id);
    }
    let where = `WHERE m.deleted_at IS NULL AND m.status!='inactive'`;
    if (cid) {
      where += ` AND (m.client_id=? OR m.client_id IS NULL)`;
      p.push(cid);
    }
    if (scope === 'machine' && machine_id) {
      where += ` AND (m.id=? OR m.hostname=?)`;
      p.push(machine_id, machine_id);
    }

    const [r] = await db.execute(
      `SELECT m.id,m.hostname,m.os_name,m.status,m.last_seen,c.name as cpu_name,c.cores,c.logical_cores,m.ram_total_mb,
              (SELECT ROUND(SUM(size_gb),1) FROM disk_inventory d WHERE d.machine_id=m.id) as total_disk_gb,
              (SELECT COUNT(*) FROM software_inventory s WHERE s.machine_id=m.id) as software_count,m.agent_version
       FROM machines m ${join} LEFT JOIN cpu_inventory c ON c.machine_id=m.id
       ${where}
       ORDER BY m.hostname`,
      p
    ) as any;
    return r;
  });

  app.get('/api/reports/licenses', { preHandler: requireAuth }, async (req: any) => {
    const cid = req.user.role === 'superadmin' ? null : req.user.client_id;
    const { scope, group_id, machine_id } = req.query as any;

    let join = '';
    const params: any[] = [];
    if (scope === 'group' && group_id) {
      join = `INNER JOIN machine_group_members mgm ON (mgm.machine_id COLLATE utf8mb4_unicode_ci = m.id COLLATE utf8mb4_unicode_ci OR mgm.machine_id COLLATE utf8mb4_unicode_ci = m.hostname COLLATE utf8mb4_unicode_ci) AND mgm.group_id COLLATE utf8mb4_unicode_ci = ?`;
      params.push(group_id);
    }
    let where = `WHERE m.deleted_at IS NULL AND m.status != 'inactive'`;
    if (cid) {
      where += ` AND (m.client_id COLLATE utf8mb4_unicode_ci = ? OR m.client_id IS NULL)`;
      params.push(cid);
    }
    if (scope === 'machine' && machine_id) {
      where += ` AND (m.id COLLATE utf8mb4_unicode_ci = ? OR m.hostname COLLATE utf8mb4_unicode_ci = ?)`;
      params.push(machine_id, machine_id);
    }

    const [osLicenses] = await db.execute(
      `SELECT m.id, m.hostname, m.os_name, m.license, m.status, m.last_seen
       FROM machines m ${join} ${where} ORDER BY m.hostname`,
      [...params]
    ) as any;

    const [softwareRows] = await db.execute(
      `SELECT s.id, s.machine_id, m.hostname, s.name, s.version, s.publisher AS vendor, s.install_date
       FROM software_inventory s
       INNER JOIN machines m ON (m.id COLLATE utf8mb4_unicode_ci = s.machine_id COLLATE utf8mb4_unicode_ci OR m.hostname COLLATE utf8mb4_unicode_ci = s.machine_id COLLATE utf8mb4_unicode_ci)
       ${join} ${where}
       ORDER BY m.hostname, s.name`,
      [...params]
    ) as any;

    return { osLicenses: osLicenses || [], software: softwareRows || [] };
  });

  app.get('/api/reports/logins', { preHandler: requireAuth }, async (req: any) => {
    const cid = req.user.role === 'superadmin' ? null : req.user.client_id;
    const { scope, group_id, machine_id } = req.query as any;

    let join = '';
    const params: any[] = [];
    if (scope === 'group' && group_id) {
      join = `INNER JOIN machine_group_members mgm ON mgm.machine_id COLLATE utf8mb4_unicode_ci = m.id COLLATE utf8mb4_unicode_ci AND mgm.group_id COLLATE utf8mb4_unicode_ci = ?`;
      params.push(group_id);
    }
    let where = `WHERE m.deleted_at IS NULL AND m.status != 'inactive'`;
    if (cid) {
      where += ` AND (m.client_id COLLATE utf8mb4_unicode_ci = ? OR m.client_id IS NULL)`;
      params.push(cid);
    }
    if (scope === 'machine' && machine_id) {
      where += ` AND (m.id COLLATE utf8mb4_unicode_ci = ? OR m.hostname COLLATE utf8mb4_unicode_ci = ?)`;
      params.push(machine_id, machine_id);
    }

    const [machines] = await db.execute(
      `SELECT m.id, m.hostname, m.current_user, m.last_logins, m.status, m.last_seen
       FROM machines m ${join} ${where} ORDER BY m.hostname`,
      [...params]
    ) as any;

    const loginEntries: any[] = [];
    const cleanUser = (u: any) => String(u ?? '').toLowerCase().replace(/^.*[\\\/]/, '').trim();

    for (const m of machines) {
      let parsed: any[] = [];
      if (m.last_logins) {
        try {
          parsed = typeof m.last_logins === 'string' ? JSON.parse(m.last_logins) : m.last_logins;
        } catch {}
      }
      if (Array.isArray(parsed) && parsed.length > 0) {
        for (const entry of parsed) {
          const entryU = cleanUser(entry.user);
          const currentU = cleanUser(m.current_user);
          const isCurrent = (currentU !== '' && entryU !== '' && currentU === entryU) ||
            (m.current_user && entry.user && String(entry.user).toLowerCase().includes(currentU));

          loginEntries.push({
            machine_id: m.id,
            hostname: m.hostname,
            user: entry.user,
            type: entry.type || 'interactive',
            time: entry.time,
            is_current: Boolean(isCurrent),
            status: m.status,
          });
        }
      } else if (m.current_user) {
        loginEntries.push({
          machine_id: m.id,
          hostname: m.hostname,
          user: m.current_user,
          type: 'interactive',
          time: m.last_seen,
          is_current: true,
          status: m.status,
        });
      }
    }

    loginEntries.sort((a, b) => new Date(b.time || 0).getTime() - new Date(a.time || 0).getTime());
    return loginEntries;
  });

  app.get('/api/reports/rankings', { preHandler: requireAuth }, async (req: any) => {
    const cid = req.user.role === 'superadmin' ? null : req.user.client_id;
    const p = cid ? [cid] : [];
    const [cpu] = await db.execute(`SELECT m.hostname,m.id,AVG(t.cpu_usage_pct) as value FROM telemetry t INNER JOIN machines m ON m.id=t.machine_id WHERE t.recorded_at>=NOW()-INTERVAL 24 HOUR ${cid ? 'AND m.client_id=?' : ''} GROUP BY m.id,m.hostname ORDER BY value DESC LIMIT 10`, p) as any;
    const [ram] = await db.execute(`SELECT m.hostname,m.id,AVG(t.ram_usage_pct) as value FROM telemetry t INNER JOIN machines m ON m.id=t.machine_id WHERE t.recorded_at>=NOW()-INTERVAL 24 HOUR ${cid ? 'AND m.client_id=?' : ''} GROUP BY m.id,m.hostname ORDER BY value DESC LIMIT 10`, p) as any;
    const [disk] = await db.execute(`SELECT m.hostname,m.id,ROUND(SUM(d.size_gb),1) as value FROM disk_inventory d INNER JOIN machines m ON m.id=d.machine_id ${cid ? 'WHERE m.client_id=?' : ''} GROUP BY m.id,m.hostname ORDER BY value DESC LIMIT 10`, p) as any;
    const [offline] = await db.execute(`SELECT hostname,id,last_seen,TIMESTAMPDIFF(HOUR,last_seen,NOW()) as hours_offline FROM machines WHERE status='offline' AND deleted_at IS NULL ${cid ? 'AND client_id=?' : ''} ORDER BY hours_offline DESC LIMIT 10`, p) as any;
    const [sw] = await db.execute(`SELECT m.hostname,m.id,COUNT(s.id) as value FROM software_inventory s INNER JOIN machines m ON m.id=s.machine_id ${cid ? 'WHERE m.client_id=?' : ''} GROUP BY m.id,m.hostname ORDER BY value DESC LIMIT 10`, p) as any;
    return { cpu, ram, disk, offline, software: sw };
  });

  app.get('/api/reports/compare', { preHandler: requireAuth }, async (req: any) => {
    const cid = req.user.role === 'superadmin' ? null : req.user.client_id;
    const { ids } = req.query as any;
    if (!ids) return [];
    const machineIds = ids.split(',');
    const params: any[] = [...machineIds];
    if (cid) params.push(cid);
    const [r] = await db.execute(
      `SELECT m.id,m.hostname,m.os_name,m.status,c.name as cpu_name,c.cores,m.ram_total_mb,ROUND(SUM(d.size_gb),1) as total_disk_gb,AVG(t.cpu_usage_pct) as avg_cpu_24h,AVG(t.ram_usage_pct) as avg_ram_24h,COUNT(DISTINCT s.id) as software_count
       FROM machines m LEFT JOIN cpu_inventory c ON c.machine_id=m.id LEFT JOIN disk_inventory d ON d.machine_id=m.id
       LEFT JOIN telemetry t ON t.machine_id=m.id AND t.recorded_at>=NOW()-INTERVAL 24 HOUR LEFT JOIN software_inventory s ON s.machine_id=m.id
       WHERE m.id IN (${machineIds.map(() => '?').join(',')}) ${cid ? 'AND m.client_id=?' : ''}
       GROUP BY m.id,m.hostname,m.os_name,m.status,c.name,c.cores,m.ram_total_mb`,
      params
    ) as any;
    return r;
  });

  app.get('/api/reports/history', { preHandler: requireAuth }, async (req: any) => {
    const cid = req.user.role === 'superadmin' ? null : req.user.client_id;
    const { type, days } = req.query as any;
    const d = Math.max(1, Math.min(365, parseInt(days ?? '7', 10) || 7));
    if (type === 'deploys') {
      const [r] = await db.execute(
        `SELECT j.name,j.created_at,m.hostname,t.status,t.exit_code,t.started_at,t.finished_at
         FROM deploy_jobs j LEFT JOIN deploy_targets t ON t.job_id=j.id LEFT JOIN machines m ON m.id=t.machine_id
         WHERE j.created_at>=NOW()-INTERVAL ${d} DAY ${cid ? 'AND m.client_id=?' : ''}
         ORDER BY j.created_at DESC LIMIT 200`,
        cid ? [cid] : []
      ) as any;
      return r;
    }
    const [r] = await db.execute(
      `SELECT sc.name as script_name,s.shell,m.hostname,se.status,se.exit_code,se.output,se.started_at,se.finished_at
       FROM script_executions se LEFT JOIN scripts s ON s.id=se.script_id LEFT JOIN script_schedules sc ON sc.id=se.schedule_id LEFT JOIN machines m ON m.id=se.machine_id
       WHERE se.created_at>=NOW()-INTERVAL ${d} DAY ${cid ? 'AND m.client_id=?' : ''}
       ORDER BY se.created_at DESC LIMIT 200`,
      cid ? [cid] : []
    ) as any;
    return r;
  });

  // ══════════════════════════════════════════════════════════════
  // SEGURANÇA & COMPLIANCE (Postura de Endpoints + Métricas Executivas)
  // ══════════════════════════════════════════════════════════════
  app.get('/api/reports/compliance', { preHandler: requireAuth }, async (req: any) => {
    const cid = req.user.role === 'superadmin' ? null : req.user.client_id;
    const whereClient = cid ? 'AND m.client_id=?' : '';
    const clientParams = cid ? [cid] : [];

    const [
      [rows],
      [kbRows],
      [tpRows],
      [mwRows],
      [auditRows],
    ]: any = await Promise.all([
      db.execute(
        `SELECT m.id, m.hostname, m.status, m.os_name, m.agent_version, m.last_seen,
                sp.score, sp.bitlocker_enabled, sp.bitlocker_status,
                sp.antivirus_name, sp.antivirus_enabled, sp.antivirus_up_to_date,
                sp.firewall_domain, sp.firewall_private, sp.firewall_public,
                sp.uac_enabled, sp.rdp_nla_enabled,
                sp.open_ports_json, sp.risk_flags_json, sp.collected_at
         FROM machines m
         LEFT JOIN machine_security_posture sp ON sp.machine_id = m.id
         WHERE m.deleted_at IS NULL AND m.status NOT IN ('inactive','archived') ${whereClient}
         ORDER BY COALESCE(sp.score, -1) ASC, m.hostname ASC`,
        clientParams
      ),
      db.execute(
        `SELECT COUNT(*) as cnt FROM machine_patches mp
         INNER JOIN machines m ON m.id = mp.machine_id
         WHERE m.deleted_at IS NULL AND m.status NOT IN ('inactive','archived') ${whereClient}`,
        clientParams
      ).catch(() => [[{ cnt: 0 }]]),
      db.execute(
        `SELECT COUNT(*) as cnt FROM machine_third_party_patches tp
         INNER JOIN machines m ON m.id = tp.machine_id
         WHERE m.deleted_at IS NULL AND m.status NOT IN ('inactive','archived') ${whereClient}`,
        clientParams
      ).catch(() => [[{ cnt: 0 }]]),
      db.execute(
        `SELECT COUNT(*) as cnt FROM maintenance_windows WHERE is_active=1 ${cid ? 'AND client_id=?' : ''}`,
        clientParams
      ).catch(() => [[{ cnt: 0 }]]),
      db.execute(
        `SELECT
           SUM(action LIKE '%usb%') as usb_events,
           SUM(action LIKE '%hardware%' OR action LIKE '%hash%') as hw_events
         FROM audit_log
         WHERE created_at >= NOW() - INTERVAL 30 DAY ${cid ? 'AND client_id=?' : ''}`,
        clientParams
      ).catch(() => [[{ usb_events: 0, hw_events: 0 }]]),
    ]);

    const list = (rows || []).map((r: any) => {
      let openPorts: number[] = [];
      let riskFlags: string[] = [];
      try { openPorts = r.open_ports_json ? JSON.parse(r.open_ports_json) : []; } catch {}
      try { riskFlags = r.risk_flags_json ? JSON.parse(r.risk_flags_json) : []; } catch {}
      return {
        id: r.id,
        hostname: r.hostname,
        status: r.status,
        os_name: r.os_name,
        agent_version: r.agent_version,
        audited: r.collected_at != null,
        score: r.score != null ? Number(r.score) : null,
        bitlocker_enabled: Boolean(r.bitlocker_enabled),
        bitlocker_status: r.bitlocker_status || 'Não auditado',
        antivirus_name: r.antivirus_name || 'Não auditado',
        antivirus_enabled: Boolean(r.antivirus_enabled),
        antivirus_up_to_date: Boolean(r.antivirus_up_to_date),
        firewall_ok: Boolean(r.firewall_domain && r.firewall_private && r.firewall_public),
        firewall_domain: Boolean(r.firewall_domain),
        firewall_private: Boolean(r.firewall_private),
        firewall_public: Boolean(r.firewall_public),
        uac_enabled: Boolean(r.uac_enabled),
        rdp_nla_enabled: Boolean(r.rdp_nla_enabled),
        open_ports: openPorts,
        risk_flags: riskFlags,
        collected_at: r.collected_at,
      };
    });

    const audited = list.filter((m: any) => m.audited);
    const nAud = audited.length;
    const pctOf = (count: number) => (nAud > 0 ? Math.round((count / nAud) * 100) : 0);
    const avgScore = nAud > 0 ? Math.round(audited.reduce((a: number, m: any) => a + (m.score ?? 0), 0) / nAud) : 0;

    return {
      summary: {
        total_machines: list.length,
        audited_machines: nAud,
        avg_score: avgScore,
        bitlocker_pct: pctOf(audited.filter((m: any) => m.bitlocker_enabled).length),
        antivirus_pct: pctOf(audited.filter((m: any) => m.antivirus_enabled && m.antivirus_up_to_date).length),
        firewall_pct: pctOf(audited.filter((m: any) => m.firewall_ok).length),
        uac_pct: pctOf(audited.filter((m: any) => m.uac_enabled).length),
        pending_windows_kbs: Number(kbRows?.[0]?.cnt ?? 0),
        pending_third_party: Number(tpRows?.[0]?.cnt ?? 0),
        active_maintenance_windows: Number(mwRows?.[0]?.cnt ?? 0),
        usb_events_30d: Number(auditRows?.[0]?.usb_events ?? 0),
        hw_events_30d: Number(auditRows?.[0]?.hw_events ?? 0),
      },
      machines: list,
    };
  });

  app.post('/api/reports/compliance/scan', { preHandler: requireAuth }, async (req: any) => {
    const cid = req.user.role === 'superadmin' ? null : req.user.client_id;
    const [rows]: any = cid
      ? await db.execute(`SELECT id FROM machines WHERE client_id=? AND status='online'`, [cid])
      : await db.execute(`SELECT id FROM machines WHERE status='online'`);
    let triggered = 0;
    for (const row of rows || []) {
      const sock = agentSockets.get(row.id);
      if (sock && sock.readyState === sock.OPEN) {
        try {
          sock.send(JSON.stringify(signCommand('scan_security_posture', {})));
          triggered++;
        } catch {}
      }
    }
    return { ok: true, triggered };
  });

  // ══════════════════════════════════════════════════════════════
  // RELATÓRIO EXECUTIVO MENSAL AUTOMÁTICO POR E-MAIL
  // ══════════════════════════════════════════════════════════════
  app.get('/api/reports/executive/schedule', { preHandler: requireAuth }, async (req: any) => {
    const cid = req.user?.client_id || 'default';
    const [rows]: any = await db.execute(
      `SELECT client_id, enabled, day_of_month, recipients, msp_name, hourly_rate, last_sent_at
       FROM executive_report_schedules WHERE client_id=? LIMIT 1`,
      [cid]
    ).catch(() => [[]]);
    const row = rows?.[0];
    if (!row) {
      return {
        client_id: cid,
        enabled: false,
        day_of_month: 1,
        recipients: req.user?.email || '',
        msp_name: 'Spektr RMM',
        hourly_rate: 120,
        last_sent_at: null,
        smtp_configured: Boolean(process.env.SMTP_HOST),
      };
    }
    return {
      ...row,
      enabled: Boolean(row.enabled),
      hourly_rate: Number(row.hourly_rate ?? 120),
      smtp_configured: Boolean(process.env.SMTP_HOST),
    };
  });

  app.put('/api/reports/executive/schedule', { preHandler: requireAuth }, async (req: any, reply) => {
    const v = validate(ExecutiveScheduleSchema, req.body);
    if ('error' in v) return reply.status(400).send({ error: v.error });
    const cid = req.user?.client_id || 'default';
    const d = v.data;
    await db.execute(
      `INSERT INTO executive_report_schedules (client_id, enabled, day_of_month, recipients, msp_name, hourly_rate)
       VALUES (?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         enabled=VALUES(enabled), day_of_month=VALUES(day_of_month),
         recipients=VALUES(recipients), msp_name=VALUES(msp_name),
         hourly_rate=VALUES(hourly_rate), updated_at=NOW()`,
      [cid, d.enabled ? 1 : 0, d.day_of_month, d.recipients, d.msp_name, d.hourly_rate]
    );
    await insertAudit({
      userId: req.user?.id ?? 'system',
      clientId: cid,
      action: 'executive_report_schedule_updated',
      resource: cid,
      details: { enabled: d.enabled, day_of_month: d.day_of_month, recipients: d.recipients },
      ip: req.ip,
    }).catch(() => {});
    return { ok: true };
  });

  app.post('/api/reports/executive/send-now', { preHandler: requireAuth }, async (req: any, reply) => {
    const cid = req.user?.client_id || 'default';
    const rawRecip = String(req.body?.recipients ?? '').trim();
    let recips = rawRecip.split(/[,;\s]+/).filter(Boolean);
    let mspName = String(req.body?.msp_name ?? '').trim() || 'Spektr RMM';
    let hourlyRate = Number(req.body?.hourly_rate ?? 120) || 120;

    if (recips.length === 0) {
      const [rows]: any = await db.execute(
        `SELECT recipients, msp_name, hourly_rate FROM executive_report_schedules WHERE client_id=? LIMIT 1`,
        [cid]
      ).catch(() => [[]]);
      if (rows?.[0]?.recipients) {
        recips = String(rows[0].recipients).split(/[,;\s]+/).filter(Boolean);
        mspName = rows[0].msp_name || mspName;
        hourlyRate = Number(rows[0].hourly_rate ?? hourlyRate);
      } else if (req.user?.email) {
        recips = [req.user.email];
      }
    }
    if (recips.length === 0) {
      return reply.status(400).send({ error: 'Informe ao menos um e-mail destinatário válido.' });
    }
    const res = await sendExecutiveDigestNow(cid, recips, { mspName, hourlyRate });
    return {
      ok: res.ok,
      sent: res.sent,
      smtp_configured: Boolean(process.env.SMTP_HOST),
      recipients: res.recipients,
      digest: res.digest,
    };
  });
};
