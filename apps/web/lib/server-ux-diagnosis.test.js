/**
 * بلاغ المالك (4 ديسمبر 2026، Debug): الخادم الشخصي، والرجوع، والانضمام. كل اختبار يصف ما يراه المستخدم.
 * العميل الحقيقي (معالج إنشاء الخادم، شاشة الانضمام، createSync، residency) يكلّم الخادم الحقيقي (secure-index.ts على
 * SQLite بكل الترحيلات، بوابة النسخ مفعّلة). لا نموذج يقلّد الخادم.
 *
 * شُخّصت أولًا في 4d142d1 (كلها فشلت على الكود السابق)، وأُصلحت في 5 ديسمبر 2026.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseHTML } from 'linkedom';
import worker from '../../../services/sync-worker/src/secure-index.ts';
import { sqliteEnv } from '../../../services/sync-worker/src/test-d1.ts';

const VERSION_HEADERS = { 'x-vantara-channel': 'debug', 'x-vantara-platform': 'android', 'x-vantara-version': '0.0.3700' };
const ANDROID_ID = '0123456789abcdef';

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

/** app.js يمرّر للمعالج getCurrentDeviceProof، وهي تفوّض deviceProofForServer (app.js لا يُستورد: يركّب التطبيق كله). */
function appDeviceProof(m) {
  const src = readFileSync(new URL('../app.js', import.meta.url), 'utf8');
  const fn = src.slice(src.indexOf('function getCurrentDeviceProof('), src.indexOf('\n}\n', src.indexOf('function getCurrentDeviceProof(')));
  expect(fn).toContain('deviceProofForServer(serverId, url)');
  expect(src).toContain('getDeviceProof: getCurrentDeviceProof');
  return ({ serverId, url }) => m.sync.deviceProofForServer(serverId, url);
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
    deviceProof: appDeviceProof(m),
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
  const pendingList = async () => { const p = await (await api('GET', '/v1/membership/pending', undefined, owner)).json(); return p.requests ?? p.content ?? []; };
  const approveAll = async () => {
    const pending = await (await api('GET', '/v1/membership/pending', undefined, owner)).json();
    for (const r of pending.requests ?? pending.content ?? []) await api('POST', '/v1/membership/decide', { requestId: r.request_id ?? r.requestId, decision: 'approve' }, owner);
  };
  return { ...server, api, approveAll, pendingList };
}

afterEach(() => {
  vi.doUnmock('./config.js');
  delete globalThis.Capacitor;
});

