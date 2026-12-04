/**
 * تشخيص بلاغ المالك (4 ديسمبر 2026، Debug): كل اختبار هنا يصف ما يجب أن يراه المستخدم، ويفشل على الكود الحالي.
 * العميل الحقيقي (معالج إنشاء الخادم، شاشة الانضمام، createSync، residency) يكلّم الخادم الحقيقي (secure-index.ts على
 * SQLite بكل الترحيلات، بوابة النسخ مفعّلة). لا نموذج يقلّد الخادم.
 *
 * التشخيص فقط: لا إصلاح في هذه الدفعة. كل حالة معلّمة `it.fails` حتى تبقى البوابات خضراء، وتنقلب حمراء يوم تُصلح
 * (فتُرفع العلامة). شغّلها بـ `DIAG=1` لترى الفشل الحقيقي ورسالته.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseHTML } from 'linkedom';
import worker from '../../../services/sync-worker/src/secure-index.ts';
import { sqliteEnv } from '../../../services/sync-worker/src/test-d1.ts';

const VERSION_HEADERS = { 'x-vantara-channel': 'debug', 'x-vantara-platform': 'android', 'x-vantara-version': '0.0.3700' };
const ANDROID_ID = '0123456789abcdef';
const bug = process.env.DIAG ? it : it.fails;

function memoryStorage() {
  const map = new Map();
  return { map, getItem: (k) => (map.has(k) ? map.get(k) : null), setItem: (k, v) => map.set(k, String(v)), removeItem: (k) => map.delete(k) };
}

function realWorker(extra = {}) {
  const t = sqliteEnv({
    VANTARA_SESSION_SECRET: 'session-secret-that-is-at-least-32-characters',
    VANTARA_IDENTITY_SECRET: 'identity-secret-for-tests-only-32-chars',
    VANTARA_DEVICE_PEPPER: 'device-pepper-for-tests-only-32-chars-x',
    ENFORCE_VERSION_GATE: '1',
    MIN_STABLE_ANDROID_VERSION: '0.0.240',
    MIN_DEBUG_ANDROID_VERSION: '0.0.3600',
    ...extra,
  });
  const ctx = { waitUntil: () => {} };
  const fetchImpl = async (url, init = {}) => worker.fetch(new Request(String(url), init), t.env, ctx);
  return { t, fetchImpl };
}

/** الجوال: تخزينه، ووحدات التطبيق الحقيقية محمّلة عليه. */
async function phone(server, { storage = memoryStorage(), native = { identifier: ANDROID_ID } } = {}) {
  vi.resetModules();
  vi.doMock('./config.js', async (orig) => ({ ...(await orig()), clientVersionHeaders: () => ({ ...VERSION_HEADERS }) }));
  globalThis.localStorage = storage;
  globalThis.fetch = server.fetchImpl;
  globalThis.Capacitor = { getPlatform: () => 'android', Plugins: { SystemUi: { deviceId: async () => native } } };
  const { document } = parseHTML('<html><body></body></html>');
  globalThis.document = document;
  globalThis.requestAnimationFrame = (cb) => cb(0);
  return {
    storage,
    sync: await import('./sync.js'),
    residency: await import('./residency.js'),
    join: await import('../screens/join-server.js'),
    wizard: await import('../screens/cloudflare-wizard.js'),
  };
}

/** `getCurrentDeviceProof` كما هو في app.js حرفيًا (app.js لا يُستورد في الاختبار: يركّب التطبيق كله). */
function appDeviceProof() {
  const src = readFileSync(new URL('../app.js', import.meta.url), 'utf8');
  const start = src.indexOf('async function getCurrentDeviceProof()');
  const end = src.indexOf('\n}\n', start) + 2;
  return new Function(`${src.slice(start, end)}\nreturn getCurrentDeviceProof;`)();
}

