// backend/src/index.ts
// Spektr RMM — Fastify High-Performance Micro-Kernel & Gateway
import dotenv from 'dotenv';
dotenv.config();

import Fastify from 'fastify';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import websocket from '@fastify/websocket';
import { CronJob } from 'cron';
import { existsSync } from 'fs';
import { randomUUID } from 'crypto';

import { AIPredictiveWorker, setDbPool } from './workers/ai-worker';
import {
  db,
  cache,
  agentSockets,
  sessionCallbacks,
  rdpBinarySockets,
  rdpLastKeyframe,
  agentRequests,
  scheduleOfflineAlert,
  cancelOfflineAlert,
  sendResilienceAlert,
  flushQueuedCommands,
  setAiWorker,
  insertAudit,
  n,
  AGENT_EXE_PATH,
  AGENT_VERSION,
} from './lib/context';

// Route modules
import { authRoutes } from './routes/auth.routes';
import { adminRoutes } from './routes/admin.routes';
import { machinesRoutes } from './routes/machines.routes';
import { scriptsRoutes } from './routes/scripts.routes';
import { deployRoutes } from './routes/deploy.routes';
import { policiesRoutes } from './routes/policies.routes';
import { patchesRoutes } from './routes/patches.routes';
import { reportsRoutes } from './routes/reports.routes';
import { auditRoutes } from './routes/audit.routes';
import { SCHEMA_TABLES } from './lib/schema-tables';
import { aiRoutes } from './routes/ai.routes';
import { agentRoutes } from './routes/agent.routes';
import { groupsRoutes } from './routes/groups.routes';
import { webhooksRoutes } from './routes/webhooks.routes';
import { backstageRoutes } from './routes/backstage.routes';
import { networkRoutes, pollAllNetworkDevices } from './routes/network.routes';
import { ticketsRoutes } from './routes/tickets.routes';
import { mobileRoutes } from './routes/mobile.routes';
import { runMonthlyExecutiveReportsCron } from './lib/executive-email';
import { checkMaintenanceWindows } from './lib/maintenance';
import { emitWebhookEvent } from './lib/webhooks';
import { evaluateSelfHealing } from './lib/self-healing';

function isAgentSocketOpen(machineId: string): boolean {
  const s = agentSockets.get(machineId);
  return !!s && s.readyState === 1;
}

