-- حماية ملكية الخادم بكلمة مرور المالك: متى أثبت هذا الجهاز كلمة المرور (يُسأل عنها مرة واحدة). بلا كلمة مرور لا يُقرأ.
-- كل جهاز داخل الآن على حساب بكلمة مرور أثبتها أو وضعها (وضعها كان يُخرج غيره)، فلا يُسأل ثانية. توسيع فقط.
ALTER TABLE trusted_devices ADD COLUMN owner_proven_at INTEGER;
UPDATE trusted_devices SET owner_proven_at = created_at
 WHERE revoked_at IS NULL AND user_id IN (SELECT user_id FROM account_passwords);
-- بصمة شبكة طالب الانضمام: حد للطلبات المعلّقة من شبكة واحدة
ALTER TABLE membership_requests ADD COLUMN source_hash TEXT;
