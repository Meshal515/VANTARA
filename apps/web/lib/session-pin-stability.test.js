import { afterEach, describe, expect, it, vi } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import { createSync } from './sync.js';

const USER = { userId: 'u-stability-1', username: 'meshal', displayName: 'Meshal', pinDigits: 4 };
const DEVICE = 'android:0123456789abcdef';
const CREDENTIAL = 'cred-stability-at-least-32-chars-0001';
const clients = [];

function createStorage(initial = []) {
  const map = new Map(initial);
  return {
    map,
    api: {
      getItem: (k) => (map.has(k) ? map.get(k) : null),
      setItem: (k, v) => map.set(k, String(v)),
      removeItem: (k) => map.delete(k),
    },
  };
}

function setup(initialLocal = []) {
  const store = createStorage([
    ['vantara.device.id', DEVICE],
    ['vantara.device.credential', CREDENTIAL],
    ['vantara.public-views.v1', '1'],
    ['vantara.private-usage.v1', '1'],
    ...initialLocal,
  ]);
  vi.stubGlobal('localStorage', store.api);
  vi.stubGlobal('sessionStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} });
  vi.stubGlobal('indexedDB', new IDBFactory());
  const open = async (opts = {}) => {
    const sync = createSync({ baseUrl: 'https://sync.test', ...opts });
    clients.push(sync);
    await sync.ready;
    return sync;
  };
  return { store, open };
}

afterEach(() => {
  for (const c of clients.splice(0)) c.dispose();
  vi.unstubAllGlobals();
});

describe('إصلاح تسجيل الخروج التلقائي وتكرار طلب PIN', () => {
  it('توحيد تجديد الجلسة (Single-Flight): 5 طلبات متزامنة بعد انتهاء 15 دقيقة تصدر /v1/session مرة واحدة فقط ولا تسجل خروجًا', async () => {
    const { open } = setup();
    let sessionCalls = 0;
    let activeToken = 'tok-1';

    vi.stubGlobal('fetch', vi.fn(async (url, opts = {}) => {
      const path = new URL(url).pathname;
      if (path === '/v1/session') {
        sessionCalls += 1;
        await new Promise((r) => setTimeout(r, 15));
        activeToken = `tok-${sessionCalls + 1}`;
        return Response.json({ token: activeToken, user: USER, pinGrant: sessionCalls === 1 ? 'grant-1' : undefined });
      }
      if (opts.headers?.authorization !== `Bearer ${activeToken}`) {
        return Response.json({ error: 'unauthorized' }, { status: 401 });
      }
      if (path === '/v1/pulse') return Response.json({ rev: 0 });
      if (path === '/v1/presence') return Response.json({ people: [] });
      return Response.json({ cursor: 0, changes: {}, more: false });
    }));

    const sync = await open();
    await sync.signIn(USER.userId, { pin: '2580' });
    expect(sessionCalls).toBe(1);
    expect(sync.signedIn).toBe(true);
    expect(sync.locked).toBe(false);

    // Simulate 15-minute token expiry on server
    activeToken = 'tok-expired-on-server';

    // Fire 5 concurrent authenticated calls simultaneously
    await Promise.all([
      sync.pulse(),
      sync.beat({ status: 'ONLINE', screen: 'HOME' }),
      sync.presence(),
      sync.pull(),
      sync.refreshSession(),
    ]);

    // Single-flight mutex ensures only ONE refresh call happened (total 2: signIn + 1 refresh)
    expect(sessionCalls).toBe(2);
    expect(sync.signedIn).toBe(true);
    expect(sync.locked).toBe(false);
    expect(sync.user?.userId).toBe(USER.userId);
  });

  it('رد 426 update_required أثناء refreshSession لا يمسح token ولا pinGrant ولا يسبب خروجًا تلقائيًا', async () => {
    const { open } = setup();
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ token: 'tok-1', user: USER, pinGrant: 'grant-1' })));
    const sync = await open();
    await sync.signIn(USER.userId, { pin: '2580' });

    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ error: 'update_required', minVersion: '0.0.999' }, { status: 426 })));
    await expect(sync.refreshSession()).rejects.toMatchObject({ status: 426, code: 'update_required' });

    // Session & PIN grant MUST survive 426!
    expect(sync.signedIn).toBe(true);
    expect(sync.locked).toBe(false);
    expect(sync.authorizationHeader).toBe('Bearer tok-1');
  });

  it('فقدان localStorage للـdeviceCredential يستعيده من IndexedDB دون توليد سر جديد أو طرد المستخدم', async () => {
    const { store, open } = setup();
    const seenCredentials = [];
    vi.stubGlobal('fetch', vi.fn(async (url, opts = {}) => {
      const body = opts.body ? JSON.parse(opts.body) : {};
      if (body.deviceCredential) seenCredentials.push(body.deviceCredential);
      return Response.json({ token: 'tok-1', user: USER, pinGrant: 'grant-1' });
    }));

    const first = await open();
    await first.signIn(USER.userId, { pin: '2580' });
    // Wait a tick for IndexedDB writeDevice to complete
    await new Promise((r) => setTimeout(r, 20));
    first.dispose();

    // Simulate WebView evicting every device credential from localStorage (the shared one and this server's own)
    for (const key of [...store.map.keys()]) if (key.startsWith('vantara.device.credential')) store.map.delete(key);
    store.map.delete('vantara.device.id');

    const second = await open();
    await second.refreshSession();
    // the device moved once to its own credential for this server (credential migration); the eviction restores
    // that same credential from IndexedDB instead of generating a new one
    expect(seenCredentials).toHaveLength(2);
    expect(seenCredentials[1]).toBe(seenCredentials[0]);
    expect(second.signedIn).toBe(true);
    expect(second.locked).toBe(false);
  });

  it('Safe Exit: وصول lifecycle=DELETED لصاحب الجلسة الحالي لا يمسح صفوف مكتبته وتقدمه الشخصية من المرآة', async () => {
    const { open } = setup();
    vi.stubGlobal('fetch', vi.fn(async (url) => {
      const path = new URL(url).pathname;
      if (path === '/v1/session') return Response.json({ token: 'tok-1', user: USER, pinGrant: 'grant-1' });
      if (path.startsWith('/v1/sync')) {
        return Response.json({
          cursor: 10,
          more: false,
          changes: {
            library: [{ user_id: USER.userId, series_ref: 'one-piece', title: 'One Piece', added_at: 1000 }],
            accounts: [{ user_id: USER.userId, username: 'meshal', lifecycle: 'DELETED' }],
          },
        });
      }
      return Response.json({});
    }));

    const sync = await open();
    await sync.signIn(USER.userId, { pin: '2580' });
    await sync.pull();

    // Personal library row MUST still exist for Safe Exit!
    const myLib = sync.rows('library', (r) => r.user_id === USER.userId);
    expect(myLib).toHaveLength(1);
    expect(myLib[0].series_ref).toBe('one-piece');
  });

  it('الوضع المحلي (localMode) يعمل بصفر طلبات شبكة ويحفظ البيانات معزولة في IndexedDB', async () => {
    const { open } = setup();
    const fetchSpy = vi.fn(async () => { throw new Error('network_forbidden_in_local_mode'); });
    vi.stubGlobal('fetch', fetchSpy);

    const localSync = await open({ baseUrl: '', localMode: true });
    await localSync.enterLocalAccount({ userId: 'local:acc-1', displayName: 'حسابي المحلي' });
    await localSync.enqueue('library.add', { seriesRef: 'berserk', title: 'Berserk' });
    await localSync.pull();
    await localSync.push({ force: true });
    await localSync.pulse();
    await localSync.beat({ status: 'ONLINE' });

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(localSync.signedIn).toBe(true);
    expect(localSync.rows('library', (r) => r.series_ref === 'berserk')).toHaveLength(1);
  });

  it('Rollback Write Safety: الكتابات الجديدة على الخادم الافتراضي ngm-main تبقى مقروءة على مفتاح userId الأصلي بعد التراجع', async () => {
    const { open } = setup();
    vi.stubGlobal('fetch', vi.fn(async (url) => {
      const path = new URL(url).pathname;
      if (path === '/v1/session') return Response.json({ token: 'tok-1', user: USER, pinGrant: 'grant-1' });
      return Response.json({ cursor: 0, changes: {}, more: false });
    }));

    // New version client running with serverId: 'ngm-main'
    const upgraded = await open({ serverId: 'ngm-main' });
    await upgraded.signIn(USER.userId, { pin: '2580' });
    await upgraded.enqueue('library.add', { seriesRef: 'vagabond', title: 'Vagabond' });
    await new Promise((r) => setTimeout(r, 30));
    upgraded.dispose();

    // Rolled-back client (legacy version without serverId) reopens and reads the SAME accountStore key!
    const rolledBack = await open();
    expect(rolledBack.user?.userId).toBe(USER.userId);
    expect(rolledBack.rows('library', (r) => r.series_ref === 'vagabond')).toHaveLength(1);
    expect(rolledBack.pendingWrites).toBeGreaterThanOrEqual(1);
  });
});
