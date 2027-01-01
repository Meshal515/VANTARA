import { diagnosticsUi } from '../lib/diagnostics-ui.js';
/**
 * VANTARA CINEMA — أفلام ومسلسلات عالمية مترجمة.
 *
 * البيانات من Cinemeta، والتشغيل من المصادر العربية في البيان (`content: cinema`)
 * عبر محرك الأنمي نفسه، بالمسار السريع (lib/cinema-fast.js): بحث متدفق، وأول
 * تشغيل صالح يفوز، والبقية تكمل في الخلفية.
 *
 * التصميم خاص بالسينما (`cn-` في cinema.css): الصورة تُعرض كاملة لا يغطيها
 * شيء، والكلام والأزرار تحتها؛ ملصقات بحواف حادة، وقائمة IMDb مرقّمة.
 * المشترك مع بقية VANTARA: الهيكل، والتنقّل، وورقة السيرفرات والمشغّل بلون
 * القسم.
 *
 * «قائمتي» و«المفضلة» و«أكمل المشاهدة» في حسابك (نفس جداول المانجا والأنمي بمرجع
 * `cinema:<IMDb>`)، والوقت يُحتسب لقسم السينما في الإحصاءات.
 */

import { watchedHere } from '../lib/tune/downloads.js';
import { quietHost } from './moment/quiet.js';
import { nativeFollowTime, flushFollowTime } from '../lib/follow-time.js';
import { cinemaPositionKey, createPositionSync } from '../lib/watch-position.js';
import { isNative } from '../pwa/platform.js';
import { addonName, createServerSheet } from './server-sheet.js';
import { isChecking, isUnavailable, isValid, validity } from '../lib/route-validity.js';
import { isTorrentRoute } from '../lib/route-family.js';
import { artMark, glyph } from './icons.js';
import { revealIn } from './motion.js';
import { clockText, paintSays } from './arrival.js';
import { weave } from './motion-system.js';
import * as engine from '../lib/anime-engine.js';
import { GENRES_AR, TYPE_AR, displayTitle } from '../lib/cinema-meta.js';
import { imdbBackdrop, officialArt } from '../lib/official-art.js';
import { tagWork } from '../lib/removed-works.js';
import { cardWork } from './card-life.js';
import { leftLabel, wideCards } from './plural.js';
import { routeFailureMessage } from '../lib/source-states.js';
import { mergeWork } from '../lib/cinema-identity.js';
import { report as reportUpdate } from '../lib/update-engine.js';
import { createMemory, createMetrics } from '../lib/cinema-fast.js';
import { asButton, moreButton } from './watch-menu.js';
import { cinemaEpisodeKey, syncOps } from './episode-marks.js';
import { EMPTY_COPY, LIBRARY_TABS } from './library-model.js';
import { createCinemaStorage } from './cinema/storage.js';
import { createCinemaAccount } from './cinema/account.js';
import { createCinemaWatched } from './cinema/watched.js';
import { createCinemaStory } from './cinema/story.js';
import { relativeAr } from '../lib/anime-meta.js';
import { createCinemaBits } from './cinema/bits.js';
import { createCinemaCards } from './cinema/cards.js';
import { createCinemaHero } from './cinema/hero.js';
import { createCinemaHome } from './cinema/home.js';
import { createCinemaSources } from './cinema/sources.js';
import { createCinemaPrewarm } from './cinema/prewarm.js';
import { createCinemaUpdateProbes } from './cinema/update-probes.js';
import { createCinemaSourcePerf } from './cinema/source-perf.js';
import { createCinemaHeaderTools } from './cinema/header-tools.js';
import { createCinemaPlayback } from './cinema/playback.js';
import { createCinemaDiscover } from './cinema/discover.js';

const HOME_KEY = 'cinema.home.v3';
const OVERVIEW_KEY = 'vantara.cinema.overviews.v1';
const STALE_MS = 6 * 3_600_000;
const HERO_SECONDS = 8;
/**
 * البانر البديل (خيار للمالك): الخلفية بعرض الشاشة تبدأ من أعلاها تحت ترويسة شفافة
 * تصير معتمة مع التمرير، والشعار فوق أسفل الصورة. كله خلف صنف واحد `cn-hero-alt`:
 * false يعيد البانر الأصلي كما كان.
 */
export const HERO_FULL_BLEED = true;
const STATE_AR_ROUTE = { RESOLVING: 'يتجهّز…', READY: 'جاهز', UNAVAILABLE: 'غير متاح', FAILED: 'فشل التشغيل' };
const SOURCE_NAMES = { faselhd: 'FaselHD', arabseed: 'ArabSeed', egydead: 'EgyDead', cimaleek: 'Cimaleek', tuktukcinema: 'TukTuk', asia2tv: 'Asia2TV', akwam: 'Akwam' };
/** Display metadata stays separate from the internal routing key/configured URL. */
export const routeSourceLabel = (route) => SOURCE_NAMES[route.sourceId]
  ?? route.sourceName
  ?? (String(route.sourceId ?? '').startsWith('addon|') ? addonName(route.sourceId) : route.sourceId);
/** Native runtime selection is separate from a successful HTTP probe. */
// صالح / قيد الفحص / غير متاح من مصدر واحد (lib/route-validity.js)
export const routeSelectable = (r) => isValid(r);
export const routePending = (r) => isChecking(r);
export const routeDisplayName = (r) => String(r.sourceId ?? '').startsWith('addon|')
  ? routeSourceLabel(r) : (/[\u0600-\u06FF]/.test(String(r.code ?? '')) && r.server ? r.server : r.code ?? r.server ?? 'سيرفر');
const GENRES = ['Action', 'Drama', 'Thriller', 'Comedy', 'Crime', 'Sci-Fi', 'Horror', 'Romance', 'Adventure', 'Mystery', 'Fantasy', 'Animation', 'War', 'History', 'Documentary', 'Family'];

const userKey = (base, userId) => `vantara.cinema.${base}.v1.${userId ? `user.${encodeURIComponent(userId)}` : 'guest'}`;
const readJson = (key, fallback) => {
  try {
    return JSON.parse(globalThis.localStorage?.getItem(key) ?? 'null') ?? fallback;
  } catch {
    return fallback;
  }
};
const writeJson = (key, value) => {
  try {
    globalThis.localStorage?.setItem(key, JSON.stringify(value));
  } catch {
    // تخزين ممتلئ أو ممنوع
  }
};
/** مفتاح المشاهدة: الفيلم برقمه، والمسلسل برقمه وموسمه (حلقات كل موسم تبدأ من 1). */
export const playKey = (m, season = null) => (m.type === 'series' ? `${m.id}:${season ?? 1}` : m.id);
const slim = (m) => ({ id: m.id, type: m.type, title: m.title, poster: m.poster, background: m.background, logo: m.logo ?? null, year: m.year, rating: m.rating, genres: (m.genres ?? []).slice(0, 3) });

/** «112 min» ← «1 س 52 د». */
export function runtimeAr(runtime) {
  const n = Number.parseInt(String(runtime ?? ''), 10);
  if (!Number.isFinite(n) || n <= 0) return null;
  const h = Math.floor(n / 60);
  const m = n % 60;
  return h ? `${h} س${m ? ` ${m} د` : ''}` : `${m} د`;
}
/** «باقي 34 د» من موضع ومدة بالملّي ثانية. */
export function remainingAr(position, duration) {
  if (!duration || position >= duration) return null;
  const left = Math.max(1, Math.round((duration - position) / 60_000));
  return left >= 60 ? `باقي ${Math.floor(left / 60)} س ${left % 60} د` : `باقي ${left} د`;
}
/**
 * سطر قائمة IMDb تحت الاسم: «★ 8.1 · 2026 · دراما، جريمة». التقييم داخل سطر عمله
 * (لا عمود عائم يجاور العمود التالي)، ويظهر للكل أو لا يظهر لأحد: إن غاب عن عمل
 * واحد من القائمة لا نعرضه لبقيتها.
 */
export function chartLines(items, genre = (g) => g) {
  const list = items.slice(0, 13);
  const rated = list.length > 0 && list.every((m) => Number.isFinite(m.rating) && m.rating > 0);
  return list.map((m) => [rated ? `★ ${m.rating.toFixed(1)}` : null, m.year, (m.genres ?? []).slice(0, 2).map(genre).join('، ')].filter(Boolean).join(' · '));
}
/**
 * صورة لكل نوع من أعمال الرئيسية نفسها: أول عمل مشهور من النوع له خلفية، ولا يتكرر
 * عمل في بلاطتين ما وُجد غيره. ما لا يجد له عملًا يبقى خارج الخريطة (يُجلب لاحقًا).
 */
export function genreCovers(genres, lists) {
  const pool = lists.flat().filter((m) => m?.background);
  const used = new Set();
  const out = new Map();
  for (const g of genres) {
    const fits = pool.filter((m) => (m.genres ?? []).includes(g));
    const pick = fits.find((m) => !used.has(m.id)) ?? fits[0];
    if (!pick) continue;
    used.add(pick.id);
    out.set(g, pick);
  }
  return out;
}
// ───────────── اكتشف: الفلاتر المتقدمة ─────────────
export const DISCOVER_DEFAULTS = Object.freeze({ genres: [], yearFrom: null, yearTo: null, minRating: 0, sort: 'popular' });
export const SORT_AR = { popular: 'الأشهر', rating: 'الأعلى تقييمًا', newest: 'الأحدث' };
/** كم فلترًا فعّالًا (رقم صغير على زر القمع). */
export const activeFilterCount = (f) => (f.genres?.length ?? 0) + (f.yearFrom || f.yearTo ? 1 : 0) + (f.minRating ? 1 : 0) + (f.sort && f.sort !== 'popular' ? 1 : 0);
/** ما لا يفهمه Cinemeta يُطبَّق هنا: كل التصنيفات المختارة، مدى السنوات، وأقل تقييم. */
export function applyDiscoverFilters(items, f) {
  const from = f.yearFrom ?? -Infinity;
  const to = f.yearTo ?? Infinity;
  return items.filter((m) => {
    if (!m) return false;
    if ((f.genres ?? []).some((g) => !(m.genres ?? []).includes(g))) return false;
    const y = Number.parseInt(String(m.year ?? ''), 10);
    if ((f.yearFrom || f.yearTo) && !(y >= from && y <= to)) return false;
    if (f.minRating && !(m.rating >= f.minRating)) return false;
    return true;
  });
}
/**
 * من أين تُجلب الصفحات وبأي ترتيب: «الأشهر» و«الأعلى تقييمًا» قائمة واحدة بأول تصنيف،
 * و«الأحدث» قوائم السنوات من الأحدث نزولًا (فالترتيب حقيقي لا داخل الصفحة وحدها).
 */
