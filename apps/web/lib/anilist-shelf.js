/**
 * رف ردود AniList على الجهاز: ما وصل مرة يبقى، ويُعرض حين يرفض AniList أو ينقطع الاتصال.
 *
 * AniList يحدّ الطلبات لكل عنوان، وعنوان بيانات الجوال مشترك بين آلاف: يُرفض الطلب قبل أن يطلب صاحبه شيئًا، فكانت
 * الشاشة تقول «تعذّر الجلب» وتصنيفاتها مربعات سوداء (المالك، 31 ديسمبر 2026، على 5G). في IndexedDB: كبير ولا يزاحم الإعدادات.
 */
const DB = 'vantara-anilist', STORE = 'answers', MAX = 260, KEEP_MS = 30 * 86_400_000;

/** مفتاح قصير لنص الطلب: طوله وبصمتان مستقلتان. */
export function shelfKey(body) {
  let a = 0x811c9dc5, b = 5381;
  for (let i = 0; i < body.length; i += 1) { const c = body.charCodeAt(i); a = Math.imul(a ^ c, 0x01000193) >>> 0; b = (Math.imul(b, 33) + c) >>> 0; }
  return `${body.length}:${a.toString(36)}:${b.toString(36)}`;
}

const asked = (r) => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });

export function createShelf({ idb = globalThis.indexedDB ?? null, now = () => Date.now() } = {}) {
  let opening = null, puts = 0;
  const open = () => {
    opening ??= (async () => {
      const r = idb.open(DB, 1);
      r.onupgradeneeded = () => { r.result.createObjectStore(STORE, { keyPath: 'key' }).createIndex('at', 'at'); };
      const base = await asked(r);
      base.onversionchange = () => { base.close(); opening = null; };
      return base;
    })().catch((e) => { opening = null; throw e; });
    return opening;
  };
  /** الأقدم يخرج أولًا. مرة كل عشرين حفظًا: لا قراءة للرف كله مع كل رد. */
  async function trim(base) {
    const store = base.transaction(STORE, 'readwrite').objectStore(STORE);
    let extra = await asked(store.count()) - MAX;
    if (extra <= 0) return;
    const cursor = store.index('at').openCursor();
    cursor.onsuccess = () => { const c = cursor.result; if (!c || extra <= 0) return; c.delete(); extra -= 1; c.continue(); };
  }
  return {
    /** بلا IndexedDB لا رف: الطلب يمر كما كان. */
    open: Boolean(idb),
    async get(body) {
      try {
        const got = await asked((await open()).transaction(STORE).objectStore(STORE).get(shelfKey(body)));
        return got && now() - got.at < KEEP_MS ? got : null;
      } catch { return null; }
    },
    async put(body, text) {
      if (!idb || text.length > 600_000) return;
      try {
        const base = await open();
        await asked(base.transaction(STORE, 'readwrite').objectStore(STORE).put({ key: shelfKey(body), at: now(), text }));
        puts += 1;
        if (puts % 20 === 1) await trim(base);
      } catch { /* الرف مساعد: بلا مساحة يبقى الطلب كما كان */ }
    },
  };
}
