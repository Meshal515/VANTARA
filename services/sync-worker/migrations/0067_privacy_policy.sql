-- Unified per-account privacy policy state for server-side enforcement and friend-device revocation (BE-10).
-- Pure expand migration (D1 rollout compatible); missing rows default to backwards-compatible visibility.
CREATE TABLE IF NOT EXISTS privacy_state (
  user_id TEXT PRIMARY KEY,
  private_all INTEGER NOT NULL DEFAULT 0,
  share_current INTEGER NOT NULL DEFAULT 1,
  share_completions INTEGER NOT NULL DEFAULT 1,
  show_recent_views INTEGER NOT NULL DEFAULT 1,
  share_favorites INTEGER NOT NULL DEFAULT 1,
  share_read_later INTEGER NOT NULL DEFAULT 1,
  share_library INTEGER NOT NULL DEFAULT 1,
  share_collections INTEGER NOT NULL DEFAULT 1,
  share_top INTEGER NOT NULL DEFAULT 1,
  share_activity INTEGER NOT NULL DEFAULT 1,
  rev INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS privacy_state_rev ON privacy_state (rev);