export function discoverStreams(type, f, thisYear = new Date().getFullYear()) {
  const genre = f.genres?.[0] ?? '';
  if (f.sort === 'newest') {
    const out = [];
    for (let y = Math.min(f.yearTo ?? thisYear, thisYear); y >= (f.yearFrom ?? 1950); y--) out.push({ type, id: 'year', genre: String(y) });
    return out;
  }
  return [{ type, id: f.sort === 'rating' ? 'imdbRating' : 'top', genre }];
}
/** آخر ما بُحث عنه: الأحدث أولًا، بلا تكرار (حالة الأحرف لا تهم)، ثمانية على الأكثر. */
export function pushRecentSearch(list, term) {
  const t = String(term ?? '').trim();
  if (t.length < 2) return list;
  return [t, ...list.filter((x) => x.toLowerCase() !== t.toLowerCase())].slice(0, 8);
}
/** صفوف الرئيسية ومصدر كل منها في Cinemeta: «الكل» يفتح القائمة نفسها لا قائمة قريبة منها. */
export function homeLists(year = new Date().getFullYear()) {
  return {
    movies: { title: 'أفلام رائجة الآن', type: 'movie', id: 'top', genre: '' },
    series: { title: 'مسلسلات يتابعها الجميع', type: 'series', id: 'top', genre: '' },
    topMovies: { title: 'أعلى الأفلام تقييمًا', type: 'movie', id: 'rated', genre: '' },
    topSeries: { title: 'أعلى المسلسلات تقييمًا', type: 'series', id: 'rated', genre: '' },
    fresh: { title: `جديد ${year}`, type: 'movie', id: 'year', genre: String(year) },
  };
}
export const seasonsAr = (n) => (n === 1 ? 'موسم واحد' : n === 2 ? 'موسمان' : n <= 10 ? `${n} مواسم` : `${n} موسمًا`);

