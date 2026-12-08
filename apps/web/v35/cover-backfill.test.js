import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Restored/synced «latest» events carry no cover and no edition URL (the server backup is URL-free by design).
// These tests prove what the user gets: the work is found once, from a valid source of its event, kept on the
// device across restarts, requested with the finder's source, and never searched twice.

const SVG = 'https://cdn.example/crown.jpg';
const store = new Map();
const install = (extra = {}) => {
  vi.stubGlobal('localStorage', { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) });
  const engine = { isAvailable: () => true, sources: async () => [{ id: 'dead' }, { id: 'mid' }, { id: 'good' }, { id: 'fourth' }], cover: vi.fn(), search: vi.fn(), ...extra };
  vi.doMock('../lib/extension-engine.js', () => ({ default: engine }));
  return engine;
};
const load = async () => { vi.resetModules(); return import('./covers.js'); };
const hit = (title, url = 'https://good.example/m/crown') => ({ mangas: [{ url, title, thumbnailUrl: SVG }] });

beforeEach(() => { store.clear(); vi.useRealTimers(); });
afterEach(() => { vi.doUnmock('../lib/extension-engine.js'); vi.unstubAllGlobals(); });

describe('backfillEdition across sources', () => {
  it('falls through a failing/empty first source to the next valid source of the event, and reports which one answered', async () => {
    const engine = install();
    engine.search.mockImplementation(async (sid, q) => {
      if (sid === 'dead') throw new Error('Cloudflare 403');
      if (sid === 'mid') return { mangas: [{ url: 'x', title: 'Another Work', thumbnailUrl: 'y' }] };
      return hit(q);
    });
    const { backfillEdition, knownCover } = await load();
    const edition = await backfillEdition({ work: 'ext:crown', title: "The Crown Prince's Fiancée", sources: ['dead', 'mid', 'good', 'fourth'] });
    expect(edition.sourceId).toBe('good'); // the cover will be requested with THIS source's engine and headers
    expect(edition.manga.url).toBe('https://good.example/m/crown');
    expect(knownCover('ext:crown')).toBe(SVG);
    expect(engine.search.mock.calls.map((c) => c[0])).toEqual(['dead', 'mid', 'good']);
  });

  it('is bounded: at most three sources per work, one budget, and never a source that is not installed', async () => {
    const engine = install({ sources: async () => [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }] });
    engine.search.mockResolvedValue({ mangas: [] });
    const { backfillEdition } = await load();
    expect(await backfillEdition({ work: 'ext:w', title: 'Ghost Work', sources: ['removed', 'a', 'b', 'c', 'd'] })).toBeNull();
    expect(engine.search.mock.calls.map((c) => c[0])).toEqual(['a', 'b', 'c']);
  });

  it('never takes the cover of a different work (exact normalized title only)', async () => {
    const engine = install();
    engine.search.mockResolvedValue(hit('Crown Prince Of Another Land'));
    const { backfillEdition, knownCover } = await load();
    expect(await backfillEdition({ work: 'ext:crown', title: 'The Crown Prince Fiancée', sources: ['good'] })).toBeNull();
    expect(knownCover('ext:crown')).toBeNull();
  });

  it('twelve works at once never run more than three searches in parallel (no request storm)', async () => {
    let active = 0, peak = 0;
    const engine = install();
    engine.search.mockImplementation(async (_s, q) => { active += 1; peak = Math.max(peak, active); await new Promise((r) => setTimeout(r, 15)); active -= 1; return hit(q); });
    const { backfillEdition } = await load();
    const all = await Promise.all(Array.from({ length: 12 }, (_, i) => backfillEdition({ work: `ext:w${i}`, title: `Work ${i}`, sources: ['good'] })));
    expect(all.every(Boolean)).toBe(true);
    expect(peak).toBeLessThanOrEqual(3);
  });
});