/** معالج إنشاء الخادم الحقيقي على Worker حقيقي، كما يستدعيه app.js (getDeviceProof: getCurrentDeviceProof). */
async function createOwnServer(server, m) {
  const cfClient = {
    resolveAccount: async () => ({ accountId: 'cf-acc', subdomain: 'ngm-309' }),
    ensureD1: async () => ({ id: 'd1' }),
    applyMigrations: async () => {},
    deployWorker: async (_t, { workerSlug, secrets }) => {
      Object.assign(server.t.env, secrets, {
        VANTARA_DEVICE_PEPPER: server.t.env.VANTARA_DEVICE_PEPPER,
        VANTARA_IDENTITY_SECRET: server.t.env.VANTARA_IDENTITY_SECRET,
        VANTARA_SESSION_SECRET: server.t.env.VANTARA_SESSION_SECRET,
      });
      return { url: `https://${workerSlug}.ngm-309.workers.dev` };
    },
    putWorkerSecret: async () => {},
    deleteWorkerSecret: async () => {},
  };
  return m.wizard.runCloudflareWizard({
    apiToken: 'cf-api-token-at-least-16',
    serverName: 'خادمي', username: 'hat', displayName: 'Ĥ',
    deviceProof: await appDeviceProof()(),
    cfClient, fetchImpl: server.fetchImpl, retryDelay: async () => {},
  });
}

async function signInCode(m, baseUrl, serverId, userId, options = {}) {
  const sync = m.sync.createSync({ baseUrl, serverId });
  try { await sync.signIn(userId, options); return null; } catch (e) { return e?.code ?? e?.message ?? 'error'; } finally { sync.dispose(); }
}

/** الانضمام بالشاشة الحقيقية: معاينة ثم إرسال. يرجع نص الخطأ الظاهر (أو '') والخادم المحفوظ. */
async function joinViaScreen(m, baseUrl) {
  m.join.openJoinServer({ mount: document.body, initialUrl: baseUrl, fetchImpl: globalThis.fetch, onSavedPending: () => {}, onJoinedActive: () => {} });
  const dialog = document.body.lastElementChild;
  const action = dialog.querySelector('.vacct__create');
  await action.onclick();
  const [, nameInput] = dialog.querySelectorAll('.vacct__input');
  if (nameInput) nameInput.value = 'ة';
  await action.onclick();
  const error = dialog.querySelector('.vacct__error')?.textContent ?? dialog.textContent.match(/هذا الجهاز[^.]*\.|يوجد طلب[^.]*\./)?.[0] ?? '';
  return { error, saved: m.residency.listSavedServers().find((s) => s.url === baseUrl) ?? null };
}

const OWNER_SERVER = 'https://vantara-sync.ngm-309.workers.dev';

/** خادم قائم (مالكه جهاز آخر) يقبل الطلبات. */
async function hostedServer() {
  const server = realWorker({ VANTARA_BOOTSTRAP_SECRET: 'bootstrap-secret-for-tests-only-32-chars' });
  const api = (method, path, body, headers = {}) => server.fetchImpl(`${OWNER_SERVER}${path}`, {
    method, body: body === undefined ? null : JSON.stringify(body), headers: { 'content-type': 'application/json', ...VERSION_HEADERS, ...headers },
  });
  const boot = await (await api('POST', '/v1/server/bootstrap', {
    serverId: 'srv-ayal', serverName: 'العيال', username: 'host', displayName: 'Host',
    deviceId: 'host-device-0000001', deviceCredential: 'host-credential-at-least-32-chars-01',
  }, { 'x-vantara-bootstrap-secret': 'bootstrap-secret-for-tests-only-32-chars' })).json();
  const owner = { authorization: `Bearer ${boot.token}` };
  const approveAll = async () => {
    const pending = await (await api('GET', '/v1/membership/pending', undefined, owner)).json();
    for (const r of pending.requests ?? pending.content ?? []) await api('POST', '/v1/membership/decide', { requestId: r.request_id ?? r.requestId, decision: 'approve' }, owner);
  };
  return { ...server, api, approveAll };
}

afterEach(() => {
  vi.doUnmock('./config.js');
  delete globalThis.Capacitor;
});

