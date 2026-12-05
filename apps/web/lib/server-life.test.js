/**
 * حياة خادم شخصي كاملة، بالتطبيق الحقيقي على الخادم الحقيقي، كما يعيشها الناس (أمر المالك، 5 ديسمبر 2026: «جرّب كل شيء»).
 * لا خطوة تُختصر بالقاعدة: كل فعل بالدالة التي تستدعيها الشاشة (المعالج، شاشة الانضمام، createSync، لقطات الخوادم).
 * القاعدة: الأمان على قدر ما يختاره صاحب الحساب. حساب بلا حماية يُفتح؛ والمالك وحده يقرر من يدخل خادمه.
 * أي «غلط» بلا سبب يفهمه المستخدم = فشل.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseHTML } from 'linkedom';
import worker from '../../../services/sync-worker/src/secure-index.ts';
import { sqliteEnv } from '../../../services/sync-worker/src/test-d1.ts';

const VERSION_HEADERS = { 'x-vantara-channel': 'debug', 'x-vantara-platform': 'android', 'x-vantara-version': '0.0.3700' };

function memoryStorage() {
  const map = new Map();
  return { map, getItem: (k) => (map.has(k) ? map.get(k) : null), setItem: (k, v) => map.set(k, String(v)), removeItem: (k) => map.delete(k) };
}

function realWorker() {
  const t = sqliteEnv({
    VANTARA_SESSION_SECRET: 'session-secret-that-is-at-least-32-characters',
    VANTARA_IDENTITY_SECRET: 'identity-secret-for-tests-only-32-chars',
    VANTARA_DEVICE_PEPPER: 'device-pepper-for-tests-only-32-chars-x',
    ENFORCE_VERSION_GATE: '1',
    MIN_STABLE_ANDROID_VERSION: '0.0.240',
    MIN_DEBUG_ANDROID_VERSION: '0.0.3600',
  });
  const ctx = { waitUntil: () => {} };
  const refused = [];
  const fetchImpl = async (url, init = {}) => {
    const res = await worker.fetch(new Request(String(url), init), t.env, ctx);
    if (res.status === 426) refused.push(new URL(String(url)).pathname);
    return res;
  };
  return { t, fetchImpl, refused };
}

/** جوال: تخزينه الخاص ومعرّف أندرويد خاص به، والوحدات الحقيقية تُحمّل عليه كلما استُعمل. */
function device(server, androidId) {
  const storage = memoryStorage();
  return {
    storage,
    async use() {
      vi.resetModules();
      vi.doMock('./config.js', async (orig) => ({ ...(await orig()), clientVersionHeaders: () => ({ ...VERSION_HEADERS }) }));
      globalThis.localStorage = storage;
      globalThis.fetch = server.fetchImpl;
      globalThis.Capacitor = { getPlatform: () => 'android', Plugins: { SystemUi: { deviceId: async () => ({ identifier: androidId }) } } };
      const { document } = parseHTML('<html><body></body></html>');
      globalThis.document = document;
      globalThis.requestAnimationFrame = (cb) => cb(0);
      return {
        sync: await import('./sync.js'),
        residency: await import('./residency.js'),
        snapshots: await import('./server-snapshot.js'),
        join: await import('../screens/join-server.js'),
        wizard: await import('../screens/cloudflare-wizard.js'),
      };
    },
  };
}

/** يفتح التطبيق على الخادم ويشغّل fn(sync). */
async function app(dev, url, serverId, fn) {
  const m = await dev.use();
  const sync = m.sync.createSync({ baseUrl: url, serverId });
  try { return await fn(sync, m); } finally { sync.dispose(); }
}
const signIn = (dev, url, serverId, userId, options = {}) =>
  app(dev, url, serverId, (s) => s.signIn(userId, options).then(() => null, (e) => e?.code ?? e?.message ?? 'error'));

/** شاشة الانضمام الحقيقية: معاينة، ثم (إن أُذن) إرسال الطلب. يرجع ما يراه الشخص. */
async function joinScreen(dev, url, { send = true, name = 'ضيف' } = {}) {
  const m = await dev.use();
  m.join.openJoinServer({ mount: document.body, initialUrl: url, fetchImpl: globalThis.fetch, onSavedPending: () => {}, onJoinedActive: () => {} });
  const dialog = document.body.lastElementChild;
  const action = dialog.querySelector('.vacct__create');
  await action.onclick();
  const seen = () => ({
    error: dialog.querySelector('.vacct__error')?.textContent ?? '',
    action: action.textContent,
    actionDisabled: action.disabled,
    recover: [...dialog.querySelectorAll('button')].find((b) => b.textContent.includes('استرجاع الملكية') && !b.hidden) ? 'shown' : 'hidden',
  });
  const preview = seen();
  if (!send || action.disabled) return { preview, saved: null };
  const [, nameInput] = dialog.querySelectorAll('.vacct__input');
  if (nameInput) nameInput.value = name;
  await action.onclick();
  return { preview, after: seen(), saved: m.residency.listSavedServers().find((s) => s.url === url) ?? null };
}

