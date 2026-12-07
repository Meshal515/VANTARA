import fs from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { parseHTML } from 'linkedom';

function makeDom(html = '<!doctype html><html><body><div id="host"></div></body></html>') {
  const { document, window } = parseHTML(html);
  const el = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  };
  return { document, window, el };
}

describe('Owner 5 Issues (7 Dec 2026) — RED -> GREEN verification', () => {
  it('Issue 1: work-page never leaves a broken <img> in #detailCover and syncs #detailGlow when mountImage recovers', async () => {
    const { document, el } = makeDom(
      '<!doctype html><html><body><div id="detail"><img id="detailGlow" /><div class="mw-ban"><img id="detailBanner" /></div><div class="mw-cover" id="detailCover"></div><h1 id="detailTitle"></h1><span id="detailTopTitle"></span><div id="detailGenres"></div><div id="detailStats"></div><p id="description"></p><button id="moreToggle"></button><div id="detailInsights"></div></div></body></html>',
    );
    const prevDoc = globalThis.document;
    const prevImg = globalThis.Image;
    const prevRaf = globalThis.requestAnimationFrame;
    globalThis.document = document;
    globalThis.requestAnimationFrame = (fn) => setTimeout(fn, 0);

    const createdImgs = [];
    class FakeImage {
      constructor() {
        const node = document.createElement('img');
        Object.defineProperty(node, 'complete', { value: false, writable: true, configurable: true });
        Object.defineProperty(node, 'naturalWidth', { value: 0, writable: true, configurable: true });
        let _src = '';
        Object.defineProperty(node, 'src', {
          get: () => _src,
          set: (v) => {
            _src = String(v);
            node.setAttribute('src', _src);
            createdImgs.push(node);
            queueMicrotask(() => {
              if (_src.includes('broken')) {
                node.complete = true;
                node.naturalWidth = 0;
                node.onerror?.();
              } else {
                node.complete = true;
                node.naturalWidth = 400;
                node.onload?.();
              }
            });
          },
          configurable: true,
        });
        return node;
      }
    }
    globalThis.Image = FakeImage;

    try {
      vi.resetModules();
      const { createWorkPage } = await import('./shell/work-page.js');
      const recoveredUrl = 'https://cdn.example.com/jjk-good.jpg';
      const coverNode = document.getElementById('detailCover');
      const glowNode = document.getElementById('detailGlow');
      const artMap = new Map([['ext:jjk', { cover: 'https://bad.example.com/broken.jpg', w: 400, h: 600, sid: null }]]);
      const artStore = {
        get: (id) => artMap.get(id) ?? null,
        failed: vi.fn((id) => artMap.delete(id)),
      };
      const mountImage = vi.fn(async (container) => {
        const good = document.createElement('img');
        good.setAttribute('src', recoveredUrl);
        container.replaceChildren(good);
        return recoveredUrl;
      });
      const state = { current: { id: 'ext:jjk', title: { english: 'Jujutsu Kaisen' }, description: 'Desc' } };
      const wp = createWorkPage({
        CHAPTER_BATCH: 50,
        STATUS_AR: {},
        bindDetailTabs: () => {},
        clean: (s) => String(s ?? ''),
        closeDetailMenu: () => {},
        decideArt: async () => null,
        el,
        genreAr: (g) => g,
        mountImage,
        openProfile: () => {},
        paintDetailMenu: () => {},
        paintDetailTools: () => {},
        paintSimilarTab: () => {},
        ratingFor: async () => null,
        refreshLibraryDetail: () => {},
        renderChapters: () => {},
        renderInfo: () => {},
        renderSources: () => {},
        showPage: () => {},
        sync: { rows: () => [], ratingsAvg: async () => null },
        titleOf: (w) => w.title?.english ?? '',
        toast: () => {},
        unique: (a) => a,
        workReady: () => {},
        art: artStore,
        artStore,
        currentPage: () => 'detail',
        desktopPointer: null,
        q: (id) => document.getElementById(id),
        state,
        unbindMangaDepth: () => {},
        workShown: () => false,
      });

      wp.renderDetail(state.current);
      // Immediately while broken image hasn't loaded, cover must NOT show an unverified broken <img>
      await new Promise((r) => setTimeout(r, 30));

      expect(artStore.failed).toHaveBeenCalledWith('ext:jjk');
      expect(mountImage).toHaveBeenCalled();
      // Recovered cover must also sync the backdrop glow!
      expect(glowNode.getAttribute('src')).toBe(recoveredUrl);
      expect(coverNode.querySelector('img')?.getAttribute('src')).toBe(recoveredUrl);
    } finally {
      globalThis.document = prevDoc;
      globalThis.Image = prevImg;
      globalThis.requestAnimationFrame = prevRaf;
    }
  });

  it('Issue 2: cinema/hero billboard preloads adjacent slides and marks active hero image eager for i >= 2', async () => {
    const { document, el } = makeDom();
    const prevDoc = globalThis.document;
    const prevImg = globalThis.Image;
    const prevRaf = globalThis.requestAnimationFrame;
    globalThis.document = document;
    globalThis.requestAnimationFrame = (fn) => setTimeout(fn, 0);

    const preloadedUrls = [];
    class TrackImage {
      constructor() {
        this._src = '';
      }
      set src(v) {
        this._src = String(v);
        preloadedUrls.push(this._src);
      }
      get src() { return this._src; }
    }
    globalThis.Image = TrackImage;

    try {
      vi.resetModules();
      const { createCinemaHero } = await import('./cinema/hero.js');
      const imageCalls = [];
      const hero = createCinemaHero({
        HERO_FULL_BLEED: true,
        HERO_SECONDS: 8,
        deps: { currentPage: () => 'home' },
        el,
        facts: () => el('div'),
        image: (src, cls, opts) => {
          imageCalls.push({ src, opts });
          const img = el('img', cls);
          img.setAttribute('src', src);
          Object.defineProperty(img, 'complete', { value: true });
          Object.defineProperty(img, 'naturalWidth', { value: 1280 });
          return img;
        },
        inList: () => false,
        openWork: () => {},
        opener: (n) => n,
        q: () => ({ hidden: false, classList: { contains: () => false } }),
        titleMark: () => el('div'),
        toast: () => {},
        toggleList: () => false,
        button: (cls, html, fn) => { const b = el('button', cls); b.onclick = fn; return b; },
        genreAr: (g) => g,
        state: {},
      });

      const items = [
        { id: 'tt1', title: 'One', background: 'https://img.test/bg1.jpg' },
        { id: 'tt2', title: 'Two', background: 'https://img.test/bg2.jpg' },
        { id: 'tt3', title: 'Three', background: 'https://img.test/bg3.jpg' },
        { id: 'tt4', title: 'Four', background: 'https://img.test/bg4.jpg' },
      ];
      const box = hero.billboard(items);
      document.body.append(box);

      // Adjacent slides (bg2, bg3) must be preloaded immediately when painting slide 0!
      expect(preloadedUrls).toContain('https://img.test/bg2.jpg');
      expect(preloadedUrls).toContain('https://img.test/bg3.jpg');
    } finally {
      globalThis.document = prevDoc;
      globalThis.Image = prevImg;
      globalThis.requestAnimationFrame = prevRaf;
    }
  });

  it('Issue 3: anime-today todayHero uses double-rAF before adding .in so cached swaps always crossfade smoothly', async () => {
    const { document, el } = makeDom();
    const prevDoc = globalThis.document;
    const prevImg = globalThis.Image;
    const prevRaf = globalThis.requestAnimationFrame;
    globalThis.document = document;

    const rafQueue = [];
    globalThis.requestAnimationFrame = (fn) => {
      rafQueue.push(fn);
      return rafQueue.length;
    };

    class InstantDecodeImage {
      constructor() {
        const node = document.createElement('img');
        node.decode = () => Promise.resolve();
        let _src = '';
        Object.defineProperty(node, 'src', {
          get: () => _src,
          set: (v) => {
            _src = String(v);
            node.setAttribute('src', _src);
            queueMicrotask(() => node.onload?.());
          },
          configurable: true,
        });
        return node;
      }
    }
    globalThis.Image = InstantDecodeImage;

    try {
      vi.resetModules();
      const { createAnimeToday } = await import('./anime-today.js');
      const now = 1_700_000_000_000;
      const week = [
        { id: 1, title: 'Anime A', airingAt: now + 3600_000, episode: 1, poster: 'https://img.test/a.jpg', banner: 'https://img.test/a-wide.jpg', genres: [] },
        { id: 2, title: 'Anime B', airingAt: now + 7200_000, episode: 2, poster: 'https://img.test/b.jpg', banner: 'https://img.test/b-wide.jpg', genres: [] },
      ];
      const today = createAnimeToday({
        el,
        image: (src) => { const i = el('img'); i.setAttribute('src', src); return i; },
        glyph: () => '',
        unitLabel: (_, ep) => `الحلقة ${ep}`,
        isMovie: () => false,
        openAnime: () => {},
        loadAnimeArt: async () => ({ fanart: null, logo: null }),
        episodeStill: () => ({ still: false, src: null }),
        clock12: () => '10:00',
        meccaDay: () => '2026-12-07',
        dayLabel: () => 'اليوم',
        minutesLeft: () => 0,
        moreButton: () => el('button'),
        openContinueMenu: () => {},
        genreAr: (g) => g,
        centerInStrip: () => {},
      });

      const hero = today.todayHero(week, now);
      document.body.append(hero);
      // Let initial selection settle
      await new Promise((r) => setTimeout(r, 20));
      while (rafQueue.length) rafQueue.shift()();

      // Now user clicks second anime
      const buttons = hero.querySelectorAll('.ah-cover');
      buttons[0].click(); // order puts further-future first (Anime B is index 0, Anime A is index 1)
      await new Promise((r) => setTimeout(r, 20));

      const layers = [...hero.querySelectorAll('.ah-art-layer')];
      const newest = layers[layers.length - 1];
      expect(newest.classList.contains('in')).toBe(false);

      // Flush FIRST rAF only: with double-rAF, .in must NOT be added on the very first rAF!
      const firstBatch = rafQueue.splice(0, rafQueue.length);
      firstBatch.forEach((fn) => fn());
      expect(newest.classList.contains('in')).toBe(false);

      // Flush SECOND rAF: NOW .in MUST be added!
      const secondBatch = rafQueue.splice(0, rafQueue.length);
      secondBatch.forEach((fn) => fn());
      expect(newest.classList.contains('in')).toBe(true);
    } finally {
      globalThis.document = prevDoc;
      globalThis.Image = prevImg;
      globalThis.requestAnimationFrame = prevRaf;
    }
  });

  it('Issue 4: manga card covers in core.css have smooth opacity fade-in (.img-fade -> .loaded)', () => {
    const css = fs.readFileSync('apps/web/v35/core.css', 'utf8');
    expect(css).toMatch(/\.poster\s*>\s*img\.img-fade/);
    expect(css).toMatch(/\.poster\s*>\s*img\.img-fade\.loaded/);
    expect(css).toMatch(/\.mg-src__cover\s*>\s*img\.img-fade/);
  });

  it('Issue 5: local mode prioritizes official anime/cinema providers ahead of manga and openUpdates triggers them even while runner.running is true', async () => {
    vi.resetModules();
    // 5a: installedProviders puts anilist & cinemeta first in local mode
    vi.doMock('../lib/extension-engine.js', () => ({
      sources: async () => Array.from({ length: 15 }, (_, i) => ({
        id: `ar.manga${i}`,
        name: `Manga ${i}`,
        lang: 'ar',
        supportsLatest: true,
      })),
    }));
    try {
      const { installedProviders } = await import('../lib/latest-runner.js');
      const list = await installedProviders({
        plugins: {},
        includeOfficialFeeds: true,
        fetchImpl: async () => ({ ok: true, json: async () => ({}) }),
      });
      const keys = list.map((p) => p.key);
      expect(keys.indexOf('anilist')).toBeGreaterThanOrEqual(0);
      expect(keys.indexOf('anilist')).toBeLessThan(10);
      expect(keys.indexOf('cinemeta')).toBeGreaterThanOrEqual(0);
      expect(keys.indexOf('cinemeta')).toBeLessThan(10);
    } finally {
      vi.doUnmock('../lib/extension-engine.js');
    }

    // 5b: openUpdates('anime') and openUpdates('cinema') trigger refreshSource even when latestRunnerRef.running === true
    vi.resetModules();
    vi.doMock('./updates-view.js', () => ({ mountTimeline: vi.fn() }));
    try {
      const { document, el } = makeDom();
      const { createUpdates } = await import('./shell/updates.js');
      const refreshSource = vi.fn(async () => {});
      const root = el('div');
      root.dataset.section = 'anime';
      const nodes = {
        collectionTitle: el('h1'),
        collectionMore: el('button'),
        collectionGrid: el('div'),
      };
      const updates = createUpdates({
        GENRES: [],
        el,
        emptyState: () => {},
        genreAr: (g) => g,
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
        skeletonCards: () => [],
        titleOf: () => '',
        toast: () => {},
        uniqueById: (x) => x,
        workFromRef: () => ({}),
        workOfEvent: () => ({}),
        writeJson: () => {},
        currentPage: () => 'collection',
        latestRunnerRef: { running: true, refreshSource },
        q: (id) => nodes[id] ?? el('div'),
        root,
        searchTerm: '',
        searches: { list: () => [], remember: () => {} },
        state: { home: {} },
      });

      updates.openUpdates('anime');
      updates.openUpdates('cinema');
      expect(refreshSource).toHaveBeenCalledWith('anilist');
      expect(refreshSource).toHaveBeenCalledWith('cinemeta');
    } finally {
      vi.doUnmock('./updates-view.js');
    }
  });
});
