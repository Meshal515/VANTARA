/** Small atomic session record, independent of localStorage's string quota.
 * This contains only server-issued credentials; never a PIN or device identity.
 * A durable signed-out record prevents an older copy restoring a logged-out user.
 */
import { legacyKeyFor, legacySessionRecord, mirrorLegacySignOut, readScoped, serverIdOf } from './server-storage.js';

export const SESSION_RECORD_KEY = 'vantara.session.v1';

/** سجل جلسة كل خادم بمفتاحه، بلا استثناء (server-storage.js). */
export function sessionRecordKeyFor(serverId = null) {
  return `${SESSION_RECORD_KEY}:${serverIdOf(serverId)}`;
}

/**
 * اعتماد الجهاز **لكل خادم**، بلا استثناء لأي خادم: صاحب أي خادم يستلم اعتماد جهازك نصًا عند كل جلسة، فلو كان
 * واحدًا لكل الخوادم لأعاد استعماله على خادم آخر وفتح حسابك هناك (N-07).
 * `DEVICE_CREDENTIAL_KEY` هو الاعتماد المشترك القديم وحده، ويبقى فقط حتى يكتمل ترحيله (أدناه) ثم يُحذف.
 */
export const DEVICE_CREDENTIAL_KEY = 'vantara.device.credential';
export function deviceCredentialKeyFor(serverId = null) {
  return `${DEVICE_CREDENTIAL_KEY}:${serverIdOf(serverId)}`;
}

// ───────── Atomic Credential Migration: من الاعتماد المشترك القديم إلى اعتماد مستقل لكل خادم ─────────
//
// 1) عند أول تشغيل تُجمَّد قائمة أصول الخوادم (HTTPS origin) التي عرفها الجهاز بالاعتماد المشترك: الخوادم المحفوظة،
//    والخادم الافتراضي إن كان الحالي. الأصل هوية الخادم (TLS)، ولا يُرسل الاعتماد القديم إلى أصل خارج القائمة أبدًا:
//    هذه الخوادم استلمته من النسخ السابقة أصلًا، فلا كشف جديد.
// 2) لكل أصل: يُولَّد اعتماد جديد ويُحفظ متينًا **قبل** الإرسال، ثم /v1/device/rotate يثبت حيازة القديم ويستبدله
//    على الخادم (ملكية الحساب = صف trusted_devices المطابق). إعادة الطلب نفسه آمنة (already).
// 3) النجاح يكتب الاعتماد الجديد للخادم ثم يعلن الاكتمال. انقطاع الشبكة أو إغلاق التطبيق في أي لحظة يُستأنف بنفس
//    الاعتماد الجديد. اعتماد قديم لا يعرفه الخادم: يتوقف استعماله هناك، والثقة تعود بالمسارات المصرّح بها فقط.
// 4) حين تكتمل كل الأصول يُحذف الاعتماد المشترك وقائمة الترحيل: لا يبقى مسار توافق.
const SAVED_SERVERS_KEY = 'vantara.servers.v1'; // = residency.SERVERS_KEY (اختبار يثبت التطابق؛ الاستيراد يصنع دورة)
export const LEGACY_ORIGINS_KEY = 'vantara.device.legacyOrigins.v1';
const rotationKey = (origin) => `vantara.device.rotation.v1:${origin}`;
export const originOf = (url) => { try { return new URL(String(url)).origin; } catch { return null; } };
const readLS = (key) => { try { return localStorage.getItem(key); } catch { return null; } };
const readJsonLS = (key, fallback) => { try { const v = JSON.parse(localStorage.getItem(key) ?? 'null'); return v ?? fallback; } catch { return fallback; } };

// تخزين ممتلئ لا يُفقد الجهاز ثقته: القائمة تبقى في الذاكرة لهذا التشغيل (والترحيل نفسه ينتظر تخزينًا متينًا)
let frozenInMemory = null;
export function legacyOrigins() {
  const list = readJsonLS(LEGACY_ORIGINS_KEY, null);
  if (Array.isArray(list)) return list;
  return frozenInMemory ?? [];
}

