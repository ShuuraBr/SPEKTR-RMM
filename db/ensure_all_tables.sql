-- ═══════════════════════════════════════════════════════════════════════════════
-- Spektr RMM — Script de Garantia Total de Tabelas (MySQL 8 / Hostinger)
-- Não-destrutivo: utiliza CREATE TABLE IF NOT EXISTS para todas as 36 tabelas.
-- ═══════════════════════════════════════════════════════════════════════════════

SET NAMES utf8mb4;
SET FOREIGN_KEY_CHECKS = 0;

-- 1. CLIENTS (Multi-Tenant)
CREATE TABLE IF NOT EXISTS clients (
  id            CHAR(36)     NOT NULL,
  name          VARCHAR(255) NOT NULL,
  cnpj          CHAR(18)     NULL,
  plan          ENUM('basico','intermediario','premium','empresarial') NOT NULL DEFAULT 'basico',
  max_devices   SMALLINT UNSIGNED NOT NULL DEFAULT 100,
  api_key_hash  CHAR(64)     NOT NULL,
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
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 2. USERS (RBAC)
CREATE TABLE IF NOT EXISTS users (
  id            CHAR(36)     NOT NULL,
  client_id     CHAR(36)     NOT NULL,
  email         VARCHAR(255) NOT NULL,
  name          VARCHAR(255) NOT NULL,
  role          ENUM('superadmin','owner','admin','technician','viewer') NOT NULL DEFAULT 'technician',
  pwd_hash      CHAR(60)     NOT NULL,
  totp_secret   CHAR(32)     NULL,
  mfa_method    VARCHAR(10)  NULL,
  must_change_password TINYINT(1) NOT NULL DEFAULT 0,
  lgpd_consent_at DATETIME(6) NULL,
  tos_accepted_at DATETIME(6) NULL,
  last_login    DATETIME(6)  NULL,
  is_active     TINYINT(1)   NOT NULL DEFAULT 1,
  created_at    DATETIME(6)  NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  updated_at    DATETIME(6)  NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  deleted_at    DATETIME(6)  NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_users_email (email),
  INDEX idx_users_client (client_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 3. MACHINES
CREATE TABLE IF NOT EXISTS machines (
  id                CHAR(36)     NOT NULL,
  client_id         CHAR(36)     NOT NULL,
  hostname          VARCHAR(255) NOT NULL,
  os_name           VARCHAR(200) NULL,
  os_version        VARCHAR(100) NULL,
  os_arch           VARCHAR(50)  NULL,
  cpu_model         VARCHAR(200) NULL,
  ram_total_mb      BIGINT       NULL,
  hardware_hash     VARCHAR(64)  NULL DEFAULT '',
  previous_hash     VARCHAR(64)  NULL DEFAULT '',
  hash_changed_at   DATETIME(6)  NULL,
  agent_version     VARCHAR(20)  NULL,
  agent_update_target VARCHAR(20) NULL,
  agent_key         VARCHAR(64)  NULL DEFAULT 'agent',
  last_seen         DATETIME(6)  NULL,
  `current_user`    VARCHAR(120) NULL,
  last_logins       LONGTEXT     NULL,
  ip_address        VARCHAR(45)  NULL,
  latitude          DECIMAL(10,7) NULL,
  longitude         DECIMAL(10,7) NULL,
  location_source   VARCHAR(20)  NULL,
  public_ip         VARCHAR(45)  NULL,
  city              VARCHAR(120) NULL,
  region            VARCHAR(120) NULL,
  country           VARCHAR(120) NULL,
  country_code      VARCHAR(5)   NULL,
  isp               VARCHAR(255) NULL,
  volumes           LONGTEXT     NULL,
  license           LONGTEXT     NULL,
  status            ENUM('online','offline','warning','maintenance','inactive','archived') NOT NULL DEFAULT 'offline',
  uptime_hours      INT UNSIGNED NULL,
  created_at        DATETIME(6)  NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  updated_at        DATETIME(6)  NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  deleted_at        DATETIME(6)  NULL,
  PRIMARY KEY (id),
  INDEX idx_machines_client (client_id),
  INDEX idx_machines_status (status, deleted_at),
  INDEX idx_machines_last_seen (last_seen)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 4. HARDWARE INVENTORY
CREATE TABLE IF NOT EXISTS bios_inventory (
  id            INT UNSIGNED NOT NULL AUTO_INCREMENT,
  machine_id    CHAR(36)     NOT NULL,
  manufacturer  VARCHAR(100) NULL,
  version       VARCHAR(100) NULL,
  serial_number VARCHAR(100) NULL,
  release_date  VARCHAR(30)  NULL,
  collected_at  DATETIME(6)  NOT NULL,
  PRIMARY KEY (id),
  INDEX idx_bios_machine (machine_id, collected_at)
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
  INDEX idx_bb_machine (machine_id, collected_at)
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
  INDEX idx_cpu_machine (machine_id, collected_at)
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
  memory_type       VARCHAR(30)  NULL,
  voltage_v         DECIMAL(4,3) NULL,
  collected_at      DATETIME(6)  NOT NULL,
  PRIMARY KEY (id),
  INDEX idx_ram_machine (machine_id, collected_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS disk_inventory (
  id                          INT UNSIGNED NOT NULL AUTO_INCREMENT,
  machine_id                  CHAR(36)     NOT NULL,
  device_id                   VARCHAR(100) NOT NULL,
  model                       VARCHAR(255) NULL,
  serial_number               VARCHAR(100) NULL,
  size_gb                     DECIMAL(10,2) NULL,
  interface_type              VARCHAR(30)  NULL,
  media_type                  VARCHAR(30)  NULL,
  firmware                    VARCHAR(50)  NULL,
  health_status               VARCHAR(20)  NOT NULL DEFAULT 'Unknown',
  temperature_c               TINYINT UNSIGNED NULL,
  power_on_hours              INT UNSIGNED  NULL,
  wear_pct                    TINYINT UNSIGNED NULL,
  smart_reallocated_sectors   BIGINT UNSIGNED NOT NULL DEFAULT 0,
  smart_read_errors           BIGINT UNSIGNED NOT NULL DEFAULT 0,
  smart_write_errors          BIGINT UNSIGNED NOT NULL DEFAULT 0,
  collected_at                DATETIME(6)  NOT NULL,
  PRIMARY KEY (id),
  INDEX idx_disk_machine (machine_id, collected_at)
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
  INDEX idx_gpu_machine (machine_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS network_inventory (
  id            INT UNSIGNED NOT NULL AUTO_INCREMENT,
  machine_id    CHAR(36)     NOT NULL,
  mac_address   VARCHAR(30)  NOT NULL,
  description   VARCHAR(255) NULL,
  network_name  VARCHAR(150) NULL,
  adapter_type  VARCHAR(50)  NULL,
  ip_addresses  JSON         NULL,
  gateway       VARCHAR(45)  NULL,
  collected_at  DATETIME(6)  NOT NULL,
  PRIMARY KEY (id),
  INDEX idx_net_machine (machine_id),
  INDEX idx_net_mac (mac_address)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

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
  INDEX idx_sw_name (name(100))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS hardware_hash_history (
  id              BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  machine_id      CHAR(36)     NOT NULL,
  hash            CHAR(64)     NOT NULL,
  previous_hash   CHAR(64)     NULL,
  change_detected TINYINT(1)   NOT NULL DEFAULT 0,
  change_details  JSON         NULL,
  recorded_at     DATETIME(6)  NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (id),
  INDEX idx_hwh_machine (machine_id, recorded_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS maintenance_history (
  id                BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  machine_id        CHAR(36)     NOT NULL,
  technician_id     CHAR(36)     NULL,
  event_type        VARCHAR(50)  NOT NULL,
  component         VARCHAR(50)  NULL,
  description       TEXT         NOT NULL,
  old_serial        VARCHAR(100) NULL,
  new_serial        VARCHAR(100) NULL,
  old_model         VARCHAR(255) NULL,
  new_model         VARCHAR(255) NULL,
  hash_before       CHAR(64)     NULL,
  hash_after        CHAR(64)     NULL,
  cost_brl          DECIMAL(10,2) NULL,
  notes             TEXT         NULL,
  occurred_at       DATETIME(6)  NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  created_at        DATETIME(6)  NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (id),
  INDEX idx_maint_machine (machine_id, occurred_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 5. TELEMETRY
CREATE TABLE IF NOT EXISTS telemetry (
  id                BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  machine_id        CHAR(36)     NOT NULL,
  cpu_usage_pct     DECIMAL(5,2) NULL,
  cpu_temp_c        DECIMAL(5,2) NULL,
  ram_used_mb       INT UNSIGNED NULL,
  ram_total_mb      INT UNSIGNED NULL,
  ram_usage_pct     DECIMAL(5,2) NULL,
  disk_usage        JSON         NULL,
  net_sent_kbps     INT UNSIGNED NULL,
  net_recv_kbps     INT UNSIGNED NULL,
  disk_read_mbps    DECIMAL(10,2) NULL,
  disk_write_mbps   DECIMAL(10,2) NULL,
  uptime_hours      DECIMAL(10,2) NULL,
  recorded_at       DATETIME(6)  NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (id),
  INDEX idx_tel_machine_time (machine_id, recorded_at),
  INDEX idx_tel_recorded_at (recorded_at),
  INDEX idx_tel_temp (cpu_temp_c),
  INDEX idx_tel_ram (ram_usage_pct)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 6. AI PREDICTIONS
CREATE TABLE IF NOT EXISTS ai_predictions (
  id                          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  machine_id                  CHAR(36)     NOT NULL,
  risk_score                  TINYINT UNSIGNED NOT NULL DEFAULT 0,
  component                   VARCHAR(30)  NOT NULL,
  prediction                  TEXT         NOT NULL,
  estimated_days_to_failure   SMALLINT UNSIGNED NULL,
  confidence                  ENUM('high','medium','low') NOT NULL DEFAULT 'medium',
  recommended_action          TEXT         NOT NULL,
  priority                    ENUM('critical','high','medium','low') NOT NULL DEFAULT 'medium',
  raw_evidence                JSON         NULL,
  ai_model                    VARCHAR(50)  NOT NULL DEFAULT 'heuristic-engine',
  is_resolved                 TINYINT(1)   NOT NULL DEFAULT 0,
  resolved_by                 CHAR(36)     NULL,
  resolved_at                 DATETIME(6)  NULL,
  resolution_notes            TEXT         NULL,
  generated_at                DATETIME(6)  NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  updated_at                  DATETIME(6)  NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  PRIMARY KEY (id),
  INDEX idx_ai_machine (machine_id),
  INDEX idx_ai_priority (priority, is_resolved)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 7. POLICIES
CREATE TABLE IF NOT EXISTS policies (
  id              CHAR(36)     NOT NULL,
  client_id       CHAR(36)     NOT NULL,
  name            VARCHAR(255) NOT NULL,
  description     TEXT         NULL,
  trigger_config  JSON         NOT NULL,
  action_config   JSON         NOT NULL,
  scope           ENUM('client','machine','group') NOT NULL DEFAULT 'client',
  target_ids      JSON         NULL,
  is_active       TINYINT(1)   NOT NULL DEFAULT 1,
  created_by      CHAR(36)     NULL,
  created_at      DATETIME(6)  NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  updated_at      DATETIME(6)  NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  PRIMARY KEY (id),
  INDEX idx_policies_client (client_id, is_active)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 8. REMOTE SESSIONS
CREATE TABLE IF NOT EXISTS remote_sessions (
  id              CHAR(36)     NOT NULL,
  machine_id      CHAR(36)     NOT NULL,
  technician_id   CHAR(36)     NULL,
  session_type    VARCHAR(50)  NOT NULL,
  started_at      DATETIME(6)  NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  ended_at        DATETIME(6)  NULL,
  log_s3_key      VARCHAR(512) NULL,
  log_hash        CHAR(64)     NULL,
  ip_address      VARCHAR(45)  NULL,
  status          VARCHAR(30)  NOT NULL DEFAULT 'active',
  PRIMARY KEY (id),
  INDEX idx_sess_machine (machine_id, started_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 9. AUDIT LOG (Trilha Imutável)
CREATE TABLE IF NOT EXISTS audit_log (
  id              BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  actor_type      VARCHAR(30)  NOT NULL DEFAULT 'user',
  actor_id        VARCHAR(100) NOT NULL,
  actor_name      VARCHAR(255) NULL,
  actor_ip        VARCHAR(45)  NULL,
  action          VARCHAR(100) NOT NULL,
  resource_type   VARCHAR(50)  NULL,
  resource_id     VARCHAR(100) NULL,
  client_id       CHAR(36)     NULL,
  machine_id      CHAR(36)     NULL,
  details         JSON         NULL,
  integrity_hash  CHAR(64)     NOT NULL DEFAULT '',
  prev_hash       CHAR(64)     NULL DEFAULT '',
  hash            VARCHAR(64)  NULL DEFAULT '',
  created_at      DATETIME(6)  NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (id),
  INDEX idx_audit_actor (actor_id, created_at),
  INDEX idx_audit_machine (machine_id, created_at),
  INDEX idx_audit_action (action, created_at),
  INDEX idx_audit_time (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 10. PLANS & BILLING
CREATE TABLE IF NOT EXISTS plans (
  id             CHAR(36)      NOT NULL,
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

CREATE TABLE IF NOT EXISTS client_payments (
  id              CHAR(36)      NOT NULL,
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
  INDEX idx_payments_client (client_id, status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS agent_keys (
  id          CHAR(36)     NOT NULL,
  client_id   CHAR(36)     NOT NULL,
  key_value   VARCHAR(64)  NOT NULL,
  name        VARCHAR(120) NULL,
  is_active   TINYINT(1)   NOT NULL DEFAULT 1,
  created_at  DATETIME(6)  NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (id),
  UNIQUE KEY uq_agent_keys_value (key_value),
  INDEX idx_agent_keys_client (client_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 11. MACHINE GROUPS
CREATE TABLE IF NOT EXISTS machine_groups (
  id           CHAR(36)      NOT NULL,
  client_id    CHAR(36)      NOT NULL,
  name         VARCHAR(120)  NOT NULL,
  description  TEXT          NULL,
  address      VARCHAR(255)  NULL,
  latitude     DECIMAL(10,7) NULL,
  longitude    DECIMAL(10,7) NULL,
  created_at   DATETIME(6)   NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (id),
  INDEX idx_groups_client (client_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS machine_group_members (
  group_id    CHAR(36) NOT NULL,
  machine_id  CHAR(36) NOT NULL,
  PRIMARY KEY (group_id, machine_id),
  INDEX idx_mgm_machine (machine_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 12. DEPLOYS
CREATE TABLE IF NOT EXISTS deploy_jobs (
  id           CHAR(36)     NOT NULL,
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
  id            CHAR(36)     NOT NULL,
  job_id        CHAR(36)     NOT NULL,
  machine_id    CHAR(36)     NOT NULL,
  status        VARCHAR(20)  NOT NULL DEFAULT 'pending',
  exit_code     INT          NULL,
  error_msg     TEXT         NULL,
  started_at    DATETIME(6)  NULL,
  finished_at   DATETIME(6)  NULL,
  PRIMARY KEY (id),
  INDEX idx_targets_job (job_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 13. SCRIPTS
CREATE TABLE IF NOT EXISTS scripts (
  id           CHAR(36)     NOT NULL,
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
  id                  CHAR(36)     NOT NULL,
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
  INDEX idx_schedules_script (script_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS script_executions (
  id              CHAR(36)     NOT NULL,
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
  INDEX idx_exec_machine (machine_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 14. PATCHES (Windows Update)
CREATE TABLE IF NOT EXISTS patch_inventory (
  id            CHAR(36)     NOT NULL,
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
  INDEX idx_patch_machine (machine_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS patch_jobs (
  id           CHAR(36)     NOT NULL,
  client_id    CHAR(36)     NULL,
  name         VARCHAR(255) NULL,
  machine_ids  JSON         NULL,
  kb_numbers   JSON         NULL,
  created_at   DATETIME(6)  NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (id),
  INDEX idx_patch_jobs_client (client_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS patch_results (
  id                CHAR(36)     NOT NULL,
  job_id            CHAR(36)     NOT NULL,
  machine_id        CHAR(36)     NOT NULL,
  kb_number         VARCHAR(30)  NOT NULL,
  status            VARCHAR(20)  NOT NULL DEFAULT 'pending',
  output            MEDIUMTEXT   NULL,
  exit_code         INT          NULL,
  reboot_required   TINYINT(1)   NOT NULL DEFAULT 0,
  installed_at      DATETIME(6)  NULL,
  PRIMARY KEY (id),
  INDEX idx_results_job (job_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 15. USB POLICIES
CREATE TABLE IF NOT EXISTS usb_policies (
  id                 CHAR(36)     NOT NULL,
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
  id              CHAR(36)     NOT NULL,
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
  INDEX idx_usblogs_policy (policy_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 16. GENERAL POLICIES
CREATE TABLE IF NOT EXISTS general_policies (
  id                 CHAR(36)     NOT NULL,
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

-- 17. REMOTE COMMANDS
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

-- 18. RESILIENCE RULES
CREATE TABLE IF NOT EXISTS resilience_rules (
  id VARCHAR(36) PRIMARY KEY,
  machine_id VARCHAR(64) NOT NULL,
  name VARCHAR(120) NOT NULL,
  service_name VARCHAR(120) NOT NULL,
  auto_restart TINYINT(1) DEFAULT 1,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_rr_machine (machine_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- SEEDS INICIAIS NÃO-DESTRUTIVOS
INSERT INTO plans (id, slug, name, price_monthly, max_machines, features) VALUES
  ('plan_basic',        'basic',        'Básico',        1200.00, 100, '["machines","inventory","telemetry","map"]'),
  ('plan_inter',        'intermediate', 'Intermediário', 2400.00, 200, '["machines","inventory","telemetry","map","terminal","deploy","scripts","patches","usb","processes"]'),
  ('plan_prem',         'premium',       'Premium',       4200.00, 300, '["machines","inventory","telemetry","map","terminal","deploy","scripts","patches","usb","rdp","ai","reports","audit","processes","resilience"]'),
  ('plan_ent',          'enterprise',    'Enterprise',    0.00,    0,   '["machines","inventory","telemetry","map","terminal","deploy","scripts","patches","usb","rdp","ai","reports","audit","processes","resilience"]')
ON DUPLICATE KEY UPDATE name=VALUES(name);

INSERT INTO clients (id, name, cnpj, plan, max_devices, api_key_hash, contact_email, is_active)
VALUES ('default', 'Objetiva Atacadista (Master)', '00.000.000/0001-00', 'empresarial', 10000, '', 'admin@objetivaatacadista.com.br', 1)
ON DUPLICATE KEY UPDATE name=name;

SET FOREIGN_KEY_CHECKS = 1;
