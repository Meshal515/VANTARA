-- حماية ملكية الخادم بكلمة مرور المالك: جهاز كان داخلًا حين وُضعت أول مرة، فتُطلب منه مرة واحدة عند أول فتح للإدارة.
-- NULL: لا شيء يُطلب. كل جهاز قائم قبل هذه الهجرة NULL، فالتحديث لا يسأل أحدًا. توسيع فقط.
ALTER TABLE trusted_devices ADD COLUMN owner_proof_due INTEGER;
-- بصمة شبكة طالب الانضمام: حد للطلبات المعلّقة من شبكة واحدة
ALTER TABLE membership_requests ADD COLUMN source_hash TEXT;
