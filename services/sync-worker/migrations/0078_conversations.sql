-- محادثات خاصة ومجموعات، وبداية كل عضو في مجلس الخادم. توسعة فقط: لا صف قائم يُعاد كتابته ولا يُحذف.
--
-- «من يوم انضمامك» رقم لا وقت: `sync_state.rev` يتقدم واحدًا مع كل معاملة، فما كُتب قبل الانضمام أصغر منه دائمًا
-- مهما اختلفت ساعات الخوادم. و`born_rev` رقم الكتابة الأولى لا يتغيّر، بخلاف `rev` الذي يتقدم مع الحذف والتعديل.
--
-- محتوى المحادثات صناديق مشفرة على الأجهزة (apps/web/lib/message-crypto.js): لا نص ولا غلاف ولا اسم عمل هنا.

-- ── مجلس الخادم: الجداول القائمة نفسها ──
-- 0 لكل عضو قائم اليوم: ما وصله يبقى له. والعضو الجديد يأخذ رقم الخادم لحظة إنشاء حسابه، من أي مسار أُنشئ.
ALTER TABLE accounts ADD COLUMN room_since_rev INTEGER NOT NULL DEFAULT 0;
CREATE TRIGGER IF NOT EXISTS accounts_room_since AFTER INSERT ON accounts
BEGIN
  UPDATE accounts SET room_since_rev = COALESCE((SELECT rev FROM sync_state WHERE id = 1), 0) WHERE user_id = NEW.user_id;
END;
ALTER TABLE majlis_messages ADD COLUMN born_rev INTEGER NOT NULL DEFAULT 0;
ALTER TABLE recommendations ADD COLUMN born_rev INTEGER NOT NULL DEFAULT 0;
ALTER TABLE frames ADD COLUMN born_rev INTEGER NOT NULL DEFAULT 0;
ALTER TABLE activity ADD COLUMN born_rev INTEGER NOT NULL DEFAULT 0;
ALTER TABLE together_invites ADD COLUMN born_rev INTEGER NOT NULL DEFAULT 0;