export function createCinema(deps) {
  const { q, el, toast } = deps;
  const currentUser = () => deps.sync?.user?.userId ?? null;
  // الترويسة فوق البانر البديل: شفافة في أعلى الصفحة، معتمة متى بدأ التمرير
  // مرجع محفوظ يُفصل في destroy (#311 D-011): كان مستمعًا مجهولًا يبقى بعد تدمير القشرة ويتكرر مع كل تركيب
  const onHeaderScroll = () => deps.root?.classList?.toggle('cn-scrolled', globalThis.scrollY > 8);
  globalThis.addEventListener?.('scroll', onHeaderScroll, { passive: true });
  /** مراقبو «المزيد» الأحياء: شبكة استُبدلت يُفصل مراقبها (#311 D-015). */
  const gridWatchers = new Set();
  const state = {
    home: null,
    loading: null,
    kind: 'all',
    hero: { index: 0, tween: null, items: [] },
    detail: null,
    details: new Map(),
    season: 1,
    token: 0,
    works: new Map(),
    warm: null,
    playing: null,
    libraryTab: 'continue',
    discover: { query: '', type: 'movie', token: 0, filters: { ...DISCOVER_DEFAULTS, genres: [] } },
  };

  // Update retained work UI without running discovery again or touching source state.
  const paintDiagnosticEntry = () => {
    const host = q('cinemaSources');
    if (!host) return;
    host.querySelectorAll('.cn-diag-open').forEach(node => node.remove());
    if (diagnosticsUi.visible() && host.dataset.state === 'none' && state.detail) {
      host.append(button('cn-link cn-diag-open', 'افحص المصادر', () => diagnoseSheet(state.detail)));
    }
  };
  const offDiagnostics = diagnosticsUi.subscribe(paintDiagnosticEntry);

  // Moved to cinema/storage.js (5 declarations; 1 stateful statements stay here in order). Created lazily.
  var cinemaStorageSection$;
  function cinemaStorageSection() {
    return (cinemaStorageSection$ ??= createCinemaStorage({
      get readJson() { return readJson; },
      get userKey() { return userKey; },
      get currentUser() { return currentUser; },
      get deps() { return deps; },
      get writeJson() { return writeJson; },
      get slim() { return slim; },
      get markAccount() { return markAccount; },
      get completeOnce() { return completeOnce; },
      get renderDetail() { return renderDetail; },
      get state() { return state; },
    }));
  }
  function recordWatch() { return cinemaStorageSection().recordWatch.apply(this, arguments); }
  function watchAll() { return cinemaStorageSection().watchAll.apply(this, arguments); }
  const positions = createPositionSync(deps.sync);
  // ‹2› cinema/storage.js: declarations that were here moved with the section above
  // ───────────── الحساب ─────────────
  // نفس جداول المانجا والأنمي بمرجع `cinema:<IMDb>`: «قائمتي» = library، «المفضلة» =
  // favorite، و«أكمل المشاهدة» = work_views. فتصل لكل أجهزتك وتظهر في ملفك.
  // موضع التوقف داخل الحلقة وحده على الجهاز (مثل الأنمي).
  const sync = deps.sync;
  // Moved to cinema/account.js (8 declarations; 3 stateful statements stay here in order). Created lazily.
  var cinemaAccountSection$;
  function cinemaAccountSection() {
    return (cinemaAccountSection$ ??= createCinemaAccount({
      get sync() { return sync; },
      get types() { return types; },
      get watchAll() { return watchAll; },
      get writeJson() { return writeJson; },
      get userKey() { return userKey; },
      get currentUser() { return currentUser; },
    }));
  }
  function descriptor() { return cinemaAccountSection().descriptor.apply(this, arguments); }
  function healStoredType() { return cinemaAccountSection().healStoredType.apply(this, arguments); }
  function me() { return cinemaAccountSection().me.apply(this, arguments); }
  function refOf() { return cinemaAccountSection().refOf.apply(this, arguments); }
  function rememberType() { return cinemaAccountSection().rememberType.apply(this, arguments); }
  function rows() { return cinemaAccountSection().rows.apply(this, arguments); }
  try { globalThis.localStorage?.removeItem('vantara.cinema.types.v1'); } catch {}
  const types = readJson(cinemaAccountSection().TYPES_KEY, {});
  // ‹2› cinema/account.js: declarations that were here moved with the section above
  // Moved to cinema/watched.js (12 declarations; 1 stateful statements stay here in order). Created lazily.
  var cinemaWatchedSection$;
  function cinemaWatchedSection() {
    return (cinemaWatchedSection$ ??= createCinemaWatched({
      get me() { return me; },
      get sync() { return sync; },
      get rows() { return rows; },
      get watchAll() { return watchAll; },
      get slim() { return slim; },
      get writeJson() { return writeJson; },
      get userKey() { return userKey; },
      get currentUser() { return currentUser; },
      get markAccount() { return markAccount; },
      get refOf() { return refOf; },
      get rememberType() { return rememberType; },
      get descriptor() { return descriptor; },
      get types() { return types; },
      get state() { return state; },
    }));
  }
  function continuing() { return cinemaWatchedSection().continuing.apply(this, arguments); }
  function epSeen() { return cinemaWatchedSection().epSeen.apply(this, arguments); }
  function inList() { return cinemaWatchedSection().inList.apply(this, arguments); }
  function markEpisodes() { return cinemaWatchedSection().markEpisodes.apply(this, arguments); }
  function recordView() { return cinemaWatchedSection().recordView.apply(this, arguments); }
  function resumePoint() { return cinemaWatchedSection().resumePoint.apply(this, arguments); }
  function seasonSeen() { return cinemaWatchedSection().seasonSeen.apply(this, arguments); }
  function shelf() { return cinemaWatchedSection().shelf.apply(this, arguments); }
  function toggleList() { return cinemaWatchedSection().toggleList.apply(this, arguments); }
  function markAccount(m, pairs, on) {
    if (!me() || !sync?.enqueue) return;
    const keys = pairs.map(([s, n]) => cinemaEpisodeKey(m.id, s, n));
    rememberType(m);
    for (const { op, payload } of syncOps(refOf(m.id), keys, on)) sync.enqueue(op, payload);
  }
  // ‹2› cinema/watched.js: declarations that were here moved with the section above

  // ───────────── القصة بالعربية ─────────────
  // Cinemeta يعطيها بالإنجليزية؛ الخادم يعرّبها مرة لكل نص ويحفظها للجميع،
  // وهنا نسخة على الجهاز فلا تُطلب مرتين. البصمة تكشف تغيّر النص في المصدر.

  const overviews = readJson(OVERVIEW_KEY, {});
  // Moved to cinema/story.js (4 declarations; 1 stateful statements stay here in order). Created lazily.
  var cinemaStorySection$;
  function cinemaStorySection() {
    return (cinemaStorySection$ ??= createCinemaStory({
      get overviews() { return overviews; },
      get writeJson() { return writeJson; },
      get OVERVIEW_KEY() { return OVERVIEW_KEY; },
      get deps() { return deps; },
      get state() { return state; },
      get q() { return q; },
    }));
  }
  function arabize() { return cinemaStorySection().arabize.apply(this, arguments); }
  function cachedOverview() { return cinemaStorySection().cachedOverview.apply(this, arguments); }

  // Moved to cinema/bits.js (12 declarations; 2 stateful statements stay here in order). Created lazily.
  var cinemaBitsSection$;
  function cinemaBitsSection() {
    return (cinemaBitsSection$ ??= createCinemaBits({
      get el() { return el; },
      get runtimeAr() { return runtimeAr; },
      get types() { return types; },
      get state() { return state; },
      get rememberType() { return rememberType; },
      get openWork() { return openWork; },
      get heroPick() { return cinemaStorageSection().heroPick; },
    }));
  }
  function emptyBox() { return cinemaBitsSection().emptyBox.apply(this, arguments); }
  function facts() { return cinemaBitsSection().facts.apply(this, arguments); }
  function image() { return cinemaBitsSection().image.apply(this, arguments); }
  function opener() { return cinemaBitsSection().opener.apply(this, arguments); }
  function prefetch() { return cinemaBitsSection().prefetch.apply(this, arguments); }
  function removed() { return cinemaBitsSection().removed.apply(this, arguments); }
  function text() { return cinemaBitsSection().text.apply(this, arguments); }
  function titleMark() { return cinemaBitsSection().titleMark.apply(this, arguments); }
  const button = (cls, html, onClick, label) => {
    const b = el('button', cls);
    b.type = 'button';
    b.innerHTML = html;
    if (label) b.setAttribute('aria-label', label);
    b.onclick = onClick;
    return b;
  };
  const genreAr = (g) => GENRES_AR[g] ?? g;
  // ‹2› cinema/bits.js: declarations that were here moved with the section above

  // ───────────── البطاقات ─────────────

  /** ملصق: الصورة نظيفة بلا شارات فوقها، والمعلومة تحتها. */
  function posterCard(m) {
    const c = cardWork(tagWork(el('button', 'cn-poster'), refOf(m.id)), { ref: refOf(m.id), work: m });
    c.type = 'button';
    c.setAttribute('aria-label', displayTitle(m));
    const art = el('span', 'cn-poster-art');
    art.append(image(m.poster));
    const meta = el('span', 'cn-poster-meta');
    // التقييم ثم السنة، كبطاقة الأنمي والمانجا: ترتيب واحد ونجمة واحدة في الأقسام
    if (m.rating) {
      const rate = el('span', 'cn-poster-rate');
      rate.innerHTML = `${glyph('star', { size: 10, filled: true })}<b>${m.rating.toFixed(1)}</b>`;
      meta.append(rate);
    }
    meta.append(el('span', null, String(m.year ?? TYPE_AR[m.type] ?? '')));
    c.append(art, text('span', 'cn-poster-title', displayTitle(m)), meta);
    return opener(c, m);
  }

  // مثلث التشغيل الأبيض بفراغ على شكله (التصميم المعتمد، نفسه في بطاقة الأنمي)
  const CN_PLAY_TRI = artMark('play');
  /** «أكمل المشاهدة»: إطار عريض، شريط أحمر رفيع، وكم باقي. `record`: بطاقة «آخر المشاهدات» في المكتبة. */
  function continueCard(w, { record = false } = {}) {
    const e = w.episodes?.[`${w.season ?? 0}:${w.episode}`] ?? {};
    const ratio = e.duration ? Math.min(1, e.position / e.duration) : 0;
    const c = asButton(el('div', 'cn-wide'), displayTitle(w));
    c.dataset.ref = refOf(w.id);
    tagWork(c, refOf(w.id));
    cardWork(c, { ref: refOf(w.id), work: { title: displayTitle(w), type: w.type, poster: w.poster, background: w.background } });
    const art = el('span', 'cn-wide-art');
    // البطاقة عريضة: الخلفية العريضة دائمًا، لا الملصق الطولي مضغوطًا (ملاحظة المالك). الأعمال الآتية من الحساب
    // بلا خلفية محفوظة تأخذ خلفية IMDb الرسمية بمعرّفها، والملصق آخر بديل
    const wide = officialArt(w.background) ?? imdbBackdrop(w.id);
    art.append(image(wide ?? w.poster, 'cn-img', { fallback: wide ? w.poster : null }));
    const bar = el('span', 'cn-progress');
    const fill = el('i');
    fill.style.width = `${(ratio * 100).toFixed(1)}%`;
    bar.append(fill);
    art.append(bar);
    const where = w.type === 'series' ? `الموسم ${w.season} · الحلقة ${w.episode}` : 'فيلم';
    const left = e.done ? 'شوهد' : wideCards() && !record ? leftLabel(e.position, e.duration) : remainingAr(e.position, e.duration);
    // ⋮ بجانب الاسم: المفضلة وقائمتي والحذف من السجل
    const name = el('span', 'cw-name');
    name.append(text('span', 'cn-wide-title', displayTitle(w)), moreButton(el, () => openContinueMenu(w), `خيارات ${displayTitle(w)}`));
    c.append(art, name, el('span', 'cn-wide-sub', (record ? [where] : [where, left]).filter(Boolean).join(' · ')));
    // بطاقة «آخر المشاهدات» المعتمدة في المكتبة (مثل الأنمي): الغلاف يسار وزر التشغيل يمين على حافة اللقطة،
    // و«منذ متى» تحت. تظهر في شبكة المكتبة وحدها (cinema.css)؛ صف الرئيسية كما هو
    const poster = el('span', 'cn-wide-poster');
    if (w.poster) poster.append(image(w.poster));
    const play = el('span', 'cn-wide-play');
    play.innerHTML = CN_PLAY_TRI;
    play.setAttribute('aria-hidden', 'true');
    c.append(poster, play);
    // الوقت كله سطر واحد تحت الحلقة: كم باقي ومتى. «باقي» كان ذيل سطر الموسم فيُقصّ على الجوال
    if (record) c.append(clockText(el('span', 'cn-wide-when'), () => [left, w.at && relativeAr(w.at)].filter(Boolean).join(' · ')));
    return opener(c, w, { autoplay: false });
  }

  // Moved to cinema/cards.js (6 declarations; 2 stateful statements stay here in order). Created lazily.
  var cinemaCardsSection$;
  function cinemaCardsSection() {
    return (cinemaCardsSection$ ??= createCinemaCards({
      refreshRow: () => cinemaHomeSection().refreshRow(),
      get watchAll() { return watchAll; },
      get userKey() { return userKey; },
      get currentUser() { return currentUser; },
      get me() { return me; },
      get sync() { return sync; },
      get refOf() { return refOf; },
      get deps() { return deps; },
      get state() { return state; },
      get continuing() { return continuing; },
      get renderLibrary() { return renderLibrary; },
      get toast() { return toast; },
      get el() { return el; },
      get inList() { return inList; },
      get toggleList() { return toggleList; },
      get posterCard() { return posterCard; },
      get button() { return button; },
      get chartLines() { return chartLines; },
      get genreAr() { return genreAr; },
      get image() { return image; },
      get text() { return text; },
      get opener() { return opener; },
      get genreCovers() { return genreCovers; },
      get readJson() { return readJson; },
      get writeJson() { return writeJson; },
      get GENRES() { return GENRES; },
    }));
  }
  function chart() { return cinemaCardsSection().chart.apply(this, arguments); }
  function genreGrid() { return cinemaCardsSection().genreGrid.apply(this, arguments); }
  function openContinueMenu() { return cinemaCardsSection().openContinueMenu.apply(this, arguments); }
  function rail() { return cinemaCardsSection().rail.apply(this, arguments); }

  // Moved to cinema/hero.js (1 declarations; 0 stateful statements stay here in order). Created lazily.
  var cinemaHeroSection$;
  function cinemaHeroSection() {
    return (cinemaHeroSection$ ??= createCinemaHero({
      get el() { return el; },
      get state() { return state; },
      get image() { return image; },
      get HERO_FULL_BLEED() { return HERO_FULL_BLEED; },
      get titleMark() { return titleMark; },
      get facts() { return facts; },
      get genreAr() { return genreAr; },
      get button() { return button; },
      get openWork() { return openWork; },
      get toggleList() { return toggleList; },
      get toast() { return toast; },
      get inList() { return inList; },
      get opener() { return opener; },
      get HERO_SECONDS() { return HERO_SECONDS; },
      get deps() { return deps; },
      get q() { return q; },
    }));
  }
  function billboard() { return cinemaHeroSection().billboard.apply(this, arguments); }

  // Moved to cinema/home.js (7 declarations; 2 stateful statements stay here in order). Created lazily.
  var cinemaHomeSection$;
  function cinemaHomeSection() {
    return (cinemaHomeSection$ ??= createCinemaHome({
      get genreAr() { return genreAr; },
      get el() { return el; },
      get button() { return button; },
      get state() { return state; },
      get billboard() { return billboard; },
      get HERO_FULL_BLEED() { return HERO_FULL_BLEED; },
      get continuing() { return continuing; },
      get rail() { return rail; },
      get continueCard() { return continueCard; },
      get openLibrary() { return openLibrary; },
      get shelf() { return shelf; },
      get posterCard() { return posterCard; },
      get deps() { return deps; },
      get openList() { return openList; },
      get homeLists() { return homeLists; },
      get chart() { return chart; },
      get genreGrid() { return genreGrid; },
      get openDiscover() { return openDiscover; },
      get q() { return q; },
      get openWork() { return openWork; },
      get slim() { return slim; },
    }));
  }
  function fetchHome() { return cinemaHomeSection().fetchHome.apply(this, arguments); }
  function loadUpdates() { return cinemaHomeSection().loadUpdates.apply(this, arguments); }
  function renderHome() { return cinemaHomeSection().renderHome.apply(this, arguments); }
  function renderSkeleton() { return cinemaHomeSection().renderSkeleton.apply(this, arguments); }

  async function loadHome({ force = false } = {}) {
    if (state.loading) return state.loading;
    const run = async () => {
      if (!state.home) {
        const cached = (await deps.readKv(HOME_KEY))?.value;
        if (cached?.movies) {
          state.home = cached;
          revealIn(renderHome(cached));
        } else renderSkeleton();
      }
      if (!force && state.home && Date.now() - (state.home.fetchedAt ?? 0) < STALE_MS) return;
      try {
        const fresh = await fetchHome();
        const first = !state.home;
        state.home = fresh;
        void deps.writeKv(HOME_KEY, fresh);
        if (first || deps.currentPage() !== 'home' || q('cinemaHome').hidden) {
          const view = renderHome(fresh);
          if (first) revealIn(view);
        }
      } catch {
        if (!state.home) {
          const box = emptyBox('offline', 'تعذّر جلب الأفلام', 'تحقّق من الاتصال ثم أعد المحاولة.');
          box.append(button('cn-btn cn-btn--play', 'أعد المحاولة', () => void loadHome({ force: true })));
          q('cinemaHome').replaceChildren(box);
        }
      }
    };
    state.loading = run().finally(() => (state.loading = null));
    return state.loading;
  }

  function show() {
    state.discover.list = null;
    if (state.home && !state.loading) renderHome(state.home);
    void loadHome();
    void loadUpdates();
  }
  // ‹2› cinema/home.js: declarations that were here moved with the section above

  // ───────────── المصادر ─────────────

  // المسار السريع (lib/cinema-fast.js): البحث متدفق مصدرًا مصدرًا، وأول نسخة
  // مطابقة تكفي لبدء التجهيز؛ وما نجح لهذا العمل قبلًا يبدأ به التجهيز فورًا.
  const memory = createMemory();
  const metrics = createMetrics();
  // Moved to cinema/sources.js (10 declarations; 2 stateful statements stay here in order). Created lazily.
  var cinemaSourcesSection$;
  function cinemaSourcesSection() {
    return (cinemaSourcesSection$ ??= createCinemaSources({
      get memory() { return memory; },
      get playKey() { return playKey; },
      get state() { return state; },
      get metrics() { return metrics; },
      get senseMovie() { return senseMovie; },
      get SOURCE_NAMES() { return SOURCE_NAMES; },
      get button() { return button; },
      get el() { return el; },
      get toast() { return toast; },
    }));
  }
  function locate() { return cinemaSourcesSection().locate.apply(this, arguments); }
  function locateHandle() { return cinemaSourcesSection().locateHandle.apply(this, arguments); }
  function peerKey() { return cinemaSourcesSection().peerKey.apply(this, arguments); }
  function pinnedHandle() { return cinemaSourcesSection().pinnedHandle.apply(this, arguments); }
  function waitFor() { return cinemaSourcesSection().waitFor.apply(this, arguments); }

  // ───────────── التجهيز المسبق: أول تشغيل صالح يفوز ─────────────
  // فتح العمل يبدأ تجهيز ما ستشاهده (الفيلم، أو حلقة المتابعة) فورًا: حين تضغط
  // «شاهد» يكون أول سيرفر جاهزًا غالبًا، والبقية تكمل بالخلفية. جلسة واحدة دافئة.

  const WARM_TTL = 8 * 60_000; // روابط الفيديو تنتهي خلال دقائق
  // Moved to cinema/prewarm.js (3 declarations; 1 stateful statements stay here in order). Created lazily.
  var cinemaPrewarmSection$;
  function cinemaPrewarmSection() {
    return (cinemaPrewarmSection$ ??= createCinemaPrewarm({
      get state() { return state; },
      get playKey() { return playKey; },
      get WARM_TTL() { return WARM_TTL; },
      get locateHandle() { return locateHandle; },
      get metrics() { return metrics; },
      get routePending() { return routePending; },
      get memory() { return memory; },
      get routeSelectable() { return routeSelectable; },
      get noteServer() { return noteServer; },
      get waitFor() { return waitFor; },
    }));
  }
  function dropWarm() { return cinemaPrewarmSection().dropWarm.apply(this, arguments); }
  function warmUp() { return cinemaPrewarmSection().warmUp.apply(this, arguments); }

  // Moved to cinema/update-probes.js (3 declarations; 2 stateful statements stay here in order). Created lazily.
  var cinemaUpdateProbesSection$;
  function cinemaUpdateProbesSection() {
    return (cinemaUpdateProbesSection$ ??= createCinemaUpdateProbes({
    }));
  }
  function senseSeries() { return cinemaUpdateProbesSection().senseSeries.apply(this, arguments); }
  function serverKey() { return cinemaUpdateProbesSection().serverKey.apply(this, arguments); }
  function senseMovie(m, copies) {
    if (m.type !== 'movie' || !copies?.length || !m.released || m.released > Date.now()) return;
    for (const c of copies.slice(0, 4)) {
      reportUpdate({ work: `cinema:${m.id}`, section: 'cinema', kind: 'movie', title: m.title, cover: m.poster ?? null, source: { s: c.sourceId, u: c.url }, units: [{ publishedAt: m.released }] });
    }
  }
  // ‹2› cinema/update-probes.js: declarations that were here moved with the section above
  function noteServer(routes) {
    const all = readJson(cinemaUpdateProbesSection().FAIL_KEY, {});
    for (const r of routes) {
      const k = serverKey(r);
      if (r.state === 'READY' && r.probed === true) delete all[k];
      else if (r.state === 'UNAVAILABLE' || r.state === 'FAILED' || r.probed === false) all[k] = { n: Math.min(9, (all[k]?.n ?? 0) + 1), at: Date.now() };
    }
    writeJson(cinemaUpdateProbesSection().FAIL_KEY, all);
  }

  // Moved to cinema/source-perf.js (7 declarations; 1 stateful statements stay here in order). Created lazily.
  var cinemaSourcePerfSection$;
  function cinemaSourcePerfSection() {
    return (cinemaSourcePerfSection$ ??= createCinemaSourcePerf({
      get warmUp() { return warmUp; },
      get dropWarm() { return dropWarm; },
      get playKey() { return playKey; },
      get memory() { return memory; },
      get state() { return state; },
      get deps() { return deps; },
      get el() { return el; },
      get text() { return text; },
      get SOURCE_NAMES() { return SOURCE_NAMES; },
      get STATE_AR_ROUTE() { return STATE_AR_ROUTE; },
      get button() { return button; },
      get q() { return q; },
      get locate() { return locate; },
      get pinnedHandle() { return pinnedHandle; },
      get resumePoint() { return resumePoint; },
      get paintDiagnosticEntry() { return paintDiagnosticEntry; },
    }));
  }
  function benchmark() { return cinemaSourcePerfSection().benchmark.apply(this, arguments); }
  function diagnoseSheet() { return cinemaSourcePerfSection().diagnoseSheet.apply(this, arguments); }
  function ms() { return cinemaSourcePerfSection().ms.apply(this, arguments); }
  function paintSources() { return cinemaSourcePerfSection().paintSources.apply(this, arguments); }
  function pct() { return cinemaSourcePerfSection().pct.apply(this, arguments); }
  function startWarm() { return cinemaSourcePerfSection().startWarm.apply(this, arguments); }

  function openSourcesDebug() {
    if (!diagnosticsUi.visible()) return;
    deps.openSheet((body) => {
      body.dataset.diagnosticSheet = '';
      const head = el('div', 'an-sheet-head');
      head.append(el('div', 'an-sheet-kicker', 'أداء المصادر'), text('div', 'an-sheet-title', 'السينما'));
      const note = el('p', 'cn-note', 'كل فتح عمل يُقاس هنا: من فتح الصفحة حتى أول تشغيل صالح، ولكل مصدر.');
      const actions = el('div', 'cn-perf-actions');
      const status = el('p', 'cn-perf-status');
      const host = el('div', 'cn-perf');
      body.append(head, note, actions, status, host);
      let closed = false;
      const paint = () => {
        if (closed) return;
        const runs = metrics.runs();
        const sources = metrics.sources();
        const table = (cols, rows) => {
          const t = el('table', 'cn-perf-table');
          const tr = el('tr');
          for (const c of cols) tr.append(el('th', null, c));
          t.append(tr);
          for (const r of rows) {
            const row = el('tr');
            for (const [i, v] of r.entries()) row.append(i === 0 ? text('td', null, v) : el('td', null, v));
            t.append(row);
          }
          return t;
        };
        if (!runs.length) {
          host.replaceChildren(el('p', 'cn-note', 'لا قياسات بعد — افتح أي فيلم أو مسلسل، أو اضغط «قِس الآن».'));
          return;
        }
        const ttfp = runs.map((r) => r.ttfp ?? r.ttfr).filter((v) => v != null).sort((a, b) => a - b);
        const mid = ttfp.length ? ttfp[Math.floor(ttfp.length / 2)] : null;
        const summary = el('div', 'cn-perf-sum');
        summary.append(
          el('b', null, `أول تشغيل صالح (الوسيط): ${ms(mid)}`),
          el('span', null, `${runs.length} فتحة · وجدنا تشغيلًا في ${runs.filter((r) => (r.ttfp ?? r.ttfr) != null).length}`),
        );
        host.replaceChildren(
          summary,
          el('h4', null, 'لكل مصدر'),
          table(
            ['المصدر', 'بحث', 'مطابقة', 'سيرفرات', 'أول صالح', 'نجاح', 'صالحة/ميتة'],
            sources.map((x) => [
              SOURCE_NAMES[x.id] ?? x.id,
              ms(x.searchMs),
              ms(x.matchMs),
              ms(x.serversMs),
              ms(x.firstPlayableMs),
              x.skipped === x.runs ? 'متخطّى' : pct(x.successRate),
              `${x.playableServers}/${x.deadServers}`,
            ]),
          ),
          ...sources.filter((x) => x.topError).map((x) => text('p', 'cn-perf-err', `${SOURCE_NAMES[x.id] ?? x.id}: ${x.topError}`)),
          el('h4', null, 'آخر الفتحات'),
          table(
            ['العمل', 'أول نتيجة', 'أول مطابقة', 'أول صالح', 'مصادر', 'سيرفرات', 'فشل'],
            runs.slice(0, 20).map((r) => [
              `${r.fast ? '⚡ ' : ''}${r.title ?? r.key}`,
              ms(r.ttfs),
              ms(r.ttfm),
              ms(r.ttfp ?? r.ttfr),
              `${r.sourcesOk}/${r.sourcesAsked}`,
              String(r.playable),
              pct(r.failRate),
            ]),
          ),
        );
      };
      const run = button('cn-btn cn-btn--play', `${glyph('play', { size: 16, filled: true })}<span>قِس الآن (7 أعمال)</span>`, async () => {
        if (!engine.available()) return toast('القياس داخل تطبيق أندرويد');
        run.disabled = true;
        try {
          await benchmark((i, n, m) => {
            if (closed) return;
            status.textContent = m ? `نقيس ${i + 1}/${n}: ${displayTitle(m)}…` : 'انتهى القياس';
            paint();
          });
        } finally {
          run.disabled = false;
          paint();
        }
      });
      const clear = button('cn-btn cn-btn--ghost', 'امسح القياسات', () => {
        metrics.clear();
        paint();
      });
      actions.append(run, clear);
      paint();
      return () => {
        closed = true;
      };
    }, { tone: 'cinema' });
  }
  // ‹2› cinema/source-perf.js: declarations that were here moved with the section above

  // ───────────── صفحة العمل ─────────────

  async function openWork(m, { autoplay = false, playAt = null, local = null } = {}) {
    // محذوف من التطبيق: لا يُفتح (ولا من رابط أو سجل قديم)، بلا ذكر لسبب
    if (removed(m)) { toast('هذا العمل غير متاح'); return; }
    // نوع مؤكد سابقًا (resolveWork) يغلب نوع البطاقة: بطاقة «أكمل المشاهدة» حُفظت أحيانًا بنوع رد خاطئ
    if (!local && types[m.id] && types[m.id] !== m.type) m = { ...m, type: types[m.id] };
    // التفاصيل تُطلب من لحظة الضغطة، وما عُرف منها (لمسة سبقتها، أو عمل فُتح) يحضر قبل إطار الجواب: تُبنى الصفحة به من أول مرة
    let asked;
    try { asked = Promise.resolve(local || m._sourceCopy ? m : String(m.id).startsWith('addon-') ? deps.restoreSourceWork(`cinema:${m.id}`, m) : prefetch(m)); }
    catch (error) { asked = Promise.reject(error); }
    let here = null;
    asked.then((x) => { here = x; }, () => {});
    const answered = deps.answerTap?.('cinema', asked);
    if (answered && !(await answered)) return;
    const token = ++state.token;
    // «على الجهاز»: الصفحة نفسها ببياناتها المحفوظة ومواسم/حلقات المحمّل وحده، والتشغيل من الملف
    state.local = local;
    // عمل آخر: جلسة العمل السابق الدافئة تُغلق (روابطها لا تخصّ هذا)
    if (state.warm && String(state.warm.key).split(':')[0] !== String(m.id)) dropWarm();
    state.detail = m;
    state.season = m.type === 'series' ? (watchAll()[m.id]?.season ?? null) : null;
    /** التفاصيل تُقبل لنفس المعرّف والنوع فقط، والاسم الذي ضغطه الشخص يبقى اسم الصفحة. */
    const accept = (fetched) => {
      const full = mergeWork(m, fetched);
      if (!full) return null;
      // فُتح من مرجع بلا نوع (إشعار، رابط): النوع عُرف الآن، فالموسم الذي وقفت فيه لا الأول
      if (full.type === 'series' && state.season == null) state.season = watchAll()[full.id]?.season ?? null;
      if (full.type === 'series' && !full.seasons?.some((s) => s.n === state.season)) state.season = full.seasons?.find((s) => s.n !== 0)?.n ?? full.seasons?.[0]?.n ?? 1;
      state.detail = full;
      healStoredType(full);
      senseSeries(full);
      return full;
    };
    const early = here ?? (local ? m : cinemaBitsSection().known(m)), page = q('cinema');
    let full = early ? accept(early) : null;
    const follows = Boolean(playAt || autoplay), work = { key: `${m.id}${local ? '|local' : ''}`, again: () => void openWork(m, { local }) };
    const build = () => renderDetail(full ?? m, { partial: !full });
    /** أساس الصفحة ما على الجهاز: يبدأ الدخول حين تجهز صورتها منه، ولا ينتظر الشبكة (وللانتظار مهلة البوابة). */
    const settle = () => {
      const hero = page?.querySelector('.cn-detail-art .cn-img');
      if (!hero || (hero.complete && hero.naturalWidth)) deps.workReady?.();
      else for (const type of ['load', 'error']) hero.addEventListener(type, () => deps.workReady?.(), { once: true });
    };
    // تُبنى مخفية ثم تُظهر: أسلوبها وتخطيطها مرة واحدة على ما سيُرى
    if (deps.currentPage() !== 'cinema' && !deps.motionActive?.(page)) { deps.expectArrival?.(page); build(); deps.showPage('cinema', { work, built: true, under: follows }); }
    else { deps.showPage('cinema', { work, under: follows }); build(); }
    window.scrollTo?.(0, 0);
    settle();
    // فُتحت لتُشغَّل («شاهد اللقطة»، «أكمل الفيلم»، غرفة): انتقال واحد إلى التشغيل، وهي تحته (shell.js: openOver)
    const start = () => {
      if (!follows || token !== state.token || deps.currentPage() !== 'cinema') return;
      if (playAt) return play(full, full.type === 'series' ? (playAt.season ?? 1) : null, playAt.episode ?? 1, playAt.position ?? 0, { clip: playAt.clip ?? null });
      const r = resumePoint(full);
      play(full, r.season, r.episode, r.position);
    };
    const follow = () => (follows && deps.openOver ? deps.openOver('cinema', start, { covers: engine.available() && !local }) : start());
    if (!full) {
      let fetched;
      try { fetched = await asked; }
      catch (error) { if (token === state.token) toast(error.message); return; }
      if (token !== state.token) return;
      full = accept(fetched);
      if (!full) {
        const body = q('cinemaBody');
        for (const n of body?.querySelectorAll('.cn-skel') ?? []) n.remove();
        const box = emptyBox('offline', 'تعذّر جلب التفاصيل', 'تحقّق من الاتصال، ثم أعد المحاولة من هنا.');
        box.append(button('cn-btn cn-btn--play cn-retry', 'أعد المحاولة', () => { state.details.delete(String(m.id)); void openWork(m, { autoplay, playAt, local }); }));
        body?.append(box);
        return;
      }
      // غادرها قبل أن تصل: تُرسم حين يعود. كانت تبقى هيكلًا بلا مواسم ولا زر
      const back = () => { if (token !== state.token) return; renderDetail(full); if (!local) void similar(full, token); };
      const draw = () => {
        if (token !== state.token) return;
        if (deps.currentPage() !== 'cinema') { state.whenBack = back; return; }
        // وصلت التفاصيل والصفحة ظاهرة: موصولة بما فيها. الشعار باقٍ، والهيكل يخفت مع دخول ما حل محله، ولا شيء ظاهر يغيب ثم يعود
        if (deps.workShown?.()) weave(page, () => renderDetail(full)); else renderDetail(full);
        settle();
        // كان «قد يعجبك» يغيب كلما وصلت التفاصيل أثناء حركة الدخول (أي عند كل عمل محفوظ)
        if (!local) void similar(full, token);
        follow();
      };
      // لا يُعاد بناء الصفحة وهي في طريقها: قبل أن يكتمل أساسها تدخل به، وبعده ينتظر وصولها
      if (deps.currentPage() !== 'cinema') draw();
      else if (deps.whenStill) deps.whenStill(page, draw);
      else if (deps.motionActive?.(page)) deps.afterMotion(page, draw);
      else draw();
    } else {
      follow();
      if (!local) void similar(full, token);
    }
  }

  // Moved to cinema/header-tools.js (18 declarations; 0 stateful statements stay here in order). Created lazily.
  var cinemaHeaderToolsSection$;
  function cinemaHeaderToolsSection() {
    return (cinemaHeaderToolsSection$ ??= createCinemaHeaderTools({
      get rows() { return rows; },
      get refOf() { return refOf; },
      get button() { return button; },
      get inList() { return inList; },
      get toggleList() { return toggleList; },
      get state() { return state; },
      get toast() { return toast; },
      get deps() { return deps; },
      get playKey() { return playKey; },
      get me() { return me; },
      get epSeen() { return epSeen; },
      get seasonSeen() { return seasonSeen; },
      get rememberType() { return rememberType; },
      get sync() { return sync; },
      get descriptor() { return descriptor; },
      get markEpisodes() { return markEpisodes; },
      get resumePoint() { return resumePoint; },
      get locateHandle() { return locateHandle; },
      get SOURCE_NAMES() { return SOURCE_NAMES; },
      get q() { return q; },
      get el() { return el; },
      get watchAll() { return watchAll; },
      get text() { return text; },
      get cinemaStorageSection() { return cinemaStorageSection; },
      get image() { return image; },
      get titleMark() { return titleMark; },
      get facts() { return facts; },
      get types() { return types; },
      get seasonsAr() { return seasonsAr; },
      get genreAr() { return genreAr; },
      get play() { return play; },
      get remainingAr() { return remainingAr; },
      get cachedOverview() { return cachedOverview; },
      get startWarm() { return startWarm; },
      get paintSources() { return paintSources; },
      get arabize() { return arabize; },
      get rail() { return rail; },
      get slim() { return slim; },
      get runtimeAr() { return runtimeAr; },
    }));
  }
  function renderDetail() { return cinemaHeaderToolsSection().renderDetail.apply(this, arguments); }
  function similar() { return cinemaHeaderToolsSection().similar.apply(this, arguments); }

  // ───────────── التشغيل ─────────────
  // ورقة السيرفرات نفسها في الأنمي (`an-pick`) بلون السينما، والمشغّل الأصلي
  // نفسه بتصميمه يأخذ `section: 'cinema'` فيلبس الأحمر.

  function play(m, season, n, position = 0, { hostPick = false, clip = null, quiet = null } = {}) {
    if (state.local?.ref === refOf(m.id)) {
      const key = m.type === 'movie' ? 'movie' : `s${season}e${n}`;
      if (state.local.keys.has(key)) return void state.local.play(key, { position });
    }
    const heading = m.type === 'series' ? `الموسم ${season} · الحلقة ${n}` : 'فيلم';
    if (!engine.available()) {
      deps.openSheet((body) => {
        const head = el('div', 'an-sheet-head');
        head.append(el('div', 'an-sheet-kicker', heading), text('div', 'an-sheet-title', displayTitle(m)));
        const note = el('div', 'an-sheet-note');
        note.innerHTML = `${glyph('layers', { size: 22 })}<div><b>التشغيل داخل التطبيق</b><span>المصادر العربية والسيرفرات تعمل في تطبيق VANTARA على أندرويد.</span></div>`;
        body.append(head, note);
      }, { tone: 'cinema' });
      return;
    }
    const sheet = { session: null, routes: [], done: false, closed: false, launched: false, busy: false, found: null, missing: false };
    // Together: نفس الأنمي — دخول من البطاقة يشغّل أول سيرفر جاهز وحده، والمشغّل يتسلّم الغرفة
    const hub = deps.together?.() ?? null;
    const togetherRef = `cinema:${playKey(m, season)}`;
    const togetherEp = m.type === 'movie' ? 1 : n;
    // الغرفة أولًا في الجوال: المشغّل الأصلي يُفتح على الغرفة بلا سيرفر حين تجهز جلسة التجهيز
    sheet.roomFirst = Boolean(hub?.matches(togetherRef, togetherEp)) && !quiet && !globalThis.VantaraDesktop && isNative();
    let off = [];
    let queued = false;
    let paintFrame = null;
    const controller = new AbortController();
    // quiet («اللحظة»): الورقة نفسها بلا شاشة، كما في الأنمي
    const { openSheet, closeSheet } = quiet ?? deps;
    openSheet((body) => {
      delete body.dataset.vantaraPlaybackSession;
      // رأس الورقة (server-sheet.js): لقطة الحلقة (أو خلفية العمل) بشعار metahub، ثم التقييم والتاريخ والمدة والوصف
      const epMeta = m.seasons?.find((s) => s.n === season)?.episodes.find((e) => e.n === n);
      const thumb = epMeta?.thumb;
      const series = m.type === 'series';
      const overview = series ? epMeta?.overview : m.description;
      const two = (x) => String(x).padStart(2, '0');
      const media = {
        title: displayTitle(m),
        logo: m.logo ?? null,
        backdrop: thumb ?? m.background ?? m.poster,
        backdropFallbacks: [],
        backdropFallback: m.background ?? m.poster ?? null,
        code: series ? `S${two(season)}E${two(n)}` : null,
        label: series ? heading : null,
        episodeTitle: series ? epMeta?.title ?? null : null,
        // القصة بالعربية إن تُرجمت من قبل، وإلا الإنجليزي (الورقة تعرضه باتجاهه)
        description: overview ? cachedOverview(series ? `${m.id}:${season}:${n}` : m.id, overview) ?? overview : null,
        rating: (series ? epMeta?.rating : m.rating) ? { value: series ? epMeta.rating : m.rating, label: 'IMDb' } : null,
        date: series ? epMeta?.released ?? null : m.year ?? null,
        duration: runtimeAr(m.runtime),
        resume: clip ? `اللقطة ${engine.clock(clip.startMs)}–${engine.clock(clip.endMs)}` : position > 5000 ? `تكمل من ${engine.clock(position)}` : null,
      };
      const extraFoot = [];
      // داخل أي غرفة: لا «شاهد مع أصدقائك» ثانية (كانت تنشئ غرفة جديدة وتخرجك من الأولى بصمت، TG18)
      if (hub && !hub.session) {
        const withFriends = button('an-pick-together', `${glyph('users', { size: 20 })}<span>شاهد مع أصدقائك</span>`, () => {
          hub.openInvite({
            kind: 'cinema',
            key: `${togetherRef}#${togetherEp}`,
            label: m.type === 'series' ? `${displayTitle(m)} — ${heading}` : displayTitle(m),
            seriesRef: togetherRef,
            title: displayTitle(m),
            cover: m.poster ?? null,
            format: m.type === 'series' ? 'series' : 'movie',
            banner: thumb ?? m.background ?? null,
            // خلفية الغرفة بنر العمل نفسه، وصورة الحلقة لزر «البدء». بدون backdrop كانت الغرفة تأخذ
            // banner (صورة الحلقة) خلفية لها، لأن banner هو الاحتياط الوحيد عند غياب fanart الأنمي
            backdrop: m.background ?? null,
            episodeImage: thumb ?? null,
            rating: (series ? epMeta?.rating : m.rating) ?? null,
            ratingSource: 'IMDb',
            duration: runtimeAr(m.runtime),
            logo: m.logo ?? null,
            episodeTitle: m.type === 'series' ? epMeta?.title ?? null : null,
            episode: togetherEp,
            season: m.type === 'series' ? season : null,
          // ورقة الدعوة أغلقت ورقة السيرفرات (طبقة أوراق واحدة): نعيد فتحها والغرفة نشطة، والمضيف يختار
          // سيرفره منها بنفسه. التشغيل التلقائي لأول سيرفر جاهز للمدعوين فقط.
          }, { onStarted: () => play(m, season, n, 0, { hostPick: true }) });
        }, 'شاهد مع أصدقائك');
        extraFoot.push(withFriends);
      }
      const verifySlot = cinemaSourcesSection().human.mount();
      extraFoot.push(verifySlot.host);
      const reopen = () => { deps.closeSheet(); dropWarm(); play(m, season, n, position); };
      if (!quiet) state.reopenSheet = reopen;

      const playRoute = async (r, meta) => {
        if (sheet.closed || sheet.busy || !sheet.session) return;
        sheet.busy = true;
        queuePaint();
        // من الضغطة نفسها: الحضور يبدأ مع pick لا بعده (كان كل انتظار يتلو الآخر قبل فتح المشغّل)
        const marks = { tapAt: meta?.tapAt ?? Date.now() };
        const presence = Promise.resolve().then(() => deps.playerPresence?.()).catch(() => null);
        try {
          const candidate = await waitFor(engine.pick(sheet.session, r.id), controller.signal, 15000);
          marks.pickedAt = Date.now();
          if (sheet.closed) return;
          if (!candidate) return void toast('هذا السيرفر لم يعد متاحًا — جرّب غيره');
          await launch(candidate, r.code, { marks, presence });
        } catch (e) {
          if (!sheet.closed || sheet.launched) toast(`تعذّر التشغيل: ${e?.message ?? e}`);
        } finally {
          sheet.busy = false;
          queuePaint();
        }
      };
      const playBest = async () => {
        if (sheet.closed || sheet.busy || !sheet.session) return;
        sheet.busy = true;
        queuePaint();
        try {
          const out = await waitFor(engine.best(sheet.session), controller.signal, 15000);
          if (sheet.closed) return;
          if (!out?.candidate) return void toast('لم يجهز أي سيرفر الآن');
          await launch(out.candidate, out.code);
        } catch (e) {
          if (!sheet.closed || sheet.launched) toast(`تعذّر التشغيل: ${e?.message ?? e}`);
        } finally {
          sheet.busy = false;
          queuePaint();
        }
      };

      // نفس ورقة الأنمي (server-sheet.js): «الأفضل لك»، المباشر ثم التورنت، والمتعذّر مطويّ
      // المقترح يُسخَّن، وحقائق المحرك عنه (حجم القطعة والسرب المقاس) تعود لدرجته
      const tops = engine.topWarmer((facts) => { sheet.facts = facts; queuePaint(); }, { at: engine.resumeFraction(position, (Number.parseInt(String(m.runtime ?? ''), 10) || 0) * 60000) });
      off.push(() => tops.stop());
      const ui = createServerSheet(body, {
        el,
        kicker: heading,
        title: displayTitle(m),
        media,
        extraFoot,
        directLang: 'ترجمة عربية',
        sourceName: (r) => routeSourceLabel(r),
        selectable: routeSelectable,
        pending: routePending,
        dead: (r) => isUnavailable(r),
        onBack: () => deps.closeSheet(),
        onPick: (r, meta) => playRoute(r, meta),
        onBest: () => playBest(),
        onTop: (r) => { if (sheet.session && !sheet.closed) tops.top(sheet.session, r.id); },
        onWarmRows: (ids) => { if (sheet.session && !sheet.closed) tops.rows(sheet.session, ids); },
        onHover: (r) => { if (sheet.session && !sheet.closed) tops.hover(sheet.session, r.id); },
        onRetry: reopen,
        onUnavailable: (r) => toast(validity(r).reason ?? routeFailureMessage(r.reason), 5000),
        noSourcesTitle: 'أضف مصدرًا لتشاهد',
        ...(deps.addSource ? { onAddSource: () => { deps.closeSheet(); deps.addSource('cinema'); } } : {}),
        // من داخل مصدر: سيرفراته وحده؛ الفيلم بهوية IMDb يجرّب البدائل بفتح العمل نفسه من كل المصادر
        ...(m._sourceCopy ? { pinnedSource: { name: routeSourceLabel({ sourceId: m._sourceCopy.sourceId }) || 'هذا المصدر', onAlternatives: m._officialIdentity && /^tt\d+$/.test(String(m.id)) ? () => { deps.closeSheet(); dropWarm(); state.works.delete(playKey(m, season)); const { _sourceCopy, _officialIdentity, ...plain } = m; void openWork(plain, { autoplay: true }); } : null } } : {}),
      });
      const best = ui.best;
      // ما يحتاجه فتح المشغّل يُجهَّز الآن لا عند الضغطة (الإضافات ووحدتا اللون؛ السينما بلا ربط IMDb)
      engine.warmOpen?.(null);
      // لا مصدر مشاهدة في الحساب: «أضف مصدرًا» بدل «غير متوفر»
      void deps.playableSources?.('cinema').then((count) => {
        if (count !== 0 || sheet.closed) return;
        sheet.noSources = true;
        paint();
      }, () => {});
      const paint = () => {
        queued = false;
        if (sheet.closed) return;
        const ready = sheet.routes.filter(routeSelectable).length;
        if (sheet.roomFirst && !sheet.launched && !sheet.busy && sheet.session) {
          sheet.roomFirst = false;
          queueMicrotask(() => { if (!sheet.closed) void launch(null, null); });
        }
        // كل سيرفر معروف انتهى (فشل) والبحث في المصادر انتهى: لا انتظار بلا نهاية
        // ولو لم تُعلن جلسة التجهيز انتهاءها (كانت الورقة تبقى على «نجهّز أول سيرفر»)
        const pendingRoute = sheet.routes.some(routePending);
        const settled = sheet.done || (sheet.routes.length > 0 && !pendingRoute && sheet.found?.done === true);
        const torrents = sheet.routes.filter((r) => routeSelectable(r) && isTorrentRoute(r)).length;
        let line;
        if (sheet.error) line = { text: 'تعذّر تجهيز بعض السيرفرات — أعد المحاولة' };
        else if (sheet.missing) line = { text: m.type === 'series' ? `الموسم ${season} غير متوفر في المصادر العربية حاليًا` : 'غير متوفر في المصادر العربية حاليًا' };
        else if (!sheet.session) line = { text: 'نبحث في المصادر العربية والإضافات…', spin: true };
        else if (!settled && !ready) line = { text: 'نجهّز السيرفرات…', spin: true };
        else if (!ready) line = { text: 'لم يجهز أي سيرفر الآن' };
        else {
          const direct = ready - torrents;
          const parts = [direct ? `${direct} مباشر` : null, torrents ? `${torrents} تورنت` : null].filter(Boolean).join(' · ');
          line = { text: `${parts} جاهز${settled ? '' : ' · البقية تصل'}`, spin: !settled };
        }
        ui.update({ routes: sheet.routes, facts: sheet.facts, busy: sheet.busy, settled, missing: sheet.missing, error: Boolean(sheet.error), noSources: sheet.noSources === true && !sheet.routes.length, status: line, retry: settled && !ready ? { wait: 0 } : null });
        quiet?.update({ sheet: { ...sheet, done: settled }, top: ui.top(), prefer: null, launch });
      };
      const queuePaint = () => {
        if (sheet.closed || queued) return;
        queued = true;
        // A returning native player may leave WebView frame callbacks paused
        // although the route bridge is already READY. DOM updates must not
        // depend on a new rendering frame to expose available servers.
        queueMicrotask(paint);
      };
      paint();

      // الورقة تتبنّى الجلسة الدافئة (بدأت مع فتح العمل)، أو تبدأها الآن
      const w = warmUp(m, season, n);
      sheet.warm = w;
      const sync = () => {
        if (sheet.closed) return;
        sheet.session = w.session;
        // Keep the visible selection bound to this warm native session only.
        body.dataset.vantaraPlaybackSession = w.session ?? '';
        sheet.routes = w.session ? w.routes : [];
        sheet.done = w.done;
        sheet.missing = w.missing;
        sheet.found = w.handle.found;
        sheet.error = w.error;
        queuePaint();
      };
      w.listeners.add(sync);
      off.push(() => w.listeners.delete(sync));
      sync();

      return () => {
        if (sheet.closed) return;
        sheet.closed = true;
        if (body.dataset.vantaraPlaybackSession === sheet.session) delete body.dataset.vantaraPlaybackSession;
        controller.abort();
        verifySlot.release();
        if (state.reopenSheet === reopen) state.reopenSheet = null;
        if (paintFrame != null) globalThis.cancelAnimationFrame?.(paintFrame);
        ui.destroy();
        for (const f of off) f();
        off = [];
        if (!sheet.launched && state.warm === w) dropWarm();
      };
    }, { tone: 'cinema', full: true });

    async function launch(candidate, code, { marks = null, presence: early = null, moment = null } = {}) {
      sheet.launched = true;
      const w = sheet.warm;
      // الجلسة صارت للمشغّل: لا تُغلق من هنا، والتجهيز القادم يبدأ جلسة جديدة
      if (w) {
        w.launched = true;
        clearTimeout(w.deadline);
        clearTimeout(w.reconcileTimer);
        w.controller.abort();
        w.copyOff?.();
        w.handle.cancel?.();
        if (state.warm === w) state.warm = null;
        for (const f of w.off) f();
        w.off = [];
        w.run?.save();
        const route = w.routes.find((r) => r.code === code) ?? null;
        if (route) memory.rememberServer(playKey(m, season), { sourceId: route.sourceId, server: route.server, code });
      }
      closeSheet();
      const key = playKey(m, season);
      const eps = m.type === 'series' ? (m.seasons?.find((s) => s.n === season)?.episodes ?? []) : [];
      const airedNow = Date.now();
      const airedEps = eps.filter((e) => !(e.released && e.released > airedNow));
      const watched = watchAll()[m.id]?.episodes ?? {};
      const resume = {};
      for (const e of eps) {
        const rec = watched[`${season}:${e.n}`];
        if (rec && !rec.done && rec.position > 5000) resume[e.n] = rec.position;
      }
      flushWatch({ final: true });
      cinemaPlaybackSection().clock.pos = null;
      cinemaPlaybackSection().clock.at = null;
      state.playing = { key, m, season, n: m.type === 'movie' ? 1 : n, userId: currentUser() };
      recordView(m, season, m.type === 'movie' ? 1 : n);
      const title = m.type === 'series' ? `${displayTitle(m)} · الموسم ${season}` : displayTitle(m);
      deps.setWatching?.({ ref: `cinema:${key}`, title, episode: m.type === 'series' ? n : null });
      const presence = await (early ?? deps.playerPresence?.());
      try {
        await engine.open({
          marks,
          session: sheet.session,
          candidate,
          prefer: code ?? null,
          title,
          animeId: key,
          section: 'cinema',
          country: m.country ?? null,
          subtitleIdentity: { canonicalId: m.canonicalId ?? `cinema:${m.id}`, kind: m.type, externalIds: m.externalIds ?? { imdb: /^tt\d+$/.test(m.id) ? m.id : null }, season, episode: n },
          usageUserId: currentUser(),
          episode: m.type === 'movie' ? 1 : n,
          total: m.type === 'series' ? (airedEps.length || eps.length) : 1,
          position,
          ...(clip ? { clipStart: clip.startMs, clipEnd: clip.endMs } : {}),
          ...(moment ?? {}),
          poster: m.poster ?? null,
          backdrop: m.background ?? null,
          logo: m.logo ?? null,
          // «اللحظة» من مشغّل السينما: كانت القائمة فارغة دائمًا، فلا يُرسل منها لأحد
          friends: deps.momentTargets?.() ?? [],
          copies: sheet.warm?.copies ?? sheet.found.copies,
          resume,
          presenceEndpoint: presence?.endpoint ?? null,
          presenceAuthorization: presence?.authorization ?? null,
          presenceUserId: presence?.userId ?? null,
          presenceDeviceId: presence?.deviceId ?? null,
          presenceDeviceCredential: presence?.deviceCredential ?? null,
          ...(globalThis.VantaraDesktop && hub ? { roomHub:hub } : {}),
          ...(hub?.matches(togetherRef) ? { together: { ...hub.handOff(togetherRef), pick: candidate == null } } : {}),
        });
      } catch (err) {
        if (state.playing?.key === key) state.playing = null;
        deps.setWatching?.(null);
        toast(err?.message || 'تعذّر فتح المشغّل');
      }
    }
  }

  // Moved to cinema/playback.js (4 declarations; 2 stateful statements stay here in order). Created lazily.
  var cinemaPlaybackSection$;
  function cinemaPlaybackSection() {
    return (cinemaPlaybackSection$ ??= createCinemaPlayback({
      get me() { return me; },
      get sync() { return sync; },
      get descriptor() { return descriptor; },
      get state() { return state; },
      get currentUser() { return currentUser; },
      get deps() { return deps; },
    }));
  }
  function completeOnce() { return cinemaPlaybackSection().completeOnce.apply(this, arguments); }
  function flushWatch() { return cinemaPlaybackSection().flushWatch.apply(this, arguments); }
  const offPlayback = engine.on('playback', (p) => {
    const cur = state.playing;
    if (!cur || String(p.animeId ?? '') !== cur.key || cur.userId !== currentUser()) return;
    // ANX1: زمن التشغيل الفعلي لهذه الحلقة في الجلسة؛ الرفع لا يبدأ قبل 30 ث منه
    {
      const ep = cur.m.type === 'series' && Number.isFinite(p.episode) && p.episode > 0 ? p.episode : cur.n;
      const key = cinemaPositionKey(cur.m.id, cur.m.type === 'series' ? cur.season : 0, ep);
      const last = cinemaStorageSection().positionClock.get(key);
      if (Number.isFinite(p.position) && last != null) positions.played(key, p.position - last);
      if (Number.isFinite(p.position)) cinemaStorageSection().positionClock.set(key, p.position);
    }
    if (!nativeFollowTime() && Number.isFinite(p.position)) {
      const now = Date.now();
      const d = cinemaPlaybackSection().clock.pos === null ? 0 : p.position - cinemaPlaybackSection().clock.pos;
      const elapsed = cinemaPlaybackSection().clock.at === null ? 0 : Math.max(0, now - cinemaPlaybackSection().clock.at);
      if (d > 0 && d <= 15_000) cinemaPlaybackSection().clock.acc += Math.min(d, elapsed + 1000);
      cinemaPlaybackSection().clock.pos = p.position;
      cinemaPlaybackSection().clock.at = now;
      if (cinemaPlaybackSection().clock.acc >= 15_000) flushWatch();
    }
    const n = cur.m.type === 'series' && Number.isFinite(p.episode) && p.episode > 0 ? p.episode : cur.n;
    if (p.duration > 0) {
      // «أنهى S02E03» / «أنهى فيلم» عند 80% تغطية فعلية (+ التخطي الرسمي) للأصدقاء (حسب خصوصيتك في الخادم)، مرة لكل حلقة
      const ratio = Number.isFinite(p.watchedRatio) ? p.watchedRatio : 0;
      recordWatch(cur.m, cur.m.type === 'series' ? cur.season : 0, n, p.position, p.duration, ratio);
      // الرقم وحده إلى حسابك: الجهاز الآخر يكمل من الدقيقة نفسها (ANX1)
      positions.record(`cinema:${cur.m.id}`, cinemaPositionKey(cur.m.id, cur.m.type === 'series' ? cur.season : 0, n), p.position, p.duration, { final: Boolean(p.final), leaving: Boolean(p.leaving) });
      if (p.final) { positions.end(cinemaPositionKey(cur.m.id, cur.m.type === 'series' ? cur.season : 0, n)); cinemaStorageSection().positionClock.clear(); }
      if (ratio >= 0.8) watchedHere(cur.m.type === 'series' ? { ref: `cinema:${cur.m.id}`, season: cur.season, number: n } : { ref: `cinema:${cur.m.id}` });
      if (ratio >= 0.8) completeOnce(cur.m, cur.m.type === 'series' ? cur.season : null, n);
    }
    cur.n = n;
    if (p.final) {
      void flushFollowTime(deps.sync).catch(() => {});
      flushWatch({ final: true });
      cinemaPlaybackSection().clock.pos = null;
      cinemaPlaybackSection().clock.at = null;
      state.playing = null;
      deps.setWatching?.(null);
      if (deps.currentPage() === 'cinema' && state.detail?.id === cur.m.id) renderDetail(state.detail);
    }
  });

  // ───────────── اكتشف والمكتبة ─────────────

  function openDiscover({ genre = '', query = '', type = state.discover.type } = {}) {
    if (deps.openWorld?.('cinema', { genre, type, query })) return;
    state.discover = { ...state.discover, query, type, list: null, filters: { ...DISCOVER_DEFAULTS, genres: genre ? [genre] : [] } };
    deps.showPage('discover');
  }

  /** «الكل» في صف من الرئيسية: نفس قائمة الصف (نوعها ومصدرها) كاملة بتمرير لا ينتهي. */
  function openList(list) {
    if (deps.openWorld?.('cinema', { list })) return;
    state.discover = { ...state.discover, list };
    deps.showPage('discover');
    globalThis.scrollTo?.(0, 0);
  }
  // Moved to cinema/discover.js (8 declarations; 9 stateful statements stay here in order). Created lazily.
  var cinemaDiscoverSection$;
  function cinemaDiscoverSection() {
    return (cinemaDiscoverSection$ ??= createCinemaDiscover({
      get el() { return el; },
      get button() { return button; },
      get state() { return state; },
      get showDiscover() { return showDiscover; },
      get userKey() { return userKey; },
      get currentUser() { return currentUser; },
      get readJson() { return readJson; },
      get writeJson() { return writeJson; },
      get pushRecentSearch() { return pushRecentSearch; },
      get image() { return image; },
      get genreAr() { return genreAr; },
      get opener() { return opener; },
      get genreGrid() { return genreGrid; },
      get SORT_AR() { return SORT_AR; },
      get DISCOVER_DEFAULTS() { return DISCOVER_DEFAULTS; },
      get posterCard() { return posterCard; },
      get cinemaSourcesSection() { return cinemaSourcesSection; },
      get peerKey() { return peerKey; },
      get applyDiscoverFilters() { return applyDiscoverFilters; },
      get emptyBox() { return emptyBox; },
      get discoverStreams() { return discoverStreams; },
      get gridWatchers() { return gridWatchers; },
    }));
  }
  function discoverIdle() { return cinemaDiscoverSection().discoverIdle.apply(this, arguments); }
  function filterSummary() { return cinemaDiscoverSection().filterSummary.apply(this, arguments); }
  function loadDiscover() { return cinemaDiscoverSection().loadDiscover.apply(this, arguments); }
  function rememberSearch() { return cinemaDiscoverSection().rememberSearch.apply(this, arguments); }
  function showList() { return cinemaDiscoverSection().showList.apply(this, arguments); }

  /** لوحة الفلاتر المتقدمة: النوع، التصنيفات، السنوات، أقل تقييم، والترتيب. */
  function openFilterSheet() {
    const draft = { type: state.discover.type, ...state.discover.filters, genres: [...state.discover.filters.genres] };
    const thisYear = new Date().getFullYear();
    const years = Array.from({ length: thisYear - 1950 + 1 }, (_, i) => thisYear - i);
    deps.openSheet((body) => {
      body.classList.add('cn-fs');
      const paint = () => {
        const group = (title, ...nodes) => {
          const g = el('div', 'cn-fs-group');
          g.append(el('h4', null, title), ...nodes);
          return g;
        };
        const chips = (options, isOn, pick) => {
          const row = el('div', 'cn-fs-chips');
          for (const [value, label] of options) {
            const b = button(`cn-chip${isOn(value) ? ' active' : ''}`, '', () => {
              pick(value);
              paint();
            });
            b.textContent = label;
            b.setAttribute('aria-pressed', String(isOn(value)));
            row.append(b);
          }
          return row;
        };
        const yearSelect = (key, label) => {
          const s = el('select', 'cn-fs-select');
          s.setAttribute('aria-label', label);
          s.append(new Option(label, ''));
          for (const y of years) s.append(new Option(String(y), String(y)));
          s.value = draft[key] ? String(draft[key]) : '';
          s.onchange = () => {
            draft[key] = s.value ? Number(s.value) : null;
          };
          return s;
        };
        const yearsRow = el('div', 'cn-fs-years');
        yearsRow.append(yearSelect('yearFrom', 'من سنة'), el('span', null, '—'), yearSelect('yearTo', 'إلى سنة'));
        const apply = button('cn-btn cn-btn--play cn-fs-apply', 'اعرض النتائج', () => {
          const { type, ...filters } = draft;
          if (filters.yearFrom && filters.yearTo && filters.yearFrom > filters.yearTo) [filters.yearFrom, filters.yearTo] = [filters.yearTo, filters.yearFrom];
          state.discover = { ...state.discover, type, filters };
          deps.closeSheet();
          showDiscover();
        });
        const reset = button('text-btn', 'مسح الكل', () => {
          Object.assign(draft, DISCOVER_DEFAULTS, { genres: [] });
          paint();
        });
        const head = el('div', 'cn-fs-head');
        head.append(el('h3', null, 'تصفية'), reset);
        body.replaceChildren(
          el('div', 'sheet-handle'),
          head,
          group('النوع', chips([['movie', 'أفلام'], ['series', 'مسلسلات']], (v) => draft.type === v, (v) => (draft.type = v))),
          group('التصنيفات', chips(GENRES.map((g) => [g, genreAr(g)]), (g) => draft.genres.includes(g), (g) => {
            draft.genres = draft.genres.includes(g) ? draft.genres.filter((x) => x !== g) : [...draft.genres, g];
          })),
          group('سنة الصدور', yearsRow),
          group('أقل تقييم IMDb', chips([[0, 'الكل'], [6, '\u20666+\u2069'], [7, '\u20667+\u2069'], [8, '\u20668+\u2069']], (v) => draft.minRating === v, (v) => (draft.minRating = v))),
          group('الترتيب', chips(Object.entries(SORT_AR), (v) => draft.sort === v, (v) => (draft.sort = v))),
          apply,
        );
      };
      paint();
    }, { tone: 'cinema' });
  }

  let searchTimer = null;
  function showDiscover() {
    const host = q('cinemaDiscover');
    if (!host) return;
    host.classList.add('cn-discover');
    const d = state.discover;
    if (d.list) return showList(host, d.list);
    const form = el('form', 'cn-search');
    form.setAttribute('role', 'search');
    form.innerHTML = `${glyph('search', { size: 18 })}<input type="search" enterkeyhint="search" autocomplete="off" placeholder="فيلم، مسلسل… بالاسم الإنجليزي" aria-label="ابحث عن فيلم أو مسلسل">`;
    const input = form.querySelector('input');
    input.value = d.query;
    // مؤقت واحد للقسم لا لكل نسخة من الصفحة (#311 D-014): إعادة البناء (نوع أو تصنيف) خلال 380ms كانت تترك
    // مؤقت الحقل المنفصل يكتب state.discover.query ويطلق بحثًا لا يظهر
    clearTimeout(searchTimer);
    const run = () => {
      if (!input.isConnected) return;
      const next = input.value.trim();
      if (next === state.discover.query) return;
      state.discover.query = next;
      paintBody();
    };
    input.oninput = () => {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(run, 380);
    };
    form.onsubmit = (e) => {
      e.preventDefault();
      clearTimeout(searchTimer);
      rememberSearch(input.value);
      run();
      input.blur();
    };
    const searchFor = (term) => {
      input.value = term;
      rememberSearch(term);
      run();
    };
    const active = activeFilterCount(d.filters);
    const funnel = button('cn-filter-btn', glyph('filter', { size: 20 }), openFilterSheet, 'تصفية متقدمة');
    if (active) funnel.append(el('b', null, String(active)));
    const bar = el('div', 'cn-search-row');
    bar.append(form, funnel);

    const types = el('div', 'cn-kinds cn-kinds--inline');
    for (const [k, label] of [['movie', 'أفلام'], ['series', 'مسلسلات']]) {
      types.append(button(`cn-kind${d.type === k ? ' active' : ''}`, label, () => {
        state.discover.type = k;
        showDiscover();
      }));
    }
    // صف التصنيفات السريع: يتلاشى عند الحافة بدل أن يُقصّ
    const chips = el('div', 'cn-chips');
    const only = d.filters.genres.length === 1 ? d.filters.genres[0] : null;
    chips.append(button(`cn-chip${d.filters.genres.length ? '' : ' active'}`, 'الكل', () => {
      state.discover.filters = { ...state.discover.filters, genres: [] };
      showDiscover();
    }));
    for (const g of GENRES) {
      chips.append(button(`cn-chip${only === g ? ' active' : ''}`, genreAr(g), () => {
        state.discover.filters = { ...state.discover.filters, genres: [g] };
        showDiscover();
      }));
    }
    const filters = el('div', 'cn-filters');
    filters.append(types, chips);
    const body = el('div', 'cn-discover-body');
    host.replaceChildren(bar, filters, body);

    const paintBody = () => {
      const { query, filters: f } = state.discover;
      filters.hidden = Boolean(query);
      const grid = el('div', 'cn-grid');
      grid.id = 'cinemaDiscoverGrid';
      const nodes = [];
      if (!query && !activeFilterCount(f)) nodes.push(...discoverIdle(searchFor));
      if (activeFilterCount(f)) nodes.push(filterSummary(f));
      if (!query && !activeFilterCount(f)) {
        const head = el('header', 'cn-rail-head');
        head.append(el('h2', null, d.type === 'series' ? 'المسلسلات الأشهر الآن' : 'الأفلام الأشهر الآن'));
        nodes.push(head);
      }
      nodes.push(grid);
      body.replaceChildren(...nodes);
      void loadDiscover(grid, { onOpen: () => query && rememberSearch(query) });
    };
    paintBody();
  }
  // ‹2› cinema/discover.js: declarations that were here moved with the section above

  function openLibrary(tab) {
    state.libraryTab = tab;
    deps.showPage('library');
  }

  function renderLibrary() {
    const host = q('cinemaLibrary');
    if (!host) return;
    // الأسماء والترتيب من library-model.js (واحدة للأقسام الثلاثة)
    const KEY = { all: 'all', following: 'later', recent: 'continue', later: 'read_later', favorite: 'fav', completed: 'completed' };
    const signed = Boolean(me()), tab = state.libraryTab, history = tab === 'continue';
    const itemsOf = (k) => (k === 'continue' ? continuing() : shelf(k));
    const kinds = LIBRARY_TABS.map((t) => [KEY[t.id], t.label]).filter(([k]) => signed || k === 'continue').map(([k, label]) => [k, label, itemsOf(k).length]);
    const items = itemsOf(tab);
    // الرجوع إلى مكتبة لم يتغيّر فيها شيء يجدها كما تُركت: لا بطاقة تُبنى ولا غلاف يُطلب
    const says = [tab, kinds, items.map((m) => [m.id, displayTitle(m), m.poster, m.background, m.imdbRating, m.year, ...(history ? [m.type, m.season, m.episode, m.episodes?.[`${m.season ?? 0}:${m.episode}`], m.at] : [])])];
    paintSays(host, says, () => {
      // نفس شرائح «مكتبتي» في المانجا والأنمي: الاسم وعدده (قانون التوحيد)
      const tabs = el('div', 'segmented library-tabs');
      tabs.setAttribute('role', 'tablist');
      for (const [k, label, n] of kinds) {
        const b = el('button', `library-tab${tab === k ? ' active' : ''}`, label);
        b.type = 'button';
        b.setAttribute('role', 'tab');
        b.setAttribute('aria-selected', String(tab === k));
        if (n) b.append(el('b', null, String(n)));
        b.onclick = () => {
          state.libraryTab = k;
          renderLibrary();
        };
        tabs.append(b);
      }
      const grid = el('div', history ? 'cn-wide-grid' : 'cn-grid');
      if (history) grid.dataset.history = '';
      grid.append(...items.map((m) => (history ? continueCard(m, { record: true }) : posterCard(m))));
      const id = Object.entries(KEY).find(([, v]) => v === tab)?.[0] ?? 'following';
      const icon = { all: 'library', following: 'plus', recent: 'play', later: 'clock', favorite: 'heart', completed: 'check' }[id];
      host.replaceChildren(tabs, items.length ? grid : emptyBox(icon, ...EMPTY_COPY[id]));
    });
  }

  function destroy() {
    globalThis.removeEventListener?.('scroll', onHeaderScroll);
    offDiagnostics?.();
    cinemaSourcesSection$?.human.destroy();
    clearTimeout(searchTimer);
    try { offPlayback?.(); } catch {}
    for (const w of gridWatchers) w.io?.disconnect();
    gridWatchers.clear();
    cinemaHomeSection$?.stopAddonRows();
  }
  /** تغيّر ما تعرضه الرئيسية من الإعدادات (صفوف الإضافات): تُرسم من بياناتها المحفوظة، بلا طلب جديد. */
  function refreshHome() { if (state.home) renderHome(state.home); }
  /** عادت رئيسيته إلى الشاشة (رجوع من صفحة أو من المشغّل). */
  function back() { if (!state.home) return; cinemaHomeSection().refreshHome(state.home); void loadHome(); }
  /** «اللحظة»: كما في الأنمي. صفحة سينما مفتوحة تملك الجلسة الدافئة الوحيدة، فلا تُنازَع (`null` = ليس الآن). */
  function prepareMoment(w, { season = null, episode = 1 }, clip, onUpdate) {
    if (deps.currentPage() === 'cinema') return null;
    let stopped = false;
    const host = quietHost({ onUpdate });
    void (async () => {
      const m = { id: w.id, type: season ? 'series' : types[w.id] ?? null, title: w.title, poster: w.cover ?? null };
      const full = mergeWork(m, await Promise.resolve(prefetch(m)).catch(() => null));
      if (stopped) return;
      if (!full) return onUpdate({ sheet: { routes: [], error: true, done: true }, top: null });
      play(full, full.type === 'series' ? season ?? 1 : null, episode, clip.startMs, { clip, quiet: host });
    })();
    return () => { stopped = true; host.closeSheet(); };
  }
  /** المسلسل المفتوح لمن يكتب على صفحته من خارجها (extras/): الموسم الظاهر وما لم يُشاهد منه. */
  const openNow = () => {
    const m = state.detail, season = (m?.seasons ?? []).find((s) => s.n === state.season) ?? m?.seasons?.find((s) => s.episodes?.length);
    if (!season?.episodes?.length) return null;
    return { left: () => {
      const now = Date.now(), aired = season.episodes.filter((e) => !(e.released && e.released > now)), seen = aired.filter((e) => epSeen(m, season.n, e.n)).length;
      return { unseen: aired.length - seen, minutes: Number.parseInt(m.runtime, 10) || null, started: seen > 0 };
    } };
  };
  /** عاد إلى صفحة عمل غادرها وهي تُجلب. */
  const returned = () => {
    const paint = state.whenBack; state.whenBack = null; paint?.();
    const m = state.detail;
    if (!m || state.warm || state.local?.ref === refOf(m.id) || !deps.whenArrived) return;
    deps.whenArrived(q('cinema'), () => { if (state.detail === m && !state.warm && deps.currentPage() === 'cinema') startWarm(m); }, { calm: true });
  };
  /**
   * غادر صفحة العمل. تجهيز سيرفراتها ما زال يبحث ويستخرج، وقد يفتح متصفحات مخفية بحجم الشاشة تشغّل فيديو: كان يكمل حتى 90 ثانية والشخص
   * في الرئيسية يمرّر فوقه. وما اكتمل لا يعمل، فيبقى جاهزًا. وما تعرضه ورقة مفتوحة أو صار للمشغّل لا يُمس.
   */
  const leaveDetail = () => { const w = state.warm; if (w && !w.done && !w.launched && !w.listeners.size) dropWarm(); };
  return { show, back, returned, leaveDetail, loadHome, refreshHome, refreshRow: () => cinemaHomeSection().refreshRow(), homeData: () => state.home, watchOf: (id) => watchAll()[id] ?? null, forget: (id) => cinemaCardsSection().removeWatch({ id }), openNow, openWork, prepareMoment, showDiscover, renderLibrary, openDiscover, openSourcesDebug, watchRecovery: cinemaStorageSection().watchRecovery, destroy };
}
