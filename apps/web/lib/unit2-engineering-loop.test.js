import { describe, it, expect, vi } from 'vitest';
import { createAnilistGate } from './anilist.js';
import { discoverAnime, fetchMalScore, fetchSeasonChain } from './anime-meta.js';
import { loadHdStills, episodeStill } from './anime-art.js';
import { createAnimeEpisodes } from '../v35/anime/episodes.js';

describe('Unit 2 RED/GREEN: anilist.js — priority promotion, aborted dedup isolation & wake reschedule', () => {
  it('promotes an in-flight queued background request to user priority when a user caller joins the same body', async () => {
    let clock = 1_000_000;
    const timers = [];
    let fetchCalls = 0;
    const gate = createAnilistGate({
      now: () => clock,
      timer: (fn, ms) => {
        const id = { fn, at: clock + ms, cleared: false };
        timers.push(id);
        return id;
      },
      fetchImpl: async (_url, init) => {
        fetchCalls++;
        return new Response(JSON.stringify({ ok: true, body: init.body }), {
          status: 200,
          headers: { 'x-ratelimit-limit': '10' },
        });
      },
    });

    // Consume 4 slots out of limit 10 (free = 10 - 1 - 4 = 5 < USER_RESERVE + 1 = 7, so background must queue while user can run immediately)
    for (let i = 0; i < 4; i++) {
      await gate.anilistFetch('https://graphql.anilist.co', { method: 'POST', body: `{"seed":${i}}` }, { priority: 'user' });
    }
    const callsBefore = fetchCalls;

    // Background enqueues body X -> sits in queue because free (5) < USER_RESERVE + 1 (7)
    const bgPromise = gate.anilistFetch('https://graphql.anilist.co', { method: 'POST', body: '{"q":"naruto"}' }, { priority: 'background' });
    expect(fetchCalls).toBe(callsBefore);

    // Now a USER requests the exact same body X -> MUST promote queued job to 'user' and dispatch IMMEDIATELY!
    const userPromise = gate.anilistFetch('https://graphql.anilist.co', { method: 'POST', body: '{"q":"naruto"}' }, { priority: 'user' });
    expect(fetchCalls).toBe(callsBefore + 1);

    const [bgRes, userRes] = await Promise.all([bgPromise, userPromise]);
    expect((await bgRes.json()).ok).toBe(true);
    expect((await userRes.json()).ok).toBe(true);
  });

  it('never shares an aborted inflight entry with a subsequent synchronous caller', async () => {
    let callNum = 0;
    const gate = createAnilistGate({
      fetchImpl: (_url, init) => {
        const n = ++callNum;
        return new Promise((resolve, reject) => {
          if (init?.signal?.aborted) {
            reject(new DOMException('Aborted', 'AbortError'));
            return;
          }
          init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true });
          if (n === 2) {
            queueMicrotask(() => resolve(new Response(JSON.stringify({ attempt: 2 }), { status: 200 })));
          }
        });
      },
    });

    const c1 = new AbortController();
    const p1 = gate.anilistFetch('https://graphql.anilist.co', { method: 'POST', body: '{"q":"bleach"}', signal: c1.signal }, { priority: 'user' });
    // Caller 1 aborts synchronously
    c1.abort();
    // Caller 2 arrives synchronously right after Caller 1 aborted — MUST NOT inherit the aborted entry!
    const p2 = gate.anilistFetch('https://graphql.anilist.co', { method: 'POST', body: '{"q":"bleach"}' }, { priority: 'user' });

    await expect(p1).rejects.toThrow();
    const res2 = await p2;
    expect(callNum).toBe(2);
    expect((await res2.json()).attempt).toBe(2);
  });
});

