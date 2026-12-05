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

// قرار المالك (5 ديسمبر 2026): شاشة الانتظار بلا فحص دوري. كانت تفحص كل 1.5–10 ثوانٍ مدة 15 دقيقة؛ الآن تفحص عند
// فتح الشاشة (refreshServers)، وعند الرجوع إلى التطبيق، وبزر «تحقق».
describe('waiting screen: the owner’s decision shows when the person comes back or taps «تحقق», never by polling', () => {
  function harness({ approveAfter = 1 } = {}) {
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
    const mgr = createServerSnapshotManager({ fetchImpl, getDeviceId: () => 'dev-w' });
    const listeners = new Map();
    const doc = {
      visibilityState: 'visible',
      addEventListener: (k, fn) => listeners.set(k, fn),
      removeEventListener: (k) => listeners.delete(k),
      fire: async (k) => { await listeners.get(k)?.(); },
    };
    return { mgr, doc, listeners, polls: () => polls };
  }

  it('watching the screen sends nothing by itself, ever (no timer)', async () => {
    vi.useFakeTimers();
    try {
      const h = harness();
      h.mgr.watchPending({ doc: h.doc });
      await vi.advanceTimersByTimeAsync(60 * 60_000);
      expect(h.polls()).toBe(0);
      expect(vi.getTimerCount()).toBe(0);
    } finally { vi.useRealTimers(); }
  });

  it('coming back to the app checks once and shows the approval', async () => {
    const h = harness({ approveAfter: 1 });
    const resolved = [];
    h.mgr.watchPending({ doc: h.doc, onResolved: (r) => resolved.push(r) });
    await h.doc.fire('visibilitychange');
    expect(h.polls()).toBe(1);
    expect(resolved).toHaveLength(1);
    expect(getSavedServer('srv-w').membershipStatus).toBe('ACTIVE');
    await h.doc.fire('visibilitychange'); // لا طلب بعد القرار
    expect(h.polls()).toBe(1);
  });

  it('«تحقق» checks once; two taps at the same moment are one request; an undecided request stays waiting', async () => {
    const h = harness({ approveAfter: Infinity });
    const [a, b] = await Promise.all([h.mgr.checkPending(), h.mgr.checkPending()]);
    expect(h.polls()).toBe(1);
    expect(a).toEqual([]);
    expect(b).toEqual([]);
    expect(getSavedServer('srv-w').membershipStatus).toBe('PENDING');
  });

  it('a hidden app does not check, and leaving the screen removes the listeners', async () => {
    const h = harness();
    const stop = h.mgr.watchPending({ doc: h.doc });
    h.doc.visibilityState = 'hidden';
    await h.doc.fire('visibilitychange');
    expect(h.polls()).toBe(0);
    stop();
    expect(h.listeners.size).toBe(0);
  });
});
