/**
 * «إدارة الخادم» كما يضغطها المالك (أمر المالك، 23 ديسمبر 2026: «ابي 0bugs بالذات هناك»): الشاشات الحقيقية، وcreateSync
 * الحقيقي، على Worker الحقيقي بقاعدة SQLite وكل الهجرات. الحكم على ما يظهر على الشاشة وما تغيّر على الخادم معًا.
 */
import fs from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseHTML } from 'linkedom';
import worker from '../../../services/sync-worker/src/secure-index.ts';
import { sqliteEnv } from '../../../services/sync-worker/src/test-d1.ts';
import { createSheetController } from './sheet-lifecycle.js';
import { createOwnerPanel } from './shell/owner-panel.js';
import { createSocial } from './shell/social.js';

const HEADERS = { 'x-vantara-channel': 'debug', 'x-vantara-platform': 'android', 'x-vantara-version': '0.0.3700' };
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
const until = async (check, what) => {
  for (let i = 0; i < 400; i += 1) { const v = check(); if (v) return v; await tick(5); }
  throw new Error(`لم يظهر: ${what} — على الشاشة: ${document.body.textContent.slice(0, 400)}`);
};

/** خادم فيه مالك وعضوان، والمالك داخل بجلسته؛ online يقطع الشبكة ويعيدها. */
async function serverWithOwner() {
  const t = sqliteEnv({
    VANTARA_SESSION_SECRET: 'session-secret-that-is-at-least-32-characters',
    VANTARA_IDENTITY_SECRET: 'identity-secret-for-tests-only-32-chars',
    VANTARA_DEVICE_PEPPER: 'device-pepper-for-tests-only-32-chars-x',
    ENFORCE_VERSION_GATE: '1', MIN_STABLE_ANDROID_VERSION: '0.0.240', MIN_DEBUG_ANDROID_VERSION: '0.0.3600',
  });
  const net = { online: true, calls: [] };
  const map = new Map();
  globalThis.localStorage = { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => map.set(k, String(v)), removeItem: (k) => map.delete(k) };
  globalThis.Capacitor = { getPlatform: () => 'android', Plugins: { SystemUi: { deviceId: async () => ({ identifier: 'a000000000000001' }) } } };
  globalThis.fetch = async (url, init = {}) => {
    if (!net.online) throw new TypeError('Failed to fetch');
    net.calls.push(new URL(String(url)).pathname);
    return worker.fetch(new Request(String(url), init), t.env, { waitUntil: () => {} });
  };
  vi.resetModules();
  vi.doMock('../lib/config.js', async (orig) => ({ ...(await orig()), clientVersionHeaders: () => ({ ...HEADERS }) }));
  const { createSync, deviceProofForServer } = await import('../lib/sync.js');
  const wizard = await import('../screens/cloudflare-wizard.js');
  const made = await wizard.runCloudflareWizard({
    apiToken: 'cf-api-token-at-least-16', serverName: 'الديوانية', username: 'owner', displayName: 'المالك',
    deviceProof: ({ serverId, url }) => deviceProofForServer(serverId, url), fetchImpl: globalThis.fetch, retryDelay: async () => {},
    cfClient: {
      resolveAccount: async () => ({ accountId: 'acc', subdomain: 'test' }), ensureD1: async () => ({ id: 'd1' }), applyMigrations: async () => {},
      deployWorker: async (_t, { workerSlug, secrets }) => { Object.assign(t.env, secrets); return { url: `https://${workerSlug}.test.workers.dev` }; },
      putWorkerSecret: async (_t, { name, value }) => { t.env[name] = value; }, deleteWorkerSecret: async (_t, { name }) => { delete t.env[name]; },
    },
  });
  const sync = createSync({ baseUrl: made.server.url, serverId: made.server.id });
  await sync.signIn(made.bootstrap.user.userId);
  const db = t.db;
  const old = Date.now() - 40 * 86_400_000;
  for (const [id, name] of [['11111111-1111-4111-8111-111111111111', 'سارة'], ['22222222-2222-4222-8222-222222222222', 'نورة']]) {
    db.prepare("INSERT INTO accounts (user_id, username, created_at, rev, lifecycle) VALUES (?, ?, ?, 1, 'ACTIVE')").run(id, `user_${id[0]}`, old);
    db.prepare('INSERT INTO profiles (user_id, display_name, rev) VALUES (?, ?, 1)').run(id, name);
  }
  const life = (n) => db.prepare('SELECT lifecycle, suspended_at FROM accounts WHERE username = ?').get(`user_${n}`);
  const ask = (id, name) => db.prepare("INSERT INTO membership_requests (request_id, device_id, request_secret_hash, display_name, status, created_at, expires_at) VALUES (?, ?, 'h', ?, 'PENDING', ?, ?)").run(id, `dev-${id}`, name, Date.now(), Date.now() + 86_400_000);
  return { sync, net, db, life, ask, url: made.server.url };
}

