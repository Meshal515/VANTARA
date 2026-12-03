-- REBIRTH: الانضمام يُنشئ حساب صاحب الطلب واعتماد جهازه لهذا الحساب وحده.
-- credential_hash: إثبات جهاز صاحب الطلب الأصلي؛ لا يستلم العضوية إلا من يملكه.
ALTER TABLE membership_requests ADD COLUMN credential_hash TEXT;
ALTER TABLE membership_requests ADD COLUMN bio TEXT;
ALTER TABLE membership_requests ADD COLUMN message TEXT;
ALTER TABLE membership_requests ADD COLUMN user_id TEXT;
-- من بدأ الحذف: حذف بدأه المالك لا يتراجع عنه صاحب الحساب وحده.
ALTER TABLE accounts ADD COLUMN delete_requested_by TEXT;
