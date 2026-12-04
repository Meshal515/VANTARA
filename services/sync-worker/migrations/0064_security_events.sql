-- «لست أنا»: تغيير أمني من جهاز أُضيف حديثًا إلى الحساب يُسجَّل بما يكفي لعكسه، والأجهزة الأقدم تُلغيه خلال
-- مهلته. توسيع فقط: جدول جديد لا تقرؤه النسخ القديمة.
CREATE TABLE IF NOT EXISTS security_events (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES accounts (user_id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  actor_device_id TEXT NOT NULL,
  actor_added_at INTEGER NOT NULL,
  prior TEXT,
  pending_revocations TEXT,
  created_at INTEGER NOT NULL,
  undo_until INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'OPEN'
);
CREATE INDEX IF NOT EXISTS security_events_user ON security_events (user_id, status);
CREATE INDEX IF NOT EXISTS security_events_open ON security_events (status, undo_until);
