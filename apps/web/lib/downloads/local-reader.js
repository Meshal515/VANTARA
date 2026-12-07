/**
 * قارئ المانجا على ما في الجهاز: نفس واجهة محرك المصادر (`pages`, `pageImage`) لكن من مخزن
 * التنزيلات، فيفتح القارئ نفسه بلا شبكة ولا مصدر. صفوف الفصول تحمل كائن الفصل الأصلي ورقمه،
 * فالتقدّم يُحفظ بمفتاح الفصل نفسه ويُكمل عبر الأجهزة كأي قراءة.
 */

export const LOCAL_PREFIX = 'local:';

/**
 * [isFiller]: قاعدة «مصدر تكملة إنجليزي» نفسها في صفحة العمل (works.js). الصف يحمل لغة مصدره الأصلي، فالقارئ يعرض زر
 * الترجمة ويترجم الفصل المنزّل كما لو فُتح من المصدر (MG5). كان الصف بلا لغة فلا ترجمة أبدًا.
 */
export function localRows(items, { isFiller } = {}) {
  // الأحدث أولًا كفصول المصادر: صفحة العمل و«ابدأ القراءة» (startChapter) تفترضان هذا الترتيب، وترتيب
  // التنزيل (1، 2، 3، 5، 6، 4، 7) كان يبدأ القراءة من آخر فصل
  const numOf = (x) => {
    if (x === null || x === undefined || x === '') return -Infinity;
    const n = Number(x);
    return Number.isFinite(n) ? n : -Infinity;
  };
  const ordered = [...items].sort((a, b) => numOf(b.unit?.number) - numOf(a.unit?.number));
  return ordered.map((item) => ({
    sourceId: `${LOCAL_PREFIX}${item.id}`,
    chapter: { ...(item.request?.chapter ?? {}), url: item.request?.chapter?.url ?? item.unit.key },
    number: item.unit.number,
    label: item.unit.title ?? null,
    lang: item.request?.lang ?? (typeof isFiller === 'function' ? (isFiller(item.request?.sourceId) ? 'en' : 'ar') : undefined),
    local: true,
  }));
}

export function createLocalMangaEngine(store, items) {
  const byId = new Map(items.map((i) => [i.id, i]));
  const urls = new Map();
  const itemOf = (sourceId) => byId.get(String(sourceId).slice(LOCAL_PREFIX.length));
  return {
    local: true,
    async pages(sourceId) {
      const item = itemOf(sourceId);
      if (!item) throw new Error('الفصل لم يعد على الجهاز');
      const total = Number(item.pagesTotal ?? item.pages ?? 0);
      return Array.from({ length: total }, (_, index) => ({ index, itemId: item.id }));
    },
    async pageImage(_sourceId, page) {
      const key = `${page.itemId}#${page.index}`;
      if (urls.has(key)) return { src: urls.get(key) };
      const stored = await store.getPage(page.itemId, page.index);
      if (!stored?.data) throw new Error('صفحة غير محفوظة');
      const src = URL.createObjectURL(new Blob([stored.data], { type: stored.type }));
      urls.set(key, src);
      return { src };
    },
    release() {
      for (const u of urls.values()) URL.revokeObjectURL(u);
      urls.clear();
    },
  };
}
