/**
 * رحلات حقيقية: العميل الحقيقي (createSync، شاشة الانضمام، مدير اللقطات) يكلّم الخادم الحقيقي (secure-index.ts على
 * SQLite بكل الترحيلات) بلا شبكة وبلا نموذج يقلّد الخادم. بوابة النسخ مفعّلة: أي نداء بلا ترويسات يُحسب خطأً.
 *
 * يمنع رجوع أعطال 4 ديسمبر 2026 بحالتها الحقيقية لا المتخيّلة:
 * - Stable و«VANTARA اختبار» على جوال واحد (ANDROID_ID واحد) يُسقط كل منهما ثقة الآخر.
 * - شاشة الانضمام بلا ترويسات النسخة ← 426 ← «تعذّر الوصول».
 * - طلب انضمام للخادم النشط نفسه لا يُفحص فيبقى «بانتظار الموافقة».
 * - جهاز قديم (اعتماد مشترك) يُقفل بعد فصل الاعتماد لكل خادم.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseHTML } from 'linkedom';
import worker, { hashDeviceSecret } from '../../../services/sync-worker/src/secure-index.ts';
import { sqliteEnv } from '../../../services/sync-worker/src/test-d1.ts';
import { createAccount, updatePin } from '../../../services/sync-worker/src/accounts.ts';

const PEPPER = 'device-pepper-for-tests-only-32-chars-x';
const IDENTITY = 'identity-secret-for-tests-only-32-chars';
const BOOTSTRAP = 'bootstrap-secret-for-tests-only-32-chars';
const BASE = 'https://srv.test';
const ANDROID_ID = '0123456789abcdef';
const VERSION_HEADERS = { 'x-vantara-channel': 'stable', 'x-vantara-platform': 'android', 'x-vantara-version': '0.0.243' };

function memoryStorage() {
  const map = new Map();
  return { map, getItem: (k) => (map.has(k) ? map.get(k) : null), setItem: (k, v) => map.set(k, String(v)), removeItem: (k) => map.delete(k) };
}

/** خادم VANTARA حقيقي في الذاكرة، ومعه سجل كل رد 426 (نداء بلا ترويسات). */
async function realServer() {
  const t = sqliteEnv({
    VANTARA_SESSION_SECRET: 'session-secret-that-is-at-least-32-characters',
    VANTARA_IDENTITY_SECRET: IDENTITY,
    VANTARA_DEVICE_PEPPER: PEPPER,
    VANTARA_BOOTSTRAP_SECRET: BOOTSTRAP,
    ENFORCE_VERSION_GATE: '1',
    MIN_STABLE_ANDROID_VERSION: '0.0.240',
    MIN_DEBUG_ANDROID_VERSION: '0.0.3600',
  });
  const refused = [];
  const ctx = { waitUntil: () => {} };
  const state = { rotateDown: 0, loseReply: null };
  const fetchImpl = async (url, init = {}) => {
    const path = new URL(String(url)).pathname;
    if (path === '/v1/device/rotate' && state.rotateDown > 0) { state.rotateDown--; throw new TypeError('network down'); }
    const req = new Request(String(url), init);
    // العميل نفسه يُحاسَب: كل نداء يحمل النسخة، ولو كان مسارًا يسمح به الخادم بلاها
    if (!req.headers.get('x-vantara-version')) refused.push(`${init.method ?? 'GET'} ${path} (no version headers)`);
    const res = await worker.fetch(req, t.env, ctx);
    if (res.status === 426) refused.push(`${init.method ?? 'GET'} ${path}`);
    // انقطاع في منتصف الخطوة: الخادم نفّذها، وردّه لم يصل
    if (state.loseReply === path) { state.loseReply = null; throw new TypeError('connection lost'); }
    return res;
  };
  const api = (method, path, body, headers = {}) => worker.fetch(new Request(`${BASE}${path}`, {
    method, body: body === undefined ? null : JSON.stringify(body), headers: { 'content-type': 'application/json', ...VERSION_HEADERS, ...headers },
  }), t.env, ctx);
  const boot = await (await api('POST', '/v1/server/bootstrap', {
    serverId: 'srv-main', serverName: 'العيال', username: 'owner_main', displayName: 'المالك',
    deviceId: 'owner-device-000001', deviceCredential: 'owner-credential-at-least-32-chars-01',
  }, { 'x-vantara-bootstrap-secret': BOOTSTRAP })).json();
  const ownerAuth = { authorization: `Bearer ${boot.token}` };
  async function approveAll() {
    const res = await api('GET', '/v1/membership/pending', undefined, ownerAuth);
    const pending = await res.json();
    if (process.env.JDEBUG) console.log('PENDING', res.status, JSON.stringify(pending));
    for (const r of pending.requests ?? pending.content ?? []) {
      const d = await api('POST', '/v1/membership/decide', { requestId: r.request_id ?? r.requestId, decision: 'approve' }, ownerAuth);
      if (process.env.JDEBUG) console.log('DECIDE', d.status, await d.clone().text());
    }
  }
  return { t, fetchImpl, api, refused, state, approveAll, ownerAuth };
}