/** ما يفعله التطبيق عند فتح قائمة الخوادم: فحص الطلبات المعلّقة. */
async function openServers(dev, url) {
  const m = await dev.use();
  await m.snapshots.createServerSnapshotManager({ fetchImpl: globalThis.fetch }).refreshServers({ force: true });
  return m.residency.listSavedServers().find((s) => s.url === url) ?? null;
}

async function createOwnServer(server, dev) {
  const m = await dev.use();
  const cfClient = {
    resolveAccount: async () => ({ accountId: 'cf-acc', subdomain: 'hat-309' }),
    ensureD1: async () => ({ id: 'd1' }),
    applyMigrations: async () => {},
    deployWorker: async (_t, { workerSlug, secrets }) => {
      Object.assign(server.t.env, secrets);
      return { url: `https://${workerSlug}.hat-309.workers.dev` };
    },
    putWorkerSecret: async (_t, { name, value }) => { server.t.env[name] = value; },
    deleteWorkerSecret: async (_t, { name }) => { delete server.t.env[name]; },
  };
  const out = await m.wizard.runCloudflareWizard({
    apiToken: 'cf-api-token-at-least-16', serverName: 'ديوانية Ĥ', username: 'hat', displayName: 'Ĥ',
    deviceProof: ({ serverId, url }) => m.sync.deviceProofForServer(serverId, url),
    cfClient, fetchImpl: globalThis.fetch, retryDelay: async () => {},
  });
  return { ...out, cfClient };
}

afterEach(() => {
  vi.doUnmock('./config.js');
  delete globalThis.Capacitor;
});

