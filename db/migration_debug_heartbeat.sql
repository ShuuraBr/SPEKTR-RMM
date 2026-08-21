-- Temporary diagnostic column — used to isolate whether ANY periodic
-- goroutine survives on an affected machine, independent of telemetryLoop
-- and the local log file (both suspected unreliable). Safe to drop later:
-- ALTER TABLE machines DROP COLUMN debug_heartbeat;
ALTER TABLE machines ADD COLUMN debug_heartbeat VARCHAR(64) NULL AFTER agent_update_target;