/** الشاشات الحقيقية فوق ورقة حقيقية. */
async function screens(sync, url = 'https://s.test') {
  const { document } = parseHTML('<html><body class="v35"><div id="sheet" hidden><div id="body"></div></div></body></html>');
  globalThis.document = document;
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
  const toasts = [];
  const sheet = createSheetController(document.querySelector('#sheet'), document.querySelector('#body'), { exitMs: 0 });
  const ctx = { el, sync, toast: (x) => toasts.push(x), iAmOwner: () => true, timeAgo: () => 'أمس', openSheet: sheet.open, closeSheet: sheet.close, deps: {}, state: {} };
  ctx.doubleConfirm = createSocial(ctx).doubleConfirm;
  const owner = createOwnerPanel(ctx);
  const { createServerManage } = await import('./shell/server-manage.js').catch(() => ({}));
  const manage = createServerManage?.({ ...ctx, avatarNode: () => el('span'), canManage: () => true, serverUrl: () => url });
  const text = () => (document.querySelector('#sheet').hasAttribute('hidden') ? '' : document.querySelector('#body').textContent);
  const find = (label) => [...document.querySelectorAll('#body button')].find((b) => b.textContent.includes(label) && !b.disabled);
  const press = async (label) => { (await until(() => find(label), `زر «${label}»`)).onclick(); await tick(); };
  /** يمرّ بالتأكيدين كما يفعل المالك (الزر الأخير مقفل 450 م.ث عمدًا). */
  const confirm = async (first, last) => { await press(first); await press(last); };
  return { owner, manage, text, press, confirm, find, toasts, sheet };
}

afterEach(() => { vi.doUnmock('../lib/config.js'); delete globalThis.Capacitor; });