describe('a personal server, from creation to a reinstalled owner', () => {
  it('every step a person takes works, with the protection each account owner chose and nothing more', async () => {
    const server = realWorker();
    const hat = device(server, 'a000000000000001');
    const created = await createOwnServer(server, hat);
    const { url, id: sid } = created.server;
    const ownerId = created.bootstrap.user.userId;
    delete server.t.env.VANTARA_BOOTSTRAP_SECRET; // المعالج يحذفه بعد التأسيس
    const owner = (fn) => app(hat, url, sid, async (s, m) => { await s.signIn(ownerId); return fn(s, m); });
    const approveAll = (decision = 'approve') => owner(async (s) => {
      const list = await s.pendingMembershipRequests();
      for (const r of list) expect((await s.decideMembershipRequest(r.request_id ?? r.requestId, decision)).ok).toBe(true);
      return list;
    });
    const step = (name, value, expected) => expect(value, name).toEqual(expected);

    // 1. المالك أنشأ خادمه ودخل حسابه فورًا
    step('owner enters right after creating', await signIn(hat, url, sid, ownerId), null);

    // 2. سارة تطلب الانضمام؛ المالك يرى طلبها ويقبل؛ قائمة الخوادم عندها تصير «دخول الخادم»
    const sara = device(server, 'b000000000000002');
    const asked = await joinScreen(sara, url, { name: 'سارة' });
    step('sara sends her request', { error: asked.after.error, status: asked.saved?.membershipStatus }, { error: '', status: 'PENDING' });
    const seenByOwner = await approveAll();
    step('the owner sees who asks', seenByOwner.map((r) => r.display_name ?? r.displayName), ['سارة']);
    step('sara is in', (await openServers(sara, url))?.membershipStatus, 'ACTIVE');

    // 3. سارة تنشئ حسابها وتدخله، ثم تحميه برمز
    const saraId = await app(sara, url, sid, async (s) => (await s.createMemberAccount({ displayName: 'سارة' })).data?.account?.userId);
    expect(saraId).toBeTruthy();
    step('sara opens her new account', await signIn(sara, url, sid, saraId), null);
    step('sara sets a PIN', await app(sara, url, sid, async (s) => { await s.signIn(saraId); return (await s.setPin('2468')).ok; }), true);

    // 4. جوال سارة الجديد: المالك يقبله، وحسابها يطلب رمزها لأنها اختارت ذلك، وبالرمز يُفتح
    const saraNew = device(server, 'c000000000000003');
    step('new phone asks', (await joinScreen(saraNew, url, { name: 'سارة' })).after.error, '');
    await approveAll();
    step('new phone admitted', (await openServers(saraNew, url))?.membershipStatus, 'ACTIVE');
    const listed = await app(saraNew, url, sid, async (s) => (await s.memberAccounts()).accounts.map((a) => a.userId ?? a.user_id));
    expect(listed, 'sara finds her account on the new phone').toContain(saraId);
    step('her PIN is asked, as she chose', await signIn(saraNew, url, sid, saraId), 'pin_required');
    step('with her PIN it opens', await signIn(saraNew, url, sid, saraId, { pin: '2468' }), null);

    // 5. سارة تزيل الرمز: جوال آخر يُقبل فيفتح حسابها مباشرة، وهي ترى تنبيهًا بسيطًا وتخرجه بـ«لست أنا»
    step('sara removes her PIN', await app(sara, url, sid, async (s) => { await s.signIn(saraId, { pin: '2468' }); return (await s.removePin('2468')).ok; }), true);
    const other = device(server, 'd000000000000004');
    await joinScreen(other, url, { name: 'جهاز' });
    await approveAll();
    await openServers(other, url);
    step('a no-code account opens directly', await signIn(other, url, sid, saraId), null);
    const notice = await app(sara, url, sid, async (s) => { await s.signIn(saraId); return s.securityEvents(); });
    // تنبيهان: جوالها الجديد (بالرمز) وهذا الجهاز؛ الأحدث أولًا
    step('sara is told each new device that opened her account', notice.map((e) => e.kind), ['device_added', 'device_added']);
    expect(notice[0].at).toBeGreaterThanOrEqual(notice[1].at);
    step('«لست أنا»', await app(sara, url, sid, async (s) => { await s.signIn(saraId); return (await s.undoSecurityEvent(notice[0].id)).ok; }), true);
    step('that device is out', await signIn(other, url, sid, saraId), 'device_revoked');
    step('sara’s own phones are untouched', [await signIn(sara, url, sid, saraId), await signIn(saraNew, url, sid, saraId)], [null, null]);

    // 6. المالك يرفض غريبًا: الغريب يُقال له بوضوح
    const stranger = device(server, 'e000000000000005');
    await joinScreen(stranger, url, { name: 'غريب' });
    await approveAll('reject');
    const rejected = await openServers(stranger, url);
    expect(rejected?.membershipStatus ?? 'REMOVED', 'the stranger is not let in').not.toBe('ACTIVE');
    // ما يراه على بطاقة الخادم: طلبه لم يُقبل (لا «انتهت العضوية»، فلم يكن عضوًا)، وزر طلب جديد
    const card = await (async () => {
      const m = await stranger.use();
      const { screenServersGate } = await import('../screens/accounts.js');
      const again = [];
      screenServersGate({ mount: (node) => document.body.append(node), onEnterServer: () => {}, onJoinServer: (u) => again.push(u), onCreateServer: () => {} });
      const text = document.body.textContent;
      [...document.body.querySelectorAll('button')].find((b) => b.textContent.includes('أرسل طلبًا جديدًا'))?.onclick?.();
      return { told: text.includes('لم يقبل مالك الخادم طلبك'), wrong: text.includes('انتهت العضوية'), again, m };
    })();
    step('the stranger is told the truth', { told: card.told, wrong: card.wrong, again: card.again }, { told: true, wrong: false, again: [url] });
    step('a new request can be sent', (await joinScreen(stranger, url, { name: 'غريب' })).after.error, '');
    await approveAll('reject');

    // 7. المالك يقفل الانضمام: من يفتح الرابط يرى «مقفول» قبل أن يكتب شيئًا
    step('owner closes joining', await owner(async (s) => (await s.updateServerMeta({ name: 'ديوانية Ĥ', joinPolicy: 'closed' })).ok), true);
    const late = device(server, 'f000000000000006');
    const closed = await joinScreen(late, url);
    step('closed is said plainly', { action: closed.preview.action, disabled: closed.preview.actionDisabled, said: closed.preview.error.length > 0 }, { action: 'الانضمام مقفول', disabled: true, said: true });

    // 8. المالك أعاد تثبيت التطبيق: يجد زر الاسترجاع على شاشة الانضمام، ويسترجع بمفتاح Cloudflare ويدخل حسابه
    const hatAgain = device(server, 'a000000000000001'); // الجوال نفسه، بيانات التطبيق مُسحت
    const back = await joinScreen(hatAgain, url, { send: false });
    step('the way back is on the screen', back.preview.recover, 'shown');
    const m = await hatAgain.use();
    const recovered = await m.wizard.recoverServerOwnership({
      apiToken: 'cf-api-token-at-least-16', server: { id: sid, url, name: 'ديوانية Ĥ' }, cfClient: created.cfClient,
      fetchImpl: globalThis.fetch, retryDelay: async () => {},
      deviceProof: ({ serverId, url: u }) => m.sync.deviceProofForServer(serverId, u),
    });
    step('ownership recovered', recovered.userId, ownerId);
    step('the owner is back in', await signIn(hatAgain, url, sid, ownerId), null);
    step('no recovery secret left on the server', server.t.env.VANTARA_BOOTSTRAP_SECRET, undefined);

    // وفي الأخير: من كان داخلًا ما زال داخلًا، ولا نداء رُفض لنقص ترويسات النسخة
    step('sara still enters', await signIn(sara, url, sid, saraId), null);
    step('no call refused for missing version headers', server.refused, []);
  }, 60_000);
  it('a password set, changed and forgotten (back in with the PIN), protection removed, and app data cleared: the account always opens', async () => {
    const server = realWorker();
    const hat = device(server, 'a100000000000001');
    const created = await createOwnServer(server, hat);
    const { url, id: sid } = created.server;
    const ownerId = created.bootstrap.user.userId;
    const approveAll = () => app(hat, url, sid, async (s) => {
      await s.signIn(ownerId);
      for (const r of await s.pendingMembershipRequests()) expect((await s.decideMembershipRequest(r.request_id ?? r.requestId, 'approve')).ok).toBe(true);
    });
    const admitted = async (dev) => {
      expect((await joinScreen(dev, url, { name: 'نورة' })).after.error).toBe('');
      await approveAll();
      expect((await openServers(dev, url))?.membershipStatus).toBe('ACTIVE');
    };
    const step = (name, value, expected) => expect(value, name).toEqual(expected);
    const nora = device(server, 'b100000000000002');
    await admitted(nora);
    const noraId = await app(nora, url, sid, async (s) => (await s.createMemberAccount({ displayName: 'نورة' })).data?.account?.userId);
    const onNora = (fn, options = {}) => app(nora, url, sid, async (s) => { await s.signIn(noraId, options); return fn(s); });

    step('PIN', await onNora(async (s) => (await s.setPin('1357')).ok), true);
    step('password', await onNora(async (s) => (await s.setPassword('nora-pass-1', undefined, '1357')).ok, { pin: '1357' }), true);
    step('change password', await onNora(async (s) => (await s.setPassword('nora-pass-2', 'nora-pass-1')).ok, { pin: '1357' }), true);
    // نسيت كلمة المرور: على جوالها، برمزها، تضع كلمة جديدة
    step('forgot password, PIN sets a new one', await onNora(async (s) => (await s.setPassword('nora-pass-3', undefined, '1357')).ok, { pin: '1357' }), true);
    step('her phone opens with her PIN', await signIn(nora, url, sid, noraId, { pin: '1357' }), null);

    // جوال جديد: ما اختارته من حماية يُطلب، وبه يُفتح
    const second = device(server, 'c100000000000003');
    await admitted(second);
    step('new phone: password asked', await signIn(second, url, sid, noraId), 'password_required');
    step('new phone: opens with password and PIN', await signIn(second, url, sid, noraId, { password: 'nora-pass-3', pin: '1357' }), null);

    // تزيل الحماية كلها: الدخول المباشر يعود
    step('remove password', await onNora(async (s) => (await s.removePassword('nora-pass-3')).ok, { pin: '1357' }), true);
    step('remove PIN', await onNora(async (s) => (await s.removePin('1357')).ok, { pin: '1357' }), true);
    const third = device(server, 'd100000000000004');
    await admitted(third);
    step('no protection: opens directly', await signIn(third, url, sid, noraId), null);

    // مسحت بيانات التطبيق على جوالها: جهاز جديد للخادم، يُقبل ويرجع لحسابه
    const cleared = device(server, 'b100000000000002');
    await admitted(cleared);
    const found = await app(cleared, url, sid, async (s) => (await s.memberAccounts()).accounts.map((a) => a.userId ?? a.user_id));
    expect(found, 'her account is in the list').toContain(noraId);
    step('back in her account after clearing data', await signIn(cleared, url, sid, noraId), null);
    step('no call refused for missing version headers', server.refused, []);
  }, 60_000);
});

