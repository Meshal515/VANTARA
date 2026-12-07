import { describe, expect, it, vi } from 'vitest';
import { runPool } from './latest-engine.js';
import { pullSignals } from './latest-threads.js';
import { projectQueue } from './optimistic.js';

describe('Batch 7 Engineering Loop — Latest Engine, Threads, Optimistic, Chapter Store, Force Update', () => {
  it('B7-1 runPool never exceeds perHost on hostless jobs sharing the same key when job.host is null', async () => {
    let inFlightOnKey = 0;
    let maxInFlightOnKey = 0;

    const mkDupHostless = () => ({
      key: 'same-provider',
      host: null,
      slow: false,
      run: async () => {
        inFlightOnKey += 1;
        maxInFlightOnKey = Math.max(maxInFlightOnKey, inFlightOnKey);
        await new Promise((r) => setTimeout(r, 25));
        inFlightOnKey -= 1;
      },
    });

    // perHost = 1: two jobs for 'same-provider' (host: null) MUST NOT run concurrently!
    await runPool([mkDupHostless(), mkDupHostless()], { concurrency: 4, perHost: 1 });
    expect(maxInFlightOnKey).toBe(1);
  });

  it('B7-2 pullSignals rejects signals missing eventId, work, section, kind, sourceId, or invalid number before writing to store', async () => {
    const meta = new Map();
    const putEvents = vi.fn(async () => ({ inserted: 0 }));
    const getMarks = vi.fn(async () => []);
    const putMarks = vi.fn(async () => {});
    const getSourceMarks = vi.fn(async () => []);
    const putSourceMarks = vi.fn(async () => {});
    const store = {
      getMeta: async (k) => meta.get(k) ?? null,
      setMeta: async (k, v) => { meta.set(k, v); },
      putEvents,
      getMarks,
      putMarks,
      getSourceMarks,
      putSourceMarks,
    };

    const malformed = [
      { eventId: '', work: 'ext:one', section: 'manga', kind: 'chapter', number: 5, title: 'One', sourceId: 'src.a', at: 1000 },
      { eventId: 'ev-2', work: '', section: 'manga', kind: 'chapter', number: 5, title: 'Two', sourceId: 'src.a', at: 1000 },
      { eventId: 'ev-3', work: 'ext:three', section: 'invalid_sec', kind: 'chapter', number: 5, title: 'Three', sourceId: 'src.a', at: 1000 },
      { eventId: 'ev-4', work: 'ext:four', section: 'manga', kind: 'chapter', number: NaN, title: 'Four', sourceId: 'src.a', at: 1000 },
      { eventId: 'ev-valid', work: 'ext:ok', section: 'manga', kind: 'chapter', number: 12, title: 'Valid Work', sourceId: 'src.a', at: 1000 },
    ];

    const res = await pullSignals(store, async () => ({
      status: 200,
      body: { signals: malformed, next: 55 },
    }), { now: 2000 });

    expect(res.accepted).toBe(1);
    expect(res.rejected).toBe(4);
    expect(putEvents).toHaveBeenCalledTimes(1);
    expect(putEvents.mock.calls[0][0]).toHaveLength(1);
    expect(putEvents.mock.calls[0][0][0].id).toBe('ev-valid');
  });

  it('B7-3 optimistic PROJECTIONS ignores malformed rating.set, majlis.react, and majlis.receipt payloads without creating undefined keys', () => {
    const overlay = projectQueue(
      [
        { opId: 'op-1', kind: 'rating.set', payload: { score: 9 } }, // missing seriesRef
        { opId: 'op-2', kind: 'rating.set', payload: { seriesRef: 'al:1', score: 99 } }, // out-of-range score > 10
        { opId: 'op-3', kind: 'majlis.react', payload: { emoji: '🔥' } }, // missing targetKind/targetId
        { opId: 'op-4', kind: 'majlis.receipt', payload: { seen: true } }, // missing targetKind/targetId
        { opId: 'op-5', kind: 'rating.set', payload: { seriesRef: 'al:1', score: 8 } }, // valid!
      ],
      {},
      'u1',
    );

    expect(Object.keys(overlay.ratings ?? {})).toEqual(['u1/al:1']);
    expect(overlay.ratings['u1/al:1'].score).toBe(8);
    expect(overlay.majlis_reactions).toBeUndefined();
    expect(overlay.majlis_receipts).toBeUndefined();
  });

  it('B7-4 force-update cleans up leaked visibilitychange listener when overlay is reset or closed', async () => {
    const { parseHTML } = await import('linkedom');
    const dom = parseHTML('<!doctype html><html><body><div id="app"></div></body></html>');
    const doc = dom.document;
    const addSpy = vi.spyOn(doc, 'addEventListener');
    const removeSpy = vi.spyOn(doc, 'removeEventListener');

    const prevCap = globalThis.Capacitor;
    globalThis.Capacitor = {
      Plugins: {
        AppUpdate: {
          info: async () => ({ versionCode: 1, versionName: '0.0.1', native: 'abc', channel: 'debug', canInstall: false }),
          installApk: async () => ({ needsPermission: true }),
          addListener: async () => ({ remove: () => {} }),
        },
      },
    };
    try {
      const { showForceUpdate, _resetForceUpdateForTests } = await import('./force-update.js');
      const root = showForceUpdate({
        version: '0.0.2',
        apk: { version: '0.0.2', url: 'https://github.com/Meshal515/VANTARA/releases/download/v0.0.2/app.apk', sha256: 'a'.repeat(64) },
        doc,
      });
      root.querySelector('.vfu__btn').click();
      await new Promise((r) => setTimeout(r, 30));
      const visAdded = addSpy.mock.calls.filter((c) => c[0] === 'visibilitychange').length;
      expect(visAdded).toBeGreaterThan(0);

      _resetForceUpdateForTests();
      const visRemoved = removeSpy.mock.calls.filter((c) => c[0] === 'visibilitychange').length;
      expect(visRemoved).toBe(visAdded);
      const keyRemoved = removeSpy.mock.calls.filter((c) => c[0] === 'keydown').length;
      expect(keyRemoved).toBeGreaterThan(0);
    } finally {
      globalThis.Capacitor = prevCap;
    }
  });

  it('B7-5 chapter-store readWork returns complete work shape (editions: []) and normalizes sourceTitle when primary cache is absent', async () => {
    const { IDBFactory } = await import('fake-indexeddb');
    vi.stubGlobal('indexedDB', new IDBFactory());
    vi.resetModules();
    try {
      const store = await import('./chapter-store.js');
      const localEdition = {
        sourceId: 'ar.addon#77',
        manga: { title: 'Solo Leveling!', url: '/solo' },
        chapters: [{ chapterNumber: 1, name: 'Ch 1', url: '/solo/1' }],
      };
      await store.writeWork('ext:manga|provider:addon:77|s|p', { editions: [localEdition] });
      const res = await store.readWork('al:999999', { sourceTitle: 'Solo Leveling!' });
      expect(res).not.toBeNull();
      expect(Array.isArray(res.editions)).toBe(true);
      expect(res.editions).toEqual([]);
      expect(res.localSourceEditions).toEqual([localEdition]);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
