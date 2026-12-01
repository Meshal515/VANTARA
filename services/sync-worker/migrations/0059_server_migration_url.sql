-- VANTARA Safe Server Migration pointer (expansion-only, safe for zero-downtime rollback)
ALTER TABLE server_bootstrap ADD COLUMN migrated_to_url TEXT;
