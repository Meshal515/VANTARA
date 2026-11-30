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

describe('ServerSnapshotManager: فحص ساعي للخوادم غير النشطة فقط مع ETag/304', () => {
  it('يتخطى الخادم النشط، يحترم فترة الساعة، ويدعم 304 Not Modified وصفر طلبات والتطبيق مخفي', async () => {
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
      getActiveServerId: () => active.id,
      getDeviceId: () => 'dev-snap-1',
      fetchImpl,
      now: () => clock,
    });

    // 1. First refresh: fetches ONLY inactive server
    const res1 = await mgr.refreshInactive();
    expect(res1).toHaveLength(1);
    expect(res1[0].status).toBe('updated');
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe('https://idle.workers.dev/v1/server/snapshot');
    expect(getSavedServer(idle.id).name).toBe('مجلس الربع');

    // 2. Within 1 hour -> 0 network requests!
    clock += 10 * 60 * 1000;
    const res2 = await mgr.refreshInactive();
    expect(res2[0].status).toBe('fresh');
    expect(calls).toHaveLength(1);

    // 3. After 1 hour -> sends If-None-Match and gets 304 Not Modified!
    clock += SNAPSHOT_INTERVAL_MS;
    const res3 = await mgr.refreshInactive();
    expect(res3[0].status).toBe('not_modified');
    expect(calls).toHaveLength(2);
    expect(calls[1].headers['if-none-match']).toBe('W/"2:ACTIVE:3"');

    // 4. App hidden/closed -> 0 requests even after 2 hours!
    vi.stubGlobal('document', { visibilityState: 'hidden' });
    clock += SNAPSHOT_INTERVAL_MS * 2;
    const res4 = await mgr.refreshInactive();
    expect(res4).toEqual([]);
    expect(calls).toHaveLength(2);
  });
});
