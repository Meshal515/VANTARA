-- App-based approvals bind to exactly one account; existing out-of-band approvals retain their explicit operator semantics.
ALTER TABLE device_requests ADD COLUMN approved_user_id TEXT;
