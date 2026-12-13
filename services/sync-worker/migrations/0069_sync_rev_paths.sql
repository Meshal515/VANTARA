-- سحب الفروقات يقرأ الجديد وحده: هذه الجداول كانت تُقرأ بفهرس صاحب الصف فيمرّ كل سحب على تاريخه كله
-- (كل الأعمال المشاهَدة، وكل أيام الاستخدام، وكل الإشعارات) كلما كتب أي حساب شيئًا.
CREATE INDEX IF NOT EXISTS playback_positions_user_rev ON playback_positions (user_id, rev);
CREATE INDEX IF NOT EXISTS usage_daily_user_rev ON usage_daily (user_id, rev);
CREATE INDEX IF NOT EXISTS work_views_user_rev ON work_views (user_id, rev);
CREATE INDEX IF NOT EXISTS notifications_user_rev ON notifications (user_id, rev);
CREATE INDEX IF NOT EXISTS majlis_hidden_user_rev ON majlis_hidden (user_id, rev);
