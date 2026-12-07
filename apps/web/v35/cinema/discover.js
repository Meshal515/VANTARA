// Extracted from cinema.js (createCinema) by tools/agent/module-split.mjs factory.
// Closure inputs: stable = destructured once; live = read through ctx getters so reassignments stay visible.
import { glyph } from '../icons.js';
import { stripIn } from '../motion.js';
import { catalog, displayTitle, search as searchMeta } from '../../lib/cinema-meta.js';

export function createCinemaDiscover(ctx) {
  const { DISCOVER_DEFAULTS, SORT_AR, applyDiscoverFilters, cinemaSourcesSection, currentUser, discoverStreams, el, emptyBox, genreGrid, image, opener, peerKey, posterCard, pushRecentSearch, readJson, showDiscover, userKey, writeJson } = ctx;
  // live: button, genreAr, gridWatchers, state

  function showList(host, list) {
    const head = el('header', 'cn-rail-head cn-list-head');
    head.append(el('h2', null, list.title), ctx.button('cn-rail-more', `اكتشف${glyph('chevron', { size: 14 })}`, () => {
      ctx.state.discover.list = null;
      showDiscover();
    }));
    const grid = el('div', 'cn-grid');
    host.replaceChildren(head, grid);
    const token = ++ctx.state.discover.token;
    infiniteGrid(grid, { streams: [{ type: list.type, id: list.id, genre: list.genre ?? '' }], alive: () => token === ctx.state.discover.token && grid.isConnected, type: list.type });
  }

  // آخر ما بحثت عنه: العبارات النهائية وحدها (Enter أو فتح نتيجة)، لا كل حرف
  const searchesKey = () => userKey('searches', currentUser());

  const recentSearches = () => readJson(searchesKey(), []).filter((x) => typeof x === 'string');

  const rememberSearch = (term) => writeJson(searchesKey(), pushRecentSearch(recentSearches(), term));

  // ‹2› stateful statements in between stay in cinema.js
  /** ما قبل الكتابة: آخر ما بحثت عنه، والرائج مرقّمًا، والتصفّح بالنوع. */
  function discoverIdle(searchFor) {
    const out = [];
    const recent = recentSearches();
    if (recent.length) {
      const head = el('div', 'search-head');
      head.append(el('h2', null, 'آخر ما بحثت عنه'), ctx.button('text-btn', 'امسح', () => {
        writeJson(searchesKey(), []);
        head.nextElementSibling?.remove();
        head.remove();
      }));
      const row = el('div', 'search-recent');
      for (const term of recent) {
        const b = ctx.button('search-chip', glyph('history', { size: 16 }), () => searchFor(term));
        b.append(el('bdi', null, term));
        row.append(b);
      }
      out.push(head, row);
    }
    const type = ctx.state.discover.type;
    const pool = (type === 'series' ? ctx.state.home?.series : ctx.state.home?.movies) ?? [];
    if (pool.length) {
      const head = el('div', 'search-head');
      head.append(el('h2', null, 'الرائج الآن'));
      const list = el('div', 'search-trend cn-trend');
      pool.slice(0, 6).forEach((m, i) => {
        const b = el('button', 'search-trend-row');
        b.type = 'button';
        const cover = el('span', 'search-trend-cover');
        cover.append(image(m.poster, 'cn-img'));
        const copy = el('span', 'search-trend-copy');
        copy.append(el('bdi', 'search-trend-title', displayTitle(m)));
        const meta = [m.year, (m.genres ?? []).slice(0, 2).map(ctx.genreAr).join('، ')].filter(Boolean).join(' · ');
        if (meta) copy.append(el('span', 'search-trend-meta', meta));
        b.append(el('span', 'search-trend-rank', String(i + 1)), cover, copy);
        list.append(opener(b, m));
      });
      out.push(head, list);
    }
    const lists = [ctx.state.home?.movies, ctx.state.home?.series, ctx.state.home?.topMovies, ctx.state.home?.topSeries, ctx.state.home?.fresh].map((l) => l ?? []);
    const genres = genreGrid((g) => {
      ctx.state.discover.filters = { ...ctx.state.discover.filters, genres: [g] };
      showDiscover();
      globalThis.scrollTo?.(0, 0);
    }, lists, type, 'تصفّح بالنوع');
    genres.classList.add('cn-discover-genres');
    out.push(genres);
    return out;
  }

  /** سطر الفلاتر الفعّالة ومسحها بلمسة. */
  function filterSummary(f) {
    const parts = [
      ...f.genres.map(ctx.genreAr),
      f.yearFrom || f.yearTo ? `${f.yearFrom ?? '…'}–${f.yearTo ?? '…'}` : null,
      // عزل الاتجاه: «IMDb 7+» لا «+IMDb 7» وسط سطر عربي
      f.minRating ? `\u2066IMDb ${f.minRating}+\u2069` : null,
      f.sort !== 'popular' ? SORT_AR[f.sort] : null,
    ].filter(Boolean);
    const row = el('div', 'cn-filter-summary');
    row.append(el('span', null, parts.join(' · ')), ctx.button('text-btn', 'مسح', () => {
      ctx.state.discover.filters = { ...DISCOVER_DEFAULTS, genres: [] };
      showDiscover();
    }));
    return row;
  }

  /**
   * الشبكة بتمرير لا ينتهي: صفحة بعد صفحة من مصادر Cinemeta بالترتيب (discoverStreams)،
   * والفلاتر التي لا يفهمها الخادم تُطبَّق هنا (applyDiscoverFilters).
   */
  async function loadDiscover(grid, { onOpen } = {}) {
    if (!grid) return;
    const token = ++ctx.state.discover.token;
    const { query, type, filters: f } = ctx.state.discover;
    const alive = () => token === ctx.state.discover.token && grid.isConnected;
    grid.replaceChildren(...Array.from({ length: 9 }, () => el('div', 'cn-skel cn-skel-poster')));
    const card = (m) => {
      const c = posterCard(m);
      c.addEventListener('click', () => onOpen?.(), { capture: true });
      return c;
    };
    if (query) {
      try {
        const found = await searchMeta(query);
        if (!alive()) return;
        cinemaSourcesSection().peerResults.set(peerKey(query), Promise.resolve(found));
        const items = applyDiscoverFilters(found, f).slice(0, 60);
        grid.replaceChildren(...(items.length ? items.map(card) : [emptyBox('search', 'لا نتائج', 'جرّب الاسم الإنجليزي للعمل.')]));
        stripIn([...grid.children].slice(0, 9));
      } catch {
        if (alive()) {
          const box = emptyBox('offline', 'تعذّر البحث', 'تحقّق من الاتصال ثم أعد المحاولة.');
          box.append(ctx.button('cn-btn', 'أعد المحاولة', () => void loadDiscover(grid, { onOpen })));
          grid.replaceChildren(box);
        }
      }
      return;
    }
    infiniteGrid(grid, { streams: discoverStreams(type, f), filter: (page) => applyDiscoverFilters(page, f), alive, card, type });
  }

  /** شبكة تملأ نفسها مع التمرير من قائمة مصادر متتالية؛ لا تكرار، وتتوقف حين تنفد. */
  function infiniteGrid(grid, { streams, filter = (x) => x, alive, card = posterCard, type }) {
    const run = { at: 0, skip: 0, seen: new Set(), busy: false, done: false, failed: false, shown: 0 };
    const sentinel = el('div', 'cn-more');
    const more = async () => {
      if (run.busy || run.done || !alive()) return;
      run.busy = true;
      run.failed = false;
      sentinel.replaceChildren();
      sentinel.classList.add('loading');
      let added = 0;
      let empties = 0;
      try {
        // الفلاتر قد تُسقط صفحة كاملة: نتابع حتى يظهر جديد أو تتوالى صفحات فارغة
        while (!added && !run.done && empties < 6) {
          const s = streams[run.at];
          if (!s) {
            run.done = true;
            break;
          }
          const page = await catalog(s.type ?? type, s.id, { genre: s.genre, skip: run.skip });
          if (!alive()) return;
          if (!page.length) {
            run.at += 1;
            run.skip = 0;
            continue;
          }
          run.skip += page.length;
          const fresh = filter(page.filter((m) => !run.seen.has(m.id)));
          for (const m of fresh) run.seen.add(m.id);
          if (!fresh.length) empties += 1;
          if (run.shown === 0 && fresh.length) grid.replaceChildren();
          const cards = fresh.map(card);
          grid.append(...cards);
          if (run.shown === 0) stripIn(cards.slice(0, 9));
          run.shown += fresh.length;
          added += fresh.length;
        }
        if (!run.shown && (run.done || empties >= 6)) grid.replaceChildren(emptyBox('search', 'لا نتائج', 'خفّف الفلاتر أو جرّب نوعًا آخر.'));
      } catch {
        run.failed = true;
        if (alive()) {
          if (!run.shown) {
            const box = emptyBox('offline', 'تعذّر الجلب', 'تحقّق من الاتصال ثم أعد المحاولة.');
            box.append(ctx.button('cn-btn', 'أعد المحاولة', () => {
              grid.replaceChildren(...Array.from({ length: 9 }, () => el('div', 'cn-skel cn-skel-poster')));
              void more();
            }));
            grid.replaceChildren(box);
          } else {
            sentinel.replaceChildren(ctx.button('cn-btn', 'تعذّر تحميل المزيد · أعد المحاولة', () => void more()));
          }
        }
      } finally {
        run.busy = false;
        sentinel.classList.remove('loading');
      }
      if (run.done) {
        sentinel.remove();
        io?.disconnect();
        ctx.gridWatchers.delete(watcher);
      } else if (!run.failed && alive() && sentinel.getBoundingClientRect().top < innerHeight + 600) void more();
    };
    grid.after(sentinel);
    // شبكات استُبدلت قبل نفاد صفحاتها: مراقبها يُفصل الآن لا يبقى حتى «النضوب» الذي لا يأتي (#311 D-015)
    for (const w of ctx.gridWatchers) if (!w.grid.isConnected) { w.io?.disconnect(); ctx.gridWatchers.delete(w); }
    const io = globalThis.IntersectionObserver ? new IntersectionObserver((entries) => {
      if (!alive()) { io?.disconnect(); ctx.gridWatchers.delete(watcher); return; }
      if (entries.some((e) => e.isIntersecting)) void more();
    }, { rootMargin: '600px 0px' }) : null;
    const watcher = { grid, io };
    if (io) ctx.gridWatchers.add(watcher);
    io?.observe(sentinel);
    void more();
  }

  return { discoverIdle, filterSummary, loadDiscover, rememberSearch, showList };
}