describe('Unit 2 RED/GREEN: anime-meta.js — single operation deadline & ignore-abort transport safety', () => {
  it('enforces a single total operation budget across primary search and looseFallback probes', async () => {
    let calls = 0;
    const slowFetch = async () => {
      calls++;
      await new Promise((r) => setTimeout(r, 120));
      return new Response(JSON.stringify({ data: { Page: { pageInfo: { hasNextPage: false }, media: [] } } }), { status: 200 });
    };
    const t0 = Date.now();
    // Total budget = 250ms; primary takes 120ms, probe 1 takes 120ms -> remaining <= 10ms -> MUST NOT run all 4 requests (480ms)!
    const result = await discoverAnime({ search: 'one piece red movie' }, { fetchImpl: slowFetch, timeoutMs: 250 });
    const elapsed = Date.now() - t0;
    expect(Array.isArray(result.items)).toBe(true);
    expect(calls).toBeLessThanOrEqual(2);
    expect(elapsed).toBeLessThan(350);
  });

  it('settles immediately on AbortSignal even when fetchImpl ignores signal (discoverAnime & jikan)', async () => {
    const hungFetch = () => new Promise(() => {}); // ignores AbortSignal completely
    const ctrl1 = new AbortController();
    setTimeout(() => ctrl1.abort(), 30);
    const t0 = Date.now();
    await expect(discoverAnime({ search: 'naruto' }, { fetchImpl: hungFetch, signal: ctrl1.signal, timeoutMs: 5000 }))
      .rejects.toThrow();
    expect(Date.now() - t0).toBeLessThan(200);

    const ctrl2 = new AbortController();
    setTimeout(() => ctrl2.abort(), 30);
    const t1 = Date.now();
    await expect(fetchMalScore(20, { fetchImpl: hungFetch, signal: ctrl2.signal, timeoutMs: 5000 }))
      .rejects.toThrow();
    expect(Date.now() - t1).toBeLessThan(200);
  });

  it('fetchSeasonChain respects AbortSignal and deadline budget without walking forever', async () => {
    let calls = 0;
    const detail = async (id) => {
      calls++;
      await new Promise((r) => setTimeout(r, 40));
      return {
        id,
        title: `S${id}`,
        format: 'TV',
        episodes: 12,
        relations: [{ id: id + 1, relation: 'الجزء التالي', format: 'TV', title: `S${id + 1}` }],
      };
    };
    const ctrl = new AbortController();
    setTimeout(() => ctrl.abort(), 90);
    const chain = await fetchSeasonChain(1, { max: 30, detail, signal: ctrl.signal });
    expect(calls).toBeLessThan(10);
    expect(chain.length).toBeGreaterThanOrEqual(1);
  });
});

describe('Unit 2 RED/GREEN: anime-art.js — bounded TTL hdCache & non-caching of transient empty responses', () => {
  it('does not cache transient empty Cinemeta responses for the entire session', async () => {
    let calls = 0;
    const fetchImpl = async () => {
      calls++;
      if (calls === 1) {
        return new Response(JSON.stringify({ meta: { videos: [] } }), { status: 200 });
      }
      return new Response(JSON.stringify({
        meta: {
          videos: [
            { season: 1, episode: 1, released: '2024-01-10T00:00:00.000Z', thumbnail: 'https://episodes.metahub.space/tt1111111/1/1/w780.jpg' },
          ],
        },
      }), { status: 200 });
    };
    const art = { imdb: 'tt1111111', episodes: { '1': { season: 1, number: 1, airDate: '2024-01-10' } } };
    const first = await loadHdStills(art, { fetchImpl });
    expect(first).toEqual({});
    const second = await loadHdStills(art, { fetchImpl });
    expect(calls).toBe(2);
    expect(second['1']?.mid).toBe('https://episodes.metahub.space/tt1111111/1/1/w780.jpg');
  });
});

