-- VANTARA ZERO: eliminate all remaining full-table scans across sync-worker
-- (handleWeek, handleRatingsAvg, handleUpdatesTwins, pendingDevices,
--  endMemberMembership trust revocation, removed_work_tokens, media delete).
-- Expand-only migration (safe for D1 Time Travel & zero-downtime Rollback).

CREATE INDEX IF NOT EXISTS usage_daily_day_idx
  ON usage_daily (day, user_id);

CREATE INDEX IF NOT EXISTS chapter_reads_last_read_idx
  ON chapter_reads (last_read_at);

CREATE INDEX IF NOT EXISTS ratings_updated_at_idx
  ON ratings (updated_at);

CREATE INDEX IF NOT EXISTS ratings_series_ref_scored_idx
  ON ratings (series_ref)
  WHERE score > 0;

CREATE INDEX IF NOT EXISTS update_watermarks_section_updated_idx
  ON update_watermarks (section, updated_at)
  WHERE max_number >= 5;

CREATE INDEX IF NOT EXISTS device_requests_pending_idx
  ON device_requests (expires_at)
  WHERE approved_at IS NULL AND consumed_at IS NULL;

CREATE INDEX IF NOT EXISTS trust_recovery_owner_active_idx
  ON trust_recovery_codes (owner_user_id)
  WHERE revoked_at IS NULL;

CREATE INDEX IF NOT EXISTS trust_recovery_issuer_active_idx
  ON trust_recovery_codes (issued_by_user_id)
  WHERE revoked_at IS NULL;

CREATE INDEX IF NOT EXISTS removed_work_tokens_work_active_idx
  ON removed_work_tokens (work_key)
  WHERE active = 1;

CREATE INDEX IF NOT EXISTS majlis_messages_media_key_idx
  ON majlis_messages (media_key)
  WHERE media_key IS NOT NULL AND deleted = 0;

CREATE INDEX IF NOT EXISTS notifications_kind_created_idx
  ON notifications (kind, created_at);
