-- هوية الخادم (اسمه وصورته) منفصلة عن هوية المجلس (4 ديسمبر 2026).
-- كانت صفًّا واحدًا في majlis_meta: تغيير صورة المجلس يغيّر صورة الخادم والعكس.
-- آمن لإعادة التنفيذ: الجدول IF NOT EXISTS، والنسخ الأولى من المجلس INSERT OR IGNORE (لا يكتب فوق هوية معدّلة).
-- لا يحذف شيئًا: المجلس يبقى كما هو، والخادم يبدأ بنفس الاسم والصورة الحاليين.
CREATE TABLE IF NOT EXISTS server_profile (
  id          INTEGER PRIMARY KEY CHECK (id = 1),
  name        TEXT,
  avatar_key  TEXT,
  updated_by  TEXT,
  updated_at  INTEGER NOT NULL
);

INSERT OR IGNORE INTO server_profile (id, name, avatar_key, updated_by, updated_at)
SELECT 1, name, avatar_key, updated_by, updated_at FROM majlis_meta WHERE id = 'main';