describe('Unit 2 RED/GREEN: episodes.js — verified stillTier, cover fallback & stale-load race prevention', () => {
  function makeEl(tag, cls = '', text = '') {
    const classes = new Set(String(cls || '').split(/\s+/).filter(Boolean));
    const children = [];
    const attrs = new Map();
    const node = {
      tagName: tag.toUpperCase(),
      dataset: {},
      style: {},
      children,
      isConnected: true,
      naturalWidth: 0,
      textContent: text,
      classList: {
        add: (...c) => c.forEach((x) => classes.add(x)),
        remove: (...c) => c.forEach((x) => classes.delete(x)),
        contains: (x) => classes.has(x),
        toggle: (x, force) => (force === undefined ? (classes.has(x) ? classes.delete(x) : classes.add(x)) : force ? classes.add(x) : classes.delete(x)),
      },
      setAttribute: (k, v) => attrs.set(k, String(v)),
      getAttribute: (k) => attrs.get(k) ?? null,
      append: (...nodes) => { for (const n of nodes) if (n && typeof n === 'object') { n.parentNode = node; children.push(n); } },
      remove: () => { node.isConnected = false; },
      querySelector: (sel) => {
        const match = (el) => {
          if (sel.startsWith('.')) return el.classList?.contains(sel.slice(1));
          return el.tagName === sel.toUpperCase();
        };
        const stack = [...children];
        while (stack.length) {
          const cur = stack.shift();
          if (match(cur)) return cur;
          if (cur.children) stack.push(...cur.children);
        }
        return null;
      },
      querySelectorAll: (sel) => {
        const out = [];
        const match = (el) => (sel.startsWith('.') ? el.classList?.contains(sel.slice(1)) : el.tagName === sel.toUpperCase());
        const stack = [...children];
        while (stack.length) {
          const cur = stack.shift();
          if (match(cur)) out.push(cur);
          if (cur.children) stack.push(...cur.children);
        }
        return out;
      },
      getBoundingClientRect: () => ({ top: 2000, bottom: 2100 }), // off-screen path (direct load)
    };
    return node;
  }

  it('never marks stillTier="hd" before image loads, falls back to cover if all stills fail, and reflects actual loaded tier', () => {
    const img = makeEl('img', 'an-img');
    img.src = 'https://cover.example/poster.jpg';
    const artSpan = makeEl('span', 'an-er-art an-er-art--cover');
    artSpan.append(img);
    const row = makeEl('div', 'an-er');
    row.dataset.ep = '1';
    row.dataset.workId = '101';
    row.append(artSpan);
    const epsHost = makeEl('div', 'eps');
    epsHost.append(row);

    const work = {
      id: 101,
      poster: 'https://cover.example/poster.jpg',
      posterSmall: 'https://cover.example/poster-sm.jpg',
      thumbs: { 1: { thumbnail: 'https://low.example/ep1.jpg' } },
    };
    const workArt = {
      hd: { '1': { src: 'https://episodes.metahub.space/tt1/1/1/original.jpg', mid: 'https://episodes.metahub.space/tt1/1/1/w780.jpg' } },
    };

    const episodesApi = createAnimeEpisodes({
      artOf: () => workArt,
      bindLongPress: () => {},
      button: (c, t) => makeEl('button', c, t),
      centerInStrip: () => {},
      controlsFor: () => {},
      deps: { openSheet: () => {}, closeSheet: () => {} },
      el: makeEl,
      epRecord: () => ({ done: false, position: 0, duration: 0 }),
      image: () => img,
      isMovie: () => false,
      markSeenRange: () => {},
      minutesLeft: () => null,
      openAnime: () => {},
      openEpisodeMenu: () => {},
      openMarkSheet: () => {},
      pageFor: () => ({ numbers: [1] }),
      paintCta: () => {},
      paintEpisodeHead: () => {},
      paintHero: () => {},
      paintLook: () => {},
      paintSide: () => {},
      playEpisode: () => {},
      progress: () => makeEl('div'),
      seasonNumber: () => 1,
      state: { view: { id: 101, eps: epsHost, lw: false }, malTitles: null },
      swapWhenReady: () => {},
      toast: () => {},
      toggleSeen: () => {},
      unitLabel: (_m, n) => `الحلقة ${n}`,
    });

    episodesApi.upgradeStills(work);

    // BEFORE image onload fires: stillTier MUST NOT falsely claim 'hd'!
    expect(img.dataset.stillTier).not.toBe('hd');

    // Simulate w342 HD failing -> w780 HD failing -> low still failing -> MUST fall back to work cover!
    expect(img.src).toBe('https://episodes.metahub.space/tt1/1/1/w342.jpg');
    img.onerror?.();
    expect(img.src).toBe('https://episodes.metahub.space/tt1/1/1/w780.jpg');
    img.onerror?.();
    expect(img.src).toBe('https://low.example/ep1.jpg');
    img.onerror?.();
    expect(img.src).toBe('https://cover.example/poster-sm.jpg');

    // Simulate cover loading with real dimensions
    img.naturalWidth = 300;
    img.onload?.();
    expect(img.dataset.stillTier).toBe('cover');
    expect(artSpan.classList.contains('an-er-art--cover')).toBe(true);
  });
});

