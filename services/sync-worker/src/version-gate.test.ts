import { describe, expect, it, vi } from 'vitest';
import worker from './secure-index.ts';
import { sqliteEnv } from './test-d1.ts';
import { activeMinStableVersion, activeMinVersionFor, compareVersion, parseVersion } from './version-gate.ts';

const SECRETS = {
  VANTARA_SESSION_SECRET: 's'.repeat(40),
  VANTARA_IDENTITY_SECRET: 'i'.repeat(40),
  VANTARA_DEVICE_PEPPER: 'p'.repeat(40),
};

const STRICT_ENV = {
  ...SECRETS,
  ENFORCE_VERSION_GATE: '1',
  MIN_STABLE_ANDROID_VERSION: '0.0.232',
  MIN_STABLE_WINDOWS_VERSION: '0.0.232',
  MIN_DEBUG_ANDROID_VERSION: '0.0.3535',
  MIN_DEBUG_WINDOWS_VERSION: '0.4.100',
  MIN_DEBUG_WEB_VERSION: '0.0.3535',
};

describe('Per-channel + per-platform version gate (zero-D1)', () => {
  it('parses and compares semver including preview releases', () => {
    expect(compareVersion(parseVersion('0.0.231')!, parseVersion('0.0.232')!)).toBe(-1);
    expect(compareVersion(parseVersion('0.0.232-preview.9')!, parseVersion('0.0.232')!)).toBe(-1);
    expect(compareVersion(parseVersion('0.0.232')!, parseVersion('0.0.232')!)).toBe(0);
    expect(compareVersion(parseVersion('0.0.3534')!, parseVersion('0.0.3535')!)).toBe(-1);
    expect(compareVersion(parseVersion('0.4.99')!, parseVersion('0.4.100')!)).toBe(-1);
    expect(parseVersion('')).toBeNull();
  });

  it('blocks old Stable AND old Debug builds per platform with 426 and ZERO D1 queries', async () => {
    const { env } = sqliteEnv(STRICT_ENV as never);
    const prepareSpy = vi.spyOn(env.DB, 'prepare');

    const cases = [
      { headers: {}, expected: { minVersion: '0.0.232', channel: 'stable', platform: 'android' } },
      { headers: { 'x-vantara-channel': 'stable', 'x-vantara-platform': 'android', 'x-vantara-version': '0.0.231' }, expected: { minVersion: '0.0.232', channel: 'stable', platform: 'android' } },
      { headers: { 'x-vantara-channel': 'stable', 'x-vantara-platform': 'windows', 'x-vantara-version': '0.0.231' }, expected: { minVersion: '0.0.232', channel: 'stable', platform: 'windows' } },
      { headers: { 'x-vantara-channel': 'debug', 'x-vantara-platform': 'android', 'x-vantara-version': '0.0.3534' }, expected: { minVersion: '0.0.3535', channel: 'debug', platform: 'android' } },
      { headers: { 'x-vantara-channel': 'debug', 'x-vantara-platform': 'windows', 'x-vantara-version': '0.4.99' }, expected: { minVersion: '0.4.100', channel: 'debug', platform: 'windows' } },
      { headers: { 'x-vantara-channel': 'debug', 'x-vantara-platform': 'web', 'x-vantara-version': '0.0.3534' }, expected: { minVersion: '0.0.3535', channel: 'debug', platform: 'web' } },
    ];

    for (const { headers, expected } of cases) {
      const res = await worker.fetch(
        new Request('https://sync.test/v1/sync?since=1', { headers }),
        env,
        { waitUntil() {} },
      );
      expect(res.status).toBe(426);
      expect(await res.json()).toMatchObject({ error: 'update_required', ...expected });
    }
    expect(prepareSpy).not.toHaveBeenCalled();
  });

  it('never mixes channel version numbers (Windows Debug 0.4.100 vs Android Debug 0.0.3535 vs Stable 0.0.232)', async () => {
    const { env } = sqliteEnv(STRICT_ENV as never);
    // Android Debug 0.0.3535 is allowed on android/debug even though 0.0.3535 < 0.4.100
    expect(activeMinVersionFor(STRICT_ENV, 'debug', 'android')).toBe('0.0.3535');
    expect(activeMinVersionFor(STRICT_ENV, 'debug', 'windows')).toBe('0.4.100');
    expect(activeMinVersionFor(STRICT_ENV, 'stable', 'android')).toBe('0.0.232');

    // Debug with no MIN_DEBUG_* configured never falls back to MIN_STABLE_VERSION
    expect(activeMinVersionFor({ ENFORCE_VERSION_GATE: '1', MIN_STABLE_VERSION: '0.0.232' }, 'debug', 'android')).toBeNull();

    for (const headers of [
      { 'x-vantara-channel': 'stable', 'x-vantara-platform': 'android', 'x-vantara-version': '0.0.232' },
      { 'x-vantara-channel': 'stable', 'x-vantara-platform': 'windows', 'x-vantara-version': '0.0.232' },
      { 'x-vantara-channel': 'debug', 'x-vantara-platform': 'android', 'x-vantara-version': '0.0.3535' },
      { 'x-vantara-channel': 'debug', 'x-vantara-platform': 'windows', 'x-vantara-version': '0.4.100' },
      { 'x-vantara-channel': 'debug', 'x-vantara-platform': 'web', 'x-vantara-version': '0.0.3535' },
    ]) {
      const res = await worker.fetch(new Request('https://sync.test/v1/accounts', { headers }), env, { waitUntil() {} });
      expect(res.status).toBe(200);
    }
  });

  it('keeps /health and /v1/version open even for blocked clients and reports per-channel minimums', async () => {
    const { env } = sqliteEnv(STRICT_ENV as never);
    const prepareSpy = vi.spyOn(env.DB, 'prepare');

    const verRes = await worker.fetch(
      new Request('https://sync.test/v1/version', { headers: { 'x-vantara-version': '0.0.100' } }),
      env,
      { waitUntil() {} },
    );
    expect(verRes.status).toBe(200);
    expect(await verRes.json()).toMatchObject({
      enforced: true,
      minStableVersion: '0.0.232',
      minimums: {
        stable: { android: '0.0.232', windows: '0.0.232' },
        debug: { android: '0.0.3535', windows: '0.4.100', web: '0.0.3535' },
      },
    });
    expect(prepareSpy).not.toHaveBeenCalled();

    const healthRes = await worker.fetch(
      new Request('https://sync.test/health', { headers: { 'x-vantara-version': '0.0.100' } }),
      env,
      { waitUntil() {} },
    );
    expect(healthRes.status).toBe(200);
  });

  it('retires obsolete legacy write/twins endpoints with 410 and ZERO D1 queries', async () => {
    const { env } = sqliteEnv(STRICT_ENV as never);
    const okHeaders = { 'x-vantara-channel': 'stable', 'x-vantara-platform': 'android', 'x-vantara-version': '0.0.232' };
    const prepareSpy = vi.spyOn(env.DB, 'prepare');

    for (const [method, path] of [
      ['POST', '/v1/source-latest'],
      ['POST', '/v1/source-latest/claim'],
      ['GET', '/v1/updates/twins'],
    ] as const) {
      const res = await worker.fetch(
        new Request(`https://sync.test${path}`, { method, headers: okHeaders }),
        env,
        { waitUntil() {} },
      );
      expect(res.status).toBe(410);
      expect(await res.json()).toMatchObject({ error: 'endpoint_retired', minVersion: '0.0.232' });
    }
    expect(prepareSpy).not.toHaveBeenCalled();
  });

  it('supports instant emergency rollback when ENFORCE_VERSION_GATE is empty or off', async () => {
    expect(activeMinStableVersion({ ENFORCE_VERSION_GATE: 'off', MIN_STABLE_ANDROID_VERSION: '0.0.232' })).toBeNull();
    expect(activeMinStableVersion({ ENFORCE_VERSION_GATE: '', MIN_STABLE_VERSION: '' })).toBeNull();

    const { env } = sqliteEnv({ ...STRICT_ENV, ENFORCE_VERSION_GATE: 'off' } as never);
    const res = await worker.fetch(new Request('https://sync.test/v1/accounts'), env, { waitUntil() {} });
    expect(res.status).toBe(200);

    const verRes = await worker.fetch(new Request('https://sync.test/v1/version'), env, { waitUntil() {} });
    expect(await verRes.json()).toMatchObject({ minStableVersion: null, enforced: false });
  });

  it('a join screen that sent no version headers (up to Stable 241) still reaches the join routes, not 426', async () => {
    const { env } = sqliteEnv(STRICT_ENV as never);
    const ctx = { waitUntil() {} };
    const prejoin = await worker.fetch(new Request('https://sync.test/v1/server/prejoin'), env, ctx);
    expect(prejoin.status).not.toBe(426);
    const request = await worker.fetch(new Request('https://sync.test/v1/membership/request', { method: 'POST', body: '{}' }), env, ctx);
    expect(request.status).not.toBe(426);
    const status = await worker.fetch(new Request('https://sync.test/v1/membership/status?requestId=x'), env, ctx);
    expect(status.status).not.toBe(426);
    // the gate still holds everywhere else
    const sync = await worker.fetch(new Request('https://sync.test/v1/sync?since=0'), env, ctx);
    expect(sync.status).toBe(426);
  });

  it('allows outdated builds to enter (/v1/accounts) to update in-app while short-circuiting /v1/updates with ZERO D1 reads', async () => {
    const { env } = sqliteEnv(STRICT_ENV as never);
    const oldDebug = { 'x-vantara-channel': 'debug', 'x-vantara-platform': 'android', 'x-vantara-version': '0.0.3534' };

    // Entry works so user can open Settings -> Update App
    const accountsRes = await worker.fetch(new Request('https://sync.test/v1/accounts', { headers: oldDebug }), env, { waitUntil() {} });
    expect(accountsRes.status).toBe(200);

    // Noisy 5s polling gets 200 empty response with ZERO D1 reads
    const prepareSpy = vi.spyOn(env.DB, 'prepare');
    const updatesRes = await worker.fetch(new Request('https://sync.test/v1/updates?section=manga', { headers: oldDebug }), env, { waitUntil() {} });
    expect(updatesRes.status).toBe(200);
    expect(await updatesRes.json()).toMatchObject({ events: [], nextBefore: null, updateRequired: true });

    const pulseRes = await worker.fetch(new Request('https://sync.test/v1/pulse', { headers: oldDebug }), env, { waitUntil() {} });
    expect(pulseRes.status).toBe(200);

    // Sync still returns 426 with ZERO D1 reads
    const syncRes = await worker.fetch(new Request('https://sync.test/v1/sync?since=0', { headers: oldDebug }), env, { waitUntil() {} });
    expect(syncRes.status).toBe(426);
    expect(prepareSpy).not.toHaveBeenCalled();
  });

  it('never blocks headerless browser/native transports (<img> /v1/media/*, WebSocket /v1/together/*/ws, native /v1/notify/*)', async () => {
    const { env } = sqliteEnv(STRICT_ENV as never);

    // <img> loads profile avatars and banners with zero custom headers (must return 404 for unknown hash, NEVER 426)
    const mediaRes = await worker.fetch(new Request(`https://sync.test/v1/media/${'a'.repeat(64)}`), env, { waitUntil() {} });
    expect(mediaRes.status).not.toBe(426);
    expect(mediaRes.status).toBe(404);

    // Native Android NotifyWorker polls with Notify token only, no x-vantara-version header (must return 401 for unknown token, NEVER 426)
    const notifyRes = await worker.fetch(
      new Request('https://sync.test/v1/notify/pending', { headers: { authorization: `Notify vn_${'x'.repeat(43)}` } }),
      env,
      { waitUntil() {} },
    );
    expect(notifyRes.status).toBe(401);

    // Browser WebSocket upgrade cannot send custom x-vantara-* headers (must reach togetherRoute, NEVER 426)
    const wsRes = await worker.fetch(
      new Request('https://sync.test/v1/together/rooms/ABCD/ws', { headers: { upgrade: 'websocket' } }),
      env,
      { waitUntil() {} },
    );
    expect(wsRes.status).not.toBe(426);
  });
});
