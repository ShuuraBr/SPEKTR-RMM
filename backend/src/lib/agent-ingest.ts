// backend/src/lib/agent-ingest.ts
// Spektr RMM — Agent Inventory & Telemetry Persistence
import { db, cache, agentSockets, n } from './context';
import { emitWebhookEvent } from './webhooks';
import { evaluateSelfHealing } from './self-healing';

export function isAgentSocketOpen(machineId: string): boolean {
  const s = agentSockets.get(machineId);
  return !!s && s.readyState === 1;
}

export async function saveInventory(machineId: string, inv: any, clientId: string, log: any) {
  try {
    const now = new Date();
    const effectiveStatus = isAgentSocketOpen(machineId) ? 'online' : 'offline';
    await db.execute(`
      INSERT INTO machines
        (id,client_id,hostname,os_name,os_version,os_arch,cpu_model,ram_total_mb,
         hardware_hash,previous_hash,hash_changed_at,agent_version,agent_key,last_seen,status)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,'agent',NOW(),?)
      ON DUPLICATE KEY UPDATE
        hostname=IF(VALUES(hostname) IS NOT NULL AND VALUES(hostname)!='',VALUES(hostname),hostname),
        os_name=IF(VALUES(os_name) IS NOT NULL,VALUES(os_name),os_name),
        cpu_model=IF(VALUES(cpu_model) IS NOT NULL,VALUES(cpu_model),cpu_model),
        ram_total_mb=IF(VALUES(ram_total_mb) IS NOT NULL,VALUES(ram_total_mb),ram_total_mb),
        previous_hash=hardware_hash,
        hardware_hash=IF(VALUES(hardware_hash) IS NOT NULL AND VALUES(hardware_hash)!='',VALUES(hardware_hash),hardware_hash),
        hash_changed_at=IF(hardware_hash != VALUES(hardware_hash),NOW(),hash_changed_at),
        agent_version=VALUES(agent_version),last_seen=NOW(),status=VALUES(status),
        agent_update_target=CASE 
          WHEN agent_update_target = VALUES(agent_version) THEN NULL 
          WHEN agent_update_target < '2.50.50' THEN NULL 
          ELSE agent_update_target END
    `, [
      machineId, clientId, n(inv.hostname) ?? machineId.split('-').slice(0, -1).join('-'), n(inv.os), n(inv.os_version), n(inv.os_arch),
      n(inv.cpu?.name), n(inv.total_ram_mb), n(inv.hardware_hash) ?? '',
      n(inv.prev_hash) ?? '', inv.hash_changed ? now : null, n(inv.agent_version), effectiveStatus,
    ]);

    await db.execute('DELETE FROM bios_inventory WHERE machine_id=?', [machineId]);
    if (inv.bios) {
      await db.execute(
        `INSERT INTO bios_inventory (machine_id,manufacturer,version,serial_number,release_date,collected_at) VALUES (?,?,?,?,?,?)`,
        [machineId, n(inv.bios.manufacturer), n(inv.bios.version), n(inv.bios.serial_number), n(inv.bios.release_date), now]
      );
    }

    await db.execute('DELETE FROM baseboard_inventory WHERE machine_id=?', [machineId]);
    if (inv.baseboard) {
      await db.execute(
        `INSERT INTO baseboard_inventory (machine_id,manufacturer,product,serial_number,version,collected_at) VALUES (?,?,?,?,?,?)`,
        [machineId, n(inv.baseboard.manufacturer), n(inv.baseboard.product), n(inv.baseboard.serial_number), n(inv.baseboard.version), now]
      );
    }

    await db.execute('DELETE FROM cpu_inventory WHERE machine_id=?', [machineId]);
    if (inv.cpu) {
      await db.execute(
        `INSERT INTO cpu_inventory (machine_id,name,manufacturer,processor_id,cores,logical_cores,max_clock_mhz,architecture,socket,collected_at) VALUES (?,?,?,?,?,?,?,?,?,?)`,
        [machineId, n(inv.cpu.name), n(inv.cpu.manufacturer), n(inv.cpu.processor_id), n(inv.cpu.cores), n(inv.cpu.logical_cores), n(inv.cpu.max_clock_mhz), n(inv.cpu.architecture), n(inv.cpu.socket), now]
      );
    }

    await db.execute('DELETE FROM ram_inventory WHERE machine_id=?', [machineId]);
    if (inv.ram?.length) {
      for (const slot of inv.ram) {
        await db.execute(
          `INSERT INTO ram_inventory (machine_id,slot,bank,capacity_mb,speed_mhz,manufacturer,serial_number,part_number,memory_type,voltage_v,collected_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
          [machineId, n(slot.slot), n(slot.bank), n(slot.capacity_mb), n(slot.speed_mhz), n(slot.manufacturer), n(slot.serial_number), n(slot.part_number), n(slot.type), n(slot.voltage_v), now]
        );
      }
    }

    await db.execute('DELETE FROM disk_inventory WHERE machine_id=?', [machineId]);
    if (inv.disks?.length) {
      for (const disk of inv.disks) {
        await db.execute(
          `INSERT INTO disk_inventory (machine_id,device_id,model,serial_number,size_gb,interface_type,media_type,firmware,health_status,temperature_c,power_on_hours,wear_pct,smart_reallocated_sectors,smart_read_errors,collected_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
          [machineId, n(disk.device_id), n(disk.model), n(disk.serial_number), n(disk.size_gb), n(disk.bus_type), n(disk.media_type), n(disk.firmware), n(disk.health_status) ?? 'Unknown', n(disk.temperature_c), n(disk.power_on_hours), n(disk.wear_pct), n(disk.read_errors) ?? 0, n(disk.write_errors) ?? 0, now]
        );
      }
    }

    await db.execute('DELETE FROM gpu_inventory WHERE machine_id=?', [machineId]);
    if (inv.gpus?.length) {
      for (const gpu of inv.gpus) {
        await db.execute(
          `INSERT INTO gpu_inventory (machine_id,name,vram_mb,driver_version,pnp_device_id,collected_at) VALUES (?,?,?,?,?,?)`,
          [machineId, n(gpu.name), n(gpu.vram_mb), n(gpu.driver_version), n(gpu.pnp_device_id), now]
        );
      }
    }

    await db.execute('DELETE FROM network_inventory WHERE machine_id=?', [machineId]);
    if (inv.network?.length) {
      for (const nic of inv.network) {
        if (!nic.mac) continue;
        const netName = nic.network_name || nic.ssid || null;
        const adapterType = nic.adapter_type || null;
        try {
          await db.execute(
            `INSERT INTO network_inventory (machine_id,mac_address,description,network_name,adapter_type,ip_addresses,gateway,collected_at) VALUES (?,?,?,?,?,?,?,?)`,
            [machineId, n(nic.mac), n(nic.description), n(netName), n(adapterType), JSON.stringify(nic.ips ?? []), n(nic.gateway), now]
          );
        } catch {
          await db.execute(
            `INSERT INTO network_inventory (machine_id,mac_address,description,ip_addresses,gateway,collected_at) VALUES (?,?,?,?,?,?)`,
            [machineId, n(nic.mac), n(nic.description), JSON.stringify(nic.ips ?? []), n(nic.gateway), now]
          ).catch(() => {});
        }
      }
    }

    if (inv.software?.length) {
      await db.execute('DELETE FROM software_inventory WHERE machine_id=?', [machineId]);
      for (const sw of inv.software) {
        let installDate: Date | null = null;
        if (sw.install_date?.length >= 8) {
          try {
            const d = sw.install_date.replace(/\D/g, '');
            const dt = new Date(`${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`);
            if (!isNaN(dt.getTime())) installDate = dt;
          } catch {
            installDate = null;
          }
        }
        await db.execute(
          `INSERT INTO software_inventory (machine_id,name,version,publisher,install_date,size_kb,detected_at) VALUES (?,?,?,?,?,?,?)`,
          [machineId, n(sw.name), n(sw.version), n(sw.publisher), installDate, sw.size_kb ?? 0, now]
        );
      }
    }

    if (inv.volumes?.length) {
      const volJson = JSON.stringify(inv.volumes);
      await db.execute('UPDATE machines SET volumes=? WHERE id=?', [volJson, machineId]);
    }

    if (inv.license) {
      await db.execute('UPDATE machines SET license=? WHERE id=?', [JSON.stringify(inv.license), machineId]);
    }

    await db.execute(
      `INSERT INTO hardware_hash_history (machine_id,hash,previous_hash,change_detected,recorded_at) VALUES (?,?,?,?,?)`,
      [machineId, n(inv.hardware_hash), n(inv.prev_hash), inv.hash_changed ? 1 : 0, now]
    );

    if (inv.hash_changed) {
      await db.execute(
        `INSERT INTO maintenance_history (machine_id,event_type,description,hash_before,hash_after,occurred_at) VALUES (?,'hardware_change','Hardware change detected by agent',?,?,?)`,
        [machineId, n(inv.prev_hash), n(inv.hardware_hash), now]
      );
      emitWebhookEvent({
        clientId,
        event: 'hardware_change',
        severity: 'critical',
        title: `Alteração de Hardware Detectada: ${n(inv.hostname) ?? machineId}`,
        message: `O fingerprint criptográfico de hardware mudou. Verifique possível troca não autorizada de CPU, RAM, disco ou placa-mãe.`,
        machineId,
        hostname: n(inv.hostname) ?? machineId,
        metadata: { hash_before: n(inv.prev_hash), hash_after: n(inv.hardware_hash) },
      }).catch(() => {});
    }

    if (inv.geo) {
      await db.execute(`
        UPDATE machines SET public_ip=?,city=?,region=?,country=?,country_code=?,isp=?,
          latitude=CASE WHEN ?='gps' THEN ? WHEN location_source = 'gps' THEN latitude WHEN (latitude IS NULL OR latitude=0) THEN ? ELSE latitude END,
          longitude=CASE WHEN ?='gps' THEN ? WHEN location_source = 'gps' THEN longitude WHEN (longitude IS NULL OR longitude=0) THEN ? ELSE longitude END,
          location_source=CASE WHEN ?='gps' THEN 'gps' WHEN location_source = 'gps' THEN 'gps' ELSE 'ip' END
        WHERE id=?`,
        [
          n(inv.geo.public_ip), n(inv.geo.city), n(inv.geo.region), n(inv.geo.country), n(inv.geo.country_code), n(inv.geo.isp),
          n(inv.geo.source), inv.geo.latitude ?? null, inv.geo.latitude ?? null,
          n(inv.geo.source), inv.geo.longitude ?? null, inv.geo.longitude ?? null,
          n(inv.geo.source), machineId,
        ]
      );
    }

    // Refresh Redis online TTL cache
    await cache.setex(`machine:online:${machineId}`, 120, 'online');
  } catch (err: any) {
    log?.error(`[INV] Falha ao persistir inventário da máquina ${machineId}: ${err?.message || err}`);
  }
}

export async function saveTelemetry(machineId: string, tel: any) {
  try {
    await db.execute(
      `INSERT INTO telemetry (machine_id,cpu_usage_pct,cpu_temp_c,ram_used_mb,ram_total_mb,ram_usage_pct,disk_usage,net_sent_kbps,net_recv_kbps,disk_read_mbps,disk_write_mbps,uptime_hours,recorded_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,NOW())`,
      [
        machineId, n(tel.cpu_usage_pct), n(tel.cpu_temp_c), n(tel.ram_used_mb), n(tel.ram_total_mb), n(tel.ram_usage_pct),
        tel.disk_usage_pct ? JSON.stringify(tel.disk_usage_pct) : null,
        n(tel.net_sent_kbps), n(tel.net_recv_kbps), n(tel.disk_read_mbps), n(tel.disk_write_mbps), n(tel.uptime_hours),
      ]
    );

    const isSysUser = (u: any) => {
      if (!u || typeof u !== 'string') return true;
      const up = u.toUpperCase().trim();
      return up.includes('SISTEMA') || up.includes('SYSTEM') || up.includes('AUTORIDADE NT') || up.includes('NT AUTHORITY');
    };
    const cu = tel.current_user && !isSysUser(tel.current_user) ? tel.current_user : null;
    const ll = tel.last_logins?.length ? JSON.stringify(tel.last_logins) : null;
    const av = tel.agent_version ?? null;

    const effectiveStatus = isAgentSocketOpen(machineId) ? 'online' : 'offline';
    await db.execute(
      `INSERT INTO machines (id, client_id, hostname, hardware_hash, previous_hash, agent_key, last_seen, status, agent_version)
       VALUES (?, 'default', ?, '', '', 'agent', NOW(), ?, ?)
       ON DUPLICATE KEY UPDATE last_seen=NOW(), status=VALUES(status),
         \`current_user\`=CASE WHEN ? IS NOT NULL THEN ? WHEN \`current_user\` LIKE '%AUTORIDADE NT%' OR \`current_user\` LIKE '%SISTEMA%' THEN NULL ELSE \`current_user\` END,
         last_logins=CASE WHEN ? IS NOT NULL THEN ? ELSE last_logins END,
         agent_version=COALESCE(?, agent_version),
         agent_update_target=CASE WHEN agent_update_target = ? THEN NULL WHEN agent_update_target < '2.50.50' THEN NULL ELSE agent_update_target END`,
      [machineId, machineId, effectiveStatus, av, cu, cu, ll, ll, av, av]
    );

    // Refresh Redis online TTL cache only if agent socket is actually open
    if (effectiveStatus === 'online') {
      await cache.setex(`machine:online:${machineId}`, 120, 'online');
    }

    // Avaliar regras condicionais de Auto-Remediação (assíncrono / latência zero)
    evaluateSelfHealing(machineId, tel).catch(() => {});
  } catch (err: any) {
    console.error(`[TEL] Falha ao persistir telemetria da máquina ${machineId}: ${err?.message || err}`);
  }
}
