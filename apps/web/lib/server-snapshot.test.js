import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SNAPSHOT_INTERVAL_MS, createServerSnapshotManager } from './server-snapshot.js';
import { getSavedServer, saveServer } from './residency.js';

function createMemoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
  };
}

beforeEach(() => {
  vi.stubGlobal('localStorage', createMemoryStorage());
  vi.stubGlobal('document', { visibilityState: 'visible' });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('ServerSnapshotManager: فحص ساعي لكل الخوادم المحفوظة مع ETag/304', () => {
  it('يفحص كل خادم مرة في الساعة (والنشط منه: هويته لم تعد في المجلس)، ويدعم 304 وصفر طلبات والتطبيق مخفي', async () => {
    const active = saveServer({ id: 'srv-active', url: 'https://active.workers.dev', name: 'النشط', memberToken: 'mem-a-123456789012' }).server;
    const idle = saveServer({ id: 'srv-idle', url: 'https://idle.workers.dev', name: 'الربع', memberToken: 'mem-i-123456789012' }).server;

    let clock = 1_000_000;
    const calls = [];
    const fetchImpl = vi.fn(async (url, opts) => {
      calls.push({ url, headers: opts.headers });
      if (opts.headers['if-none-match'] === 'W/"2:ACTIVE:3"') {
        return new Response(null, { status: 304, headers: { etag: 'W/"2:ACTIVE:3"' } });
      }
      return new Response(
        JSON.stringify({
          name: 'مجلس الربع',
          avatarKey: '/srv-idle.png',
          infoRev: 2,
          memberCount: 3,
          members: [{ userId: 'u1', displayName: 'أحمد', avatarKey: null }],
          membershipStatus: 'ACTIVE',
        }),
        { status: 200, headers: { 'content-type': 'application/json', etag: 'W/"2:ACTIVE:3"' } },
      );
    });

    const mgr = createServerSnapshotManager({
            getDeviceId: () => 'dev-snap-1',
      fetchImpl,
      now: () => clock,
    });

    // 1. First refresh: every saved server, the active one included
    const res1 = await mgr.refreshServers();
    expect(res1.map((r) => r.status)).toEqual(['updated', 'updated']);
    expect(calls.map((c) => c.url)).toEqual(['https://active.workers.dev/v1/server/snapshot', 'https://idle.workers.dev/v1/server/snapshot']);
    expect(getSavedServer(idle.id).name).toBe('مجلس الربع');
    expect(getSavedServer(active.id).name).toBe('مجلس الربع');

    // 2. Within 1 hour -> 0 network requests!
    clock += 10 * 60 * 1000;
    const res2 = await mgr.refreshServers();
    expect(res2.map((r) => r.status)).toEqual(['fresh', 'fresh']);
    expect(calls).toHaveLength(2);

    // 3. After 1 hour -> sends If-None-Match and gets 304 Not Modified!
    clock += SNAPSHOT_INTERVAL_MS;
    const res3 = await mgr.refreshServers();
    expect(res3.map((r) => r.status)).toEqual(['not_modified', 'not_modified']);
    expect(calls).toHaveLength(4);
    expect(calls[3].headers['if-none-match']).toBe('W/"2:ACTIVE:3"');

    // 4. App hidden/closed -> 0 requests even after 2 hours!
    vi.stubGlobal('document', { visibilityState: 'hidden' });
    clock += SNAPSHOT_INTERVAL_MS * 2;
    const res4 = await mgr.refreshServers();
    expect(res4).toEqual([]);
    expect(calls).toHaveLength(4);
  });
});

// حادثة 4 ديسمبر: طلب انضمام معلّق للخادم النشط نفسه (جهاز خرج من خادمه ثم طلب الرجوع) لم يُفحص أبدًا
// لأن الفحص يتخطى الخادم النشط، فبقي «بانتظار الموافقة» بعد القبول.
describe('a pending join request is checked even for the active server', () => {
  it('an approved request on the active server becomes ACTIVE', async () => {
    const server = saveServer({ id: 'ngm-main', url: 'https://main.workers.dev', name: 'العيال', membershipStatus: 'PENDING', requestId: 'req-1', requestSecret: 'secret-1234567890' }).server;
    const fetchImpl = vi.fn(async (url) => {
      if (String(url).includes('/v1/membership/status')) {
        return new Response(JSON.stringify({ status: 'APPROVED', memberToken: 'mem-token-1234567890' }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      return new Response(JSON.stringify({ name: 'العيال', membershipStatus: 'ACTIVE', members: [] }), { status: 200, headers: { 'content-type': 'application/json' } });
    });
    const mgr = createServerSnapshotManager({ getDeviceId: () => 'dev-1', fetchImpl, now: () => 1_000_000 });
    await mgr.refreshServers();
    expect(fetchImpl.mock.calls.some(([u]) => String(u).includes('/v1/membership/status'))).toBe(true);
    expect(getSavedServer('ngm-main').membershipStatus).toBe('ACTIVE');
  });
});

describe('waiting screen: the owner’s decision arrives within seconds, without endless polling', () => {
  function harness({ approveAfter = 3 } = {}) {
    saveServer({ id: 'srv-w', url: 'https://w.workers.dev', name: 'العيال', membershipStatus: 'PENDING', requestId: 'req-w', requestSecret: 'secret-w-1234567890' });
    let polls = 0;
    const fetchImpl = vi.fn(async (url) => {
      if (String(url).includes('/v1/membership/status')) {
        polls++;
        const body = polls >= approveAfter ? { status: 'APPROVED', memberToken: 'mem-token-w-1234567890' } : { status: 'PENDING' };
        return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      return new Response(JSON.stringify({ name: 'العيال', membershipStatus: 'ACTIVE', members: [] }), { status: 200, headers: { 'content-type': 'application/json' } });
    });
    let clock = 0;
    const timers = [];
    const mgr = createServerSnapshotManager({ fetchImpl, now: () => clock, getDeviceId: () => 'dev-w' });
    const setTimer = (fn, ms) => { timers.push({ fn, at: clock + ms }); return timers.length; };
    const run = async (untilMs) => {
      while (timers.length) {
        timers.sort((a, b) => a.at - b.at);
        if (timers[0].at > untilMs) break;
        const t = timers.shift();
        clock = t.at;
        await t.fn();
      }
    };
    return { mgr, setTimer, run, polls: () => polls, fetchImpl, clock: () => clock };
  }

  it('an approval during the wait shows within seconds, then checking stops', async () => {
    const h = harness({ approveAfter: 3 });
    const resolved = [];
    h.mgr.watchPending({ setTimer: h.setTimer, clearTimer: () => {}, onResolved: (r) => resolved.push({ ...r, at: h.clock() }) });
    await h.run(10 * 60_000);
    expect(resolved).toHaveLength(1);
    expect(resolved[0].at).toBeLessThan(5_000); // ثالث فحص بعد 4 ثوانٍ
    expect(getSavedServer('srv-w').membershipStatus).toBe('ACTIVE');
    expect(h.polls()).toBe(3); // ثم يتوقف: لا طلب بعد القرار
  });

  it('nobody decides: bounded checks, then silence; hidden screen sends nothing; leaving stops at once', async () => {
    const h = harness({ approveAfter: Infinity });
    h.mgr.watchPending({ setTimer: h.setTimer, clearTimer: () => {} });
    await h.run(60 * 60_000);
    expect(h.polls()).toBeLessThanOrEqual(95); // 15 دقيقة بحد أقصى، لا ساعة كاملة
    const after = h.polls();
    await h.run(120 * 60_000);
    expect(h.polls()).toBe(after);

    const hidden = harness({ approveAfter: Infinity });
    vi.stubGlobal('document', { visibilityState: 'hidden' });
    hidden.mgr.watchPending({ setTimer: hidden.setTimer, clearTimer: () => {} });
    await hidden.run(5 * 60_000);
    expect(hidden.polls()).toBe(0);
    vi.stubGlobal('document', { visibilityState: 'visible' });

    const left = harness({ approveAfter: Infinity });
    const stop = left.mgr.watchPending({ setTimer: left.setTimer, clearTimer: () => {} });
    await left.run(3_000);
    const before = left.polls();
    stop();
    await left.run(30 * 60_000);
    expect(left.polls()).toBe(before);
  });
});