/** يجمّد قائمة الأصول مرة واحدة. `currentBaseUrl` يُضاف فقط إن كان الخادم الافتراضي القديم (الذي صُنع له الاعتماد المشترك). */
export function freezeLegacyOrigins(currentBaseUrl = null, { isDefaultServer = false } = {}) {
  if (readLS(LEGACY_ORIGINS_KEY) !== null || frozenInMemory) return legacyOrigins();
  const origins = new Set();
  if (readLS(DEVICE_CREDENTIAL_KEY)) {
    const saved = readJsonLS(SAVED_SERVERS_KEY, []);
    for (const server of Array.isArray(saved) ? saved : []) { const o = originOf(server?.url); if (o) origins.add(o); }
    const current = originOf(currentBaseUrl);
    if (current && isDefaultServer) origins.add(current);
  }
  try { localStorage.setItem(LEGACY_ORIGINS_KEY, JSON.stringify([...origins])); }
  catch { frozenInMemory = [...origins]; }
  return [...origins];
}

export function rotationState(origin) {
  const st = readJsonLS(rotationKey(origin), null);
  return st && typeof st.state === 'string' ? st : null;
}
const resolved = (origin) => ['done', 'untrusted'].includes(rotationState(origin)?.state);

/**
 * اعتماد هذا الخادم: اعتماده الخاص أولًا دائمًا. المشترك القديم فقط لخادم قديم ليس له اعتماد خاص بعد (ما زال يثق
 * بالمشترك). هكذا لا يصل المشترك إلى خادم يعمل اعتماده الخاص، ولو كان في القائمة.
 */
export function credentialFor(serverId, baseUrl) {
  const own = readLS(deviceCredentialKeyFor(serverId));
  if (own) return own;
  return legacyPending(originOf(baseUrl)) ? readLS(DEVICE_CREDENTIAL_KEY) : null;
}

/** خادم في قائمة الاعتماد المشترك لم يُحسم ترحيله بعد، والمشترك ما زال موجودًا. */
export function legacyPending(origin) {
  return Boolean(origin && legacyOrigins().includes(origin) && !resolved(origin) && readLS(DEVICE_CREDENTIAL_KEY));
}

/** الاعتماد الخاص لهذا الخادم قُبل في جلسة: حُسم بلا حاجة إلى المشترك، ولا يُرسل إليه بعد الآن. */
export function markOwnCredentialTrusted(origin) {
  if (!origin || !legacyOrigins().includes(origin) || resolved(origin)) return;
  try { localStorage.setItem(rotationKey(origin), JSON.stringify({ state: 'done' })); } catch { return; }
  retireLegacyCredential();
}

/** يبدأ (أو يستأنف) ترحيل أصل: الاعتماد الجديد يُحفظ ويُتحقق من حفظه قبل أي إرسال. null = لا ترحيل الآن. */
export function beginRotation(origin) {
  if (!origin || !legacyOrigins().includes(origin) || resolved(origin)) return null;
  const old = readLS(DEVICE_CREDENTIAL_KEY);
  if (!old) return null;
  const next = rotationState(origin)?.next || newDeviceCredential();
  try { localStorage.setItem(rotationKey(origin), JSON.stringify({ state: 'rotating', next })); } catch { return null; }
  if (rotationState(origin)?.next !== next) return null;
  return { old, next };
}

/** أكّد الخادم الاستبدال: اعتماد الخادم أولًا ثم إعلان الاكتمال (إغلاق بينهما يُستأنف ويُجاب already). */
export function finishRotation(origin, serverId, next) {
  try {
    localStorage.setItem(deviceCredentialKeyFor(serverId), next);
    if (localStorage.getItem(deviceCredentialKeyFor(serverId)) !== next) return false;
    localStorage.setItem(rotationKey(origin), JSON.stringify({ state: 'done' }));
  } catch { return false; }
  retireLegacyCredential();
  return true;
}

/** الخادم لا يعرف الاعتماد القديم، أو أزال المستخدم الخادم أو خرج منه: لا يُرسل إليه القديم بعد الآن. */
export function abandonRotation(origin) {
  if (!origin || !legacyOrigins().includes(origin)) return;
  try { localStorage.setItem(rotationKey(origin), JSON.stringify({ state: 'untrusted' })); } catch { /* يُعاد لاحقًا */ }
  retireLegacyCredential();
}

