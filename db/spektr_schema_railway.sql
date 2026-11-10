-- ═══════════════════════════════════════════════════════════════════════════════
-- Spektr RMM — MySQL 8.0 / AWS Aurora MySQL Compatible Schema
-- Version: 1.0 — 2026
-- ═══════════════════════════════════════════════════════════════════════════════

SET FOREIGN_KEY_CHECKS = 0;
SET sql_mode = 'STRICT_TRANS_TABLES,NO_ZERO_IN_DATE,NO_ZERO_DATE,ERROR_FOR_DIVISION_BY_ZERO,NO_ENGINE_SUBSTITUTION';

-- CREATE DATABASE IF NOT EXISTS spektr
--   CHARACTER SET utf8mb4
--   COLLATE utf8mb4_unicode_ci;

-- USE spektr; -- Railway já conecta direto no banco railway

-- ──────────────────────────────────────────────────────────────────────────────
-- 1. CLIENTS
-- ──────────────────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS clients (
  id            CHAR(36)     NOT NULL DEFAULT (UUID()),
  name          VARCHAR(255) NOT NULL,
  cnpj          CHAR(18)     NULL,
  plan          ENUM('basico','intermediario','premium','empresarial') NOT NULL DEFAULT 'basico',
  max_devices   SMALLINT UNSIGNED NOT NULL DEFAULT 100,
  api_key_hash  CHAR(64)     NOT NULL COMMENT 'SHA-256 of the client API key',
  contact_email VARCHAR(255) NOT NULL,
  contact_phone VARCHAR(20)  NULL,
  timezone      VARCHAR(60)  NOT NULL DEFAULT 'America/Sao_Paulo',
  is_active     TINYINT(1)   NOT NULL DEFAULT 1,
  created_at    DATETIME(6)  NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  updated_at    DATETIME(6)  NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  deleted_at    DATETIME(6)  NULL,

  monthly_value     DECIMAL(10,2) NULL DEFAULT 0,
  payment_day       TINYINT UNSIGNED NULL DEFAULT 10,
  payment_method    VARCHAR(30)  NULL,
  contract_start    DATE         NULL,
  contract_end      DATE         NULL,
  responsible_name  VARCHAR(255) NULL,
  responsible_phone VARCHAR(20)  NULL,
  notes             TEXT         NULL,

  PRIMARY KEY (id),
  UNIQUE KEY uq_clients_cnpj (cnpj),
  INDEX idx_clients_plan (plan),
  INDEX idx_clients_active (is_active, deleted_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='Tenant table — one row per customer company';

-- ──────────────────────────────────────────────────────────────────────────────
-- 2. USERS (Technicians / Admins — RBAC)
-- ──────────────────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS users (
  id            CHAR(36)     NOT NULL DEFAULT (UUID()),
  client_id     CHAR(36)     NOT NULL,
  email         VARCHAR(255) NOT NULL,
  name          VARCHAR(255) NOT NULL,
  role          ENUM('superadmin','owner','admin','technician','viewer') NOT NULL DEFAULT 'technician',
  pwd_hash      CHAR(60)     NOT NULL COMMENT 'bcrypt hash',
  totp_secret   CHAR(32)     NULL     COMMENT 'Base32 TOTP seed for 2FA',
  mfa_method    VARCHAR(10)  NULL     COMMENT 'totp | email | NULL (2FA off)',
  must_change_password TINYINT(1) NOT NULL DEFAULT 0 COMMENT 'Forces password change on next login (set on account creation)',
  lgpd_consent_at DATETIME(6) NULL COMMENT 'When the user accepted the LGPD data-processing banner',
  tos_accepted_at DATETIME(6) NULL COMMENT 'When the user accepted the Terms of Service',
  last_login    DATETIME(6)  NULL,
  is_active     TINYINT(1)   NOT NULL DEFAULT 1,
  created_at    DATETIME(6)  NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  updated_at    DATETIME(6)  NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  deleted_at    DATETIME(6)  NULL,

  PRIMARY KEY (id),
  UNIQUE KEY uq_users_email (email),
  INDEX idx_users_client (client_id),
  CONSTRAINT fk_users_client FOREIGN KEY (client_id) REFERENCES clients(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ──────────────────────────────────────────────────────────────────────────────
-- 3. MACHINES
-- ──────────────────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS machines (
  id                CHAR(36)     NOT NULL DEFAULT (UUID()),
  client_id         CHAR(36)     NOT NULL,
  hostname          VARCHAR(255) NOT NULL,
  os_name           VARCHAR(100) NULL,
  os_version        VARCHAR(100) NULL,
  os_arch           VARCHAR(20)  NULL,
  cpu_model         VARCHAR(255) NULL,
  ram_total_mb      INT UNSIGNED NULL,

  -- Hardware fingerprint
  hardware_hash     CHAR(64)     NOT NULL,
  previous_hash     CHAR(64)     NULL,
  hash_changed_at   DATETIME(6)  NULL COMMENT 'When last hardware change was detected',

  -- Agent
  agent_version     VARCHAR(20)  NULL,
  agent_update_target VARCHAR(20) NULL COMMENT 'Set when an auto-update starts, cleared once agent_version reports this value',
  debug_heartbeat     VARCHAR(64) NULL COMMENT 'Temporary diagnostic: last debug_heartbeat payload received, independent of telemetryLoop',
  agent_key         CHAR(64)     NOT NULL COMMENT 'Per-machine HMAC secret',
  last_seen         DATETIME(6)  NULL,
  `current_user`    VARCHAR(255) NULL COMMENT 'Logged-in Windows user, from telemetry (WTS/WMI detection)',
  last_logins       JSON         NULL COMMENT 'Recent login history snapshot, from telemetry',

  -- Network
  ip_address        VARCHAR(45)  NULL COMMENT 'IPv4 or IPv6',

  -- Geolocation (own GPS fix; group location takes precedence when set)
  latitude          DECIMAL(10,7) NULL,
  longitude         DECIMAL(10,7) NULL,
  location_source   VARCHAR(20)  NULL COMMENT 'gps | group | ip',
  public_ip         VARCHAR(45)  NULL,
  city              VARCHAR(120) NULL,
  region            VARCHAR(120) NULL,
  country           VARCHAR(120) NULL,
  country_code      VARCHAR(5)   NULL,
  isp               VARCHAR(255) NULL,

  -- Volumes/partitions snapshot (JSON array) — mirrored into disk_inventory too
  volumes           JSON         NULL,

  -- Windows license snapshot (JSON object) — same pattern as volumes above
  license           JSON         NULL,

  -- Status
  status            ENUM('online','offline','warning','maintenance') NOT NULL DEFAULT 'offline',

  created_at        DATETIME(6)  NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  updated_at        DATETIME(6)  NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  deleted_at        DATETIME(6)  NULL,

  PRIMARY KEY (id),
  INDEX idx_machines_client (client_id),
  INDEX idx_machines_status (status, deleted_at),
  INDEX idx_machines_last_seen (last_seen),
  INDEX idx_machines_hash (hardware_hash),
  CONSTRAINT fk_machines_client FOREIGN KEY (client_id) REFERENCES clients(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ──────────────────────────────────────────────────────────────────────────────
-- 4. HARDWARE INVENTORY
-- ──────────────────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS bios_inventory (
  id            INT UNSIGNED NOT NULL AUTO_INCREMENT,
  machine_id    CHAR(36)     NOT NULL,
  manufacturer  VARCHAR(100) NULL,
  version       VARCHAR(100) NULL,
  serial_number VARCHAR(100) NULL,
  release_date  VARCHAR(30)  NULL,
  collected_at  DATETIME(6)  NOT NULL,

  PRIMARY KEY (id),
  INDEX idx_bios_machine (machine_id, collected_at),
  CONSTRAINT fk_bios_machine FOREIGN KEY (machine_id) REFERENCES machines(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS baseboard_inventory (
  id            INT UNSIGNED NOT NULL AUTO_INCREMENT,
  machine_id    CHAR(36)     NOT NULL,
  manufacturer  VARCHAR(100) NULL,
  product       VARCHAR(100) NULL,
  serial_number VARCHAR(100) NULL,
  version       VARCHAR(50)  NULL,
  collected_at  DATETIME(6)  NOT NULL,

  PRIMARY KEY (id),
  INDEX idx_bb_machine (machine_id, collected_at),
  CONSTRAINT fk_bb_machine FOREIGN KEY (machine_id) REFERENCES machines(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS cpu_inventory (
  id                INT UNSIGNED NOT NULL AUTO_INCREMENT,
  machine_id        CHAR(36)     NOT NULL,
  name              VARCHAR(255) NULL,
  manufacturer      VARCHAR(100) NULL,
  processor_id      VARCHAR(100) NULL,
  cores             TINYINT UNSIGNED NULL,
  logical_cores     TINYINT UNSIGNED NULL,
  max_clock_mhz     INT UNSIGNED  NULL,
  architecture      VARCHAR(20)  NULL,
  socket            VARCHAR(50)  NULL,
  collected_at      DATETIME(6)  NOT NULL,

  PRIMARY KEY (id),
  INDEX idx_cpu_machine (machine_id, collected_at),
  CONSTRAINT fk_cpu_machine FOREIGN KEY (machine_id) REFERENCES machines(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS ram_inventory (
  id                INT UNSIGNED NOT NULL AUTO_INCREMENT,
  machine_id        CHAR(36)     NOT NULL,
  slot              VARCHAR(50)  NOT NULL,
  bank              VARCHAR(50)  NULL,
  capacity_mb       INT UNSIGNED NOT NULL,
  speed_mhz         INT UNSIGNED NULL,
  manufacturer      VARCHAR(100) NULL,
  serial_number     VARCHAR(100) NULL,
  part_number       VARCHAR(100) NULL,
  memory_type       VARCHAR(30)  NULL COMMENT 'DDR4, DDR5, LPDDR5 etc.',
  voltage_v         DECIMAL(4,3) NULL,
  collected_at      DATETIME(6)  NOT NULL,

  PRIMARY KEY (id),
  INDEX idx_ram_machine (machine_id, collected_at),
  CONSTRAINT fk_ram_machine FOREIGN KEY (machine_id) REFERENCES machines(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS disk_inventory (
  id                          INT UNSIGNED NOT NULL AUTO_INCREMENT,
  machine_id                  CHAR(36)     NOT NULL,
  device_id                   VARCHAR(100) NOT NULL COMMENT 'e.g. \\\\.\\PHYSICALDRIVE0',
  model                       VARCHAR(255) NULL,
  serial_number               VARCHAR(100) NULL,
  size_gb                     DECIMAL(10,2) NULL,
  interface_type              VARCHAR(30)  NULL COMMENT 'NVMe | SATA | SAS | USB',
  media_type                  VARCHAR(30)  NULL COMMENT 'SSD | HDD | NVMe SSD',
  firmware                    VARCHAR(50)  NULL,

  -- SMART data
  health_status               VARCHAR(20)  NOT NULL DEFAULT 'Unknown',
  temperature_c               TINYINT UNSIGNED NULL,
  power_on_hours              INT UNSIGNED  NULL,
  wear_pct                    TINYINT UNSIGNED NULL COMMENT 'SSD/NVMe wear level 0–100',
  smart_reallocated_sectors   BIGINT UNSIGNED NOT NULL DEFAULT 0,
  smart_read_errors           BIGINT UNSIGNED NOT NULL DEFAULT 0,
  smart_write_errors          BIGINT UNSIGNED NOT NULL DEFAULT 0,

  collected_at                DATETIME(6)  NOT NULL,

  PRIMARY KEY (id),
  INDEX idx_disk_machine (machine_id, collected_at),
  INDEX idx_disk_health (health_status, wear_pct, smart_reallocated_sectors),
  CONSTRAINT fk_disk_machine FOREIGN KEY (machine_id) REFERENCES machines(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS gpu_inventory (
  id            INT UNSIGNED NOT NULL AUTO_INCREMENT,
  machine_id    CHAR(36)     NOT NULL,
  name          VARCHAR(255) NULL,
  vram_mb       INT UNSIGNED NULL,
  driver_version VARCHAR(50) NULL,
  pnp_device_id VARCHAR(255) NULL,
  collected_at  DATETIME(6)  NOT NULL,

  PRIMARY KEY (id),
  INDEX idx_gpu_machine (machine_id),
  CONSTRAINT fk_gpu_machine FOREIGN KEY (machine_id) REFERENCES machines(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS network_inventory (
  id            INT UNSIGNED NOT NULL AUTO_INCREMENT,
  machine_id    CHAR(36)     NOT NULL,
  mac_address   CHAR(17)     NOT NULL,
  description   VARCHAR(255) NULL,
  ip_addresses  JSON         NULL COMMENT '["192.168.1.45"]',
  gateway       VARCHAR(45)  NULL,
  collected_at  DATETIME(6)  NOT NULL,

  PRIMARY KEY (id),
  INDEX idx_net_machine (machine_id),
  INDEX idx_net_mac (mac_address),
  CONSTRAINT fk_net_machine FOREIGN KEY (machine_id) REFERENCES machines(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ──────────────────────────────────────────────────────────────────────────────
-- 5. SOFTWARE INVENTORY
-- ──────────────────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS software_inventory (
  id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  machine_id    CHAR(36)     NOT NULL,
  name          VARCHAR(255) NOT NULL,
  version       VARCHAR(100) NULL,
  publisher     VARCHAR(255) NULL,
  install_date  DATE         NULL,
  size_kb       INT UNSIGNED NULL,
  detected_at   DATETIME(6)  NOT NULL,

  PRIMARY KEY (id),
  INDEX idx_sw_machine (machine_id),
  INDEX idx_sw_name (name(100)),
  CONSTRAINT fk_sw_machine FOREIGN KEY (machine_id) REFERENCES machines(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ──────────────────────────────────────────────────────────────────────────────
-- 6. HARDWARE HASH HISTORY (Change Detection)
-- ──────────────────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS hardware_hash_history (
  id              BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  machine_id      CHAR(36)     NOT NULL,
  hash            CHAR(64)     NOT NULL,
  previous_hash   CHAR(64)     NULL,
  change_detected TINYINT(1)   NOT NULL DEFAULT 0,
  change_details  JSON         NULL
    COMMENT '{"added":["RAM:SLOT_A2:NEW_SN"],"removed":["RAM:SLOT_A2:OLD_SN"]}',
  recorded_at     DATETIME(6)  NOT NULL DEFAULT CURRENT_TIMESTAMP(6),

  PRIMARY KEY (id),
  INDEX idx_hwh_machine (machine_id, recorded_at),
  INDEX idx_hwh_changes (change_detected, recorded_at),
  CONSTRAINT fk_hwh_machine FOREIGN KEY (machine_id) REFERENCES machines(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ──────────────────────────────────────────────────────────────────────────────
-- 7. MAINTENANCE HISTORY (Hardware Lifecycle Timeline)
-- ──────────────────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS maintenance_history (
  id                BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  machine_id        CHAR(36)     NOT NULL,
  technician_id     CHAR(36)     NULL COMMENT 'NULL = automated event from agent',

  event_type        ENUM(
    'hardware_change',    -- hash mismatch auto-detected
    'part_replaced',      -- technician confirmed replacement
    'part_added',         -- new component installed
    'preventive',         -- scheduled preventive maintenance
    'corrective',         -- unplanned repair after failure
    'firmware_update',    -- BIOS / firmware / driver update
    'software_install',   -- relevant software lifecycle event
    'warranty_service',   -- sent to manufacturer
    'end_of_life'         -- device decommissioned
  ) NOT NULL,

  component         VARCHAR(50)  NULL COMMENT 'disk | ram | cpu | gpu | baseboard | psu',
  description       TEXT         NOT NULL,

  -- Part tracking
  old_serial        VARCHAR(100) NULL,
  new_serial        VARCHAR(100) NULL,
  old_model         VARCHAR(255) NULL,
  new_model         VARCHAR(255) NULL,

  -- Hash context
  hash_before       CHAR(64)     NULL,
  hash_after        CHAR(64)     NULL,

  -- Financials
  cost_brl          DECIMAL(10,2) NULL,
  notes             TEXT         NULL,

  occurred_at       DATETIME(6)  NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  created_at        DATETIME(6)  NOT NULL DEFAULT CURRENT_TIMESTAMP(6),

  PRIMARY KEY (id),
  INDEX idx_maint_machine (machine_id, occurred_at),
  INDEX idx_maint_tech (technician_id),
  INDEX idx_maint_type (event_type, occurred_at),
  CONSTRAINT fk_maint_machine FOREIGN KEY (machine_id) REFERENCES machines(id) ON DELETE CASCADE,
  CONSTRAINT fk_maint_tech FOREIGN KEY (technician_id) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ──────────────────────────────────────────────────────────────────────────────
-- 8. TELEMETRY — PARTITIONED BY MONTH (handles GB/day at scale)
-- ──────────────────────────────────────────────────────────────────────────────
-- Partitioning prune: queries with WHERE recorded_at BETWEEN ... touch only
-- the relevant partition(s), cutting I/O by 95%+ for date-range scans.

CREATE TABLE IF NOT EXISTS telemetry (
  id                BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  machine_id        CHAR(36)     NOT NULL,

  cpu_usage_pct     DECIMAL(5,2) NULL,
  cpu_temp_c        DECIMAL(5,2) NULL,

  ram_used_mb       INT UNSIGNED NULL,
  ram_total_mb      INT UNSIGNED NULL,
  ram_usage_pct     DECIMAL(5,2) NULL,

  -- JSON for multi-drive support: {"C:": {"used_pct": 72.5, "temp_c": 38.0}}
  disk_usage        JSON         NULL,

  net_sent_kbps     INT UNSIGNED NULL,
  net_recv_kbps     INT UNSIGNED NULL,
  disk_read_mbps    DECIMAL(10,2) NULL,
  disk_write_mbps   DECIMAL(10,2) NULL,
  uptime_hours      INT UNSIGNED NULL,

  recorded_at       DATETIME(6)  NOT NULL,

  PRIMARY KEY (id, recorded_at),
  INDEX idx_tel_machine_time (machine_id, recorded_at),
  INDEX idx_tel_temp (cpu_temp_c),
  INDEX idx_tel_ram  (ram_usage_pct)
)
ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
PARTITION BY RANGE (TO_DAYS(recorded_at)) (
  PARTITION p2026_01 VALUES LESS THAN (TO_DAYS('2026-02-01')),
  PARTITION p2026_02 VALUES LESS THAN (TO_DAYS('2026-03-01')),
  PARTITION p2026_03 VALUES LESS THAN (TO_DAYS('2026-04-01')),
  PARTITION p2026_04 VALUES LESS THAN (TO_DAYS('2026-05-01')),
  PARTITION p2026_05 VALUES LESS THAN (TO_DAYS('2026-06-01')),
  PARTITION p2026_06 VALUES LESS THAN (TO_DAYS('2026-07-01')),
  PARTITION p2026_07 VALUES LESS THAN (TO_DAYS('2026-08-01')),
  PARTITION p2026_08 VALUES LESS THAN (TO_DAYS('2026-09-01')),
  PARTITION p2026_09 VALUES LESS THAN (TO_DAYS('2026-10-01')),
  PARTITION p2026_10 VALUES LESS THAN (TO_DAYS('2026-11-01')),
  PARTITION p2026_11 VALUES LESS THAN (TO_DAYS('2026-12-01')),
  PARTITION p2026_12 VALUES LESS THAN (TO_DAYS('2027-01-01')),
  PARTITION p_future VALUES LESS THAN MAXVALUE
);

-- Auto-add next month's partition on the 25th of each month
DELIMITER $$
CREATE EVENT IF NOT EXISTS evt_add_telemetry_partition
ON SCHEDULE EVERY 1 MONTH
STARTS '2026-01-25 03:00:00'
DO BEGIN
  DECLARE next_label VARCHAR(7);
  DECLARE next_bound DATETIME;
  SET next_label = DATE_FORMAT(DATE_ADD(NOW(), INTERVAL 2 MONTH), '%Y_%m');
  SET next_bound  = DATE_FORMAT(DATE_ADD(NOW(), INTERVAL 3 MONTH), '%Y-%m-01 00:00:00');
  SET @ddl = CONCAT(
    'ALTER TABLE telemetry REORGANIZE PARTITION p_future INTO (',
    'PARTITION p', next_label, ' VALUES LESS THAN (TO_DAYS(''', next_bound, ''')),',
    'PARTITION p_future VALUES LESS THAN MAXVALUE)'
  );
  PREPARE stmt FROM @ddl;
  EXECUTE stmt;
  DEALLOCATE PREPARE stmt;
END$$
DELIMITER ;

-- ──────────────────────────────────────────────────────────────────────────────
-- 9. AI PREDICTIONS
-- ──────────────────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS ai_predictions (
  id                          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  machine_id                  CHAR(36)     NOT NULL,
  risk_score                  TINYINT UNSIGNED NOT NULL COMMENT '0–100',
  component                   VARCHAR(30)  NOT NULL,
  prediction                  TEXT         NOT NULL,
  estimated_days_to_failure   SMALLINT UNSIGNED NULL,
  confidence                  ENUM('high','medium','low') NOT NULL,
  recommended_action          TEXT         NOT NULL,
  priority                    ENUM('critical','high','medium','low') NOT NULL,
  raw_evidence                JSON         NOT NULL,
  ai_model                    VARCHAR(50)  NOT NULL DEFAULT 'gpt-4o-mini',

  -- Resolution tracking
  is_resolved                 TINYINT(1)   NOT NULL DEFAULT 0,
  resolved_by                 CHAR(36)     NULL,
  resolved_at                 DATETIME(6)  NULL,
  resolution_notes            TEXT         NULL,

  generated_at                DATETIME(6)  NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  updated_at                  DATETIME(6)  NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),

  PRIMARY KEY (id),
  UNIQUE KEY uq_prediction_active (machine_id, component)
    COMMENT 'One active prediction per machine+component; upserted each cycle',
  INDEX idx_ai_priority (priority, is_resolved, generated_at),
  INDEX idx_ai_risk (risk_score DESC),
  INDEX idx_ai_machine (machine_id, generated_at DESC),
  CONSTRAINT fk_ai_machine FOREIGN KEY (machine_id) REFERENCES machines(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ──────────────────────────────────────────────────────────────────────────────
-- 10. POLICIES & AUTOMATION RULES
-- ──────────────────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS policies (
  id              CHAR(36)     NOT NULL DEFAULT (UUID()),
  client_id       CHAR(36)     NOT NULL,
  name            VARCHAR(255) NOT NULL,
  description     TEXT         NULL,

  -- {"metric":"cpu_temp_c","operator":"gt","value":85,"duration_minutes":5}
  trigger_config  JSON         NOT NULL,
  -- {"type":"alert_email","recipients":["admin@co.com"]}
  -- {"type":"block_usb","target":"all"}
  action_config   JSON         NOT NULL,

  scope           ENUM('client','machine','group') NOT NULL DEFAULT 'client',
  target_ids      JSON         NULL COMMENT 'Array of machine UUIDs this policy applies to',
  is_active       TINYINT(1)   NOT NULL DEFAULT 1,
  created_by      CHAR(36)     NOT NULL,
  created_at      DATETIME(6)  NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  updated_at      DATETIME(6)  NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),

  PRIMARY KEY (id),
  INDEX idx_policies_client (client_id, is_active),
  CONSTRAINT fk_policies_client FOREIGN KEY (client_id) REFERENCES clients(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ──────────────────────────────────────────────────────────────────────────────
-- 11. REMOTE SESSIONS
-- ──────────────────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS remote_sessions (
  id              CHAR(36)     NOT NULL DEFAULT (UUID()),
  machine_id      CHAR(36)     NOT NULL,
  technician_id   CHAR(36)     NOT NULL,
  session_type    ENUM('terminal','deploy','usb_control','file_transfer') NOT NULL,
  started_at      DATETIME(6)  NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  ended_at        DATETIME(6)  NULL,
  -- Full command log in S3; only its hash stored for tamper detection
  log_s3_key      VARCHAR(512) NULL,
  log_hash        CHAR(64)     NULL COMMENT 'SHA-256 of the session log file',
  ip_address      VARCHAR(45)  NOT NULL,
  status          ENUM('active','completed','error','terminated') NOT NULL DEFAULT 'active',

  PRIMARY KEY (id),
  INDEX idx_sess_machine (machine_id, started_at DESC),
  INDEX idx_sess_tech (technician_id),
  CONSTRAINT fk_sess_machine FOREIGN KEY (machine_id) REFERENCES machines(id) ON DELETE CASCADE,
  CONSTRAINT fk_sess_tech    FOREIGN KEY (technician_id) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ──────────────────────────────────────────────────────────────────────────────
-- 12. AUDIT LOG — IMUTÁVEL (LGPD Compliance)
--
-- The application DB user (spektr_app) must NOT have UPDATE or DELETE on this table.
-- REVOKE UPDATE, DELETE ON spektr.audit_log FROM 'spektr_app'@'%';
--
-- Integrity is double-enforced:
--   a) Application layer computes and stores integrity_hash
--   b) DB triggers REJECT any UPDATE or DELETE attempt
-- ──────────────────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS audit_log (
  id              BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,

  -- QUEM
  actor_type      ENUM('user','system','api','agent') NOT NULL,
  actor_id        VARCHAR(100) NOT NULL COMMENT 'User UUID, ai_worker, agent machine ID, etc.',
  actor_name      VARCHAR(255) NULL     COMMENT 'Denormalized for historical fidelity',
  actor_ip        VARCHAR(45)  NULL,

  -- O QUÊ
  action          VARCHAR(100) NOT NULL
    COMMENT 'remote_terminal_opened | usb_blocked | deploy_executed | login | ai_analysis_cycle ...',
  resource_type   VARCHAR(50)  NULL     COMMENT 'machine | user | policy | client',
  resource_id     VARCHAR(100) NULL,

  -- CONTEXTO
  client_id       CHAR(36)     NULL,
  machine_id      CHAR(36)     NULL,
  details         JSON         NULL
    COMMENT 'Full context: before/after values, command executed, duration, etc.',

  -- INTEGRIDADE
  -- SHA-256( CONCAT(actor_id, action, resource_id, created_at_epoch_ms) )
  -- Verified on export for LGPD audit reports
  integrity_hash  CHAR(64)     NOT NULL,
  prev_hash       CHAR(64)     NULL COMMENT 'Chain link to previous row''s integrity_hash — verified in /api/audit/verify',

  created_at      DATETIME(6)  NOT NULL DEFAULT CURRENT_TIMESTAMP(6),

  PRIMARY KEY (id),
  INDEX idx_audit_actor   (actor_id, created_at),
  INDEX idx_audit_machine (machine_id, created_at),
  INDEX idx_audit_client  (client_id, created_at),
  INDEX idx_audit_action  (action, created_at),
  INDEX idx_audit_time    (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='Immutable LGPD audit trail. UPDATE and DELETE blocked by triggers.';

-- Triggers enforce immutability at the database engine level
DELIMITER $$

CREATE TRIGGER trg_audit_no_update
BEFORE UPDATE ON audit_log
FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000'
    SET MESSAGE_TEXT = '[SPEKTR] audit_log is immutable — UPDATE rejected';
END$$

CREATE TRIGGER trg_audit_no_delete
BEFORE DELETE ON audit_log
FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000'
    SET MESSAGE_TEXT = '[SPEKTR] audit_log is immutable — DELETE rejected';
END$$

DELIMITER ;

-- ──────────────────────────────────────────────────────────────────────────────
-- GRANTS — Principle of Least Privilege
-- ──────────────────────────────────────────────────────────────────────────────

-- Application user (backend API)
-- CREATE USER 'spektr_app'@'%' IDENTIFIED BY '<strong-password>';
-- GRANT SELECT, INSERT, UPDATE, DELETE ON spektr.* TO 'spektr_app'@'%';
-- REVOKE UPDATE, DELETE ON spektr.audit_log FROM 'spektr_app'@'%';

-- Read-only user (analytics / BI)
-- CREATE USER 'spektr_ro'@'%' IDENTIFIED BY '<strong-password>';
-- GRANT SELECT ON spektr.* TO 'spektr_ro'@'%';

-- ──────────────────────────────────────────────────────────────────────────────
-- PLANS, BILLING & AGENT KEYS
-- ──────────────────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS plans (
  id             CHAR(36)      NOT NULL DEFAULT (UUID()),
  slug           VARCHAR(20)   NOT NULL,
  name           VARCHAR(100)  NOT NULL,
  price_monthly  DECIMAL(10,2) NOT NULL DEFAULT 0,
  max_machines   INT UNSIGNED  NOT NULL DEFAULT 0,
  features       JSON          NULL,
  created_at     DATETIME(6)   NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  updated_at     DATETIME(6)   NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  PRIMARY KEY (id),
  UNIQUE KEY uq_plans_slug (slug)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT INTO plans (slug, name, price_monthly, max_machines, features) VALUES
  ('basic',        'Básico',        1200.00, 100, '["machines","inventory","telemetry","map"]'),
  ('intermediate', 'Intermediário', 2400.00, 200, '["machines","inventory","telemetry","map","terminal","deploy","scripts","patches","usb","processes"]'),
  ('premium',      'Premium',       4200.00, 300, '["machines","inventory","telemetry","map","terminal","deploy","scripts","patches","usb","rdp","ai","reports","audit","processes","resilience"]'),
  ('enterprise',   'Enterprise',    0.00,    0,   '["machines","inventory","telemetry","map","terminal","deploy","scripts","patches","usb","rdp","ai","reports","audit","processes","resilience"]')
ON DUPLICATE KEY UPDATE slug=slug;

CREATE TABLE IF NOT EXISTS client_payments (
  id              CHAR(36)      NOT NULL DEFAULT (UUID()),
  client_id       CHAR(36)      NOT NULL,
  reference       VARCHAR(255)  NULL,
  due_date        DATE          NOT NULL,
  amount          DECIMAL(10,2) NOT NULL,
  payment_method  VARCHAR(30)   NULL,
  status          ENUM('pending','paid','overdue') NOT NULL DEFAULT 'pending',
  paid_date       DATE          NULL,
  notes           TEXT          NULL,
  created_at      DATETIME(6)   NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  updated_at      DATETIME(6)   NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  PRIMARY KEY (id),
  INDEX idx_payments_client (client_id, status),
  CONSTRAINT fk_payments_client FOREIGN KEY (client_id) REFERENCES clients(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS agent_keys (
  id          CHAR(36)     NOT NULL DEFAULT (UUID()),
  client_id   CHAR(36)     NOT NULL,
  key_value   VARCHAR(64)  NOT NULL,
  name        VARCHAR(120) NULL,
  is_active   TINYINT(1)   NOT NULL DEFAULT 1,
  created_at  DATETIME(6)  NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (id),
  UNIQUE KEY uq_agent_keys_value (key_value),
  INDEX idx_agent_keys_client (client_id),
  CONSTRAINT fk_agent_keys_client FOREIGN KEY (client_id) REFERENCES clients(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ──────────────────────────────────────────────────────────────────────────────
-- MACHINE GROUPS (also used for group-level geolocation)
-- ──────────────────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS machine_groups (
  id           CHAR(36)      NOT NULL DEFAULT (UUID()),
  client_id    CHAR(36)      NOT NULL,
  name         VARCHAR(120)  NOT NULL,
  description  TEXT          NULL,
  address      VARCHAR(255)  NULL,
  latitude     DECIMAL(10,7) NULL,
  longitude    DECIMAL(10,7) NULL,
  created_at   DATETIME(6)   NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (id),
  INDEX idx_groups_client (client_id),
  CONSTRAINT fk_groups_client FOREIGN KEY (client_id) REFERENCES clients(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS machine_group_members (
  group_id    CHAR(36) NOT NULL,
  machine_id  CHAR(36) NOT NULL,
  PRIMARY KEY (group_id, machine_id),
  CONSTRAINT fk_gm_group   FOREIGN KEY (group_id)   REFERENCES machine_groups(id) ON DELETE CASCADE,
  CONSTRAINT fk_gm_machine FOREIGN KEY (machine_id) REFERENCES machines(id)       ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ──────────────────────────────────────────────────────────────────────────────
-- DEPLOY (software installation jobs)
-- ──────────────────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS deploy_jobs (
  id           CHAR(36)     NOT NULL DEFAULT (UUID()),
  client_id    CHAR(36)     NULL,
  name         VARCHAR(255) NOT NULL,
  source_type  VARCHAR(30)  NULL,
  source_url   TEXT         NULL,
  args         TEXT         NULL,
  created_by   CHAR(36)     NULL,
  created_at   DATETIME(6)  NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (id),
  INDEX idx_deploy_jobs_client (client_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS deploy_targets (
  id            CHAR(36)     NOT NULL DEFAULT (UUID()),
  job_id        CHAR(36)     NOT NULL,
  machine_id    CHAR(36)     NOT NULL,
  status        VARCHAR(20)  NOT NULL DEFAULT 'pending',
  exit_code     INT          NULL,
  error_msg     TEXT         NULL,
  started_at    DATETIME(6)  NULL,
  finished_at   DATETIME(6)  NULL,
  PRIMARY KEY (id),
  INDEX idx_targets_job (job_id),
  CONSTRAINT fk_targets_job     FOREIGN KEY (job_id)     REFERENCES deploy_jobs(id) ON DELETE CASCADE,
  CONSTRAINT fk_targets_machine FOREIGN KEY (machine_id) REFERENCES machines(id)    ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ──────────────────────────────────────────────────────────────────────────────
-- SCRIPTS (library, schedules, executions)
-- ──────────────────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS scripts (
  id           CHAR(36)     NOT NULL DEFAULT (UUID()),
  client_id    CHAR(36)     NULL,
  name         VARCHAR(255) NOT NULL,
  description  TEXT         NULL,
  shell        VARCHAR(20)  NOT NULL DEFAULT 'powershell',
  content      MEDIUMTEXT   NOT NULL,
  created_at   DATETIME(6)  NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (id),
  INDEX idx_scripts_client (client_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS script_schedules (
  id                  CHAR(36)     NOT NULL DEFAULT (UUID()),
  client_id           CHAR(36)     NULL,
  script_id           CHAR(36)     NOT NULL,
  name                VARCHAR(255) NOT NULL,
  schedule_type       VARCHAR(20)  NOT NULL,
  interval_minutes    INT          NULL,
  fixed_cron          VARCHAR(100) NULL,
  target_type         VARCHAR(20)  NOT NULL DEFAULT 'all',
  target_group_id     CHAR(36)     NULL,
  target_machine_ids  JSON         NULL,
  next_run_at         DATETIME(6)  NULL,
  created_at          DATETIME(6)  NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (id),
  INDEX idx_schedules_script (script_id),
  INDEX idx_schedules_client (client_id),
  CONSTRAINT fk_schedules_script FOREIGN KEY (script_id) REFERENCES scripts(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS script_executions (
  id              CHAR(36)     NOT NULL DEFAULT (UUID()),
  schedule_id     CHAR(36)     NULL,
  script_id       CHAR(36)     NOT NULL,
  machine_id      CHAR(36)     NOT NULL,
  integrity_hash  CHAR(64)     NULL,
  status          VARCHAR(20)  NOT NULL DEFAULT 'pending',
  output          MEDIUMTEXT   NULL,
  exit_code       INT          NULL,
  started_at      DATETIME(6)  NULL,
  finished_at     DATETIME(6)  NULL,
  created_at      DATETIME(6)  NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (id),
  INDEX idx_exec_script (script_id),
  INDEX idx_exec_machine (machine_id),
  CONSTRAINT fk_exec_script  FOREIGN KEY (script_id)  REFERENCES scripts(id)  ON DELETE CASCADE,
  CONSTRAINT fk_exec_machine FOREIGN KEY (machine_id) REFERENCES machines(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ──────────────────────────────────────────────────────────────────────────────
-- PATCHES (Windows Update)
-- ──────────────────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS patch_inventory (
  id            CHAR(36)     NOT NULL DEFAULT (UUID()),
  machine_id    CHAR(36)     NOT NULL,
  kb_number     VARCHAR(30)  NOT NULL,
  title         VARCHAR(500) NULL,
  severity      VARCHAR(30)  NULL,
  size_mb       INT          NULL,
  category      VARCHAR(100) NULL,
  description   TEXT         NULL,
  is_mandatory  TINYINT(1)   NOT NULL DEFAULT 0,
  detected_at   DATETIME(6)  NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (id),
  UNIQUE KEY uq_patch_machine_kb (machine_id, kb_number),
  CONSTRAINT fk_patchinv_machine FOREIGN KEY (machine_id) REFERENCES machines(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS patch_jobs (
  id           CHAR(36)     NOT NULL DEFAULT (UUID()),
  client_id    CHAR(36)     NULL,
  name         VARCHAR(255) NULL,
  machine_ids  JSON         NULL,
  kb_numbers   JSON         NULL,
  created_at   DATETIME(6)  NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (id),
  INDEX idx_patch_jobs_client (client_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS patch_results (
  id                CHAR(36)     NOT NULL DEFAULT (UUID()),
  job_id            CHAR(36)     NOT NULL,
  machine_id        CHAR(36)     NOT NULL,
  kb_number         VARCHAR(30)  NOT NULL,
  status            VARCHAR(20)  NOT NULL DEFAULT 'pending',
  output            MEDIUMTEXT   NULL,
  exit_code         INT          NULL,
  reboot_required   TINYINT(1)   NOT NULL DEFAULT 0,
  installed_at      DATETIME(6)  NULL,
  PRIMARY KEY (id),
  INDEX idx_results_job (job_id),
  CONSTRAINT fk_results_job     FOREIGN KEY (job_id)     REFERENCES patch_jobs(id) ON DELETE CASCADE,
  CONSTRAINT fk_results_machine FOREIGN KEY (machine_id) REFERENCES machines(id)   ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ──────────────────────────────────────────────────────────────────────────────
-- USB CONTROL
-- ──────────────────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS usb_policies (
  id                 CHAR(36)     NOT NULL DEFAULT (UUID()),
  client_id          CHAR(36)     NULL,
  name               VARCHAR(255) NOT NULL,
  description        TEXT         NULL,
  action             VARCHAR(20)  NOT NULL,
  target_type        VARCHAR(20)  NOT NULL DEFAULT 'all',
  target_machine_id  CHAR(36)     NULL,
  target_group_id    CHAR(36)     NULL,
  schedule_type      VARCHAR(20)  NULL,
  scheduled_at       DATETIME(6)  NULL,
  cron_expression    VARCHAR(100) NULL,
  enabled            TINYINT(1)   NOT NULL DEFAULT 1,
  last_applied_at    DATETIME(6)  NULL,
  created_at         DATETIME(6)  NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (id),
  INDEX idx_usb_policies_client (client_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS usb_policy_logs (
  id              CHAR(36)     NOT NULL DEFAULT (UUID()),
  policy_id       CHAR(36)     NOT NULL,
  machine_id      CHAR(36)     NOT NULL,
  action          VARCHAR(20)  NOT NULL,
  triggered_by    VARCHAR(50)  NULL,
  trigger_type    VARCHAR(30)  NULL,
  success         TINYINT(1)   NOT NULL DEFAULT 0,
  error_msg       TEXT         NULL,
  integrity_hash  CHAR(64)     NULL,
  created_at      DATETIME(6)  NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (id),
  INDEX idx_usblogs_policy (policy_id),
  CONSTRAINT fk_usblogs_policy  FOREIGN KEY (policy_id)  REFERENCES usb_policies(id) ON DELETE CASCADE,
  CONSTRAINT fk_usblogs_machine FOREIGN KEY (machine_id) REFERENCES machines(id)     ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ──────────────────────────────────────────────────────────────────────────────
-- GENERAL POLICIES (firewall / other automated rules)
-- ──────────────────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS general_policies (
  id                 CHAR(36)     NOT NULL DEFAULT (UUID()),
  client_id          CHAR(36)     NULL,
  name               VARCHAR(255) NOT NULL,
  description        TEXT         NULL,
  policy_type        VARCHAR(30)  NOT NULL DEFAULT 'firewall',
  action             VARCHAR(30)  NOT NULL,
  target_type        VARCHAR(20)  NOT NULL DEFAULT 'all',
  target_machine_id  CHAR(36)     NULL,
  target_group_id    CHAR(36)     NULL,
  enabled            TINYINT(1)   NOT NULL DEFAULT 1,
  last_applied_at    DATETIME(6)  NULL,
  created_at         DATETIME(6)  NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ──────────────────────────────────────────────────────────────────────────────
-- REMOTE TERMINAL COMMAND LOG (per remote_sessions row)
-- ──────────────────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS remote_commands (
  session_id      CHAR(36)     NOT NULL,
  sequence        INT          NOT NULL,
  command_text    TEXT         NULL,
  integrity_hash  CHAR(64)     NULL,
  output          MEDIUMTEXT   NULL,
  exit_code       INT          NULL,
  duration_ms     INT          NULL,
  created_at      DATETIME(6)  NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (session_id, sequence)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ──────────────────────────────────────────────────────────────────────────────
-- USEFUL QUERIES
-- ──────────────────────────────────────────────────────────────────────────────

-- Machines with hardware changes in last 7 days:
-- SELECT m.hostname, hwh.recorded_at, hwh.change_details
-- FROM hardware_hash_history hwh JOIN machines m ON m.id = hwh.machine_id
-- WHERE hwh.change_detected = 1 AND hwh.recorded_at >= NOW() - INTERVAL 7 DAY
-- ORDER BY hwh.recorded_at DESC;

-- Top 10 at-risk machines right now:
-- SELECT m.hostname, ap.risk_score, ap.component, ap.prediction,
--        ap.estimated_days_to_failure, ap.priority
-- FROM ai_predictions ap JOIN machines m ON m.id = ap.machine_id
-- WHERE ap.is_resolved = 0
-- ORDER BY ap.risk_score DESC LIMIT 10;

-- Average CPU temperature last 24h per machine (partition pruning active):
-- SELECT machine_id, AVG(cpu_temp_c) as avg_temp, MAX(cpu_temp_c) as max_temp
-- FROM telemetry
-- WHERE recorded_at >= NOW() - INTERVAL 24 HOUR
-- GROUP BY machine_id ORDER BY avg_temp DESC;

SET FOREIGN_KEY_CHECKS = 1;
