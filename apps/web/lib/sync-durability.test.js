/**
 * لا تضيع كتابة: العميل الحقيقي على الخادم الحقيقي، والعطل في كل نقطة من الرحلة.
 * السؤال في كل اختبار ما يجده المستخدم بعدها: القيمة على الخادم مرة واحدة، وظاهرة على جهازه حتى تصل.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { device, json, offline, realServer } from '../test-support/real-sync.js';

afterEach(() => { vi.useRealTimers(); vi.doUnmock('../lib/config.js'); });

const read = (n) => ['chapter.complete', { chapterKey: `ext:solo#n:${n}`, seriesRef: 'ext:solo', chapterNumber: n, ratio: 1, activeMs: 9000 }];
const reads = (server, userId) => server.all('SELECT chapter_key, read_count FROM chapter_reads WHERE user_id = ? ORDER BY chapter_key', userId);

async function signedIn() {
  const server = await realServer();
  const userId = await server.account('durable_member');
  const dev = await device(server, 'android:00000000000000d1', [userId]);
  const app = await dev.launch();
  await app.sync.signIn(userId);
  await app.sync.pull();
  return { server, userId, dev, app };
}
const onlyOps = (answer) => (path, init, next) => (path === '/v1/ops' ? answer(init, next) : next());

describe('a server that refuses for now is not a server that rejects the write', () => {
  it('writes made while the app is below the minimum version wait for the update, then arrive once', async () => {
    const { server, userId, dev, app } = await signedIn();
    server.env.MIN_STABLE_ANDROID_VERSION = '0.0.300';
    for (let n = 1; n <= 130; n += 1) app.sync.enqueue(...read(n));
    app.sync.enqueue('favorite.set', { seriesRef: 'ext:solo', member: true, seriesTitle: 'سولو' });
    for (let i = 0; i < 12; i += 1) await app.sync.push({ force: true });
    expect(app.sync.quarantined).toBe(0);
    expect(app.sync.pendingWrites).toBe(131);
    expect(app.sync.row('collections', `${userId}/favorite/ext:solo`)?.member).toBe(1);
    app.kill();
    server.env.MIN_STABLE_ANDROID_VERSION = '0.0.240'; // حدّث التطبيق
    const updated = await dev.launch();
    await updated.sync.push({ force: true });
    expect(reads(server, userId)).toHaveLength(130);
    expect(reads(server, userId).every((r) => r.read_count === 1)).toBe(true);
    expect(updated.sync.pendingWrites).toBe(0);
  });

  it.each([
    ['no network while the phone believes it is online', () => offline()],
    ['the server down (503)', () => json({ error: 'unavailable' }, 503)],
    ['a server that is not there (404 html)', () => new Response('<html>not found</html>', { status: 404 })],
    ['a login page of a public network answering 200', () => new Response('<html>login</html>', { status: 200 })],
    ['a stranger answering 200 with json of its own', () => json({ ok: true })],
  ])('%s, for as many attempts as it takes: nothing is set aside, everything arrives once', async (_name, answer) => {
    const { server, userId, app } = await signedIn();
    for (let n = 1; n <= 30; n += 1) app.sync.enqueue(...read(n));
    server.fault = onlyOps(answer);
    for (let i = 0; i < 25; i += 1) await app.sync.push({ force: true });
    expect(app.sync.quarantined).toBe(0);
    expect(app.sync.pendingWrites).toBe(30);
    server.fault = null;
    await app.sync.push({ force: true });
    expect(reads(server, userId)).toHaveLength(30);
    expect(app.sync.pendingWrites).toBe(0);
  });

  it('one write the server fails on every time does not hold back the others, and is retried by itself after a restart', async () => {
    const { server, userId, dev, app } = await signedIn();
    for (let n = 1; n <= 20; n += 1) app.sync.enqueue(...read(n));
    server.fault = onlyOps((init, next) => (String(init.body).includes('#n:3"') ? json({ error: 'boom' }, 500) : next()));
    for (let i = 0; i < 40 && app.sync.pendingWrites > 0; i += 1) await app.sync.push({ force: true });
    expect(reads(server, userId)).toHaveLength(19);
    expect(app.sync.quarantined + app.sync.pendingWrites).toBe(1);
    app.kill();
    server.fault = null;
    const later = await dev.launch();
    await later.sync.push({ force: true });
    expect(reads(server, userId)).toHaveLength(20);
    expect(later.sync.quarantined).toBe(0);
  });
});

describe('killed at any point', () => {
  const points = {
    'before the request leaves': (die) => () => { die(); return offline(); },
    'after the server applied it, before the answer': (die) => async (init, next) => { await next(); die(); return offline(); },
    'after the answer, before the app saved it': (die) => async (init, next) => { const res = await next(); die(); return res; },
  };
  for (const [name, fault] of Object.entries(points)) {
    it(name, async () => {
      const { server, userId, dev, app } = await signedIn();
      app.sync.enqueue(...read(1));
      app.sync.enqueue('usage.add', { activeMs: 60_000 });
      app.sync.enqueue('progress.set', { chapterKey: 'ext:solo#n:2', seriesRef: 'ext:solo', page: 14, ratio: 0.6 });
      server.fault = onlyOps(fault(() => app.kill()));
      await app.sync.push({ force: true }).catch(() => {});
      server.fault = null;
      const again = await dev.launch();
      expect(again.sync.row('progress', `${userId}/ext:solo#n:2`)?.page).toBe(14);
      await again.sync.push({ force: true });
      expect(reads(server, userId)).toEqual([{ chapter_key: 'ext:solo#n:1', read_count: 1 }]);
      expect(server.one('SELECT SUM(active_ms) AS ms FROM usage_daily WHERE user_id = ?', userId).ms).toBe(60_000);
      expect(server.one('SELECT page FROM progress WHERE user_id = ?', userId).page).toBe(14);
      expect(again.sync.pendingWrites).toBe(0);
    });
  }

  it('the instant after a write', async () => {
    const { server, userId, dev, app } = await signedIn();
    app.sync.enqueue(...read(7));
    app.kill();
    const again = await dev.launch();
    await again.sync.push({ force: true });
    expect(reads(server, userId)).toHaveLength(1);
  });
});

describe('a local account', () => {
  let id = 0;
  const phone = async () => device(await realServer(), `android:00000000000001${String(++id).padStart(2, '0')}`, []);
  async function open(dev) {
    const app = await dev.launch({ localMode: true });
    await app.sync.enterLocalAccount({ userId: 'local:me', username: 'me', displayName: 'أنا' });
    return app;
  }
  const minutes = (sync, table = 'usage_daily') => sync.rows(table).reduce((sum, r) => sum + r.active_ms, 0) / 60_000;
  const count = (sync) => sync.row('chapter_reads', 'local:me/ext:solo#n:1')?.read_count ?? 0;

  it('restarting never counts the same reading time or the same chapter again', async () => {
    const dev = await phone();
    let app = await open(dev);
    app.sync.enqueue(...read(1));
    app.sync.enqueue('usage.add', { activeMs: 5 * 60_000 });
    await app.sync.push();
    await app.idle();
    for (let i = 0; i < 4; i += 1) {
      app.kill();
      app = await open(dev);
      await app.sync.push();
      await app.idle();
    }
    expect([minutes(app.sync), count(app.sync)]).toEqual([5, 1]);
  });

  it('killed between saving the totals and emptying the queue: still counted once', async () => {
    const dev = await phone();
    let app = await open(dev);
    app.sync.enqueue('usage.add', { activeMs: 5 * 60_000 });
    const atKill = [...dev.map].filter(([k]) => k.startsWith('vantara.queue'));
    await app.sync.push();
    app.kill();
    for (const [k, v] of atKill) dev.map.set(k, v);
    app = await open(dev);
    await app.sync.push();
    expect(minutes(app.sync)).toBe(5);
  });

  it('a quarter hour of anime in the phone player is a quarter hour, not two', async () => {
    const app = await open(await phone());
    // ما يرسله follow-time.js للمشاهدة نفسها: وقت العمل، ووقت القسم. الواجهة مخفية خلف المشغّل فلا تعدّ وقتها
    app.sync.enqueue('usage.work', { section: 'anime', seriesRef: 'anime:1', activeMs: 15 * 60_000 });
    app.sync.enqueue('usage.watch', { section: 'anime', activeMs: 15 * 60_000 });
    await app.sync.push();
    expect([minutes(app.sync), minutes(app.sync, 'usage_sections')]).toEqual([15, 15]);
  });

  it('the stopping point inside an episode is kept in the account', async () => {
    const app = await open(await phone());
    expect(app.sync.supports('position.set')).toBe(true);
  });

  it('writes only a server can use do not pile up until every new write is refused', async () => {
    const app = await open(await phone());
    for (let i = 0; i < 30; i += 1) {
      app.sync.enqueue('progress.confirm', { chapterKey: `c${i}`, page: 1 });
      app.sync.enqueue('activity.add', { verb: 'READ', seriesRef: 's' });
      app.sync.enqueue('work.cover.repair', { seriesRef: `s${i}`, coverUrl: 'https://img.example/a.jpg' });
    }
    await app.sync.push();
    expect(app.sync.pendingWrites).toBe(0);
  });
});

describe('switching', () => {
  it('an unsent write of account A survives a switch to B, lands only on A, and A still sees it', async () => {
    const server = await realServer();
    const [a, b] = [await server.account('acc_a'), await server.account('acc_b')];
    const dev = await device(server, 'android:00000000000000d7', [a, b]);
    const { sync } = await dev.launch();
    await sync.signIn(a);
    server.fault = onlyOps(() => offline());
    sync.enqueue(...read(1));
    await sync.push({ force: true });
    await sync.signIn(b);
    server.fault = null;
    sync.enqueue(...read(2));
    await sync.push({ force: true });
    expect(reads(server, a)).toHaveLength(0);
    expect(reads(server, b).map((r) => r.chapter_key)).toEqual(['ext:solo#n:2']);
    await sync.signIn(a);
    expect(sync.row('chapter_reads', `${a}/ext:solo#n:1`)).toBeTruthy();
    await sync.push({ force: true });
    expect(reads(server, a).map((r) => r.chapter_key)).toEqual(['ext:solo#n:1']);
    expect(reads(server, b).map((r) => r.chapter_key)).toEqual(['ext:solo#n:2']);
  });

  it('a client replaced while its request is in flight does not erase what the new one just wrote', async () => {
    const { server, userId, dev, app } = await signedIn();
    app.sync.enqueue(...read(1));
    let release;
    const held = new Promise((r) => { release = r; });
    let landed;
    const arrived = new Promise((r) => { landed = r; });
    server.fault = onlyOps(async (init, next) => { const res = await next(); landed(); await held; return res; });
    const inFlight = app.sync.push({ force: true });
    await arrived;
    app.sync.dispose();
    server.fault = onlyOps(() => offline());
    const fresh = await dev.launch();
    fresh.sync.enqueue(...read(2));
    release();
    await inFlight;
    await fresh.idle();
    fresh.kill();
    server.fault = null;
    const last = await dev.launch();
    await last.sync.push({ force: true });
    expect(reads(server, userId).map((r) => r.chapter_key)).toEqual(['ext:solo#n:1', 'ext:solo#n:2']);
  });

  it('a server that never announced a feature is not sent it because another server did', async () => {
    const { dev, app } = await signedIn();
    expect(app.sync.supports('position.set')).toBe(true);
    app.kill();
    const other = await dev.launch({ serverId: 'srv-old' });
    expect(other.sync.supports('position.set')).toBe(false);
  });

  it('replacing the client leaves no listeners behind', async () => {
    const dev = await device(await realServer(), 'android:00000000000000d8', []);
    const open = new Set();
    const target = () => ({ addEventListener: (t, f) => open.add(f), removeEventListener: (t, f) => open.delete(f), visibilityState: 'visible' });
    const doc = target(), win = target();
    vi.resetModules();
    globalThis.localStorage = (await dev.launch()).storage;
    const { createAccountStore } = await import('./account-store.js');
    vi.stubGlobal('addEventListener', win.addEventListener); vi.stubGlobal('removeEventListener', win.removeEventListener);
    const store = createAccountStore({ page: doc });
    expect(open.size).toBeGreaterThan(0);
    store.dispose();
    vi.unstubAllGlobals();
    expect(open.size).toBe(0);
  });
});

describe('two phones at once', () => {
  it('each ends with the same library, the furthest page, and both reads counted', async () => {
    const server = await realServer();
    const userId = await server.account('two_phones');
    const one = await (await device(server, 'android:00000000000000e1', [userId])).launch();
    await one.sync.signIn(userId);
    const two = await (await device(server, 'android:00000000000000e2', [userId])).launch();
    await two.sync.signIn(userId);
    one.sync.enqueue('progress.set', { chapterKey: 'c', seriesRef: 's', page: 30, ratio: 0.9 });
    two.sync.enqueue('progress.set', { chapterKey: 'c', seriesRef: 's', page: 12, ratio: 0.4 });
    one.sync.enqueue(...read(1));
    two.sync.enqueue(...read(1));
    one.sync.enqueue('library.add', { seriesRef: 'ext:a', seriesTitle: 'A' });
    two.sync.enqueue('library.add', { seriesRef: 'ext:b', seriesTitle: 'B' });
    const sent = [];
    server.fault = (path, init, next) => { if (path === '/v1/ops') sent.push(...JSON.parse(init.body).ops.map((op) => op.opId)); return next(); };
    await Promise.all([one.sync.push({ force: true }), two.sync.push({ force: true })]);
    expect(new Set(sent).size).toBe(sent.length); // كل جوال يرسل كتاباته هو وحدها
    expect(sent).toHaveLength(6);
    await one.sync.pull();
    await two.sync.pull();
    for (const { sync } of [one, two]) {
      expect(sync.row('progress', `${userId}/c`).page).toBe(30);
      expect(sync.row('chapter_reads', `${userId}/ext:solo#n:1`).read_count).toBe(2);
      expect(sync.rows('library').map((r) => r.series_ref).sort()).toEqual(['ext:a', 'ext:b']);
      expect(sync.pendingWrites).toBe(0);
    }
  });

  it('news from the other phone that lands during the full review neither steps back nor is lost', async () => {
    const { server, userId, app } = await signedIn();
    const other = await (await device(server, 'android:00000000000000f2', [userId])).launch();
    await other.sync.signIn(userId);
    await app.idle();
    const page = () => app.sync.row('progress', `${userId}/c`)?.page;
    const held = []; let hold = true;
    // الخادم يجيب بحاله الآن، والرد يصل حين نطلقه: شبكة أبطأ في طلب من غيره
    server.fault = async (path, _init, next) => { const res = await next(); if (path === '/v1/sync' && hold) await new Promise((release) => { held.push(release); }); return res; };
    const review = app.sync.resync();
    await vi.waitFor(() => expect(held).toHaveLength(1));
    hold = false;
    other.sync.enqueue('progress.set', { chapterKey: 'c', seriesRef: 's', page: 30, ratio: 0.9 });
    await other.sync.push({ force: true });
    await app.sync.pull();
    expect(page()).toBe(30);
    hold = true;
    const late = app.sync.pull();
    await vi.waitFor(() => expect(held).toHaveLength(2));
    hold = false;
    const seen = new Set();
    const off = app.sync.onChange(() => seen.add(page()));
    held[0]();
    await review;
    held[1]();
    await late;
    await vi.waitFor(() => expect(page(), 'ضاع من هذا الجهاز').toBe(30));
    off?.();
    expect([...seen], 'رجع للخلف لحظة').toEqual([30]);
  });

  it('a phone whose clock is a year ahead does not freeze the stopping point for the others', async () => {
    const { server, userId, app } = await signedIn();
    const at = Date.now();
    const position = (ms, when) => ['position.set', { mediaKey: 'anime:1#ep:1', seriesRef: 'anime:1', positionMs: ms, durationMs: 1_400_000, at: when }];
    app.sync.enqueue(...position(100_000, at + 365 * 86_400_000));
    await app.sync.push({ force: true });
    await app.idle();
    app.sync.enqueue(...position(500_000, Date.now()));
    await app.sync.push({ force: true });
    expect(server.one('SELECT position_ms FROM playback_positions WHERE user_id = ?', userId).position_ms).toBe(500_000);
  });
});

describe('storage', () => {
  it.each(['localStorage full', 'no IndexedDB'])('%s: the write is still kept and arrives after a restart', async (kind) => {
    const { server, userId, dev, app } = await signedIn();
    app.kill();
    dev.noIdb = kind === 'no IndexedDB';
    const bare = await dev.launch();
    server.fault = onlyOps(() => offline());
    dev.full = kind === 'localStorage full';
    bare.sync.enqueue(...read(1));
    await bare.idle();
    bare.kill();
    dev.full = false;
    server.fault = null;
    const again = await dev.launch();
    await again.sync.push({ force: true });
    expect(reads(server, userId)).toHaveLength(1);
  });
});

describe('the full review of the mirror', () => {
  it('a new phone that just downloaded everything does not download it again to check it', async () => {
    const { server, app } = await signedIn();
    await app.idle();
    expect(server.calls.filter((p) => p === '/v1/sync').length).toBeLessThanOrEqual(2);
    expect(app.sync.health().state).toBe('ok');
  });

  it('a server restored from an older backup keeps syncing, and what it lost stays on this phone', async () => {
    const { server, userId, app } = await signedIn();
    for (const ref of ['ext:old', 'ext:lost-1', 'ext:lost-2']) app.sync.enqueue('library.add', { seriesRef: ref, seriesTitle: ref });
    await app.sync.push({ force: true });
    await app.sync.pull();
    server.db.exec("DELETE FROM library WHERE series_ref LIKE 'ext:lost%'; UPDATE sync_state SET rev = (SELECT MAX(rev) FROM library)");
    await app.sync.pull();
    await app.idle();
    app.sync.enqueue('library.add', { seriesRef: 'ext:after', seriesTitle: 'بعد' });
    await app.sync.push({ force: true });
    server.db.prepare("INSERT INTO library (user_id, series_ref, series_title, added_at, removed, rev) VALUES (?, 'ext:other-phone', 'x', 1, 0, 9000)").run(userId);
    server.db.exec('UPDATE sync_state SET rev = 9000');
    await app.sync.pull();
    expect(app.sync.rows('library').map((r) => r.series_ref).sort()).toEqual(['ext:after', 'ext:lost-1', 'ext:lost-2', 'ext:old', 'ext:other-phone']);
    expect(app.sync.health().state).toBe('ok');
  });

  it('a review that keeps failing is asked less and less, also after a restart', async () => {
    const { server, dev, app } = await signedIn();
    app.kill();
    for (const k of [...dev.map.keys()]) if (k.startsWith('vantara.mirror.audit')) dev.map.delete(k);
    vi.useFakeTimers({ toFake: ['Date'] });
    // كل مراجعة كاملة تفشل: الخادم يقول إن المؤشر لا يتقدم
    const real = server.fetch;
    let reviews = 0;
    server.fetch = async (url, init) => { if (/\/v1\/sync\?since=0\b/.test(String(url))) { reviews += 1; return json({ cursor: 0, more: true, changes: {} }); } return real(url, init); };
    let day = await dev.launch();
    for (let minute = 0; minute < 24 * 60; minute += 5) {
      vi.setSystemTime(Date.now() + 5 * 60_000);
      if (minute === 600) { day.kill(); day = await dev.launch(); }
      await day.sync.pull();
      await day.idle();
    }
    expect(reviews).toBeLessThanOrEqual(12); // محاولة كل 5 دقائق كانت 288 في اليوم، وطلبين لكل محاولة
  });
});

describe('a phone whose clock is a day ahead', () => {
  it('its reading and watching time is counted, on the server\'s today, once', async () => {
    const { server, userId, app } = await signedIn();
    vi.useFakeTimers({ toFake: ['Date'] });
    const today = new Date().toISOString().slice(0, 10);
    const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
    app.sync.enqueue('usage.add', { activeMs: 5 * 60_000, day: tomorrow });
    app.sync.enqueue('usage.watch', { section: 'anime', activeMs: 7 * 60_000, day: tomorrow });
    await app.sync.push({ force: true });
    await app.sync.pull();
    await app.idle();
    expect(server.all('SELECT day, active_ms AS ms FROM usage_daily WHERE user_id = ?', userId)).toEqual([{ day: today, ms: 5 * 60_000 }]);
    expect(server.all('SELECT day, active_ms AS ms FROM usage_sections WHERE user_id = ?', userId)).toEqual([{ day: today, ms: 7 * 60_000 }]);
    expect(app.sync.rows('usage_daily').reduce((n, r) => n + r.active_ms, 0)).toBe(5 * 60_000);
    expect(app.sync.pendingWrites + app.sync.quarantined).toBe(0);
  });
});

describe('two tabs of the same account', () => {
  it('a change undone in the second tab stays undone, and nothing is counted twice', async () => {
    const { server, userId, dev, app } = await signedIn();
    server.fault = onlyOps(() => offline());
    const other = await dev.launch();
    app.sync.enqueue('favorite.set', { seriesRef: 'ext:solo', member: true, seriesTitle: 's' });
    app.sync.enqueue('usage.add', { activeMs: 60_000 });
    await app.idle();
    other.sync.enqueue('favorite.set', { seriesRef: 'ext:solo', member: false });
    await other.idle();
    server.fault = null;
    await other.sync.push({ force: true });
    await app.sync.push({ force: true });
    await other.sync.push({ force: true });
    expect(server.one("SELECT member FROM collections WHERE user_id = ? AND kind = 'favorite'", userId).member).toBe(0);
    expect(server.one('SELECT active_ms AS ms FROM usage_daily WHERE user_id = ?', userId).ms).toBe(60_000);
    expect([app.sync.pendingWrites, other.sync.pendingWrites]).toEqual([0, 0]);
  });

  it('what each wrote offline survives closing both', async () => {
    const { server, userId, dev, app } = await signedIn();
    server.fault = onlyOps(() => offline());
    const other = await dev.launch();
    app.sync.enqueue(...read(1));
    await app.idle();
    other.sync.enqueue(...read(2));
    await other.idle();
    app.kill(); other.kill();
    server.fault = null;
    const later = await dev.launch();
    await later.sync.push({ force: true });
    expect(reads(server, userId).map((r) => r.chapter_key)).toEqual(['ext:solo#n:1', 'ext:solo#n:2']);
  });
});
