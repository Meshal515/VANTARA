/**
 * VANTARA Local Media Vault — تخزين دائم للصور والـGIF المتحركة في IndexedDB.
 *
 * يحفظ الـBlob الثنائي الأصلي (GIF / WebP / PNG / JPEG) داخل IndexedDB ويعيد
 * مرجعًا خفيفًا (`idb-media://<id>`) يُخزَّن في localStorage والملف المحلي بلا
 * استهلاك مساحة localStorage وبلا أي اتصال سحابي أو توكن.
 */

export const LOCAL_MEDIA_PREFIX = 'idb-media://';
const DB_NAME = 'vantara_local_media_v1';
const STORE_NAME = 'blobs';
const MAX_LOCAL_BLOB_BYTES = 8 * 1024 * 1024;

/** @type {Map<string, string>} */
const urlCache = new Map();
/** @type {Map<string, Promise<string | null>>} */
const inflight = new Map();
/** @type {Promise<IDBDatabase | null> | null} */
let dbPromise = null;

export function isLocalMediaRef(value) {
  return typeof value === 'string' && value.startsWith(LOCAL_MEDIA_PREFIX) && value.length > LOCAL_MEDIA_PREFIX.length;
}

function refToId(ref) {
  return String(ref).slice(LOCAL_MEDIA_PREFIX.length);
}

function openDb() {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve) => {
    // قاعدة لا ترد: الإقلاع كله ينتظر هذه الصور، فكانت الشاشة تبقى سوداء بلا مخرج
    const late = setTimeout(() => { dbPromise = null; resolve(null); }, 3_000);
    try {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };
      req.onsuccess = () => { clearTimeout(late); resolve(req.result); };
      req.onerror = () => {
        clearTimeout(late);
        dbPromise = null;
        resolve(null);
      };
    } catch {
      dbPromise = null;
      resolve(null);
    }
  });
  return dbPromise;
}

function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    if (typeof FileReader === 'undefined') return reject(new Error('filereader_unavailable'));
    const reader = new FileReader();
    reader.onload = () => (typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error('read_failed')));
    reader.onerror = () => reject(new Error('read_failed'));
    reader.readAsDataURL(blob);
  });
}

function makeId() {
  if (typeof crypto?.randomUUID === 'function') return crypto.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * يحفظ Blob في IndexedDB ويُنشئ رابطًا فوريًا في الذاكرة للعرض المباشر.
 * يعيد `{ ref, url, hash }`؛ إن تعذّر IndexedDB في بيئة اختبار بلا IDB يسقط لـ data URL آمن.
 */
export async function putLocalMedia(blob) {
  if (!blob) throw Object.assign(new Error('bad_media'), { status: 415 });
  if (blob.size > MAX_LOCAL_BLOB_BYTES) throw Object.assign(new Error('media_too_large'), { status: 413 });
  const id = makeId();
  const ref = `${LOCAL_MEDIA_PREFIX}${id}`;
  const db = await openDb();
  if (!db) {
    const dataUrl = await blobToDataUrl(blob);
    return { ref: dataUrl, url: dataUrl, hash: id };
  }
  const stored = await new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(blob, id);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
      tx.onabort = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
  if (!stored) {
    const dataUrl = await blobToDataUrl(blob);
    return { ref: dataUrl, url: dataUrl, hash: id };
  }
  const objectUrl = typeof URL?.createObjectURL === 'function' ? URL.createObjectURL(blob) : await blobToDataUrl(blob);
  urlCache.set(ref, objectUrl);
  return { ref, url: objectUrl, hash: id };
}

/** يرجع الرابط الفوري المخزّن في الذاكرة إن كان مُحمَّلًا مسبقًا، وإلا `null`. */
export function getCachedLocalMediaUrl(ref) {
  if (!isLocalMediaRef(ref)) return typeof ref === 'string' ? ref : null;
  return urlCache.get(ref) ?? null;
}

/** يحمّل الـBlob من IndexedDB ويحوّله إلى Object URL (مُخزَّن بالذاكرة لباقي الجلسة). */
export async function resolveLocalMedia(ref) {
  if (!ref || typeof ref !== 'string') return null;
  if (!isLocalMediaRef(ref)) return ref;
  const cached = urlCache.get(ref);
  if (cached) return cached;
  const existing = inflight.get(ref);
  if (existing) return existing;

  const task = (async () => {
    const db = await openDb();
    if (!db) return null;
    const blob = await new Promise((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const req = tx.objectStore(STORE_NAME).get(refToId(ref));
        req.onsuccess = () => resolve(req.result ?? null);
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
    if (!blob) return null;
    const objectUrl = typeof URL?.createObjectURL === 'function'
      ? URL.createObjectURL(blob)
      : await blobToDataUrl(blob).catch(() => null);
    if (objectUrl) urlCache.set(ref, objectUrl);
    return objectUrl;
  })().finally(() => {
    inflight.delete(ref);
  });

  inflight.set(ref, task);
  return task;
}

/** يربط صورة DOM بمرجع `idb-media://` بسلاسة فورية أو غير متزامنة. */
export function bindLocalMediaSrc(img, src, onMissing) {
  if (!img || !src) return;
  if (!isLocalMediaRef(src)) {
    img.src = src;
    return;
  }
  const cached = urlCache.get(src);
  if (cached) {
    img.src = cached;
    return;
  }
  void resolveLocalMedia(src).then((resolved) => {
    if (!img.isConnected && !img.parentNode) return;
    if (resolved) img.src = resolved;
    else onMissing?.();
  });
}

/** يحمّل مسبقًا قائمة مراجع محلية عند إقلاع التطبيق لتظهر الأفاتارات المتحركة من أول فريم. */
export async function preloadLocalMedia(refs) {
  const unique = [...new Set((refs ?? []).filter(isLocalMediaRef))];
  if (!unique.length) return;
  await Promise.all(unique.map((r) => resolveLocalMedia(r).catch(() => null)));
}

/** يحذف Blob محلي لم يعد مستخدمًا. */
export async function deleteLocalMedia(ref) {
  if (!isLocalMediaRef(ref)) return;
  const cached = urlCache.get(ref);
  if (cached && cached.startsWith('blob:') && typeof URL?.revokeObjectURL === 'function') {
    try { URL.revokeObjectURL(cached); } catch {}
  }
  urlCache.delete(ref);
  const db = await openDb();
  if (!db) return;
  await new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(refToId(ref));
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}
