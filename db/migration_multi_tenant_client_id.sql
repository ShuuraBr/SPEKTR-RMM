-- Spektr RMM — Migration: Multi-Tenant Scoping (client_id)
-- Adds client_id to tenant-owned resources for strict isolation

ALTER TABLE usb_policies
  ADD COLUMN client_id CHAR(36) NULL AFTER id,
  ADD INDEX idx_usb_policies_client (client_id);

ALTER TABLE scripts
  ADD COLUMN client_id CHAR(36) NULL AFTER id,
  ADD INDEX idx_scripts_client (client_id);

ALTER TABLE script_schedules
  ADD COLUMN client_id CHAR(36) NULL AFTER id,
  ADD INDEX idx_script_schedules_client (client_id);

ALTER TABLE deploy_jobs
  ADD COLUMN client_id CHAR(36) NULL AFTER id,
  ADD INDEX idx_deploy_jobs_client (client_id);

ALTER TABLE patch_jobs
  ADD COLUMN client_id CHAR(36) NULL AFTER id,
  ADD INDEX idx_patch_jobs_client (client_id);
