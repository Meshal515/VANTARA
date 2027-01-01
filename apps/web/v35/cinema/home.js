// Extracted from cinema.js (createCinema) by tools/agent/module-split.mjs factory.
// Closure inputs: stable = destructured once; live = read through ctx getters so reassignments stay visible.
import { imdbBackdrop } from '../../lib/official-art.js';
import { catalog, displayTitle } from '../../lib/cinema-meta.js';
import { agoAr, latestGroups, unitLabel } from '../updates-view.js';
import { getAddonRuntime } from '../../addons/runtime.js';
import { createAddonRowsHome } from './addon-rows-view.js';
import { createHomeCatalogs } from '../home-catalogs.js';
import { createHomeStage, pickOfDay } from '../home-stage.js';
import { homePlan } from '../../lib/home-layout.js';
import { wideCard } from '../home-rows.js';
import { swapRow } from '../motion-system.js';
import { episodeUnit, releaseNote, wideCards } from '../plural.js';

export function createCinemaHome(ctx) {
  const { HERO_FULL_BLEED, billboard, chart, continueCard, continuing, deps, el, genreGrid, homeLists, openDiscover, openLibrary, openList, openWork, posterCard, q, rail, shelf, slim } = ctx;
  // live: button, state

  const addonRows = createAddonRowsHome({
    account: () => deps.sync?.user?.userId ?? null, el, getRuntime: deps.addonRuntime ?? getAddonRuntime, posterCard, rail,
    shaped: (...args) => shaped(...args),
    get button() { return ctx.button; },
  });

  const catalogs = createHomeCatalogs({
    section: 'cinema', el, toast: (t) => deps.toast?.(t), account: () => deps.sync?.user?.userId ?? null, getRuntime: deps.addonRuntime ?? getAddonRuntime, shaped: (...args) => shaped(...args), works: (spec) => deps.catalogWorks?.(spec) ?? [], openCatalog: (spec) => deps.openCatalog?.(spec),
    adapt: (x) => ({ id: x.n, title: x.title, type: x.type ?? 'movie', poster: x.cover, background: x.wide, logo: x.logo, rating: x.score, year: x.year, genres: x.genres ?? [] }),
  });

  // ───────────── الرئيسية ─────────────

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

  const stage = createHomeStage({ el });
  const logoOf = (id) => (/^tt\d+$/.test(String(id)) ? `https://images.metahub.space/logo/medium/${id}/img` : null);
  const asScene = (m, more) => ({ id: m.id, title: displayTitle(m), logo: m.logo ?? logoOf(m.id), wide: [m.background, imdbBackdrop(m.id)], cover: m.poster, open: () => void openWork(m), cta: 'شاهد',
    facts: [stage.rate(m.rating), m.year ? String(m.year) : null, (m.genres ?? []).slice(0, 2).map((g) => ctx.genreAr(g)).join('، ')], ...more });
  /** الأول مشهدًا برقمه، والقائمة تكمل من الثاني بترتيبها نفسه. */
  function best(title, items, opts) {
    const s = chart(title, items, { ...opts, from: 1 });
    return stage.ranked(s, s.querySelector('.cn-chart-grid'), asScene(items[0]));
  }

  /** صف بالشكل الذي اختاره المستخدم في «رئيسيتي»: أغلفة أو عريض أو مرقّم. */
  function shaped(shape, title, items, opts = {}) {
    if (shape === 'ranked') {
      const node = best(title, items, opts);
      const sub = node.querySelector('.cn-rail-sub');
      if (opts.sub && sub) sub.textContent = opts.sub;
      else if (!opts.imdb) sub?.remove();
      return node;
    }
    if (shape === 'wide') {
      const node = rail(title, items, (m) => wideCard({ el, title: m.title, art: m.background ?? m.poster, life: { ref: `cinema:${m.id}`, work: m }, meta: [m.year, m.rating ? `★ ${m.rating.toFixed(1)}` : null], open: () => ctx.openWork(m) }), { ...opts, shelf: 'wide' });
      node.classList.add('hr-rail--wide');
      return node;
    }
    return rail(title, items, posterCard, opts);
  }

  // صف المتابعة ظاهر، وما يقوله هو و«أتابعها»، والبيانات التي رُسمت منها الرئيسية (anime/home.js: refreshHome)
  let contRow = null, contSays = '', painted = null;
  const saysOf = () => JSON.stringify([ctx.state.kind, continuing()]), newsOf = () => (ctx.state.updates ?? []).map((g) => `${g.ref ?? g.id}#${g.key ?? g.label ?? ''}`).join();
  let paintedNews = '';
  const continueRow = (cont, plan) => {
    if (!cont.length) return null;
    const resume = rail(plan.title('continue', 'أكمل المشاهدة'), cont.slice(0, 13), continueCard, { more: () => openLibrary('continue'), shelf: 'wide' });
    resume.dataset.history = '';
    return stage.lead(resume, resume.querySelector('.cn-strip'), { title: displayTitle(cont[0]), logo: logoOf(cont[0].id) });
  };
  function refreshHome(data) {
    if (!data) return;
    const says = saysOf(), k = ctx.state.kind;
    // «آخر التحديثات» وصلت بعد الرسم: كانت لا تظهر في الجلسة كلها
    const fresh = newsOf() !== paintedNews;
    if (data === painted && says === contSays && !fresh) return;
    if (data !== painted || fresh || !contRow?.isConnected) return void renderHome(data);
    const next = continueRow(continuing().filter((w) => k === 'all' || k === w.type), homePlan('cinema', deps.sync?.user?.userId ?? null));
    contRow = swapRow(contRow, next);
    contSays = says;
  }

  /** تغيّر السجل والرئيسية مرسومة: صف المتابعة وحده. وإن لم تُرسم بعد فترسمه حين تُفتح. */
  const refreshRow = () => { if (painted && contRow?.isConnected) refreshHome(painted); };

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
    contSays = saysOf();
    contRow = continueRow(cont, plan);
    painted = data;
    paintedNews = newsOf();
    if (contRow) rows.push(['continue', contRow]);
    const later = shelf('later').filter((x) => !x.type || wants(x.type));
    list('later', 'أتابعها', later.slice(0, 16), { more: () => openLibrary('later') });
    const fresh = (ctx.state.updates ?? []).filter((g) => wants(g.kind === 'movie' ? 'movie' : 'series'));
    if (fresh.length) rows.push(['updates', rail(plan.title('updates', 'آخر التحديثات'), fresh, updateCard, { more: deps.openUpdates ? () => deps.openUpdates('cinema') : undefined })]);
    const skip = new Set(heroItems.map((m) => m.id));
    const rest = (all) => (all ?? []).filter((m) => !skip.has(m.id));
    // «جديد» لا يعيد أول ما في «رائجة الآن» فوقه بصفّين
    const hot = new Set((data.movies ?? []).slice(0, 12).map((m) => m.id));
    // «الكل» يفتح نفس قائمة الصف من Cinemeta كاملة (homeLists)
    const all = (key) => ({ more: () => openList(homeLists()[key]) });
    if (wants('movie')) list('movies', 'أفلام رائجة الآن', data.movies?.length ? rest(data.movies) : [], all('movies'));
    // اختيار اليوم: من الأعلى تقييمًا، ليس في البنر ولا الأول في قائمته، ولا مما تتابعه
    const seen = new Set([...heroItems, ...cont, ...later, ...(data.topMovies ?? []).slice(0, 1), ...(data.topSeries ?? []).slice(0, 1)].map((m) => m.id));
    const daily = plan.shows('daily') ? pickOfDay([...(wants('movie') ? (data.topMovies ?? []).slice(1, 12) : []), ...(wants('series') ? (data.topSeries ?? []).slice(1, 12) : [])], { skip: (m) => seen.has(m.id) }) : null;
    if (daily) rows.push(['daily', stage.scene(asScene(daily, { kicker: plan.title('daily', 'اختيار اليوم من الأعلى تقييمًا'), cta: 'ابدأه الليلة' }))]);
    if (wants('series')) list('series', 'مسلسلات يتابعها الجميع', data.series?.length ? rest(data.series) : [], all('series'));
    if (wants('movie')) list('topMovies', 'أعلى الأفلام تقييمًا', data.topMovies, { imdb: true, ...all('topMovies') });
    if (wants('movie')) list('fresh', `جديد ${new Date().getFullYear()}`, rest(data.fresh).filter((m) => !hot.has(m.id)), { sub: 'صدرت هذه السنة', ...all('fresh') });
    if (wants('series')) list('topSeries', 'أعلى المسلسلات تقييمًا', data.topSeries, { imdb: true, ...all('topSeries') });
    if (plan.shows('genres')) {
      const genreLists = [data.movies, data.series, data.topMovies, data.topSeries, data.fresh].map((l) => l ?? []);
      const type = k === 'series' ? 'series' : 'movie';
      rows.push(['genres', genreGrid((g) => openDiscover({ genre: g, type }), genreLists, type, plan.title('genres', 'التصنيفات'), { limit: 8, more: () => openDiscover({ type }) })]);
    }
    // ما اختاره المستخدم من كتالوجات إضافاته: بعد كل الأقسام، أو حيث رتّبها في «رئيسيتي». وبلا اختيار لا شيء
    const extra = addonRows.mount(wants, { layout: plan, split: plan.split });
    if (plan.split) rows.push(...(extra ?? []));
    page.append(...catalogs.arrange(plan, rows));
    if (extra && !plan.split) page.append(extra);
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
      strip.dataset.shelf = 'cover';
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

  /** بطاقة حدث: الملصق، الاسم، و«م2 ح5» و«قبل ساعتين». */
  function updateCard(g) {
    const m = { id: g.work.slice('cinema:'.length), type: g.kind === 'movie' ? 'movie' : 'series', title: g.title, poster: g.cover };
    const c = posterCard(m);
    const meta = c.querySelector('.cn-poster-meta');
    // الأحدث وعدد ما نزل معه. العريض يقولها كلامًا: «الموسم 2 · الحلقة 5» ثم «3 حلقات جديدة · قبل ساعة»
    const n = g.events?.length ?? 1, more = n > 1 && !wideCards() ? ` +${n}` : '';
    // «م2 ح5» عربيًا (برنامج موسمه السنة نفسها: الحلقة وحدها)، ووقتها تحتها: S37E70 +8 · قبل 21 ساعة كانت تُقصّ في عرض الملصق
    const unit = g.kind !== 'movie' && g.season != null ? episodeUnit(g.season, g.high) : unitLabel({ ...g, low: g.high, events: [g] });
    meta.classList.add('cn-poster-meta--event');
    meta.replaceChildren(el('b', 'cn-poster-unit', `${unit}${more}`), el('span', null, releaseNote(n, 'episode', agoAr(g.at))));
    return c;
  }

  return { fetchHome, loadUpdates, refreshHome, refreshRow, renderHome, renderSkeleton, stopAddonRows: addonRows.stop };
}
