// Spektr RMM — Backend API v2.4.0
import 'dotenv/config';
import Fastify from 'fastify';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import websocket from '@fastify/websocket';
import { createPool, Pool } from 'mysql2/promise';

const db: Pool = createPool({
  host:               process.env.DB_HOST!,
  port:               Number(process.env.DB_PORT ?? 3306),
  user:               process.env.DB_USER!,
  password:           process.env.DB_PASSWORD!,
  database:           process.env.DB_NAME ?? 'railway',
  waitForConnections: true,
  connectionLimit:    10,
  timezone:           '+00:00',
});

const n = (v: any): any => (v === undefined || v === '' ? null : v);

async function saveInventory(machineId: string, inv: any) {
  const now = new Date();

  // 1. Upsert machine
  await db.execute(`
    INSERT INTO machines
      (id, client_id, hostname, os_name, os_version, os_arch,
       cpu_model, ram_total_mb, hardware_hash, previous_hash, hash_changed_at,
       agent_version, agent_key, last_seen, status)
    VALUES (?, 'default', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'dev-key', NOW(), 'online')
    ON DUPLICATE KEY UPDATE
      hostname        = VALUES(hostname),
      os_name         = VALUES(os_name),
      cpu_model       = VALUES(cpu_model),
      ram_total_mb    = VALUES(ram_total_mb),
      previous_hash   = hardware_hash,
      hardware_hash   = VALUES(hardware_hash),
      hash_changed_at = IF(hardware_hash != VALUES(hardware_hash), NOW(), hash_changed_at),
      agent_version   = VALUES(agent_version),
      last_seen       = NOW(),
      status          = 'online'
  `, [
    machineId, n(inv.hostname), n(inv.os), n(inv.os_version), n(inv.os_arch),
    n(inv.cpu?.name), n(inv.total_ram_mb), n(inv.hardware_hash),
    n(inv.prev_hash), inv.hash_changed ? now : null, n(inv.agent_version),
  ]);

  // 2. BIOS — delete + insert (evita duplicatas)
  await db.execute('DELETE FROM bios_inventory WHERE machine_id = ?', [machineId]);
  if (inv.bios) {
    await db.execute(`
      INSERT INTO bios_inventory (machine_id, manufacturer, version, serial_number, release_date, collected_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `, [machineId, n(inv.bios.manufacturer), n(inv.bios.version),
        n(inv.bios.serial_number), n(inv.bios.release_date), now]);
  }

  // 3. Baseboard — delete + insert
  await db.execute('DELETE FROM baseboard_inventory WHERE machine_id = ?', [machineId]);
  if (inv.baseboard) {
    await db.execute(`
      INSERT INTO baseboard_inventory (machine_id, manufacturer, product, serial_number, version, collected_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `, [machineId, n(inv.baseboard.manufacturer), n(inv.baseboard.product),
        n(inv.baseboard.serial_number), n(inv.baseboard.version), now]);
  }

  // 4. CPU — delete + insert
  await db.execute('DELETE FROM cpu_inventory WHERE machine_id = ?', [machineId]);
  if (inv.cpu) {
    await db.execute(`
      INSERT INTO cpu_inventory (machine_id, name, manufacturer, processor_id, cores, logical_cores, max_clock_mhz, architecture, socket, collected_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `, [machineId, n(inv.cpu.name), n(inv.cpu.manufacturer), n(inv.cpu.processor_id),
        n(inv.cpu.cores), n(inv.cpu.logical_cores), n(inv.cpu.max_clock_mhz),
        n(inv.cpu.architecture), n(inv.cpu.socket), now]);
  }

  // 5. RAM — delete + insert
  await db.execute('DELETE FROM ram_inventory WHERE machine_id = ?', [machineId]);
  if (inv.ram?.length) {
    for (const slot of inv.ram) {
      await db.execute(`
        INSERT INTO ram_inventory (machine_id, slot, bank, capacity_mb, speed_mhz, manufacturer, serial_number, part_number, memory_type, voltage_v, collected_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `, [machineId, n(slot.slot), n(slot.bank), n(slot.capacity_mb), n(slot.speed_mhz),
          n(slot.manufacturer), n(slot.serial_number), n(slot.part_number),
          n(slot.type), n(slot.voltage_v), now]);
    }
  }

  // 6. Discos — delete + insert
  await db.execute('DELETE FROM disk_inventory WHERE machine_id = ?', [machineId]);
  if (inv.disks?.length) {
    for (const disk of inv.disks) {
      await db.execute(`
        INSERT INTO disk_inventory (machine_id, device_id, model, serial_number, size_gb, interface_type, media_type, firmware, health_status, temperature_c, power_on_hours, wear_pct, smart_reallocated_sectors, smart_read_errors, collected_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `, [machineId, n(disk.device_id), n(disk.model), n(disk.serial_number),
          n(disk.size_gb), n(disk.bus_type), n(disk.media_type), n(disk.firmware),
          n(disk.health_status) ?? 'Unknown', n(disk.temperature_c), n(disk.power_on_hours),
          n(disk.wear_pct), n(disk.read_errors) ?? 0, n(disk.write_errors) ?? 0, now]);
    }
  }

  // 7. GPUs — delete + insert
  await db.execute('DELETE FROM gpu_inventory WHERE machine_id = ?', [machineId]);
  if (inv.gpus?.length) {
    for (const gpu of inv.gpus) {
      await db.execute(`
        INSERT INTO gpu_inventory (machine_id, name, vram_mb, driver_version, pnp_device_id, collected_at)
        VALUES (?, ?, ?, ?, ?, ?)
      `, [machineId, n(gpu.name), n(gpu.vram_mb), n(gpu.driver_version), n(gpu.pnp_device_id), now]);
    }
  }

  // 8. Rede — delete + insert
  await db.execute('DELETE FROM network_inventory WHERE machine_id = ?', [machineId]);
  if (inv.network?.length) {
    for (const nic of inv.network) {
      if (!nic.mac) continue;
      await db.execute(`
        INSERT INTO network_inventory (machine_id, mac_address, description, ip_addresses, gateway, collected_at)
        VALUES (?, ?, ?, ?, ?, ?)
      `, [machineId, n(nic.mac), n(nic.description),
          JSON.stringify(nic.ips ?? []), n(nic.gateway), now]);
    }
  }

  // 9. Software — delete + insert
  if (inv.software?.length) {
    await db.execute('DELETE FROM software_inventory WHERE machine_id = ?', [machineId]);
    for (const sw of inv.software) {
      let installDate: Date | null = null;
      if (sw.install_date?.length >= 8) {
        try {
          const d = sw.install_date.replace(/\D/g, '');
          const dt = new Date(`${d.slice(0,4)}-${d.slice(4,6)}-${d.slice(6,8)}`);
          if (!isNaN(dt.getTime())) installDate = dt;
        } catch { installDate = null; }
      }
      await db.execute(`
        INSERT INTO software_inventory (machine_id, name, version, publisher, install_date, detected_at)
        VALUES (?, ?, ?, ?, ?, ?)
      `, [machineId, n(sw.name), n(sw.version), n(sw.publisher), installDate, now]);
    }
  }

  // 10. Hash history
  await db.execute(`
    INSERT INTO hardware_hash_history (machine_id, hash, previous_hash, change_detected, recorded_at)
    VALUES (?, ?, ?, ?, ?)
  `, [machineId, n(inv.hardware_hash), n(inv.prev_hash), inv.hash_changed ? 1 : 0, now]);

  if (inv.hash_changed) {
    await db.execute(`
      INSERT INTO maintenance_history (machine_id, event_type, description, hash_before, hash_after, occurred_at)
      VALUES (?, 'hardware_change', 'Hardware change detected by agent', ?, ?, ?)
    `, [machineId, n(inv.prev_hash), n(inv.hardware_hash), now]);
  }
}

