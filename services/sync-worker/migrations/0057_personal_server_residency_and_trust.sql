-- VANTARA Personal Server Residency, Multi-Device Membership, Dual Auth & VANTARA Trust
-- Expansion-only migration (safe for D1 Time Travel & zero-downtime Rollback).

CREATE TABLE IF NOT EXISTS server_bootstrap (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  server_id TEXT NOT NULL,
  join_policy TEXT NOT NULL DEFAULT 'owner_only',
  info_rev INTEGER NOT NULL DEFAULT 1,
  bootstrapped_at INTEGER NOT NULL,
  owner_user_id TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS server_memberships (
  device_id TEXT PRIMARY KEY,
  user_id TEXT,
  member_token_hash TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'ACTIVE',
  approved_by TEXT,
  created_at INTEGER NOT NULL,
  ended_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_server_memberships_user ON server_memberships (user_id, status);

CREATE TABLE IF NOT EXISTS membership_requests (
  request_id TEXT PRIMARY KEY,
  device_id TEXT NOT NULL,
  request_secret_hash TEXT NOT NULL,
  display_name TEXT NOT NULL,
  avatar_data TEXT,
  status TEXT NOT NULL DEFAULT 'PENDING',
  decided_by TEXT,
  decided_at INTEGER,
  member_token_hash TEXT,
  member_token_plain_once TEXT,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_membership_requests_status ON membership_requests (status, expires_at);
CREATE INDEX IF NOT EXISTS idx_membership_requests_device ON membership_requests (device_id, status);

CREATE TABLE IF NOT EXISTS server_invites (
  invite_id TEXT PRIMARY KEY,
  token_hash TEXT NOT NULL UNIQUE,
  created_by TEXT NOT NULL,
  max_uses INTEGER NOT NULL DEFAULT 1,
  uses INTEGER NOT NULL DEFAULT 0,
  expires_at INTEGER NOT NULL,
  revoked_at INTEGER,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS account_passwords (
  user_id TEXT PRIMARY KEY,
  password_hash TEXT NOT NULL,
  salt TEXT NOT NULL,
  iterations INTEGER NOT NULL DEFAULT 100000,
  failed INTEGER NOT NULL DEFAULT 0,
  locked_until INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS trust_relationships (
  owner_user_id TEXT NOT NULL,
  trusted_user_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  revoked_at INTEGER,
  PRIMARY KEY (owner_user_id, trusted_user_id)
);
CREATE INDEX IF NOT EXISTS idx_trust_relationships_trusted ON trust_relationships (trusted_user_id, revoked_at);

CREATE TABLE IF NOT EXISTS trust_recovery_codes (
  code_id TEXT PRIMARY KEY,
  owner_user_id TEXT NOT NULL,
  issued_by_user_id TEXT NOT NULL,
  code_hash TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  consumed_at INTEGER,
  revoked_at INTEGER,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_trust_recovery_owner ON trust_recovery_codes (owner_user_id, consumed_at, revoked_at);
