import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createLatestEngine } from './latest-engine.js';
import { latestIdentity, startLatestRunner } from './latest-runner.js';
import { judgeAnimeCopy } from './anime-engine.js';
import { judgeCopy } from './cinema-match.js';
import * as latestProviders from '../addons/latest-providers.js';

function memoryStore() {
  const snapshots = new Map();
  const marks = new Map();
  const sourceMarks = new Map();
  const events = new Map();
  const meta = new Map();
  return {
    async getSnapshot(id) { return snapshots.get(id) ?? null; },
    async putSnapshots(list) { for (const s of list) snapshots.set(s.sourceId, s); },
    async getMarks(works) { return works.map((w) => marks.get(w) ?? null); },
    async putMarks(list) { for (const m of list) marks.set(m.work, m); },
    async getSourceMarks(work) { return [...(sourceMarks.get(work)?.values() ?? [])]; },
    async putSourceMarks(list) {
      for (const m of list) {
        if (!sourceMarks.has(m.work)) sourceMarks.set(m.work, new Map());
        sourceMarks.get(m.work).set(m.sourceId, m);
      }
    },
    async getEvent(id) { return events.get(id) ?? null; },
    async putEvents(list) {
      let inserted = 0;
      let updated = 0;
      for (const e of list) {
        if (events.has(e.id)) updated++; else inserted++;
        events.set(e.id, e);
      }
      return { inserted, updated, rejected: 0 };
    },
    async timeline(section, { limit = 40 } = {}) {
      const list = [...events.values()]
        .filter((e) => !section || e.section === section)
        .sort((a, b) => b.at - a.at || String(b.id).localeCompare(String(a.id)))
        .slice(0, limit);
      return { events: list, nextBefore: null };
    },
    async getMeta(k) { return meta.get(k) ?? null; },
    async setMeta(k, v) { meta.set(k, v); },
    _events: events,
  };
}

describe('Section 04: Engine 600 — 6-hour absence & mirror deduplication', () => {
  it('does not burn unitBudget on duplicate mirrors of the same hot titles across 15 sources', async () => {
    const store = memoryStore();
    const nowTs = 1_765_000_000_000;

    // 10 hot shared manga present on ALL 15 sources, plus 2 unique manga per source (30 unique more = 40 total distinct works)
    const sharedHot = Array.from({ length: 10 }, (_, i) => ({ title: `Hot Mirror Manga ${i + 1}`, slug: `hot-${i + 1}` }));

    const providersList = Array.from({ length: 15 }, (_, sIdx) => {
      const sKey = `src-ar-${sIdx + 1}`;
      const uniq = [
        { title: `Exclusive Manga S${sIdx + 1} A`, slug: `uniq-${sIdx + 1}-a` },
        { title: `Exclusive Manga S${sIdx + 1} B`, slug: `uniq-${sIdx + 1}-b` },
      ];
      const all = [...sharedHot, ...uniq];
      return {
        key: sKey,
        section: 'manga',
        host: `host-${sIdx + 1}.example`,
        async latest() {
          return {
            items: all.map((m) => ({ ref: m, title: m.title, url: `https://${sKey}.example/${m.slug}`, cover: null })),
            hasNext: false,
          };
        },
        async units(ref) {
          return [{ number: 51, season: null, publishedAt: nowTs - 60_000 }];
        },
      };
    });

    // Seed baseline marks at ch 50 for all 40 works + old snapshot so every item looks moved/new after 6 hours
    for (const m of sharedHot) {
      await store.putMarks([{ work: `ext:${m.title.toLowerCase().replace(/\s+/g, '')}`, section: 'manga', season: null, number: 50, baselineAt: nowTs - 8 * 3600_000, updatedAt: nowTs - 8 * 3600_000 }]);
    }
    for (let sIdx = 0; sIdx < 15; sIdx++) {
      const sKey = `src-ar-${sIdx + 1}`;
      for (const suffix of ['a', 'b']) {
        const title = `Exclusive Manga S${sIdx + 1} ${suffix.toUpperCase()}`;
        await store.putMarks([{ work: `ext:${title.toLowerCase().replace(/\s+/g, '')}`, section: 'manga', season: null, number: 50, baselineAt: nowTs - 8 * 3600_000, updatedAt: nowTs - 8 * 3600_000 }]);
      }
      await store.putSnapshots([{ sourceId: `latest:${sKey}`, payload: { items: [{ url: `https://${sKey}.example/old-work`, title: 'Old Work' }] }, fetchedAt: nowTs - 6 * 3600_000 }]);
    }

    const engine = createLatestEngine({
      store,
      providers: async () => providersList,
      identify: async (_p, item) => `ext:${item.title.toLowerCase().replace(/\s+/g, '')}`,
      now: () => nowTs,
      unitBudget: 35,
      topK: 3,
      fanOut: 0,
      maxExpandPages: 1,
    });

    const stats = await engine.runCycle({ mode: 'manual', dueOnly: false });
    const distinctWorks = new Set(stats.created.map((e) => e.work));
    // With unitBudget=35 and 40 distinct works (10 shared across 15 mirrors + 30 exclusive),
    // the engine must NOT stall at ~10-11 distinct works by wasting budget on mirrors.
    expect(distinctWorks.size).toBeGreaterThanOrEqual(25);
    expect(stats.unitCalls).toBeLessThanOrEqual(40);
  });

  it('expands to page 2 during auto wake-up when page 1 completely overflowed after a 6-hour absence', async () => {
    const store = memoryStore();
    const nowTs = 1_765_000_000_000;
    // Previous snapshot from 6 hours ago had items 0..9; now page 1 has brand new items 100..111 (zero overlap!) and page 2 has 112..123
    await store.putSnapshots([{
      sourceId: 'latest:hot-src',
      payload: { items: Array.from({ length: 12 }, (_, i) => ({ url: `https://hot.example/old-${i}`, title: `Old Title ${i}` })) },
      fetchedAt: nowTs - 6 * 3600_000,
    }]);
    // Seed 6 events so needsSeed is false
    await store.putEvents(Array.from({ length: 6 }, (_, i) => ({
      id: `ext:seed${i}|c:1`, work: `ext:seed${i}`, section: 'manga', kind: 'chapter', number: 1, title: `Seed ${i}`, at: nowTs - 7 * 3600_000, sources: [{ s: 'hot-src' }],
    })));
    for (let i = 100; i < 124; i++) {
      await store.putMarks([{ work: `ext:freshwork${i}`, section: 'manga', season: null, number: 10, baselineAt: nowTs - 8 * 3600_000, updatedAt: nowTs - 8 * 3600_000 }]);
    }

    const pagesFetched = [];
    const provider = {
      key: 'hot-src',
      section: 'manga',
      host: 'hot.example',
      async latest(page = 1) {
        pagesFetched.push(page);
        const start = page === 1 ? 100 : 112;
        return {
          items: Array.from({ length: 12 }, (_, i) => ({
            ref: { n: start + i },
            title: `Fresh Work ${start + i}`,
            url: `https://hot.example/fresh-${start + i}`,
            cover: null,
          })),
          hasNext: page === 1,
        };
      },
      async units() {
        return [{ number: 11, season: null, publishedAt: nowTs - 30_000 }];
      },
    };

    const engine = createLatestEngine({
      store,
      providers: async () => [provider],
      identify: async (_p, item) => `ext:${item.title.toLowerCase().replace(/\s+/g, '')}`,
      now: () => nowTs,
      unitBudget: 40,
      maxExpandPages: 2,
      softTargetWorks: 600,
    });

    const stats = await engine.runCycle({ mode: 'auto', dueOnly: false });
    expect(pagesFetched).toContain(2);
    expect(stats.expandedPages).toBeGreaterThanOrEqual(1);
    expect(stats.created.some((e) => e.work === 'ext:freshwork112')).toBe(true);
  });
});