describe('بلاغ 4 ديسمبر: الخادم الشخصي، الرجوع، والانضمام', () => {
  // ── المشكلة 1: صاحب الخادم لا يدخل حسابه في خادمه بعد إنشائه مباشرة ──
  it('1) owner who just created their own server signs straight into their own account', async () => {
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

  it('1b) same, on an older install that still holds the shared legacy credential', async () => {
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
  it('2) the owner of a server is never asked to wait for the owner’s approval of their own account', async () => {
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
  it('3) after removing a server from the device, re-joining it lets the member back into their account', async () => {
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
  it('4) a device that removed a server while its request was pending can send its request again', async () => {
    const server = await hostedServer();
    const m = await phone(server);
    const first = await joinViaScreen(m, OWNER_SERVER);
    expect(first.saved?.membershipStatus).toBe('PENDING');
    m.residency.removeServerFromDevice(first.saved.id);
    await new Promise((r) => setTimeout(r, 0));
    const again = await joinViaScreen(m, OWNER_SERVER);
    expect(again.error).toBe('');
  });
  // ── المشكلة 5: جوال عضو مُسحت بيانات تطبيقه ──
  // كان الخادم يرد «عضو بالفعل» (المعرّف نفسه والاعتماد ضاع)، وكان هذا الاختبار `it.fails` حتى يقرر المالك.
  // القرار (5 ديسمبر 2026): لكل خادم معرّف جهاز خاص يُنشأ مع الاعتماد، فالتطبيق الممسوح جهاز جديد يطلب ويتنظر المالك.
  it('5) a member whose app data was cleared joins again and waits for the owner, instead of «عضو بالفعل»', async () => {
    const server = await hostedServer();
    const m = await phone(server);
    await joinViaScreen(m, OWNER_SERVER);
    await server.approveAll();
    const cleared = await phone(server); // تخزين جديد فارغ، ANDROID_ID نفسه
    const again = await joinViaScreen(cleared, OWNER_SERVER);
    expect(again.error).toBe('');
    expect(again.saved?.membershipStatus).toBe('PENDING');
  });

  // كان 5b يطلب رسالة «مُسحت بيانات التطبيق» بدل «عضو بالفعل»: لم يعد هناك رفض أصلًا (5). الحقيقة الآن عند المالك:
  // يرى طلبًا من جهاز جديد غير الجهاز العضو، والعضو القديم باقٍ حتى يخرجه هو، فلا يأخذ أحد عضوية غيره بمعرّفه.
  it('5b) the owner sees the cleared phone as a new device asking to join; the old membership is not taken over', async () => {
    const server = await hostedServer();
    const m = await phone(server);
    const first = await joinViaScreen(m, OWNER_SERVER);
    await server.approveAll();
    const oldId = m.storage.getItem(`vantara.device.id:${first.saved.id}`);
    expect(oldId).toMatch(/^d-/);
    const again = await joinViaScreen(await phone(server), OWNER_SERVER);
    expect(again.error).not.toContain('عضو');
    const pending = await server.pendingList();
    expect(pending).toHaveLength(1);
    // المالك لا يرى المعرّف (خصوصية)؛ الخادم يحفظه مع الطلب
    const asking = server.t.db.prepare('SELECT device_id FROM membership_requests WHERE request_id = ?').get(pending[0].request_id)?.device_id;
    expect(asking).toMatch(/^d-/);
    expect(asking).not.toBe(oldId);
    expect(server.t.db.prepare('SELECT status FROM server_memberships WHERE device_id = ?').get(oldId)?.status).toBe('ACTIVE');
  });

  // ── المشكلة 6: مالك الخادم أعاد تثبيت التطبيق: لا أحد يوافق على رجوعه غيره ──
  it('6) the owner of a personal server who reinstalled gets back into their own account with their Cloudflare token', async () => {
    const server = realWorker();
    const storage = memoryStorage();
    storage.setItem('vantara.device.id', `android:${ANDROID_ID}`);
    storage.setItem('vantara.device.legacyOrigins.v1', '[]');
    const m = await phone(server, { storage });
    const created = await createOwnServer(server, m);
    const ownerId = created.bootstrap.user.userId;
    delete server.t.env.VANTARA_BOOTSTRAP_SECRET; // المعالج يحذفه بعد التأسيس

    const reinstalled = await phone(server); // تثبيت جديد: الاعتماد ضاع
    // كان الانضمام يُرفض برسالة «استرجع ملكيته». الآن (5 ديسمبر 2026) التثبيت الجديد جهاز جديد لا يُرفض، فمخرج المالك
    // زر ظاهر بعد معاينة الخادم مباشرة، قبل إرسال أي طلب لا يقبله أحد غيره
    reinstalled.join.openJoinServer({ mount: document.body, initialUrl: created.server.url, fetchImpl: globalThis.fetch, onSavedPending: () => {}, onJoinedActive: () => {} });
    const dialog = document.body.lastElementChild;
    await dialog.querySelector('.vacct__create').onclick(); // معاينة فقط
    const recoverBtn = [...dialog.querySelectorAll('button')].find((b) => b.textContent.includes('استرجاع الملكية'));
    expect(recoverBtn?.hidden).toBe(false); // المخرج ظاهر على الشاشة نفسها
    expect(await signInCode(reinstalled, created.server.url, created.server.id, ownerId)).toBe('device_untrusted');

    const secrets = [];
    const cfClient = {
      resolveAccount: async () => ({ accountId: 'cf-acc', subdomain: 'ngm-309' }),
      putWorkerSecret: async (_t, { name, value }) => { server.t.env[name] = value; secrets.push(['put', name]); },
      deleteWorkerSecret: async (_t, { name }) => { delete server.t.env[name]; secrets.push(['delete', name]); },
    };
    const { recoverServerOwnership } = reinstalled.wizard;
    const saved = { id: created.server.id, url: created.server.url, name: created.server.name }; // ما تمرّره شاشة الانضمام
    const out = await recoverServerOwnership({
      apiToken: 'cf-api-token-at-least-16', server: saved, cfClient, fetchImpl: server.fetchImpl, retryDelay: async () => {},
      deviceProof: ({ serverId, url }) => reinstalled.sync.deviceProofForServer(serverId, url),
    });
    expect(out.userId).toBe(ownerId);
    expect(secrets).toEqual([['put', 'VANTARA_BOOTSTRAP_SECRET'], ['delete', 'VANTARA_BOOTSTRAP_SECRET']]);
    expect(server.t.env.VANTARA_BOOTSTRAP_SECRET).toBeUndefined(); // لا يبقى سر الاسترجاع
    expect(reinstalled.residency.listSavedServers().find((s) => s.id === saved.id)).toMatchObject({ membershipStatus: 'ACTIVE' });
    expect(await signInCode(reinstalled, created.server.url, created.server.id, ownerId)).toBeNull();
  });

  it('6b) a Cloudflare token of another account cannot recover someone else’s server', async () => {
    const m = await phone(realWorker());
    const cfClient = { resolveAccount: async () => ({ accountId: 'x', subdomain: 'someone-else' }), putWorkerSecret: vi.fn(), deleteWorkerSecret: vi.fn() };
    await expect(m.wizard.recoverServerOwnership({
      apiToken: 'cf-api-token-at-least-16', server: { id: 'srv-x', url: 'https://vantara-sync-ab12.ngm-309.workers.dev', name: 'x' },
      cfClient, deviceProof: async () => ({}),
    })).rejects.toMatchObject({ code: 'not_your_server' });
    expect(cfClient.putWorkerSecret).not.toHaveBeenCalled();
  });
});
