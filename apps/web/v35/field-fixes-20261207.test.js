import { describe, expect, it, vi } from 'vitest';
import { createLatestEngine } from '../lib/latest-engine.js';
import { syncBackup } from '../lib/latest-threads.js';
import { searchFallbacks, searchScore, rankSearchWorks } from './works.js';
import { runSearch } from './unified-search.js';

function memoryStore() {
  const meta = new Map();
  const events = new Map();
  const marks = new Map();
  const sourceMarks = new Map();
  const snaps = new Map();
  return {
    meta,
    events,
    async getMeta(k) { return meta.get(k) ?? null; },
    async setMeta(k, v) { meta.set(k, v); },
    async getSnapshot(k) { return snaps.get(k) ?? null; },
    async putSnapshots(list) { for (const s of list) snaps.set(s.sourceId, s); },
    async getMarks(keys) { return keys.map((k) => marks.get(k)).filter(Boolean); },
    async putMarks(list) { for (const m of list) marks.set(m.work, m); },
    async getSourceMarks(work) { return [...sourceMarks.values()].filter((m) => m.work === work); },
    async putSourceMarks(list) { for (const m of list) sourceMarks.set(`${m.sourceId}\0${m.work}`, m); },
    async putEvents(list) { for (const e of list) events.set(e.id, e); },
    async timeline() { return { events: [...events.values()], next: null }; },
  };
}