/** تطبيق على جوال: تخزينه الخاص، وما يعطيه الأصلي لحزمته (SystemUiPlugin.deviceId). */
function phoneApp(native) {
  const storage = memoryStorage();
  const live = [];
  async function modules(server) {
    vi.resetModules();
    vi.doMock('./config.js', async (orig) => ({ ...(await orig()), clientVersionHeaders: () => ({ ...VERSION_HEADERS }) }));
    globalThis.localStorage = storage;
    globalThis.fetch = server.fetchImpl;
    // كما يرد SystemUiPlugin.deviceId فعلًا: { identifier } بـ16 خانة ست عشرية، فيصير المعرّف android:<id>
    globalThis.Capacitor = { getPlatform: () => 'android', Plugins: { SystemUi: { deviceId: async () => (typeof native === 'string' ? { identifier: native } : native) } } };
    const { document } = parseHTML('<html><body></body></html>');
    globalThis.document = document;
    globalThis.requestAnimationFrame = (cb) => cb(0);
    return {
      sync: await import('./sync.js'),
      join: await import('../screens/join-server.js'),
      snapshots: await import('./server-snapshot.js'),
      residency: await import('./residency.js'),
    };
  }
  return {
    storage,
    /** الانضمام بالشاشة الحقيقية: معاينة ثم إرسال الطلب. */
    async requestToJoin(server) {
      const m = await modules(server);
      m.join.openJoinServer({ mount: document.body, initialUrl: BASE, fetchImpl: server.fetchImpl, onSavedPending: () => {} });
      const dialog = document.body.lastElementChild;
      const action = dialog.querySelector('.vacct__create');
      await action.onclick();
      const [, nameInput] = dialog.querySelectorAll('.vacct__input');
      if (nameInput) nameInput.value = 'عضو';
      await action.onclick();
      return m.residency.listSavedServers()[0];
    },
    /** فحص الطلبات المعلّقة كما يفعل التطبيق، والخادم المنضم إليه هو النشط. */
    async checkPending(server, activeId) {
      const m = await modules(server);
      const mgr = m.snapshots.createServerSnapshotManager({ fetchImpl: server.fetchImpl });
      await mgr.refreshServers({ force: true });
      return m.residency.listSavedServers()[0];
    },
    /** تشغيل التطبيق ثم الدخول إلى حساب برمزه. يرجع رمز الخطأ أو null. */
    async signIn(server, serverId, userId, pin, password) {
      const m = await modules(server);
      const sync = m.sync.createSync({ baseUrl: BASE, serverId });
      live.push(sync);
      try { await sync.signIn(userId, { ...(pin ? { pin } : {}), ...(password ? { password } : {}) }); return sync.user?.userId === userId ? null : 'no_user'; }
      catch (error) { return error?.code ?? error?.message ?? 'error'; }
      finally { sync.dispose(); }
    },
    /** الدخول بخيارات signIn كاملة (مثل «نسيت الرمز»). يرجع رمز الخطأ أو null. */
    async signInWith(server, serverId, userId, options) {
      const m = await modules(server);
      const sync = m.sync.createSync({ baseUrl: BASE, serverId });
      live.push(sync);
      try { await sync.signIn(userId, options); return sync.user?.userId === userId ? null : 'no_user'; }
      catch (error) { return error?.code ?? error?.message ?? 'error'; }
      finally { sync.dispose(); }
    },
    /** يفتح التطبيق بلا دخول (جلسته المحفوظة كما هي، ولو مقفلة) ثم يشغّل `fn(sync)`. */
    async withApp(server, serverId, fn) {
      const m = await modules(server);
      const sync = m.sync.createSync({ baseUrl: BASE, serverId });
      live.push(sync);
      try { await sync.ready; return await fn(sync); } finally { sync.dispose(); }
    },
    /** يفتح التطبيق ويدخل الحساب ثم يشغّل `fn(sync, modules)` على جلسة حية. */
    async withSession(server, serverId, userId, pin, fn) {
      const m = await modules(server);
      const sync = m.sync.createSync({ baseUrl: BASE, serverId });
      live.push(sync);
      try {
        await sync.signIn(userId, pin ? { pin } : {});
        return await fn(sync, { backup: await import('./backup.js') });
      } finally { sync.dispose(); }
    },
    /** المعرّف الذي يعرفه الخادم لهذا الجهاز: معرّف الخادم المثبّت، وإلا القديم المشترك (session-store.js: storedDeviceIdFor). */
    deviceId: (serverId = 'srv-main') => storage.getItem(`vantara.device.id:${serverId}`) ?? storage.getItem('vantara.device.id'),
    /**
     * حالة جوال انضم بنسخة قبل 5 ديسمبر 2026: الانضمام أنشأ اعتمادًا خاصًا بالخادم وأرسل المعرّف القديم. النسخة الجديدة
     * تجد الاعتماد فتُبقي المعرّف القديم (deviceIdFor: known). يُوضع الاعتماد قبل الانضمام فيسلك الانضمام طريق النسخة القديمة.
     */
    asOldBuild(serverId = 'srv-main') {
      storage.setItem(`vantara.device.credential:${serverId}`, `old-build-credential-${Math.random().toString(36).slice(2)}-0000000000`);
      return this;
    },
  };
}

async function memberAccount(server, username) {
  // حساب قائم بحماية PIN: صاحبه يرجع إليه برمزه («كنت هنا من قبل»)
  const created = await createAccount(server.t.env, Date.now(), { username, displayName: username });
  const userId = created.account?.userId;
  if (!userId) throw new Error(`account setup failed: ${JSON.stringify(created)}`);
  const pin = await updatePin(server.t.env, Date.now(), userId, 'owner-device-000001', { action: 'set', pin: '2468' });
  if (!pin.ok) throw new Error(`pin setup failed: ${JSON.stringify(pin)}`);
  return userId;
}

/** «كنت هنا من قبل»: طلب انضمام بالشاشة، قبول المالك، فحص الطلب، ثم الدخول بالرمز. */
async function returnToAccount(server, app, userId) {
  const saved = await app.requestToJoin(server);
  expect(saved?.membershipStatus).toBe('PENDING');
  await server.approveAll();
  const after = await app.checkPending(server, saved.id); // الخادم المنضم إليه هو النشط على الجهاز
  expect(after.membershipStatus).toBe('ACTIVE');
  expect(await app.signIn(server, saved.id, userId, '2468')).toBeNull();
  return saved.id;
}

// PRNG ثابت البذرة: كل فشل يُعاد كما هو
function rng(seed) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; };
}

afterEach(() => {
  vi.doUnmock('./config.js');
  delete globalThis.Capacitor;
});

