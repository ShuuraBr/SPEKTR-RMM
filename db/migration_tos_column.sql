-- Adds Terms of Service acceptance tracking, alongside the existing
-- LGPD consent tracking. Both are gated together on the same
-- first-login screen (see POST /api/auth/consent).

ALTER TABLE users
  ADD COLUMN tos_accepted_at DATETIME(6) NULL
  COMMENT 'When the user accepted the Terms of Service'
  AFTER lgpd_consent_at;
