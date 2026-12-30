// Extracted from cinema.js (createCinema) by tools/agent/module-split.mjs factory.
// Closure inputs: stable = destructured once; live = read through ctx getters so reassignments stay visible.
import { catalog } from '../../lib/cinema-meta.js';
import { agoAr, latestGroups, unitLabel } from '../updates-view.js';
import { getAddonRuntime } from '../../addons/runtime.js';
import { createAddonRowsHome } from './addon-rows-view.js';
import { homePlan } from '../../lib/home-layout.js';
import { wideCard } from '../home-rows.js';

export function createCinemaHome(ctx) {
  const { HERO_FULL_BLEED, billboard, chart, continueCard, continuing, deps, el, genreGrid, homeLists, openDiscover, openLibrary, openList, posterCard, q, rail, shelf, slim } = ctx;
  // live: button, state

  const addonRows = createAddonRowsHome({
    account: () => deps.sync?.user?.userId ?? null, el, getRuntime: deps.addonRuntime ?? getAddonRuntime, posterCard, rail,
    shaped: (...args) => shaped(...args),
    get button() { return ctx.button; },
  });

  // ───────────── الرئيسية ─────────────

  /** صف بالشكل الذي اختاره المستخدم في «رئيسيتي»: أغلفة أو عريض أو مرقّم. */
  function shaped(shape, title, items, opts = {}) {
    if (shape === 'ranked') {
      const node = chart(title, items, opts);
      const sub = node.querySelector('.cn-rail-sub');
      if (opts.sub && sub) sub.textContent = opts.sub;
      else if (!opts.imdb) sub?.remove();
      return node;
    }
    if (shape === 'wide') {
      const node = rail(title, items, (m) => wideCard({ el, title: m.title, art: m.background ?? m.poster, meta: [m.year, m.rating ? `★ ${m.rating.toFixed(1)}` : null], open: () => ctx.openWork(m) }), opts);
      node.classList.add('hr-rail--wide');
      return node;
    }
    return rail(title, items, posterCard, opts);
  }

  function kindTabs() {
    const tabs = el('nav', 'cn-kinds');
    tabs.setAttribute('aria-label', 'النوع');
    for (const [k, label] of [['all', 'الكل'], ['movie', 'أفلام'], ['series', 'مسلسلات']]) {
      const b = ctx.button(`cn-kind${ctx.state.kind === k ? ' active' : ''}`, label, () => {
        if (ctx.state.kind === k) return;
        ctx.state.kind = k;
        renderHome(ctx.state.home);
      });
      b.setAttribute('aria-pressed', String(ctx.state.kind === k));
      tabs.append(b);
    }
    return tabs;
  }

  function renderHome(data) {
    ctx.state.hero.tween?.kill?.();
    const page = el('div', 'cn-home');
    const k = ctx.state.kind;
    const wants = (t) => k === 'all' || k === t;
    const plan = homePlan('cinema', deps.sync?.user?.userId ?? null);
    const lists = { movies: data.movies, series: data.series, topMovies: data.topMovies, fresh: data.fresh, topSeries: data.topSeries };
    // البنر من الكتالوج الذي اختاره المستخدم؛ ولو لم يصل أو لم يكن فيه ما يناسب التبويب فالمصمّم
    const picked = plan.hero ? (lists[plan.hero] ?? addonRows.heroItems(plan.hero, () => { if (ctx.state.home) renderHome(ctx.state.home); }) ?? []).filter((m) => m && wants(m.type)) : [];
    const heroItems = (picked.length ? picked : k === 'series' ? data.series : k === 'movie' ? data.movies : [data.movies?.[0], data.series?.[0], data.movies?.[1], data.series?.[1], data.movies?.[2]])
      .filter((m) => m && (m.background || m.poster))
      .slice(0, 5);
    page.append(kindTabs());
    if (heroItems.length) page.append(billboard(heroItems));
    page.classList.toggle('cn-hero-alt', HERO_FULL_BLEED && heroItems.length > 0);
    const rows = [];
    const list = (id, title, items, opts) => { if (items?.length && plan.shows(id)) rows.push([id, shaped(plan.shape(id), plan.title(id, title), items, opts)]); };
    const cont = continuing().filter((w) => wants(w.type));
    if (cont.length) rows.push(['continue', rail(plan.title('continue', 'أكمل المشاهدة'), cont.slice(0, 12), continueCard, { more: () => openLibrary('continue') })]);
    list('later', 'أتابعها', shelf('later').filter((x) => !x.type || wants(x.type)).slice(0, 16), { more: () => openLibrary('later') });
    const fresh = (ctx.state.updates ?? []).filter((g) => wants(g.kind === 'movie' ? 'movie' : 'series'));
    if (fresh.length) rows.push(['updates', rail(plan.title('updates', 'آخر التحديثات'), fresh, updateCard, { more: deps.openUpdates ? () => deps.openUpdates('cinema') : undefined })]);
    const skip = new Set(heroItems.map((m) => m.id));
    const rest = (all) => (all ?? []).filter((m) => !skip.has(m.id));
    // «الكل» يفتح نفس قائمة الصف من Cinemeta كاملة (homeLists)
    const all = (key) => ({ more: () => openList(homeLists()[key]) });
    if (wants('movie')) list('movies', 'أفلام رائجة الآن', data.movies?.length ? rest(data.movies) : [], all('movies'));
    if (wants('series')) list('series', 'مسلسلات يتابعها الجميع', data.series?.length ? rest(data.series) : [], all('series'));
    if (wants('movie')) list('topMovies', 'أعلى الأفلام تقييمًا', data.topMovies, { imdb: true, ...all('topMovies') });
    if (wants('movie')) list('fresh', `جديد ${new Date().getFullYear()}`, data.fresh, { sub: 'صدرت هذه السنة', ...all('fresh') });
    if (wants('series')) list('topSeries', 'أعلى المسلسلات تقييمًا', data.topSeries, { imdb: true, ...all('topSeries') });
    if (plan.shows('genres')) {
      const genreLists = [data.movies, data.series, data.topMovies, data.topSeries, data.fresh].map((l) => l ?? []);
      rows.push(['genres', genreGrid((g) => openDiscover({ genre: g, type: k === 'series' ? 'series' : 'movie' }), genreLists, k === 'series' ? 'series' : 'movie')]);
    }
    // ما اختاره المستخدم من كتالوجات إضافاته: بعد كل الأقسام، أو حيث رتّبها في «رئيسيتي». وبلا اختيار لا شيء
    const extra = addonRows.mount(wants, { layout: plan, split: plan.ordered });
    if (plan.ordered) rows.push(...(extra ?? []));
    page.append(...plan.arrange(rows));
    if (extra && !plan.ordered) page.append(extra);
    page.append(el('p', 'cn-credit', 'بيانات الأعمال من Cinemeta · القصص معرّبة · التشغيل من المصادر العربية'));
    q('cinemaHome').replaceChildren(page);
    return page;
  }

  function renderSkeleton() {
    const page = el('div', 'cn-home');
    // هيكل البانر بنفس مقاسات البانر الحقيقي: لا يقفز ما تحته حين تصل البيانات
    const bill = el('section', 'cn-bill');
    const info = el('div', 'cn-bill-info');
    info.append(el('div', 'cn-skel cn-skel-line'), el('div', 'cn-skel cn-skel-line short'));
    bill.append(el('div', 'cn-bill-stage cn-skel'), info, el('div', 'cn-bill-ticks'));
    page.append(kindTabs(), bill);
    page.classList.toggle('cn-hero-alt', HERO_FULL_BLEED);
    for (let r = 0; r < 2; r++) {
      const strip = el('div', 'cn-strip');
      for (let i = 0; i < 4; i++) strip.append(el('div', 'cn-skel cn-skel-poster'));
      page.append(strip);
    }
    q('cinemaHome').replaceChildren(page);
  }

  async function fetchHome() {
    const L = homeLists();
    const from = (l) => catalog(l.type, l.id, l.genre ? { genre: l.genre } : {});
    const [movies, series, fresh, topMovies, topSeries] = await Promise.all([
      from(L.movies).catch(() => []),
      from(L.series).catch(() => []),
      from(L.fresh).catch(() => []),
      from(L.topMovies).catch(() => []),
      from(L.topSeries).catch(() => []),
    ]);
    if (!movies.length && !series.length && !fresh.length && !topMovies.length && !topSeries.length) {
      throw new Error('CINEMA_HOME_EMPTY');
    }
    const cut = (list) => list.slice(0, 20).map(slim);
    const data = { movies: cut(movies), series: cut(series), fresh: cut(fresh), topMovies: cut(topMovies), topSeries: cut(topSeries), fetchedAt: Date.now() };
    return data;
  }

  // ‹2› stateful statements in between stay in cinema.js
  // «آخر التحديثات» من ذاكرة VANTARA: حلقات المسلسلات الجديدة والأفلام التي توفّرت
  let updatesAt = 0;

  async function loadUpdates() {
    if (Date.now() - updatesAt < 120_000) return;
    const groups = await latestGroups('cinema').catch(() => null);
    // null فشل: يبقى المعروض. وقائمة فارغة صحيحة (أُخفي كل ما فيها) تُفرغ الصف
    if (!groups || (!groups.length && !ctx.state.updates?.length)) return;
    if (groups.length) updatesAt = Date.now();
    ctx.state.updates = groups;
    if (ctx.state.home && (deps.currentPage() !== 'home' || q('cinemaHome').hidden)) renderHome(ctx.state.home);
  }

  /** بطاقة حدث: الملصق، الاسم، و«S02E05 · قبل ساعتين». */
  function updateCard(g) {
    const m = { id: g.work.slice('cinema:'.length), type: g.kind === 'movie' ? 'movie' : 'series', title: g.title, poster: g.cover };
    const c = posterCard(m);
    const meta = c.querySelector('.cn-poster-meta');
    // الأحدث ورقم خفيف بعدد ما نزل، كالمانجا: «S02E05 +3 · قبل ساعتين»
    const more = g.events?.length > 1 ? ` +${g.events.length}` : '';
    meta.replaceChildren(el('span', 'cn-poster-unit', `${unitLabel({ ...g, low: g.high, events: [g] })}${more} · ${agoAr(g.at)}`));
    meta.dir = 'auto';
    return c;
  }

  return { fetchHome, loadUpdates, renderHome, renderSkeleton, stopAddonRows: addonRows.stop };
}