describe('Section 05 (BE-70): Full Local Mode Anime & Cinema Updates without a VANTARA server', () => {
  it('discovers official AniList anime episodes and Cinemeta series/movie updates locally with send: null', async () => {
    expect(typeof latestProviders.officialAnimeUpdatesProvider).toBe('function');
    expect(typeof latestProviders.officialCinemaUpdatesProvider).toBe('function');

    const nowTs = Date.UTC(2026, 11, 6, 12, 0, 0);
    const fakeFetch = async (url) => {
      const u = String(url);
      if (u.includes('graphql.anilist.co')) {
        return new Response(JSON.stringify({
          data: {
            Page: {
              airingSchedules: [
                { episode: 12, airingAt: Math.floor((nowTs - 600_000) / 1000), media: { id: 21, title: { english: 'One Piece', romaji: 'One Piece' }, isAdult: false, genres: ['Action'], coverImage: { large: 'https://img/op.jpg' } } },
                { episode: 1, airingAt: Math.floor((nowTs - 600_000) / 1000), media: { id: 999, title: { english: 'Adult Show' }, isAdult: true, genres: ['Hentai'], coverImage: { large: null } } },
              ],
            },
          },
        }), { status: 200 });
      }
      if (u.includes('/catalog/movie/lastVideos.json')) {
        return new Response(JSON.stringify({
          metas: [
            { id: 'tt15239678', name: 'Dune: Part Two', poster: 'https://img/dune2.jpg', released: new Date(nowTs - 3600_000).toISOString() },
          ],
        }), { status: 200 });
      }
      if (u.includes('/catalog/series/lastVideos.json')) {
        return new Response(JSON.stringify({
          metas: [
            { id: 'tt0944947', name: 'Severance', poster: 'https://img/sev.jpg' },
          ],
        }), { status: 200 });
      }
      if (u.includes('/meta/series/tt0944947.json')) {
        return new Response(JSON.stringify({
          meta: {
            name: 'Severance',
            poster: 'https://img/sev.jpg',
            videos: [
              { season: 2, episode: 4, released: new Date(nowTs - 1800_000).toISOString() },
            ],
          },
        }), { status: 200 });
      }
      return new Response('{}', { status: 404 });
    };

    const store = memoryStore();
    const animeProv = latestProviders.officialAnimeUpdatesProvider({ fetchImpl: fakeFetch, now: () => nowTs });
    const cinemaProv = latestProviders.officialCinemaUpdatesProvider({ fetchImpl: fakeFetch, now: () => nowTs });

    const runner = startLatestRunner({
      store,
      send: null,
      firstDelayMs: 60_000,
      providers: async () => [animeProv, cinemaProv],
    });
    try {
      await runner.manualRefresh(['anilist', 'cinemeta']);
      const animePage = await store.timeline('anime', { limit: 20 });
      const cinemaPage = await store.timeline('cinema', { limit: 20 });

      expect(animePage.events.some((e) => e.work === 'anime:21' && e.number === 12)).toBe(true);
      expect(animePage.events.some((e) => e.work === 'anime:999')).toBe(false);
      expect(cinemaPage.events.some((e) => e.work === 'cinema:tt15239678' && e.kind === 'movie')).toBe(true);
      expect(cinemaPage.events.some((e) => e.work === 'cinema:tt0944947' && e.season === 2 && e.number === 4)).toBe(true);
      expect(latestIdentity({ section: 'anime' }, { work: 'anime:21', title: 'One Piece' })).toBe('anime:21');
      expect(latestIdentity({ section: 'cinema' }, { work: 'cinema:tt15239678', title: 'Dune' })).toBe('cinema:tt15239678');
    } finally {
      runner.stop();
    }
  });
});

