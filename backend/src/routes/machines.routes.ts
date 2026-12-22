// backend/src/routes/machines.routes.ts
// Spektr RMM — Machines, Telemetry, Remote Desktop (RDP), Remote Terminal, Process Management & Resilience
import { FastifyPluginAsync } from 'fastify';
import { randomUUID, createHash } from 'crypto';
import {
  db,
  requireAuth,
  agentSockets,
  sessionCallbacks,
  rdpBinarySockets,
  rdpLastKeyframe,
  agentRequest,
  signCommand,
  verifyToken,
  insertAudit,
  validate,
  MachineLocationSchema,
  TerminalStartSchema,
  TerminalCommandSchema,
  TerminalEndSchema,
  RdpStartSchema,
  RdpInputSchema,
  RdpClipboardGetSchema,
  RdpClipboardSetSchema,
  RdpStopSchema,
  RdpMonitorSchema,
  RdpFileUploadSchema,
  RdpCurtainSchema,
  RdpQualitySchema,
  RdpChatSchema,
  RdpInputLockSchema,
  ResilienceRuleSchema,
} from '../lib/context';

async function assertMachineOwnership(machineId: string, user: any, reply: any): Promise<boolean> {
  if (user?.role === 'superadmin') return true;
  const cid = user?.client_id;
  if (!cid) return true;
  const [rows]: any = await db.execute('SELECT id FROM machines WHERE id=? AND client_id=?', [machineId, cid]);
  if (!rows || !rows.length) {
    reply.status(403).send({ error: 'Acesso negado: endpoint não pertence à sua organização' });
    return false;
  }
  return true;
}

function hasLiveAgentSocket(machineId: string): boolean {
  const s = agentSockets.get(machineId);
  return !!s && s.readyState === 1;
}

function reconcileMachineRows(rows: any[]): any[] {
  const staleOnlineIds: string[] = [];
  const result = rows.map((row) => {
    const live = hasLiveAgentSocket(row.id);
    if (row.status === 'online' && !live) {
      staleOnlineIds.push(row.id);
      return { ...row, status: 'offline' };
    }
    if (row.status === 'offline' && live) {
      return { ...row, status: 'online' };
    }
    return row;
  });
  if (staleOnlineIds.length > 0) {
    const placeholders = staleOnlineIds.map(() => '?').join(',');
    db.execute(
      `UPDATE machines SET status='offline' WHERE status='online' AND id IN (${placeholders})`,
      staleOnlineIds,
    ).catch(() => {});
  }
  return result;
}

