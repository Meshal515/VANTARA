import { describe, expect, it, vi } from 'vitest';

describe('Section 09 — Unified 80% Completion + Official Skip Union (Web/Desktop)', () => {
  it('computes 70% watched + 13% official skip = 83% completed, rejects manual seek, avoids double counting, and persists across reopen', async () => {
    const {
      COMPLETION_THRESHOLD,
      createWatchedRanges,
      loadCoverageRanges,
      saveCoverageRanges,
    } = await import('./watched-ranges.js');
    expect(COMPLETION_THRESHOLD).toBe(0.8);

    const duration = 1_000_000;
    const cov = createWatchedRanges();
    cov.sample(0, true);
    cov.sample(700_000, true);
    expect(cov.ratio(duration)).toBeCloseTo(0.7, 3);
    expect(cov.isCompleted(duration)).toBe(false);

    // Official AniSkip intro/outro skip = 13% -> total 83% >= 80%
    cov.creditOfficialSkip(700_000, 830_000);
    expect(cov.ratio(duration)).toBeCloseTo(0.83, 3);
    expect(cov.isCompleted(duration)).toBe(true);

    // Re-watching or overlapping skip does not double-count
    cov.creditOfficialSkip(650_000, 830_000);
    cov.seek(830_000, 100_000, true);
    cov.sample(400_000, true);
    expect(cov.ratio(duration)).toBeCloseTo(0.83, 3);

    // Persist and restore across player close/reopen
    const store = new Map();
    const fakeStorage = {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
    };
    saveCoverageRanges('u1:anime:21:5', cov.snapshot(), fakeStorage);
    const restored = createWatchedRanges(loadCoverageRanges('u1:anime:21:5', fakeStorage));
    expect(restored.ratio(duration)).toBeCloseTo(0.83, 3);
    expect(restored.isCompleted(duration)).toBe(true);

    // Manual seeking to 95% must NOT mark as completed
    const seeker = createWatchedRanges();
    seeker.sample(0, true);
    seeker.seek(0, 950_000, true);
    expect(seeker.ratio(duration)).toBe(0);
    expect(seeker.isCompleted(duration)).toBe(false);
  });
});

describe('Section 07 — Anime Season Cache, Episode Still Stability, and No-Negative-Cache', () => {
  it('fetchAnimeDetail caches successful details without caching transient failures', async () => {
    const { fetchAnimeDetail, _clearAnimeDetailCache } = await import('./anime-meta.js');
    _clearAnimeDetailCache?.();
    let calls = 0;
    const fetchImpl = vi.fn(async () => {
      calls += 1;
      if (calls === 1) return { ok: false, status: 503, headers: new Headers(), json: async () => ({}) };
      return {
        ok: true,
        status: 200,
        headers: new Headers(),
        json: async () => ({
          data: {
            Media: {
              id: 999123,
              idMal: 555,
              title: { english: 'Season Test', romaji: 'Season Test', native: 'テスト' },
              episodes: 12,
              status: 'FINISHED',
              format: 'TV',
            },
          },
        }),
      };
    });

    // First call fails (503) — must reject and NOT cache failure
    await expect(fetchAnimeDetail(999123, { fetchImpl })).rejects.toThrow();
    // Second call succeeds and caches result
    const first = await fetchAnimeDetail(999123, { fetchImpl });
    expect(first?.id).toBe(999123);
    expect(calls).toBe(2);
    // Third call hits cache — zero extra AniList request
    const second = await fetchAnimeDetail(999123, { fetchImpl });
    expect(second?.id).toBe(999123);
    expect(calls).toBe(2);
  });

  it('aniZipArt does not cache empty episodes when api.ani.zip returns transient 503', async () => {
    const { aniZipArt } = await import('./together/art.js');
    const storageMap = new Map();
    const origLS = globalThis.localStorage;
    globalThis.localStorage = {
      get length() { return storageMap.size; },
      key: (i) => [...storageMap.keys()][i] ?? null,
      getItem: (k) => (storageMap.has(k) ? storageMap.get(k) : null),
      setItem: (k, v) => storageMap.set(k, String(v)),
      removeItem: (k) => storageMap.delete(k),
    };
    try {
      const fetchImpl = vi.fn(async (url) => {
        if (String(url).includes('api.ani.zip')) return { ok: false, status: 503, json: async () => ({}) };
        if (String(url).includes('graphql.anilist.co')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({ data: { Media: { title: { english: 'Temp Anime' }, format: 'TV', seasonYear: 2024, relations: { edges: [] } } } }),
          };
        }
        return {
          ok: true,
          status: 200,
          json: async () => ({ metas: [{ id: 'tt1234567', name: 'Temp Anime', releaseInfo: '2024', type: 'series' }] }),
        };
      });
      await aniZipArt(888777, { fetchImpl, now: 1_780_000_000_000 });
      // Must NOT persist 3-day cache when ani.zip failed with 503
      expect(storageMap.has('vantara.tgart.az4-888777')).toBe(false);
    } finally {
      globalThis.localStorage = origLS;
    }
  });
});