describe('Section 08: Identity Matching — year metadata, title-embedded years & format separation', () => {
  it('rejects 1999 remake when title contains another year (e.g., 2001 Nights (1999) vs 2022)', () => {
    const res = judgeAnimeCopy({ title: '2001 Nights (1999)' }, ['2001 Nights'], { year: 2022, format: 'TV' });
    expect(res.ok).toBe(false);
    expect(res.reason).toBe('year');
  });

  it('rejects candidate when metadata c.year conflicts with target year even without year in title', () => {
    const animeRes = judgeAnimeCopy({ title: 'Hunter x Hunter', year: 1999 }, ['Hunter x Hunter'], { year: 2011, format: 'TV' });
    expect(animeRes.ok).toBe(false);
    expect(animeRes.reason).toBe('year');

    const cinemaRes = judgeCopy({ title: 'Cyberpunk', year: 1999, type: 'series' }, { title: 'Cyberpunk', year: 2022, type: 'series' });
    expect(cinemaRes.ok).toBe(false);
    expect(cinemaRes.reason).toBe('year');
  });

  it('accepts valid matching candidates (bidirectional check)', () => {
    expect(judgeAnimeCopy({ title: 'Hunter x Hunter', year: 2011 }, ['Hunter x Hunter'], { year: 2011, format: 'TV' }).ok).toBe(true);
    expect(judgeAnimeCopy({ title: '2001 Nights (2022)' }, ['2001 Nights'], { year: 2022, format: 'TV' }).ok).toBe(true);
    expect(judgeCopy({ title: 'Cyberpunk', year: 2022, type: 'series' }, { title: 'Cyberpunk', year: 2022, type: 'series' }).ok).toBe(true);
  });
});

describe('Section 11 (BE-59 & BE-60): Cinema home resilience, aired episode count & discover error/filter visibility', () => {
  it('keeps filterSummary visible during search and provides retry buttons in discover.js', () => {
    const cinemaSrc = readFileSync(fileURLToPath(new URL('../v35/cinema.js', import.meta.url)), 'utf8');
    const discoverSrc = readFileSync(fileURLToPath(new URL('../v35/cinema/discover.js', import.meta.url)), 'utf8');
    const homeSrc = readFileSync(fileURLToPath(new URL('../v35/cinema/home.js', import.meta.url)), 'utf8');
    const updatesSrc = readFileSync(fileURLToPath(new URL('../v35/shell/updates.js', import.meta.url)), 'utf8');

    // BE-60: filterSummary must NOT be hidden when query is active
    expect(cinemaSrc).not.toMatch(/else if \(activeFilterCount\(f\) && !query\) nodes\.push\(filterSummary\(f\)\)/);
    // BE-60: discover error states include a retry button
    expect(discoverSrc).toMatch(/أعد المحاولة/);
    // BE-59: fetchHome isolates movies & series catalog errors individually
    expect(homeSrc).toMatch(/from\(L\.movies\)\.catch\(\(\) => \[\]\)/);
    expect(homeSrc).toMatch(/from\(L\.series\)\.catch\(\(\) => \[\]\)/);
    // BE-59: player total excludes unaired future episodes
    expect(cinemaSrc).toMatch(/e\.released\s*&&\s*e\.released\s*>\s*/);
    // BE-70: shell/updates.js allows manual refresh for anime and cinema too
    expect(updatesSrc).not.toMatch(/onRefresh:\s*section === 'manga' && ctx\.latestRunnerRef/);
  });
});
