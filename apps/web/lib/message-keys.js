/**
 * ما يحفظه هذا الجهاز للمحادثات: مفاتيح الحساب الخاصة، ومفاتيح الآخرين المثبتة، والرسائل التي لم تصل الخادم.
 * في IndexedDB وحدها: المفتاح كائن (CryptoKey) لا نص، فلا يمر بسجل ولا بنسخة احتياطية نصية. ولكل خادم وحساب مكانه.
 *
 * الكتابة تقول الحقيقة: `put` ترجع true بعد أن تُثبَّت فقط. من بنى على حفظ لم يحدث نشر هويةً يفقدها مع الإغلاق.
 */
const WAIT_MS = 4_000;

export function createMessageKeys({ name = 'vantara-messages', waitMs = WAIT_MS } = {}) {
  let opening = null;
  const limited = (job) => { let t; return Promise.race([job, new Promise((resolve) => { t = setTimeout(() => resolve(null), waitMs); })]).finally(() => clearTimeout(t)); };
  function database() {
    if (!globalThis.indexedDB) return Promise.resolve(null);
    opening ??= limited(new Promise((resolve) => {
      try {
        const request = indexedDB.open(name, 1);
        request.onupgradeneeded = () => request.result.createObjectStore('kept');
        request.onsuccess = () => { const db = request.result; db.onclose = () => { opening = null; }; resolve(db); };
        request.onerror = request.onblocked = () => resolve(null);
      } catch { resolve(null); }
    })).then((db) => { if (!db) opening = null; return db; });
    return opening;
  }
  async function run(mode, work) {
    const db = await database();
    if (!db) return { ok: false };
    return (await limited(new Promise((resolve) => {
      try {
        const tx = db.transaction('kept', mode), request = work(tx.objectStore('kept'));
        tx.oncomplete = () => resolve({ ok: true, value: request?.result });
        tx.onerror = tx.onabort = () => resolve({ ok: false });
      } catch { resolve({ ok: false }); }
    }))) ?? { ok: false };
  }
  const range = (scope, kind) => IDBKeyRange.bound(`${scope}|${kind}|`, `${scope}|${kind}|\uffff`);
  return {
    /** القيمة، أو null إن لم توجد. يرمي حين لا تُقرأ: «لا أعرف» ليست «لا يوجد». */
    async get(scope, kind) {
      const { ok, value } = await run('readonly', (s) => s.get(`${scope}|${kind}`));
      if (!ok) throw new Error('keys_unreadable');
      return value ?? null;
    },
    put: async (scope, kind, value) => (await run('readwrite', (s) => s.put(value, `${scope}|${kind}`))).ok,
    async list(scope, kind) {
      const { ok, value } = await run('readonly', (s) => s.getAll(range(scope, kind)));
      if (!ok) throw new Error('keys_unreadable');
      return value ?? [];
    },
    putItem: async (scope, kind, id, value) => (await run('readwrite', (s) => s.put(value, `${scope}|${kind}|${id}`))).ok,
    dropItem: async (scope, kind, id) => (await run('readwrite', (s) => s.delete(`${scope}|${kind}|${id}`))).ok,
  };
}
