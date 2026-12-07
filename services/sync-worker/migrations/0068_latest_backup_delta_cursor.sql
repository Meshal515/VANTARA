-- Efficient, server-write-ordered backup delta reads; keep legacy publication-order index.
CREATE INDEX IF NOT EXISTS latest_backup_events_delta ON latest_backup_events (user_id, updated_at, event_id);