describe('بلاغ 4 ديسمبر: الخادم الشخصي، الرجوع، والانضمام', () => {
  // ── المشكلة 1: صاحب الخادم لا يدخل حسابه في خادمه بعد إنشائه مباشرة ──
  bug('1) owner who just created their own server signs straight into their own account', async () => {
    const server = realWorker();
    const storage = memoryStorage();
    storage.setItem('vantara.device.id', `android:${ANDROID_ID}`); // تثبيت قائم: الجهاز معروف، والاعتماد المشترك تقاعد
    storage.setItem('vantara.device.legacyOrigins.v1', '[]'); // كما على كل جوال شغّل التطبيق بعد ترحيل الاعتماد
    const m = await phone(server, { storage });
    const created = await createOwnServer(server, m);
    const ownerId = created.bootstrap.user.userId;
    // ما يفعله completeServerCreation في app.js: rebindSync ثم signIn لحساب المالك
    const code = await signInCode(m, created.server.url, created.server.id, ownerId);
    expect(code).toBeNull();
  });

  bug('1b) same, on an older install that still holds the shared legacy credential', async () => {
    const server = realWorker();
    const storage = memoryStorage();
    storage.setItem('vantara.device.id', `android:${ANDROID_ID}`);
    storage.setItem('vantara.device.credential', 'legacy-shared-credential-at-least-32-chars');
    storage.setItem('vantara.device.legacyOrigins.v1', JSON.stringify([OWNER_SERVER])); // جُمّدت قبل إنشاء الخادم الشخصي
    const m = await phone(server, { storage });
    const created = await createOwnServer(server, m);
    const code = await signInCode(m, created.server.url, created.server.id, created.bootstrap.user.userId);
    expect(code).toBeNull();
  });

  // ── المشكلة 2: «أرسلنا للمالك طلبك» والمالك هو أنت، ولا أحد غيرك يستطيع القبول ──
  bug('2) the owner of a server is never asked to wait for the owner’s approval of their own account', async () => {
    const server = realWorker();
    const storage = memoryStorage();
    storage.setItem('vantara.device.id', `android:${ANDROID_ID}`);
    storage.setItem('vantara.device.legacyOrigins.v1', '[]');
    const m = await phone(server, { storage });
    const created = await createOwnServer(server, m);
    const ownerId = created.bootstrap.user.userId;
    const sync = m.sync.createSync({ baseUrl: created.server.url, serverId: created.server.id });
    let claim = null;
    try {
      await sync.signIn(ownerId).catch(async (e) => { if (e?.code === 'claim_required') claim = await sync.claimAccount(ownerId); else throw e; });
    } catch (e) { claim = { error: e?.code }; } finally { sync.dispose(); }
    // ما يراه المالك اليوم: claim معلّق ينتظر موافقة «المالك» = حسابه هو المقفل، ولا حساب آخر على الخادم يملك القرار
    const owners = server.t.db.prepare("SELECT COUNT(*) AS n FROM accounts WHERE badge = 'owner'").get().n;
    expect({ claim, owners }).toEqual({ claim: null, owners: 1 });
  });

  // ── المشكلة 3: «إزالة الخادم من الجهاز» ثم الرجوع: حلقة لا مخرج منها ──
  bug('3) after removing a server from the device, re-joining it lets the member back into their account', async () => {
    const server = await hostedServer();
    const m = await phone(server);
    const first = await joinViaScreen(m, OWNER_SERVER);
    expect(first.saved?.membershipStatus).toBe('PENDING');
    await server.approveAll();
    const snap = await import('./server-snapshot.js');
    await snap.createServerSnapshotManager({ fetchImpl: server.fetchImpl }).refreshServers({ force: true });
    const sync = m.sync.createSync({ baseUrl: OWNER_SERVER, serverId: first.saved.id });
    const made = await sync.createMemberAccount?.({ displayName: 'Ngm' }) ?? null;
    sync.dispose();
    const userId = made?.userId ?? server.t.db.prepare("SELECT user_id FROM accounts WHERE badge IS NULL OR badge <> 'owner'").get()?.user_id;
    expect(await signInCode(m, OWNER_SERVER, first.saved.id, userId)).toBeNull(); // يدخل قبل الإزالة

    m.residency.removeServerFromDevice(first.saved.id); // «إزالة الخادم من الجهاز»: الخادم لا يعلم، والعضوية باقية ACTIVE
    await new Promise((r) => setTimeout(r, 0));
    const again = await joinViaScreen(m, OWNER_SERVER);
    const signIn = await signInCode(m, OWNER_SERVER, first.saved.id, userId);
    expect({ joinError: again.error, signIn }).toEqual({ joinError: '', signIn: null });
  });

  // ── المشكلة 4: «يوجد طلب معلّق من هذا الجهاز» لطلب أرسله الجهاز نفسه ──
  bug('4) a device that removed a server while its request was pending can send its request again', async () => {
    const server = await hostedServer();
    const m = await phone(server);
    const first = await joinViaScreen(m, OWNER_SERVER);
    expect(first.saved?.membershipStatus).toBe('PENDING');
    m.residency.removeServerFromDevice(first.saved.id);
    await new Promise((r) => setTimeout(r, 0));
    const again = await joinViaScreen(m, OWNER_SERVER);
    expect(again.error).toBe('');
  });
});