describe('real journeys against the real server', () => {
  it('join the active server, owner approves, the app sees it and returns to the account with its PIN; no call is refused for missing version headers', async () => {
    const server = await realServer();
    const userId = await memberAccount(server, 'returning_member');
    const app = phoneApp({ identifier: ANDROID_ID });
    await returnToAccount(server, app, userId);
    expect(server.refused).toEqual([]);
  });

  it('an approval whose one-time member token was lost (cut off after delivery) still completes, never stuck on «بانتظار الموافقة»', async () => {
    const server = await realServer();
    const userId = await memberAccount(server, 'lost_token_member');
    const app = phoneApp({ identifier: ANDROID_ID });
    const saved = await app.requestToJoin(server);
    await server.approveAll();
    // الرمز سُلّم مرة ثم ضاع: قراءة الحالة بنفس سر الطلب تستهلكه
    const consumed = await server.api('GET', `/v1/membership/status?requestId=${saved.requestId}`, undefined, { 'x-vantara-request-secret': saved.requestSecret });
    expect((await consumed.json()).memberToken).toBeTruthy();
    const after = await app.checkPending(server, saved.id);
    expect(after.membershipStatus).toBe('ACTIVE');
    expect(await app.signIn(server, saved.id, userId, '2468')).toBeNull();
    expect(server.refused).toEqual([]);
  });

  it('a Passport restored through the real server keeps its original dates, judges every write, and shows names for works outside the library', async () => {
    const server = await realServer();
    const userId = await memberAccount(server, 'passport_member');
    const app = phoneApp({ identifier: ANDROID_ID });
    const serverId = await returnToAccount(server, app, userId);
    const day = 86_400_000;
    const t0 = Date.now() - 50 * day;
    const passport = {
      format: 'vantara.passport', version: 1, report: { dropped: {} }, extensions: null,
      data: {
        library: [{ seriesRef: 'ext:solo', title: 'سولو', coverUrl: 'https://img.example/s.jpg', sourceId: 'src#1', addedAt: t0 }],
        collections: [], completions: [], ratings: [], marks: [], settings: {},
        progress: [{ chapterKey: 'ext:other#n:3', seriesRef: 'ext:other', page: 7, ratio: 0.5, updatedAt: t0 + day }],
        positions: [], views: [{ seriesRef: 'ext:solo', viewedAt: t0 + 2 * day }],
        works: [{ seriesRef: 'ext:other', title: 'عمل خارج المكتبة', coverUrl: 'https://img.example/o.jpg' }],
      },
    };
    const out = await app.withSession(server, serverId, userId, '2468', async (sync, { backup }) => {
      const result = await backup.restorePassport(passport, sync, { spaceKey: `${serverId}:${userId}`, snapshotStore: { save: async () => true, latest: async () => null } });
      return result;
    });
    expect(out).toMatchObject({ ok: true, rejected: {} });
    const row = (sql, ...args) => server.t.db.prepare(sql).get(...args);
    expect(row('SELECT added_at FROM library WHERE user_id = ? AND series_ref = ?', userId, 'ext:solo')).toMatchObject({ added_at: t0 });
    expect(row('SELECT updated_at FROM progress WHERE user_id = ? AND chapter_key = ?', userId, 'ext:other#n:3')).toMatchObject({ updated_at: t0 + day });
    expect(row('SELECT viewed_at FROM work_views WHERE user_id = ? AND series_ref = ?', userId, 'ext:solo')).toMatchObject({ viewed_at: t0 + 2 * day });
    expect(row('SELECT title FROM works WHERE series_ref = ?', 'ext:other')).toMatchObject({ title: 'عمل خارج المكتبة' });
    expect(server.refused).toEqual([]);
  });

  it('Stable and the test app on one phone never evict each other, across hundreds of random interleavings', async () => {
    const server = await realServer();
    const userId = await memberAccount(server, 'two_apps_owner');
    const stable = phoneApp({ identifier: ANDROID_ID });
    const debug = phoneApp({ identifier: 'fedcba9876543210', shared: ANDROID_ID });
    // كما على جوال المالك: التطبيقان شغّالان من قبل، وكلاهما يحمل معرّف أندرويد المشترك
    stable.storage.setItem('vantara.device.id', `android:${ANDROID_ID}`);
    debug.storage.setItem('vantara.device.id', `android:${ANDROID_ID}`);
    // انضمّا بالنسخة القديمة بالمعرّف المشترك نفسه: هذه حالة جوال المالك التي كان كل تطبيق فيها يطرد الآخر
    const serverId = await returnToAccount(server, stable.asOldBuild(), userId);
    await returnToAccount(server, debug.asOldBuild(), userId);
    expect(stable.deviceId()).toBe(`android:${ANDROID_ID}`);
    expect(stable.deviceId()).not.toBe(debug.deviceId());
    const random = rng(20261204);
    const apps = [stable, debug];
    for (let step = 0; step < 300; step++) {
      const app = apps[Math.floor(random() * 2)];
      const code = await app.signIn(server, serverId, userId, '2468');
      expect(code, `step ${step}: ${app === stable ? 'stable' : 'debug'}`).toBeNull();
    }
    expect(server.refused).toEqual([]);
  }, 120_000);

  it('Stable and the test app joining fresh (5 Dec 2026) are two devices to the server, each with its own id, and never evict each other', async () => {
    const server = await realServer();
    const userId = await memberAccount(server, 'two_fresh_apps');
    const stable = phoneApp({ identifier: ANDROID_ID });
    const debug = phoneApp({ identifier: 'fedcba9876543210', shared: ANDROID_ID });
    stable.storage.setItem('vantara.device.id', `android:${ANDROID_ID}`);
    debug.storage.setItem('vantara.device.id', `android:${ANDROID_ID}`);
    const serverId = await returnToAccount(server, stable, userId);
    await returnToAccount(server, debug, userId);
    for (const app of [stable, debug]) expect(app.deviceId(serverId)).toMatch(/^d-[0-9a-f-]{36}$/);
    expect(stable.deviceId(serverId)).not.toBe(debug.deviceId(serverId));
    // الخادم يعرفهما جهازين: صفّا ثقة للحساب، لا صف واحد يتبادلانه
    const rows = server.t.db.prepare('SELECT device_id FROM trusted_devices WHERE user_id = ? AND revoked_at IS NULL').all(userId).map((r) => r.device_id);
    expect(rows).toEqual(expect.arrayContaining([stable.deviceId(serverId), debug.deviceId(serverId)]));
    const random = rng(20261205);
    for (let step = 0; step < 60; step++) {
      const app = random() < 0.5 ? stable : debug;
      expect(await app.signIn(server, serverId, userId, '2468'), `step ${step}`).toBeNull();
    }
    expect(server.refused).toEqual([]);
  }, 60_000);

  // تغيّر مقصود (قرار المالك، 30 ديسمبر 2026: «من دخل الخادم مرة فهو فيه»): وضع كلمة المرور كان يُخرج كل جهاز آخر
  it('setting or changing a password puts nobody out; a new device types it once, and its PIN is only for the account picker', async () => {
    const server = await realServer();
    const userId = await memberAccount(server, 'pw_member');
    const phoneA = phoneApp('android-phone-a-0001');
    const phoneB = phoneApp('android-phone-b-0002');
    const serverId = await returnToAccount(server, phoneA, userId);
    await returnToAccount(server, phoneB, userId);
    const set = await phoneA.withSession(server, serverId, userId, '2468', (sync) => sync.setPassword('first-password-1', null, '2468'));
    expect(set.ok).toBe(true);
    // الجهازان الداخلان كما كانا: لا كلمة مرور تُطلب من أيهما، الآن ولا بعد مهلة «لست أنا»
    const { completeSecurityEvents, UNDO_WINDOW_MS } = await import('../../../services/sync-worker/src/security-events.ts');
    await completeSecurityEvents(server.t.env, Date.now() + UNDO_WINDOW_MS + 1000);
    expect(await phoneA.signIn(server, serverId, userId, '2468')).toBeNull();
    expect(await phoneB.signIn(server, serverId, userId, '2468')).toBeNull();

    const phoneC = phoneApp('android-phone-c-0003');
    const joined = await phoneC.requestToJoin(server);
    await server.approveAll();
    await phoneC.checkPending(server, joined.id);
    expect(await phoneC.signIn(server, serverId, userId, '2468')).toBe('password_required');
    expect(await phoneC.signIn(server, serverId, userId, null, 'first-password-1')).toBeNull();
    expect(await phoneC.signIn(server, serverId, userId, '2468')).toBeNull();

    // نسي كلمة السر: من جهاز داخل، PIN يكفي لكلمة جديدة، والبقية داخلون
    const reset = await phoneB.withSession(server, serverId, userId, '2468', (sync) => sync.setPassword('second-password-2', null, '2468'));
    expect(reset.ok).toBe(true);
    await completeSecurityEvents(server.t.env, Date.now() + 2 * UNDO_WINDOW_MS);
    for (const phone of [phoneA, phoneB, phoneC]) expect(await phone.signIn(server, serverId, userId, '2468')).toBeNull();

    // اختار صاحب الحساب إخراج البقية: يُقال لهم ما يلزم (كلمة المرور)، لا «لست في هذا الخادم»
    await phoneB.withSession(server, serverId, userId, '2468', (sync) => sync.setPassword('third-password-3', 'second-password-2', null, { signOutOthers: true }));
    await completeSecurityEvents(server.t.env, Date.now() + 4 * UNDO_WINDOW_MS);
    expect(await phoneB.signIn(server, serverId, userId, '2468')).toBeNull();
    expect(await phoneA.signIn(server, serverId, userId, '2468')).toBe('password_required');
    expect(await phoneA.signIn(server, serverId, userId, null, 'third-password-3')).toBeNull();
    expect(server.refused).toEqual([]);
  });

  it('«my devices» lists every device on the account; removing a lost phone ends its session and its saved PIN permission', async () => {
    const server = await realServer();
    const userId = await memberAccount(server, 'devices_member');
    const phoneA = phoneApp('android-phone-a-0101');
    const phoneB = phoneApp('android-phone-b-0202');
    const serverId = await returnToAccount(server, phoneA, userId);
    await returnToAccount(server, phoneB, userId);
    // B يدخل ويحتفظ بإذن PIN (يدخل لاحقًا بلا رمز)
    expect(await phoneB.signIn(server, serverId, userId, '2468')).toBeNull();
    expect(await phoneB.signIn(server, serverId, userId)).toBeNull();

    const listed = await phoneA.withSession(server, serverId, userId, '2468', (sync) => sync.listDevices());
    expect(listed.devices).toHaveLength(2);
    expect(listed.devices.filter((d) => d.current)).toHaveLength(1);
    expect(listed.devices.every((d) => d.platform === 'android' && /^[0-9a-f]{24}$/.test(d.ref))).toBe(true);
    expect(JSON.stringify(listed)).not.toContain('android-phone-b-0202'); // معرّف الجهاز نصف برهانه: لا يُكشف

    const lost = listed.devices.find((d) => !d.current);
    const own = listed.devices.find((d) => d.current);
    const out = await phoneA.withSession(server, serverId, userId, '2468', async (sync) => [await sync.revokeDevice(own.ref), await sync.revokeDevice(lost.ref)]);
    expect(out[0].data?.error).toBe('current_device');
    expect(out[1].ok).toBe(true);
    // B خرج: إذنه القديم لا يدخله، ويلزمه PIN من جديد
    expect(await phoneB.signIn(server, serverId, userId)).toBe('pin_required');
    const after = await phoneA.withSession(server, serverId, userId, '2468', (sync) => sync.listDevices());
    expect(after.devices).toHaveLength(1);
    expect(server.refused).toEqual([]);
  });

  it('a member whose membership the owner ends is told so, keeps a full Passport of their data, and every later sign-in says why', async () => {
    const server = await realServer();
    const userId = await memberAccount(server, 'ended_member');
    const phone = phoneApp('android-phone-ended-01');
    const serverId = await returnToAccount(server, phone, userId);
    const seen = await phone.withSession(server, serverId, userId, '2468', async (sync, { backup }) => {
      sync.enqueue('library.add', { seriesRef: 'manga:kept', status: 'reading' });
      await sync.push({ force: true });
      await sync.pull();
      expect(sync.membershipEnded).toBe(false);
      const ended = await server.api('POST', '/v1/admin/end-membership', { userId }, server.ownerAuth);
      expect(ended.status).toBe(200);
      await sync.pull().catch(() => {});
      const passport = await backup.collectPassport({ sync });
      return { ended: sync.membershipEnded, library: Object.values(passport.data?.library ?? sync.rows('library')).map((r) => r.series_ref ?? r.seriesRef) };
    });
    expect(seen.ended).toBe(true);
    expect(seen.library).toContain('manga:kept');
    expect(await phone.signIn(server, serverId, userId, '2468')).toBe('membership_ended');
    expect(server.refused).toEqual([]);
  });

  it('forgot the PIN: the password lets the owner in, the PIN is cleared to be set again; a wrong password does not', async () => {
    const server = await realServer();
    const userId = await memberAccount(server, 'forgot_pin');
    const phone = phoneApp('android-phone-forgot-01');
    const serverId = await returnToAccount(server, phone, userId);
    expect((await phone.withSession(server, serverId, userId, '2468', (sync) => sync.setPassword('my-password-1', null, '2468'))).ok).toBe(true);
    // على جهاز آخر لنفس الحساب (أو بعد تبديل الحساب): الرمز منسي
    const other = phoneApp('android-phone-forgot-02');
    await returnToAccount(server, other, userId).catch(() => {});
    expect(await other.signInWith(server, serverId, userId, { password: 'wrong-password', forgotPin: true })).toBe('password_wrong');
    expect(await other.signInWith(server, serverId, userId, { password: 'my-password-1', forgotPin: true })).toBeNull();
    // الرمز أُزيل: يدخل بلا رمز حتى يضع رمزًا جديدًا (التطبيق يطلبه فورًا)
    expect(await other.signInWith(server, serverId, userId, {})).toBeNull();
    expect(server.refused).toEqual([]);
  });

  it('«not me»: a device new to the account changes the PIN; the older phone, locked out, undoes it without any code and the new device is out', async () => {
    const server = await realServer();
    const userId = await memberAccount(server, 'not_me_pin');
    const owner = phoneApp('android-owner-old-01');
    const intruder = phoneApp('android-intruder-new-01');
    const serverId = await returnToAccount(server, owner, userId);
    await returnToAccount(server, intruder, userId);
    // الجهاز الأحدث يغيّر الرمز: يُنفَّذ، ومعه مهلة «لست أنا»
    const changed = await intruder.withSession(server, serverId, userId, '2468', (sync) => sync.setPin('9999', '2468'));
    expect(changed?.ok ?? changed).toBeTruthy();
    // صاحب الحساب: رمزه القديم لا يعمل الآن
    expect(await owner.signIn(server, serverId, userId, '2468')).toBe('pin_wrong');
    // من شاشة القفل، بإثبات جهازه وحده: يرى التغيير ويلغيه
    const undone = await owner.withApp(server, serverId, async (sync) => {
      const events = await sync.securityEvents();
      // الأحدث أولًا: تغيير الرمز، ثم دخوله الحساب لأول مرة. إلغاء واحد يُخرج الجهاز ويغلق كل ما فتحه
      expect(events.map((e) => e.kind)).toEqual(['pin_set', 'device_added']);
      return sync.undoSecurityEvent(events[0].id);
    });
    expect(undone.ok).toBe(true);
    expect(await owner.signIn(server, serverId, userId, '2468')).toBeNull();
    // الجهاز الجديد خرج، والأحدث لا يرى ولا يلغي تغيير غيره
    expect(await intruder.signIn(server, serverId, userId)).not.toBeNull();
    expect(server.refused).toEqual([]);
  });

  it('a phone whose member token was replaced (the reply never arrived) still opens «who is watching», with no join request to the owner', async () => {
    const server = await realServer();
    const userId = await memberAccount(server, 'stale_token_member');
    const app = phoneApp({ identifier: ANDROID_ID });
    const serverId = await returnToAccount(server, app, userId);
    const pendingRows = () => server.t.db.prepare("SELECT COUNT(*) AS n FROM membership_requests WHERE status = 'PENDING'").get().n;
    // بدّل الحساب: خرج منه، فلا يبقى معه إلا رمز العضوية، والخادم يعرف رمزًا أحدث منه
    const servers = JSON.parse(app.storage.getItem('vantara.servers.v1'));
    const stale = 'ab'.repeat(24);
    app.storage.setItem('vantara.servers.v1', JSON.stringify(servers.map((s) => ({ ...s, memberToken: stale }))));
    const list = await app.withApp(server, serverId, async (sync) => { await sync.signOut(); return sync.accounts(); });
    expect(list.map((a) => a.userId)).toContain(userId);
    expect(JSON.parse(app.storage.getItem('vantara.servers.v1'))[0].memberToken).not.toBe(stale);
    expect(pendingRows()).toBe(0);

    // عطل عابر أثناء الاستعادة: ليس «لست في هذا الخادم»
    app.storage.setItem('vantara.servers.v1', JSON.stringify(servers.map((s) => ({ ...s, memberToken: stale }))));
    server.state.loseReply = '/v1/membership/request';
    const cut = await app.withApp(server, serverId, (sync) => sync.accounts().then(() => null, (e) => e));
    expect(cut.message).not.toBe('http_401');

    // من أنهى المالك عضويته: السبب الحقيقي، ولا يُفتح عنه طلب بلا علمه
    server.t.db.prepare("UPDATE server_memberships SET status = 'ENDED' WHERE device_id = ?").run(app.deviceId(serverId));
    const ended = await app.withApp(server, serverId, (sync) => sync.accounts().then(() => null, (e) => [e.message, e.code]));
    expect(ended).toEqual(['http_401', 'membership_ended']);
    expect(pendingRows()).toBe(0);
    expect(server.refused).toEqual([]);
  });

  it('calls together at launch while the device storage is slow: one credential, the saved one; storage that will not open creates none', async () => {
    const server = await realServer();
    const userId = await memberAccount(server, 'slow_storage_member');
    const app = phoneApp({ identifier: ANDROID_ID });
    const serverId = await returnToAccount(server, app, userId);
    const key = `vantara.device.credential:${serverId}`;
    const credential = app.storage.getItem(key);
    const { deviceProofForServer } = await import('./sync.js');
    const idb = (open) => ({ open: () => { const request = { onsuccess: null, onerror: null }; setTimeout(() => open(request), 20); return request; } });
    const record = { deviceId: app.deviceId(serverId), deviceCredential: credential };
    const db = { transaction: () => { const tx = { objectStore: () => ({ get: () => { setTimeout(() => tx.oncomplete(), 20); return { result: record }; }, put: () => { setTimeout(() => tx.oncomplete(), 20); return {}; } }) }; return tx; } };
    try {
      app.storage.removeItem(key);
      globalThis.indexedDB = idb((request) => { request.result = db; request.onsuccess(); });
      const together = await Promise.all([1, 2, 3].map(() => deviceProofForServer(serverId, BASE)));
      expect(together.map((p) => p.deviceCredential)).toEqual([credential, credential, credential]);

      app.storage.removeItem(key);
      globalThis.indexedDB = idb((request) => request.onerror());
      await expect(deviceProofForServer(serverId, BASE)).rejects.toMatchObject({ code: 'device_storage_unavailable' });
      expect(app.storage.getItem(key)).toBeNull();
      // فتح بعدها: الاعتماد نفسه، والحساب يفتح
      globalThis.indexedDB = idb((request) => { request.result = db; request.onsuccess(); });
      expect((await deviceProofForServer(serverId, BASE)).deviceCredential).toBe(credential);
      // جهاز جديد بلا نسخة: نداءان معًا يولّدان اعتمادًا واحدًا، لا اثنين يعتمد الخادم أحدهما ويحفظ الجهاز الآخر
      const empty = { transaction: () => { const tx = { objectStore: () => ({ get: () => { setTimeout(() => tx.oncomplete(), 20); return { result: null }; }, put: () => { setTimeout(() => tx.oncomplete(), 20); return {}; } }) }; return tx; } };
      globalThis.indexedDB = idb((request) => { request.result = empty; request.onsuccess(); });
      const fresh = await Promise.all([1, 2, 3].map(() => deviceProofForServer('srv-new-one', 'https://new.test')));
      expect(new Set(fresh.map((p) => p.deviceCredential)).size).toBe(1);
      expect(app.storage.getItem('vantara.device.credential:srv-new-one')).toBe(fresh[0].deviceCredential);
    } finally { delete globalThis.indexedDB; }
  });

  it('the owner on two phones: nothing is asked without a password; once one is set, the phone that was already in types it once to manage', async () => {
    const server = await realServer();
    const ownerId = server.t.db.prepare("SELECT user_id FROM accounts WHERE badge = 'owner'").get().user_id;
    const first = phoneApp('android-owner-first-01');
    first.storage.setItem('vantara.device.id:srv-main', 'owner-device-000001');
    first.storage.setItem('vantara.device.credential:srv-main', 'owner-credential-at-least-32-chars-01');
    const second = phoneApp('android-owner-second-1');
    const saved = await second.requestToJoin(server);
    await server.approveAll();
    await second.checkPending(server, saved.id);
    const asked = [];
    const manage = (app, answers = []) => app.withSession(server, saved.id, ownerId, null, async (sync) => {
      sync.setOwnerPrompt(async (verify) => {
        for (const answer of answers) { asked.push(answer); if ((await verify(answer)).ok) return true; }
        asked.push('closed');
        return false;
      });
      // قائمتان وإجراء معًا: خانة واحدة لا ثلاث
      const [panel, requests, meta] = await Promise.all([sync.adminCall('accounts'), sync.pendingMembershipRequests({ strict: true }).then(() => 200, (e) => e.status), sync.updateServerMeta({ name: 'العيال' })]);
      return [panel.status, requests, meta.status];
    });
    expect(await manage(second)).toEqual([200, 200, 200]);
    expect(await manage(first)).toEqual([200, 200, 200]);
    expect(asked).toEqual([]);

    await first.withSession(server, saved.id, ownerId, null, (sync) => sync.setPassword('owner-password-1'));
    expect(await manage(first)).toEqual([200, 200, 200]);
    expect(asked).toEqual([]);
    expect(await manage(second)).toEqual([403, 403, 403]); // أغلق الخانة: حسابه يعمل والإدارة تنتظر
    expect(asked).toEqual(['closed']);
    // إدارة من المجلس نفسه: تُطلب كلمة المرور ثم تكمل العملية وحدها
    const majlisName = () => server.t.db.prepare("SELECT name FROM majlis_meta WHERE id = 'main'").get()?.name;
    server.t.db.prepare("UPDATE trusted_devices SET owner_proof_due = 1 WHERE device_id = ?").run(second.deviceId(saved.id));
    await second.withSession(server, saved.id, ownerId, null, async (sync) => {
      sync.setOwnerPrompt(async (verify) => (await verify('owner-password-1')).ok);
      sync.enqueue('majlis.meta', { name: 'مجلس العيال' });
      await sync.push({ force: true });
      await vi.waitFor(async () => { await sync.push({ force: true }); expect(majlisName()).toBe('مجلس العيال'); });
    });
    server.t.db.prepare("UPDATE trusted_devices SET owner_proof_due = 1 WHERE device_id = ?").run(second.deviceId(saved.id));
    expect(await manage(second, ['wrong-one', 'owner-password-1'])).toEqual([200, 200, 200]);
    expect(await manage(second)).toEqual([200, 200, 200]);
    expect(asked).toEqual(['closed', 'wrong-one', 'owner-password-1']);
    // كلمة خاطئة واحدة تُحسب محاولة واحدة: كانت تُعاد كأن الجلسة انتهت، فيُقفل الحساب بثلاث محاولات لا خمس
    server.t.db.prepare("UPDATE trusted_devices SET owner_proof_due = 1 WHERE device_id = ?").run(second.deviceId(saved.id));
    expect(await manage(second, ['wrong-one'])).toEqual([403, 403, 403]);
    expect(server.t.db.prepare('SELECT failed FROM account_passwords WHERE user_id = ?').get(ownerId).failed).toBe(1);
    expect(server.refused).toEqual([]);
  });

  describe('the network drops after the server did the step, before its answer arrives: doing the step again finishes it', () => {
    const lostOnce = async (server, path, run) => {
      server.state.loseReply = path;
      const first = await run();
      expect(server.state.loseReply, `${path} لم يُستدعَ`).toBeNull();
      return first;
    };

    it('asking to join, seeing the approval, creating the account, entering it, setting a PIN and a password', async () => {
      const server = await realServer();
      const app = phoneApp('android-dropping-net-1');
      const pending = () => server.t.db.prepare("SELECT COUNT(*) AS n FROM membership_requests WHERE status = 'PENDING'").get().n;
      await lostOnce(server, '/v1/membership/request', () => app.requestToJoin(server));
      const saved = await app.requestToJoin(server);
      expect(saved.membershipStatus).toBe('PENDING');
      expect(pending()).toBe(1); // طلب واحد عند المالك لا اثنان
      await server.approveAll();
      await lostOnce(server, '/v1/membership/status', () => app.checkPending(server, saved.id));
      expect((await app.checkPending(server, saved.id)).membershipStatus).toBe('ACTIVE');

      const make = () => app.withApp(server, saved.id, (sync) => sync.createMemberAccount({ username: 'dropping', displayName: 'منقطع' }));
      expect((await lostOnce(server, '/v1/membership/account', make)).ok).toBe(false);
      const again = await make();
      expect(again.data.error).toBe('account_allowance_used'); // «أنشأت حسابك من هذا القبول من قبل. اختره من الشاشة»
      const userId = server.t.db.prepare("SELECT user_id FROM accounts WHERE username = 'dropping'").get().user_id;
      const seen = await app.withApp(server, saved.id, async (sync) => [(await sync.memberAccounts()).me.userId, (await sync.accounts()).some((a) => a.userId === userId)]);
      expect(seen).toEqual([userId, true]);

      expect(await lostOnce(server, '/v1/session', () => app.signIn(server, saved.id, userId))).not.toBeNull();
      expect(await app.signIn(server, saved.id, userId)).toBeNull();
      await lostOnce(server, '/v1/pin', () => app.withSession(server, saved.id, userId, null, (sync) => sync.setPin('2468').catch(() => null)));
      expect(await app.signIn(server, saved.id, userId, '2468')).toBeNull();
      await lostOnce(server, '/v1/account/password', () => app.withSession(server, saved.id, userId, '2468', (sync) => sync.setPassword('dropping-password-1', null, '2468').catch(() => null)));
      expect(await app.signIn(server, saved.id, userId, '2468')).toBeNull(); // الجهاز الذي وضعها يبقى داخلًا
      const second = phoneApp('android-dropping-net-2');
      const joined = await second.requestToJoin(server);
      await server.approveAll();
      await second.checkPending(server, joined.id);
      expect(await lostOnce(server, '/v1/session', () => second.signIn(server, joined.id, userId, '2468', 'dropping-password-1'))).not.toBeNull();
      expect(await second.signIn(server, joined.id, userId, '2468')).toBeNull();
      expect(server.refused).toEqual([]);
    });

    it('forgot the PIN with the owner key, and coming back with a friend’s code', async () => {
      const server = await realServer();
      const userId = await memberAccount(server, 'forgetful');
      const app = phoneApp('android-forgetful-0001');
      const serverId = await returnToAccount(server, app, userId);
      const { key } = await (await server.api('POST', '/v1/admin/pin-key', { userId }, server.ownerAuth)).json();
      await lostOnce(server, '/v1/session', () => app.signInWith(server, serverId, userId, { resetKey: key }));
      // المفتاح لمرة واحدة، والرمز زال فعلًا: الشاشة تدخله بلا رمز بدل «المفتاح غير صحيح» (accounts-return.test.js)
      expect(await app.signInWith(server, serverId, userId, { resetKey: key })).toBe('reset_key_wrong');
      expect(await app.signIn(server, serverId, userId)).toBeNull();

      await app.withSession(server, serverId, userId, null, (sync) => sync.setPassword('forgotten-password-1'));
      const ownerId = server.t.db.prepare("SELECT user_id FROM accounts WHERE badge = 'owner'").get().user_id;
      await app.withSession(server, serverId, userId, null, (sync) => sync.addTrustedMember({ trustedUserId: ownerId, password: 'forgotten-password-1' }));
      const { code } = await (await server.api('POST', '/v1/trust/issue-code', { ownerUserId: userId }, server.ownerAuth)).json();
      const fresh = phoneApp('android-forgetful-0002');
      const joined = await fresh.requestToJoin(server);
      await server.approveAll();
      await fresh.checkPending(server, joined.id);
      const recover = () => fresh.withApp(server, joined.id, (sync) => sync.recoverWithTrust({ username: 'forgetful', code }).then(() => null, (e) => e.code ?? e.message));
      expect(await lostOnce(server, '/v1/trust/recover', recover)).not.toBeNull();
      expect(await fresh.signIn(server, joined.id, userId)).toBeNull(); // الحساب انفتح له: يدخله من الشاشة
      expect(server.refused).toEqual([]);
    });
  });

  it('a member phone whose saved member token was lost (approved on an old build) still sees the accounts and opens one without a code', async () => {
    const server = await realServer();
    const created = await createAccount(server.t.env, Date.now(), { username: 'no_code_member', displayName: 'بلا رمز' });
    const noCode = created.account.userId;
    const phone = phoneApp('android-lost-token-01');
    const saved = await phone.requestToJoin(server);
    await server.approveAll();
    await phone.checkPending(server, saved.id);
    // الرمز ضاع من الجوال
    const list = JSON.parse(phone.storage.getItem('vantara.servers.v1'));
    for (const entry of list) delete entry.memberToken;
    phone.storage.setItem('vantara.servers.v1', JSON.stringify(list));
    const out = await phone.withApp(server, saved.id, async (sync) => {
      const accounts = await sync.memberAccounts();
      const user = await sync.signIn(noCode);
      return { listed: accounts.accounts.map((a) => a.userId ?? a.user_id), userId: user?.userId };
    });
    expect(out.listed).toContain(noCode);
    expect(out.userId).toBe(noCode);
    expect(JSON.parse(phone.storage.getItem('vantara.servers.v1'))[0].memberToken).toBeTruthy();
    expect(server.refused).toEqual([]);
  });

  it('upgraded Android phone with its native prefixed ID can submit, receive approval and enter a no-PIN account', async () => {
    const server = await realServer();
    const ownerId = await memberAccount(server, 'native_phone_owner');
    const created = await createAccount(server.t.env, Date.now(), { username: 'native_no_pin', displayName: 'بلا رمز' });
    const noPin = created.account.userId;
    const phone = phoneApp({ identifier: ANDROID_ID });
    phone.storage.setItem('vantara.device.id', 'android:' + ANDROID_ID);
    const serverId = await returnToAccount(server, phone.asOldBuild(), ownerId);
    expect(phone.deviceId()).toBe('android:' + ANDROID_ID);
    server.t.db.prepare('INSERT INTO trusted_devices (device_id, user_id, credential_hash, created_at, last_used_at, revoked_at) VALUES (?, ?, ?, ?, ?, NULL)')
      .run(phone.deviceId(), noPin, 'old-shared-credential-hash', 1, 1);
    await phone.withApp(server, serverId, async (sync) => {
      // قاعدة المالك (4 ديسمبر): حساب بلا رمز وثق به هذا الجهاز من قبل يدخله بلا موافقة جديدة
      await expect(sync.signIn(noPin)).resolves.toMatchObject({ userId: noPin });
      expect(sync.user?.userId).toBe(noPin);
    });
    expect(server.refused).toEqual([]);
  });

  it('the owner phone as it is now: signed in to its own account, other accounts trusted only by the old shared credential; a no-code account opens directly', async () => {
    const server = await realServer();
    const ownerId = await memberAccount(server, 'phone_owner');
    const created = await createAccount(server.t.env, Date.now(), { username: 'mansour_like', displayName: 'بلا رمز' });
    const noCode = created.account.userId;
    const phone = phoneApp('android-owner-phone-01');
    const serverId = await returnToAccount(server, phone.asOldBuild(), ownerId);
    // الثقة القديمة المشتركة: الجهاز موثوق للحساب الآخر باعتماد قديم لم يعد معه
    server.t.db.prepare('INSERT INTO trusted_devices (device_id, user_id, credential_hash, created_at, last_used_at, revoked_at) VALUES (?, ?, ?, ?, ?, NULL)')
      .run(phone.deviceId(), noCode, 'old-shared-credential-hash', 1, 1);
    if (process.env.UNBOOTSTRAPPED) server.t.db.prepare('DELETE FROM server_bootstrap').run(); // مثل خادم المالك الحقيقي
    const result = await phone.withApp(server, serverId, async (sync) => {
      const signInError = await sync.signIn(noCode).then(() => null, (e) => e?.code ?? e?.message);
      return { signInError };
    });
    // ثقته القديمة تنتقل إلى اعتماده الحالي بعضويته: يدخل مباشرة
    expect(result.signInError).toBeNull();
    expect(server.refused).toEqual([]);
  });

  describe('owner rules for sign-in (4 Dec 2026), with the real Android id shape (android:<id>)', () => {
    async function ownerPhone(native) {
      const server = await realServer();
      const ownerId = await memberAccount(server, `own_${native.slice(-4)}`);
      const pinId = await memberAccount(server, `pin_${native.slice(-4)}`);
      const noCode = (await createAccount(server.t.env, Date.now(), { username: `free_${native.slice(-4)}`, displayName: 'بلا رمز' })).account.userId;
      const phone = phoneApp(native);
      phone.storage.setItem('vantara.device.id', `android:${native}`); // التطبيق حسب معرّفه الأصلي عند الإقلاع قبل الانضمام
      const serverId = await returnToAccount(server, phone.asOldBuild(), ownerId);
      // ثقة الاعتماد المشترك القديم لحسابين آخرين على الجهاز نفسه، والتطبيق تقاعد ذلك الاعتماد
      for (const userId of [pinId, noCode]) {
        server.t.db.prepare('INSERT INTO trusted_devices (device_id, user_id, credential_hash, created_at, last_used_at, revoked_at) VALUES (?, ?, ?, ?, ?, NULL)')
          .run(phone.deviceId(), userId, 'old-shared-credential-hash', 1, 1);
      }
      return { server, serverId, phone, ownerId, pinId, noCode };
    }

    it('a device trusted before enters its no-code account directly, with no new approval, and stays signed in after a restart', async () => {
      const { server, serverId, phone, noCode } = await ownerPhone('b2f0c0ffee000001');
      expect(phone.deviceId()).toBe('android:b2f0c0ffee000001');
      expect(await phone.signIn(server, serverId, noCode)).toBeNull();
      expect(await phone.withApp(server, serverId, async (sync) => sync.signedIn && sync.user?.userId)).toBe(noCode);
      expect(server.refused).toEqual([]);
    });

    it('a device trusted before enters its PIN account with the right PIN only', async () => {
      const { server, serverId, phone, pinId } = await ownerPhone('b2f0c0ffee000002');
      expect(await phone.signIn(server, serverId, pinId)).toBe('pin_required');
      expect(await phone.signIn(server, serverId, pinId, '1111')).toBe('pin_wrong');
      expect(await phone.signIn(server, serverId, pinId, '2468')).toBeNull();
    });

    it('a revoked old trust is not carried: a device put out of a no-code account stays out', async () => {
      const { server, serverId, phone, noCode } = await ownerPhone('b2f0c0ffee000003');
      server.t.db.prepare('UPDATE trusted_devices SET revoked_at = ? WHERE device_id = ? AND user_id = ?').run(Date.now(), phone.deviceId(), noCode);
      expect(await phone.signIn(server, serverId, noCode)).toBe('device_revoked');
    });

    it('another phone with the same old trust rows but no membership gets nothing', async () => {
      const { server, serverId, noCode } = await ownerPhone('b2f0c0ffee000004');
      const stranger = phoneApp('5747a6e000000005');
      stranger.storage.setItem('vantara.device.id', 'android:5747a6e000000005');
      server.t.db.prepare('INSERT INTO trusted_devices (device_id, user_id, credential_hash, created_at, last_used_at, revoked_at) VALUES (?, ?, ?, ?, ?, NULL)')
        .run('android:5747a6e000000005', noCode, 'old-shared-credential-hash', 1, 1);
      expect(await stranger.signIn(server, serverId, noCode)).not.toBeNull();
    });
  });

  it('a phone from before the per-server credentials (shared credential trusted) migrates and keeps its account, even when the network drops mid-migration', async () => {
    for (const drops of [0, 1, 2]) {
      const server = await realServer();
      const userId = await memberAccount(server, `legacy_member_${drops}`);
      const deviceId = `android:${ANDROID_ID}`;
      const shared = `shared-legacy-credential-00000000${drops}`;
      server.t.db.prepare(`INSERT INTO trusted_devices (device_id, user_id, credential_hash, created_at, last_used_at, revoked_at)
        VALUES (?, ?, ?, 0, 0, NULL)`).run(deviceId, userId, await hashDeviceSecret(shared, PEPPER));
      const app = phoneApp({ identifier: ANDROID_ID });
      app.storage.setItem('vantara.device.id', deviceId);
      app.storage.setItem('vantara.device.credential', shared);
      app.storage.setItem('vantara.servers.v1', JSON.stringify([{ id: 'srv-main', url: BASE, name: 'العيال', membershipStatus: 'ACTIVE' }]));
      app.storage.setItem('vantara.device.credential:srv-main', 'stray-credential-made-by-240-000001'); // ما صنعته 240
      server.state.rotateDown = drops;
      for (let start = 0; start <= drops; start++) {
        expect(await app.signIn(server, 'srv-main', userId, '2468'), `drops=${drops} start=${start}`).toBeNull();
      }
      expect(await app.signIn(server, 'srv-main', userId, '2468')).toBeNull();
      expect(app.storage.getItem('vantara.device.credential')).toBeNull(); // اكتمل الترحيل وزال المسار القديم
      expect(server.refused).toEqual([]);
    }
  }, 120_000);
});
