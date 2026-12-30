// Extracted from cinema.js (createCinema) by tools/agent/module-split.mjs factory.
// Closure inputs: stable = destructured once; live = read through ctx getters so reassignments stay visible.
import { catalog, displayTitle } from '../../lib/cinema-meta.js';
import { agoAr, latestGroups, unitLabel } from '../updates-view.js';
import { getAddonRuntime } from '../../addons/runtime.js';
import { createAddonRowsHome } from './addon-rows-view.js';
import { createHomeStage, pickOfDay } from '../home-stage.js';

export function createCinemaHome(ctx) {
  const { HERO_FULL_BLEED, billboard, chart, continueCard, continuing, deps, el, genreGrid, homeLists, openDiscover, openLibrary, openList, openWork, posterCard, q, rail, shelf, slim } = ctx;
  // live: button, state

  const addonRows = createAddonRowsHome({
    account: () => deps.sync?.user?.userId ?? null, el, getRuntime: deps.addonRuntime ?? getAddonRuntime, posterCard, rail,
    get button() { return ctx.button; },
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
  const metahub = (kind, id) => (/^tt\d+$/.test(String(id)) ? `https://images.metahub.space/${kind}/medium/${id}/img` : null);
  const logoOf = (id) => metahub('logo', id);
  const asScene = (m, more) => ({ id: m.id, title: displayTitle(m), logo: m.logo ?? logoOf(m.id), wide: [m.background, metahub('background', m.id)], cover: m.poster, open: () => void openWork(m), cta: 'شاهد',
    facts: [stage.rate(m.rating), m.year ? String(m.year) : null, (m.genres ?? []).slice(0, 2).map((g) => ctx.genreAr(g)).join('، ')], ...more });
  /** الأول مشهدًا برقمه، والقائمة تكمل من الثاني بترتيبها نفسه. */
  function best(title, items, opts) {
    const s = chart(title, items, { ...opts, from: 1 });
    return stage.ranked(s, s.querySelector('.cn-chart-grid'), asScene(items[0]));
  }

  function renderHome(data) {
    ctx.state.hero.tween?.kill?.();
    const page = el('div', 'cn-home');
    const k = ctx.state.kind;
    const wants = (t) => k === 'all' || k === t;
    const heroItems = (k === 'series' ? data.series : k === 'movie' ? data.movies : [data.movies?.[0], data.series?.[0], data.movies?.[1], data.series?.[1], data.movies?.[2]])
      .filter((m) => m && (m.background || m.poster))
      .slice(0, 5);
    page.append(kindTabs());
    if (heroItems.length) page.append(billboard(heroItems));
    page.classList.toggle('cn-hero-alt', HERO_FULL_BLEED && heroItems.length > 0);
    const cont = continuing().filter((w) => wants(w.type));
    if (cont.length) {
      const resume = rail('أكمل المشاهدة', cont.slice(0, 13), continueCard, { more: () => openLibrary('continue') });
      page.append(stage.lead(resume, resume.querySelector('.cn-strip'), { title: displayTitle(cont[0]), logo: logoOf(cont[0].id) }));
    }
    const later = shelf('later').filter((x) => !x.type || wants(x.type));
    if (later.length) page.append(rail('أتابعها', later.slice(0, 16), posterCard, { more: () => openLibrary('later') }));
    const fresh = (ctx.state.updates ?? []).filter((g) => wants(g.kind === 'movie' ? 'movie' : 'series'));
    if (fresh.length) page.append(rail('آخر التحديثات', fresh, updateCard, { more: deps.openUpdates ? () => deps.openUpdates('cinema') : undefined }));
    const skip = new Set(heroItems.map((m) => m.id));
    const rest = (list) => (list ?? []).filter((m) => !skip.has(m.id));
    // «جديد» لا يعيد أول ما في «رائجة الآن» فوقه بصفّين
    const hot = new Set((data.movies ?? []).slice(0, 12).map((m) => m.id));
    // «الكل» يفتح نفس قائمة الصف من Cinemeta كاملة (homeLists)
    const all = (key) => ({ more: () => openList(homeLists()[key]) });
    if (wants('movie') && data.movies?.length) page.append(rail('أفلام رائجة الآن', rest(data.movies), posterCard, all('movies')));
    // اختيار اليوم: من الأعلى تقييمًا، ليس في البنر ولا الأول في قائمته، ولا مما تتابعه
    const seen = new Set([...heroItems, ...cont, ...later, ...(data.topMovies ?? []).slice(0, 1), ...(data.topSeries ?? []).slice(0, 1)].map((m) => m.id));
    const daily = pickOfDay([...(wants('movie') ? (data.topMovies ?? []).slice(1, 12) : []), ...(wants('series') ? (data.topSeries ?? []).slice(1, 12) : [])], { skip: (m) => seen.has(m.id) });
    if (daily) page.append(stage.scene(asScene(daily, { kicker: 'اختيار اليوم من الأعلى تقييمًا', cta: 'ابدأه الليلة' })));
    if (wants('series') && data.series?.length) page.append(rail('مسلسلات يتابعها الجميع', rest(data.series), posterCard, all('series')));
    if (wants('movie') && data.topMovies?.length) page.append(best('أعلى الأفلام تقييمًا', data.topMovies, all('topMovies')));
    if (wants('movie') && rest(data.fresh).some((m) => !hot.has(m.id))) page.append(rail(`جديد ${new Date().getFullYear()}`, rest(data.fresh).filter((m) => !hot.has(m.id)), posterCard, { sub: 'صدرت هذه السنة', ...all('fresh') }));
    if (wants('series') && data.topSeries?.length) page.append(best('أعلى المسلسلات تقييمًا', data.topSeries, all('topSeries')));
    const genreLists = [data.movies, data.series, data.topMovies, data.topSeries, data.fresh].map((l) => l ?? []);
    page.append(genreGrid((g) => openDiscover({ genre: g, type: k === 'series' ? 'series' : 'movie' }), genreLists, k === 'series' ? 'series' : 'movie', 'التصنيفات', { limit: 8, more: () => openDiscover({ type: k === 'series' ? 'series' : 'movie' }) }));
    // ما اختاره المستخدم من كتالوجات إضافاته: بعد كل الأقسام، وبلا اختيار لا شيء
    const extra = addonRows.mount(wants);
    if (extra) page.append(extra);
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

  /** بطاقة حدث: الملصق، الاسم، و«م2 ح5» و«قبل ساعتين». */
  function updateCard(g) {
    const m = { id: g.work.slice('cinema:'.length), type: g.kind === 'movie' ? 'movie' : 'series', title: g.title, poster: g.cover };
    const c = posterCard(m);
    const meta = c.querySelector('.cn-poster-meta');
    // الأحدث ورقم خفيف بعدد ما نزل، كالمانجا: «م2 ح5 +3»
    const more = g.events?.length > 1 ? ` +${g.events.length}` : '';
    // «م2 ح5» عربيًا (برنامج موسمه السنة نفسها: الحلقة وحدها)، ووقتها تحتها: S37E70 +8 · قبل 21 ساعة كانت تُقصّ في عرض الملصق
    const unit = g.kind !== 'movie' && g.season != null ? (g.season < 1900 ? `م${g.season} ح${g.high}` : `الحلقة ${g.high}`) : unitLabel({ ...g, low: g.high, events: [g] });
    meta.classList.add('cn-poster-meta--event');
    meta.replaceChildren(el('b', 'cn-poster-unit', `${unit}${more}`), el('span', null, agoAr(g.at)));
    return c;
  }

  return { fetchHome, loadUpdates, renderHome, renderSkeleton, stopAddonRows: addonRows.stop };
}