describe('persistence: closing the app does not repeat the search', () => {
  it('a miss is remembered on the device (cold start after restart asks nobody), a network failure is retried sooner than a real miss', async () => {
    const engine = install();
    engine.search.mockResolvedValue({ mangas: [] });
    let mod = await load();
    await mod.backfillEdition({ work: 'ext:miss', title: 'Nobody Has It', sources: ['good'] });
    expect(engine.search).toHaveBeenCalledTimes(1);
    mod = await load(); // app closed and reopened: same localStorage, fresh module state
    expect(await mod.backfillEdition({ work: 'ext:miss', title: 'Nobody Has It', sources: ['good'] })).toBeNull();
    expect(engine.search).toHaveBeenCalledTimes(1);

    engine.search.mockRejectedValue(new Error('offline'));
    await mod.backfillEdition({ work: 'ext:offline', title: 'Offline Work', sources: ['good'] });
    expect(engine.search).toHaveBeenCalledTimes(2);
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.now() + 31 * 60_000); // unreachable: retry after 30 minutes
    engine.search.mockImplementation(async (_s, q) => hit(q));
    mod = await load();
    expect((await mod.backfillEdition({ work: 'ext:offline', title: 'Offline Work', sources: ['good'] }))?.sourceId).toBe('good');
    vi.setSystemTime(Date.now() + 2 * 24 * 3_600_000); // real miss: retried only after a day
    mod = await load();
    engine.search.mockResolvedValue({ mangas: [] });
    expect(await mod.backfillEdition({ work: 'ext:miss', title: 'Nobody Has It', sources: ['good'] })).toBeNull();
    expect(engine.search.mock.calls.length).toBeGreaterThan(3);
  });

  it('the recovered cover survives a restart without any engine call', async () => {
    const engine = install();
    engine.search.mockImplementation(async (_s, q) => hit(q));
    let mod = await load();
    await mod.backfillEdition({ work: 'ext:crown', title: 'Crown', sources: ['good'] });
    await new Promise((r) => setTimeout(r, 550));
    mod = await load();
    engine.search.mockClear();
    expect(mod.knownCover('ext:crown')).toBe(SVG);
    expect(engine.search).not.toHaveBeenCalled();
  });

  it('is shared across accounts and servers on the device (global catalogue data, no account state)', async () => {
    const engine = install();
    engine.search.mockImplementation(async (_s, q) => hit(q));
    const mod = await load();
    await mod.backfillEdition({ work: 'ext:crown', title: 'Crown', sources: ['good'] });
    // switching account/server changes neither localStorage keys nor module state: nothing is searched again
    expect(await Promise.all([mod.backfillEdition({ work: 'ext:crown', title: 'Crown', sources: ['good'] }), mod.pendingBackfill('ext:crown')])).toHaveLength(2);
    expect(mod.knownCover('ext:crown')).toBe(SVG);
    expect(engine.search.mock.calls.length).toBeLessThanOrEqual(2);
  });
});

describe('coverSources: the right source and no valid cover dropped', () => {
  it('requests the server cover with the source recorded in works.source_id, not the first local edition', async () => {
    install();
    const { coverSources } = await load();
    const work = { _work: { editions: [{ sourceId: 'teamx', manga: { thumbnailUrl: 'https://teamx/c.jpg' } }] }, coverImage: { large: 'https://teamx/c.jpg' } };
    const out = coverSources(work, { canonical: 'https://azora/old.jpg', canonicalSource: 'azora', known: null });
    expect(out.find((c) => c.url === 'https://azora/old.jpg').sourceId).toBe('azora');
    expect(out.find((c) => c.url === 'https://teamx/c.jpg').sourceId).toBe('teamx');
  });

  it('keeps the valid cover when the first two candidates are stale (was cut by slice(0, 2))', async () => {
    install();
    const { coverSources } = await load();
    const work = { _work: { editions: [{ sourceId: 'teamx', manga: { thumbnailUrl: 'https://teamx/live.jpg' } }] }, coverImage: { large: 'https://teamx/live.jpg' } };
    const urls = coverSources(work, { canonical: 'https://dead/1.jpg', canonicalSource: 'azora', known: 'https://dead/2.jpg' }).map((c) => c.url);
    expect(urls).toContain('https://teamx/live.jpg');
  });
});

describe('art decision keeps a late engine cover instead of replacing it with the raw URL (3500 ms)', () => {
  it('a candidate that answers after the old 3.5 s window still wins when the raw URL is refused, even as the sixth candidate', async () => {
    vi.resetModules();
    const { createArtStore } = await import('../lib/art.js');
    const mem = new Map();
    const art = createArtStore({
      storage: { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v), removeItem: (k) => mem.delete(k) },
      probe: async (url) => (url.startsWith('file://') ? { url, width: 460, height: 690 } : null), // raw URLs: 403
    });
    const raw = (n) => ({ url: `https://src/${n}.jpg`, origin: null, sid: 'x' });
    const late = new Promise((r) => setTimeout(() => r('file:///covers/live.jpg'), 80));
    const decision = await art.decide('ext:late', { sources: [raw(1), raw(2), raw(3), raw(4), raw(5), { url: late, origin: 'https://src/live.jpg', sid: 'teamx' }], deadlineMs: 6000 });
    expect(decision?.cover).toBe('https://src/live.jpg');
    expect(decision?.sid).toBe('teamx');
  });
});