describe('إدارة الخادم على خادم حقيقي', () => {
  it('المالك يدير عضوًا من القائمة: إيقاف وإرجاع ومفتاح وأرشفة، وكل مرة تظهر الحال الجديدة', async () => {
    const s = await serverWithOwner();
    const ui = await screens(s.sync);
    await ui.owner.openAdminPanel();
    await until(() => ui.text().includes('3 من 10'), 'عدد الأعضاء');
    await ui.press('سارة');
    await ui.press('إيقاف الحساب مؤقتًا');
    await until(() => ui.text().includes('موقوف'), 'حال موقوف');
    expect(s.life(1).suspended_at).toBeTruthy();
    await ui.press('إرجاع الحساب');
    await until(() => ui.find('إيقاف الحساب مؤقتًا'), 'رجوع زر الإيقاف');
    expect(s.life(1).suspended_at).toBeNull();
    await ui.press('مفتاح استعادة');
    await until(() => document.querySelector('.vs-code-card code')?.textContent.length >= 6, 'المفتاح');
    await ui.press('أرشفة');
    await until(() => ui.text().includes('مؤرشف'), 'حال مؤرشف');
    await ui.press('كل الأعضاء');
    await until(() => ui.text().includes('2 من 10'), 'المقعد تحرر');
    s.sync.dispose();
  }, 30_000);

  it('الحذف يقول الحقيقة (بعد ساعة) ويرجع المالك للقائمة، والتراجع فيها يعيد الحساب', async () => {
    const s = await serverWithOwner();
    const ui = await screens(s.sync);
    await ui.owner.openAdminPanel();
    await ui.press('نورة');
    await until(() => ui.find('حذف الحساب'), 'زر الحذف');
    expect(ui.text()).not.toMatch(/بلا رجوع|لا يمكن التراجع|نهائيًا من الخادم/);
    await ui.press('حذف الحساب');
    await ui.confirm('متابعة الحذف', 'حذف بعد ساعة');
    await until(() => ui.text().includes('يُحذف بعد'), 'الموعد في القائمة بعد التأكيد');
    expect(ui.toasts.at(-1)).toBe('يُحذف نورة بعد ساعة');
    expect(s.life(2).lifecycle).toBe('PENDING_DELETE');
    await ui.press('نورة');
    await ui.press('تراجع عن الحذف');
    await until(() => ui.find('إيقاف الحساب مؤقتًا'), 'الحساب رجع');
    expect(s.life(2).lifecycle).toBe('ACTIVE');
    s.sync.dispose();
  }, 30_000);

  it('بلا اتصال: يُقال ذلك ومعه «حاول مجددًا»، ولا يُعلن نجاح لم يحدث', async () => {
    const s = await serverWithOwner();
    const ui = await screens(s.sync);
    s.net.online = false;
    await ui.owner.openAdminPanel();
    await until(() => ui.text().includes('لا يوجد اتصال بالخادم'), 'سبب الفشل');
    s.net.online = true;
    await ui.press('حاول مجددًا');
    await ui.press('سارة');
    await until(() => ui.find('إنهاء العضوية'), 'إجراءات العضو');
    await ui.press('إنهاء العضوية');
    await ui.press('متابعة الإنهاء');
    s.net.online = false;
    await ui.press('إنهاء العضوية');
    await until(() => ui.toasts.length, 'رسالة');
    expect(ui.toasts.at(-1)).toContain('لا يوجد اتصال');
    expect(s.life(1).lifecycle).toBe('ACTIVE');
    s.sync.dispose();
  }, 30_000);

  it('الدعوات: إنشاء ثم إلغاء، وإلغاء فشل لا يقول «أُلغيت»', async () => {
    const s = await serverWithOwner();
    const ui = await screens(s.sync, s.url);
    ui.manage.openServerInvitesSheet();
    await until(() => ui.text().includes('لا توجد روابط'), 'قائمة فارغة من رد ناجح');
    await ui.press('إنشاء رابط دعوة');
    await until(() => ui.text().includes('استُعمل 0 من 5'), 'الرابط الجديد');
    expect(ui.text()).toContain('ينتهي خلال 7 أيام');
    expect(document.querySelector('.vs-code-card code').textContent).toContain(`${s.url}/?invite=`);
    await ui.press('إلغاء');
    await ui.press('متابعة');
    s.net.online = false;
    await ui.press('ألغِ الرابط');
    await until(() => ui.toasts.at(-1)?.includes('لا يوجد اتصال'), 'سبب فشل الإلغاء');
    expect(ui.toasts).not.toContain('أُلغيت الدعوة');
    // القائمة نفسها بلا اتصال: createSync الحقيقي يرمي مع strict، ويبقى [] لمن لا يطلبه
    await until(() => ui.find('حاول مجددًا'), 'فشل التحميل لا «لا توجد روابط»');
    expect(ui.text()).not.toContain('لا توجد روابط');
    for (const list of [s.sync.listServerInvites, s.sync.pendingMembershipRequests]) {
      expect(await list()).toEqual([]);
      await expect(list({ strict: true })).rejects.toThrow();
    }
    s.net.online = true;
    s.ask('r1', 'ضيف');
    expect((await s.sync.pendingMembershipRequests({ strict: true })).map((r) => r.display_name)).toEqual(['ضيف']);
    s.sync.dispose();
  }, 30_000);
});

