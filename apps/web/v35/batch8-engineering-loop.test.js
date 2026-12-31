import { describe, expect, it, vi } from 'vitest';
import { parseHTML } from 'linkedom';

function makeDom() {
  const { document, window } = parseHTML('<!doctype html><html><body><div id="host"></div></body></html>');
  const el = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  };
  return { document, window, host: document.getElementById('host'), el };
}

describe('Batch 8 Engineering Loop — Works, Latest Hub, Updates View, Shell Updates & Covers', () => {
  it('B8-1 latest-hub retry button recovers on rejection or repeated error paintKey and destroy() cancels pending syncSources', async () => {
    const { host, el } = makeDom();
    const { mountMangaSourceSections, SOURCE_STATES } = await import('./latest-hub.js');

    let sourceListener = null;
    let mode = 'reject';
    const manualRefresh = vi.fn(async () => {});
    const refreshSource = vi.fn(async (id) => {
      if (mode === 'reject') throw new Error('network_down');
      sourceListener?.({ sourceId: id, status: SOURCE_STATES.ERROR, items: [] });
    });

    const hub = mountMangaSourceSections(host, {
      el,
      open: () => {},
      getSources: async () => [{ id: 'ar.teamx', name: 'Team X', lang: 'ar', installed: true }],
      runner: {
        running: false,
        getCachedSourceFeeds: async () => new Map([['ar.teamx', { status: SOURCE_STATES.ERROR, items: [] }]]),
        onSourceUpdate: (fn) => { sourceListener = fn; return () => {}; },
        onProgress: () => () => {},
        refreshSource,
        manualRefresh,
      },
      visible: () => true,
    });

    await new Promise((r) => setTimeout(r, 25));
    const retryBtn = host.querySelector('.mg-src__state-btn');
    expect(retryBtn).not.toBeNull();
    expect(retryBtn.disabled).toBe(false);

    // 1) Rejection must be caught and button re-enabled
    await retryBtn.onclick();
    expect(retryBtn.disabled).toBe(false);
    expect(retryBtn.textContent).toBe('إعادة المحاولة');

    // 2) Same ERROR state (paintKey 'error:1' unchanged) must STILL re-enable button
    mode = 'same_error';
    await retryBtn.onclick();
    expect(retryBtn.disabled).toBe(false);
    expect(retryBtn.textContent).toBe('إعادة المحاولة');

    hub.destroy();

    // 3) Calling destroy() before getSources resolves must not paint or trigger manualRefresh
    const { host: host2, el: el2 } = makeDom();
    let resolveSources;
    const manualRefresh2 = vi.fn(async () => {});
    const hub2 = mountMangaSourceSections(host2, {
      el: el2,
      open: () => {},
      getSources: () => new Promise((r) => { resolveSources = r; }),
      runner: {
        running: false,
        getCachedSourceFeeds: async () => new Map(),
        manualRefresh: manualRefresh2,
      },
      visible: () => true,
    });
    hub2.destroy();
    resolveSources([{ id: 'ar.one', name: 'One', lang: 'ar', installed: true }]);
    await new Promise((r) => setTimeout(r, 25));
    expect(host2.querySelectorAll('.mg-src').length).toBe(0);
    expect(manualRefresh2).not.toHaveBeenCalled();
  });

  it('B8-2 updates-view mountTimeline renders empty() instead of a blank list when all fetched events are filtered out', async () => {
    vi.resetModules();
    vi.doMock('../lib/update-engine.js', () => ({
      timeline: vi.fn(async () => ({
        events: [
          {
            id: 'ev-ep-1',
            work: 'tt1234567',
            section: 'cinema',
            kind: 'episode',
            season: 1,
            number: 3,
            title: 'Series Episode Only',
            at: 1_700_000_000_000,
            publishedAt: 1_700_000_000_000,
            sources: [{ s: 'cinemeta' }],
          },
        ],
        next: null,
        snapshotAt: 1_700_000_010_000,
      })),
    }));

    const { document, host, el } = makeDom();
    const prevDoc = globalThis.document;
    globalThis.document = document;
    try {
      const { mountTimeline } = await import('./updates-view.js');
      const api = mountTimeline(host, {
        section: 'cinema',
        el,
        open: () => {},
        include: (g) => g.kind === 'movie', // filters out the series episode
        empty: () => el('div', 'custom-empty', 'لا توجد أفلام بعد'),
        visible: () => true,
        touch: false,
      });
      await new Promise((r) => setTimeout(r, 30));
      expect(host.querySelector('.custom-empty')?.textContent).toBe('لا توجد أفلام بعد');
      api.dispose();
    } finally {
      globalThis.document = prevDoc;
      vi.doUnmock('../lib/update-engine.js');
    }
  });

  it('B8-3 works.js loadWork cancels lonely hold timer on settle so description never regresses to undefined after 3.5s', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.resetModules();
    const { IDBFactory } = await import('fake-indexeddb');
    vi.stubGlobal('indexedDB', new IDBFactory());

    vi.doMock('../lib/extension-engine.js', () => ({
      default: {
        isAvailable: () => true,
        sources: async () => [{ id: 'ar.mangalek', label: 'Mangalek', lang: 'ar' }],
        series: async () => { throw new Error('details_unavailable'); },
        chapters: async () => [{ chapterNumber: 1, name: 'الفصل 1', url: '/ch/1' }],
        search: async () => ({ mangas: [] }),
        onSourcesChanged: () => {},
      },
    }));

    try {
      const { loadWork } = await import('./works.js');
      const updates = [];
      const work = {
        id: 'ext:test-lonely-work',
        title: { english: 'Test Lonely Work' },
        _work: {
          key: 'test-lonely-work',
          title: 'Test Lonely Work',
          editions: [{ sourceId: 'ar.mangalek', label: 'Mangalek', manga: { title: 'Test Lonely Work', url: '/m/1' } }],
        },
      };

      const settledWork = await loadWork(work, {
        discover: false,
        onUpdate: (full, meta) => updates.push({ description: full.description, settled: meta.settled }),
      });

      expect(settledWork.description).toBe('');
      const countAtSettle = updates.length;
      expect(updates[updates.length - 1]).toEqual({ description: '', settled: true });

      // Advance past FIRST_OPEN_HOLD_MS (700ms): no post-settle update may fire!
      await vi.advanceTimersByTimeAsync(4000);
      expect(updates.length).toBe(countAtSettle);
    } finally {
      vi.doUnmock('../lib/extension-engine.js');
      vi.unstubAllGlobals();
      vi.useRealTimers();
    }
  });

  // «ممكن يكتشف الفصول في أقل من ثانية؟ بالذات المانجا» (المالك، 31 ديسمبر 2026): كانت تصل وتُمسك 3.5 ث حتى يرد غير مصدرها
  it('أول فتحة لعمل من مصدر واحد: فصوله تُعرض في أقل من ثانية وبقية المصادر لم ترد، ثم يكبر العدد حين ترد', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.resetModules();
    const { IDBFactory } = await import('fake-indexeddb');
    vi.stubGlobal('indexedDB', new IDBFactory());
    const chapters = (n, host) => Array.from({ length: n }, (_, i) => ({ chapterNumber: i + 1, name: `الفصل ${i + 1}`, url: `/${host}/${i + 1}` }));
    let answer;
    vi.doMock('../lib/extension-engine.js', () => ({
      default: {
        isAvailable: () => true,
        sources: async () => [{ id: 'ar.first', label: 'First', lang: 'ar' }, { id: 'ar.slow', label: 'Slow', lang: 'ar' }],
        series: async (id, manga) => ({ manga, chapters: chapters(id === 'ar.first' ? 36 : 60, id) }),
        chapters: async (id) => chapters(id === 'ar.first' ? 36 : 60, id),
        search: (id) => (id === 'ar.slow' ? new Promise((done) => { answer = () => done({ mangas: [{ title: 'Quiet Blade Saga', url: '/slow/1' }] }); }) : Promise.resolve({ mangas: [] })),
        onSourcesChanged: () => {},
      },
    }));
    try {
      const { loadWork } = await import('./works.js');
      const seen = [], t0 = Date.now();
      const done = loadWork({ id: 'ext:quiet blade saga', title: { english: 'Quiet Blade Saga' }, _work: { key: 'quiet blade saga', title: 'Quiet Blade Saga', editions: [{ sourceId: 'ar.first', label: 'First', manga: { title: 'Quiet Blade Saga', url: '/m/1' } }] } },
        { onUpdate: (full) => seen.push([Date.now() - t0, full._chapters?.length ?? 0]) });
      await vi.waitFor(() => { if (!answer) throw new Error('لم يُسأل المصدر الثاني بعد'); });
      await vi.advanceTimersByTimeAsync(1000 - (Date.now() - t0));
      expect(seen.at(-1)?.[1]).toBe(36);
      answer();
      const full = await done;
      expect(full._chapters).toHaveLength(60);
    } finally {
      vi.doUnmock('../lib/extension-engine.js');
      vi.unstubAllGlobals();
      vi.useRealTimers();
    }
  });

  it('B8-4 covers.js cachedCover, knownCover, and nativeCover never leak Object.prototype properties', async () => {
    vi.resetModules();
    const { cachedCover, knownCover, nativeCover } = await import('./covers.js');
    expect(cachedCover('constructor')).toBeNull();
    expect(cachedCover('toString')).toBeNull();
    expect(knownCover('constructor')).toBeNull();
    expect(knownCover('valueOf')).toBeNull();
    expect(await nativeCover('constructor', 'ar.teamx')).toBeNull();
  });

  it('B8-5 shell/updates.js loadMoreCollection does not re-enable collectionMore button while a newer collection request is still in flight', async () => {
    const { document, el } = makeDom();
    const moreBtn = el('button', '', 'تحميل المزيد');
    const grid = el('div', '');
    const titleNode = el('h1', '', '');
    const nodes = { collectionMore: moreBtn, collectionGrid: grid, collectionTitle: titleNode };

    let resolveFirst;
    let resolveSecond;
    let callIdx = 0;

    vi.resetModules();
    vi.doMock('./works.js', async (importOriginal) => {
      const actual = await importOriginal();
      return {
        ...actual,
        // القائمة تُطلب حيةً من المصادر (live-listing.js)، لا مجموعةً بعد أبطئها
        browseLive: vi.fn(() => new Promise((r) => {
          callIdx += 1;
          if (callIdx === 1) resolveFirst = r;
          else resolveSecond = r;
        })),
      };
    });

    try {
      const { createUpdates } = await import('./shell/updates.js');
      const state = {
        collection: { kind: 'popular', page: 0, hasNext: true, items: [], genre: null },
        home: {},
      };
      const root = el('div');
      root.dataset.section = 'anime';
      const updates = createUpdates({
        GENRES: [],
        el,
        emptyState: () => {},
        genreAr: (x) => x,
        globalPopular: async () => ({ items: [], hasNextPage: false, page: 1 }),
        latestFirstPage: async () => ({ items: [], hasNextPage: false, page: 1 }),
        mountImage: async () => {},
        openAnimeRef: () => {},
        openCategories: () => {},
        openCinemaRef: () => {},
        openWork: () => {},
        orderedSafeMangaSources: async () => [],
        renderGrid: () => {},
        showAddMangaSource: async () => false,
        showPage: () => {},
        skeletonCards: () => [el('div')],
        titleOf: (w) => w.title,
        toast: () => {},
        uniqueById: (xs) => xs,
        workFromRef: () => ({}),
        workOfEvent: () => ({}),
        writeJson: () => {},
        currentPage: () => 'collection',
        latestRunnerRef: null,
        q: (id) => nodes[id] ?? el('div'),
        root,
        searchTerm: '',
        searches: { list: () => [], remember: () => {}, clear: () => {} },
        state,
      });

      const p1 = updates.loadMoreCollection();
      expect(moreBtn.disabled).toBe(true);

      // User switches to a genre collection while p1 is still in flight
      const p2 = updates.openGenre({ ar: 'أكشن', en: 'Action', names: ['Action'] });
      expect(moreBtn.disabled).toBe(true);

      // Stale p1 settles first — button MUST remain disabled while p2 is still loading!
      resolveFirst({ page: 1, hasNextPage: true, items: [{ id: 'a1', title: 'Old' }] });
      await p1;
      expect(moreBtn.disabled).toBe(true);
      expect(moreBtn.textContent).toBe('جارٍ التحميل…');

      // Now p2 settles — button re-enables cleanly
      resolveSecond({ page: 1, hasNextPage: true, items: [{ id: 'b1', title: 'New' }] });
      await p2;
      expect(moreBtn.disabled).toBe(false);
      expect(moreBtn.textContent).toBe('تحميل المزيد');
    } finally {
      vi.doUnmock('./works.js');
    }
  });
});
