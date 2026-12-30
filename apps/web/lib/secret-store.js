/**
 * سر يخص هذا الجهاز وحده (رمز Cloudflare للمالك): مشفّر بمفتاح الجهاز نفسه، لا نصًا في تخزين الصفحة.
 *   أندرويد: AES-GCM ومفتاحه في Keystore (SecretStorePlugin.kt)، خارج النسخ الاحتياطي.
 *   ويندوز:  safeStorage من Electron (DPAPI لحساب المستخدم).
 * منصة بلا أحدهما لا تحفظ شيئًا: `available()` تقول ذلك، فلا يُعرض «تذكّره» ثم يُكتب نصًا.
 */
const NAME = /^[a-z0-9._:-]{1,160}$/i;
const native = () => globalThis.Capacitor?.Plugins?.SecretStore ?? null;
const desktop = () => {
  const call = globalThis.VantaraDesktop?.secretStore;
  return typeof call === 'function' ? { available: () => call({ op: 'available' }), put: (a) => call({ op: 'put', ...a }), get: (a) => call({ op: 'get', ...a }), remove: (a) => call({ op: 'remove', ...a }) } : null;
};
const backend = () => (typeof native()?.put === 'function' ? native() : desktop());

export async function available() {
  const b = backend();
  if (!b) return false;
  return b === native() || Boolean((await b.available().catch(() => null))?.ok);
}

export async function putSecret(name, value) {
  if (!NAME.test(name)) throw new Error('bad_secret_name');
  const b = backend();
  if (!b) return false;
  return Boolean((await b.put({ name, value: String(value) }).catch(() => null))?.ok);
}

export async function getSecret(name) {
  const b = backend();
  if (!b || !NAME.test(name)) return null;
  const out = await b.get({ name }).catch(() => null);
  return typeof out?.value === 'string' && out.value ? out.value : null;
}

export async function dropSecret(name) {
  const b = backend();
  if (!b || !NAME.test(name)) return;
  await b.remove({ name }).catch(() => {});
}

/** نص قديم في تخزين الصفحة ينتقل إلى المخزن المشفّر مرة، ولا يُمحى قبل أن يُقرأ من مكانه الجديد كما هو. */
export async function adoptPlain(name, key, storage = globalThis.localStorage) {
  let old = null;
  try { old = storage.getItem(key); } catch { return; }
  if (!old) return;
  if (!(await available())) return;
  if (await putSecret(name, old) && (await getSecret(name)) === old) { try { storage.removeItem(key); } catch { /* يُعاد في الفتح القادم */ } }
}
