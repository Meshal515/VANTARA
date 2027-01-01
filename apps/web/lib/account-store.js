/** Account recovery copies never share localStorage's small string quota.
 * Each IndexedDB record commits the mirror AND its cursor in one transaction.
 * Android also keeps an AtomicFile copy outside WebView storage. Neither copy
 * is deleted when the other fails, and records are always scoped to an account.
 */
import { jsonParts } from './json-parts.js';

// Capacitor 6 receives every JS→native call through WebMessageListener, which parses the whole
// message (JSONTokener) on Android's main thread — the thread that drives WebView touch and fling.
// A full account mirror is large, so writing it there mid-scroll stopped the reader for 150–250ms
// (Debug APK stall report). When IndexedDB already committed the record, the Android copy waits for
// a calm moment (see checkCalm), latest record per account+kind only, retried NATIVE_ATTEMPTS
// times if the bridge write fails, and at once when the app is hidden. Without IndexedDB the
// Android file is the only copy and is written immediately, as before.
//
// تأجيلها لم يكن علاجها: الوقفة نفسها كانت تقع بعد 1.5 ث من آخر لمسة، أي وهو يقرأ أو مع سحبته التالية، وعند فتح المشغّل. فالنسخة تعبر
// الآن أجزاء صغيرة (json-parts.js)، كل جزء أقل من إطار، وتقف بين جزأين ما دام إصبعه على الشاشة. وعند فتح التطبيق لا تُقرأ كاملة إلا
// إن كانت أحدث مما في قاعدة المتصفح: `peek` يسأل عن وقتها وحده.
const NATIVE_CALM_MS = 1_500;
const NATIVE_MAX_DEFER_MS = 60_000;
const NATIVE_OVERDUE_CALM_MS = 300;
const NATIVE_ATTEMPTS = 3;
/** هدوء يكفي بين جزأين من النسخة. */
const PART_CALM_MS = 300;
const INTERACTIONS = ['scroll', 'touchstart', 'touchmove', 'wheel', 'pointerdown'];

/** قاعدة المتصفح قد تعلق بلا رد ولا خطأ (ويندوز): بعد هذا تُعد فاشلة ويكمل التطبيق، وتُفتح من جديد في المحاولة التالية. */
const DB_WAIT_MS = 4_000;
const FAILED = Symbol('read-failed');

