import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { connectLocalMangaObserver, connectLocalTimeline, connectUpdates, observeMangaChapters, timeline, setLegacyUpdateMode, legacyUpdatesAllowed } from './update-engine.js';
import { createIndexedDbBackend, openLatestStore } from './latest-store.js';

const ev = (id, at) => ({ id, work: 'w', section: 'manga', kind: 'chapter', number: at, title: 't', at, firstSeenAt: at, sources: [{ s: 'x' }] });

describe('الخط الزمني: المحلي بعد الهجرة، والخادم قبلها وعند الفشل', () => {
  it('قبل الاكتمال: الخادم كما كان', async () => {
    const send = vi.fn(async () => ({ status: 200, body: { events: [ev('srv', 1)], next: null } }));
    connectUpdates(send);
    connectLocalTimeline({ ready: () => false });
    expect((await timeline('manga')).events.map((e) => e.id)).toEqual(['srv']);
  });
  it('بعد الاكتمال: المحلي، والمرآة تجلب جديد الخادم أولًا', async () => {
    const store = openLatestStore({ account: 'ui-1', backend: createIndexedDbBackend(indexedDB) });
    await store.putEvents([ev('old', 5)], { pinned: true });
    const mirror = vi.fn(async () => { await store.putEvents([ev('new', 9)], { pinned: true }); });
    const send = vi.fn(); connectUpdates(send);
    connectLocalTimeline({ store, ready: () => true, mirror });
    const page = await timeline('anime');
    expect(page.local).toBe(true);
    expect((await timeline('manga')).events.map((e) => e.id)).toEqual(['new', 'old']);
    expect(send).not.toHaveBeenCalled();
  });
  it('قسم الرئيسية يُقرأ لحظة الربط قبل أي عمل آخر على المخزن، مرة واحدة، وما كُتب بعد أول رسم يظهر', async () => {
    const store = openLatestStore({ account: 'ui-first', backend: createIndexedDbBackend(indexedDB) });
    await store.putEvents([ev('saved', 5)], { pinned: true });
    const calls = [];
    const watched = { ...store, timeline: (...a) => { calls.push('timeline'); return store.timeline(...a); }, getMeta: (...a) => { calls.push('getMeta'); return store.getMeta(...a); } };
    connectLocalTimeline({ store: watched, ready: () => true, first: 'manga', mirror: async () => {} });
    await Promise.resolve().then(() => watched.getMeta('signals.shared'));
    expect(calls[0]).toBe('timeline');
    expect((await timeline('manga', { limit: 100 })).events.map((e) => e.id)).toEqual(['saved']);
    expect(calls.filter((c) => c === 'timeline')).toHaveLength(1);
    await store.putEvents([ev('later', 9)], { pinned: true });
    expect((await timeline('manga', { limit: 100 })).events.map((e) => e.id)).toEqual(['later', 'saved']);
  });
  it('فشل المخزن المحلي: يرجع للخادم بلا شاشة فارغة', async () => {
    const send = vi.fn(async () => ({ status: 200, body: { events: [ev('srv2', 1)], next: null } }));
    connectUpdates(send);
    connectLocalTimeline({ ready: () => true, mirror: async () => {}, store: { timeline: async () => { throw new Error('x'); } } });
    expect((await timeline('cinema')).events.map((e) => e.id)).toEqual(['srv2']);
  });
});

describe('94% modes', () => {
  afterEach(() => setLegacyUpdateMode('hybrid'));
  it('exclusive displays preserved local events but neither mirrors nor falls back', async () => {
    const store = openLatestStore({ account:'exclusive-test', backend:createIndexedDbBackend(indexedDB) });
    await store.putEvents([ev('saved',1)], { pinned:true });
    const mirror = vi.fn(), send = vi.fn();
    connectUpdates(send);
    connectLocalTimeline({store, ready:()=>true, mirror});
    setLegacyUpdateMode('exclusive');
    expect((await timeline('manga')).events.map(e=>e.id)).toEqual(['saved']);
    expect(mirror).not.toHaveBeenCalled();
    connectLocalTimeline({ready:()=>false});
    expect(await timeline('manga')).toBeNull();
    expect(send).not.toHaveBeenCalled();
  });
  it('manga-local preserves historical reads during migration and local storage failure', async () => {
    const send = vi.fn(async () => ({ status: 200, body: { events: [ev('preserved', 5)], next: null } }));
    connectUpdates(send);
    setLegacyUpdateMode('manga-local');
    connectLocalTimeline({ ready: () => false });
    expect((await timeline('manga')).events.map(e => e.id)).toEqual(['preserved']);
    connectLocalTimeline({ ready: () => true, store: { timeline: async () => { throw new Error('disk'); } } });
    expect((await timeline('manga')).events.map(e => e.id)).toEqual(['preserved']);
    expect(send.mock.calls.every(([path, opts]) => path.startsWith('/v1/updates?') && (opts?.method ?? 'GET') === 'GET')).toBe(true);
    expect(legacyUpdatesAllowed('manga')).toBe(false);
  });
  it('manga-local leaves anime and cinema paths open', () => {
    setLegacyUpdateMode('manga-local');
    expect(legacyUpdatesAllowed('manga')).toBe(false);
    expect(legacyUpdatesAllowed('anime')).toBe(true);
    expect(legacyUpdatesAllowed('cinema')).toBe(true);
  });
});

describe('تواريخ الفصول من مصدر الجهاز: القاعدة نفسها التي يطبقها محرك آخر التحديثات', () => {
  const seen = (chapters) => {
    let units = null;
    connectLocalMangaObserver((payload) => { units = payload.units; });
    observeMangaChapters('eu.kanade.tachiyomi.extension.ar.teamx', { title: 'Solo Work', url: '/solo' }, chapters);
    connectLocalMangaObserver(null);
    return units;
  };
  it('تاريخ بالثواني يصير بالملي ثانية، فلا يظهر الفصل كأنه من 1970', () => {
    expect(seen([{ chapterNumber: 5, dateUpload: 1_732_900_000 }])).toEqual([{ number: 5, publishedAt: 1_732_900_000_000 }]);
  });
  it('أربعة فصول ختمها المصدر باللحظة نفسها: وقتها غير معروف، لا «قبل دقيقة»', () => {
    const now = Date.now();
    expect(seen([1, 2, 3, 4].map((n) => ({ chapterNumber: n, dateUpload: now }))).every((u) => !('publishedAt' in u))).toBe(true);
  });
});
