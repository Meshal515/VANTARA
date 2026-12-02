-- Bounded by the number of real accounts; shared across all Worker isolates.
CREATE TABLE IF NOT EXISTS trust_recovery_attempts (
  user_id TEXT PRIMARY KEY REFERENCES accounts(user_id) ON DELETE CASCADE,
  attempts INTEGER NOT NULL DEFAULT 0 CHECK(attempts >= 0),
  window_until INTEGER NOT NULL
);