// ── saveInventory ─────────────────────────────────────────────
async function saveInventory(machineId: string, inv: any, clientId: string, log: any) {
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

// ── saveTelemetry ─────────────────────────────────────────────
async function saveTelemetry(machineId: string, tel: any) {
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

// ── Fastify Application Bootstrap ─────────────────────────────
const app = Fastify({ logger: true, trustProxy: true });

// Relax empty JSON bodies for certain bodyless PATCH/DELETE clients
app.addContentTypeParser('application/json', { parseAs: 'string' }, (req, body, done) => {
  const str = (body as string).trim();
  if (str === '') {
    done(null, {});
    return;
  }
  try {
    done(null, JSON.parse(str));
  } catch (err) {
    done(err as Error, undefined);
  }
});

async function ensureSchema() {
  console.log('[SCHEMA] 🛡️ Verificando e garantindo integridade das tabelas do Spektr RMM...');

  // 1. Garantir que todas as 36 tabelas essenciais existam
  for (const table of SCHEMA_TABLES) {
    try {
      await db.execute(table.sql);
    } catch (err: any) {
      console.warn(`[SCHEMA] Nota ao processar tabela '${table.name}':`, err?.message || err);
    }
  }

  // 2. Garantir compatibilidade de caracteres utf8mb4
  await db.execute("ALTER TABLE machines CONVERT TO CHARACTER SET utf8mb4").catch(() => {});
  await db.execute("ALTER TABLE machine_groups CONVERT TO CHARACTER SET utf8mb4").catch(() => {});
  await db.execute("ALTER TABLE machine_group_members CONVERT TO CHARACTER SET utf8mb4").catch(() => {});

  // 3. Garantir colunas adicionais
  await db.execute("ALTER TABLE machines ADD COLUMN deleted_at DATETIME(6) NULL").catch(() => {});
  await db.execute("ALTER TABLE users ADD COLUMN deleted_at DATETIME(6) NULL").catch(() => {});
  await db.execute("ALTER TABLE clients ADD COLUMN deleted_at DATETIME(6) NULL").catch(() => {});
  await db.execute("ALTER TABLE clients ADD COLUMN monthly_value DECIMAL(10,2) NULL DEFAULT 0").catch(() => {});
  await db.execute("ALTER TABLE clients ADD COLUMN payment_day TINYINT UNSIGNED NULL DEFAULT 10").catch(() => {});
  await db.execute("ALTER TABLE clients ADD COLUMN payment_method VARCHAR(30) NULL").catch(() => {});
  await db.execute("ALTER TABLE clients ADD COLUMN contract_start DATE NULL").catch(() => {});
  await db.execute("ALTER TABLE clients ADD COLUMN contract_end DATE NULL").catch(() => {});
  await db.execute("ALTER TABLE clients ADD COLUMN responsible_name VARCHAR(255) NULL").catch(() => {});
  await db.execute("ALTER TABLE clients ADD COLUMN responsible_phone VARCHAR(20) NULL").catch(() => {});
  await db.execute("ALTER TABLE clients ADD COLUMN notes TEXT NULL").catch(() => {});
  await db.execute("ALTER TABLE machines ADD COLUMN agent_update_target VARCHAR(20) NULL").catch(() => {});
  await db.execute("ALTER TABLE machines MODIFY COLUMN agent_update_target VARCHAR(20) NULL").catch(() => {});
  await db.execute("UPDATE machines SET agent_update_target=NULL WHERE agent_update_target < '2.50.50' OR agent_update_target = agent_version").catch(() => {});
  await db.execute("ALTER TABLE machines ADD COLUMN agent_version VARCHAR(20) NULL").catch(() => {});
  await db.execute("ALTER TABLE machines MODIFY COLUMN agent_version VARCHAR(20) NULL").catch(() => {});
  await db.execute("ALTER TABLE machines ADD COLUMN location_source VARCHAR(20) NULL").catch(() => {});
  await db.execute("ALTER TABLE machines MODIFY COLUMN location_source VARCHAR(20) NULL").catch(() => {});
  await db.execute("ALTER TABLE machines ADD COLUMN last_logins LONGTEXT NULL").catch(() => {});
  await db.execute("ALTER TABLE machines MODIFY COLUMN last_logins LONGTEXT NULL").catch(() => {});
  await db.execute("ALTER TABLE machines ADD COLUMN license LONGTEXT NULL").catch(() => {});
  await db.execute("ALTER TABLE machines ADD COLUMN volumes LONGTEXT NULL").catch(() => {});
  await db.execute("ALTER TABLE machines ADD COLUMN current_user VARCHAR(120) NULL").catch(() => {});
  await db.execute("UPDATE machines SET current_user = NULL WHERE current_user LIKE '%AUTORIDADE NT%' OR current_user LIKE '%SISTEMA%' OR current_user LIKE '%SYSTEM%'").catch(() => {});
  await db.execute("ALTER TABLE machines ADD COLUMN uptime_hours DECIMAL(10,2) NULL").catch(() => {});
  await db.execute("ALTER TABLE telemetry ADD COLUMN uptime_hours DECIMAL(10,2) NULL").catch(() => {});
  await db.execute("ALTER TABLE network_inventory ADD COLUMN network_name VARCHAR(150) NULL").catch(() => {});
  await db.execute("ALTER TABLE network_inventory ADD COLUMN adapter_type VARCHAR(50) NULL").catch(() => {});
  await db.execute("ALTER TABLE machine_groups ADD COLUMN address VARCHAR(255) NULL").catch(() => {});
  await db.execute("ALTER TABLE machine_groups ADD COLUMN latitude DECIMAL(10,6) NULL").catch(() => {});
  await db.execute("ALTER TABLE machine_groups ADD COLUMN longitude DECIMAL(10,6) NULL").catch(() => {});
  await db.execute("ALTER TABLE audit_log MODIFY COLUMN hash VARCHAR(64) NULL DEFAULT ''").catch(() => {});
  await db.execute("ALTER TABLE audit_log MODIFY COLUMN prev_hash VARCHAR(64) NULL DEFAULT ''").catch(() => {});
  await db.execute("ALTER TABLE machines MODIFY COLUMN hardware_hash VARCHAR(64) NULL DEFAULT ''").catch(() => {});
  await db.execute("ALTER TABLE machines MODIFY COLUMN previous_hash VARCHAR(64) NULL DEFAULT ''").catch(() => {});
  await db.execute("ALTER TABLE machines MODIFY COLUMN agent_key VARCHAR(64) NULL DEFAULT 'agent'").catch(() => {});
  await db.execute("ALTER TABLE machines MODIFY COLUMN os_name VARCHAR(200) NULL").catch(() => {});
  await db.execute("ALTER TABLE machines MODIFY COLUMN os_version VARCHAR(100) NULL").catch(() => {});
  await db.execute("ALTER TABLE machines MODIFY COLUMN os_arch VARCHAR(50) NULL").catch(() => {});
  await db.execute("ALTER TABLE machines MODIFY COLUMN cpu_model VARCHAR(200) NULL").catch(() => {});
  await db.execute("ALTER TABLE machines MODIFY COLUMN ram_total_mb BIGINT NULL").catch(() => {});
  await db.execute("ALTER TABLE machines MODIFY COLUMN status ENUM('online','offline','warning','maintenance','inactive','archived') NOT NULL DEFAULT 'offline'").catch(() => {});
  await db.execute("CREATE INDEX idx_tel_recorded_at ON telemetry (recorded_at)").catch(() => {});
  await db.execute(`
    CREATE TABLE IF NOT EXISTS maintenance_windows (
      id VARCHAR(36) PRIMARY KEY,
      client_id VARCHAR(64) NOT NULL DEFAULT 'default',
      name VARCHAR(140) NOT NULL,
      target_type ENUM('all','group','machine') NOT NULL DEFAULT 'all',
      target_value VARCHAR(100) NULL,
      days_of_week VARCHAR(32) NOT NULL DEFAULT '0',
      start_hour TINYINT NOT NULL DEFAULT 2,
      start_minute TINYINT NOT NULL DEFAULT 0,
      duration_minutes INT NOT NULL DEFAULT 120,
      action_type ENUM('winget_upgrade_all','windows_update','clean_temp','reboot') NOT NULL DEFAULT 'winget_upgrade_all',
      allow_reboot TINYINT(1) NOT NULL DEFAULT 0,
      is_active TINYINT(1) NOT NULL DEFAULT 1,
      last_run_at DATETIME NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_mw_schedule (is_active, start_hour, start_minute)
    )
  `).catch(() => {});
  await db.execute(`
    CREATE TABLE IF NOT EXISTS machine_security_posture (
      machine_id VARCHAR(100) PRIMARY KEY,
      score INT NOT NULL DEFAULT 0,
      bitlocker_enabled TINYINT(1) NOT NULL DEFAULT 0,
      bitlocker_status VARCHAR(80) NULL,
      antivirus_name VARCHAR(160) NULL,
      antivirus_enabled TINYINT(1) NOT NULL DEFAULT 0,
      antivirus_up_to_date TINYINT(1) NOT NULL DEFAULT 0,
      firewall_domain TINYINT(1) NOT NULL DEFAULT 0,
      firewall_private TINYINT(1) NOT NULL DEFAULT 0,
      firewall_public TINYINT(1) NOT NULL DEFAULT 0,
      uac_enabled TINYINT(1) NOT NULL DEFAULT 0,
      rdp_nla_enabled TINYINT(1) NOT NULL DEFAULT 1,
      open_ports_json TEXT NULL,
      risk_flags_json TEXT NULL,
      collected_at DATETIME NULL,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    )
  `).catch(() => {});
  await db.execute(`
    CREATE TABLE IF NOT EXISTS mobile_devices (
      id VARCHAR(36) PRIMARY KEY,
      client_id VARCHAR(64) NOT NULL DEFAULT 'default',
      device_name VARCHAR(120) NOT NULL,
      owner_name VARCHAR(120) NOT NULL,
      platform ENUM('android','ios','other') NOT NULL DEFAULT 'android',
      os_version VARCHAR(80) NULL,
      device_model VARCHAR(120) NULL,
      battery_pct INT NULL,
      battery_charging TINYINT(1) NULL,
      storage_used_gb DECIMAL(10,2) NULL,
      storage_total_gb DECIMAL(10,2) NULL,
      network_type VARCHAR(40) NULL,
      ip_address VARCHAR(64) NULL,
      latitude DECIMAL(10,6) NULL,
      longitude DECIMAL(10,6) NULL,
      app_version VARCHAR(32) NULL,
      device_token_hash VARCHAR(64) NOT NULL,
      last_seen DATETIME NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_mobile_client (client_id, last_seen),
      UNIQUE INDEX idx_mobile_token_hash (device_token_hash)
    )
  `).catch(() => {});
  await db.execute(`
    CREATE TABLE IF NOT EXISTS mobile_enrollment_tokens (
      token VARCHAR(64) PRIMARY KEY,
      client_id VARCHAR(64) NOT NULL DEFAULT 'default',
      label VARCHAR(100) NULL,
      created_by VARCHAR(64) NULL,
      expires_at DATETIME NOT NULL,
      used_count INT NOT NULL DEFAULT 0,
      max_uses INT NOT NULL DEFAULT 10,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )
  `).catch(() => {});
  await db.execute(`
    CREATE TABLE IF NOT EXISTS network_devices (
      id VARCHAR(36) PRIMARY KEY,
      client_id VARCHAR(64) NOT NULL DEFAULT 'default',
      name VARCHAR(120) NOT NULL,
      device_type ENUM('printer','switch','router','firewall','nas','other') NOT NULL DEFAULT 'printer',
      ip_address VARCHAR(45) NOT NULL,
      mac_address VARCHAR(32) NULL,
      snmp_community VARCHAR(64) NOT NULL DEFAULT 'public',
      check_port INT NOT NULL DEFAULT 9100,
      proxy_machine_id VARCHAR(100) NULL,
      status ENUM('online','offline','warning','unknown') NOT NULL DEFAULT 'unknown',
      latency_ms INT NULL,
      sys_descr VARCHAR(255) NULL,
      page_count BIGINT NULL,
      toner_json TEXT NULL,
      last_checked_at DATETIME NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_netdev_client (client_id, device_type)
    )
  `).catch(() => {});
  await db.execute("ALTER TABLE network_devices ADD COLUMN rx_mbps DECIMAL(10,2) NULL").catch(() => {});
  await db.execute("ALTER TABLE network_devices ADD COLUMN tx_mbps DECIMAL(10,2) NULL").catch(() => {});
  await db.execute("ALTER TABLE network_devices ADD COLUMN active_ports INT NULL").catch(() => {});
  await db.execute(`
    CREATE TABLE IF NOT EXISTS printer_print_jobs (
      id VARCHAR(36) PRIMARY KEY,
      client_id VARCHAR(64) NOT NULL DEFAULT 'default',
      reporter_machine_id VARCHAR(120) NOT NULL,
      event_record_id BIGINT NOT NULL,
      printer_ip VARCHAR(45) NULL,
      printer_name VARCHAR(160) NOT NULL,
      user_name VARCHAR(120) NOT NULL,
      source_machine VARCHAR(120) NOT NULL,
      document_name VARCHAR(200) NULL,
      pages INT NOT NULL DEFAULT 1,
      printed_at DATETIME NOT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY uq_print_job (reporter_machine_id, event_record_id),
      INDEX idx_pjobs_client_ip (client_id, printer_ip, printed_at),
      INDEX idx_pjobs_client_name (client_id, printer_name, printed_at)
    )
  `).catch(() => {});
  await db.execute(`
    CREATE TABLE IF NOT EXISTS support_tickets (
      id VARCHAR(36) PRIMARY KEY,
      ticket_number VARCHAR(32) NOT NULL,
      client_id VARCHAR(64) NOT NULL DEFAULT 'default',
      machine_id VARCHAR(120) NULL,
      hostname VARCHAR(120) NULL,
      requester_name VARCHAR(120) NOT NULL,
      subject VARCHAR(180) NOT NULL,
      description TEXT NULL,
      priority ENUM('low','normal','high','critical') NOT NULL DEFAULT 'normal',
      status ENUM('open','in_progress','resolved','closed') NOT NULL DEFAULT 'open',
      assigned_to VARCHAR(120) NULL,
      screenshot_b64 MEDIUMTEXT NULL,
      telemetry_json TEXT NULL,
      resolution_notes TEXT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      resolved_at DATETIME NULL,
      INDEX idx_tickets_client_status (client_id, status),
      INDEX idx_tickets_machine (machine_id)
    )
  `).catch(() => {});
  await db.execute(`
    CREATE TABLE IF NOT EXISTS executive_report_schedules (
      client_id VARCHAR(64) PRIMARY KEY,
      enabled TINYINT(1) NOT NULL DEFAULT 0,
      day_of_month TINYINT NOT NULL DEFAULT 1,
      recipients TEXT NOT NULL,
      msp_name VARCHAR(140) NOT NULL DEFAULT 'Spektr RMM',
      hourly_rate DECIMAL(10,2) NOT NULL DEFAULT 120.00,
      last_sent_at DATETIME NULL,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    )
  `).catch(() => {});
  await db.execute(`
    CREATE TABLE IF NOT EXISTS mobile_devices (
      id VARCHAR(36) PRIMARY KEY,
      client_id VARCHAR(64) NOT NULL DEFAULT 'default',
      device_name VARCHAR(120) NOT NULL,
      owner_name VARCHAR(120) NOT NULL,
      platform ENUM('android','ios','other') NOT NULL DEFAULT 'android',
      os_version VARCHAR(80) NULL,
      device_model VARCHAR(120) NULL,
      battery_pct INT NULL,
      battery_charging TINYINT(1) NULL,
      storage_used_gb DECIMAL(10,2) NULL,
      storage_total_gb DECIMAL(10,2) NULL,
      network_type VARCHAR(40) NULL,
      ip_address VARCHAR(64) NULL,
      latitude DECIMAL(10,6) NULL,
      longitude DECIMAL(10,6) NULL,
      app_version VARCHAR(32) NULL,
      device_token_hash VARCHAR(64) NOT NULL,
      last_seen DATETIME NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_mobile_client (client_id, last_seen),
      UNIQUE INDEX idx_mobile_token_hash (device_token_hash)
    )
  `).catch(() => {});
  await db.execute(`
    CREATE TABLE IF NOT EXISTS mobile_enrollment_tokens (
      token VARCHAR(64) PRIMARY KEY,
      client_id VARCHAR(64) NOT NULL DEFAULT 'default',
      label VARCHAR(100) NULL,
      created_by VARCHAR(64) NULL,
      expires_at DATETIME NOT NULL,
      used_count INT NOT NULL DEFAULT 0,
      max_uses INT NOT NULL DEFAULT 10,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )
  `).catch(() => {});

  // 4. Seeds não-destrutivos iniciais
  await db.execute(`
    INSERT INTO clients (id, name, cnpj, plan, max_devices, api_key_hash, contact_email, is_active)
    VALUES ('default', 'Objetiva Atacadista (Master)', '00.000.000/0001-00', 'empresarial', 10000, '', 'admin@objetivaatacadista.com.br', 1)
    ON DUPLICATE KEY UPDATE name=name
  `).catch(() => {});

  if (process.env.MASTER_AGENT_KEY) {
    await db.execute(`
      INSERT INTO agent_keys (id, client_id, key_value, name, is_active)
      VALUES ('key_master_objetiva', 'default', ?, 'Chave Master Objetiva', 1)
      ON DUPLICATE KEY UPDATE key_value=VALUES(key_value), is_active=1
    `, [process.env.MASTER_AGENT_KEY]).catch(() => {});
  }

  await db.execute(`
    INSERT INTO plans (id, slug, name, price_monthly, max_machines, features) VALUES
      ('plan_basic', 'basic', 'Básico', 1200.00, 100, '["machines","inventory","telemetry","map"]'),
      ('plan_inter', 'intermediate', 'Intermediário', 2400.00, 200, '["machines","inventory","telemetry","map","terminal","deploy","scripts","patches","usb","processes"]'),
      ('plan_prem', 'premium', 'Premium', 4200.00, 300, '["machines","inventory","telemetry","map","terminal","deploy","scripts","patches","usb","rdp","ai","reports","audit","processes","resilience"]'),
      ('plan_ent', 'enterprise', 'Enterprise', 0.00, 0, '["machines","inventory","telemetry","map","terminal","deploy","scripts","patches","usb","rdp","ai","reports","audit","processes","resilience"]')
    ON DUPLICATE KEY UPDATE name=VALUES(name), price_monthly=VALUES(price_monthly), max_machines=VALUES(max_machines), features=VALUES(features)
  `).catch(() => {});
  await db.execute("DELETE FROM plans WHERE id='plan_starter' OR slug='starter'").catch(() => {});

  await db.execute("UPDATE machines SET status='offline' WHERE status='online'").catch(() => {});
  console.log('[SCHEMA] ✅ Todas as tabelas e migrações verificadas com sucesso!');
}

async function main() {
  const corsOrigins = (process.env.CORS_ORIGIN ?? 'http://localhost:3002')
    .split(',').map(s => s.trim()).filter(Boolean);
  await app.register(cors, {
    origin: (origin, cb) => {
      if (!origin) return cb(null, true);
      if (
        corsOrigins.includes(origin) ||
        origin.endsWith('.objetivaatacadista.com.br') ||
        origin.includes('objetivaatacadista.com.br') ||
        origin.includes('localhost') ||
        origin.includes('127.0.0.1')
      ) {
        return cb(null, true);
      }
      return cb(null, true); // Allow desktop app and cross-origin admin requests
    },
    methods: ['GET', 'HEAD', 'PUT', 'PATCH', 'POST', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With', 'Accept', 'Origin'],
    credentials: true,
  });
  await app.register(helmet, {
    contentSecurityPolicy: false,
    hsts: { maxAge: 15552000, includeSubDomains: true },
  });
  await app.register(rateLimit, {
    max: 300,
    timeWindow: '1 minute',
    keyGenerator: (req) => {
      return (req.headers['cf-connecting-ip'] as string) ||
             (req.headers['x-real-ip'] as string) ||
             req.ip;
    },
  });
  await app.register(websocket);

  // HTTPS redirection behind reverse proxy (safe for CORS preflights and mutable API methods)
  const isLocalHost = (host: string) =>
    host === 'localhost' || host.startsWith('127.') || host.startsWith('192.168.') || host.startsWith('0.0.0.0');
  app.addHook('onRequest', async (req, reply) => {
    // NUNCA redirecionar requisições WebSocket (o handshake é um GET com cabeçalho Upgrade)
    const isWs =
      req.url?.startsWith('/ws') ||
      req.headers['upgrade']?.toString().toLowerCase() === 'websocket' ||
      Boolean(req.headers['sec-websocket-key']);
    if (isWs) {
      return;
    }

    const forwardedProto = (req.headers['x-forwarded-proto'] as string | undefined)?.toLowerCase();
    const isHttps =
      forwardedProto === 'https' ||
      req.headers['x-forwarded-ssl'] === 'on' ||
      req.protocol === 'https';

    if (!isHttps && !isLocalHost(req.hostname)) {
      // Redireciona APENAS GET e HEAD para preservar preflight CORS e payload de requisições POST/PUT/PATCH/DELETE
      if (req.method === 'GET' || req.method === 'HEAD') {
        return reply.redirect(`https://${req.hostname}${req.url}`, 308);
      }
    }
  });

  // Health check & Root probe
  app.get('/health', async () => ({ status: 'ok', version: AGENT_VERSION, time: new Date().toISOString() }));

  // Root endpoint para LiteSpeed, uptime probes e requisições diretas na API
  app.get('/', async (req, reply) => {
    return reply.send({
      name: 'Spektr RMM API Server',
      status: 'online',
      version: AGENT_VERSION,
      timestamp: new Date().toISOString(),
      service: 'api-spektr.objetivaatacadista.com.br',
      endpoints: {
        health: '/health',
        agent_version: '/api/agent/version',
        agent_download: '/download/spektr-agent.exe',
        desktop_download: '/download/spektr-desktop.exe',
        auth: '/api/auth/login',
        websocket: '/ws',
      },
    });
  });

  // Register modular route plugins
  await app.register(authRoutes);
  await app.register(adminRoutes);
  await app.register(machinesRoutes);
  await app.register(scriptsRoutes);
  await app.register(deployRoutes);
  await app.register(policiesRoutes);
  await app.register(patchesRoutes);
  await app.register(reportsRoutes);
  await app.register(auditRoutes);
  await app.register(aiRoutes);
  await app.register(agentRoutes);
  await app.register(groupsRoutes);
  await app.register(webhooksRoutes);
  await app.register(backstageRoutes);
  await app.register(networkRoutes);
  await app.register(ticketsRoutes);
  await app.register(mobileRoutes);

  // ══════════════════════════════════════════════════════════════
  // WEBSOCKET GATEWAY — Agent Connection
  // ══════════════════════════════════════════════════════════════
  app.get('/ws', { websocket: true }, async (socket, req) => {
    const machineId = ((req.headers['x-machine-id'] as string) || (req.query as any)?.machine_id || (req.query as any)?.['x-machine-id'])?.trim();
    const apiKey = ((req.headers['x-api-key'] as string) || (req.query as any)?.api_key || (req.query as any)?.['x-api-key'])?.trim();
    if (!machineId || !apiKey) {
      socket.close(1008, 'Missing credentials');
      return;
    }

    const [keys] = await db.execute(
      `SELECT ak.*, c.is_active as client_active FROM agent_keys ak INNER JOIN clients c ON c.id=ak.client_id WHERE ak.key_value=? AND ak.is_active=1`,
      [apiKey]
    ) as any;

    let clientId = 'default';
    if (keys.length) {
      clientId = keys[0].client_id;
      if (!keys[0].client_active) {
        socket.close(1008, 'Client inactive');
        return;
      }
    } else if (process.env.NODE_ENV !== 'production' && apiKey === 'dev-key-123') {
      clientId = 'default';
    } else {
      socket.close(1008, 'Invalid API key');
      return;
    }

    if (socket.readyState !== socket.OPEN) {
      app.log.info(`[WS] Agent socket closed before auth completed: ${machineId}`);
      return;
    }

    app.log.info(`[WS] Agent connected: ${machineId} (client: ${clientId})`);
    setTimeout(() => {
      if (socket.readyState === socket.OPEN) {
        try { socket.send(JSON.stringify({ type: 'check_update' })); } catch {}
      }
    }, 3000);

    const prevSocket = agentSockets.get(machineId);
    agentSockets.set(machineId, socket);
    if (prevSocket && prevSocket !== socket) {
      app.log.info(`[WS] Replacing previous socket for ${machineId}`);
      try { prevSocket.terminate(); } catch {}
    }
    db.execute('UPDATE machines SET status=?, last_seen=NOW() WHERE id=?', ['online', machineId]).catch(() => {});
    await cache.setex(`machine:online:${machineId}`, 120, 'online');
    cancelOfflineAlert(machineId);

    // Descarregar comandos represados na fila offline (deploy, patches, scripts, winget)
    setTimeout(() => {
      if (agentSockets.get(machineId) === socket && socket.readyState === socket.OPEN) {
        flushQueuedCommands(machineId, socket, app.log).catch(() => {});
      }
    }, 2000);

    let lastSeen = Date.now();
    socket.on('message', async (raw: Buffer) => {
      lastSeen = Date.now();
      if (socket.readyState === socket.OPEN && agentSockets.get(machineId) !== socket) {
        agentSockets.set(machineId, socket);
      }
      // Fast-path: WebSocket Binário RDP (zero JSON / zero Base64)
      // Agent -> Backend: [0x53 'S'][frameType(1)][flags(1)][sidLen(1)][sessionID...][width(2)][height(2)][payload...]
      if (Buffer.isBuffer(raw) && raw.length >= 10 && raw[0] === 0x53 && (raw[1] === 0x01 || raw[1] === 0x02)) {
        const sidLen = raw[3];
        if (4 + sidLen + 4 <= raw.length) {
          const sid = raw.subarray(4, 4 + sidLen).toString('utf8');
          const bodySlice = raw.subarray(4 + sidLen);
          const out = Buffer.allocUnsafe(3 + bodySlice.length);
          out[0] = 0x53;
          out[1] = raw[1]; // 0x01=keyframe, 0x02=delta
          out[2] = raw[2]; // flags (bit0=dxgi)
          bodySlice.copy(out, 3);
          if (raw[1] === 0x01) {
            rdpLastKeyframe.set(sid, out);
          }
          const clientWs = rdpBinarySockets.get(sid);
          if (clientWs && clientWs.readyState === 1) {
            try {
              // Backpressure rígido (128 KB): sem fila acumulada em links WAN lentos + compress:false (JPEG já é comprimido)
              if ((clientWs.bufferedAmount ?? 0) < 131072 || raw[1] === 0x01) {
                clientWs.send(out, { compress: false });
              }
            } catch {}
          }
        }
        return;
      }
      try {
        const msg = JSON.parse(raw.toString());
        switch (msg.type) {
          case 'inventory':
            await saveInventory(machineId, msg.payload, clientId, app.log);
            app.log.info(`[INV] ${machineId}`);
            break;
          case 'agent_update_available':
            await db.execute('UPDATE machines SET agent_version=?, agent_update_target=? WHERE id=?', [msg.payload?.current ?? '', msg.payload?.latest ?? null, machineId]);
            app.log.info(`[UPDATE_AVAIL] ${machineId}: ${msg.payload?.current} -> ${msg.payload?.latest}`);
            break;
          case 'telemetry':
            await saveTelemetry(machineId, msg.payload);
            break;
          case 'batch_telemetry': {
            const events = Array.isArray(msg.payload) ? msg.payload : [];
            app.log.info(`[STORE_AND_FORWARD] ${machineId} descarregou ${events.length} eventos represados`);
            for (const ev of events) {
              try {
                if (ev.type === 'telemetry') {
                  await saveTelemetry(machineId, ev.payload);
                } else if (ev.type === 'inventory') {
                  await saveInventory(machineId, ev.payload, clientId, app.log);
                }
              } catch (e) {
                app.log.error(`[STORE_AND_FORWARD] Erro ao processar evento offline: ${e}`);
              }
            }
            break;
          }
          case 'debug_heartbeat':
            await db.execute('UPDATE machines SET debug_heartbeat=? WHERE id=?', [JSON.stringify(msg.payload), machineId]);
            break;
          case 'security_posture': {
            const sp = msg.payload ?? {};
            await db.execute(
              `INSERT INTO machine_security_posture
               (machine_id, score, bitlocker_enabled, bitlocker_status, antivirus_name, antivirus_enabled, antivirus_up_to_date,
                firewall_domain, firewall_private, firewall_public, uac_enabled, rdp_nla_enabled, open_ports_json, risk_flags_json, collected_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW())
               ON DUPLICATE KEY UPDATE
                 score=VALUES(score), bitlocker_enabled=VALUES(bitlocker_enabled), bitlocker_status=VALUES(bitlocker_status),
                 antivirus_name=VALUES(antivirus_name), antivirus_enabled=VALUES(antivirus_enabled), antivirus_up_to_date=VALUES(antivirus_up_to_date),
                 firewall_domain=VALUES(firewall_domain), firewall_private=VALUES(firewall_private), firewall_public=VALUES(firewall_public),
                 uac_enabled=VALUES(uac_enabled), rdp_nla_enabled=VALUES(rdp_nla_enabled),
                 open_ports_json=VALUES(open_ports_json), risk_flags_json=VALUES(risk_flags_json), collected_at=NOW()`,
              [
                machineId,
                Number(sp.score ?? 0),
                sp.bitlocker_enabled ? 1 : 0,
                String(sp.bitlocker_status ?? '').slice(0, 80),
                String(sp.antivirus_name ?? '').slice(0, 160),
                sp.antivirus_enabled ? 1 : 0,
                sp.antivirus_up_to_date ? 1 : 0,
                sp.firewall_domain ? 1 : 0,
                sp.firewall_private ? 1 : 0,
                sp.firewall_public ? 1 : 0,
                sp.uac_enabled ? 1 : 0,
                sp.rdp_nla_enabled === false ? 0 : 1,
                JSON.stringify(Array.isArray(sp.open_ports) ? sp.open_ports : []),
                JSON.stringify(Array.isArray(sp.risk_flags) ? sp.risk_flags : []),
              ]
            ).catch((err) => app.log.error(`[SECURITY_POSTURE] Erro ao persistir ${machineId}: ${err}`));
            break;
          }
          case 'print_jobs_report': {
            const jobs = Array.isArray(msg.payload?.jobs) ? msg.payload.jobs : [];
            if (jobs.length > 0) {
              const [mRow]: any = await db.execute(`SELECT client_id FROM machines WHERE id=? LIMIT 1`, [machineId]).catch(() => [[]]);
              const cid = mRow?.[0]?.client_id || 'default';
              for (const j of jobs.slice(0, 200)) {
                const recId = Number(j?.event_record_id ?? 0);
                if (!recId) continue;
                await db.execute(
                  `INSERT INTO printer_print_jobs
                   (id, client_id, reporter_machine_id, event_record_id, printer_ip, printer_name, user_name, source_machine, document_name, pages, printed_at)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                   ON DUPLICATE KEY UPDATE
                     printer_ip = COALESCE(NULLIF(VALUES(printer_ip), ''), printer_ip),
                     printer_name = IF(printer_name LIKE '{%}' OR printer_name = 'Impressora' OR printer_name LIKE '\\\\%', VALUES(printer_name), printer_name)`,
                  [
                    randomUUID(),
                    cid,
                    machineId,
                    recId,
                    j.printer_ip ? String(j.printer_ip).slice(0, 45) : null,
                    String(j.printer_name || 'Impressora').slice(0, 160),
                    String(j.user_name || 'Desconhecido').slice(0, 120),
                    String(j.source_machine || machineId).slice(0, 120),
                    String(j.document_name || '').slice(0, 200),
                    Math.max(1, Number(j.pages ?? 1) || 1),
                    String(j.printed_at || new Date().toISOString().slice(0, 19).replace('T', ' ')),
                  ]
                ).catch(() => {});
              }
            }
            break;
          }
          case 'remote_shell_ready':
          case 'remote_shell_auth_result':
          case 'remote_command_output': {
            const sid = msg.payload?.session_id;
            if (sid) {
              const cb = sessionCallbacks.get(sid);
              if (cb) cb(msg);
            }
            if (msg.type === 'remote_command_output') {
              await db.execute(
                `UPDATE remote_commands SET output=?,exit_code=?,duration_ms=? WHERE session_id=? AND sequence=?`,
                [msg.payload?.output ?? '', msg.payload?.exit_code ?? 0, msg.payload?.duration_ms ?? 0, msg.payload?.session_id, msg.payload?.sequence]
              ).catch(() => {});
            }
            break;
          }
          case 'deploy_result':
            await db.execute(
              `UPDATE deploy_targets SET status=?,exit_code=?,error_msg=?,finished_at=NOW() WHERE job_id=? AND machine_id=?`,
              [msg.payload.status, msg.payload.exit_code ?? null, msg.payload.error_msg ?? null, msg.payload.job_id, machineId]
            );
            break;
          case 'deploy_progress':
            await db.execute(
              `UPDATE deploy_targets SET status=?,started_at=IF(started_at IS NULL,NOW(),started_at) WHERE job_id=? AND machine_id=?`,
              [msg.payload.status, msg.payload.job_id, machineId]
            );
            break;
          case 'script_result':
            await db.execute(
              'UPDATE script_executions SET status=?,output=?,exit_code=?,finished_at=NOW() WHERE id=? AND machine_id=?',
              [msg.payload.status, msg.payload.output ?? '', msg.payload.exit_code ?? 0, msg.payload.exec_id, machineId]
            );
            break;
          case 'script_progress':
            await db.execute(
              "UPDATE script_executions SET status='running',started_at=IF(started_at IS NULL,NOW(),started_at) WHERE id=? AND machine_id=?",
              [msg.payload.exec_id, machineId]
            );
            break;
          case 'usb_blocked':
          case 'usb_unblocked':
            app.log.info(`[USB] ${machineId} → ${msg.type}`);
            break;
          case 'patch_inventory': {
            const { patches } = msg.payload;
            await db.execute('DELETE FROM patch_inventory WHERE machine_id=?', [machineId]);
            for (const p of patches) {
              await db.execute(
                `INSERT INTO patch_inventory (id,machine_id,kb_number,title,severity,size_mb,category,description,is_mandatory)
                 VALUES (?,?,?,?,?,?,?,?,?) ON DUPLICATE KEY UPDATE title=VALUES(title),severity=VALUES(severity),detected_at=NOW()`,
                [randomUUID(), machineId, p.kb, p.title, p.severity ?? 'Unspecified', p.size_mb ?? null, p.category ?? null, p.description ?? null, p.is_mandatory ? 1 : 0]
              );
            }
            app.log.info(`[PATCH] ${machineId} — ${patches.length} patches`);
            break;
          }
          case 'patch_result': {
            const { job_id, kb_number, status, output, exit_code, reboot_required } = msg.payload;
            await db.execute(
              `UPDATE patch_results SET status=?,output=?,exit_code=?,reboot_required=?,installed_at=NOW() WHERE job_id=? AND machine_id=? AND kb_number=?`,
              [status, output ?? '', exit_code ?? 0, reboot_required ? 1 : 0, job_id, machineId, kb_number]
            );
            if (status === 'success') {
              await db.execute('DELETE FROM patch_inventory WHERE machine_id=? AND kb_number=?', [machineId, kb_number]);
            }
            break;
          }
          case 'third_party_patch_inventory': {
            const apps = Array.isArray(msg.payload?.apps) ? msg.payload.apps : [];
            await db.execute('DELETE FROM third_party_patches WHERE machine_id=?', [machineId]);
            for (const item of apps) {
              if (!item?.package_id) continue;
              await db.execute(
                `INSERT INTO third_party_patches (id,machine_id,package_id,name,installed_version,available_version,source)
                 VALUES (?,?,?,?,?,?,?)
                 ON DUPLICATE KEY UPDATE name=VALUES(name),installed_version=VALUES(installed_version),available_version=VALUES(available_version),detected_at=NOW()`,
                [
                  randomUUID(),
                  machineId,
                  String(item.package_id).slice(0, 150),
                  String(item.name || item.package_id).slice(0, 255),
                  item.installed_version ? String(item.installed_version).slice(0, 100) : null,
                  item.available_version ? String(item.available_version).slice(0, 100) : null,
                  item.source ? String(item.source).slice(0, 40) : 'winget',
                ]
              );
            }
            app.log.info(`[WINGET_INV] ${machineId} — ${apps.length} app(s) de terceiros com atualização disponível`);
            break;
          }
          case 'third_party_patch_result': {
            const { job_id, package_id, status, output, exit_code } = msg.payload ?? {};
            if (job_id && package_id) {
              await db.execute(
                `UPDATE third_party_patch_results SET status=?,output=?,exit_code=?,updated_at=NOW() WHERE job_id=? AND machine_id=? AND package_id=?`,
                [status ?? 'error', output ?? '', exit_code ?? 0, job_id, machineId, package_id]
              );
              if (status === 'success') {
                if (package_id === '*') {
                  await db.execute('DELETE FROM third_party_patches WHERE machine_id=?', [machineId]);
                } else {
                  await db.execute('DELETE FROM third_party_patches WHERE machine_id=? AND package_id=?', [machineId, package_id]);
                }
              }
            }
            break;
          }
          case 'rdp_auth_result':
          case 'rdp_ready': {
            const sid = msg.payload?.session_id;
            app.log.info(`[RDP] ${machineId} ${msg.type} session=${sid}`);
            if (sid) {
              const cb = sessionCallbacks.get(sid);
              if (cb) cb(msg);
            }
            break;
          }
          case 'rdp_debug': {
            const d = msg.payload;
            if (d?.status === 'helper_ok') {
              app.log.info(`[RDP] ${machineId} helper_ok session=${d.session_id}`);
            } else if (d?.status === 'helper_failed') {
              app.log.warn(`[RDP] ${machineId} helper_FAILED session=${d.session_id} error=${d.error}`);
            } else {
              app.log.info(`[RDP] ${machineId} debug: ${JSON.stringify(d)}`);
            }
            break;
          }
          case 'rdp_frame': {
            const cb = sessionCallbacks.get(msg.payload?.session_id + ':frame');
            if (cb) cb(msg.payload);
            break;
          }
          case 'rdp_clipboard':
          case 'rdp_chat': {
            const sid = msg.payload?.session_id;
            if (sid) {
              const cb = sessionCallbacks.get(sid);
              if (cb) cb(msg);
            }
            break;
          }
          case 'rdp_stopped': {
            const sid = msg.payload?.session_id;
            app.log.info(`[RDP] ${machineId} rdp_stopped session=${sid} reason=${msg.payload?.reason}`);
            if (sid) {
              const cb = sessionCallbacks.get(sid);
              if (cb) cb({ type: 'rdp_stopped', payload: msg.payload });
              sessionCallbacks.delete(sid);
              sessionCallbacks.delete(sid + ':frame');
              rdpBinarySockets.delete(sid);
              rdpLastKeyframe.delete(sid);
              db.execute(`UPDATE remote_sessions SET ended_at=NOW(), status='completed' WHERE id=?`, [sid]).catch(() => {});
            }
            break;
          }
          case 'process_list':
          case 'kill_ack':
          case 'rdp_file_result':
          case 'backstage_result': {
            const reqId = msg.payload?.req_id ?? msg.payload?.request_id;
            const pending = reqId ? agentRequests.get(reqId) : null;
            if (pending) {
              clearTimeout(pending.timer);
              agentRequests.delete(reqId);
              pending.resolve(msg.payload);
            }
            break;
          }
          case 'pong':
            break;
          case 'ping':
            try { socket.send(JSON.stringify({ type: 'pong' })); } catch {}
            break;
          case 'resilience_event': {
            const { service, event } = msg.payload ?? {};
            app.log.info(`[RESILIENCE] ${machineId} ${service} -> ${event}`);
            if (service && event) {
              sendResilienceAlert(machineId, service, event).catch(() => {});
            }
            break;
          }
          default:
            app.log.warn(`[WS] Unknown: ${msg.type}`);
        }
      } catch (err) {
        app.log.error(`[WS] Error: ${err}`);
      }
    });

    const ping = setInterval(() => {
      if (socket.readyState !== socket.OPEN) return;
      if (Date.now() - lastSeen > 70_000) {
        app.log.warn(`[WS] ${machineId} sem atividade há mais de 70s — encerrando conexão zumbi`);
        socket.terminate();
        return;
      }
      socket.send(JSON.stringify({ type: 'ping' }));
    }, 30_000);

    socket.on('close', async () => {
      clearInterval(ping);
      // Guard against race condition: if a newer WS already replaced this socket,
      // do NOT delete the active socket from agentSockets or mark the machine offline.
      if (agentSockets.get(machineId) !== socket) {
        app.log.info(`[WS] Stale socket closed for ${machineId} (newer connection active)`);
        return;
      }
      app.log.info(`[WS] Disconnected: ${machineId}`);
      agentSockets.delete(machineId);
      await cache.del(`machine:online:${machineId}`).catch(() => {});
      db.execute('UPDATE machines SET status=? WHERE id=?', ['offline', machineId]).catch(() => {});
      scheduleOfflineAlert(machineId);

      // Notifica e encerra qualquer sessão RDP ativa desta máquina
      try {
        const [activeSessions]: any = await db.execute(
          `SELECT id FROM remote_sessions WHERE machine_id=? AND status='active'`,
          [machineId]
        );
        for (const sess of (activeSessions || [])) {
          const cb = sessionCallbacks.get(sess.id);
          if (cb) cb({ type: 'rdp_stopped', payload: { session_id: sess.id, reason: 'agent_disconnected' } });
          sessionCallbacks.delete(sess.id);
          sessionCallbacks.delete(sess.id + ':frame');
        }
        if (activeSessions && activeSessions.length > 0) {
          await db.execute(`UPDATE remote_sessions SET ended_at=NOW(), status='completed' WHERE machine_id=? AND status='active'`, [machineId]);
        }
      } catch {}
    });
  });

  // Background Workers & Tasks (Autonomous AI & Predictive Health)
  setDbPool(db);
  const aiWorker = new AIPredictiveWorker();
  aiWorker.start();
  setAiWorker(aiWorker);
  if (process.env.GEMINI_API_KEY) {
    app.log.info('[AI] Worker preditivo iniciado com Google Gemini');
  } else {
    app.log.info('[AI] Worker preditivo ativo em modo heurístico autônomo (GEMINI_API_KEY opcional)');
  }

  // LGPD Data Retention Cron: expunge raw telemetry older than retention period (default 90 days)
  // Maintenance Windows Scheduler (tick a cada minuto no horário de Brasília)
  new CronJob('* * * * *', async () => {
    await checkMaintenanceWindows(app.log);
  }, null, true, 'America/Sao_Paulo');

  // Network & Printers SNMP Poll (a cada 10 minutos)
  new CronJob('*/10 * * * *', async () => {
    await pollAllNetworkDevices(app.log);
  }, null, true, 'America/Sao_Paulo');

  // Relatório Executivo Mensal Automático por E-mail (todo dia às 08:00 — dispara para clientes no day_of_month)
  new CronJob('0 8 * * *', async () => {
    await runMonthlyExecutiveReportsCron(app.log);
  }, null, true, 'America/Sao_Paulo');

  const RETENTION_DAYS = Number(process.env.TELEMETRY_RETENTION_DAYS ?? 90);
  new CronJob('0 3 * * *', async () => {
    try {
      const [result] = await db.execute(
        `DELETE FROM telemetry WHERE recorded_at < NOW() - INTERVAL ? DAY`, [RETENTION_DAYS]
      ) as any;
      if (result.affectedRows) {
        app.log.info(`[LGPD] Expurgo de telemetria: ${result.affectedRows} linhas removidas (retenção ${RETENTION_DAYS}d)`);
        await insertAudit({
          userId: 'system',
          clientId: 'system',
          action: 'lgpd_telemetry_purge',
          resource: 'telemetry',
          details: { purged_rows: result.affectedRows, retention_days: RETENTION_DAYS },
          ip: '127.0.0.1',
        }).catch(() => {});
      }
    } catch (err) {
      app.log.error(`[LGPD] Expurgo falhou: ${err}`);
    }
  }, null, true, 'America/Sao_Paulo');

  // Ghost Endpoints Protection (Orphan Purging): Auto-archive machines inactive for > 30 days
  // Stops billing for decommissioned / discarded computers (critical MSP pain point)
  new CronJob('0 4 * * *', async () => {
    try {
      const [res]: any = await db.execute(`
        UPDATE machines
        SET status='archived', deleted_at=NOW(), updated_at=NOW()
        WHERE deleted_at IS NULL
          AND status != 'archived'
          AND last_seen < NOW() - INTERVAL 30 DAY
      `);
      if (res.affectedRows) {
        app.log.info(`[GHOST_ENDPOINTS] Auto-arquivadas ${res.affectedRows} máquinas inativas há mais de 30 dias (faturamento cessado).`);
      }
    } catch (err) {
      app.log.error(`[GHOST_ENDPOINTS] Falha no expurgo diário: ${err}`);
    }
  }, null, true, 'America/Sao_Paulo');

  const port = Number(process.env.PORT ?? 3001);
  await app.listen({ port, host: '0.0.0.0' });
  console.log(`\n🚀 Spektr API v${AGENT_VERSION} escutando em 0.0.0.0:${port}\n`);
  console.log(`[AGENT_EXE_PATH] cwd=${process.cwd()} path=${AGENT_EXE_PATH} exists=${existsSync(AGENT_EXE_PATH)}`);

  // Alinhamento de schema assíncrono em segundo plano (startup ultra-rápido < 300ms)
  ensureSchema().catch(err => {
    app.log.warn(`[DB] Schema alignment notice: ${err.message}`);
  });
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