/** اكتمل ترحيل كل الأصول: يُحذف الاعتماد المشترك وسجل الترحيل. القائمة تبقى فارغة فلا يُعاد التجميد. */
export function retireLegacyCredential() {
  const origins = legacyOrigins();
  if (!origins.every(resolved)) return false;
  try {
    localStorage.removeItem(DEVICE_CREDENTIAL_KEY);
    for (const origin of origins) localStorage.removeItem(rotationKey(origin));
    localStorage.setItem(LEGACY_ORIGINS_KEY, '[]');
  } catch { return false; }
  return true;
}

/**
 * «إزالة الخادم من الجهاز»: لا تبقى جلسته، ولا يُرسل إليه الاعتماد المشترك القديم بعدها.
 * اعتماد الجهاز الخاص بهذا الخادم **يبقى** محفوظًا: الخادم لا يعلم بالإزالة، وعضوية الجهاز وثقة حساباته عنده مربوطة
 * بهذا الاعتماد. محوه لا يسحب شيئًا من الخادم، بل يحبس صاحبه: يعيد إضافة الخادم فيُرد «هذا الجهاز عضو بالفعل»
 * و«غير معتمد» معًا (بلاغ 4 ديسمبر 2026). ببقائه تعيد الإضافة الجهاز إلى عضويته وحساباته كما كانت.
 */
export function forgetServerCredentials(serverId = null, url = null) {
  try {
    // شاهد خروج لكل خادم: لا تُستعاد جلسة أقدم من نسخة احتياطية بعد الإزالة
    const witness = { signedOut: true, savedAt: Date.now() };
    localStorage.setItem(sessionRecordKeyFor(serverId), JSON.stringify(witness));
    mirrorLegacySignOut(localStorage, serverId, witness, SESSION_RECORD_KEY);
    // مفتاح Cloudflare الذي تذكّره المالك لتحديث هذا الخادم (screens/server-update.js): جهاز أُزيل منه الخادم لا يحمله
    localStorage.removeItem(`vantara.server.update-token:${serverIdOf(serverId)}`);
  } catch { /* التخزين غير متاح */ }
  abandonRotation(originOf(url));
  if (typeof indexedDB === 'undefined') return Promise.resolve(false);
  const store = createSessionStore(serverId);
  return store.write({ signedOut: true, savedAt: Date.now() }).then(() => true, () => false);
}

export const DEVICE_ID_KEY = 'vantara.device.id';

/**
 * معرّف الجهاز **لكل خادم** (قرار المالك، 5 ديسمبر 2026)، يُحفظ مع اعتماده ولا يتغيّر بعدها:
 * - خادم جديد على هذا الجهاز: معرّف عشوائي خاص به. مسح بيانات التطبيق يعطي جهازًا جديدًا ينضم من جديد بلا
 *   «عضو بالفعل»، ونسختا Stable وDebug على جوال واحد جهازان منفصلان تلقائيًا، ولا يربط خادمٌ جهازك بخادم آخر.
 * - خادم يعرفه الجهاز من قبل (له اعتماد عنده): معرّفه القديم كما هو، فعضويته وثقة حساباته مربوطة به.
 */
export const deviceIdKeyFor = (serverId = null) => `${DEVICE_ID_KEY}:${serverIdOf(serverId)}`;

/** المعرّف المثبّت لهذا الخادم، وإلا المعرّف القديم المشترك (للقراءات المتزامنة: رأس العضوية واللقطات). */
export function storedDeviceIdFor(serverId = null) {
  return readLS(deviceIdKeyFor(serverId)) || readLS(DEVICE_ID_KEY) || '';
}

/**
 * يثبّت معرّف هذا الخادم ويرجعه. `known`: للجهاز اعتماد عند هذا الخادم قبل هذا النداء. `legacyId()` يرجع المعرّف
 * القديم (المحفوظ أو الأصلي) لخادم معروف لم يُثبَّت معرّفه بعد.
 */
