// backend/src/lib/bootstrap-schema.ts
// Spektr RMM — Non-destructive Startup Schema Alignment & Base Seeds
import { db } from './context';
import { SCHEMA_TABLES } from './schema-tables';

export async function ensureSchema(): Promise<void> {
  console.log('[SCHEMA] 🛡️ Verificando e garantindo integridade das tabelas do Spektr RMM...');

  // 1. Garantir que todas as tabelas essenciais existam
  for (const table of SCHEMA_TABLES) {
    try {
      await db.execute(table.sql);
    } catch (err: any) {
      console.warn(`[SCHEMA] Nota ao processar tabela '${table.name}':`, err?.message || err);
    }
  }

  // 2. Garantir compatibilidade de caracteres utf8mb4
  await db.execute('ALTER TABLE machines CONVERT TO CHARACTER SET utf8mb4').catch(() => {});
  await db.execute('ALTER TABLE machine_groups CONVERT TO CHARACTER SET utf8mb4').catch(() => {});
  await db.execute('ALTER TABLE machine_group_members CONVERT TO CHARACTER SET utf8mb4').catch(() => {});

  // 3. Garantir colunas adicionais
  await db.execute('ALTER TABLE machines ADD COLUMN deleted_at DATETIME(6) NULL').catch(() => {});
  await db.execute('ALTER TABLE users ADD COLUMN deleted_at DATETIME(6) NULL').catch(() => {});
  await db.execute('ALTER TABLE clients ADD COLUMN deleted_at DATETIME(6) NULL').catch(() => {});
  await db.execute('ALTER TABLE clients ADD COLUMN monthly_value DECIMAL(10,2) NULL DEFAULT 0').catch(() => {});
  await db.execute('ALTER TABLE clients ADD COLUMN payment_day TINYINT UNSIGNED NULL DEFAULT 10').catch(() => {});
  await db.execute('ALTER TABLE clients ADD COLUMN payment_method VARCHAR(30) NULL').catch(() => {});
  await db.execute('ALTER TABLE clients ADD COLUMN contract_start DATE NULL').catch(() => {});
  await db.execute('ALTER TABLE clients ADD COLUMN contract_end DATE NULL').catch(() => {});
  await db.execute('ALTER TABLE clients ADD COLUMN responsible_name VARCHAR(255) NULL').catch(() => {});
  await db.execute('ALTER TABLE clients ADD COLUMN responsible_phone VARCHAR(20) NULL').catch(() => {});
  await db.execute('ALTER TABLE clients ADD COLUMN notes TEXT NULL').catch(() => {});
  await db.execute("ALTER TABLE clients MODIFY COLUMN plan VARCHAR(40) NOT NULL DEFAULT 'basico'").catch(() => {});
  await db.execute('ALTER TABLE plans MODIFY COLUMN slug VARCHAR(40) NOT NULL').catch(() => {});
  await db.execute('ALTER TABLE plans ADD COLUMN is_active TINYINT(1) NOT NULL DEFAULT 1').catch(() => {});
  await db.execute('ALTER TABLE machines ADD COLUMN agent_update_target VARCHAR(20) NULL').catch(() => {});
  await db.execute('ALTER TABLE machines MODIFY COLUMN agent_update_target VARCHAR(20) NULL').catch(() => {});
  await db.execute("UPDATE machines SET agent_update_target=NULL WHERE agent_update_target < '2.50.50' OR agent_update_target = agent_version").catch(() => {});
  await db.execute('ALTER TABLE machines ADD COLUMN agent_version VARCHAR(20) NULL').catch(() => {});
  await db.execute('ALTER TABLE machines MODIFY COLUMN agent_version VARCHAR(20) NULL').catch(() => {});
  await db.execute('ALTER TABLE machines ADD COLUMN location_source VARCHAR(20) NULL').catch(() => {});
  await db.execute('ALTER TABLE machines MODIFY COLUMN location_source VARCHAR(20) NULL').catch(() => {});
  await db.execute('ALTER TABLE machines ADD COLUMN last_logins LONGTEXT NULL').catch(() => {});
  await db.execute('ALTER TABLE machines MODIFY COLUMN last_logins LONGTEXT NULL').catch(() => {});
  await db.execute('ALTER TABLE machines ADD COLUMN license LONGTEXT NULL').catch(() => {});
  await db.execute('ALTER TABLE machines ADD COLUMN volumes LONGTEXT NULL').catch(() => {});
  await db.execute('ALTER TABLE machines ADD COLUMN current_user VARCHAR(120) NULL').catch(() => {});
  await db.execute("UPDATE machines SET current_user = NULL WHERE current_user LIKE '%AUTORIDADE NT%' OR current_user LIKE '%SISTEMA%' OR current_user LIKE '%SYSTEM%'").catch(() => {});
  await db.execute('ALTER TABLE machines ADD COLUMN uptime_hours DECIMAL(10,2) NULL').catch(() => {});
  await db.execute('ALTER TABLE telemetry ADD COLUMN uptime_hours DECIMAL(10,2) NULL').catch(() => {});
  await db.execute('ALTER TABLE network_inventory ADD COLUMN network_name VARCHAR(150) NULL').catch(() => {});
  await db.execute('ALTER TABLE network_inventory ADD COLUMN adapter_type VARCHAR(50) NULL').catch(() => {});
  await db.execute('ALTER TABLE machine_groups ADD COLUMN address VARCHAR(255) NULL').catch(() => {});
  await db.execute('ALTER TABLE machine_groups ADD COLUMN latitude DECIMAL(10,6) NULL').catch(() => {});
  await db.execute('ALTER TABLE machine_groups ADD COLUMN longitude DECIMAL(10,6) NULL').catch(() => {});
  await db.execute("ALTER TABLE audit_log MODIFY COLUMN hash VARCHAR(64) NULL DEFAULT ''").catch(() => {});
  await db.execute("ALTER TABLE audit_log MODIFY COLUMN prev_hash VARCHAR(64) NULL DEFAULT ''").catch(() => {});
  await db.execute("ALTER TABLE machines MODIFY COLUMN hardware_hash VARCHAR(64) NULL DEFAULT ''").catch(() => {});
  await db.execute("ALTER TABLE machines MODIFY COLUMN previous_hash VARCHAR(64) NULL DEFAULT ''").catch(() => {});
  await db.execute("ALTER TABLE machines MODIFY COLUMN agent_key VARCHAR(64) NULL DEFAULT 'agent'").catch(() => {});
  await db.execute('ALTER TABLE machines MODIFY COLUMN os_name VARCHAR(200) NULL').catch(() => {});
  await db.execute('ALTER TABLE machines MODIFY COLUMN os_version VARCHAR(100) NULL').catch(() => {});
  await db.execute('ALTER TABLE machines MODIFY COLUMN os_arch VARCHAR(50) NULL').catch(() => {});
  await db.execute('ALTER TABLE machines MODIFY COLUMN cpu_model VARCHAR(200) NULL').catch(() => {});
  await db.execute('ALTER TABLE machines MODIFY COLUMN ram_total_mb BIGINT NULL').catch(() => {});
  await db.execute("ALTER TABLE machines MODIFY COLUMN status ENUM('online','offline','warning','maintenance','inactive','archived') NOT NULL DEFAULT 'offline'").catch(() => {});
  await db.execute('CREATE INDEX idx_tel_recorded_at ON telemetry (recorded_at)').catch(() => {});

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
  await db.execute('ALTER TABLE network_devices ADD COLUMN rx_mbps DECIMAL(10,2) NULL').catch(() => {});
  await db.execute('ALTER TABLE network_devices ADD COLUMN tx_mbps DECIMAL(10,2) NULL').catch(() => {});
  await db.execute('ALTER TABLE network_devices ADD COLUMN active_ports INT NULL').catch(() => {});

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
    INSERT IGNORE INTO plans (id, slug, name, price_monthly, max_machines, features, is_active) VALUES
      ('plan_basic', 'basic', 'Básico', 1200.00, 100, '["machines","inventory","telemetry","map"]', 1),
      ('plan_inter', 'intermediate', 'Intermediário', 2400.00, 200, '["machines","inventory","telemetry","map","terminal","deploy","scripts","patches","usb","processes"]', 1),
      ('plan_prem', 'premium', 'Premium', 4200.00, 300, '["machines","inventory","telemetry","map","terminal","deploy","scripts","patches","usb","rdp","ai","reports","audit","processes","resilience"]', 1),
      ('plan_ent', 'enterprise', 'Enterprise', 0.00, 0, '["machines","inventory","telemetry","map","terminal","deploy","scripts","patches","usb","rdp","ai","reports","audit","processes","resilience"]', 1)
  `).catch(() => {});
  await db.execute("DELETE FROM plans WHERE id='plan_starter' OR slug='starter'").catch(() => {});

  await db.execute("UPDATE machines SET status='offline' WHERE status='online'").catch(() => {});
  console.log('[SCHEMA] ✅ Todas as tabelas e migrações verificadas com sucesso!');
}
