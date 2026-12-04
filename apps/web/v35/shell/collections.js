// Extracted from shell.js (mountV35) by tools/agent/module-split.mjs factory.
// Closure inputs: stable = destructured once; live = read through ctx getters so reassignments stay visible.

export function createCollections(ctx) {

  // ───────────────────────── المجموعات والاستكشاف والبحث ─────────────────────────

  const COLLECTIONS = {
    trending: { title: 'الأكثر شهرة عالميًا', kind: 'globalPopular' },
    // «آخر التحديثات» صار ذاكرة VANTARA (openUpdates)، و«في المصادر الآن» قائمة المصادر اللحظية
    sourcesNow: { title: 'في المصادر الآن', kind: 'latestListing' },
    catalogue: { title: 'كل الأعمال', kind: 'catalogue' },
  };

  return { COLLECTIONS };
}