describe('Batch 2 RED/GREEN: anilist low-limit spin, anime-meta null deadline, cinema-meta 4xx no-retry', () => {
  it('anilist.js: never enters a 0ms timer spin loop when X-RateLimit-Limit drops <= USER_RESERVE, and still serves user requests at limit=1', async () => {
    let clock = 10_000;
    const scheduledDelays = [];
    const fakeTimers = new Map();
    let nextId = 1;
    let firstResponse = true;

    const gate = createAnilistGate({
      now: () => clock,
      timer: (fn, ms) => {
        scheduledDelays.push(ms);
        const id = nextId++;
        fakeTimers.set(id, { fn, at: clock + ms });
        return id;
      },
      clearTimer: (id) => fakeTimers.delete(id),
      fetchImpl: async () => {
        const lim = firstResponse ? '5' : '1';
        firstResponse = false;
        return new Response(JSON.stringify({ data: { ok: true } }), {
          status: 200,
          headers: { 'x-ratelimit-limit': lim, 'x-ratelimit-remaining': '1' },
        });
      },
    });

    // 1. User request learns X-RateLimit-Limit = 5 (<= USER_RESERVE = 6)
    await gate.anilistFetch('https://graphql.anilist.co', { method: 'POST', body: '{"q":"u1"}' }, { priority: 'user' });
    // Advance past WINDOW_MS so sent[] becomes empty (sent.length === 0)
    clock += 65_000;
    scheduledDelays.length = 0;

    // 2. Enqueue a background job while limit=5 and sent=[]
    const bgPromise = gate.anilistFetch('https://graphql.anilist.co', { method: 'POST', body: '{"q":"bg1"}' }, { priority: 'background' });
    bgPromise.catch(() => {});

    // MUST NOT schedule a 0ms spin timer! Delay must wait for BACKGROUND_PATIENCE_MS (> 1000ms).
    expect(scheduledDelays.length).toBe(1);
    expect(scheduledDelays[0]).toBeGreaterThan(1000);

    // 3. Even if limit drops to 1, a user request MUST still execute (never deadlocked at limit - 1 = 0)
    const userRes = await gate.anilistFetch('https://graphql.anilist.co', { method: 'POST', body: '{"q":"u2"}' }, { priority: 'user' });
    expect(userRes.ok).toBe(true);
  });

  it('anime-meta.js: fetchSeasonChain handles explicit deadline: null without treating null as 0', async () => {
    const { fetchSeasonChain } = await import('./anime-meta.js');
    const chain = await fetchSeasonChain(10, {
      deadline: null,
      detail: async (id) => ({ id, title: `Season ${id}`, format: 'TV', episodes: 12, relations: [] }),
    });
    expect(chain).toHaveLength(1);
    expect(chain[0].id).toBe(10);
  });

  it('cinema-meta.js: getJson does NOT retry HTTP 404/400 client errors (only retries 5xx/network once)', async () => {
    const { detail } = await import('./cinema-meta.js');
    let calls404 = 0;
    await expect(detail('movie', 'tt0000404', {
      fetchImpl: async () => {
        calls404 += 1;
        return { ok: false, status: 404, json: async () => ({}) };
      },
    })).rejects.toThrow(/404/);
    expect(calls404).toBe(1);

    let calls503 = 0;
    const okAfterRetry = await detail('movie', 'tt0137523', {
      fetchImpl: async () => {
        calls503 += 1;
        if (calls503 === 1) return { ok: false, status: 503, json: async () => ({}) };
        return { ok: true, status: 200, json: async () => ({ meta: { id: 'tt0137523', type: 'movie', name: 'Fight Club' } }) };
      },
    });
    expect(calls503).toBe(2);
    expect(okAfterRetry.title).toBe('Fight Club');
  });
});