export async function deviceIdFor(serverId, { known, legacyId }) {
  const key = deviceIdKeyFor(serverId);
  const pinned = readLS(key);
  if (pinned) return pinned;
  const id = (known ? await siblingSafeDeviceId(await legacyId()) : null) || `d-${crypto.randomUUID()}`;
  try { localStorage.setItem(key, id); } catch { /* التخزين الاحتياطي (deviceProof) يحمله */ }
  return id;
}
let nativeIdentity = null;
/**
 * نسختان على جوال واحد (Stable و«VANTARA اختبار») موقّعتان بمفتاح واحد، فكان لهما معرّف جهاز واحد واعتمادان، والخادم
 * يحفظ اعتمادًا واحدًا لكل (جهاز، حساب): كل نسخة تُسقط ثقة الأخرى. الأصلي يعطي النسخة غير الأساسية معرّفها الخاص
 * ومعه المشترك (SystemUiPlugin.deviceId)؛ تثبيت قديم يحمل المشترك يُنقل إليه هنا. النسخة الأساسية لا يتغير معرّفها.
 */
export async function siblingSafeDeviceId(deviceId, plugin = globalThis.Capacitor?.Plugins?.SystemUi) {
  if (!deviceId || typeof plugin?.deviceId !== 'function') return deviceId;
  // فشل عابر في الجسر لا يُحفظ: كان يبقى المعرّف المشترك طوال الجلسة، فتُسقط كل نسخة ثقة الأخرى
  nativeIdentity ??= Promise.resolve().then(() => plugin.deviceId()).catch(() => { nativeIdentity = null; return null; });
  const native = await nativeIdentity;
  const own = String(native?.identifier ?? '').trim().toLowerCase();
  const shared = String(native?.shared ?? '').trim().toLowerCase();
  if (!/^[0-9a-f]{16}$/.test(own) || !shared || own === shared || deviceId !== `android:${shared}`) return deviceId;
  const next = `android:${own}`;
  try { localStorage.setItem(DEVICE_ID_KEY, next); } catch { /* التخزين الاحتياطي يحمله (deviceProof) */ }
  return next;
}