export function createAccountStore({ page = globalThis.document, waitMs = DB_WAIT_MS } = {}) {
  let opening = null;
  const within = (work, late) => { let timer; return Promise.race([work, new Promise((resolve) => { timer = setTimeout(() => resolve(late()), waitMs); })]).finally(() => clearTimeout(timer)); };
  /** القاعدة، أو `null` إن لم يكن في الجهاز IndexedDB أصلًا، أو `FAILED` إن لم تُفتح الآن. */
  const database = () => {
    if (!globalThis.indexedDB) return Promise.resolve(null);
    if (opening) return opening;
    const job = within(new Promise((resolve) => {
      try {
        const request = indexedDB.open('vantara-account-recovery', 1);
        request.onupgradeneeded = () => {
          request.result.createObjectStore('snapshot');
          request.result.createObjectStore('queue');
        };
        request.onsuccess = () => { const db = request.result; db.onclose = () => { if (opening === job) opening = null; }; resolve(db); };
        request.onerror = request.onblocked = () => resolve(FAILED);
      } catch { resolve(FAILED); }
    }), () => FAILED).then((db) => { if (db === FAILED && opening === job) opening = null; return db; });
    opening = job;
    return job;
  };
  /** قراءة: الصف، أو `null` إن لم يوجد، أو `FAILED`. كتابة: `true` أو `null`. */
  async function idb(kind, userId, value) {
    const reading = value === undefined, db = await database();
    if (!db || db === FAILED) return db === FAILED && reading ? FAILED : null;
    const lost = reading ? FAILED : null;
    return within(new Promise((resolve) => {
      try {
        const transaction = db.transaction(kind, reading ? 'readonly' : 'readwrite');
        const store = transaction.objectStore(kind);
        const request = reading ? store.get(userId) : store.put(value, userId);
        transaction.oncomplete = () => resolve(reading ? request.result ?? null : true);
        transaction.onerror = transaction.onabort = () => resolve(lost);
      } catch { resolve(lost); }
    }), () => { opening = null; return lost; });
  }
  /**
   * نسخ لم تُقرأ (القاعدة فشلت ولا نسخة أندرويد): ما في الذاكرة ليس مكتبة الشخص، وقد يكون فارغًا. كانت أول إضافة بعدها تكتبه
   * فوق المكتبة الكاملة (القراءة سطرًا سطرًا، 31 ديسمبر 2026). لا يُكتب فوقها حتى يُعرف ما فيها.
   */
  const unread = new Set();
  const plugin = () => globalThis.Capacitor?.Plugins?.AccountBackup;
  async function native(kind, userId, value, { wanted = () => true, calmly = false } = {}) {
    const backup = plugin();
    if (!backup) return null;
    try {
      if (value === undefined) {
        const result = await backup.read({ userId, kind });
        const parsed = result?.value ? JSON.parse(result.value) : null;
        return parsed?.userId === userId ? parsed : null;
      }
      if (typeof backup.writePart !== 'function') await backup.write({ userId, kind, value: JSON.stringify(value) });
      else if (!await writeParts(backup, kind, userId, value, wanted, calmly)) return null;
      return true;
    } catch { return value === undefined ? FAILED : null; }
  }
  let copying = Promise.resolve(), copies = 0, urgent = 0;
  /** واحدة بعد واحدة: نسخة أحدث تنتظر الجزء الجاري وحده، فما لم تعد مطلوبة تقف عنده ولا يُبدَّل الملف السابق إلا بنسخة كاملة. */
  function writeParts(backup, kind, userId, value, wanted, calmly) {
    // القاعدة فشلت وهذه النسخة الوحيدة: لا تنتظر نسخة هادئة واقفة حتى يرفع إصبعه
    if (!calmly) urgent += 1;
    const job = copying.then(async () => {
      const id = `${Date.now().toString(36)}-${++copies}`;
      const parts = jsonParts(value);
      for (let index = 0, now = parts.next(), next; !now.done; index += 1, now = next) {
        if (!wanted()) return false;
        while (calmly && !urgent && page?.visibilityState !== 'hidden' && !disposed && (touching || Date.now() - lastInteraction < PART_CALM_MS)) await new Promise((resolve) => { setTimeout(resolve, PART_CALM_MS); });
        next = parts.next();
        await backup.writePart({ userId, kind, id, index, text: now.value, ...(next.done && { last: true, savedAt: value?.savedAt ?? 0 }) });
      }
      return true;
    }).finally(() => { if (!calmly) urgent -= 1; });
    copying = job.catch(() => false);
    return job;
  }
  /** وقت نسخة أندرويد دون قراءتها: `{ exists, savedAt }`، أو `null` إن لم يُعرف فتُقرأ كاملة. */
  async function peek(kind, userId) {
    const backup = plugin();
    if (typeof backup?.peek !== 'function') return null;
    try { const seen = await backup.peek({ userId, kind }); return typeof seen?.exists === 'boolean' ? seen : null; } catch { return null; }
  }
  let lastInteraction = 0;
  let touching = false;
  let sequence = 0;
  const deferred = new Map();
  // Highest record per key handed to the bridge: an older record is never sent after a newer one.
  const sent = new Map();
  let calmTimer = null;
  async function sendNative(key, entry) {
    const previous = sent.get(key) ?? 0;
    if (previous >= entry.seq) return true;
    sent.set(key, entry.seq);
    const saved = await native(entry.kind, entry.userId, entry.record, { wanted: () => sent.get(key) === entry.seq, calmly: entry.calmly });
    if (saved || sent.get(key) !== entry.seq) return saved;
    // Failed and nothing newer was sent: the record stays owed, retried at a later calm moment.
    sent.set(key, previous);
    if (entry.attempts + 1 < NATIVE_ATTEMPTS && !(deferred.get(key)?.seq > entry.seq)) {
      deferred.set(key, { ...entry, attempts: entry.attempts + 1 });
      scheduleCalm();
    }
    return saved;
  }
  const sendDeferred = (key) => {
    const entry = deferred.get(key);
    if (!entry) return;
    deferred.delete(key);
    void sendNative(key, entry);
  };
  const flushDeferred = () => {
    clearTimeout(calmTimer);
    calmTimer = null;
    for (const key of [...deferred.keys()]) sendDeferred(key);
  };
  // Calm = no scroll or touch event for NATIVE_CALM_MS and no finger down. A record owed longer
  // than NATIVE_MAX_DEFER_MS only needs a short pause (fling finished), never a write mid-scroll.
  const needsQuiet = (entry, now) => now - entry.since >= NATIVE_MAX_DEFER_MS ? NATIVE_OVERDUE_CALM_MS : NATIVE_CALM_MS;
  function checkCalm() {
    calmTimer = null;
    const now = Date.now();
    const quietFor = now - lastInteraction;
    if (!touching) for (const [key, entry] of [...deferred]) if (quietFor >= needsQuiet(entry, now)) sendDeferred(key);
    scheduleCalm();
  }
  function scheduleCalm() {
    if (calmTimer || !deferred.size) return;
    const now = Date.now();
    const quiet = Math.min(...[...deferred.values()].map((entry) => needsQuiet(entry, now)));
    calmTimer = setTimeout(checkCalm, Math.max(100, quiet - (now - lastInteraction)));
  }
  const listening = [];
  const listen = (target, type, handler, options) => {
    target?.addEventListener?.(type, handler, options);
    listening.push(() => target?.removeEventListener?.(type, handler, options));
  };
  let disposed = false;
  /** العميل استُبدل (تبديل حساب أو خادم): ما بقي لنسخة أندرويد يُكتب الآن، ولا تبقى مستمعات على الصفحة. */
  function dispose() {
    flushDeferred();
    disposed = true;
    for (const off of listening.splice(0)) off();
  }
  if (page?.addEventListener) {
    const interacted = () => { lastInteraction = Date.now(); };
    const options = { capture: true, passive: true };
    for (const type of INTERACTIONS) listen(page, type, interacted, options);
    listen(page, 'touchstart', () => { touching = true; }, options);
    for (const type of ['touchend', 'touchcancel']) listen(page, type, () => { touching = false; interacted(); }, options);
    listen(page, 'visibilitychange', () => { if (page.visibilityState === 'hidden') flushDeferred(); });
    listen(globalThis, 'pagehide', flushDeferred);
  }
  async function read(kind, userId) {
    if (!userId) return null;
    // A record still owed to the Android file is already in memory: use it, do not send it now.
    const owed = deferred.get(`${kind}\n${userId}`)?.record ?? null;
    const [primary, seen] = await Promise.all([idb(kind, userId), peek(kind, userId)]);
    // القاعدة أجابت بسجل هذا الحساب، ونسخة أندرويد ليست أحدث منه: لا تعبر الجسر. كانت كل فتحة تقرؤها كاملة ثم ترميها
    const enough = seen && (!seen.exists || (seen.savedAt > 0 && primary?.userId === userId && seen.savedAt <= (primary.savedAt ?? 0)));
    const backup = enough ? null : await native(kind, userId);
    // نسخة أندرويد تُكتب مع كل نسخة في القاعدة: إن أجابت «لا شيء» فلا مكتبة يُخشى عليها، وتبقى هي المخزن حين تتعطل القاعدة
    if (primary === FAILED && !owed && (!plugin() || backup === FAILED)) unread.add(`${kind}\n${userId}`); else unread.delete(`${kind}\n${userId}`);
    // The most recently committed copy wins; failed writes leave older copies.
    return [primary, backup, owed].filter((row) => row?.userId === userId)
      .sort((a, b) => (b.savedAt ?? 0) - (a.savedAt ?? 0))[0] ?? null;
  }
  async function write(kind, userId, value) {
    if (!userId) return false;
    const record = { ...value, userId, savedAt: Date.now() };
    const key = `${kind}\n${userId}`;
    if (unread.has(key)) {
      // القاعدة عادت: إن لم يكن فيها شيء فالكتابة آمنة. وإن كان، يبقى كما هو وتبقى الإضافات في الطابور حتى تُقرأ عند الفتح القادم
      const there = await idb(kind, userId);
      if (there !== null) return false;
      unread.delete(key);
    }
    const seq = ++sequence;
    if (!plugin()) return Boolean(await idb(kind, userId, record));
    if (await idb(kind, userId, record)) {
      if (disposed) { void sendNative(key, { kind, userId, record, seq, attempts: NATIVE_ATTEMPTS }); return true; }
      if (!(deferred.get(key)?.seq > seq)) {
        deferred.set(key, { kind, userId, record, seq, attempts: 0, calmly: true, since: deferred.get(key)?.since ?? Date.now() });
        scheduleCalm();
      }
      return true;
    }
    // IndexedDB failed: the Android file is the only durable copy, written now. An older owed
    // record is dropped only once this newer one is saved (sendNative never sends it after).
    const saved = Boolean(await sendNative(key, { kind, userId, record, seq, attempts: NATIVE_ATTEMPTS }));
    if (saved && deferred.get(key)?.seq < seq) deferred.delete(key);
    return saved;
  }
  return { read, write, dispose };
}
