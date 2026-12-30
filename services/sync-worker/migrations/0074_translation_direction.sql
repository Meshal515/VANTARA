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
