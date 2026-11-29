-- VANTARA ZERO: eliminate full-table scans on update_events, activity.social_at,
-- and latest_backup_events, and activate manga-local collector policy by default.

-- 1. Precompute timeline visibility on update_events so GET /v1/updates reads
--    only LIMIT+1 indexed rows instead of scanning ~137k rows per request.
ALTER TABLE update_events ADD COLUMN timeline_visible INTEGER NOT NULL DEFAULT 0;

UPDATE update_events
SET timeline_visible = 1
WHERE section <> 'manga'
  AND (kind <> 'movie' OR published_at IS NOT NULL)
  AND (published_at IS NOT NULL OR observed_advance = 1);

UPDATE update_events
SET timeline_visible = 1
WHERE section = 'manga'
  AND (published_at IS NOT NULL OR observed_advance = 1)
  AND EXISTS (
    SELECT 1 FROM json_each(CASE WHEN json_valid(sources) THEN sources ELSE '[]' END) j
    WHERE json_extract(j.value, '$.s') NOT LIKE '%#%'
      AND json_extract(j.value, '$.s') NOT LIKE '%@%'
      AND (instr(json_extract(j.value, '$.s'), '.') = 0 OR json_extract(j.value, '$.s') LIKE '%.extension.ar.%')
  );

UPDATE update_events
SET timeline_visible = 1
WHERE timeline_visible = 0
  AND (kind <> 'movie' OR published_at IS NOT NULL)
  AND published_at IS NULL
  AND observed_advance = 0
  AND (work, first_seen_at) IN (
    SELECT work, first_seen_at
    FROM update_events
    WHERE published_at IS NULL
    GROUP BY work, first_seen_at
    HAVING COUNT(*) <= 3
  )
  AND (
    section <> 'manga'
    OR EXISTS (
      SELECT 1 FROM json_each(CASE WHEN json_valid(sources) THEN sources ELSE '[]' END) j
      WHERE json_extract(j.value, '$.s') NOT LIKE '%#%'
        AND json_extract(j.value, '$.s') NOT LIKE '%@%'
        AND (instr(json_extract(j.value, '$.s'), '.') = 0 OR json_extract(j.value, '$.s') LIKE '%.extension.ar.%')
    )
  );

CREATE INDEX IF NOT EXISTS update_events_visible_timeline
  ON update_events (section, at DESC, id DESC)
  WHERE timeline_visible = 1;

-- Maintain timeline_visible automatically for any insert/update that omits it
-- (including legacy/direct inserts and TeamX source stripping).
CREATE TRIGGER IF NOT EXISTS update_events_visible_after_insert
AFTER INSERT ON update_events
WHEN NEW.timeline_visible = 0
BEGIN
  UPDATE update_events
  SET timeline_visible = CASE
    WHEN (NEW.kind <> 'movie' OR NEW.published_at IS NOT NULL)
      AND (
        NEW.published_at IS NOT NULL
        OR NEW.observed_advance = 1
        OR (SELECT COUNT(*) FROM update_events b WHERE b.work = NEW.work AND b.first_seen_at = NEW.first_seen_at AND b.published_at IS NULL) <= 3
      )
      AND (
        NEW.section <> 'manga'
        OR EXISTS (
          SELECT 1 FROM json_each(CASE WHEN json_valid(NEW.sources) THEN NEW.sources ELSE '[]' END) j
          WHERE json_extract(j.value, '$.s') NOT LIKE '%#%'
            AND json_extract(j.value, '$.s') NOT LIKE '%@%'
            AND (instr(json_extract(j.value, '$.s'), '.') = 0 OR json_extract(j.value, '$.s') LIKE '%.extension.ar.%')
        )
      )
    THEN 1 ELSE 0 END
  WHERE id = NEW.id;

  -- If an undated non-observed_advance burst crosses > 3 rows, hide earlier rows of the same burst.
  UPDATE update_events
  SET timeline_visible = 0
  WHERE NEW.published_at IS NULL
    AND NEW.observed_advance = 0
    AND work = NEW.work
    AND first_seen_at = NEW.first_seen_at
    AND published_at IS NULL
    AND observed_advance = 0
    AND timeline_visible = 1
    AND (SELECT COUNT(*) FROM update_events b WHERE b.work = NEW.work AND b.first_seen_at = NEW.first_seen_at AND b.published_at IS NULL) > 3;
END;

CREATE TRIGGER IF NOT EXISTS update_events_visible_after_update
AFTER UPDATE OF sources, published_at, observed_advance, work ON update_events
BEGIN
  UPDATE update_events
  SET timeline_visible = CASE
    WHEN (NEW.kind <> 'movie' OR NEW.published_at IS NOT NULL)
      AND (
        NEW.published_at IS NOT NULL
        OR NEW.observed_advance = 1
        OR (SELECT COUNT(*) FROM update_events b WHERE b.work = NEW.work AND b.first_seen_at = NEW.first_seen_at AND b.published_at IS NULL) <= 3
      )
      AND (
        NEW.section <> 'manga'
        OR EXISTS (
          SELECT 1 FROM json_each(CASE WHEN json_valid(NEW.sources) THEN NEW.sources ELSE '[]' END) j
          WHERE json_extract(j.value, '$.s') NOT LIKE '%#%'
            AND json_extract(j.value, '$.s') NOT LIKE '%@%'
            AND (instr(json_extract(j.value, '$.s'), '.') = 0 OR json_extract(j.value, '$.s') LIKE '%.extension.ar.%')
        )
      )
    THEN 1 ELSE 0 END
  WHERE id = NEW.id;
END;

-- 2. Partial index for publishDue() so pending social grace checks do not scan
--    the entire activity table on every /v1/sync poll.
CREATE INDEX IF NOT EXISTS activity_social_at_pending
  ON activity (social_at)
  WHERE social_at > 0;

-- 3. Maintained per-user counter for latest_backup_events quota checks so
--    incremental backup uploads read 1 row instead of COUNT(*) over up to 50k rows.
CREATE TABLE IF NOT EXISTS latest_backup_counts (
  user_id TEXT PRIMARY KEY,
  event_count INTEGER NOT NULL DEFAULT 0
);

INSERT OR REPLACE INTO latest_backup_counts (user_id, event_count)
SELECT user_id, COUNT(*) FROM latest_backup_events GROUP BY user_id;

CREATE TRIGGER IF NOT EXISTS latest_backup_counts_insert
AFTER INSERT ON latest_backup_events
BEGIN
  INSERT INTO latest_backup_counts (user_id, event_count)
  VALUES (NEW.user_id, 1)
  ON CONFLICT(user_id) DO UPDATE SET event_count = event_count + 1;
END;

CREATE TRIGGER IF NOT EXISTS latest_backup_counts_delete
AFTER DELETE ON latest_backup_events
BEGIN
  UPDATE latest_backup_counts
  SET event_count = MAX(0, event_count - 1)
  WHERE user_id = OLD.user_id;
  DELETE FROM latest_backup_counts
  WHERE user_id = OLD.user_id AND event_count <= 0;
END;

-- 4. Activate manga-local collector policy by default (preserving exclusive if
--    already chosen by the owner, and preserving all historical update_events).
INSERT INTO collector_policy (id, mode, updated_at)
VALUES (1, 'manga-local', CAST(strftime('%s', 'now') AS INTEGER) * 1000)
ON CONFLICT(id) DO UPDATE SET
  mode = 'manga-local',
  updated_at = excluded.updated_at
WHERE collector_policy.mode = 'hybrid';
