/**
 * الذاكرات الكبيرة في IndexedDB، بواجهة localStorage المتزامنة نفسها.
 *
 * بلاغ المالك (31 ديسمبر 2026): «ذاكرة التطبيق الصغيرة ممتلئة». localStorage نحو خمسة ملايين حرف لكل شيء، وما يتعلّمه التطبيق عن
 * الأعمال (نسخ كل عمل فُتح، وأسماؤها، وأغلفتها) محدود بالعدد لا بالحجم فيملؤه، وعندها لا يُحفظ إعداد ولا بحث. هنا:
 *
 *   - تُقرأ كلها مرة قبل الواجهة (انتظار عند التحميل)، فتبقى القراءة متزامنة كما كانت.
 *   - الكتابة إلى الذاكرة فورًا وإلى القاعدة بعدها، مجموعة.
 *   - ما كان في localStorage يُنسخ، ويُقرأ من القاعدة للتأكد، ثم يُمسح منه. وإن وُجد في المكانين (إصدار أقدم كتب بعد النقل) يُدمج.
 *   - بلا IndexedDB، أو قاعدة لا تفتح: localStorage كما كان.
 *
 * سجل الدمج والهوية والفصل (تربط علاماتك ومواضعك بالعمل) لا يُنقل: صغير، ويقرؤه إصدار أقدم إن رُجع إليه.
 */
export const ROOMY_KEYS = Object.freeze([
  'vantara.v35.works', 'vantara.art.v1', 'vantara.manga.aliases.v1', 'vantara.manga.twins.v1', 'vantara.manga.officialIds.v1', 'vantara.manga.ambiguousNames.v1', 'vantara.logos.v1', 'vantara.discover.feed.v1', 'vantara.discover.related.v1',
]);
const DB = 'vantara-roomy', STORE = 'values';
const small = () => { try { return globalThis.localStorage ?? null; } catch { return null; } };
const plain = (v) => v && typeof v === 'object' && !Array.isArray(v);
const parse = (text) => { try { return JSON.parse(text); } catch { return undefined; } };

/** قيمتان للمفتاح نفسه: خريطتان تُجمعان والأحدث (الصغيرة) تغلب؛ وما لا يُقرأ لا يمحو ما يُقرأ. */
export function joined(big, recent) {
  if (big == null) return recent;
  if (recent == null) return big;
  const a = parse(big), b = parse(recent);
  if (!plain(b)) return big;
  return plain(a) ? JSON.stringify({ ...a, ...b }) : recent;
}

const asked = (request) => new Promise((ok, no) => { request.onsuccess = () => ok(request.result); request.onerror = () => no(request.error); });
const settled = (tx) => new Promise((ok, no) => { tx.oncomplete = () => ok(); tx.onabort = tx.onerror = () => no(tx.error ?? new Error('aborted')); });
async function open(idb) {
  const request = idb.open(DB, 1);
  request.onupgradeneeded = () => { request.result.createObjectStore(STORE); };
  return asked(request);
}
async function readAll(base, keys) {
  const store = base.transaction(STORE).objectStore(STORE);
  return new Map(await Promise.all(keys.map(async (k) => { const v = await asked(store.get(k)); return [k, typeof v === 'string' ? v : null]; })));
}
async function writeAll(base, entries) {
  const tx = base.transaction(STORE, 'readwrite'), store = tx.objectStore(STORE);
  for (const [k, v] of entries) if (v == null) store.delete(k); else store.put(v, k);
  await settled(tx);
}

/** @param {{ idb?: IDBFactory|null, keys?: readonly string[], waitMs?: number, delayMs?: number }} [o] @returns مخزن بواجهة localStorage، أو null إن لم تفتح القاعدة */
export async function openRoomy({ idb = globalThis.indexedDB ?? null, keys = ROOMY_KEYS, waitMs = 2500, delayMs = 250 } = {}) {
  if (!idb) return null;
  let timer = null;
  const late = new Promise((ok) => { timer = setTimeout(() => ok(null), waitMs); });
  const ready = (async () => {
    const base = await open(idb);
    base.onversionchange = () => base.close();
    return { base, saved: await readAll(base, keys) };
  })().catch(() => null);
  const opened = await Promise.race([ready, late]);
  clearTimeout(timer);
  if (!opened) return null;
  const { base, saved } = opened;
  const memory = new Map(), waiting = new Map();
  const mine = new Set(keys);
  let turn = null, line = Promise.resolve();

  /** يكتب ما ينتظر. فشل القاعدة: يعود إلى localStorage إن وسعه، وإلا يُعلن كما كان. */
  const flush = () => {
    clearTimeout(turn); turn = null;
    if (!waiting.size) return line;
    const batch = new Map(waiting);
    waiting.clear();
    line = line.then(() => writeAll(base, batch)).catch(() => {
      for (const [k, v] of batch) {
        if (waiting.has(k) || v == null) continue;
        try { small()?.setItem(k, v); } catch { try { globalThis.dispatchEvent?.(new CustomEvent('vantara:storage-full', { detail: { key: k } })); } catch { /* بيئة بلا أحداث */ } }
      }
    });
    return line;
  };
  const later = () => { turn ??= setTimeout(flush, delayMs); };

  // النقل: نسخ، ثم قراءة للتأكد، ثم مسح من الصغير. لا يؤخر الواجهة: القيم في الذاكرة من الآن
  const moving = [];
  for (const key of keys) {
    let recent = null;
    try { recent = small()?.getItem(key) ?? null; } catch { /* محجوب */ }
    const value = joined(saved.get(key), recent);
    if (value != null) memory.set(key, value);
    if (recent != null) moving.push([key, recent, value]);
  }
  const moved = !moving.length ? Promise.resolve(0) : (line = line.then(async () => {
    await writeAll(base, moving.map(([k, , v]) => [k, v]));
    const back = await readAll(base, moving.map(([k]) => k));
    let freed = 0;
    for (const [key, recent, value] of moving) {
      if (back.get(key) !== value) continue;
      try { if (small()?.getItem(key) === recent) { small().removeItem(key); freed += (key.length + recent.length) * 2; } } catch { /* يبقى؛ يُدمج في الفتح القادم */ }
    }
    return freed;
  }).catch(() => 0));

  const hide = () => { if (globalThis.document?.visibilityState === 'hidden') void flush(); };
  globalThis.document?.addEventListener?.('visibilitychange', hide);
  globalThis.addEventListener?.('pagehide', flush);
  return {
    holds: (key) => mine.has(key),
    getItem: (key) => (mine.has(key) ? memory.get(key) ?? null : small()?.getItem(key) ?? null),
    setItem(key, value) { if (!mine.has(key)) { small()?.setItem(key, value); return; } memory.set(key, String(value)); waiting.set(key, String(value)); later(); },
    removeItem(key) { if (!mine.has(key)) { small()?.removeItem(key); return; } memory.delete(key); waiting.set(key, null); later(); },
    flush, moved,
  };
}

const roomy = await openRoomy();
/** المخزن الذي يحمل هذا المفتاح الآن: الكبير، أو localStorage الحالي. */
export const storageFor = (key) => (roomy?.holds(key) ? roomy : small());
/** البايتات التي رجعت إلى localStorage بالنقل في هذا الفتح (للفحص). */
export const roomyMoved = () => roomy?.moved ?? Promise.resolve(0);
