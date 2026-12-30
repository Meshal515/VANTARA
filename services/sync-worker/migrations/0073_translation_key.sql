-- مفتاح الترجمة الذي يضعه المالك من التطبيق (العقد 4). الصف واحد، والمفتاح مشفّر دائمًا (AES-GCM) بسر من أسرار
-- العامل لا من هذه القاعدة: نسخة منها وحدها لا تفتحه. توسيع فقط.
CREATE TABLE IF NOT EXISTS translation_keys (
  id          INTEGER PRIMARY KEY CHECK (id = 1),
  ciphertext  TEXT NOT NULL,
  iv          TEXT NOT NULL,
  last4       TEXT NOT NULL,
  saved_at    INTEGER NOT NULL,
  saved_by    TEXT NOT NULL,
  rejected    TEXT,
  who         TEXT NOT NULL DEFAULT 'me' CHECK (who IN ('me', 'members', 'all')),
  monthly_usd REAL NOT NULL,
  member_usd  REAL
);
CREATE TABLE IF NOT EXISTS translation_key_members (
  user_id  TEXT PRIMARY KEY,
  added_at INTEGER NOT NULL
);
-- صرف كل حساب في الشهر: للسقف الاختياري، وليرى المالك من صرف كم
CREATE TABLE IF NOT EXISTS translation_member_spend (
  month    TEXT NOT NULL,
  user_id  TEXT NOT NULL,
  usd      REAL NOT NULL DEFAULT 0,
  reserved REAL NOT NULL DEFAULT 0,
  pages    INTEGER NOT NULL DEFAULT 0,
  ticket   TEXT,
  PRIMARY KEY (month, user_id)
);