-- ── المحادثات ──
-- id: `dm:<أ>+<ب>` مرتبين (واحدة لكل اثنين)، أو `grp:<معرّف العملية>`.
-- members_rev: آخر تغيّر في الأعضاء أو في مفتاح أحدهم. رسالة بمفتاح أقدم منه لا تُقبل: قد لا يفتحها عضو جديد.
CREATE TABLE IF NOT EXISTS conversations (
  id          TEXT PRIMARY KEY,
  kind        TEXT NOT NULL CHECK (kind IN ('direct', 'group')),
  name        TEXT,
  about       TEXT,
  avatar_key  TEXT,
  created_by  TEXT,
  created_at  INTEGER NOT NULL,
  members_rev INTEGER NOT NULL,
  rev         INTEGER NOT NULL
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS conversations_rev ON conversations (rev);

-- من خرج يبقى صفه بـ left_at (الأجهزة تعرف أنه خرج)، ومن رجع يبدأ من رجوعه.
CREATE TABLE IF NOT EXISTS conversation_members (
  conv_id   TEXT NOT NULL,
  user_id   TEXT NOT NULL,
  role      TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('owner', 'member')),
  joined_at INTEGER NOT NULL,
  since_rev INTEGER NOT NULL,
  left_at   INTEGER,
  rev       INTEGER NOT NULL,
  PRIMARY KEY (conv_id, user_id)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS conversation_members_rev ON conversation_members (rev);
CREATE INDEX IF NOT EXISTS conversation_members_user ON conversation_members (user_id);

-- kind: sealed (box صندوق مشفر) | join | leave (حدث يكتبه الخادم وحده).
CREATE TABLE IF NOT EXISTS conversation_messages (
  id         TEXT PRIMARY KEY,
  conv_id    TEXT NOT NULL,
  sender_id  TEXT NOT NULL,
  kind       TEXT NOT NULL CHECK (kind IN ('sealed', 'join', 'leave')),
  box        TEXT,
  media_id   TEXT,
  created_at INTEGER NOT NULL,
  deleted    INTEGER NOT NULL DEFAULT 0,
  born_rev   INTEGER NOT NULL,
  rev        INTEGER NOT NULL
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS conversation_messages_rev ON conversation_messages (rev);
-- وقت كل رسالة بعد التي قبلها: أحدث وقت في المحادثة يُقرأ من هنا، لا بمرور على رسائلها
CREATE INDEX IF NOT EXISTS conversation_messages_last ON conversation_messages (conv_id, created_at);
CREATE INDEX IF NOT EXISTS conversation_messages_media ON conversation_messages (media_id) WHERE media_id IS NOT NULL;

-- مفتاح المحادثة مسلَّمًا لكل عضو على حدة. صف واحد لكل تبديل، لا لكل رسالة.
CREATE TABLE IF NOT EXISTS conversation_keys (
  conv_id  TEXT NOT NULL,
  key_id   TEXT NOT NULL,
  by_user  TEXT NOT NULL,
  sealed   TEXT NOT NULL,
  born_rev INTEGER NOT NULL,
  rev      INTEGER NOT NULL,
  PRIMARY KEY (conv_id, key_id)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS conversation_keys_rev ON conversation_keys (rev);

CREATE TABLE IF NOT EXISTS conversation_reactions (
  message_id TEXT NOT NULL,
  user_id    TEXT NOT NULL,
  box        TEXT,
  updated_at INTEGER NOT NULL,
  rev        INTEGER NOT NULL,
  PRIMARY KEY (message_id, user_id)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS conversation_reactions_rev ON conversation_reactions (rev);

-- آخر ما قرأه كل عضو: علامة واحدة للمحادثة، لا صف لكل رسالة.
CREATE TABLE IF NOT EXISTS conversation_reads (
  conv_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  read_at INTEGER NOT NULL,
  rev     INTEGER NOT NULL,
  PRIMARY KEY (conv_id, user_id)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS conversation_reads_rev ON conversation_reads (rev);

-- صوت أو صورة: بايتات مشفرة (base64) لا يعرف الخادم نوعها، ولا تُفتح برابط بلا جلسة.
CREATE TABLE IF NOT EXISTS conversation_media (
  id         TEXT PRIMARY KEY,
  conv_id    TEXT NOT NULL,
  owner_id   TEXT NOT NULL,
  size       INTEGER NOT NULL,
  data       TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS conversation_media_owner ON conversation_media (owner_id, created_at);

-- ── مفاتيح الحسابات ──
-- العام فقط. نسخة جديدة لا تمحو القديمة: توقيع رسالة قديمة يُفحص بمفتاح زمانها.
CREATE TABLE IF NOT EXISTS message_identities (
  user_id     TEXT NOT NULL,
  version     INTEGER NOT NULL,
  public_json TEXT NOT NULL,
  proof       TEXT,
  created_at  INTEGER NOT NULL,
  rev         INTEGER NOT NULL,
  PRIMARY KEY (user_id, version)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS message_identities_rev ON message_identities (rev);

-- المفاتيح الخاصة مقفلة برمز لا يصل الخادم أبدًا. kind: pin (رقم سري يختاره صاحبه، باقٍ) | pair (نقل لجهاز ثانٍ، دقائق ثم يسقط).
-- `vault` مغلّف فوق ذلك بسر الخادم (VANTARA_DEVICE_PEPPER): نسخة من القاعدة وحدها لا تكفي لتجربة الأرقام.
-- `proof` بصمة إثبات الرمز: الخزنة لا تُعطى إلا لمن يعرفه، و`tries` تقف بعد عشر محاولات خاطئة.
CREATE TABLE IF NOT EXISTS message_vaults (
  user_id      TEXT NOT NULL,
  kind         TEXT NOT NULL CHECK (kind IN ('pin', 'pair')),
  salt         TEXT NOT NULL,
  rounds       INTEGER NOT NULL,
  vault        TEXT NOT NULL,
  proof        TEXT NOT NULL,
  tries        INTEGER NOT NULL DEFAULT 0,
  locked_until INTEGER,
  created_at   INTEGER NOT NULL,
  expires_at   INTEGER,
  PRIMARY KEY (user_id, kind)
) WITHOUT ROWID;
