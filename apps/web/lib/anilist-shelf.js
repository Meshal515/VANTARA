/**
 * رف ردود AniList على الجهاز: ما وصل مرة يبقى، ويُعرض حين يرفض AniList أو ينقطع الاتصال.
 *
 * AniList يحدّ الطلبات لكل عنوان، وعنوان بيانات الجوال مشترك بين آلاف: يُرفض الطلب قبل أن يطلب صاحبه شيئًا، فكانت
 * الشاشة تقول «تعذّر الجلب» وتصنيفاتها مربعات سوداء (المالك، 31 ديسمبر 2026، على 5G). في IndexedDB: كبير ولا يزاحم الإعدادات.
 */
const STORE = 'answers', KEEP_MS = 30 * 86_400_000;

/** مفتاح قصير لنص الطلب: طوله وبصمتان مستقلتان. */
export function shelfKey(body) {
  let a = 0x811c9dc5, b = 5381;
  for (let i = 0; i < body.length; i += 1) { const c = body.charCodeAt(i); a = Math.imul(a ^ c, 0x01000193) >>> 0; b = (Math.imul(b, 33) + c) >>> 0; }
  return `${body.length}:${a.toString(36)}:${b.toString(36)}`;
}

/** قاعدة لا ترد (يحدث على ويندوز وبعد تحديث WebView): لا يوقف مساعدٌ طلبًا. تُترك دقيقة ثم تُجرَّب من جديد. */
const WAIT_MS = 1500, REST_MS = 60_000;
const inTime = (work) => { let t; return Promise.race([work, new Promise((_, no) => { t = setTimeout(() => no(Object.assign(new Error('shelf_slow'), { slow: true })), WAIT_MS); })]).finally(() => clearTimeout(t)); };

const asked = (r) => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });

/** @param {{ name?: string, max?: number, idb?: IDBFactory|null, now?: () => number }} [o] `max`: كم ردًا يبقى، والأقدم يخرج */
export function createShelf({ name = 'vantara-anilist', max = 260, idb = globalThis.indexedDB ?? null, now = () => Date.now() } = {}) {
  let opening = null, puts = 0, restUntil = 0;
  const failed = (e) => { if (e?.slow) { restUntil = now() + REST_MS; opening = null; } };
  const open = () => {
    opening ??= (async () => {
      const r = idb.open(name, 1);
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
    let extra = await asked(store.count()) - max;
    if (extra <= 0) return;
    const cursor = store.index('at').openCursor();
    cursor.onsuccess = () => { const c = cursor.result; if (!c || extra <= 0) return; c.delete(); extra -= 1; c.continue(); };
  }
  return {
    /** بلا IndexedDB لا رف: الطلب يمر كما كان. */
    open: Boolean(idb),
    async get(body) {
      if (now() < restUntil) return null;
      try {
        const got = await inTime((async () => asked((await open()).transaction(STORE).objectStore(STORE).get(shelfKey(body))))());
        return got && now() - got.at < KEEP_MS ? got : null;
      } catch (e) { failed(e); return null; }
    },
    async put(body, text) {
      if (!idb || text.length > 900_000 || now() < restUntil) return false;
      try {
        const base = await inTime(open());
        await inTime(asked(base.transaction(STORE, 'readwrite').objectStore(STORE).put({ key: shelfKey(body), at: now(), text })));
        puts += 1;
        if (puts % 20 === 1) await trim(base);
        return true;
      } catch (e) { failed(e); return false; /* الرف مساعد: بلا مساحة يبقى الطلب كما كان */ }
    },
  };
}
