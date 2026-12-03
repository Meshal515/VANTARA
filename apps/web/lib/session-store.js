/** Small atomic session record, independent of localStorage's string quota.
 * This contains only server-issued credentials; never a PIN or device identity.
 * A durable signed-out record prevents an older copy restoring a logged-out user.
 */
export const SESSION_RECORD_KEY = 'vantara.session.v1';

export function sessionRecordKeyFor(serverId = null) {
  if (!serverId || serverId === 'ngm-main') return SESSION_RECORD_KEY;
  return `${SESSION_RECORD_KEY}:${serverId}`;
}

/** اعتماد الجهاز **لكل خادم**: صاحب أي خادم يستلم اعتماد جهازك نصًا عند كل جلسة، فلو كان واحدًا
 * لكل الخوادم لأعاد استعماله على خادم آخر انضممت له وفتح حسابك هناك. الخادم الرئيسي القديم
 * يبقى على المفتاح المشترك القديم حتى لا تسقط ثقته الحالية. */
export const DEVICE_CREDENTIAL_KEY = 'vantara.device.credential';
export function deviceCredentialKeyFor(serverId = null) {
  if (!serverId || serverId === 'ngm-main') return DEVICE_CREDENTIAL_KEY;
  return `${DEVICE_CREDENTIAL_KEY}:${serverId}`;
}

/** اعتماد هذا الخادم المحفوظ، وترحيل لمرة واحدة: خادم كان لهذا الجهاز جلسة عليه قبل الفصل
 * اعتُمد بالمفتاح المشترك، فيرثه هو وحده. خادم جديد لا يرث شيئًا. */
export function serverCredential(serverId = null) {
  const key = deviceCredentialKeyFor(serverId);
  let own = null;
  try { own = localStorage.getItem(key); } catch { /* التخزين غير متاح */ }
  if (own || key === DEVICE_CREDENTIAL_KEY) return own;
  let shared = null;
  try { shared = localStorage.getItem(DEVICE_CREDENTIAL_KEY); } catch { /* التخزين غير متاح */ }
  if (!shared || !storedSession(serverId)) return null;
  try { localStorage.setItem(key, shared); } catch { /* يُعاد الترحيل في المرة القادمة */ }
  return shared;
}

/**
 * «إزالة الخادم من الجهاز»: لا تبقى جلسته ولا اعتماد جهازه. الخادم الرئيسي القديم يُسجَّل خروجه فقط، ويبقى
 * مفتاحه المشترك لأن خوادم لم تُرحَّل بعد ترثه منه (serverCredential). التخزين الدائم (IndexedDB) يُمسح بعده.
 */
export function forgetServerCredentials(serverId = null) {
  const legacy = !serverId || serverId === 'ngm-main';
  try {
    if (legacy) localStorage.setItem(sessionRecordKeyFor(serverId), JSON.stringify({ signedOut: true, savedAt: Date.now() }));
    else {
      localStorage.removeItem(sessionRecordKeyFor(serverId));
      localStorage.removeItem(deviceCredentialKeyFor(serverId));
    }
  } catch { /* التخزين غير متاح */ }
  if (typeof indexedDB === 'undefined') return Promise.resolve(false);
  const store = createSessionStore(serverId);
  return Promise.all([store.write({ signedOut: true, savedAt: Date.now() }), legacy ? true : store.clearDevice()]).then(() => true, () => false);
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
  try { return sessionRecord(JSON.parse(localStorage.getItem(sessionRecordKeyFor(serverId)) || 'null')); }
  catch { return null; }
}

export function createSessionStore(serverId = null) {
  const legacyServer = !serverId || serverId === 'ngm-main';
  const idbKey = legacyServer ? 'current' : `current:${serverId}`;
  const deviceKey = legacyServer ? 'device' : `device:${serverId}`;
  let opening;
  let writes = Promise.resolve();
  const database = () => opening ??= new Promise(resolve => {
    if (!globalThis.indexedDB) return resolve(null);
    try {
      const request = indexedDB.open('vantara-session', 1);
      request.onupgradeneeded = () => request.result.createObjectStore('session');
      request.onsuccess = () => resolve(request.result);
      request.onerror = request.onblocked = () => resolve(null);
    } catch { resolve(null); }
  });
  async function accessKey(key, value) {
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
    readDevice: () => writes.then(() => accessKey(deviceKey)).then(deviceRecord),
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

