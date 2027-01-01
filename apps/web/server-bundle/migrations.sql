-- === 0001_init.sql ===
-- VANTARA sync — مخطط D1.
--
-- نطاقه الاجتماعي فقط: البروفايلات والحضور والنشاط والتعليقات والتقييمات
-- والتوصيات والإشعارات والتقدم والإحصائيات. الفصول المنزّلة وكاش الصور
-- وكوكيز المصادر تبقى على الهاتف ولا تصل هنا.
--
-- كل جدول قابل للمزامنة يحمل `rev` من عدّاد واحد في sync_state. العميل يسحب
-- `rev > cursor`، فلا يعتمد على ساعة جهاز ولا يفقد صفّين في نفس المللي ثانية.
-- الحضور وحده بلا rev: نبضة كل 25 ثانية × 3 مستخدمين ترفع العدّاد بلا توقف
-- وتُبقي كل عميل يسحب إلى الأبد.

-- ───────────────────────────── العدّاد ─────────────────────────────

CREATE TABLE IF NOT EXISTS sync_state (
  id  INTEGER PRIMARY KEY CHECK (id = 1),
  rev INTEGER NOT NULL DEFAULT 0
);

INSERT OR IGNORE INTO sync_state (id, rev) VALUES (1, 0);

-- منع تكرار الكتابة. العميل يعيد المحاولة بنفس op_id بعد انقطاع الشبكة،
-- وبلا هذا الجدول تُحتسب القراءة مرتين ويُرسل الترشيح مرتين.
CREATE TABLE IF NOT EXISTS applied_ops (
  op_id      TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL,
  kind       TEXT NOT NULL,
  rev        INTEGER NOT NULL,
  applied_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS applied_ops_applied_at ON applied_ops (applied_at);

-- ───────────────────────────── الهوية ─────────────────────────────

-- user_id يُنشأ مرة واحدة ولا يتغير أبدًا. كل العلاقات تُعلَّق عليه، فتغيير
-- الاسم أو الصورة أو username لا يكسر تعليقًا ولا توصية ولا إحصاءً.
CREATE TABLE IF NOT EXISTS accounts (
  user_id    TEXT PRIMARY KEY,
  username   TEXT NOT NULL UNIQUE,
  created_at INTEGER NOT NULL,
  rev        INTEGER NOT NULL DEFAULT 0
);

-- field_revs: rev لكل حقل، لدمج على مستوى الحقل لا الصف. جهاز يغيّر الصورة
-- وآخر يغيّر النبذة بينما كان الأول خارج الشبكة — دمج الصف يفقد أحدهما.
CREATE TABLE IF NOT EXISTS profiles (
  user_id      TEXT PRIMARY KEY REFERENCES accounts (user_id) ON DELETE CASCADE,
  display_name TEXT,
  avatar_key   TEXT,
  banner_key   TEXT,
  bio          TEXT,
  accent       TEXT,
  field_revs   TEXT NOT NULL DEFAULT '{}',
  rev          INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS profiles_rev ON profiles (rev);

-- ───────────────────────────── الحضور ─────────────────────────────

-- بلا rev بقصد. beat_at يحدد الحالة المعروضة: الحاضر من كان آخر نبضة له
-- قريبة، والحالة تُشتق عند القراءة لا تُخزَّن — فلا حاجة لمهمة تنظيف.
CREATE TABLE IF NOT EXISTS presence (
  user_id        TEXT PRIMARY KEY REFERENCES accounts (user_id) ON DELETE CASCADE,
  status         TEXT NOT NULL DEFAULT 'OFFLINE',
  screen         TEXT,
  series_ref     TEXT,
  series_title   TEXT,
  chapter_ref    TEXT,
  chapter_label  TEXT,
  chapter_number REAL,
  beat_at        INTEGER NOT NULL DEFAULT 0
);

-- ───────────────────────────── المكتبة والتقدم ─────────────────────────────

CREATE TABLE IF NOT EXISTS library (
  user_id      TEXT NOT NULL REFERENCES accounts (user_id) ON DELETE CASCADE,
  series_ref   TEXT NOT NULL,
  series_title TEXT,
  cover_url    TEXT,
  source_id    TEXT,
  added_at     INTEGER NOT NULL,
  -- شاهد قبر لا حذف: الحذف الصامت لا يُزامَن، فيعود العمل عند أول مزامنة
  removed      INTEGER NOT NULL DEFAULT 0,
  rev          INTEGER NOT NULL,
  PRIMARY KEY (user_id, series_ref)
);

CREATE INDEX IF NOT EXISTS library_rev ON library (rev);

-- التقدم يُدمج بـmax لا بآخر كتابة: جهاز قديم يزامن صفحة 12 بعد أن قرأ الآخر
-- 30 يجب ألا يُرجع القارئ 18 صفحة.
CREATE TABLE IF NOT EXISTS progress (
  user_id     TEXT NOT NULL REFERENCES accounts (user_id) ON DELETE CASCADE,
  chapter_key TEXT NOT NULL,
  series_ref  TEXT NOT NULL,
  page        INTEGER NOT NULL DEFAULT 0,
  ratio       REAL NOT NULL DEFAULT 0 CHECK (ratio >= 0 AND ratio <= 1),
  updated_at  INTEGER NOT NULL,
  rev         INTEGER NOT NULL,
  PRIMARY KEY (user_id, chapter_key)
);

CREATE INDEX IF NOT EXISTS progress_rev ON progress (rev);

-- الإحصاء على الفصول لا الصفحات. read_count يفصل الفريد عن الإعادة:
-- فريدة = COUNT(*)، إجمالي = SUM(read_count)، إعادات = الفرق.
CREATE TABLE IF NOT EXISTS chapter_reads (
  user_id        TEXT NOT NULL REFERENCES accounts (user_id) ON DELETE CASCADE,
  chapter_key    TEXT NOT NULL,
  series_ref     TEXT NOT NULL,
  chapter_number REAL,
  read_count     INTEGER NOT NULL DEFAULT 0 CHECK (read_count >= 0),
  first_read_at  INTEGER NOT NULL,
  last_read_at   INTEGER NOT NULL,
  rev            INTEGER NOT NULL,
  PRIMARY KEY (user_id, chapter_key)
);

CREATE INDEX IF NOT EXISTS chapter_reads_rev ON chapter_reads (rev);
CREATE INDEX IF NOT EXISTS chapter_reads_series ON chapter_reads (user_id, series_ref);

-- وقت الاستخدام الفعلي في المقدمة، تراكمي لكل يوم. الخلفية والشاشة المقفلة
-- والخمول لا تُحتسب: العميل لا يرسل نبضة أصلًا في تلك الحالات.
CREATE TABLE IF NOT EXISTS usage_daily (
  user_id   TEXT NOT NULL REFERENCES accounts (user_id) ON DELETE CASCADE,
  day       TEXT NOT NULL,
  active_ms INTEGER NOT NULL DEFAULT 0 CHECK (active_ms >= 0),
  rev       INTEGER NOT NULL,
  PRIMARY KEY (user_id, day)
);

CREATE INDEX IF NOT EXISTS usage_daily_rev ON usage_daily (rev);

-- ───────────────────────────── المجموعات ─────────────────────────────

-- المفضلة وأقرأ لاحقًا في جدول واحد: نفس الدلالة تمامًا (عضوية + شاهد قبر)،
-- وجدولان يعنيان نسختين من منطق الدمج نفسه.
CREATE TABLE IF NOT EXISTS collections (
  user_id    TEXT NOT NULL REFERENCES accounts (user_id) ON DELETE CASCADE,
  kind       TEXT NOT NULL CHECK (kind IN ('favorite', 'read_later')),
  series_ref TEXT NOT NULL,
  member     INTEGER NOT NULL DEFAULT 1,
  position   INTEGER,
  updated_at INTEGER NOT NULL,
  rev        INTEGER NOT NULL,
  PRIMARY KEY (user_id, kind, series_ref)
);

CREATE INDEX IF NOT EXISTS collections_rev ON collections (rev);

CREATE TABLE IF NOT EXISTS ratings (
  user_id    TEXT NOT NULL REFERENCES accounts (user_id) ON DELETE CASCADE,
  series_ref TEXT NOT NULL,
  score      REAL NOT NULL CHECK (score >= 0 AND score <= 10),
  updated_at INTEGER NOT NULL,
  rev        INTEGER NOT NULL,
  PRIMARY KEY (user_id, series_ref)
);

CREATE INDEX IF NOT EXISTS ratings_rev ON ratings (rev);

-- ───────────────────────────── الاجتماعي ─────────────────────────────

-- المعرّف هو op_id: الإدراج المكرر يصطدم بالمفتاح، فالإضافة معرّفة بطبيعتها
-- بلا حاجة لفحص إضافي.
CREATE TABLE IF NOT EXISTS comments (
  id          TEXT PRIMARY KEY,
  author_id   TEXT NOT NULL REFERENCES accounts (user_id) ON DELETE CASCADE,
  series_ref  TEXT NOT NULL,
  chapter_ref TEXT,
  parent_id   TEXT REFERENCES comments (id) ON DELETE CASCADE,
  body        TEXT NOT NULL,
  -- يُحجب عن من لم يبلغ هذا الفصل
  spoiler_after REAL,
  created_at  INTEGER NOT NULL,
  deleted     INTEGER NOT NULL DEFAULT 0,
  rev         INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS comments_rev ON comments (rev);
CREATE INDEX IF NOT EXISTS comments_series ON comments (series_ref, created_at);

CREATE TABLE IF NOT EXISTS reactions (
  comment_id TEXT NOT NULL REFERENCES comments (id) ON DELETE CASCADE,
  user_id    TEXT NOT NULL REFERENCES accounts (user_id) ON DELETE CASCADE,
  emoji      TEXT NOT NULL,
  active     INTEGER NOT NULL DEFAULT 1,
  rev        INTEGER NOT NULL,
  PRIMARY KEY (comment_id, user_id, emoji)
);

CREATE INDEX IF NOT EXISTS reactions_rev ON reactions (rev);

CREATE TABLE IF NOT EXISTS recommendations (
  id           TEXT PRIMARY KEY,
  from_id      TEXT NOT NULL REFERENCES accounts (user_id) ON DELETE CASCADE,
  -- NULL = للجميع
  to_id        TEXT REFERENCES accounts (user_id) ON DELETE CASCADE,
  series_ref   TEXT NOT NULL,
  series_title TEXT,
  cover_url    TEXT,
  message      TEXT,
  state        TEXT NOT NULL DEFAULT 'SENT',
  created_at   INTEGER NOT NULL,
  rev          INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS recommendations_rev ON recommendations (rev);

CREATE TABLE IF NOT EXISTS notifications (
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES accounts (user_id) ON DELETE CASCADE,
  kind       TEXT NOT NULL,
  actor_id   TEXT REFERENCES accounts (user_id) ON DELETE SET NULL,
  series_ref TEXT,
  body       TEXT,
  -- يفتح المكان الصحيح داخل التطبيق مباشرة
  link       TEXT,
  read       INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  rev        INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS notifications_rev ON notifications (rev);
CREATE INDEX IF NOT EXISTS notifications_user ON notifications (user_id, created_at);

-- نشاط خفيف: بدء عمل، إنهاء فصل، تقييم، إضافة للمفضلة. لا صفحة ولا فتح شاشة.
CREATE TABLE IF NOT EXISTS activity (
  id         TEXT PRIMARY KEY,
  actor_id   TEXT NOT NULL REFERENCES accounts (user_id) ON DELETE CASCADE,
  verb       TEXT NOT NULL,
  series_ref TEXT,
  payload    TEXT NOT NULL DEFAULT '{}',
  created_at INTEGER NOT NULL,
  rev        INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS activity_rev ON activity (rev);
CREATE INDEX IF NOT EXISTS activity_created ON activity (created_at);

CREATE TABLE IF NOT EXISTS settings (
  user_id    TEXT PRIMARY KEY REFERENCES accounts (user_id) ON DELETE CASCADE,
  data       TEXT NOT NULL DEFAULT '{}',
  field_revs TEXT NOT NULL DEFAULT '{}',
  rev        INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS settings_rev ON settings (rev);

-- === 0002_accounts.sql ===
-- الحسابات الثلاثة.
--
-- الـuser_id مكتوب هنا حرفيًا بقصد: يُنشأ مرة واحدة ولا يتغير أبدًا. توليده
-- عند أول تشغيل يعني معرّفات مختلفة في كل بيئة، فتنكسر كل علاقة عند أي
-- إعادة نشر. `INSERT OR IGNORE` يجعل تشغيل هذه الهجرة مرتين بلا أثر.
--
-- المستخدم لا يرى هذه المعرّفات ولا يكتبها ولا يعدّلها. الاسم والصورة
-- والبانر وusername كلها قابلة للتغيير من صفحة الحساب، والمعرّف لا.

INSERT OR IGNORE INTO accounts (user_id, username, created_at, rev) VALUES
  ('07588797-a471-44d1-99ce-7fb4f188c196', 'dahmi',   unixepoch() * 1000, 0),
  ('bedcf897-a6f0-4730-b757-402b14891ca5', 'ngm',     unixepoch() * 1000, 0),
  ('9e4b51d9-4ca0-4da2-9b1f-2205e67134ed', 'mansour', unixepoch() * 1000, 0);

INSERT OR IGNORE INTO profiles (user_id, display_name, field_revs, rev) VALUES
  ('07588797-a471-44d1-99ce-7fb4f188c196', 'دحمي',   '{}', 0),
  ('bedcf897-a6f0-4730-b757-402b14891ca5', 'N G M',  '{}', 0),
  ('9e4b51d9-4ca0-4da2-9b1f-2205e67134ed', 'منصور',  '{}', 0);

INSERT OR IGNORE INTO presence (user_id, status, beat_at) VALUES
  ('07588797-a471-44d1-99ce-7fb4f188c196', 'OFFLINE', 0),
  ('bedcf897-a6f0-4730-b757-402b14891ca5', 'OFFLINE', 0),
  ('9e4b51d9-4ca0-4da2-9b1f-2205e67134ed', 'OFFLINE', 0);

INSERT OR IGNORE INTO settings (user_id, data, field_revs, rev) VALUES
  ('07588797-a471-44d1-99ce-7fb4f188c196', '{}', '{}', 0),
  ('bedcf897-a6f0-4730-b757-402b14891ca5', '{}', '{}', 0),
  ('9e4b51d9-4ca0-4da2-9b1f-2205e67134ed', '{}', '{}', 0);

-- === 0003_progress_mirror.sql ===
-- B4 — تقدم القراءة مرآة مُقرّة، لا حقيقة ثانية.
--
-- القارئ يكتب تقدمه في مكانين: عند Uchiyomi (المالك) وفي هذا الجدول. لا شيء
-- كان يصالح الاثنين. فإذا نجحت كتابة D1 وفشلت كتابة المالك — شبكة، أو جلسة
-- محتوى منتهية، أو الـAPI ساقط — عاد القارئ للصفحة الأولى عند الفتح التالي
-- بينما الصفحة 30 محفوظة هنا، والإحصائيات تقول إن الفصل قُرئ. ولا أحد يعرف
-- أي الرقمين الحقيقي.
--
-- `owner_synced` يجعل الجواب صريحًا: 0 يعني «المالك لم يستلم هذه القيمة بعد»،
-- فهي صادرة تُدفَع إليه ثم تُقرّ. 1 يعني أنه أقرّها، فهو المرجع وهذه مرآة له.
-- بلا هذا العمود لا يمكن التمييز بين تقدم لم يصل المالك وتقدم تجاوزه المالك.

ALTER TABLE progress ADD COLUMN owner_synced INTEGER NOT NULL DEFAULT 0;

-- الصفوف المعلّقة قليلة والجدول ينمو بعدد الفصول المقروءة؛ فهرس جزئي يجعل
-- تصريف الصندوق قراءةً واحدة رخيصة عند كل إقلاع.
CREATE INDEX IF NOT EXISTS progress_pending
  ON progress (user_id, updated_at)
  WHERE owner_synced = 0;

-- الصفوف الموجودة قبل هذا التعديل مجهولة الحالة. الافتراض الآمن هو «غير مُقرّة»:
-- دفعها للمالك لا يُرجعه للخلف أبدًا (reconcileProgress يدمج بـmax)، بينما
-- افتراض الإقرار كان سيجعل تقدمًا لم يصله يُمحى بقيمته الأقدم.
UPDATE progress SET owner_synced = 0;

-- === 0004_notification_seen.sql ===
-- B9 — الإشعارات داخل التطبيق: حالة ثلاثية بدل حالتين.
--
-- `read` وحده لا يكفي. التنبيه الجانبي يجب أن يظهر مرة واحدة لا عند كل مزامنة،
-- وبلا علامة «عُرض» لا توجد طريقة للتمييز بين إشعار وصل الآن وإشعار ظهر ومرّ
-- ولم يفتحه المستخدم بعد. النتيجة كانت ستكون أحد أمرين: تنبيه يتكرر كل 60 ثانية
-- إلى أن يُفتح، أو اعتبار العرض قراءةً فيختفي غير المقروء بلا أن يراه أحد.
--
-- `seen` = عُرض التنبيه أو فُتح الصندوق. `read` = فتح المستخدم الإشعار نفسه.
-- عدّاد غير المقروء يقرأ `read` وحده: العرض ليس قراءة.

ALTER TABLE notifications ADD COLUMN seen INTEGER NOT NULL DEFAULT 0;

-- صندوق مستخدم واحد مرتّبًا بالأحدث، وعدّ غير المقروء: كلاهما على هذا الفهرس
CREATE INDEX IF NOT EXISTS notifications_inbox
  ON notifications (user_id, read, created_at);

-- الصفوف السابقة: المقروء عُرض ضمنًا، وغير المقروء يبقى «وصل» فيظهر تنبيهه مرة.
UPDATE notifications SET seen = 1 WHERE read = 1;

-- === 0006_work_descriptors.sql ===
-- B7 — وصف العمل مرة واحدة، لا أربع مرات.
--
-- الرقم 0006 بقصد: 0005 محجوز لهجرة B2 (`trusted_devices`) بعد إعادة ترقيمها،
-- كما هو مسجّل في OWNER OFFICE. الفراغ مقبول: `wrangler` يرتّب بالاسم.
--
-- المشكلة: عضوية المفضلة وأقرأ لاحقًا تحمل `series_ref` وحده. عملٌ يُضاف للمفضلة
-- من صفحته لا يُسجَّل في أي مكان بعنوانه، فشاشة المفضلة لا تملك إلا معرّفًا خامًا
-- تعرضه. وفي الوقت نفسه العنوان والغلاف مكرّران أصلًا في `library` و
-- `recommendations`، ومكرّران ثالثًا داخل `activity.payload` — ثلاث نسخ تتفرّق.
--
-- `works` هو الوصف الواحد: مرآة اجتماعية لهوية العمل، ومالك الحقيقة يبقى
-- Uchiyomi (انظر `library.membership` في مصفوفة الملكية). بلا `user_id` بقصد:
-- الأصدقاء الثلاثة يرون نفس الأعمال، وصفٌّ لكل مستخدم كان سيعني ثلاث نسخ من
-- نفس العنوان.

CREATE TABLE IF NOT EXISTS works (
  series_ref TEXT PRIMARY KEY,
  title      TEXT,
  cover_url  TEXT,
  source_id  TEXT,
  updated_at INTEGER NOT NULL,
  rev        INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS works_rev ON works (rev);

-- ما نعرفه الآن يُنقل من المرآة الموجودة: المكتبة أولًا لأنها الأوثق، ثم
-- التوصيات لما ليس في المكتبة. `INSERT OR IGNORE` يجعل الترتيب هو الأولوية.
INSERT OR IGNORE INTO works (series_ref, title, cover_url, source_id, updated_at, rev)
  SELECT series_ref, series_title, cover_url, source_id, added_at, rev
    FROM library
   WHERE series_title IS NOT NULL;

INSERT OR IGNORE INTO works (series_ref, title, cover_url, source_id, updated_at, rev)
  SELECT series_ref, series_title, cover_url, NULL, created_at, rev
    FROM recommendations
   WHERE series_title IS NOT NULL;

-- === 0007_trusted_devices.sql ===
-- B2: الجهاز الموثوق بدل اعتبار userId وحده إثبات هوية.
--
-- كل تثبيت يحمل credential عشوائيًا لا يُخزن في D1. نخزن HMAC فقط، ومفتاح
-- الـHMAC يبقى Worker secret. الصف مربوط بالحساب حتى يمكن logout-all لحساب
-- واحد من دون كسر الحسابين الآخرين على نفس الجهاز.

CREATE TABLE IF NOT EXISTS trusted_devices (
  device_id        TEXT NOT NULL,
  user_id          TEXT NOT NULL REFERENCES accounts(user_id) ON DELETE CASCADE,
  credential_hash  TEXT NOT NULL,
  created_at       INTEGER NOT NULL,
  last_used_at     INTEGER NOT NULL,
  revoked_at       INTEGER,
  PRIMARY KEY (device_id, user_id)
);

CREATE INDEX IF NOT EXISTS trusted_devices_user_active
  ON trusted_devices(user_id, revoked_at);

-- Owner ينشئ token عشوائيًا قصير العمر ويضع HMAC له هنا عبر Wrangler/D1.
-- user_id = NULL يعني أن نفس عملية الـpair تثق الجهاز للحسابات الثلاثة؛ هذا
-- لا يضيف أي اختيار أو PIN إلى شاشة الحسابات اليومية.
CREATE TABLE IF NOT EXISTS pairing_tokens (
  token_hash   TEXT PRIMARY KEY,
  user_id      TEXT REFERENCES accounts(user_id) ON DELETE CASCADE,
  expires_at   INTEGER NOT NULL,
  consumed_at  INTEGER,
  created_at   INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS pairing_tokens_active
  ON pairing_tokens(expires_at, consumed_at);

-- === 0008_social_receipts_and_recommendation_states.sql ===
-- B8 — Social Activity & Recommendations
--
-- 0007 محجوز لهجرة B2 على فرع الهوية. نستخدم 0008 هنا لتبقى سلسلة الدمج
-- غير ملتبسة حتى قبل اجتماع الفروع.
--
-- recommendations.state يبقى مؤقتًا للتوافق فقط. الحقيقة الجديدة لكل مستلم
-- تعيش في recommendation_recipients، ويُحذف الحقل القديم في B12 بعد انتقال
-- جميع المستهلكين.
--
-- delivery/seen ليست حالة عامة للحدث: لكل مشاهد صف مستقل.

ALTER TABLE activity ADD COLUMN target_user_id TEXT;
ALTER TABLE activity ADD COLUMN link TEXT;

CREATE TABLE IF NOT EXISTS recommendation_recipients (
  recommendation_id TEXT NOT NULL REFERENCES recommendations (id) ON DELETE CASCADE,
  user_id            TEXT NOT NULL REFERENCES accounts (user_id) ON DELETE CASCADE,
  state              TEXT NOT NULL DEFAULT 'PENDING'
                     CHECK (state IN ('PENDING', 'ACCEPTED', 'REJECTED')),
  intent             TEXT
                     CHECK (
                       intent IS NULL OR
                       intent IN ('WATCH_NOW', 'WATCH_LATER', 'ADD_TO_LIBRARY')
                     ),
  responded_at       INTEGER,
  rev                INTEGER NOT NULL,
  PRIMARY KEY (recommendation_id, user_id),
  CHECK (
    (state = 'PENDING' AND intent IS NULL AND responded_at IS NULL) OR
    (state = 'REJECTED' AND intent IS NULL AND responded_at IS NOT NULL) OR
    (state = 'ACCEPTED' AND responded_at IS NOT NULL)
  )
);

CREATE INDEX IF NOT EXISTS recommendation_recipients_user
  ON recommendation_recipients (user_id, state, recommendation_id);

CREATE TABLE IF NOT EXISTS activity_receipts (
  event_id      TEXT NOT NULL REFERENCES activity (id) ON DELETE CASCADE,
  user_id       TEXT NOT NULL REFERENCES accounts (user_id) ON DELETE CASCADE,
  delivered_at  INTEGER,
  seen_at       INTEGER,
  rev           INTEGER NOT NULL,
  PRIMARY KEY (event_id, user_id),
  CHECK (seen_at IS NULL OR delivered_at IS NOT NULL)
);

CREATE INDEX IF NOT EXISTS activity_receipts_user
  ON activity_receipts (user_id, seen_at, delivered_at, event_id);

-- توصيات قديمة: لا نخترع قبولًا أو رفضًا من الحقل العام القديم.
-- targeted ⇒ مستلم واحد، broadcast ⇒ كل حساب عدا المرسل.
INSERT OR IGNORE INTO recommendation_recipients
  (recommendation_id, user_id, state, intent, responded_at, rev)
SELECT
  r.id,
  a.user_id,
  'PENDING',
  NULL,
  NULL,
  r.rev
FROM recommendations r
JOIN accounts a
  ON (
    (r.to_id IS NOT NULL AND a.user_id = r.to_id) OR
    (r.to_id IS NULL AND a.user_id <> r.from_id)
  );

-- أحداث قديمة تُعطى جمهورًا من كل الحسابات عدا الفاعل حتى تعمل receipts
-- عليها أيضًا. لا نضع delivered/seen لأننا لا نملك دليلًا تاريخيًا عليهما.
INSERT OR IGNORE INTO activity_receipts
  (event_id, user_id, delivered_at, seen_at, rev)
SELECT
  activity.id,
  accounts.user_id,
  NULL,
  NULL,
  activity.rev
FROM activity
CROSS JOIN accounts
WHERE accounts.user_id <> activity.actor_id;

-- === 0009_delta_rev_indexes.sql ===
-- فهرس `rev` لجدولي B8.
--
-- كل نداء `/v1/sync` يشغّل على كل جدول فروقات:
--   SELECT … WHERE rev > ? ORDER BY rev LIMIT 500
--
-- وبلا فهرس على `rev` يجيب المحرّك `SCAN` كاملًا للجدول ثم
-- `USE TEMP B-TREE FOR ORDER BY` — أي مسحٌ وترتيبٌ مؤقت في كل مزامنة، لا
-- في مزامنة أولى. الجداول الأقدم كلها أخذت فهرسها، وهذان من B8 فسقطا.
--
-- و`activity_receipts` أسرع جدول نموًّا في التصميم: صفٌّ لكل حدث نشاط لكل
-- مستلم. فهو آخر جدول يُحتمل فيه مسحٌ كامل.
--
-- ولا فهرس لـ`accounts`: ثلاثة صفوف ثابتة بحكم §2 من وثيقة النظام
-- الاجتماعي، فالفهرس عليها كلفة كتابة بلا مقابل. إن صار للمجموعات الخاصة
-- حسابات كثيرة، فهذا سطرٌ واحد يُضاف يومها.

CREATE INDEX IF NOT EXISTS activity_receipts_rev ON activity_receipts (rev);
CREATE INDEX IF NOT EXISTS recommendation_recipients_rev ON recommendation_recipients (rev);

-- === 0010_manual_spoiler_flag.sql ===
-- الحرق يدويّ من الكاتب، لا مشتقٌّ من تقدّم القارئ.
--
-- `spoiler_after REAL` كان يحمل رقم الفصل الذي يُحجب التعليق قبله، فيُقارن
-- بتقدّم القارئ داخل VANTARA. وأسقط المالك هذا النموذج بسبب صحيح: القارئ قد
-- يكون أنهى العمل كله في موقع أو تطبيق آخر قبل أن ينتقل إلينا، فعدّادنا يحجب
-- عنه ما قرأه ويكشف لغيره ما لم يقرأه.
--
-- فصار القرار لمن يعرف وحده: كاتب التعليق يضغط «حرق»، والقارئ يكشفه بنفسه.
--
-- ولا بيانات إنتاج بعد، فالعمود القديم يُحذف بدل أن يبقى ميتًا مضلِّلًا:
-- عمودان للحرق يعنيان أن أحدهما سيُقرأ بالخطأ يومًا. وهو غير مفهرس، فحذفه
-- في SQLite مسموح.

ALTER TABLE comments ADD COLUMN spoiler INTEGER NOT NULL DEFAULT 0;
ALTER TABLE comments DROP COLUMN spoiler_after;

-- === 0011_top_collection.sql ===
-- §9: «أفضل 5» تستخدم نفس جدول المجموعات. القيد الأصلي سبق إضافة النوع top،
-- لذلك نعيد بناء الجدول مع الحفاظ على كل الصفوف الموجودة ومفاتيحها.
CREATE TABLE collections_with_top (
  user_id    TEXT NOT NULL REFERENCES accounts (user_id) ON DELETE CASCADE,
  kind       TEXT NOT NULL CHECK (kind IN ('favorite', 'read_later', 'top')),
  series_ref TEXT NOT NULL,
  member     INTEGER NOT NULL DEFAULT 1,
  position   INTEGER,
  updated_at INTEGER NOT NULL,
  rev        INTEGER NOT NULL,
  PRIMARY KEY (user_id, kind, series_ref)
);

INSERT INTO collections_with_top
  (user_id, kind, series_ref, member, position, updated_at, rev)
SELECT user_id, kind, series_ref, member, position, updated_at, rev
  FROM collections;

DROP TABLE collections;
ALTER TABLE collections_with_top RENAME TO collections;
CREATE INDEX collections_rev ON collections (rev);

-- === 0012_atomic_sync_writes.sql ===
-- B12 adversarial follow-up: revision visibility + concurrent op idempotency.
--
-- writer_token lets a D1 batch prove that its compare-and-swap of sync_state.rev
-- actually won before any state effect runs. The CHECK guard deliberately aborts
-- the entire batch when it did not.
ALTER TABLE sync_state ADD COLUMN writer_token TEXT;

CREATE TABLE sync_tx_guard (
  token TEXT PRIMARY KEY,
  ok INTEGER NOT NULL,
  CONSTRAINT sync_tx_guard_ok CHECK (ok = 1)
);

-- Permanent claim ledger for post-0012 writes. applied_ops remains the public
-- audit/ack ledger; this table exists only to make concurrent duplicate op_id
-- delivery fail atomically before any effect is committed.
CREATE TABLE op_claims (
  op_id TEXT PRIMARY KEY,
  claimed_at INTEGER NOT NULL
);

CREATE INDEX idx_op_claims_claimed_at ON op_claims(claimed_at);

-- === 0013_frames.sql ===
-- «فريم»: صفحات من فصل يرسلها قارئ لصديق.
--
-- مراجع لا صور: المستلم يجلب الصفحات من المصدر بمحرّكه. `work_json`
-- و`chapter_json` هما ما يحتاجه المحرّك ليطلب الفصل نفسه (ومنه `memo` الذي
-- يعيده المصدر كما خرج)، و`pages_json` مواضع الصفحات بترتيب الالتقاط.
--
-- صفٌّ لكل مستلم بقصد: الفريم خاص بين اثنين، والصديق الثالث لا يصل إليه
-- حتى في سجل الفروقات (انظر deltaScope في index.ts).
--
-- جدول جديد فقط: توسعة لا يرفض بعدها العاملُ القديم أي كتابة.

CREATE TABLE IF NOT EXISTS frames (
  id            TEXT PRIMARY KEY,
  from_id       TEXT NOT NULL REFERENCES accounts (user_id) ON DELETE CASCADE,
  to_id         TEXT NOT NULL REFERENCES accounts (user_id) ON DELETE CASCADE,
  source_id     TEXT NOT NULL,
  series_title  TEXT,
  chapter_label TEXT,
  cover_url     TEXT,
  work_json     TEXT NOT NULL,
  chapter_json  TEXT NOT NULL,
  pages_json    TEXT NOT NULL,
  message       TEXT,
  created_at    INTEGER NOT NULL,
  rev           INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS frames_rev ON frames (rev);
CREATE INDEX IF NOT EXISTS frames_recipient ON frames (to_id, created_at);

-- === 0014_chapter_marks.sql ===
-- عين الفصل: «قرأته» أو «ما قرأته» لكل فصل، يضعها القارئ بيده أو يضعها
-- القارئ الذكي عند ٢٠٪ من الفصل.
--
-- منفصلة عن chapter_reads بقصد: تلك إحصاء قراءةٍ كاملة يراه الأصدقاء ولا
-- يُلغى، وهذه علامة شخصية تُلغى بلمسة. خلطهما يجعل «ألغيت العلامة» تمحو
-- قراءةً حقيقية من الإحصاء، أو يجعل لمسة العين تُعلن للأصدقاء فصلًا لم يُقرأ.
--
-- آخر كتابة تفوز، وللمالك وحده (انظر deltaScope). جدول جديد فقط: توسعة.

CREATE TABLE IF NOT EXISTS chapter_marks (
  user_id     TEXT NOT NULL REFERENCES accounts (user_id) ON DELETE CASCADE,
  chapter_key TEXT NOT NULL,
  series_ref  TEXT NOT NULL,
  read        INTEGER NOT NULL,
  updated_at  INTEGER NOT NULL,
  rev         INTEGER NOT NULL,
  PRIMARY KEY (user_id, chapter_key)
);

CREATE INDEX IF NOT EXISTS chapter_marks_rev ON chapter_marks (rev);
CREATE INDEX IF NOT EXISTS chapter_marks_series ON chapter_marks (user_id, series_ref);

-- === 0015_majlis_visibility.sql ===
-- المجلس: ما يُرسَل لشخص يظهر لبقية الأصدقاء، إلا من أخفاه المرسل عنه.
--
-- `audience`:
--   PRIVATE — ما أُرسل قبل هذه الهجرة. أُرسل على وعد «بين اثنين»، فيبقى كذلك:
--             لا يُكشف لطرفٍ ثالث بأثر رجعي.
--   MAJLIS  — ما يُرسل بعدها: للمرسل والمستلم، ولكل صديق ليس في `hidden_json`.
-- `hidden_json` مصفوفة معرّفات مرتّبة (`["a","b"]`)، ويُطابَق فيها بـ`instr`
-- على المعرّف مقتبسًا — فمعرّفٌ جزءٌ من آخر لا يطابقه.
--
-- توسعة فقط (expand): العامل القديم يبقى يكتب بلا هذه الأعمدة فتأخذ
-- افتراضها الخاص، ويقرأ بنطاقه القديم الأضيق. والفريم «للجميع» لا يُسقط قيد
-- `to_id NOT NULL` (إعادة بناء الجدول ليست آمنة والعامل القديم يخدم):
-- يُخزَّن `to_id` = المرسل و`broadcast = 1`.

ALTER TABLE frames ADD COLUMN audience TEXT NOT NULL DEFAULT 'PRIVATE';
ALTER TABLE frames ADD COLUMN hidden_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE frames ADD COLUMN broadcast INTEGER NOT NULL DEFAULT 0;

-- التوصيات: البثّ القديم (to_id IS NULL) كان للجميع ويبقى، والموجّهة القديمة
-- خاصة وتبقى.
ALTER TABLE recommendations ADD COLUMN audience TEXT NOT NULL DEFAULT 'PRIVATE';
ALTER TABLE recommendations ADD COLUMN hidden_json TEXT NOT NULL DEFAULT '[]';

-- === 0016_media.sql ===
-- صور الملف الشخصي (الصورة والبانر) بعنوان محتواها.
--
-- base64 نصًّا لا BLOB: D1 وsqlite الاختبار يعيدان الـBLOB بشكلين مختلفين،
-- والنص واحد في الاثنين. الزيادة الثلث مقبولة لصورٍ مقصوصة على الجهاز.
-- جدول جديد فقط: توسعة لا يلمسها العامل القديم.

CREATE TABLE IF NOT EXISTS media (
  hash       TEXT PRIMARY KEY,
  owner_id   TEXT NOT NULL,
  mime       TEXT NOT NULL,
  size       INTEGER NOT NULL,
  data       TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS media_owner ON media (owner_id);

-- === 0017_majlis_reactions.sql ===
-- تفاعلات المجلس (❤️ 🔥 …) على الفريم والترشيح والنشاط، وترشيح فصلٍ بعينه.
--
-- صف لكل شخص على كل هدف: التفاعل الجديد يستبدل القديم، و`emoji` فارغٌ يعني
-- «سحبت تفاعلي» (شاهد قبر لا حذف، فالسحب يُزامَن). ومن يرى التفاعل هو من
-- يرى هدفه — النطاق في deltaScope يكرّر شرط الهدف نفسه.
-- توسعة فقط: جدول جديد وعمودان بلا قيد.

CREATE TABLE IF NOT EXISTS majlis_reactions (
  target_kind TEXT NOT NULL,
  target_id   TEXT NOT NULL,
  user_id     TEXT NOT NULL,
  emoji       TEXT,
  updated_at  INTEGER NOT NULL,
  rev         INTEGER NOT NULL,
  PRIMARY KEY (target_kind, target_id, user_id)
);

CREATE INDEX IF NOT EXISTS majlis_reactions_rev ON majlis_reactions (rev);

ALTER TABLE recommendations ADD COLUMN chapter_label TEXT;
ALTER TABLE recommendations ADD COLUMN chapter_number REAL;

-- === 0018_device_requests.sql ===
-- طلب اعتماد جهاز جديد، بلا أي سرّ يمرّ بسجلٍّ عام.
--
-- الجهاز غير الموثوق يرسل device_id وcredential عبر TLS، فيُحفظ HMAC الـcredential
-- هنا مع رمز قصير يُعرض على شاشة الجهاز وحده (يُخزَّن HMAC الرمز لا الرمز).
-- المالك يعتمد الرمز من سير عمل GitHub؛ ظهور الرمز في سجل عام لا يعطي أحدًا
-- شيئًا: الاعتماد مربوط بالجهاز الذي طلبه وحده، ويُستهلك مرة واحدة.

CREATE TABLE IF NOT EXISTS device_requests (
  code_hash        TEXT PRIMARY KEY,
  device_id        TEXT NOT NULL,
  credential_hash  TEXT NOT NULL,
  created_at       INTEGER NOT NULL,
  expires_at       INTEGER NOT NULL,
  approved_at      INTEGER,
  consumed_at      INTEGER
);

CREATE INDEX IF NOT EXISTS device_requests_device
  ON device_requests(device_id, expires_at);

-- === 0019_work_editions.sql ===
-- نسخ العمل في المصادر، مرةً للجميع.
--
-- «أي مصدر فيه هذا العمل وبأي رابط» كانت تُحفظ في جهاز من فتحه وحده. فعملٌ
-- قرأه صديقك يصلك بمرجعه (`ext:slam dunk`) بلا عنوان ولا نسخة، ويُفتح عندك
-- «لا فصول» وهو يعمل عنده. هنا تُحفظ النسخ مع وصف العمل، ويراها كل جهاز.
--
-- توسعة فقط: عمود بلا قيد، والقديم يبقى NULL حتى يُفتح العمل مرة.

ALTER TABLE works ADD COLUMN editions_json TEXT;

-- === 0020_majlis_receipts.sql ===
-- إيصالات المجلس: وصله، ثم شافه.
--
-- المرسل كان يرى «وصله» إلى الأبد: الترشيح يحمل حالة قبول/رفض لا يغيّرها
-- إلا زرّ لم يعد في الواجهة، والفريم بلا حالة أصلًا. هنا صف لكل شخص على كل
-- رسالة، يُكتب حين تصل جهازه وحين تظهر أمامه، ولا يرجع للخلف.

CREATE TABLE IF NOT EXISTS majlis_receipts (
  target_kind  TEXT NOT NULL,
  target_id    TEXT NOT NULL,
  user_id      TEXT NOT NULL,
  delivered_at INTEGER,
  seen_at      INTEGER,
  rev          INTEGER NOT NULL,
  PRIMARY KEY (target_kind, target_id, user_id)
);

CREATE INDEX IF NOT EXISTS majlis_receipts_rev ON majlis_receipts (rev);

-- === 0021_work_views.sql ===
-- «آخر المشاهدات»: سجلّ واحد في الحساب.
--
-- السجل كان في الجهاز وحده (`vantara.v35.history`)، فجوالك وجوال صديقك
-- وملفك الشخصي ثلاث نسخ لا تتفق، وحذف عمل من واحدة يبقيه في البقية. هنا صف
-- لكل عمل فتحته: آخر فصل وآخر وقت، والحذف شاهد قبر يُزامَن كغيره.

CREATE TABLE IF NOT EXISTS work_views (
  user_id        TEXT NOT NULL,
  series_ref     TEXT NOT NULL,
  series_title   TEXT,
  cover_url      TEXT,
  chapter_label  TEXT,
  chapter_number REAL,
  viewed_at      INTEGER NOT NULL,
  removed        INTEGER NOT NULL DEFAULT 0,
  rev            INTEGER NOT NULL,
  PRIMARY KEY (user_id, series_ref)
);

CREATE INDEX IF NOT EXISTS work_views_rev ON work_views (rev);

-- === 0022_completions.sql ===
-- «المكتمل»: الأعمال التي أكملتها.
--
-- جدول مستقل لا نوعٌ رابع في `collections`: قيد CHECK هناك يحصر الأنواع في
-- ثلاثة، والهجرات توسعة فقط. صف لكل عمل، والإلغاء `member = 0` يُزامَن كغيره.

CREATE TABLE IF NOT EXISTS completions (
  user_id    TEXT NOT NULL,
  series_ref TEXT NOT NULL,
  member     INTEGER NOT NULL DEFAULT 1,
  updated_at INTEGER NOT NULL,
  rev        INTEGER NOT NULL,
  PRIMARY KEY (user_id, series_ref)
);

CREATE INDEX IF NOT EXISTS completions_rev ON completions (rev);

-- === 0023_translation.sql ===
-- محرّك الترجمة: ما تُرجم مرة لا يُترجم مرة ثانية، ولأي واحد من العيال.
--
-- الصفحة تُعرف ببصمة صورتها (sha256 للصورة كما أُرسلت)، لا بمصدرها ولا
-- برابطها: نفس الصورة من جوالين أو بعد سنة هي نفس الترجمة. `engine` = النموذج
-- وإصدار التعليمات؛ رفعه يعني ترجمة جديدة بقرار، والقديمة تبقى.
--
-- لا صور مترجمة هنا: مناطق النص وإحداثياتها والعربي فقط (بضعة كيلوبايتات)،
-- والقارئ يرسمها فوق الصفحة الأصلية.

CREATE TABLE IF NOT EXISTS translation_pages (
  page_hash    TEXT NOT NULL,
  engine       TEXT NOT NULL,
  series_ref   TEXT,
  chapter_key  TEXT,
  page_index   INTEGER,
  source_lang  TEXT,
  width        INTEGER NOT NULL,
  height       INTEGER NOT NULL,
  regions_json TEXT NOT NULL,
  summary      TEXT,
  created_by   TEXT NOT NULL,
  created_at   INTEGER NOT NULL,
  PRIMARY KEY (page_hash, engine)
);

CREATE INDEX IF NOT EXISTS translation_pages_chapter ON translation_pages (series_ref, chapter_key, page_index);

-- مصطلحات كل عمل: اسمٌ أو قدرة أو منظمة تُرجمت مرة تبقى كما هي في كل فصل.
-- أول قرار يثبت (INSERT OR IGNORE)، والتعديل اليدوي `origin = 'owner'`.
CREATE TABLE IF NOT EXISTS translation_terms (
  series_ref TEXT NOT NULL,
  term       TEXT NOT NULL,
  arabic     TEXT NOT NULL,
  kind       TEXT,
  note       TEXT,
  origin     TEXT NOT NULL DEFAULT 'model',
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (series_ref, term)
);

-- الشخصيات: الاسم بالعربي والجنس (تذكير الفعل والضمير) وطريقة الكلام.
CREATE TABLE IF NOT EXISTS translation_characters (
  series_ref TEXT NOT NULL,
  name       TEXT NOT NULL,
  arabic     TEXT NOT NULL,
  gender     TEXT,
  voice      TEXT,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (series_ref, name)
);

-- حدّ يومي لكل حساب: صفحات تُرسل للنموذج فعلًا (ما جاء من الذاكرة لا يُحسب).
CREATE TABLE IF NOT EXISTS translation_usage (
  user_id TEXT NOT NULL,
  day     TEXT NOT NULL,
  pages   INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, day)
);

-- === 0024_translation_style.sql ===
-- الترجمة: ما تعلّمته Luna من الفصول العربية الموجودة لنفس العمل.
--
-- كثير من الأعمال لها مصدر عربي يتوقف عند فصل، وتكملة إنجليزية بعده. الفريق
-- العربي الذي ترجم الفصول الأولى ثبّت أسماء الشخصيات والمصطلحات والأسلوب.
-- `POST /v1/translate/learn` يعطي Luna صفحات متقابلة (إنجليزي/عربي) من فصل
-- موجود في المصدرين فتستخرج القاموس (إلى translation_terms/characters) وتكتب
-- هنا ملاحظات الأسلوب: السجل اللغوي، معاملة الألقاب، عبارات الشخصيات — فتكمل
-- الفصول الجديدة بنفس الصوت الذي اعتاده القارئ.

CREATE TABLE IF NOT EXISTS translation_style (
  series_ref   TEXT PRIMARY KEY,
  notes        TEXT NOT NULL,
  learned_from TEXT,
  pairs        INTEGER NOT NULL DEFAULT 0,
  updated_at   INTEGER NOT NULL
);

-- === 0025_translation_quota.sql ===
-- حصة الترجمة: الأسبوع بالصفحات أو بالفصول (أيهما أسخى)، والشهر بالتكلفة الفعلية.
--
-- 5000 صفحة ظلمٌ لعمل فصله 300 صفحة (16 فصلًا فقط)، فيُحسب الفصل أيضًا: الحد
-- يُبلغ حين تتجاوز الصفحات حدها **و** الفصول حدها. والفصل الذي بدأته يكمل دائمًا.
CREATE TABLE IF NOT EXISTS translation_usage_chapters (
  user_id     TEXT NOT NULL,
  day         TEXT NOT NULL,
  chapter_key TEXT NOT NULL,
  PRIMARY KEY (user_id, day, chapter_key)
);

-- ما صُرف فعلًا هذا الشهر للتطبيق كله، من توكنات كل ردّ (لا تقدير): سقف يحمي
-- من فاتورة مفاجئة مهما كانت الحصص.
CREATE TABLE IF NOT EXISTS translation_spend (
  month      TEXT PRIMARY KEY,
  usd        REAL NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL
);

-- === 0026_translation_inflight.sql ===
-- الترجمة المدفوعة بحجز ذرّي قبل النداء (لا فحص ثم صرف):
--
-- ١. `translation_spend.reserved`: مبلغ محجوز لكل نداء جارٍ. يُسمح بالنداء بشرط
--    واحد في جملة واحدة (المصروف + المحجوز < السقف)، فطلبات متزامنة لا تتجاوز
--    السقف معًا. بعد الرد يُستبدل المحجوز بالتكلفة الفعلية.
-- ٢. `translation_inflight`: صفحة واحدة لا تُدفع مرتين. أول طلب يحجزها؛ الطلب
--    المتزامن لنفس البصمة والمحرّك ينتظر المحفوظ بدل نداء ثانٍ. حجز يتيم (عامل
--    مات في المنتصف) يسقط بعد ثلاث دقائق.
ALTER TABLE translation_spend ADD COLUMN reserved REAL NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS translation_inflight (
  page_hash  TEXT NOT NULL,
  engine     TEXT NOT NULL,
  started_at INTEGER NOT NULL,
  PRIMARY KEY (page_hash, engine)
);

-- === 0027_rafiq.sql ===
-- «رفيق»: مساعد توصيات شخصي. كل ما هنا لكل مستخدم على حدة، ولا يُزامَن للأجهزة
-- (يُقرأ عبر /v1/rafiq وحده)، فلا محادثة تختلط بمحادثة أحد.

-- المحادثة: الرسائل الأخيرة تُرسل للنموذج كما هي، وما قبلها في ملخّص يتحدّث.
CREATE TABLE IF NOT EXISTS rafiq_conversations (
  id          TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES accounts (user_id) ON DELETE CASCADE,
  summary     TEXT,
  summarized  INTEGER NOT NULL DEFAULT 0,
  created_at  INTEGER NOT NULL,
  updated_at  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS rafiq_conversations_user ON rafiq_conversations (user_id, updated_at);

-- رسالة المستخدم بمعرّف من الجهاز: إعادة المحاولة لا تكرر الرسالة ولا النداء.
CREATE TABLE IF NOT EXISTS rafiq_messages (
  id              TEXT PRIMARY KEY,
  conversation_id TEXT NOT NULL REFERENCES rafiq_conversations (id) ON DELETE CASCADE,
  user_id         TEXT NOT NULL,
  role            TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
  content         TEXT NOT NULL,
  cards_json      TEXT,
  chips_json      TEXT,
  reply_to        TEXT UNIQUE,
  created_at      INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS rafiq_messages_conv ON rafiq_messages (conversation_id, created_at);

-- ذاكرة الذوق الصريحة والمستنتجة، بمصدرها؛ تُعرض وتُحذف من «ذاكرة رفيق».
CREATE TABLE IF NOT EXISTS rafiq_prefs (
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES accounts (user_id) ON DELETE CASCADE,
  kind       TEXT NOT NULL,
  key        TEXT NOT NULL,
  polarity   INTEGER NOT NULL CHECK (polarity IN (-1, 1)),
  source     TEXT NOT NULL CHECK (source IN ('explicit', 'behavioral', 'inferred')),
  strength   REAL NOT NULL DEFAULT 1,
  note       TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE (user_id, kind, key)
);

-- كل اقتراح ظهر، وما صار بعده: فتح، بدأ، استمر، ترك، ورأي المستخدم.
CREATE TABLE IF NOT EXISTS rafiq_recs (
  id              TEXT PRIMARY KEY,
  user_id         TEXT NOT NULL REFERENCES accounts (user_id) ON DELETE CASCADE,
  message_id      TEXT NOT NULL,
  work_id         TEXT NOT NULL,
  title           TEXT,
  reason          TEXT,
  shown_at        INTEGER NOT NULL,
  opened_at       INTEGER,
  opened_ref      TEXT,
  started_at      INTEGER,
  continued_at    INTEGER,
  feedback        TEXT,
  feedback_at     INTEGER
);
CREATE INDEX IF NOT EXISTS rafiq_recs_user ON rafiq_recs (user_id, shown_at);
CREATE INDEX IF NOT EXISTS rafiq_recs_work ON rafiq_recs (user_id, work_id);

-- بيانات الأعمال من AniList (الأنواع، الوسوم، الطول، الحالة): تُجلب مرة وتُحفظ.
CREATE TABLE IF NOT EXISTS rafiq_meta (
  key        TEXT PRIMARY KEY,
  anilist_id INTEGER,
  data_json  TEXT,
  fetched_at INTEGER NOT NULL
);

-- ملف الذوق المحسوب (يُعاد حسابه حين يقدم) وإشارات الأنمي من الجهاز.
CREATE TABLE IF NOT EXISTS rafiq_profile (
  user_id     TEXT PRIMARY KEY REFERENCES accounts (user_id) ON DELETE CASCADE,
  data_json   TEXT NOT NULL,
  local_json  TEXT,
  computed_at INTEGER NOT NULL
);

-- المصروف الشهري على DeepSeek (سقف يوقف النداءات قبل أن يتجاوزه).
CREATE TABLE IF NOT EXISTS rafiq_spend (
  month      TEXT PRIMARY KEY,
  usd        REAL NOT NULL DEFAULT 0,
  calls      INTEGER NOT NULL DEFAULT 0
);

-- === 0028_rafiq_intel.sql ===
-- «رفيق» — أساس الذكاء: محاسبة كل نداء، كاش نتائج الأدوات، وما قرأته برا التطبيق.

-- كل نداء للنموذج: من أي مهارة، بأي نموذج وتفكير، كم كلّف وكم أخذ وقت.
-- لا يُحفظ هنا أي نص ولا تفكير داخلي: أرقام فقط.
CREATE TABLE IF NOT EXISTS rafiq_usage (
  id            TEXT PRIMARY KEY,
  user_id       TEXT NOT NULL,
  request_id    TEXT,
  skill         TEXT,
  purpose       TEXT NOT NULL,
  model         TEXT NOT NULL,
  effort        TEXT NOT NULL,
  input_hit     INTEGER NOT NULL DEFAULT 0,
  input_miss    INTEGER NOT NULL DEFAULT 0,
  output_tokens INTEGER NOT NULL DEFAULT 0,
  reasoning_tokens INTEGER NOT NULL DEFAULT 0,
  usd           REAL NOT NULL DEFAULT 0,
  latency_ms    INTEGER NOT NULL DEFAULT 0,
  ok            INTEGER NOT NULL DEFAULT 1,
  created_at    INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS rafiq_usage_time ON rafiq_usage (created_at);
CREATE INDEX IF NOT EXISTS rafiq_usage_user ON rafiq_usage (user_id, created_at);

-- نتائج الأدوات (ملف عمل، ترتيب، آراء القرّاء): تُجلب مرة وتُخدم حتى تقدم.
CREATE TABLE IF NOT EXISTS rafiq_tool_cache (
  key        TEXT PRIMARY KEY,
  tool       TEXT NOT NULL,
  data_json  TEXT NOT NULL,
  source     TEXT,
  fetched_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);

-- قرأه أو شاهده برا التطبيق: لا يُقترح ثانية، ويدخل في الذوق بمصدره.
CREATE TABLE IF NOT EXISTS rafiq_external (
  id          TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES accounts (user_id) ON DELETE CASCADE,
  work_id     TEXT NOT NULL,
  title       TEXT NOT NULL,
  kind        TEXT NOT NULL CHECK (kind IN ('manga', 'anime')),
  status      TEXT NOT NULL CHECK (status IN ('completed', 'reading', 'dropped', 'planning')),
  progress    INTEGER,
  rating      INTEGER,
  note        TEXT,
  created_at  INTEGER NOT NULL,
  updated_at  INTEGER NOT NULL,
  UNIQUE (user_id, work_id)
);

-- ما يرافق رد رفيق غير البطاقات: قائمة ترتيب، جدول مقارنة، بطاقة ذوق.
ALTER TABLE rafiq_messages ADD COLUMN extra_json TEXT;

-- === 0029_majlis_unsend.sql ===
-- «حذف للجميع» في آخر ما صار: صاحب الفريم أو الترشيح أو النشاط يسحبه من عند
-- الكل. الحذف شاهد قبر (`removed = 1`) لا مسح: الفروقات تحمله لكل جهاز فيختفي
-- من مراياهم، والمحتوى نفسه يُفرَّغ عند السحب.
ALTER TABLE frames ADD COLUMN removed INTEGER NOT NULL DEFAULT 0;
ALTER TABLE recommendations ADD COLUMN removed INTEGER NOT NULL DEFAULT 0;
ALTER TABLE activity ADD COLUMN removed INTEGER NOT NULL DEFAULT 0;

-- === 0030_privacy_grace.sql ===
-- الخصوصية: «عرض ماذا أشاهد الآن» مطفأ = العمل الحالي لا يصل الأصدقاء.
--
-- آخر المشاهدات ونشاط الإنهاء لمن أخفى عمله الحالي يُنشران بعد ساعة، لا فورًا:
--   social_at NULL  منشور (يراه الأصدقاء)
--   social_at > 0   معلّق حتى هذا الوقت (يراه صاحبه وحده)
--   social_at = -1  لن يُنشر أبدًا (حذفه صاحبه قبل انتهاء المهلة)
-- والنشر يرفع rev عند حلول وقته (عند أول سحب أو نبضة بعده)، فيصل كل جهاز
-- حتى بعد إعادة تشغيل الخادم أو غياب الجهاز. لا مؤقت في العميل.
--
-- `published`: هل رآه الأصدقاء مرة؟ حذفُ ما لم يُنشر قط لا يرسل لهم شيئًا.
ALTER TABLE work_views ADD COLUMN social_at INTEGER;
ALTER TABLE work_views ADD COLUMN published INTEGER NOT NULL DEFAULT 1;
ALTER TABLE activity ADD COLUMN social_at INTEGER;
CREATE INDEX IF NOT EXISTS work_views_social_at ON work_views (social_at);
CREATE INDEX IF NOT EXISTS activity_social_at ON activity (social_at);

-- === 0031_majlis_chat.sql ===
-- المجلس محادثة حقيقية: رسائل منظّمة لا نص يُحلَّل.
--
-- kind: text | voice (والمستقبل: clip). الترشيحات والفريمات تبقى في جداولها
-- (مرجع العمل الحقيقي)، والمجلس يعرضها في نفس الخط الزمني.
-- reply_to: "msg:<id>" | "rec:<id>" | "frame:<id>" — الرد يشير لمعرّف لا لنص.
-- id = opId من العميل: إعادة الإرسال بعد انقطاع لا تكرّر الرسالة.
-- deleted: 0 باقية، 1 حذفها صاحبها للجميع، 2 حذفها المالك للجميع. المحتوى
-- يُفرَّغ عند الحذف، والصف يبقى شاهد قبر يصل كل جهاز.
CREATE TABLE IF NOT EXISTS majlis_messages (
  id          TEXT PRIMARY KEY,
  sender_id   TEXT NOT NULL REFERENCES accounts (user_id) ON DELETE CASCADE,
  kind        TEXT NOT NULL,
  body        TEXT,
  reply_to    TEXT,
  ref         TEXT,
  media_key   TEXT,
  meta_json   TEXT NOT NULL DEFAULT '{}',
  created_at  INTEGER NOT NULL,
  deleted     INTEGER NOT NULL DEFAULT 0,
  deleted_by  TEXT,
  rev         INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS majlis_messages_rev ON majlis_messages (rev);
CREATE INDEX IF NOT EXISTS majlis_messages_created ON majlis_messages (created_at);

-- «إخفاء لدي»: لصاحبه وحده، ولا يمسّ ما يراه غيره.
-- target: "msg:<id>" | "rec:<id>" | "frame:<id>" | "activity:<id>"
CREATE TABLE IF NOT EXISTS majlis_hidden (
  user_id    TEXT NOT NULL REFERENCES accounts (user_id) ON DELETE CASCADE,
  target     TEXT NOT NULL,
  hidden_at  INTEGER NOT NULL,
  rev        INTEGER NOT NULL,
  PRIMARY KEY (user_id, target)
);
CREATE INDEX IF NOT EXISTS majlis_hidden_rev ON majlis_hidden (rev);

-- اسم المجلس وصورته: صفّ واحد (id = 'main')، يعدّله المالك من الخادم.
CREATE TABLE IF NOT EXISTS majlis_meta (
  id          TEXT PRIMARY KEY,
  name        TEXT,
  avatar_key  TEXT,
  updated_by  TEXT,
  updated_at  INTEGER NOT NULL,
  rev         INTEGER NOT NULL
);

-- آخر ما قرأه كل عضو في المجلس: عدد غير المقروء، ولا شيء أكثر.
CREATE TABLE IF NOT EXISTS majlis_reads (
  user_id  TEXT PRIMARY KEY REFERENCES accounts (user_id) ON DELETE CASCADE,
  read_at  INTEGER NOT NULL,
  rev      INTEGER NOT NULL
);

-- شارة المالك: يكتبها الخادم وحده من إعداده (VANTARA_OWNERS)، لا عميل.
ALTER TABLE accounts ADD COLUMN badge TEXT;

-- كل سحب يقرأ هذه الجداول بـ rev: فهرس لكلٍّ منها
CREATE INDEX IF NOT EXISTS majlis_meta_rev ON majlis_meta (rev);
CREATE INDEX IF NOT EXISTS majlis_reads_rev ON majlis_reads (rev);

-- === 0032_usage_sections.sql ===
-- وقتك في كل قسم: المانجا تبقى في usage_daily (وقت القارئ كما كان)، وهذا
-- لما سواها — الأنمي من المشغّل، والسينما لاحقًا. «VANTARA» = مجموعها.
CREATE TABLE IF NOT EXISTS usage_sections (
  user_id    TEXT NOT NULL REFERENCES accounts (user_id) ON DELETE CASCADE,
  day        TEXT NOT NULL,
  section    TEXT NOT NULL,
  active_ms  INTEGER NOT NULL DEFAULT 0,
  rev        INTEGER NOT NULL,
  PRIMARY KEY (user_id, day, section)
);

-- === 0033_public_work_views.sql ===
-- سجل المالك خاص؛ هذه نسخة اجتماعية مستقلة يمكن سحبها بالكامل.
CREATE TABLE public_work_views (
  user_id TEXT NOT NULL,
  series_ref TEXT NOT NULL,
  series_title TEXT,
  cover_url TEXT,
  chapter_label TEXT,
  chapter_number REAL,
  viewed_at INTEGER NOT NULL,
  removed INTEGER NOT NULL DEFAULT 0,
  rev INTEGER NOT NULL,
  social_at INTEGER,
  published INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY (user_id, series_ref)
);
CREATE INDEX public_work_views_rev ON public_work_views (rev);
CREATE INDEX public_work_views_social_at ON public_work_views (social_at);

-- النقل القديم يُنفّذه Worker مرة بعد نشره، لأن الهجرات تُطبّق قبله وتبقى توسعية فقط.
CREATE TABLE view_projection_meta (id INTEGER PRIMARY KEY, migrated INTEGER NOT NULL DEFAULT 0);

-- حدث عام بلا عنوان عمل: الجهاز الذي كان قد استلم السجل يمسحه عند إطفاء الخيار.
CREATE TABLE view_privacy (
  user_id TEXT PRIMARY KEY,
  visible INTEGER NOT NULL,
  rev INTEGER NOT NULL
);
CREATE INDEX view_privacy_rev ON view_privacy (rev);

-- === 0034_source_latest.sql ===
-- لقطة أحدث أعمال كل مصدر متاحة للحسابات كلها؛ جهاز واحد يجدّدها والبقية تقرؤها.
CREATE TABLE source_latest (
  source_id TEXT PRIMARY KEY,
  payload TEXT,
  fetched_at INTEGER NOT NULL DEFAULT 0,
  lease_until INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX source_latest_fetched_at ON source_latest (fetched_at);

-- === 0035_d1_read_paths.sql ===
-- Scope frequent per-user deltas before walking global revision history.
CREATE INDEX chapter_marks_user_rev ON chapter_marks (user_id, rev);
CREATE INDEX activity_receipts_user_rev ON activity_receipts (user_id, rev);
CREATE INDEX activity_actor_id ON activity (actor_id, id);
CREATE INDEX progress_user_rev ON progress (user_id, rev);
CREATE INDEX chapter_reads_user_rev ON chapter_reads (user_id, rev);
CREATE INDEX applied_ops_user ON applied_ops (user_id);

-- The translation owner is chosen by page count and earliest translation.
-- Keep that exact rule without regrouping the entire growing page table on
-- every Rafiq/translation availability request. Backfill once at migration.
CREATE TABLE translation_creator_totals (
  created_by TEXT PRIMARY KEY,
  page_count INTEGER NOT NULL,
  first_at INTEGER NOT NULL
);
INSERT INTO translation_creator_totals (created_by, page_count, first_at)
SELECT created_by, COUNT(*), MIN(created_at) FROM translation_pages GROUP BY created_by;
CREATE TRIGGER translation_creator_totals_insert AFTER INSERT ON translation_pages
BEGIN
  INSERT INTO translation_creator_totals (created_by, page_count, first_at)
  VALUES (NEW.created_by, 1, NEW.created_at)
  ON CONFLICT (created_by) DO UPDATE SET
    page_count = page_count + 1,
    first_at = MIN(first_at, excluded.first_at);
END;
CREATE INDEX translation_creator_rank ON translation_creator_totals (page_count DESC, first_at, created_by);

-- === 0036_majlis_message_receipts.sql ===
-- A server-timed read receipt for each member/message. Existing read
-- watermarks remain for unread counts; historical timestamps are not guessed.
CREATE TABLE majlis_message_receipts (
  message_id TEXT NOT NULL REFERENCES majlis_messages (id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES accounts (user_id) ON DELETE CASCADE,
  seen_at INTEGER NOT NULL,
  rev INTEGER NOT NULL,
  PRIMARY KEY (message_id, user_id)
);
CREATE INDEX majlis_message_receipts_rev ON majlis_message_receipts (rev);

-- === 0037_work_insights.sql ===
-- وقت المتابعة يخص صاحبه. لا يدخل جدول الفروقات الاجتماعي ولا جدول الأعمال العام.
CREATE TABLE IF NOT EXISTS work_insights (
  user_id TEXT NOT NULL REFERENCES accounts (user_id) ON DELETE CASCADE,
  series_ref TEXT NOT NULL,
  section TEXT NOT NULL CHECK (section IN ('manga', 'anime', 'cinema')),
  series_title TEXT,
  cover_url TEXT,
  active_ms INTEGER NOT NULL DEFAULT 0 CHECK (active_ms >= 0),
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, series_ref)
);
CREATE INDEX IF NOT EXISTS work_insights_user_time ON work_insights (user_id, active_ms DESC);

-- === 0038_profile_colors.sql ===
-- Optional profile colors: old clients keep their existing profile fields.
ALTER TABLE profiles ADD COLUMN background_color TEXT;
ALTER TABLE profiles ADD COLUMN background_gradient TEXT;
ALTER TABLE profiles ADD COLUMN background_angle INTEGER;
ALTER TABLE profiles ADD COLUMN card_color TEXT;

-- === 0039_cinema_overviews.sql ===
-- قصص أعمال السينما بالعربية: تُترجم مرة واحدة لكل نص وتُخدم للجميع من هنا.
-- ليست بيانات حساب ولا تدخل جداول الفروقات.
CREATE TABLE IF NOT EXISTS cinema_overviews (
  key TEXT PRIMARY KEY,
  source_hash TEXT NOT NULL,
  text_ar TEXT NOT NULL,
  created_by TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS cinema_overviews_by_user ON cinema_overviews (created_by, created_at);

-- === 0040_update_events.sql ===
-- ذاكرة VANTARA للتحديثات: حدث لكل (عمل موحّد + فصل/موسم/حلقة)، والمصادر مجرد
-- مجسّات تُدمج تحته. الوقت يُثبَّت عند أول اكتشاف (أو وقت نشر موثوق) ولا يُعاد ضبطه.
-- بيانات عامة بلا حسابات: لا تدخل جداول الفروقات الشخصية.
CREATE TABLE IF NOT EXISTS update_events (
  id TEXT PRIMARY KEY,
  work TEXT NOT NULL,
  section TEXT NOT NULL CHECK (section IN ('manga', 'anime', 'cinema')),
  kind TEXT NOT NULL CHECK (kind IN ('chapter', 'episode', 'movie')),
  season INTEGER,
  number REAL,
  title TEXT NOT NULL,
  cover TEXT,
  at INTEGER NOT NULL,
  published_at INTEGER,
  first_seen_at INTEGER NOT NULL,
  sources TEXT NOT NULL DEFAULT '[]',
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS update_events_timeline ON update_events (section, at DESC, id DESC);
CREATE INDEX IF NOT EXISTS update_events_work ON update_events (work, at DESC);

-- خط الأساس لكل عمل: أول ما يراه VANTARA يُحفظ «موجودًا» بلا أحداث، وما بعده فقط
-- يصير تحديثًا. `max_season/max_number` أعلى وحدة معروفة (الموسم للمسلسلات فقط).
CREATE TABLE IF NOT EXISTS update_watermarks (
  work TEXT PRIMARY KEY,
  section TEXT NOT NULL CHECK (section IN ('manga', 'anime', 'cinema')),
  max_season INTEGER,
  max_number REAL,
  baseline_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

-- === 0041_collectors.sql ===
-- Scheduled collectors run without a phone session. A lease prevents overlap;
-- successful scan times and failures remain observable independently of the UI.
CREATE TABLE collector_state (
  source TEXT PRIMARY KEY,
  lease_until INTEGER NOT NULL DEFAULT 0,
  last_attempt_at INTEGER NOT NULL DEFAULT 0,
  last_success_at INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  cursor INTEGER NOT NULL DEFAULT 0
);

-- === 0042_account_lifecycle.sql ===
-- دورة حياة الحساب: إضافة حساب من داخل التطبيق، رمز PIN اختياري، وحذف بمهلة تراجع.
--
-- الهوية = user_id وحده (موجود منذ 0001، ثابت ولا يتغير). الاسم والصورة
-- وusername والـPIN كلها قابلة للتغيير ولا تمس الهوية.
--
-- الحذف ثلاث حالات على صف الحساب نفسه:
--   ACTIVE          الحالة العادية.
--   PENDING_DELETE  طُلب الحذف (بعد PIN). لا يُمسح شيء ولا يتحرر username؛
--                   الحساب يختفي من القوائم ولا تُصدر له جلسة. التراجع قبل
--                   purge_after يعيده ACTIVE فورًا، بلا استعادة لأن لا شيء مُسح.
--   DELETED         بعد purge_after فقط: تُمسح بياناته كلها، ويصير username
--                   '~' || user_id فيتحرر الاسم، ويبقى الصف شاهد قبر بنفس الـUUID
--                   ليصل الحذف كل جهاز عبر الفروقات.

-- القيم الثلاث يفرضها كود الـWorker (accounts.ts) لا CHECK: إضافة عمود بقيد
-- جديد ليست توسعة آمنة والـWorker القديم ما زال يخدم أثناء الترحيل.
ALTER TABLE accounts ADD COLUMN lifecycle TEXT NOT NULL DEFAULT 'ACTIVE';
ALTER TABLE accounts ADD COLUMN delete_requested_at INTEGER;
ALTER TABLE accounts ADD COLUMN purge_after INTEGER;
ALTER TABLE accounts ADD COLUMN deleted_at INTEGER;
CREATE INDEX IF NOT EXISTS accounts_pending_purge ON accounts (lifecycle, purge_after);

-- PIN: لا نص صريح أبدًا. HMAC(pepper الخادم، salt + pin)؛ والـpepper سرّ
-- Worker، فتسريب القاعدة وحده لا يكفي لتجربة 10,000 احتمال.
CREATE TABLE IF NOT EXISTS account_pins (
  user_id      TEXT PRIMARY KEY REFERENCES accounts (user_id) ON DELETE CASCADE,
  pin_hash     TEXT NOT NULL,
  salt         TEXT NOT NULL,
  digits       INTEGER NOT NULL CHECK (digits IN (4, 6)),
  failed       INTEGER NOT NULL DEFAULT 0,
  locked_until INTEGER NOT NULL DEFAULT 0,
  updated_at   INTEGER NOT NULL
);

-- إذن PIN لكل جهاز وحساب: بعد إدخال الـPIN الصحيح، الجهاز يجدد جلسته بهذا
-- الإذن بلا إعادة السؤال حتى يُغلق التطبيق (الإذن في ذاكرة العميل لا في تخزينه).
ALTER TABLE trusted_devices ADD COLUMN pin_grant_hash TEXT;

-- === 0043_source_reports.sql ===
-- صحة المصادر كما تراها الأجهزة الحقيقية (APK وPWA)، عدّادات يومية فقط:
-- أي مصدر، أي خطوة، أي نتيجة، وسبب قصير ووقت. لا معرّف مستخدم ولا عمل ولا رابط.
-- بها يُقاس الـAPK على الهواتف فعلًا بدل التخمين من مركز بيانات.
CREATE TABLE source_reports (
  day TEXT NOT NULL,
  platform TEXT NOT NULL,
  app_version TEXT NOT NULL,
  section TEXT NOT NULL,
  source_id TEXT NOT NULL,
  stage TEXT NOT NULL,
  outcome TEXT NOT NULL,
  reason TEXT NOT NULL DEFAULT '',
  count INTEGER NOT NULL DEFAULT 0,
  ms_sum INTEGER NOT NULL DEFAULT 0,
  ms_max INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, platform, app_version, section, source_id, stage, outcome, reason)
);

CREATE INDEX source_reports_day ON source_reports (day);

-- === 0044_translation_memory_order.sql ===
-- A later network reply must not permanently win the glossary within the same chapter.
-- NULL means pre-existing/learned authoritative wording, which model ordering cannot overwrite.
ALTER TABLE translation_terms ADD COLUMN origin_chapter_key TEXT;
ALTER TABLE translation_terms ADD COLUMN origin_page_index INTEGER;
ALTER TABLE translation_characters ADD COLUMN origin_chapter_key TEXT;
ALTER TABLE translation_characters ADD COLUMN origin_page_index INTEGER;

-- === 0045_together_invites.sql ===
-- VANTARA Together: بطاقة الدعوة في المجلس. الغرفة نفسها في Durable Object
-- (حالتها لحظية)، وهنا فقط ما يجب أن يبقى ويصل كل جهاز: من دعا من، إلى ماذا،
-- وبأي نوع (متزامن/منفصل). invitees_json: مصفوفة معرّفات، أو ["*"] للكل.
-- لا يراها إلا المضيف ومن دُعي.
CREATE TABLE IF NOT EXISTS together_invites (
  code          TEXT PRIMARY KEY,
  host_id       TEXT NOT NULL REFERENCES accounts (user_id) ON DELETE CASCADE,
  invitees_json TEXT NOT NULL,
  mode          TEXT NOT NULL CHECK (mode IN ('sync', 'free')),
  kind          TEXT NOT NULL CHECK (kind IN ('anime', 'cinema', 'manga')),
  media_json    TEXT NOT NULL,
  created_at    INTEGER NOT NULL,
  rev           INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS together_invites_rev ON together_invites (rev);

-- === 0046_update_source_baselines.sql ===
-- Listing movement cannot prove publication; remember each reporting source.
CREATE TABLE IF NOT EXISTS update_source_watermarks (
  work TEXT NOT NULL,
  source_id TEXT NOT NULL,
  max_season INTEGER,
  max_number REAL NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (work, source_id)
);
-- Preserve new verified advances larger than the legacy catch-up heuristic.
ALTER TABLE update_events ADD COLUMN observed_advance INTEGER NOT NULL DEFAULT 0;

-- === 0047_source_latest_lease_token.sql ===
-- A lease timestamp is guessable and cannot identify its holder.
ALTER TABLE source_latest ADD COLUMN lease_token TEXT;

-- === 0048_insight_hidden.sql ===
-- أعمال أخفاها صاحبها من إحصائياته نهائيًا: تختفي من القائمة عن الجميع (وعنه)، ووقتها يبقى في المجموع.
CREATE TABLE IF NOT EXISTS insight_hidden (
  user_id TEXT NOT NULL,
  series_ref TEXT NOT NULL,
  hidden_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, series_ref)
);

-- === 0049_removed_works.sql ===
-- «حذف العمل» من التطبيق كله (قرار المالك، 16 نوفمبر 2026): المالك وحده يحذف ويعيد.
-- removed_works: أرشيف المالك (الاسم والغلاف والمفاتيح) — لا يصل غيره أبدًا.
-- removed_work_tokens: بصمات مفاتيح العمل فقط (بلا اسم ولا غلاف) تصل كل جهاز ليخفي العمل
-- من كل القوائم والبحث ويمنع فتحه؛ لا تكشف أي عمل حُذف.
CREATE TABLE IF NOT EXISTS removed_works (
  key         TEXT PRIMARY KEY,
  kind        TEXT NOT NULL CHECK (kind IN ('anime', 'cinema', 'manga')),
  title       TEXT,
  cover       TEXT,
  keys_json   TEXT NOT NULL,
  tokens_json TEXT NOT NULL,
  removed_by  TEXT NOT NULL,
  removed_at  INTEGER NOT NULL,
  active      INTEGER NOT NULL DEFAULT 1,
  rev         INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS removed_works_rev ON removed_works (rev);

CREATE TABLE IF NOT EXISTS removed_work_tokens (
  token     TEXT PRIMARY KEY,
  work_key  TEXT NOT NULL,
  active    INTEGER NOT NULL DEFAULT 1,
  rev       INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS removed_work_tokens_rev ON removed_work_tokens (rev);

-- === 0050_notify_devices.sql ===
-- إشعارات الجوال والتطبيق مغلق: الفحص الدوري في الجهاز لا يملك الجلسة (عمرها 15 دقيقة
-- وتجديدها بمفتاح الجهاز داخل الواجهة)، فيأخذ رمزًا ضيقًا لا يفعل إلا قراءة إشعارات
-- صاحبه غير المعروضة وتعليمها معروضة. يُحفظ HMAC الرمز لا الرمز، ويُلغى بالخروج أو من
-- لوحة المالك أو بحذف الحساب.
CREATE TABLE IF NOT EXISTS notify_devices (
  token_hash  TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES accounts (user_id) ON DELETE CASCADE,
  created_at  INTEGER NOT NULL,
  last_used_at INTEGER
);
CREATE INDEX IF NOT EXISTS notify_devices_user ON notify_devices (user_id, created_at);

-- بيانات الإشعار المنظمة (عدد الرسائل، مدى الفصول، الغلاف) في عمود مستقل، و`body` يبقى جملة
-- مقروءة دائمًا: نسخ Stable القديمة (وويندوز الذي لا يتحدث) تعرض body كما هو، فلا ترى JSON.
ALTER TABLE notifications ADD COLUMN meta TEXT;

-- === 0051_admin_controls.sql ===
-- لوحة المالك (قرار المالك، 16 نوفمبر 2026):
-- إيقاف حساب: لا جلسة جديدة ولا إشعارات جوال حتى يعيده المالك. البيانات باقية.
ALTER TABLE accounts ADD COLUMN suspended_at INTEGER;

-- مفتاح استعادة الـPIN: يولّده المالك لحساب بعينه ولا يرى الـPIN نفسه. يُحفظ HMAC المفتاح فقط،
-- مرة واحدة، 24 ساعة. صاحب الحساب يدخله من جهاز معتمد له بدل الرقم: يُزال الـPIN فيضع رقمًا جديدًا.
CREATE TABLE IF NOT EXISTS pin_reset_keys (
  user_id    TEXT PRIMARY KEY REFERENCES accounts (user_id) ON DELETE CASCADE,
  key_hash   TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  created_by TEXT NOT NULL
);

-- === 0052_playback_positions.sql ===
-- موضع التوقف داخل الحلقة أو الفيلم بين الأجهزة (ANX1). جدول مستقل عن `progress` (تقدم المانجا) بقصد:
--   - قاعدته «الأحدث يفوز» بوقت القياس، لا «الأكبر يفوز» كالمانجا: إعادة المشاهدة من البداية تُحفظ ولا يغلبها
--     موضع قديم أبعد من جهاز آخر.
--   - لا يختلط بإحصائيات المانجا ولا بصندوق «مالك التقدم» (Uchiyomi).
-- `watched_at` وقت القياس على الجهاز (مقيّد بوقت الخادم فلا يأتي من المستقبل)، و`device_id` للتشخيص فقط.
CREATE TABLE IF NOT EXISTS playback_positions (
  user_id     TEXT NOT NULL REFERENCES accounts (user_id) ON DELETE CASCADE,
  media_key   TEXT NOT NULL,
  series_ref  TEXT NOT NULL,
  position_ms INTEGER NOT NULL,
  duration_ms INTEGER NOT NULL,
  watched_at  INTEGER NOT NULL,
  rev         INTEGER NOT NULL,
  PRIMARY KEY (user_id, media_key)
);
CREATE INDEX IF NOT EXISTS playback_positions_rev ON playback_positions (rev);
CREATE INDEX IF NOT EXISTS playback_positions_series ON playback_positions (user_id, series_ref);

-- === 0053_latest_threads.sql ===
-- آخر التحديثات المحلي (خطة 27 نوفمبر، المرحلة 7): الخيطان الرفيعان. الخادم لا يكشف ولا يقرر.
-- 1) نسخة الحساب: ملخص صغير من جهاز صاحبه (أحداث كشفها محليًا + خطوط الأساس)، لصاحبها وحده، يُستعاد في تثبيت جديد.
CREATE TABLE IF NOT EXISTS latest_backups (
  user_id TEXT PRIMARY KEY,
  payload TEXT NOT NULL,
  bytes INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
-- 2) إشارات الأصحاب: ما يكتشفه جهاز يصل لبقية حسابات النسخة فلا يطرق كل جهاز المصادر نفسها. ترحيل مؤقت (30 يومًا)
-- لا نتيجة محفوظة: النتائج على أجهزتهم. بلا روابط، ولا يُعاد المرسل في الرد.
CREATE TABLE IF NOT EXISTS latest_signals (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  sender_id TEXT NOT NULL,
  event_id TEXT NOT NULL,
  work TEXT NOT NULL,
  section TEXT NOT NULL CHECK (section IN ('manga', 'anime', 'cinema')),
  kind TEXT NOT NULL CHECK (kind IN ('chapter', 'episode', 'movie')),
  season INTEGER,
  number REAL,
  title TEXT NOT NULL,
  source_id TEXT NOT NULL,
  at INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  UNIQUE (sender_id, event_id, source_id)
);
CREATE INDEX IF NOT EXISTS latest_signals_created ON latest_signals (created_at);

-- === 0054_latest_backup_events.sql ===
-- نسخة «آخر التحديثات» حدثًا حدثًا (28 نوفمبر): كانت صفًا واحدًا لكل حساب يستبدله كل جهاز (ON CONFLICT … SET payload)
-- فيمحو جهازٌ ما كشفه الآخر، وتُقلَّم بصمت إلى 1500 حدث. الآن صف لكل حدث: الأجهزة تُدمج بالمعرّف ولا يحل أحد محل أحد،
-- والرفع تفاضلي (الجديد فقط). الصف القديم يبقى ويُقرأ مع الأحداث (لا ترحيل يمحو شيئًا).
CREATE TABLE IF NOT EXISTS latest_backup_events (
  user_id TEXT NOT NULL,
  event_id TEXT NOT NULL,
  payload TEXT NOT NULL,
  at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, event_id)
);
CREATE INDEX IF NOT EXISTS latest_backup_events_page ON latest_backup_events (user_id, at, event_id);

-- === 0055_collector_policy.sql ===
-- Shared collector policy, independent of account sync and latest threads.
CREATE TABLE IF NOT EXISTS collector_policy (
  id INTEGER PRIMARY KEY CHECK(id = 1),
  mode TEXT NOT NULL CHECK(mode IN ('hybrid','manga-local','exclusive')),
  updated_at INTEGER NOT NULL
);

-- === 0056_d1_zero_read_optimization.sql ===
-- VANTARA ZERO: eliminate full-table scans on update_events, activity.social_at,
-- and latest_backup_events, and activate manga-local collector policy by default.

-- 1. Precompute timeline visibility on update_events so GET /v1/updates reads
--    only LIMIT+1 indexed rows instead of scanning ~137k rows per request.
ALTER TABLE update_events ADD COLUMN timeline_visible INTEGER NOT NULL DEFAULT 0;

UPDATE update_events
SET timeline_visible = 1
WHERE section <> 'manga'
  AND (kind <> 'movie' OR published_at IS NOT NULL)
  AND (published_at IS NOT NULL OR observed_advance = 1);

UPDATE update_events
SET timeline_visible = 1
WHERE section = 'manga'
  AND (published_at IS NOT NULL OR observed_advance = 1)
  AND EXISTS (
    SELECT 1 FROM json_each(CASE WHEN json_valid(sources) THEN sources ELSE '[]' END) j
    WHERE json_extract(j.value, '$.s') NOT LIKE '%#%'
      AND json_extract(j.value, '$.s') NOT LIKE '%@%'
      AND (instr(json_extract(j.value, '$.s'), '.') = 0 OR json_extract(j.value, '$.s') LIKE '%.extension.ar.%')
  );

UPDATE update_events
SET timeline_visible = 1
WHERE timeline_visible = 0
  AND (kind <> 'movie' OR published_at IS NOT NULL)
  AND published_at IS NULL
  AND observed_advance = 0
  AND (work, first_seen_at) IN (
    SELECT work, first_seen_at
    FROM update_events
    WHERE published_at IS NULL
    GROUP BY work, first_seen_at
    HAVING COUNT(*) <= 3
  )
  AND (
    section <> 'manga'
    OR EXISTS (
      SELECT 1 FROM json_each(CASE WHEN json_valid(sources) THEN sources ELSE '[]' END) j
      WHERE json_extract(j.value, '$.s') NOT LIKE '%#%'
        AND json_extract(j.value, '$.s') NOT LIKE '%@%'
        AND (instr(json_extract(j.value, '$.s'), '.') = 0 OR json_extract(j.value, '$.s') LIKE '%.extension.ar.%')
    )
  );

CREATE INDEX IF NOT EXISTS update_events_visible_timeline
  ON update_events (section, at DESC, id DESC)
  WHERE timeline_visible = 1;

-- Maintain timeline_visible automatically for any insert/update that omits it
-- (including legacy/direct inserts and TeamX source stripping).
CREATE TRIGGER IF NOT EXISTS update_events_visible_after_insert
AFTER INSERT ON update_events
WHEN NEW.timeline_visible = 0
BEGIN
  UPDATE update_events
  SET timeline_visible = CASE
    WHEN (NEW.kind <> 'movie' OR NEW.published_at IS NOT NULL)
      AND (
        NEW.published_at IS NOT NULL
        OR NEW.observed_advance = 1
        OR (SELECT COUNT(*) FROM update_events b WHERE b.work = NEW.work AND b.first_seen_at = NEW.first_seen_at AND b.published_at IS NULL) <= 3
      )
      AND (
        NEW.section <> 'manga'
        OR EXISTS (
          SELECT 1 FROM json_each(CASE WHEN json_valid(NEW.sources) THEN NEW.sources ELSE '[]' END) j
          WHERE json_extract(j.value, '$.s') NOT LIKE '%#%'
            AND json_extract(j.value, '$.s') NOT LIKE '%@%'
            AND (instr(json_extract(j.value, '$.s'), '.') = 0 OR json_extract(j.value, '$.s') LIKE '%.extension.ar.%')
        )
      )
    THEN 1 ELSE 0 END
  WHERE id = NEW.id;

  -- If an undated non-observed_advance burst crosses > 3 rows, hide earlier rows of the same burst.
  UPDATE update_events
  SET timeline_visible = 0
  WHERE NEW.published_at IS NULL
    AND NEW.observed_advance = 0
    AND work = NEW.work
    AND first_seen_at = NEW.first_seen_at
    AND published_at IS NULL
    AND observed_advance = 0
    AND timeline_visible = 1
    AND (SELECT COUNT(*) FROM update_events b WHERE b.work = NEW.work AND b.first_seen_at = NEW.first_seen_at AND b.published_at IS NULL) > 3;
END;

CREATE TRIGGER IF NOT EXISTS update_events_visible_after_update
AFTER UPDATE OF sources, published_at, observed_advance, work ON update_events
BEGIN
  UPDATE update_events
  SET timeline_visible = CASE
    WHEN (NEW.kind <> 'movie' OR NEW.published_at IS NOT NULL)
      AND (
        NEW.published_at IS NOT NULL
        OR NEW.observed_advance = 1
        OR (SELECT COUNT(*) FROM update_events b WHERE b.work = NEW.work AND b.first_seen_at = NEW.first_seen_at AND b.published_at IS NULL) <= 3
      )
      AND (
        NEW.section <> 'manga'
        OR EXISTS (
          SELECT 1 FROM json_each(CASE WHEN json_valid(NEW.sources) THEN NEW.sources ELSE '[]' END) j
          WHERE json_extract(j.value, '$.s') NOT LIKE '%#%'
            AND json_extract(j.value, '$.s') NOT LIKE '%@%'
            AND (instr(json_extract(j.value, '$.s'), '.') = 0 OR json_extract(j.value, '$.s') LIKE '%.extension.ar.%')
        )
      )
    THEN 1 ELSE 0 END
  WHERE id = NEW.id;
END;

-- 2. Partial index for publishDue() so pending social grace checks do not scan
--    the entire activity table on every /v1/sync poll.
CREATE INDEX IF NOT EXISTS activity_social_at_pending
  ON activity (social_at)
  WHERE social_at > 0;

-- 3. Maintained per-user counter for latest_backup_events quota checks so
--    incremental backup uploads read 1 row instead of COUNT(*) over up to 50k rows.
CREATE TABLE IF NOT EXISTS latest_backup_counts (
  user_id TEXT PRIMARY KEY,
  event_count INTEGER NOT NULL DEFAULT 0
);

INSERT OR REPLACE INTO latest_backup_counts (user_id, event_count)
SELECT user_id, COUNT(*) FROM latest_backup_events GROUP BY user_id;

CREATE TRIGGER IF NOT EXISTS latest_backup_counts_insert
AFTER INSERT ON latest_backup_events
BEGIN
  INSERT INTO latest_backup_counts (user_id, event_count)
  VALUES (NEW.user_id, 1)
  ON CONFLICT(user_id) DO UPDATE SET event_count = event_count + 1;
END;

CREATE TRIGGER IF NOT EXISTS latest_backup_counts_delete
AFTER DELETE ON latest_backup_events
BEGIN
  UPDATE latest_backup_counts
  SET event_count = MAX(0, event_count - 1)
  WHERE user_id = OLD.user_id;
  DELETE FROM latest_backup_counts
  WHERE user_id = OLD.user_id AND event_count <= 0;
END;

-- 4. Activate manga-local collector policy by default (preserving exclusive if
--    already chosen by the owner, and preserving all historical update_events).
INSERT INTO collector_policy (id, mode, updated_at)
VALUES (1, 'manga-local', CAST(strftime('%s', 'now') AS INTEGER) * 1000)
ON CONFLICT(id) DO UPDATE SET
  mode = 'manga-local',
  updated_at = excluded.updated_at
WHERE collector_policy.mode = 'hybrid';

-- === 0057_personal_server_residency_and_trust.sql ===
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

-- === 0058_d1_zero_complete_indexes.sql ===
-- VANTARA ZERO: eliminate all remaining full-table scans across sync-worker
-- (handleWeek, handleRatingsAvg, handleUpdatesTwins, pendingDevices,
--  endMemberMembership trust revocation, removed_work_tokens, media delete).
-- Expand-only migration (safe for D1 Time Travel & zero-downtime Rollback).

CREATE INDEX IF NOT EXISTS usage_daily_day_idx
  ON usage_daily (day, user_id);

CREATE INDEX IF NOT EXISTS chapter_reads_last_read_idx
  ON chapter_reads (last_read_at);

CREATE INDEX IF NOT EXISTS ratings_updated_at_idx
  ON ratings (updated_at);

CREATE INDEX IF NOT EXISTS ratings_series_ref_scored_idx
  ON ratings (series_ref)
  WHERE score > 0;

CREATE INDEX IF NOT EXISTS update_watermarks_section_updated_idx
  ON update_watermarks (section, updated_at)
  WHERE max_number >= 5;

CREATE INDEX IF NOT EXISTS device_requests_pending_idx
  ON device_requests (expires_at)
  WHERE approved_at IS NULL AND consumed_at IS NULL;

CREATE INDEX IF NOT EXISTS trust_recovery_owner_active_idx
  ON trust_recovery_codes (owner_user_id)
  WHERE revoked_at IS NULL;

CREATE INDEX IF NOT EXISTS trust_recovery_issuer_active_idx
  ON trust_recovery_codes (issued_by_user_id)
  WHERE revoked_at IS NULL;

CREATE INDEX IF NOT EXISTS removed_work_tokens_work_active_idx
  ON removed_work_tokens (work_key)
  WHERE active = 1;

CREATE INDEX IF NOT EXISTS majlis_messages_media_key_idx
  ON majlis_messages (media_key)
  WHERE media_key IS NOT NULL AND deleted = 0;

CREATE INDEX IF NOT EXISTS notifications_kind_created_idx
  ON notifications (kind, created_at);

-- === 0059_server_migration_url.sql ===
-- VANTARA Safe Server Migration pointer (expansion-only, safe for zero-downtime rollback)
ALTER TABLE server_bootstrap ADD COLUMN migrated_to_url TEXT;

-- === 0060_join_identity.sql ===
-- REBIRTH: الانضمام يُنشئ حساب صاحب الطلب واعتماد جهازه لهذا الحساب وحده.
-- credential_hash: إثبات جهاز صاحب الطلب الأصلي؛ لا يستلم العضوية إلا من يملكه.
ALTER TABLE membership_requests ADD COLUMN credential_hash TEXT;
ALTER TABLE membership_requests ADD COLUMN bio TEXT;
ALTER TABLE membership_requests ADD COLUMN message TEXT;
ALTER TABLE membership_requests ADD COLUMN user_id TEXT;
-- من بدأ الحذف: حذف بدأه المالك لا يتراجع عنه صاحب الحساب وحده.
ALTER TABLE accounts ADD COLUMN delete_requested_by TEXT;

-- === 0061_member_return.sql ===
-- قبول الانضمام يُدخل الجهاز للخادم فقط؛ الحساب ينشئه العضو بنفسه أو يرجع لحسابه القديم.
-- credential_hash: برهان الجهاز المقبول، فلا يُستعمل رمز العضوية المسرّب من جهاز آخر.
-- account_allowance: كم حسابًا جديدًا يحق لهذا القبول إنشاؤه (واحد لكل قبول).
ALTER TABLE server_memberships ADD COLUMN credential_hash TEXT;
ALTER TABLE server_memberships ADD COLUMN account_allowance INTEGER NOT NULL DEFAULT 0;

-- «كنت في هذا الخادم من قبل»: رجوع لحساب بلا كلمة سر ولا PIN يؤكده المالك.
-- حساب عليه رمز لا يمر من هنا أبدًا: صاحبه يثبت نفسه بالرمز عند الدخول.
CREATE TABLE IF NOT EXISTS account_claims (
  claim_id TEXT PRIMARY KEY,
  device_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  credential_hash TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'PENDING',
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  decided_by TEXT,
  decided_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_account_claims_pending ON account_claims (status, expires_at);
CREATE INDEX IF NOT EXISTS idx_account_claims_device ON account_claims (device_id, status);

-- الأرشفة: آخر استعمال للحساب يُقرأ من أجهزته الموثوقة.
CREATE INDEX IF NOT EXISTS idx_trusted_devices_user_used ON trusted_devices (user_id, last_used_at);
ALTER TABLE accounts ADD COLUMN archived_at INTEGER;
ALTER TABLE accounts ADD COLUMN archived_by TEXT;

-- عدّاد التخمين على رمز الاستعادة نفسه، لكل حساب لا لكل جهاز: معرّف الجهاز يأتي من جسم الطلب، فالعدّاد
-- المربوط به (وفي ذاكرة الـisolate) كان يُتجاوز بتغيير المعرّف. بعد خمسة أخطاء يُحرق الرمز المعلّق ويُطلب غيره.
ALTER TABLE trust_recovery_codes ADD COLUMN failed INTEGER NOT NULL DEFAULT 0;

-- حصة يومية لكل عضو على ما يُنشئه في الخط المشترك (/v1/updates/observe): عضو واحد لا يُغرق خط الكل بفصول مزيفة.
CREATE TABLE IF NOT EXISTS member_quota (
  user_id TEXT NOT NULL,
  day     INTEGER NOT NULL,
  kind    TEXT NOT NULL,
  used    INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, day, kind)
);

-- === 0062_server_profile.sql ===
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

-- === 0063_device_label.sql ===
-- «أجهزتي»: نوع كل جهاز موثوق (منصة وقناة) ليعرفه صاحب الحساب في قائمة أجهزته. توسيع فقط: عمود جديد
-- يملؤه إصدار الجلسة، والنسخ القديمة تتجاهله.
ALTER TABLE trusted_devices ADD COLUMN label TEXT;

-- === 0064_security_events.sql ===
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

-- === 0065_signal_sender_device.sql ===
-- آخر التحديثات بين أجهزة الحساب الواحد: الإشارة تحمل الجهاز الذي كشفها، فتصل بقية أجهزة الحساب نفسه ولا ترجع إلى
-- كاشفها. كانت تُستبعد لكل الحساب، فجهاز ثانٍ لصاحب الحساب لا يرى ما كشفه الأول إلا عند التثبيت. توسيع فقط.
ALTER TABLE latest_signals ADD COLUMN sender_device TEXT;

-- === 0066_notify_device_id.sql ===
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

-- === 0067_privacy_policy.sql ===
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

-- === 0068_latest_backup_delta_cursor.sql ===
-- Efficient, server-write-ordered backup delta reads; keep legacy publication-order index.
CREATE INDEX IF NOT EXISTS latest_backup_events_delta ON latest_backup_events (user_id, updated_at, event_id);

-- === 0069_sync_rev_paths.sql ===
-- سحب الفروقات يقرأ الجديد وحده: هذه الجداول كانت تُقرأ بفهرس صاحب الصف فيمرّ كل سحب على تاريخه كله
-- (كل الأعمال المشاهَدة، وكل أيام الاستخدام، وكل الإشعارات) كلما كتب أي حساب شيئًا.
CREATE INDEX IF NOT EXISTS playback_positions_user_rev ON playback_positions (user_id, rev);
CREATE INDEX IF NOT EXISTS usage_daily_user_rev ON usage_daily (user_id, rev);
CREATE INDEX IF NOT EXISTS work_views_user_rev ON work_views (user_id, rev);
CREATE INDEX IF NOT EXISTS notifications_user_rev ON notifications (user_id, rev);
CREATE INDEX IF NOT EXISTS majlis_hidden_user_rev ON majlis_hidden (user_id, rev);

-- === 0070_latest_shared_log.sql ===
-- آخر التحديثات، الخيط الأول: السجل المشترك دائم ولا يكرر الحدث نفسه من المصدر نفسه مهما كشفه من أعضاء.
-- dated: هل وقت الحدث من تاريخ نشر المصدر (1) أم وقت الرصد (0)؛ فارغ لإشارات الإصدارات السابقة. توسيع فقط.
ALTER TABLE latest_signals ADD COLUMN dated INTEGER;
CREATE INDEX IF NOT EXISTS latest_signals_event ON latest_signals (event_id, source_id);

-- === 0071_owner_proof.sql ===
-- حماية ملكية الخادم بكلمة مرور المالك: جهاز كان داخلًا حين وُضعت أول مرة، فتُطلب منه مرة واحدة عند أول فتح للإدارة.
-- NULL: لا شيء يُطلب. كل جهاز قائم قبل هذه الهجرة NULL، فالتحديث لا يسأل أحدًا. توسيع فقط.
ALTER TABLE trusted_devices ADD COLUMN owner_proof_due INTEGER;
-- بصمة شبكة طالب الانضمام: حد للطلبات المعلّقة من شبكة واحدة
ALTER TABLE membership_requests ADD COLUMN source_hash TEXT;

-- === 0072_translation_character.sql ===
-- طابع كل عمل كما تقرؤه Luna من صفحاته الأولى: عالمه ونبرة راويه ومستواه اللغوي. قصير ويدخل سياق كل نداء.
-- pages: كم صفحة بُني عليها ومتى يستحق تحديثًا. توسيع فقط.
CREATE TABLE IF NOT EXISTS translation_profiles (
  series_ref TEXT PRIMARY KEY,
  genre      TEXT,
  notes      TEXT,
  pages      INTEGER NOT NULL DEFAULT 0,
  built_at_pages INTEGER,
  building_at INTEGER,
  updated_at INTEGER NOT NULL
);

-- === 0073_translation_key.sql ===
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

-- === 0074_translation_direction.sql ===
-- المخرج الفني (العقد 6): ألوان شخصيات العمل كما رُسمت، ولحظات كل فصل بميزانية. توسيع فقط.
-- looks: JSON للهويات الثابتة. look_chapter: آخر فصل طُلبت أو قُرئت صفحاته لها. look_idle: فصول متتالية لم تُضف شيئًا.
ALTER TABLE translation_profiles ADD COLUMN looks TEXT;
ALTER TABLE translation_profiles ADD COLUMN look_chapter TEXT;
ALTER TABLE translation_profiles ADD COLUMN look_idle INTEGER NOT NULL DEFAULT 0;
CREATE TABLE IF NOT EXISTS translation_moments (
  series_ref  TEXT NOT NULL,
  chapter_key TEXT NOT NULL,
  page_index  INTEGER NOT NULL,
  fx          INTEGER NOT NULL,
  weight      INTEGER NOT NULL,
  created_at  INTEGER NOT NULL,
  PRIMARY KEY (series_ref, chapter_key, page_index)
);

-- === 0075_translation_presence.sql ===
-- صوت الشخصية الثابت في العمل كله: lord (شرير أو صاحب هيبة) أو inhuman. أول ما يثبت يبقى. توسيع فقط.
ALTER TABLE translation_characters ADD COLUMN presence TEXT;
-- عمل هادئ لا يتغير خطه أصلًا
ALTER TABLE translation_profiles ADD COLUMN quiet INTEGER NOT NULL DEFAULT 0;

-- === 0076_owner_return.sql ===
-- رجوع المالك لخادمه من جهاز جديد بكلمة مروره أو PIN (قرار المالك، 30 ديسمبر 2026)، بلا Cloudflare.
-- الباب يطرقه أي أحد يعرف رابط الخادم، فمحاولاته محدودة بالإجمال لا في الدقيقة: عند بلوغ الحد يُغلق حتى يغيّر المالك
-- رمزه أو يرجع بطريق آخر. عدّاد مستقل: غريب يخمّن هنا لا يقفل PIN المالك على أجهزته. توسيع فقط.
CREATE TABLE IF NOT EXISTS owner_return_guard (
  id     INTEGER PRIMARY KEY CHECK (id = 1),
  failed INTEGER NOT NULL DEFAULT 0
);

-- === 0077_translation_book.sql ===
-- دفتر العمل (العقد 7): قلم مترجمه الخاص، يُبنى تلقائيًا من أول صفحاته ويكبر ولا يتبدل. JSON واحد يقرؤه كل نداء.
-- فيه: مدرسة القلم ويده، أصوات الشخصيات ولوازمها، عبارات العمل الثابتة، نماذج من سطوره، وخط حواره. توسيع فقط.
ALTER TABLE translation_profiles ADD COLUMN book TEXT;

-- === 0078_conversations.sql ===
-- محادثات خاصة ومجموعات، وبداية كل عضو في مجلس الخادم. توسعة فقط: لا صف قائم يُعاد كتابته ولا يُحذف.
--
-- «من يوم انضمامك» رقم لا وقت: `sync_state.rev` يتقدم واحدًا مع كل معاملة، فما كُتب قبل الانضمام أصغر منه دائمًا
-- مهما اختلفت ساعات الخوادم. و`born_rev` رقم الكتابة الأولى لا يتغيّر، بخلاف `rev` الذي يتقدم مع الحذف والتعديل.
--
-- محتوى المحادثات صناديق مشفرة على الأجهزة (apps/web/lib/message-crypto.js): لا نص ولا غلاف ولا اسم عمل هنا.

-- ── مجلس الخادم: الجداول القائمة نفسها ──
-- 0 لكل عضو قائم اليوم: ما وصله يبقى له. والعضو الجديد يأخذ رقم المعاملة التي أنشأت حسابه (accounts.ts).
ALTER TABLE accounts ADD COLUMN room_since_rev INTEGER NOT NULL DEFAULT 0;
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