async function saveTelemetry(machineId: string, tel: any) {
  await db.execute(`
    INSERT INTO telemetry
      (machine_id, cpu_usage_pct, cpu_temp_c, ram_used_mb, ram_total_mb,
       ram_usage_pct, disk_usage, net_sent_kbps, net_recv_kbps,
       disk_read_mbps, disk_write_mbps, uptime_hours, recorded_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW())
  `, [
    machineId,
    n(tel.cpu_usage_pct),
    n(tel.cpu_temp_c),
    n(tel.ram_used_mb),
    n(tel.ram_total_mb),
    n(tel.ram_usage_pct),
    tel.disk_usage_pct ? JSON.stringify(tel.disk_usage_pct) : null,
    n(tel.net_sent_kbps),
    n(tel.net_recv_kbps),
    n(tel.disk_read_mbps),
    n(tel.disk_write_mbps),
    n(tel.uptime_hours),
  ]);
  await db.execute('UPDATE machines SET last_seen = NOW(), status = ? WHERE id = ?', ['online', machineId]);
}

const app = Fastify({ logger: true });

async function main() {
  await app.register(cors, { origin: '*' });
  await app.register(helmet, { contentSecurityPolicy: false });
  await app.register(websocket);

  app.get('/health', async () => ({ status: 'ok', version: '2.4.0', time: new Date().toISOString() }));

  app.get('/api/machines', async () => {
    const [rows] = await db.execute(`
      SELECT id, hostname, os_name, os_version, cpu_model, ram_total_mb,
             hardware_hash, status, last_seen, created_at
      FROM machines WHERE deleted_at IS NULL ORDER BY last_seen DESC
    `);
    return rows;
  });

  app.get('/api/machines/:id', async (req: any, reply) => {
    const { id } = req.params;
    const [machines] = await db.execute('SELECT * FROM machines WHERE id = ?', [id]) as any;
    if (!machines.length) return reply.status(404).send({ error: 'Not found' });
    const [cpu]      = await db.execute('SELECT * FROM cpu_inventory WHERE machine_id = ?', [id]) as any;
    const [bios]     = await db.execute('SELECT * FROM bios_inventory WHERE machine_id = ?', [id]) as any;
    const [board]    = await db.execute('SELECT * FROM baseboard_inventory WHERE machine_id = ?', [id]) as any;
    const [ram]      = await db.execute('SELECT * FROM ram_inventory WHERE machine_id = ? ORDER BY slot', [id]) as any;
    const [disks]    = await db.execute('SELECT * FROM disk_inventory WHERE machine_id = ? ORDER BY size_gb DESC', [id]) as any;
    const [gpus]     = await db.execute('SELECT * FROM gpu_inventory WHERE machine_id = ?', [id]) as any;
    const [network]  = await db.execute('SELECT * FROM network_inventory WHERE machine_id = ?', [id]) as any;
    const [software] = await db.execute('SELECT * FROM software_inventory WHERE machine_id = ? ORDER BY name', [id]) as any;
    return { machine: machines[0], cpu: cpu[0], bios: bios[0], baseboard: board[0], ram, disks, gpus, network, software };
  });

  app.get('/api/machines/:id/telemetry', async (req: any) => {
    const { id } = req.params;
    const [rows] = await db.execute(`
      SELECT cpu_usage_pct, cpu_temp_c, ram_used_mb, ram_total_mb, ram_usage_pct,
             disk_usage, net_sent_kbps, net_recv_kbps, disk_read_mbps, disk_write_mbps,
             recorded_at
      FROM telemetry WHERE machine_id = ? ORDER BY recorded_at DESC LIMIT 60
    `, [id]);
    return rows;
  });
  // ── IA Preditiva ───────────────────────────────────────────────
app.get('/api/ai/predictions', async (req: any) => {
  const priority  = (req.query as any).priority;
  const resolved  = (req.query as any).resolved === 'true';

  let query = `
    SELECT ap.*, m.hostname, m.status as machine_status
    FROM ai_predictions ap
    INNER JOIN machines m ON m.id = ap.machine_id
    WHERE ap.is_resolved = ?
  `;
  const params: any[] = [resolved ? 1 : 0];

  if (priority) { query += ' AND ap.priority = ?'; params.push(priority); }
  query += ' ORDER BY ap.risk_score DESC, ap.generated_at DESC LIMIT 100';

  const [rows] = await db.execute(query, params) as any;
  return { predictions: rows, total: rows.length };
});

app.patch('/api/ai/predictions/:id/resolve', async (req: any, reply) => {
  const { id } = req.params;
  const { notes } = req.body as any ?? {};
  await db.execute(
    'UPDATE ai_predictions SET is_resolved = 1, resolved_at = NOW(), resolution_notes = ? WHERE id = ?',
    [notes ?? null, id]
  );
  return { success: true };
});

app.post('/api/ai/trigger', async () => {
  // Força uma análise imediata rodando a query de telemetria
  // O worker precisa estar rodando separadamente para processar
  return { message: 'Análise agendada. Inicie o AI Worker para processar.' };
});

  app.get('/ws', { websocket: true }, (socket, req) => {
    const machineId = req.headers['x-machine-id'] as string;
    const apiKey    = req.headers['x-api-key'] as string;
    if (!machineId || !apiKey) { socket.close(1008, 'Missing credentials'); return; }

    app.log.info(`[WS] Agent connected: ${machineId}`);

    socket.on('message', async (raw: Buffer) => {
      try {
        const msg = JSON.parse(raw.toString());
        switch (msg.type) {
          case 'inventory':
            await saveInventory(machineId, msg.payload);
            app.log.info(`[INV] Saved — ${machineId} | hash: ${msg.payload?.hardware_hash?.slice(0,8)}`);
            break;
          case 'telemetry':
            await saveTelemetry(machineId, msg.payload);
            app.log.info(`[TEL] Saved — ${machineId} | CPU: ${msg.payload?.cpu_usage_pct?.toFixed(1)}%`);
            break;
          case 'pong': break;
          default: app.log.warn(`[WS] Unknown type: ${msg.type}`);
        }
      } catch (err) {
        app.log.error(`[WS] Error: ${err}`);
      }
    });

    socket.on('close', () => {
      app.log.info(`[WS] Agent disconnected: ${machineId}`);
      db.execute('UPDATE machines SET status = ? WHERE id = ?', ['offline', machineId]).catch(() => {});
    });

    const ping = setInterval(() => {
      if (socket.readyState === socket.OPEN) socket.send(JSON.stringify({ type: 'ping' }));
    }, 30_000);
    socket.on('close', () => clearInterval(ping));
  });

  const port = Number(process.env.PORT ?? 3001);
  await app.listen({ port, host: '0.0.0.0' });
  console.log(`\n🚀 Spektr API rodando em http://localhost:${port}\n`);
}

main().catch((err) => { console.error(err); process.exit(1); });