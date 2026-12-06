-- Bind phone-notification tokens to the device that registered them so revoking one device
-- immediately silences its notifications without affecting the user's other devices.
ALTER TABLE notify_devices ADD COLUMN device_id TEXT;
CREATE INDEX IF NOT EXISTS idx_notify_devices_user_device ON notify_devices (user_id, device_id);

-- Track every member who uploaded a deduplicated media hash so voice messages cannot be
-- silently lost on duplicate upload while still preventing spoofing another member's voice.
CREATE TABLE IF NOT EXISTS media_owners (
  hash TEXT NOT NULL,
  user_id TEXT NOT NULL,
  PRIMARY KEY (hash, user_id)
);
CREATE INDEX IF NOT EXISTS idx_media_owners_user ON media_owners (user_id);
