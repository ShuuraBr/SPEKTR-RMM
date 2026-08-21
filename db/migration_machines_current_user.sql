-- saveTelemetry() in backend/src/index.ts has referenced `current_user` and
-- last_logins on every telemetry UPSERT since early this session, but these
-- columns were never actually added to the production machines table — the
-- UPDATE silently failed on "Unknown column" every single time, which is
-- also why last_seen appeared frozen (same statement, all-or-nothing).
-- current_user is a reserved word (builtin function) in MySQL/MariaDB —
-- must be backtick-quoted, same as every reference to it in saveTelemetry().
ALTER TABLE machines
  ADD COLUMN `current_user` VARCHAR(255) NULL COMMENT 'Logged-in Windows user, from telemetry (WTS/WMI detection)' AFTER last_seen,
  ADD COLUMN last_logins JSON NULL COMMENT 'Recent login history snapshot, from telemetry' AFTER `current_user`;
