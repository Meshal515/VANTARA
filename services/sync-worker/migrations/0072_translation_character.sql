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
