-- insertAudit()/GET /api/audit/verify assumed audit_log had columns
-- (user_id, action, resource, ip, hash, prev_hash) — the real table (see
-- DESCRIBE audit_log in production) has actor_id/actor_ip/resource_type/
-- resource_id/integrity_hash instead, and no prev_hash at all, so every
-- insertAudit() call has been silently failing (caught internally) and
-- /api/audit + /api/audit/verify errored outright ("Unknown column").
-- This adds the missing chain-link column; the code fix (separate commit)
-- switches to the actual existing column names otherwise.
ALTER TABLE audit_log
  ADD COLUMN prev_hash CHAR(64) NULL AFTER integrity_hash;