export function newDeviceCredential(bytes = 32) {
  const value = new Uint8Array(bytes);
  crypto.getRandomValues(value);
  let binary = '';
  for (const byte of value) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function sessionRecord(value) {
  if (!value || !Number.isSafeInteger(value.savedAt) || value.savedAt < 0) return null;
  if (value.signedOut === true) return { signedOut: true, savedAt: value.savedAt };
  if ((value.token !== null && (typeof value.token !== 'string' || !value.token)) || typeof value.user?.userId !== 'string') return null;
  return { token: value.token, user: value.user, pinGrant: value.token && typeof value.pinGrant === 'string' ? value.pinGrant : null, savedAt: value.savedAt };
}

export function storedSession(serverId = null) {
  try {
    const saved = readScoped(localStorage, sessionRecordKeyFor(serverId), legacyKeyFor(serverId, SESSION_RECORD_KEY), serverId);
    if (saved !== null) return sessionRecord(JSON.parse(saved));
    // جهاز قديم جدًا (رمز ومستخدم بلا سجل جلسة): يُبنى سجله مرة ويُحفظ بمفتاح خادمه
    const legacy = sessionRecord(legacySessionRecord(localStorage, serverId));
    if (legacy) { try { localStorage.setItem(sessionRecordKeyFor(serverId), JSON.stringify(legacy)); } catch { /* لهذا التشغيل */ } }
    return legacy;
  } catch { return null; }
}

export function createSessionStore(serverId = null) {
  const id = serverIdOf(serverId);
  const idbKey = `current:${id}`;
  const deviceKey = `device:${id}`;
  // تبنّي سجلَّي الخادم الأصلي القديمين (بلا معرّف) عند أول قراءة فارغة، بلا حذفهما
  const legacyIdb = { [idbKey]: legacyKeyFor(serverId, 'current'), [deviceKey]: legacyKeyFor(serverId, 'device') };
  let opening;
  let writes = Promise.resolve();
  const database = () => opening ??= new Promise(resolve => {
    if (!globalThis.indexedDB) return resolve(null);
    // قاعدة لا ترد (ويندوز): الإقلاع ينتظر الجلسة، ونسختها في localStorage تكفيه. تُفتح من جديد في الطلب التالي
    const late = setTimeout(() => { opening = null; resolve(null); }, 4_000);
    try {
      const request = indexedDB.open('vantara-session', 1);
      request.onupgradeneeded = () => request.result.createObjectStore('session');
      request.onsuccess = () => { clearTimeout(late); resolve(request.result); };
      request.onerror = request.onblocked = () => { clearTimeout(late); opening = null; resolve(null); };
    } catch { opening = null; resolve(null); }
  });
  // التبنّي مرة واحدة فقط (أول قراءة بعد التحديث): بعدها خروج لم يُكتب في IndexedDB لا يُحيي الجلسة القديمة منها
  const adoptedMark = `vantara.session.adopted.v1:${id}`;
  async function accessKey(key, value) {
    if (value === undefined && legacyIdb[key]) {
      const own = await rawKey(key);
      if (own != null) return own;
      let adopted = true;
      try { adopted = localStorage.getItem(`${adoptedMark}:${key}`) !== null; } catch { /* بلا تخزين: لا تبنّي */ }
      if (adopted) return null;
      try { localStorage.setItem(`${adoptedMark}:${key}`, '1'); } catch { return null; }
      const legacy = await rawKey(legacyIdb[key]);
      if (legacy != null) await rawKey(key, legacy);
      return legacy;
    }
    return rawKey(key, value);
  }
  async function rawKey(key, value) {
    const db = await database();
    if (!db) return value === undefined ? null : false;
    return new Promise(resolve => {
      try {
        const transaction = db.transaction('session', value === undefined ? 'readonly' : 'readwrite');
        const store = transaction.objectStore('session');
        const request = value === undefined ? store.get(key) : store.put(value, key);
        transaction.oncomplete = () => resolve(value === undefined ? (request.result ?? null) : true);
        transaction.onerror = transaction.onabort = () => resolve(value === undefined ? null : false);
      } catch { resolve(value === undefined ? null : false); }
    });
  }
  async function access(value) {
    const result = await accessKey(idbKey, value);
    return value === undefined ? sessionRecord(result) : result;
  }
  function deviceRecord(value) {
    if (!value || typeof value.deviceId !== 'string' || value.deviceId.length < 8) return null;
    if (typeof value.deviceCredential !== 'string' || value.deviceCredential.length < 16) return null;
    return { deviceId: value.deviceId, deviceCredential: value.deviceCredential };
  }
  return {
    storageKey: sessionRecordKeyFor(serverId),
    read: () => writes.then(() => access()),
    write(value) {
      const captured = sessionRecord(value);
      if (!captured) return Promise.resolve(false);
      const saved = writes.then(() => access(captured));
      writes = saved.catch(() => false);
      return saved;
    },
    /** نسخة اعتماد الجهاز، أو null إن لم تُحفظ قط. تعذّر فتح التخزين ليس «لا يوجد»: يُرمى. */
    readDevice: () => writes.then(async () => {
      if (globalThis.indexedDB && !(await database())) throw Object.assign(new Error('device_storage_unavailable'), { code: 'device_storage_unavailable' });
      return deviceRecord(await accessKey(deviceKey));
    }),
    writeDevice(value) {
      const captured = deviceRecord(value);
      if (!captured) return Promise.resolve(false);
      const saved = writes.then(() => accessKey(deviceKey, captured));
      writes = saved.catch(() => false);
      return saved;
    },
    clearDevice() {
      const cleared = writes.then(async () => {
        const db = await database();
        if (!db) return true;
        return new Promise((resolve) => {
          try {
            const tx = db.transaction('session', 'readwrite');
            tx.objectStore('session').delete(deviceKey);
            tx.oncomplete = () => resolve(true);
            tx.onerror = tx.onabort = () => resolve(false);
          } catch { resolve(false); }
        });
      });
      writes = cleared.catch(() => false);
      return cleared;
    },
  };
}

