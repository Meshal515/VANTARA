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
