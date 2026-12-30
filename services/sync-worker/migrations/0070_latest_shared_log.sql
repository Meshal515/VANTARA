-- آخر التحديثات، الخيط الأول: السجل المشترك دائم ولا يكرر الحدث نفسه من المصدر نفسه مهما كشفه من أعضاء.
-- dated: هل وقت الحدث من تاريخ نشر المصدر (1) أم وقت الرصد (0)؛ فارغ لإشارات الإصدارات السابقة. توسيع فقط.
ALTER TABLE latest_signals ADD COLUMN dated INTEGER;
CREATE INDEX IF NOT EXISTS latest_signals_event ON latest_signals (event_id, source_id);
