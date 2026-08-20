-- Fixes telemetry column-name drift between the schema and the backend
-- code: the table was created with net_upload_kbps/net_download_kbps and
-- no disk_read_mbps/disk_write_mbps, but backend/src/index.ts (and the
-- frontend telemetry page) have always read/written net_sent_kbps,
-- net_recv_kbps, disk_read_mbps and disk_write_mbps. Every telemetry
-- INSERT and the GET /api/machines/:id/telemetry SELECT have been
-- failing with ER_BAD_FIELD_ERROR since day one as a result — this is
-- why the telemetry tab has never shown data.
--
-- Run this once against the production database (Hostinger MySQL).

ALTER TABLE telemetry
  CHANGE COLUMN net_upload_kbps   net_sent_kbps   INT UNSIGNED NULL,
  CHANGE COLUMN net_download_kbps net_recv_kbps   INT UNSIGNED NULL,
  ADD COLUMN    disk_read_mbps    DECIMAL(10,2)   NULL AFTER net_recv_kbps,
  ADD COLUMN    disk_write_mbps   DECIMAL(10,2)   NULL AFTER disk_read_mbps;
