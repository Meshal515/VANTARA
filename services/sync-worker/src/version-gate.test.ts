import { describe, expect, it, vi } from 'vitest';
import worker from './secure-index.ts';
import { sqliteEnv } from './test-d1.ts';
import { activeMinStableVersion, compareVersion, parseVersion } from './version-gate.ts';

const SECRETS = {
  VANTARA_SESSION_SECRET: 's'.repeat(40),
  VANTARA_IDENTITY_SECRET: 'i'.repeat(40),
  VANTARA_DEVICE_PEPPER: 'p'.repeat(40),
};

describe('Stable version cutoff gate (zero-D1)', () => {
  it('parses and compares semver including preview releases', () => {
    expect(compareVersion(parseVersion('0.0.231')!, parseVersion('0.0.232')!)).toBe(-1);
    expect(compareVersion(parseVersion('0.0.232-preview.9')!, parseVersion('0.0.232')!)).toBe(-1);
    expect(compareVersion(parseVersion('0.0.232')!, parseVersion('0.0.232')!)).toBe(0);
    expect(compareVersion(parseVersion('0.0.233')!, parseVersion('0.0.232')!)).toBe(1);
    expect(compareVersion(parseVersion('0.1.0')!, parseVersion('0.0.232')!)).toBe(1);
    expect(parseVersion('')).toBeNull();
  });

  it('blocks Stable < 0.0.232 and missing version header with 426 and ZERO D1 queries', async () => {
    const { env } = sqliteEnv({ ...SECRETS, MIN_STABLE_VERSION: '0.0.232' } as never);
    const prepareSpy = vi.spyOn(env.DB, 'prepare');

    for (const headers of [
      {},
      { 'x-vantara-version': '0.0.231', 'x-vantara-channel': 'stable' },
      { 'x-vantara-version': '0.0.232-preview.1', 'x-vantara-channel': 'stable' },
    ]) {
      const res = await worker.fetch(
        new Request('https://sync.test/v1/sync?since=1', { headers }),
        env,
        { waitUntil() {} },
      );
      expect(res.status).toBe(426);
      expect(await res.json()).toMatchObject({ error: 'update_required', minVersion: '0.0.232', channel: 'stable' });
    }
    expect(prepareSpy).not.toHaveBeenCalled();
  });

  it('keeps /health and /v1/version open even for blocked Stable clients', async () => {
    const { env } = sqliteEnv({ ...SECRETS, MIN_STABLE_VERSION: '0.0.232' } as never);
    const prepareSpy = vi.spyOn(env.DB, 'prepare');

    const verRes = await worker.fetch(
      new Request('https://sync.test/v1/version', { headers: { 'x-vantara-version': '0.0.100' } }),
      env,
      { waitUntil() {} },
    );
    expect(verRes.status).toBe(200);
    expect(await verRes.json()).toMatchObject({ minStableVersion: '0.0.232', enforced: true });
    expect(prepareSpy).not.toHaveBeenCalled();

    const healthRes = await worker.fetch(
      new Request('https://sync.test/health', { headers: { 'x-vantara-version': '0.0.100' } }),
      env,
      { waitUntil() {} },
    );
    expect(healthRes.status).toBe(200);
  });

  it('never blocks Debug channel regardless of version', async () => {
    const { env } = sqliteEnv({ ...SECRETS, MIN_STABLE_VERSION: '0.0.232' } as never);
    const res = await worker.fetch(
      new Request('https://sync.test/v1/accounts', {
        headers: { 'x-vantara-channel': 'debug', 'x-vantara-version': '0.0.1' },
      }),
      env,
      { waitUntil() {} },
    );
    expect(res.status).toBe(200);
  });

  it('allows Stable >= 0.0.232 and retires obsolete legacy write/twins endpoints with 410 and ZERO D1 queries', async () => {
    const { env } = sqliteEnv({ ...SECRETS, MIN_STABLE_VERSION: '0.0.232' } as never);
    const okHeaders = { 'x-vantara-channel': 'stable', 'x-vantara-version': '0.0.232' };

    const accountsRes = await worker.fetch(
      new Request('https://sync.test/v1/accounts', { headers: okHeaders }),
      env,
      { waitUntil() {} },
    );
    expect(accountsRes.status).toBe(200);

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

  it('supports instant emergency rollback when MIN_STABLE_VERSION is empty or off', async () => {
    expect(activeMinStableVersion({ MIN_STABLE_VERSION: '' })).toBeNull();
    expect(activeMinStableVersion({ MIN_STABLE_VERSION: 'off' })).toBeNull();
    expect(activeMinStableVersion({ MIN_STABLE_VERSION: '0' })).toBeNull();

    const { env } = sqliteEnv({ ...SECRETS, MIN_STABLE_VERSION: '' } as never);
    const res = await worker.fetch(new Request('https://sync.test/v1/accounts'), env, { waitUntil() {} });
    expect(res.status).toBe(200);

    const verRes = await worker.fetch(new Request('https://sync.test/v1/version'), env, { waitUntil() {} });
    expect(await verRes.json()).toMatchObject({ minStableVersion: null, enforced: false });
  });
});