export const machinesRoutes: FastifyPluginAsync = async (app) => {
  // ══════════════════════════════════════════════════════════════
  // MÁQUINAS (tenant-aware)
  // ══════════════════════════════════════════════════════════════
  app.get('/api/machines', { preHandler: requireAuth }, async (req: any) => {
    const cid = req.user.role === 'superadmin' ? null : req.user.client_id;
    try {
      const [rows] = await db.execute(`
        SELECT id,hostname,os_name,os_version,cpu_model,ram_total_mb,hardware_hash,status,last_seen,created_at
        FROM machines WHERE deleted_at IS NULL AND status!='inactive' ${cid ? 'AND client_id=?' : ''}
        ORDER BY last_seen DESC
      `, cid ? [cid] : []) as any;
      return reconcileMachineRows(Array.isArray(rows) ? rows : []);
    } catch (_) {
      try {
        const [rows] = await db.execute(`
          SELECT id,hostname,os_name,os_version,cpu_model,ram_total_mb,hardware_hash,status,last_seen,created_at
          FROM machines WHERE status!='inactive' ${cid ? 'AND client_id=?' : ''}
          ORDER BY last_seen DESC
        `, cid ? [cid] : []) as any;
        return reconcileMachineRows(Array.isArray(rows) ? rows : []);
      } catch {
        return [];
      }
    }
  });

  app.get('/api/machines/inactive', { preHandler: requireAuth }, async (req: any) => {
    const cid = req.user.role === 'superadmin' ? null : req.user.client_id;
    try {
      const [rows] = await db.execute(`
        SELECT id,hostname,os_name,cpu_model,ram_total_mb,status,last_seen,deleted_at,created_at
        FROM machines WHERE (status='inactive' OR deleted_at IS NOT NULL) ${cid ? 'AND client_id=?' : ''}
        ORDER BY updated_at DESC
      `, cid ? [cid] : []);
      return rows;
    } catch (_) {
      try {
        const [rows] = await db.execute(`
          SELECT id,hostname,os_name,cpu_model,ram_total_mb,status,last_seen,created_at
          FROM machines WHERE status='inactive' ${cid ? 'AND client_id=?' : ''}
          ORDER BY updated_at DESC
        `, cid ? [cid] : []);
        return rows;
      } catch {
        return [];
      }
    }
  });

  app.get('/api/machines/locations', { preHandler: requireAuth }, async (req: any) => {
    const cid = req.user.role === 'superadmin' ? null : req.user.client_id;
    const cidFilter = cid ? 'AND m.client_id COLLATE utf8mb4_unicode_ci =?' : '';

    // Auto-geocoding em background para máquinas sem coordenadas que possuem IP público
    try {
      const [unlocated]: any = await db.execute(
        `SELECT id, public_ip FROM machines WHERE (latitude IS NULL OR latitude = 0) AND public_ip IS NOT NULL AND public_ip != '' AND public_ip != '127.0.0.1' LIMIT 5`
      );
      for (const un of unlocated) {
        try {
          const res = await fetch(`https://ipwho.is/${encodeURIComponent(un.public_ip)}`, {
            signal: AbortSignal.timeout(4000),
          });
          if (res.ok) {
            const geo: any = await res.json();
            if (geo && geo.success && geo.latitude && geo.longitude) {
              await db.execute(
                `UPDATE machines SET latitude=?, longitude=?, city=?, region=?, country=?, isp=?, location_source='ip' WHERE id=?`,
                [geo.latitude, geo.longitude, geo.city ?? null, geo.region ?? null, geo.country ?? 'Brazil', geo.connection?.isp ?? null, un.id]
              );
            }
          }
        } catch {}
      }
    } catch {}

    const [rows] = await db.execute(`
      SELECT m.id,m.hostname,m.status,m.public_ip,m.city,m.region,m.country,m.country_code,m.isp,m.last_seen,
        -- Priority: 1. Manual GPS Coords (location_source='gps') > 2. Group Coords > 3. Machine IP Coords > 4. Default Fallback
        COALESCE(
          CASE WHEN m.latitude IS NOT NULL AND m.latitude != 0 AND m.location_source = 'gps' THEN m.latitude END,
          (SELECT mg2.latitude FROM machine_groups mg2 INNER JOIN machine_group_members mgm2 ON mgm2.group_id COLLATE utf8mb4_unicode_ci = mg2.id COLLATE utf8mb4_unicode_ci WHERE mgm2.machine_id COLLATE utf8mb4_unicode_ci = m.id COLLATE utf8mb4_unicode_ci AND mg2.latitude IS NOT NULL AND mg2.latitude != 0 LIMIT 1),
          CASE WHEN m.latitude IS NOT NULL AND m.latitude != 0 THEN m.latitude END,
          -15.7798
        ) as latitude,
        COALESCE(
          CASE WHEN m.longitude IS NOT NULL AND m.longitude != 0 AND m.location_source = 'gps' THEN m.longitude END,
          (SELECT mg2.longitude FROM machine_groups mg2 INNER JOIN machine_group_members mgm2 ON mgm2.group_id COLLATE utf8mb4_unicode_ci = mg2.id COLLATE utf8mb4_unicode_ci WHERE mgm2.machine_id COLLATE utf8mb4_unicode_ci = m.id COLLATE utf8mb4_unicode_ci AND mg2.longitude IS NOT NULL AND mg2.longitude != 0 LIMIT 1),
          CASE WHEN m.longitude IS NOT NULL AND m.longitude != 0 THEN m.longitude END,
          -47.9331
        ) as longitude,
        CASE
          WHEN m.latitude IS NOT NULL AND m.latitude != 0 AND m.location_source='gps' THEN 'gps'
          WHEN (SELECT mg2.latitude FROM machine_groups mg2 INNER JOIN machine_group_members mgm2 ON mgm2.group_id COLLATE utf8mb4_unicode_ci = mg2.id COLLATE utf8mb4_unicode_ci WHERE mgm2.machine_id COLLATE utf8mb4_unicode_ci = m.id COLLATE utf8mb4_unicode_ci AND mg2.latitude IS NOT NULL AND mg2.latitude != 0 LIMIT 1) IS NOT NULL THEN 'group'
          WHEN m.latitude IS NOT NULL AND m.latitude != 0 THEN 'ip'
          ELSE 'ip_approx'
        END as location_source,
        (SELECT mg2.name FROM machine_groups mg2 INNER JOIN machine_group_members mgm2 ON mgm2.group_id COLLATE utf8mb4_unicode_ci = mg2.id COLLATE utf8mb4_unicode_ci WHERE mgm2.machine_id COLLATE utf8mb4_unicode_ci = m.id COLLATE utf8mb4_unicode_ci LIMIT 1) as group_name,
        (SELECT mg2.address FROM machine_groups mg2 INNER JOIN machine_group_members mgm2 ON mgm2.group_id COLLATE utf8mb4_unicode_ci = mg2.id COLLATE utf8mb4_unicode_ci WHERE mgm2.machine_id COLLATE utf8mb4_unicode_ci = m.id COLLATE utf8mb4_unicode_ci LIMIT 1) as group_address
      FROM machines m
      WHERE m.deleted_at IS NULL AND m.status!='inactive' ${cidFilter}
      ORDER BY m.last_seen DESC
    `, cid ? [cid] : []) as any;
    return rows;
  });

  app.get('/api/machines/:id', { preHandler: requireAuth }, async (req: any, reply) => {
    const { id } = req.params;
    const cid = req.user.role === 'superadmin' ? null : req.user.client_id;
    const [machines] = await db.execute(
      `SELECT id, client_id, hostname, os_name, os_version, os_arch, cpu_model, ram_total_mb,
              hardware_hash, previous_hash, hash_changed_at, agent_version, agent_update_target,
              last_seen, \`current_user\`, last_logins, ip_address, latitude, longitude, location_source,
              public_ip, city, region, country, country_code, isp, volumes, license, status, uptime_hours,
              created_at, updated_at, deleted_at
       FROM machines WHERE id=? ${cid ? 'AND client_id=?' : ''}`,
      cid ? [id, cid] : [id]
    ) as any;
    if (!machines.length) return reply.status(404).send({ error: 'Not found' });
    const [
      [cpu], [bios], [board], [ram], [disks], [gpus], [network], [software], [latestTel]
    ]: any = await Promise.all([
      db.execute('SELECT id, machine_id, name, manufacturer, processor_id, cores, logical_cores, max_clock_mhz, architecture, socket, collected_at FROM cpu_inventory WHERE machine_id=?', [id]),
      db.execute('SELECT id, machine_id, manufacturer, version, serial_number, release_date, collected_at FROM bios_inventory WHERE machine_id=?', [id]),
      db.execute('SELECT id, machine_id, manufacturer, product, serial_number, version, collected_at FROM baseboard_inventory WHERE machine_id=?', [id]),
      db.execute('SELECT id, machine_id, slot, bank, capacity_mb, speed_mhz, manufacturer, serial_number, part_number, memory_type, voltage_v, collected_at FROM ram_inventory WHERE machine_id=? ORDER BY slot', [id]),
      db.execute('SELECT id, machine_id, device_id, model, serial_number, size_gb, interface_type, media_type, firmware, health_status, temperature_c, power_on_hours, wear_pct, smart_reallocated_sectors, smart_read_errors, smart_write_errors, collected_at FROM disk_inventory WHERE machine_id=? ORDER BY size_gb DESC', [id]),
      db.execute('SELECT id, machine_id, name, vram_mb, driver_version, pnp_device_id, collected_at FROM gpu_inventory WHERE machine_id=?', [id]),
      db.execute('SELECT id, machine_id, mac_address, description, network_name, adapter_type, ip_addresses, gateway, collected_at FROM network_inventory WHERE machine_id=?', [id]),
      db.execute('SELECT id, machine_id, name, version, publisher, install_date, size_kb, detected_at FROM software_inventory WHERE machine_id=? ORDER BY name', [id]),
      db.execute('SELECT uptime_hours, recorded_at FROM telemetry WHERE machine_id=? AND uptime_hours IS NOT NULL ORDER BY recorded_at DESC LIMIT 1', [id]).catch(() => [[]]),
    ]);
    const m = machines[0];
    if (latestTel && latestTel.length && latestTel[0].uptime_hours != null) {
      m.uptime_hours = latestTel[0].uptime_hours;
    }

    let volumes: any[] = [];
    if (m.volumes) {
      if (Array.isArray(m.volumes)) {
        volumes = m.volumes;
      } else if (typeof m.volumes === 'string') {
        try { volumes = JSON.parse(m.volumes); } catch {}
      }
    }
    let license: any = null;
    if (m.license) {
      license = typeof m.license === 'string' ? (() => { try { return JSON.parse(m.license); } catch { return null; } })() : m.license;
    }
    return { machine: m, cpu: cpu[0], bios: bios[0], baseboard: board[0], ram, disks, gpus, network, software, volumes, license };
  });

  app.get('/api/machines/:id/telemetry', { preHandler: requireAuth }, async (req: any) => {
    const { id } = req.params;
    const [rows] = await db.execute(
      `SELECT cpu_usage_pct,cpu_temp_c,ram_used_mb,ram_total_mb,ram_usage_pct,disk_usage,net_sent_kbps,net_recv_kbps,disk_read_mbps,disk_write_mbps,uptime_hours,recorded_at
       FROM telemetry WHERE machine_id=? ORDER BY recorded_at DESC LIMIT 60`,
      [id]
    );
    return rows;
  });

  app.patch('/api/machines/:id/deactivate', { preHandler: requireAuth }, async (req: any) => {
    await db.execute("UPDATE machines SET status='inactive',updated_at=NOW() WHERE id=?", [req.params.id]);
    return { ok: true };
  });

  app.patch('/api/machines/:id/restore', { preHandler: requireAuth }, async (req: any) => {
    await db.execute("UPDATE machines SET status='offline',deleted_at=NULL,updated_at=NOW() WHERE id=?", [req.params.id]);
    return { ok: true };
  });

  app.post('/api/machines/:id/archive', { preHandler: requireAuth }, async (req: any) => {
    const { id } = req.params;
    await db.execute("UPDATE machines SET status='archived',deleted_at=NOW(),updated_at=NOW() WHERE id=?", [id]);
    await insertAudit({
      userId: req.user?.id ?? 'system',
      clientId: req.user?.client_id ?? 'system',
      action: 'archive_machine',
      resource: id,
      details: { reason: 'manual_archive_ghost_protection' },
      ip: req.ip,
    });
    return { ok: true, id, status: 'archived' };
  });

  app.post('/api/machines/:id/unarchive', { preHandler: requireAuth }, async (req: any) => {
    const { id } = req.params;
    await db.execute("UPDATE machines SET status='offline',deleted_at=NULL,updated_at=NOW() WHERE id=?", [id]);
    await insertAudit({
      userId: req.user?.id ?? 'system',
      clientId: req.user?.client_id ?? 'system',
      action: 'unarchive_machine',
      resource: id,
      details: { reason: 'manual_unarchive' },
      ip: req.ip,
    });
    return { ok: true, id, status: 'offline' };
  });

  // Expurgo e arquivamento manual de endpoints órfãos / inativos (>30 dias) para cessar faturamento
  app.get('/api/machines/orphans-preview', { preHandler: requireAuth }, async (req: any) => {
    const cid = req.user.role === 'superadmin' ? null : req.user.client_id;
    const days = Math.max(1, Number(req.query?.days ?? 30));
    const [rows]: any = await db.execute(`
      SELECT id, hostname, os_name, status, last_seen, TIMESTAMPDIFF(DAY, last_seen, NOW()) as days_inactive
      FROM machines
      WHERE deleted_at IS NULL AND status != 'archived' AND (last_seen < NOW() - INTERVAL ? DAY OR last_seen IS NULL)
        ${cid ? 'AND client_id=?' : ''}
      ORDER BY last_seen ASC
    `, cid ? [days, cid] : [days]);
    return { days_threshold: days, count: rows.length, orphans: rows };
  });

  app.post('/api/machines/prune-orphans', { preHandler: requireAuth }, async (req: any) => {
    const cid = req.user.role === 'superadmin' ? null : req.user.client_id;
    const days = Math.max(1, Number(req.body?.days ?? 30));
    const [res]: any = await db.execute(`
      UPDATE machines
      SET status='archived', deleted_at=NOW(), updated_at=NOW()
      WHERE deleted_at IS NULL AND status != 'archived' AND (last_seen < NOW() - INTERVAL ? DAY OR last_seen IS NULL)
        ${cid ? 'AND client_id=?' : ''}
    `, cid ? [days, cid] : [days]);

    await insertAudit({
      userId: req.user?.id ?? 'system',
      clientId: req.user?.client_id ?? 'system',
      action: 'prune_orphans',
      resource: 'machines',
      details: { days_threshold: days, archived_count: res.affectedRows ?? 0 },
      ip: req.ip,
    });

    return {
      ok: true,
      archived_count: res.affectedRows ?? 0,
      days_threshold: days,
      message: `${res.affectedRows ?? 0} máquinas órfãs arquivadas com sucesso. Faturamento cessado para esses endpoints.`
    };
  });

  app.delete('/api/machines/:id', { preHandler: requireAuth }, async (req: any) => {
    await db.execute("UPDATE machines SET deleted_at=NOW(),updated_at=NOW() WHERE id=?", [req.params.id]);
    return { ok: true };
  });

  const updateLocationHandler = async (req: any, reply: any) => {
    try {
      const v = validate(MachineLocationSchema, req.body);
      if ('error' in v) return reply.status(400).send({ error: v.error });
      const { latitude, longitude } = v.data;
      const targetId = String(req.params.id || '').trim();
      const [res] = await db.execute(
        "UPDATE machines SET latitude=?,longitude=?,location_source='gps' WHERE id=? OR hostname=?",
        [latitude, longitude, targetId, targetId]
      ) as any;
      return { ok: true, id: targetId, latitude, longitude, affected: res?.affectedRows ?? 1 };
    } catch (err: any) {
      req.log?.error?.(`[LOCATION] Falha ao salvar localização: ${err?.message || err}`);
      return reply.status(500).send({ error: `Erro ao salvar localização: ${err?.message || err}` });
    }
  };

  app.patch('/api/machines/:id/location', { preHandler: requireAuth }, updateLocationHandler);
  app.post('/api/machines/:id/location', { preHandler: requireAuth }, updateLocationHandler);
  app.put('/api/machines/:id/location', { preHandler: requireAuth }, updateLocationHandler);

  // Serviço proxy de geocodificação sem CORS/rate-limit de navegador
  app.get('/api/geocode', { preHandler: requireAuth }, async (req: any, reply) => {
    const q = String(req.query?.q || '').trim();
    if (!q) return reply.status(400).send({ error: 'Parâmetro de busca obrigatório' });

    // Shortcuts diretos instantâneos para regiões do DF / Sede da Objetiva
    if (/\bSTRC\b/i.test(q)) {
      return {
        ok: true,
        lat: -15.7801,
        lon: -47.9292,
        displayName: 'STRC - Setor de Transporte Regional de Cargas, Brasília - DF, Brasil',
      };
    }
    if (/\bSIA\b/i.test(q)) {
      return {
        ok: true,
        lat: -15.8236,
        lon: -47.9547,
        displayName: 'SIA - Setor de Indústria e Abastecimento, Brasília - DF, Brasil',
      };
    }
    if (/\bSAAN\b/i.test(q)) {
      return {
        ok: true,
        lat: -15.7533,
        lon: -47.9174,
        displayName: 'SAAN - Setor de Armazenagem e Abastecimento Norte, Brasília - DF, Brasil',
      };
    }
    if (/\bSCIA\b/i.test(q)) {
      return {
        ok: true,
        lat: -15.7958,
        lon: -47.9869,
        displayName: 'SCIA - Setor Complementar de Indústria e Abastecimento, Brasília - DF, Brasil',
      };
    }

    const query = q;
    const cleanBase = query.split(',')[0].trim();
    const queryVariants = [
      query,
      query + ', Brasil',
      cleanBase + ', Brasília, DF, Brasil',
      cleanBase + ', Brasil',
    ].filter((v, idx, arr) => Boolean(v) && arr.indexOf(v) === idx);

    for (const candidate of queryVariants) {
      try {
        const url = `https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(candidate)}&countrycodes=br&limit=1`;
        const r = await fetch(url, {
          headers: {
            'User-Agent': 'SpektrRMM/2.50 (admin@spektr.com)',
            'Accept-Language': 'pt-BR,pt;q=0.9,en;q=0.8',
          },
          signal: AbortSignal.timeout(3500),
        });
        if (r.ok) {
          const data: any = await r.json();
          if (Array.isArray(data) && data.length > 0 && data[0].lat && data[0].lon) {
            return {
              ok: true,
              lat: parseFloat(data[0].lat),
              lon: parseFloat(data[0].lon),
              displayName: data[0].display_name,
            };
          }
        }
      } catch {}
    }

    if (/Brasília|Distrito Federal|DF\b/i.test(q)) {
      return {
        ok: true,
        lat: -15.7801,
        lon: -47.9292,
        displayName: 'Brasília - DF, Brasil',
      };
    }

    return reply.status(404).send({ error: 'Endereço não localizado pelo serviço de mapas' });
  });

  // Reinicialização segura do agente com assinatura Zero Trust HMAC
  app.post('/api/machines/:id/restart', { preHandler: requireAuth }, async (req: any, reply) => {
    if (!await assertMachineOwnership(req.params.id, req.user, reply)) return;
    const socket = agentSockets.get(req.params.id);
    if (!socket) return reply.code(404).send({ error: 'Agente offline' });
    const signed = signCommand('restart_service', {});
    socket.send(JSON.stringify(signed));
    return { ok: true, message: 'Reinicialização agendada — o serviço será reiniciado em ~3s' };
  });

  // Reinicialização segura da máquina (Windows) com assinatura Zero Trust HMAC
  app.post('/api/machines/:id/reboot-system', { preHandler: requireAuth }, async (req: any, reply) => {
    if (!await assertMachineOwnership(req.params.id, req.user, reply)) return;
    const socket = agentSockets.get(req.params.id);
    if (!socket) return reply.code(404).send({ error: 'Agente offline' });
    const signed = signCommand('reboot_machine', { reason: 'Reboot preventivo solicitado pelo administrador via Spektr RMM' });
    socket.send(JSON.stringify(signed));
    return { ok: true, message: 'Comando de reinicialização do Windows enviado com sucesso' };
  });

  // Desligamento seguro da máquina com assinatura Zero Trust HMAC
  // Compatível com agentes >= v2.50.64 (shutdown_machine nativo) e anteriores (fallback run_script assinado)
  app.post('/api/machines/:id/shutdown-system', { preHandler: requireAuth }, async (req: any, reply) => {
    if (!await assertMachineOwnership(req.params.id, req.user, reply)) return;
    const socket = agentSockets.get(req.params.id);
    if (!socket) return reply.code(404).send({ error: 'Agente offline' });

    const [rows]: any = await db.execute(
      'SELECT os_name, agent_version FROM machines WHERE id = ? LIMIT 1',
      [req.params.id]
    ).catch(() => [[]]);
    const row = rows?.[0];
    const verParts = String(row?.agent_version ?? '').replace(/^v/i, '').split('.').map((n: string) => parseInt(n, 10) || 0);
    const hasNativeShutdown =
      verParts[0] > 2 ||
      (verParts[0] === 2 && verParts[1] > 50) ||
      (verParts[0] === 2 && verParts[1] === 50 && (verParts[2] ?? 0) >= 64);

    let mode: 'native' | 'script_fallback' = 'native';
    if (hasNativeShutdown) {
      const signed = signCommand('shutdown_machine', { reason: 'Desligamento solicitado pelo administrador via Spektr RMM' });
      socket.send(JSON.stringify(signed));
    } else {
      mode = 'script_fallback';
      const isUnix = /linux|darwin|mac|ubuntu|debian|centos|fedora|rhel|alpine/i.test(String(row?.os_name ?? ''));
      const shell = isUnix ? 'bash' : 'cmd';
      const content = isUnix
        ? 'shutdown -h now'
        : 'shutdown.exe /s /f /t 10 /c "Desligamento solicitado pelo administrador via Spektr RMM"';
      const contentHash = createHash('sha256').update(content).digest('hex');
      const signed = signCommand('run_script', {
        exec_id: `shutdown-${randomUUID()}`,
        shell,
        content,
        content_hash: contentHash,
      });
      socket.send(JSON.stringify(signed));
    }

    await insertAudit({
      userId: req.user?.id ?? 'system',
      clientId: req.user?.client_id ?? 'system',
      action: 'machine_shutdown',
      resource: req.params.id,
      details: {
        operator: req.user?.name ?? 'Administrador',
        agent_version: row?.agent_version ?? null,
        dispatch_mode: mode,
      },
      ip: req.ip,
    });
    return { ok: true, mode, message: 'Comando de desligamento enviado com sucesso' };
  });

  // ══════════════════════════════════════════════════════════════
  // TERMINAL REMOTO
  // ══════════════════════════════════════════════════════════════
  app.post('/api/machines/:id/terminal/start', { preHandler: requireAuth }, async (req: any, reply) => {
    const { id } = req.params;
    if (!await assertMachineOwnership(id, req.user, reply)) return;
    const v = validate(TerminalStartSchema, req.body);
    if ('error' in v) return reply.status(400).send({ error: v.error });
    const { shell, mode, operator_name } = v.data;
    const socket = agentSockets.get(id);
    if (!socket || socket.readyState !== 1) return reply.status(404).send({ error: 'Agente offline' });

    const sessionId = randomUUID();
    const hash = createHash('sha256').update(`${sessionId}|${id}|${operator_name}|${new Date().toISOString()}`).digest('hex');
    await db.execute(
      `INSERT INTO remote_sessions (id,machine_id,technician_id,session_type,ip_address,log_hash,status) VALUES (?,?,?,'terminal','127.0.0.1',?,'active')`,
      [sessionId, id, req.user.id ?? 'admin', hash]
    );

    await insertAudit({
      userId: req.user?.id ?? 'system',
      clientId: req.user?.client_id ?? 'system',
      action: 'terminal_start',
      resource: id,
      details: { shell, operator_name: operator_name ?? req.user.name ?? 'Administrador', session_id: sessionId },
      ip: req.ip,
    });

    sessionCallbacks.set(sessionId + ':pending', {
      socket,
      shell,
      mode,
      operator_name: operator_name ?? req.user.name ?? 'Administrador',
    });
    return { session_id: sessionId };
  });

  app.post('/api/machines/:id/terminal/command', { preHandler: requireAuth }, async (req: any, reply) => {
    const { id } = req.params;
    if (!await assertMachineOwnership(id, req.user, reply)) return;
    const v = validate(TerminalCommandSchema, req.body);
    if ('error' in v) return reply.status(400).send({ error: v.error });
    const { session_id, command, sequence } = v.data;
    const socket = agentSockets.get(id);
    if (!socket || socket.readyState !== 1) return reply.status(404).send({ error: 'Agente offline' });

    const signed = signCommand('remote_command', { session_id, command, sequence });
    socket.send(JSON.stringify(signed));

    const hash = createHash('sha256').update(`${session_id}|${sequence}|${command}|${new Date().toISOString()}`).digest('hex');
    await db.execute(
      `INSERT INTO remote_commands (session_id,sequence,command_text,integrity_hash) VALUES (?,?,?,?)`,
      [session_id, sequence, command, hash]
    );
    return { ok: true };
  });

  app.post('/api/machines/:id/terminal/end', { preHandler: requireAuth }, async (req: any, reply) => {
    const { id } = req.params;
    if (!await assertMachineOwnership(id, req.user, reply)) return;
    const v = validate(TerminalEndSchema, req.body);
    if ('error' in v) return reply.status(400).send({ error: v.error });
    const { session_id } = v.data;
    const socket = agentSockets.get(id);
    if (socket) {
      const signed = signCommand('remote_shell_end', { session_id });
      socket.send(JSON.stringify(signed));
    }
    await db.execute(`UPDATE remote_sessions SET ended_at=NOW(),status='completed' WHERE id=?`, [session_id]);
    return { ok: true };
  });

  app.get('/api/machines/:id/terminal/sessions', { preHandler: requireAuth }, async (req: any) => {
    const [rows] = await db.execute(
      `SELECT id,technician_id as operator_name,session_type as shell_type,status as mode,started_at,ended_at,
              TIMESTAMPDIFF(SECOND,started_at,IFNULL(ended_at,NOW())) as duration_seconds,0 as commands_count
       FROM remote_sessions WHERE machine_id=? ORDER BY started_at DESC LIMIT 50`,
      [req.params.id]
    );
    return rows;
  });

  app.get('/api/machines/:id/terminal/stream/:sessionId', async (req: any, reply) => {
    const { sessionId } = req.params;
    reply.raw.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      'Connection': 'keep-alive',
      'Access-Control-Allow-Origin': '*',
    });
    const send = (data: any) => reply.raw.write(`data: ${JSON.stringify(data)}\n\n`);
    const pending = sessionCallbacks.get(sessionId + ':pending') as any;
    if (pending) {
      sessionCallbacks.delete(sessionId + ':pending');
      const signed = signCommand('remote_shell_request', {
        session_id: sessionId,
        shell: pending.shell,
        mode: pending.mode,
        operator_name: pending.operator_name,
      });
      pending.socket.send(JSON.stringify(signed));
    }
    sessionCallbacks.set(sessionId, send);
    req.raw.on('close', () => sessionCallbacks.delete(sessionId));
    const ka = setInterval(() => reply.raw.write(': keepalive\n\n'), 15_000);
    req.raw.on('close', () => clearInterval(ka));
  });

  // ══════════════════════════════════════════════════════════════
  // RDP (REMOTE DESKTOP PROTOCOL)
  // ══════════════════════════════════════════════════════════════
  app.post('/api/machines/:id/rdp/start', { preHandler: requireAuth }, async (req: any, reply) => {
    const { id } = req.params;
    if (!await assertMachineOwnership(id, req.user, reply)) return;
    const v = validate(RdpStartSchema, req.body);
    if ('error' in v) return reply.status(400).send({ error: v.error });
    const { mode, operator_name, monitor_idx, scale } = v.data;
    const socket = agentSockets.get(id);
    if (!socket || socket.readyState !== 1) return reply.status(404).send({ error: 'Agente offline' });

    const sessionId = randomUUID();
    await db.execute(
      `INSERT INTO remote_sessions (id,machine_id,technician_id,session_type,ip_address,log_hash,status) VALUES (?,?,?,'rdp','127.0.0.1',?,?)`,
      [sessionId, req.params.id, req.user?.id ?? 'system', sessionId.slice(0, 16), mode ?? 'silent']
    ).catch(() => {});

    const opName = operator_name || req.user?.name || (req.user?.email ? req.user.email.split('@')[0] : 'Administrador');
    await insertAudit({
      userId: req.user?.id ?? 'system',
      clientId: req.user?.client_id ?? 'system',
      action: 'rdp_start',
      resource: id,
      details: {
        mode: mode ?? 'silent',
        operator_name: opName,
        operator: opName,
        user: opName,
        monitor_idx: monitor_idx ?? 0,
        scale: scale ?? 100,
        session_id: sessionId,
      },
      ip: req.ip,
    });

    const signed = signCommand('rdp_start', {
      session_id: sessionId,
      mode: mode ?? 'silent',
      operator_name: opName,
      monitor_idx: monitor_idx ?? 0,
      scale: scale ?? 100,
    });
    socket.send(JSON.stringify(signed));
    return { session_id: sessionId };
  });

  app.post('/api/machines/:id/rdp/input', { preHandler: requireAuth }, async (req: any, reply) => {
    const { id } = req.params;
    if (!await assertMachineOwnership(id, req.user, reply)) return;
    const v = validate(RdpInputSchema, req.body);
    if ('error' in v) return reply.status(400).send({ error: v.error });
    const { session_id, input_type, data } = v.data;
    const socket = agentSockets.get(id);
    if (!socket || socket.readyState !== 1) return reply.status(404).send({ error: 'Agente offline' });

    const signed = signCommand('rdp_input', { session_id, input_type, data });
    socket.send(JSON.stringify(signed));
    return { ok: true };
  });

  app.post('/api/machines/:id/rdp/clipboard/get', { preHandler: requireAuth }, async (req: any, reply) => {
    const { id } = req.params;
    if (!await assertMachineOwnership(id, req.user, reply)) return;
    const v = validate(RdpClipboardGetSchema, req.body);
    if ('error' in v) return reply.status(400).send({ error: v.error });
    const { session_id } = v.data;
    const socket = agentSockets.get(id);
    if (!socket || socket.readyState !== 1) return reply.status(404).send({ error: 'Agente offline' });

    const signed = signCommand('rdp_clipboard_get', { session_id });
    socket.send(JSON.stringify(signed));
    return { ok: true };
  });

  app.post('/api/machines/:id/rdp/clipboard/set', { preHandler: requireAuth }, async (req: any, reply) => {
    const { id } = req.params;
    if (!await assertMachineOwnership(id, req.user, reply)) return;
    const v = validate(RdpClipboardSetSchema, req.body);
    if ('error' in v) return reply.status(400).send({ error: v.error });
    const { session_id, text } = v.data;
    const socket = agentSockets.get(id);
    if (!socket || socket.readyState !== 1) return reply.status(404).send({ error: 'Agente offline' });

    const signed = signCommand('rdp_clipboard_set', { session_id, text: text ?? '' });
    socket.send(JSON.stringify(signed));
    return { ok: true };
  });

  app.post('/api/machines/:id/rdp/stop', { preHandler: requireAuth }, async (req: any, reply) => {
    if (!await assertMachineOwnership(req.params.id, req.user, reply)) return;
    const v = validate(RdpStopSchema, req.body);
    if ('error' in v) return reply.status(400).send({ error: v.error });
    const { session_id: stopSid } = v.data;
    const socket = agentSockets.get(req.params.id);
    if (socket) {
      const signed = signCommand('rdp_stop', { session_id: stopSid });
      socket.send(JSON.stringify(signed));
    }
    if (stopSid) {
      const cb = sessionCallbacks.get(stopSid);
      if (cb) cb({ type: 'rdp_stopped', payload: { session_id: stopSid, reason: 'operator_ended' } });
      sessionCallbacks.delete(stopSid);
      sessionCallbacks.delete(stopSid + ':frame');
      rdpBinarySockets.delete(stopSid);
      rdpLastKeyframe.delete(stopSid);
      await db.execute(`UPDATE remote_sessions SET ended_at=NOW(),status='completed' WHERE id=?`, [stopSid]).catch(() => {});
      const opName = req.user?.name || (req.user?.email ? req.user.email.split('@')[0] : 'Administrador');
      await insertAudit({
        userId: req.user?.id ?? 'system',
        clientId: req.user?.client_id ?? 'system',
        action: 'rdp_stop',
        resource: req.params.id,
        details: { session_id: stopSid, operator_name: opName, operator: opName, user: opName },
        ip: req.ip,
      });
    }
    return { ok: true };
  });

  app.post('/api/machines/:id/rdp/monitor', { preHandler: requireAuth }, async (req: any, reply) => {
    const { id } = req.params;
    if (!await assertMachineOwnership(id, req.user, reply)) return;
    const v = validate(RdpMonitorSchema, req.body);
    if ('error' in v) return reply.status(400).send({ error: v.error });
    const { session_id, monitor_idx } = v.data;
    const socket = agentSockets.get(id);
    if (!socket || socket.readyState !== 1) return reply.status(404).send({ error: 'Agente offline' });

    const signed = signCommand('rdp_monitor', { session_id, monitor_idx });
    socket.send(JSON.stringify(signed));
    return { ok: true };
  });

  app.post('/api/machines/:id/rdp/file-upload', { preHandler: requireAuth }, async (req: any, reply) => {
    const { id } = req.params;
    if (!await assertMachineOwnership(id, req.user, reply)) return;
    const v = validate(RdpFileUploadSchema, req.body);
    if ('error' in v) return reply.status(400).send({ error: v.error });
    const { session_id, filename, content_base64 } = v.data;
    try {
      const result = await agentRequest(id, 'rdp_file_upload', {
        session_id: session_id ?? '',
        filename,
        content_base64,
      }, 30000);
      await insertAudit({
        userId: req.user?.id ?? 'system',
        clientId: req.user?.client_id ?? 'system',
        action: 'rdp_file_upload',
        resource: id,
        details: { session_id, filename, saved_path: result?.path, size_bytes: result?.size_bytes },
        ip: req.ip,
      }).catch(() => {});
      return result;
    } catch (err: any) {
      return reply.status(503).send({ error: err?.message || 'Falha ao enviar arquivo ao agente' });
    }
  });

  app.post('/api/machines/:id/rdp/curtain', { preHandler: requireAuth }, async (req: any, reply) => {
    const { id } = req.params;
    if (!await assertMachineOwnership(id, req.user, reply)) return;
    const v = validate(RdpCurtainSchema, req.body);
    if ('error' in v) return reply.status(400).send({ error: v.error });
    const { session_id, enabled } = v.data;
    const socket = agentSockets.get(id);
    if (!socket || socket.readyState !== 1) return reply.status(404).send({ error: 'Agente offline' });

    const signed = signCommand('rdp_curtain', { session_id: session_id ?? '', enabled });
    socket.send(JSON.stringify(signed));
    await insertAudit({
      userId: req.user?.id ?? 'system',
      clientId: req.user?.client_id ?? 'system',
      action: 'rdp_curtain',
      resource: id,
      details: { session_id, enabled },
      ip: req.ip,
    }).catch(() => {});
    return { ok: true, enabled };
  });

  app.post('/api/machines/:id/rdp/quality', { preHandler: requireAuth }, async (req: any, reply) => {
    const { id } = req.params;
    if (!await assertMachineOwnership(id, req.user, reply)) return;
    const v = validate(RdpQualitySchema, req.body);
    if ('error' in v) return reply.status(400).send({ error: v.error });
    const { session_id, scale, quality } = v.data;
    const socket = agentSockets.get(id);
    if (!socket || socket.readyState !== 1) return reply.status(404).send({ error: 'Agente offline' });
    const signed = signCommand('rdp_quality', { session_id: session_id ?? '', scale, quality });
    socket.send(JSON.stringify(signed));
    return { ok: true, scale, quality };
  });

  app.post('/api/machines/:id/rdp/chat', { preHandler: requireAuth }, async (req: any, reply) => {
    const { id } = req.params;
    if (!await assertMachineOwnership(id, req.user, reply)) return;
    const v = validate(RdpChatSchema, req.body);
    if ('error' in v) return reply.status(400).send({ error: v.error });
    const { session_id, text } = v.data;
    const socket = agentSockets.get(id);
    if (!socket || socket.readyState !== 1) return reply.status(404).send({ error: 'Agente offline' });
    const sender = req.user?.name || (req.user?.email ? req.user.email.split('@')[0] : 'Suporte TI');
    const signed = signCommand('rdp_chat', { session_id, sender, text });
    socket.send(JSON.stringify(signed));
    return { ok: true, sender, text, ts: Date.now() };
  });

  app.post('/api/machines/:id/rdp/input-lock', { preHandler: requireAuth }, async (req: any, reply) => {
    const { id } = req.params;
    if (!await assertMachineOwnership(id, req.user, reply)) return;
    const v = validate(RdpInputLockSchema, req.body);
    if ('error' in v) return reply.status(400).send({ error: v.error });
    const { session_id, locked } = v.data;
    const socket = agentSockets.get(id);
    if (!socket || socket.readyState !== 1) return reply.status(404).send({ error: 'Agente offline' });
    const signed = signCommand('rdp_input_lock', { session_id: session_id ?? '', locked });
    socket.send(JSON.stringify(signed));
    await insertAudit({
      userId: req.user?.id ?? 'system',
      clientId: req.user?.client_id ?? 'system',
      action: 'rdp_input_lock',
      resource: id,
      details: { session_id, locked },
      ip: req.ip,
    }).catch(() => {});
    return { ok: true, locked };
  });

  app.get('/api/machines/:id/rdp/stream/:sessionId', async (req: any, reply) => {
    const { sessionId } = req.params;
    reply.raw.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      'Connection': 'keep-alive',
      'Access-Control-Allow-Origin': '*',
    });
    const send = (data: any) => reply.raw.write(`data: ${JSON.stringify(data)}\n\n`);
    sessionCallbacks.set(sessionId + ':frame', send);
    sessionCallbacks.set(sessionId, send);
    req.raw.on('close', () => {
      sessionCallbacks.delete(sessionId + ':frame');
      sessionCallbacks.delete(sessionId);
    });
    const ka = setInterval(() => reply.raw.write(': keepalive\n\n'), 15_000);
    req.raw.on('close', () => clearInterval(ka));
  });

  app.get('/api/machines/:id/rdp/input-ws/:sessionId', { websocket: true }, (socket, req: any) => {
    const { id, sessionId } = req.params;
    const token = (req.query as any)?.token;
    try {
      verifyToken(token);
    } catch {
      socket.close(1008, 'Unauthorized');
      return;
    }
    rdpBinarySockets.set(sessionId, socket);
    const cachedKey = rdpLastKeyframe.get(sessionId);
    if (cachedKey && socket.readyState === 1) {
      try { socket.send(cachedKey); } catch {}
    }
    socket.on('close', () => {
      if (rdpBinarySockets.get(sessionId) === socket) {
        rdpBinarySockets.delete(sessionId);
      }
    });
    socket.on('message', (raw: Buffer) => {
      const agentSocket = agentSockets.get(id);
      if (!agentSocket || agentSocket.readyState !== 1) return;
      try {
        const parsed = JSON.parse(raw.toString());
        if (parsed?.type === 'ack') {
          agentSocket.send(JSON.stringify({ type: 'rdp_ack', payload: { session_id: sessionId } }), { compress: false });
          return;
        }
        const { input_type, data } = parsed;
        const signed = signCommand('rdp_input', { session_id: sessionId, input_type, data });
        agentSocket.send(JSON.stringify(signed), { compress: false });
      } catch {}
    });
  });

  // ══════════════════════════════════════════════════════════════
  // GERENCIADOR DE PROCESSOS
  // ══════════════════════════════════════════════════════════════
  app.get('/api/machines/:id/processes', { preHandler: requireAuth }, async (req: any, reply) => {
    const { id } = req.params;
    if (!await assertMachineOwnership(id, req.user, reply)) return;
    try {
      const result = await agentRequest(id, 'get_processes', {}, 20000);
      return reply.send(result);
    } catch (e: any) {
      return reply.status(504).send({ error: e.message });
    }
  });

  app.delete('/api/machines/:id/processes/:pid', { preHandler: requireAuth }, async (req: any, reply) => {
    const { id, pid } = req.params;
    if (!await assertMachineOwnership(id, req.user, reply)) return;
    try {
      const result = await agentRequest(id, 'kill_process', { pid: Number(pid) }, 10000);
      await insertAudit({
        userId: req.user?.id ?? 'system',
        clientId: req.user?.client_id ?? 'system',
        action: 'kill_process',
        resource: id,
        details: { pid: Number(pid) },
        ip: req.ip,
      });
      return reply.send(result);
    } catch (e: any) {
      return reply.status(504).send({ error: e.message });
    }
  });

  app.post('/api/machines/:id/processes/kill-batch', { preHandler: requireAuth }, async (req: any, reply) => {
    const { id } = req.params;
    if (!await assertMachineOwnership(id, req.user, reply)) return;
    const rawPids = Array.isArray(req.body?.pids) ? req.body.pids : [];
    const pids: number[] = Array.from(new Set<number>(rawPids.map((n: any) => Number(n)).filter((n: number) => Number.isInteger(n) && n > 0))).slice(0, 100);
    const groupName = String(req.body?.name ?? '').slice(0, 120);
    if (pids.length === 0) {
      return reply.status(400).send({ error: 'Lista de PIDs vazia' });
    }
    const settled = await Promise.allSettled(
      pids.map((pid) => agentRequest(id, 'kill_process', { pid }, 10000))
    );
    let killed = 0;
    let protectedCount = 0;
    let failed = 0;
    for (const s of settled) {
      if (s.status === 'fulfilled' && s.value?.success) {
        killed++;
      } else if (s.status === 'fulfilled' && s.value?.reason === 'protected') {
        protectedCount++;
      } else if (s.status === 'fulfilled' && s.value?.reason === 'not_found') {
        // Processo filho já terminou junto com o processo pai — conta como encerrado
        killed++;
      } else {
        failed++;
      }
    }
    await insertAudit({
      userId: req.user?.id ?? 'system',
      clientId: req.user?.client_id ?? 'system',
      action: 'kill_process_group',
      resource: id,
      details: { name: groupName, pids, killed, protected_count: protectedCount, failed },
      ip: req.ip,
    }).catch(() => {});
    return reply.send({
      success: killed > 0 && protectedCount === 0,
      killed,
      total: pids.length,
      protected_count: protectedCount,
      failed,
      reason: protectedCount > 0 ? 'protected' : killed === 0 ? 'failed' : undefined,
    });
  });

  // ══════════════════════════════════════════════════════════════
  // MECANISMO DE RESILIÊNCIA
  // ══════════════════════════════════════════════════════════════
  app.get('/api/machines/:id/resilience', { preHandler: requireAuth }, async (req: any, reply) => {
    const { id } = req.params;
    if (!await assertMachineOwnership(id, req.user, reply)) return;
    try {
      const [rows]: any = await db.execute('SELECT id, machine_id, name, service_name, auto_restart, created_at FROM resilience_rules WHERE machine_id=? ORDER BY name', [id]);
      return reply.send(rows);
    } catch {
      return reply.send([]);
    }
  });

  app.post('/api/machines/:id/resilience', { preHandler: requireAuth }, async (req: any, reply) => {
    const { id } = req.params;
    if (!await assertMachineOwnership(id, req.user, reply)) return;
    const v = validate(ResilienceRuleSchema, req.body);
    if ('error' in v) return reply.status(400).send({ error: v.error });
    const { name, service_name, auto_restart } = v.data;
    const ruleId = randomUUID();
    await db.execute(
      'INSERT INTO resilience_rules (id, machine_id, name, service_name, auto_restart) VALUES (?,?,?,?,?) ON DUPLICATE KEY UPDATE name=name',
      [ruleId, id, name, service_name, auto_restart ? 1 : 0]
    );
    const socket = agentSockets.get(id);
    if (socket) {
      const [rules]: any = await db.execute('SELECT id, machine_id, name, service_name, auto_restart, created_at FROM resilience_rules WHERE machine_id=?', [id]);
      const signed = signCommand('set_resilience_rules', rules);
      socket.send(JSON.stringify(signed));
    }
    await insertAudit({
      userId: req.user?.id ?? 'system',
      clientId: req.user?.client_id ?? 'system',
      action: 'add_resilience_rule',
      resource: id,
      details: { name, service_name },
      ip: req.ip,
    });
    return reply.status(201).send({ id: ruleId });
  });

  app.delete('/api/machines/:id/resilience/:ruleId', { preHandler: requireAuth }, async (req: any, reply) => {
    const { id, ruleId } = req.params;
    if (!await assertMachineOwnership(id, req.user, reply)) return;
    await db.execute('DELETE FROM resilience_rules WHERE id=? AND machine_id=?', [ruleId, id]);
    const socket = agentSockets.get(id);
    if (socket) {
      const [rules]: any = await db.execute('SELECT id, machine_id, name, service_name, auto_restart, created_at FROM resilience_rules WHERE machine_id=?', [id]);
      const signed = signCommand('set_resilience_rules', rules);
      socket.send(JSON.stringify(signed));
    }
    return reply.send({ ok: true });
  });
};