describe('VANTARA Field-Verified Fixes (2026-12-07)', () => {
  it('01: latest-engine emits onListingCover even when friendFresh skips chapter fetch so Stable keeps source covers', async () => {
    const store = memoryStore();
    const covers = [];
    const item = {
      title: "The Northern Grand Duke's Mad Son-in-Law",
      url: '/manga/northern-grand-duke',
      cover: 'https://vortex.example/covers/duke.jpg',
      ref: { url: '/manga/northern-grand-duke' },
    };
    // Stable already knows this source; a first-ever scan without seeding
    // intentionally records only a snapshot and never reaches skipWork.
    await store.putSnapshots([{ sourceId: 'latest:vortex.ar', payload: { items: [item] }, fetchedAt: Date.now() }]);
    const units = vi.fn(async () => [{ number: 9 }]);
    const skipWork = vi.fn(async () => true);
    const engine = createLatestEngine({
      store,
      providers: async () => [{
        section: 'manga',
        key: 'vortex.ar',
        name: 'Vortex Scans',
        latest: async () => ({
          items: [item],
          hasNext: false,
        }),
        units,
      }],
      identify: async (_p, item) => `ext:${item.title.toLowerCase()}`,
      allow: () => true,
      skipWork, // friendFresh is active on Stable!
      onListingCover: (info) => covers.push(info),
    });

    await engine.runCycle({ mode: 'boot', dueOnly: false });
    expect(skipWork).toHaveBeenCalledTimes(1);
    expect(units).not.toHaveBeenCalled();
    expect(covers).toHaveLength(1);
    expect(covers[0].cover).toBe('https://vortex.example/covers/duke.jpg');
    expect(covers[0].sourceId).toBe('vortex.ar');
  });

  it('02: syncBackup incrementally pulls sibling-device backup events using cursor without re-downloading history', async () => {
    const store = memoryStore();
    const pages = {
      '': {
        status: 200,
        body: {
          payload: {
            events: [
              { id: 'ev1', work: 'ext:work-1', section: 'manga', kind: 'chapter', number: 12, title: 'Work 1', at: 1000, sources: [{ s: 'src.ar' }] },
              { id: 'ev2', work: 'ext:work-2', section: 'manga', kind: 'chapter', number: 5, title: 'Work 2', at: 2000, sources: [{ s: 'src.ar' }] },
            ],
          },
          next: '2000|ev2',
          checkpoint: '2000|ev2',
        },
      },
      '2000|ev2': {
        status: 200,
        body: { payload: { events: [] }, next: null, checkpoint: '2000|ev2' },
      },
    };
    const send = vi.fn(async (url) => {
      const u = new URL(url, 'https://sync.test');
      const after = u.searchParams.get('after') ?? '';
      return pages[after] ?? { status: 200, body: { payload: { events: [] }, next: null, checkpoint: '2000|ev2' } };
    });

    const delivered = [];
    const r1 = await syncBackup(store, send, { onEvents: (evs) => delivered.push(...evs) });
    expect(r1.synced).toBe(2);
    expect(delivered.map((e) => e.id)).toEqual(['ev1', 'ev2']);
    expect(await store.getMeta('backup.sync.after.v2')).toBe('2000|ev2');
    expect(await store.getSourceMarks('ext:work-1')).toEqual([expect.objectContaining({ sourceId: 'src.ar', number: 12 })]);
    expect(store.events.size).toBe(2);

    // Second sync starts at 2000|ev2 and does not re-fetch page 1
    const r2 = await syncBackup(store, send);
    expect(r2.synced).toBe(0);
    expect(send.mock.calls.at(-1)[0]).toContain('after=2000%7Cev2');
  });

  it('02b: a nonempty final backup page advances the cursor instead of replaying history', async () => {
    const store = memoryStore();
    const event = { id: 'ev1', work: 'ext:work-1', section: 'manga', kind: 'chapter', number: 12, title: 'Work 1', at: 1000, sources: [{ s: 'src.ar' }] };
    // The real server returns next:null on a short page, even when it contains rows.
    const send = vi.fn(async (url) => {
      const after = new URL(url, 'https://sync.test').searchParams.get('after');
      return { status: 200, body: { payload: { events: after === '1000|ev1' ? [] : [event] }, next: null, checkpoint: '1000|ev1' } };
    });
    expect((await syncBackup(store, send)).synced).toBe(1);
    expect(await store.getMeta('backup.sync.after.v2')).toBe('1000|ev1');
    expect((await syncBackup(store, send)).synced).toBe(0);
  });

  it('02c: never persists publication-order cursors from older personal servers', async () => {
    const store = memoryStore();
    const send = vi.fn(async () => ({ status: 200, body: { payload: { events: [] }, next: null } }));
    expect(await syncBackup(store, send)).toEqual({ synced: 0, ok: false, needsServerUpdate: true });
    expect(await store.getMeta('backup.sync.after.v2')).toBeNull();
  });

  it('03: Manga search full title with apostrophe & hyphens generates possessive-stripped and core-keyword fallbacks and scores accurately', () => {
    const full = "The Northern Grand Duke’s Mad Son-in-Law";
    const variants = searchFallbacks(full);
    expect(variants).toContain("The Northern Grand Duke's Mad Son-in-Law");
    expect(variants).toContain('The Northern Grand Duke Mad Son in Law');
    expect(variants).toContain('Northern Grand Duke');

    const work = {
      title: "The Northern Grand Duke's Mad Son-in-Law",
      editions: [{ manga: { title: "The Northern Grand Duke's Mad Son-in-Law" } }],
    };
    const altWork = {
      title: 'The Northern Grand Duke Mad Son in Law',
      editions: [{ manga: { title: 'The Northern Grand Duke Mad Son in Law' } }],
    };
    expect(searchScore(work, full)).toBeGreaterThanOrEqual(3);
    expect(searchScore(altWork, full)).toBeGreaterThanOrEqual(1);
    expect(rankSearchWorks([altWork, work], { query: full })[0]).toBe(work);
  });

  it('03: Unified search streams progressive manga results via onPartial before slowest source finishes', async () => {
    const events = [];
    let finishManga;
    const mangaPromise = new Promise((r) => { finishManga = r; });
    const run = runSearch('Northern Grand Duke', {
      anime: async () => [],
      cinema: async () => [],
      manga: async (_q, { onPartial }) => {
        onPartial([{ id: 'ext:duke', title: 'Northern Grand Duke' }]);
        return mangaPromise;
      },
    }, (id, res) => {
      if (id === 'manga') events.push({ partial: Boolean(res.partial), count: res.items.length });
    });

    await new Promise((r) => setTimeout(r, 10));
    expect(events).toEqual([{ partial: true, count: 1 }]);
    finishManga([{ id: 'ext:duke', title: 'Northern Grand Duke' }, { id: 'ext:duke2', title: 'Duke 2' }]);
    await run;
    expect(events).toEqual([
      { partial: true, count: 1 },
      { partial: false, count: 2 },
    ]);
  });
});