describe('طلبات الانضمام', () => {
  const requests = [{ request_id: 'r1', display_name: 'سارة' }];

  it('خادم لا يردّ ليس «لا توجد طلبات»', async () => {
    const ui = await screens({ pendingMembershipRequests: async ({ strict } = {}) => { if (strict) throw new TypeError('Failed to fetch'); return []; } });
    ui.manage.openMembershipRequestsSheet();
    await until(() => ui.find('حاول مجددًا'), 'زر الإعادة');
    expect(ui.text()).toContain('لا يوجد اتصال');
    expect(ui.text()).not.toContain('لا توجد طلبات');
  });

  it('رفض أو قبول انقطع في منتصفه: السبب يظهر، والزران يعودان، والطلب باقٍ', async () => {
    const ui = await screens({ pendingMembershipRequests: async () => requests, decideMembershipRequest: async () => { throw new TypeError('Failed to fetch'); } });
    ui.manage.openMembershipRequestsSheet();
    await ui.press('رفض');
    await until(() => ui.toasts.length, 'رسالة');
    expect(ui.toasts).toEqual(['لا يوجد اتصال بالخادم. لم يتغيّر شيء']);
    expect([Boolean(ui.find('قبول')), Boolean(ui.find('رفض'))]).toEqual([true, true]);
  });

  it('ضغطة «قبول» تقفل «رفض» حتى يردّ الخادم: لا قراران متعاكسان', async () => {
    let answer;
    const sent = [];
    const ui = await screens({ pendingMembershipRequests: async () => requests, decideMembershipRequest: (_id, d) => { sent.push(d); return new Promise((r) => { answer = r; }); } });
    ui.manage.openMembershipRequestsSheet();
    await ui.press('قبول');
    expect(ui.find('رفض')).toBeUndefined();
    answer({ ok: true });
    await until(() => ui.toasts.length, 'رسالة');
    expect(sent).toEqual(['approve']);
  });

  it('العدد المنتظر يُسأل عنه مرة في الدقيقة ولو أُعيد رسم الإعدادات عشر مرات', async () => {
    const pendingMembershipRequests = vi.fn(async () => requests);
    const ui = await screens({ pendingMembershipRequests });
    const counts = await Promise.all(Array.from({ length: 10 }, () => ui.manage.pendingCount(1_000_000)));
    expect(counts).toEqual(Array(10).fill(1));
    expect(pendingMembershipRequests).toHaveBeenCalledTimes(1);
  });
});

describe('صفحة «إدارة الخادم»', () => {
  const shell = fs.readFileSync(new URL('./shell.js', import.meta.url), 'utf8');
  const refresh = /function refreshSettings\(\) \{([\s\S]*?)\n  \}/.exec(shell)?.[1] ?? '';
  const run = (state, page, wide = false) => {
    const renderSettings = vi.fn();
    new Function('tune', 'onSettings', 'wideSettings', 'state', 'currentPage', 'renderSettings', refresh)({ isTune: (id) => id === 'languages' }, () => ['settings', 'settingsPane'].includes(page), () => wide, state, () => page, renderSettings);
    return renderSettings.mock.calls.length;
  };

  it('صورة رفضها الخادم (400 invalid_avatar): يُقال إن الصورة هي السبب، لا «حاول مجددًا»', async () => {
    const { manageError } = await import('./shell/server-manage.js');
    expect(manageError({ ok: false, status: 400, data: { error: 'invalid_avatar' } }, 'تعذّر حفظ الاسم والصورة. حاول مجددًا')).toBe('الخادم لم يقبل هذه الصورة. اختر صورة أخرى');
    expect(manageError({ ok: false, status: 403, data: { error: 'owner_password_required' } })).toContain('كلمة مرور المالك');
  });
  it('خبر من الخلفية (ترجمة، تشخيص) لا يمسح اسم خادم يُكتب، ويحدّث بقية الصفحات', () => {
    expect(refresh, 'refreshSettings موجودة').toContain('renderSettings()');
    expect(run({ settingsPane: 'serverManage' }, 'settingsPane')).toBe(0);
    expect(run({ settingsWide: 'serverManage' }, 'settings', true)).toBe(0);
    expect(run({ settingsPane: 'translation' }, 'settingsPane')).toBe(1);
    // صفحات الضبط تحدّث نفسها
    expect(run({ settingsPane: 'languages' }, 'settingsPane')).toBe(0);
    expect(run({ settingsPane: 'serverManage' }, 'settings')).toBe(1);
    expect(run({ settingsPane: 'translation' }, 'home')).toBe(0);
    const translation = shell.slice(shell.indexOf('translationJobs.subscribe('), shell.indexOf('translationJobs.subscribe(') + 900);
    expect(translation).toContain('refreshSettings();');
    expect(translation).not.toMatch(/if \(onSettings\(\)\) renderSettings\(\)/);
  });
});
