import { episodeCount, episodePage, isSingleMovie } from './anime-episodes.js';
import { watchedHere } from '../lib/tune/downloads.js';
import { createEpisodeControls } from './anime-episode-controls.js';
import { diagnosticsUi } from '../lib/diagnostics-ui.js';
import { nativeFollowTime, flushFollowTime } from '../lib/follow-time.js';
import { animePositionKey, createPositionSync, overlayAllPositions } from '../lib/watch-position.js';
/**
 * VANTARA ANIME — الرئيسية، صفحة الأنمي، اكتشف، قائمتي.
 *
 * نفس هيكل التطبيق (الترويسة، التنقّل، الأوراق)، وتركيبٌ خاص بالأنمي:
 *
 *   - البانر بطاقات دائرية الزوايا تطلّ جاراتها من الجانبين ونقاط تحته.
 *   - «آخر المشاهدات» بشريط تقدّم ونسبة، و«حلقات جديدة» بطاقات أفقية
 *     (الحلقة هي الوحدة هنا لا العمل)، و«Top 10» بأرقام كبيرة مفرّغة،
 *     والأنواع بألوانها.
 *   - صفحة الأنمي: بانر، بوستر يعلوه، حقائق، بطاقة أرقام (التقييم يُعدّ)،
 *     زر المشاهدة يعرف من أين تكمل، الحلقة القادمة بعدّاد، وشبكة حلقات.
 *   - قائمتي: سجل المشاهدة (تقدّم وتاريخ وحذف) وقائمتي.
 *
 * البيانات الوصفية من AniList (`lib/anime-meta.js`)، وتُحفظ آخر رئيسية
 * فتظهر فورًا في الفتحة التالية. التشغيل (السيرفرات) من امتدادات المصادر
 * العربية، ويُربط في الخطوة التالية.
 */
import { reportSource } from '../lib/source-report.js';
import { artMark, glyph } from './icons.js';
import { cachedCover } from './covers.js';
import { RELATION_AR, SEASON_AR, cleanHome, fetchAnimeDetail, fetchAnimeHome, fetchMalEpisodes, relativeAr } from '../lib/anime-meta.js';
import { createAnimeDiscover } from './anime-discover.js';
import { pop, revealIn, stripIn } from './motion.js';
import { swapImage, weave } from './motion-system.js';
import * as engine from '../lib/anime-engine.js';
import { isNative } from '../pwa/platform.js';
import { createAnimeAccount } from './anime-account.js';
import { quietHost, quietLocate } from './moment/quiet.js';
import { createServerSheet, describe as describeRoute, learnStart, sourceLabel } from './server-sheet.js';
import { isChecking, isValid, validity } from '../lib/route-validity.js';
import { duration as insightDuration } from './insights.js';
import { episodeStill, episodeTitleOf, loadAnimeArt, loadHdStills } from '../lib/anime-art.js';
import { officialBackdrops } from '../lib/official-art.js';
import { bindRails } from './work-looks.js';
import { buildMarkSheet } from './episode-marks.js';
import { asButton, moreButton, openWatchMenu, watchMenuItems } from './watch-menu.js';
import { EMPTY_COPY, LIBRARY_TABS } from './library-model.js';
import { beginDiscovery } from '../lib/discovery-diagnostics.js';
import { clockText, paintSays, whenSeen } from './arrival.js';
import { createKnownDetails } from './anime/known-details.js';
import { createAnimeBits } from './anime/bits.js';
import { createAnimeCards } from './anime/cards.js';
import { createAnimeHome } from './anime/home.js';
import { createAnimeMyList } from './anime/my-list.js';
import { createAnimeWorkPage } from './anime/work-page.js';
import { createAnimeEpisodes } from './anime/episodes.js';
import { cardWork } from './card-life.js';
import { createAnimeSources } from './anime/sources.js';
import { createAnimePlayback } from './anime/playback.js';
import { createAnimeLibrary } from './anime/library.js';
import { healImage } from '../lib/image-heal.js';

const isMovie = isSingleMovie;
const unitLabel = (m, n) => isMovie(m) ? 'الفيلم' : `الحلقة ${n}`;

// `episodes`: عمل MOVIE بعدة حلقات يُطلب من الإضافات بالحلقة لا فيلمًا واحدًا (#323 U-02، singleMovieIdentity)
export const animeAddonIdentity = (m, episode = 1) => ({ canonicalId: m.canonicalId ?? `anime:${m.id}`, kind: 'anime', format: m.format, episodes: Number(m.episodes) || null, externalIds: { mal: m.idMal, anilist: m.id, ...m.externalIds }, episode });

const HOME_KEY = 'anime.home.v2';
// Legacy unowned keys remain on disk for recovery, but are never read into a new account.
const LIST_KEY = 'vantara.anime.list.v2.guest';
const watchKey = (userId) => `vantara.anime.watch.v2.${userId ? `user.${encodeURIComponent(userId)}` : 'guest'}`;
const STALE_MS = 30 * 60_000;

const ANIME_GENRES = [
  ['Action', 8], ['Adventure', 28], ['Fantasy', 265], ['Romance', 335], ['Comedy', 45], ['Drama', 215],
  ['Mystery', 190], ['Horror', 355], ['Psychological', 290], ['Sci-Fi', 175], ['Supernatural', 245],
  ['Sports', 140], ['Slice of Life', 95], ['Thriller', 0], ['Mecha', 200], ['Music', 310],
];
const MONTHS_AR = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];

const readJson = (key, fallback) => {
  try {
    return JSON.parse(localStorage.getItem(key) ?? '') ?? fallback;
  } catch {
    return fallback;
  }
};
const writeJson = (key, value) => {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // تخزين ممتلئ أو ممنوع: يبقى للجلسة
  }
};

/** سجل المشاهدة: لكل أنمي آخر حلقة وموضعها، ولكل حلقة تقدّمها. */
export function readWatch(userId = null) {
  return readJson(watchKey(userId), {});
}
/**
 * يُنادى من المشغّل: يحفظ موضع الحلقة، ويعلّمها مُشاهدة عند 80% من التغطية الفعلية (+ التخطي الرسمي).
 * `at`: وقت قياس سابق (lib/watch-recovery.js)؛ لا يجعل حلقته «آخر حلقة» إن شوهد بعدها غيرها.
 */
export function recordWatch(m, episode, position, duration, userId = null, watchedRatio = null, at = null) {
  const all = readWatch(userId);
  const w = all[m.id] ?? { id: m.id, episodes: {} };
  Object.assign(w, { title: m.title, poster: m.poster ?? m.posterSmall, banner: m.banner, color: m.color, total: m.episodes ?? null, format: m.format ?? null });
  delete w._remoteOnly; // شُغّل هنا فعلًا: سجل جهاز كامل
  const effectiveRatio = Number.isFinite(watchedRatio) ? watchedRatio : (duration > 0 ? position / duration : 0);
  const done = duration > 0 && effectiveRatio >= 0.8;
  w.episodes[episode] = { position, duration, at: at ?? Date.now(), done: done || Boolean(w.episodes[episode]?.done) };
  if (at === null || !(w.at > at)) {
    w.episode = episode;
    w.at = at ?? Date.now();
  }
  all[m.id] = w;
  writeJson(watchKey(userId), all);
}

/**
 * @param {{ root: Element, q: (id: string) => HTMLElement, el: Function, toast: (m: string) => void,
 *           openSheet: Function, closeSheet: Function, showPage: (id: string) => void, goBack: () => void,
 *           currentPage: () => string, genreAr: (g: string) => string, readKv: Function, writeKv: Function }} deps
 */
/** بعد بدء جلسة التجهيز: سقف أخير فوق 45 ث يتجاوز إنهاء المحرك الأصلي للجلسة (90 ث). */
const SHEET_LATE_MS = 50_000;

export function createAnime(deps) {
  const { q, el, toast, genreAr } = deps;
  // حسابك: القوائم وعين الحلقة وآخر المشاهدات تُزامَن مثل المانجا (وتظهر في ملفك)
  const account = deps.sync ? createAnimeAccount(deps.sync) : null;
  const currentUser = () => deps.sync?.user?.userId ?? null;
  // سجل الجهاز، وفوقه موضع التوقف الأحدث من أجهزتك الأخرى (ANX1). الكتابة دائمًا في سجل الجهاز نفسه.
  /**
   * سجل المشاهدة كان يُقرأ ويُحلَّل من التخزين ويُمسح كل مواضع التشغيل مع كل حلقة: epRecord يُستدعى لكل حلقة في
   * رسم القائمة، فأنمي من 1100 حلقة = 1100 قراءة وتحليل في إطار واحد (تدقيق الأداء، 4 ديسمبر 2026). يُحسب الآن مرة
   * لكل مهمة متزامنة ويُمسح بعدها (microtask) أو مع أي حفظ، فلا يُقرأ قديمًا أبدًا.
   */
  // مفتاح الذاكرة النص الخام في التخزين (قراءة بلا تحليل): كتابة مباشرة من المشغّل (recordWatch) أو غيره في المهمة
  // نفسها تُحسب من جديد، لا تُعرض قديمة
  let watchMemo = null;
  let watchRaw = null;
  const localWatch = () => {
    let raw = null;
    try { raw = globalThis.localStorage?.getItem(watchKey(currentUser())) ?? null; } catch { raw = null; }
    if (watchMemo && raw === watchRaw) return watchMemo;
    watchRaw = raw;
    watchMemo = overlayAllPositions(readWatch(currentUser()), deps.sync, 'anime');
    queueMicrotask(() => { watchMemo = null; });
    return watchMemo;
  };
  const positions = createPositionSync(deps.sync);
  const positionClock = new Map();
  const saveWatch = (all) => { watchMemo = null; return writeJson(watchKey(currentUser()), all); };
  const signedIn = () => Boolean(account && deps.sync?.user?.userId);
  // Shelf order is refreshed on entry or a user action, never by background sync.
  const workListeners = new Set();
  const state = {
    home: null,
    loading: null,
    detail: null,
    detailLoad: null,
    detailToken: 0,
    view: null,
    hideSeen: false,
    epQuery: '',
    episodeRange: null,
    work: null,
    workFor: null,
    workScope: null,
    workTrace: null,
    workPending: null,
    workGeneration: 0,
    workController: null,
    workError: false,
    playing: null,
    newestFirst: false,
    malTitles: {},
    // فن العمل من ani.zip: لقطات الحلقات والشعار ({ id, episodes, imdb, logo })
    art: null,
    libraryTab: 'history',
  };

  // ───────────── عناصر صغيرة ─────────────

  function image(src, cls = 'an-img', { eager = false, position, fallback = null } = {}) {
    const img = new Image();
    img.alt = '';
    img.className = cls;
    img.decoding = 'async';
    img.loading = eager ? 'eager' : 'lazy';
    if (eager) img.fetchPriority = 'high';
    if (position) img.style.objectPosition = position;
    img.onload = () => whenSeen(img, () => img.classList.add('loaded'));
    // بدائل بالترتيب (أصلية 1920 ← 780 ← TVDB ← الغلاف): كل واحد مرة، لا إطار فارغ
    const chain = (Array.isArray(fallback) ? fallback : [fallback]).filter((f) => f && f !== src);
    const last = chain.at(-1);
    img.onerror = () => {
      const next = chain.shift();
      if (next) {
        img.dataset.fellBack = '1';
        img.src = next;
        return;
      }
      // غلاف عمل فُتح من صفحة مصدر خلف التحقق: المحرك الأصلي حفظه بجلسة المصدر. الرابط الأصلي هو ما يُحفظ ويُزامن، لا هذا المسار
      const local = img.dataset.local ? null : cachedCover(src);
      if (local) { img.dataset.local = '1'; img.src = local; return; }
      img.classList.add('failed');
      healImage(img, [src, last], { before: () => img.classList.remove('failed') });
    };
    if (src) img.src = src;
    if (img.complete && img.naturalWidth) img.classList.add('loaded'); // في الذاكرة: ظاهرة لحظة بنائها (motion-system.js: settled)
    return img;
  }
  // Moved to anime/bits.js (5 declarations; 4 stateful statements stay here in order). Created lazily.
  var animeBitsSection$;
  function animeBitsSection() {
    return (animeBitsSection$ ??= createAnimeBits({
      get image() { return image; },
      get el() { return el; },
      get button() { return button; },
    }));
  }
  function progress() { return animeBitsSection().progress.apply(this, arguments); }
  function rail() { return animeBitsSection().rail.apply(this, arguments); }
  function seasonNumber() { return animeBitsSection().seasonNumber.apply(this, arguments); }
  function swapWhenReady() { return animeBitsSection().swapWhenReady.apply(this, arguments); }
  function tint() { return animeBitsSection().tint.apply(this, arguments); }
  const button = (cls, html, onClick, label) => {
    const b = el('button', cls);
    b.type = 'button';
    b.innerHTML = html;
    if (label) b.setAttribute('aria-label', label);
    b.onclick = onClick;
    return b;
  };
  // ‹2› anime/bits.js: declarations that were here moved with the section above
  /**
   * يمرّر شريطًا أفقيًا حتى يتوسّطه العنصر، أفقيًا فقط. (scrollIntoView ولو
   * بـ block: 'nearest' كان يحرّك الصفحة كلها للأسفل حين يكون الشريط تحت الشاشة،
   * فتفتح صفحة الأنمي منزلقةً إلى الحلقات بدل أعلاها.)
   */
  const centerInStrip = (strip, node, align = 'center', behavior = 'instant') => {
    if (!strip || !node) return;
    const s = strip.getBoundingClientRect();
    const n = node.getBoundingClientRect();
    // البداية بعد حشوة الشريط: كان المختار يلتصق بحافة الشاشة ويُقصّ
    const delta = align === 'start' ? n.right - s.right + (Number.parseFloat(getComputedStyle(strip).paddingInlineStart) || 0) : n.left + n.width / 2 - (s.left + s.width / 2);
    if (Math.abs(delta) > 1) strip.scrollBy?.({ left: delta, behavior });
  };
  // ‹3› anime/bits.js: declarations that were here moved with the section above
  const minutesLeft = (e) => {
    if (!e?.duration || e.position >= e.duration) return null;
    const left = Math.max(1, Math.round((e.duration - e.position) / 60_000));
    return `باقي ${left} د`;
  };
  // ‹4› anime/bits.js: declarations that were here moved with the section above
  // Moved to anime/cards.js (5 declarations; 1 stateful statements stay here in order). Created lazily.
  var animeCardsSection$;
  function animeCardsSection() {
    return (animeCardsSection$ ??= createAnimeCards({
      get el() { return el; },
      get isMovie() { return isMovie; },
      get tint() { return tint; },
      get image() { return image; },
      get openAnime() { return openAnime; },
      get button() { return button; },
      get openDiscover() { return openDiscover; },
      get discover() { return discover; },
      get heroAhead() { return animeWorkPageSection().heroAhead; },
      askAhead: (m) => askAhead(m),
    }));
  }
  function genreRail() { return animeCardsSection().genreRail.apply(this, arguments); }
  function hideIfRemoved() { return animeCardsSection().hideIfRemoved.apply(this, arguments); }
  function posterCard() { return animeCardsSection().posterCard.apply(this, arguments); }
  function removedAnime() { return animeCardsSection().removedAnime.apply(this, arguments); }

  /** بطاقة حلقة: عريضة، الحلقة ومتى نزلت، وزر تشغيل زجاجي. */
  function episodeCard(m) {
    if (removedAnime(m)) return hideIfRemoved(el('button', 'an-ep-card'), m);
    const c = el('button', 'an-ep-card');
    c.type = 'button';
    c.setAttribute('aria-label', `${m.title} — ${unitLabel(m, m.episode)}`);
    tint(c, m.color);
    const art = el('div', 'an-ep-art');
    art.append(image(m.banner ?? m.poster, 'an-img', { position: m.banner ? 'center' : 'center 22%' }), el('span', 'an-ep-shade'));
    const play = el('span', 'an-play');
    play.innerHTML = glyph('play', { size: 18, filled: true });
    // رقم الحلقة كبيرًا كشاشة بثّ، و«جديدة» لما نزل خلال يومين
    const num = el('span', 'an-ep-num');
    num.append(el('small', null, isMovie(m) ? 'الفيلم' : 'الحلقة'));
    if (!isMovie(m)) num.append(el('b', null, String(m.episode)));
    art.append(play, num);
    const copy = el('span', 'an-ep-copy');
    const t = el('span', 'an-ep-title', m.title);
    t.dir = 'auto';
    const fresh = m.airedAt && Date.now() - m.airedAt < 48 * 3600e3;
    const when = el('span', 'an-ep-when', relativeAr(m.airedAt));
    if (fresh) when.prepend(el('b', 'an-ep-fresh', 'جديدة · '));
    copy.append(t, when);
    c.append(art, copy);
    c.onclick = () => void openAnime(m, { episode: m.episode });
    return c;
  }
  // ‹2› anime/cards.js: declarations that were here moved with the section above

  // ───────────── جدول البث: توقيع الأنمي ─────────────
  // الأنمي يُعرض أسبوعيًّا في مواعيد ثابتة؛ هذا ما لا يملكه غيره. فالرئيسية تبدأ
  // بجدول الأسبوع لا ببانر: أيام بألسنة القسم، وأعمال اليوم بصورها ووقتها
  // بتوقيت مكة تحتها (الكلام تحت الصورة لا فوقها). ما عُرض يُشغَّل، والقادم
  // يقول متى. الشريط يبدأ عند «الآن».

  const clock12 = (ts) => new Date(ts).toLocaleTimeString('ar', { timeZone: 'Asia/Riyadh', hour: 'numeric', minute: '2-digit', hour12: true, numberingSystem: 'latn' });
  function dayLabel(key, today) {
    const d = Math.round((Date.parse(key) - Date.parse(today)) / 86_400_000);
    if (d === 0) return 'اليوم';
    if (d === -1) return 'أمس';
    if (d === 1) return 'غدًا';
    return new Date(`${key}T12:00:00Z`).toLocaleDateString('ar', { weekday: 'long', timeZone: 'UTC' });
  }

  // Moved to anime/home.js (8 declarations; 2 stateful statements stay here in order). Created lazily.
  var animeHomeSection$;
  function animeHomeSection() {
    return (animeHomeSection$ ??= createAnimeHome({
      get inList() { return inList; },
      get toggleList() { return toggleList; },
      get toast() { return toast; },
      get localWatch() { return localWatch; },
      get homeData() { return () => state.home; },
      get signedIn() { return signedIn; },
      get deps() { return deps; },
      get currentUser() { return currentUser; },
      get el() { return el; },
      get image() { return image; },
      get unitLabel() { return unitLabel; },
      get isMovie() { return isMovie; },
      get openAnime() { return openAnime; },
      get clock12() { return clock12; },
      get dayLabel() { return dayLabel; },
      get minutesLeft() { return minutesLeft; },
      get openContinueMenu() { return openContinueMenu; },
      get genreAr() { return genreAr; },
      get centerInStrip() { return centerInStrip; },
      get heroMemory() { return animeWorkPageSection().heroMemory; },
      get seriesBackdrop() { return seriesBackdrop; },
      get rail() { return rail; },
      get posterCard() { return posterCard; },
      get openCollection() { return openCollection; },
      get openLibrary() { return openLibrary; },
      get episodeCard() { return episodeCard; },
      get genreRail() { return genreRail; },
      get q() { return q; },
      get emptyBox() { return emptyBox; },
      get button() { return button; },
    }));
  }
  function renderError() { return animeHomeSection().renderError.apply(this, arguments); }
  function renderHome() { return animeHomeSection().renderHome.apply(this, arguments); }
  function renderSkeleton() { return animeHomeSection().renderSkeleton.apply(this, arguments); }
  function senseAnime() { return animeHomeSection().senseAnime.apply(this, arguments); }
  function today() { return animeHomeSection().today.apply(this, arguments); }
  function watching() { return animeHomeSection().watching.apply(this, arguments); }

  /** الرئيسية: المحفوظ فورًا، ثم الحديث إن قدُم المحفوظ. */
  async function loadHome({ force = false } = {}) {
    if (state.loading) return state.loading;
    const run = async () => {
      if (!state.home) {
        const cached = (await deps.readKv(HOME_KEY))?.value;
        if (cached?.hero) {
          state.home = cleanHome(cached);
          revealIn(renderHome(state.home));
        } else renderSkeleton();
      }
      if (!force && state.home && Date.now() - (state.home.fetchedAt ?? 0) < STALE_MS) return;
      try {
        const fresh = await fetchAnimeHome();
        senseAnime(fresh.latest ?? []);
        const first = !state.home;
        state.home = fresh;
        void deps.writeKv(HOME_KEY, fresh);
        // لا تُعاد بناء رئيسية أمام العين إلا أول مرة؛ بعدها تتحدّث في الفتحة القادمة
        if (first || deps.currentPage() !== 'home' || q('animeHome').hidden) {
          const view = renderHome(fresh);
          if (first) revealIn(view);
        }
      } catch (error) {
        if (!state.home) renderError(() => void loadHome({ force: true }), error);
      }
    };
    state.loading = run().finally(() => (state.loading = null));
    return state.loading;
  }
  // ‹2› anime/home.js: declarations that were here moved with the section above

  function show() {
    // «آخر المشاهدات» تتغيّر بعد كل حلقة: تُرسم من جديد عند العودة
    if (state.home && !state.loading) {
      try { renderHome(state.home); }
      catch (error) { console.error('تعذّر رسم رئيسية الأنمي', error); renderError(() => void loadHome({ force: true })); }
    }
    void loadHome();
  }

  // Moved to anime/my-list.js (2 declarations; 0 stateful statements stay here in order). Created lazily.
  var animeMyListSection$;
  function animeMyListSection() {
    return (animeMyListSection$ ??= createAnimeMyList({
      get signedIn() { return signedIn; },
      get account() { return account; },
      get readJson() { return readJson; },
      get LIST_KEY() { return LIST_KEY; },
      get writeJson() { return writeJson; },
    }));
  }
  function inList() { return animeMyListSection().inList.apply(this, arguments); }
  function toggleList() { return animeMyListSection().toggleList.apply(this, arguments); }
  // Moved to anime/work-page.js (36 declarations; 2 stateful statements stay here in order). Created lazily.
  var animeWorkPageSection$;
  function animeWorkPageSection() {
    return (animeWorkPageSection$ ??= createAnimeWorkPage({
      get state() { return state; },
      get localWatch() { return localWatch; },
      get signedIn() { return signedIn; },
      get account() { return account; },
      get q() { return q; },
      get tint() { return tint; },
      get el() { return el; },
      get deps() { return deps; },
      get paintSources() { return paintSources; },
      get renderEpisodes() { return renderEpisodes; },
      get seriesBackdrop() { return seriesBackdrop; },
      get swapWhenReady() { return swapWhenReady; },
      get image() { return image; },
      get unitLabel() { return unitLabel; },
      get button() { return button; },
      get playEpisode() { return playEpisode; },
      get pageFor() { return pageFor; },
      get isMovie() { return isMovie; },
      get genreAr() { return genreAr; },
      get toggleSeen() { return toggleSeen; },
      get openCollection() { return openCollection; },
      get openAnime() { return openAnime; },
      get controlsFor() { return controlsFor; },
      get paintEpisodeHead() { return paintEpisodeHead; },
      get bindLongPress() { return bindLongPress; },
      get openEpisodeMenu() { return openEpisodeMenu; },
      get minutesLeft() { return minutesLeft; },
      get progress() { return progress; },
      get toast() { return toast; },
      get shareCurrent() { return shareCurrent; },
      get toggleList() { return toggleList; },
      get openMarkSheet() { return openMarkSheet; },
      get openPreviousSheet() { return openPreviousSheet; },
      get inList() { return inList; },
      get locateWork() { return locateWork; },
      get SOURCE_NAMES() { return animeSourcesSection().SOURCE_NAMES; },
      get withSeasonHint() { return withSeasonHint; },
      get animeAddonIdentity() { return animeAddonIdentity; },
      get MONTHS_AR() { return MONTHS_AR; },
      get rail() { return rail; },
      get posterCard() { return posterCard; },
      get saveWatch() { return saveWatch; },
    }));
  }
  function artOf() { return animeWorkPageSection().artOf.apply(this, arguments); }
  function buildWork() { return animeWorkPageSection().buildWork.apply(this, arguments); }
  function epRecord() { return animeWorkPageSection().epRecord.apply(this, arguments); }
  function fillWork() { return animeWorkPageSection().fillWork.apply(this, arguments); }
  function markSeenRange() { return animeWorkPageSection().markSeenRange.apply(this, arguments); }
  function meccaTime() { return animeWorkPageSection().meccaTime.apply(this, arguments); }
  function paintCta() { return animeWorkPageSection().paintCta.apply(this, arguments); }
  function paintHero() { return animeWorkPageSection().paintHero.apply(this, arguments); }
  function paintLogo() { return animeWorkPageSection().paintLogo.apply(this, arguments); }
  function paintLook() { return animeWorkPageSection().paintLook.apply(this, arguments); }
  function paintSide() { return animeWorkPageSection().paintSide.apply(this, arguments); }
  function resumePoint() { return animeWorkPageSection().resumePoint.apply(this, arguments); }
  function seenCountOf() { return animeWorkPageSection().seenCountOf.apply(this, arguments); }
  function setSeen() { return animeWorkPageSection().setSeen.apply(this, arguments); }
  function settleWork() { return animeWorkPageSection().settleWork.apply(this, arguments); }

  const known = createKnownDetails({ fetchDetail: fetchAnimeDetail });
  function askAhead(m) {
    if (!Number.isFinite(Number(m?.id))) return;
    known.ahead(Number(m.id));
    void Promise.resolve(loadAnimeArt(m.id)).catch(() => {});
  }
  async function openAnime(m, { episode = null, position = null, clip = null, play = false, focusEpisodes = false, preserveEpisodeControls = false, local = null, tries = 0, quiet = false } = {}) {
    // محذوف من التطبيق: لا يُفتح (ولا من رابط أو سجل قديم)، بلا ذكر لسبب
    if (removedAnime(m)) { deps.toast?.('هذا العمل غير متاح'); return; }
    /**
     * إعادة تلقائية وهو في الصفحة: التفاصيل تُجلب بصمت وتُملأ في مكانها. كانت كل إعادة تبني الصفحة من الصفر، فتغلق القائمة التي
     * فتحها وترجعه إلى أولها وتومض، أربع مرات على شبكة ضعيفة (كشفها المحاكي، 31 ديسمبر 2026).
     */
    const inPlace = quiet && state.view?.id === m.id && deps.currentPage() === 'anime';
    // الطلبات تبدأ من لحظة الضغطة، وما في الذاكرة منها يحضر قبل إطار الجواب: فتُبنى الصفحة به من أول مرة لا هيكلًا يُملأ أمام العين
    const detailController = new AbortController();
    const artworkLoading = local
      ? Promise.resolve(loadAnimeArt(m.id, { signal: detailController.signal })).catch(() => null).then((art) => (art ? { ...art, ...local.art } : local.art))
      : loadAnimeArt(m.id, { signal: detailController.signal });
    let detailLoading;
    try {
      detailLoading = local ? Promise.resolve(m) : Promise.resolve(m._sourceCopy ? (m._officialIdentity ? known.ask(Number(m.id)).then((d) => (d ? { ...d, _sourceCopy: m._sourceCopy, _officialIdentity: true } : m), () => m) : m) : String(m.id).startsWith('addon-') ? deps.restoreSourceWork(`anime:${m.id}`, m) : known.ask(Number(m.id)));
    } catch (error) { detailLoading = Promise.reject(error); }
    const got = {};
    // The original promise remains rejected for the guarded UI handler below.
    void detailLoading.then((full) => { got.detail = full; }, () => {});
    void artworkLoading.then((art) => { got.art = art ?? null; }, () => {});
    const answered = inPlace ? null : deps.answerTap?.('anime', Promise.allSettled([detailLoading, artworkLoading]));
    if (answered && !(await answered)) { detailController.abort(); return; }
    const token = ++state.detailToken;
    state.detailController?.abort();
    state.detailController = detailController;
    // «على الجهاز»: الصفحة نفسها ببياناتها المحفوظة، والحلقات المحمّلة وحدها تُعرض وتُشغَّل من الملف
    state.local = local;
    state.detailLoad = null;
    state.episodeRange = null;
    if (!preserveEpisodeControls && !inPlace) state.epQuery = '';
    state.detail = m;
    state.malTitles = {};
    if (state.art?.id !== m.id) state.art = null;
    /** ما يُكتب في الصفحة بعد أن اكتمل بناؤها ينتظر أن تصل (arrival.js)، وقبله يدخل معها. */
    const whenStill = (fn) => (deps.whenStill ? deps.whenStill(q('anime'), fn) : fn());
    // لقطات الحلقات والشعار وخلفية IMDb من ani.zip: المخبّأ يصل في لحظة، والبطل
    // ينتظره قليلًا فيُختار مرة واحدة (لا بانر يتبدّل بعد ثانية بخلفية أخرى)
    let artHere = false;
    const artCame = (art) => {
      if (artHere || token !== state.detailToken) return null;
      artHere = true;
      // «الحلقة أولًا» ينتظر هذه اللحظة قبل أي صورة غير لقطة الحلقة (لا خلفية تسبق اللقطة)
      if (state.view?.id === m.id) state.view.artDone = true;
      if (!art) {
        // لا فن لهذا العمل (أو بلا شبكة): البطل يحسم الآن بما جهز. كان ينتظر مهلته كاملة (2.5 ث) في كل نمط غير «الحلقة أولًا»
        // حين تصل التفاصيل المحفوظة قبل هذا الجواب، أي في كل فتحة بعد الأولى
        paintHero(state.detail);
        return null;
      }
      state.art = { ...art, id: m.id };
      paintLogo(state.detail);
      patchStills(state.detail);
      paintSide(state.detail);
      // لقطات أوضح حين تُطابَق الحلقات بالتاريخ. ما ظهر في صف لا يُستبدل بلقطة أخرى، و«الحلقة أولًا» ينتظرها لحظة قبل أن يعرض
      const view = state.view;
      if (view && art.imdb) view.hdWait = true;
      const arrived = (hd) => {
        if (view) view.hdWait = false;
        if (token !== state.detailToken || state.art?.id !== m.id) return;
        if (hd && Object.keys(hd).length) {
          state.art = { ...state.art, hd };
          upgradeStills(state.detail);
          paintSide(state.detail);
        }
        // الحلقة أولًا: يحسم صورته الآن، من لقطة أوضح أو مما جهز
        if (state.view?.look === 'episode') paintHero(state.detail);
      };
      const patience = setTimeout(arrived, 600, null);
      void loadHdStills(art).then((hd) => { clearTimeout(patience); whenStill(() => arrived(hd)); });
      // وصل بعد المهلة والغلاف ظاهر: يُرقّى للخلفية الدعائية (لا يمسّ صورة عريضة)
      paintHero(state.detail);
      return art;
    };
    // الغلاف من البطاقة إلى غلاف الصفحة إن كان النمط يُظهره، وإلا تلاشٍ قصير؛ البيانات تُجلب في الأثناء
    let filled = null;
    const follows = Boolean(episode && (position != null || play));
    const open = () => {
      const page = q('anime'), hidden = deps.currentPage() !== 'anime' && !deps.motionActive?.(page);
      const work = { key: `${m.id}${local ? '|local' : ''}`, again: () => void openAnime(m, { preserveEpisodeControls, local }) };
      const build = () => {
        buildWork(m, token, { heroNear: Boolean(got.art) });
        if ('art' in got) artCame(got.art);
        if (got.detail) { filled = state.detail = got.detail; if (episode) state.episodeRange = Math.floor((episode - 1) / animeEpisodesSection().EP_PAGE); state.returning = Boolean(deps.isReopening?.()); fillWork(got.detail, { whole: Boolean(episode || state.returning) }); }
      };
      // تُبنى مخفية ثم تُظهر: أسلوبها وتخطيطها مرة واحدة. كانت تظهر ببقايا العمل السابق ثم تُستبدل، 183ms من 240 بإبطاء ×4
      if (hidden) { deps.expectArrival?.(page); build(); deps.showPage('anime', { work, built: true, under: follows }); settleWork(state.view); }
      else { deps.showPage('anime', { work, under: follows }); build(); settleWork(state.view); }
      // العمل يفتح من أعلاه (البطل ظاهر) أيًّا كان موضع الصفحة السابقة
      window.scrollTo?.({ top: 0, behavior: 'instant' });
    };
    if (inPlace) state.view.token = token; else open();
    void artworkLoading.then((art) => whenStill(() => { if (state.view?.id === m.id && deps.workShown?.() && token === state.detailToken && !artHere) weave(state.view.wrap, () => artCame(art)); else artCame(art); }));
    // Available artwork starts immediately; independent metadata may upgrade it after decode.
    if (state.view?.id === m.id) state.view.artSettled = true;
    paintHero(state.detail ?? m);
    // لمسة أو عجلة أثناء التحميل = المستخدم يتصفّح؛ لا نعيده للأعلى بعدها
    let userScrolled = false;
    const returning = inPlace || Boolean(deps.isReopening?.());
    state.returning = returning;
    const touched = () => (userScrolled = true);
    const INPUT = ['touchstart', 'wheel', 'keydown'];
    for (const ev of INPUT) window.addEventListener?.(ev, touched, { once: true, passive: true });
    const untouch = () => { for (const ev of INPUT) window.removeEventListener?.(ev, touched); };
    try {
      const loading = detailLoading;
      state.detailLoad = { id: m.id, token, promise: loading };
      const full = await loading;
      if (token !== state.detailToken || !full) return;
      if (filled !== full) state.detail = full;
      if (!isMovie(full) && full.aired > 0) senseAnime([{ ...full, episode: full.aired }]);
      if (episode) state.episodeRange = Math.floor((episode - 1) / animeEpisodesSection().EP_PAGE);
      // لا يُعاد بناء الصفحة وهي تتحرك (تدخل أو تغادر): الملء بعد انتهاء الحركة، ولا ملء لصفحة غادرها المستخدم
      const fill = () => {
        if (token !== state.detailToken) return;
        // غادرها قبل أن تصل (إعدادات، ملف): تُملأ حين يعود. كانت تبقى هيكلًا بلا حلقات
        if (deps.currentPage() !== 'anime') { state.whenBack = fill; return; }
        // وصلت التفاصيل والصفحة ظاهرة (بدأ الانتقال بالمهلة): المحتوى الجديد يظهر بتلاشٍ في مكانه لا دفعة
        // موصولة بما فيها: ما هو ظاهر يبقى، والهيكل يخفت مع دخول ما حل محله. كان الجسم كله يغيب ثم يظهر، والقصة منه مقروءة
        const late = (deps.workShown?.() ?? false) && !deps.motionActive?.(q('anime')) && state.view?.id === m.id;
        filled = full;
        const whole = Boolean(episode || returning);
        // ما تراه الشاشة أولًا والبقية في الفراغ: كانت الصفحة كلها في مهمة واحدة لحظة وصولها (334ms بإبطاء ×6)
        if (late) weave(state.view.wrap, () => fillWork(full, { whole })); else fillWork(full, { whole });
        if (state.view?.id === m.id) { state.view.filled = true; settleWork(state.view); }
      };
      const page = q('anime');
      if (filled === full) { /* بُنيت بها */ }
      else if (deps.whenStill) deps.whenStill(page, fill);
      else if (deps.motionActive?.(page) && !deps.paintable?.(page)) deps.afterMotion(page, fill);
      else fill();
      if (!local) void locateWork(full, token);
      // بُنيت بالمحفوظ: إن قالت الشبكة غيره (حلقة جديدة، تقييم) تُحدَّث في مكانها، وإن قالته نفسه لا يُلمس شيء
      if (!local && !quiet && Number.isFinite(Number(m.id))) void known.fresh(Number(m.id)).then((now) => {
        if (now && token === state.detailToken && JSON.stringify(now) !== JSON.stringify(full)) whenStill(() => { if (token === state.detailToken) void openAnime(m, { preserveEpisodeControls: true, quiet: true }); });
      });
      // لحظة أرسلها صديق: ورقة سيرفرات الحلقة جاهزة من ثانيتها
      // ومن رجع قبل أن تصل التفاصيل لا تنفتح له الورقة فوق الرئيسية أو المحادثة
      const start = () => { if (token === state.detailToken && deps.currentPage() === 'anime') playEpisode(full, episode, { position, clip }); };
      if (follows && deps.openOver) deps.openOver('anime', start, { covers: engine.available() && !local });
      else if (follows) start();
      // الحلقة المقصودة تُعلَّم في القائمة؛ لا ننزلق إليها إلا لمن طلب قائمة الحلقات صراحة
      const target = episode ? q('anime').querySelector(`[data-ep="${episode}"]`) : null;
      if (target) {
        target.classList.add('flash');
        setTimeout(() => target.classList.remove('flash'), 2600);
      }
      if (deps.currentPage() === 'anime') {
        if (target && focusEpisodes) target.scrollIntoView({ block: 'center' });
        // رجوع إلى عمل كان مفتوحًا: موضعه يعيده الرجوع، ولا تقفز صفحته إلى أعلاها
        else if (window.scrollY > 0 && !userScrolled && !returning) window.scrollTo?.({ top: 0, behavior: 'instant' });
      }
      // عناوين الحلقات من MAL: تُكتب في صفوفها، وتدعم الأعمال الطويلة (>100 حلقة) بجلب الصفحة المناسبة
      const targetEp = episode || resumePoint(full)?.episode || 1;
      const malPage = Math.max(1, Math.floor((targetEp - 1) / 100) + 1);
      if (!local && full.idMal) {
        const loadMalPage = (p) => fetchMalEpisodes(full.idMal, p, { signal: detailController.signal })
          .then(({ titles }) => {
            if (token !== state.detailToken || !Object.keys(titles).length) return;
            state.malTitles = { ...state.malTitles, ...titles };
            whenStill(() => { if (token === state.detailToken) patchTitles(full); });
          })
          .catch(() => {});
        void loadMalPage(malPage);
        if (malPage !== 1) void loadMalPage(1);
      }
    } catch (error) {
      if (token !== state.detailToken) return;
      const eps = q('animeEpisodes');
      // AniList يحدّ الطلبات (الآن 30 في الدقيقة): ليس انقطاعًا. يُقال ذلك ويُعاد الفتح تلقائيًا بعد الموعد
      const busy = error?.code === 'anilist_busy' || /anilist_429|too many/i.test(String(error?.message ?? ''));
      if (busy) {
        const wait = Math.min(30_000, Math.max(3_000, (error?.retryAt ?? Date.now() + 8_000) - Date.now()));
        eps?.replaceChildren(el('p', 'an-note', `AniList مزدحم الآن. نعيد المحاولة تلقائيًا خلال ${Math.ceil(wait / 1000)} ثانية.`));
        setTimeout(() => {
          if (token === state.detailToken && deps.currentPage() === 'anime') void openAnime(m, { episode, position, clip, play, focusEpisodes, preserveEpisodeControls, local, quiet: true });
        }, wait);
      } else {
        // الصفحة لا تنتهي إلى جملة وهيكل تحميل (المالك، 31 ديسمبر 2026): نعيد وحدنا ثلاث مرات ومع عودة الشبكة، ومعها زر
        const again = () => { if (token === state.detailToken && deps.currentPage() === 'anime') void openAnime(m, { episode, position, clip, play, focusEpisodes, preserveEpisodeControls, local, tries: tries + 1, quiet: true }); };
        const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
        const retry = el('button', 'aw-link an-retry', 'أعد المحاولة');
        retry.type = 'button';
        retry.onclick = () => { const said = eps?.querySelector('.an-note'); if (said) said.textContent = 'نجلب التفاصيل…'; retry.remove(); again(); };
        eps?.replaceChildren(el('p', 'an-note', offline ? 'لا اتصال بالإنترنت. نكمل وحدنا حين يعود.' : tries < 3 ? 'التفاصيل تأخرت. نعيد المحاولة وحدنا…' : 'تعذّر جلب تفاصيل الأنمي.'), retry);
        for (const n of q('anime').querySelectorAll('.an-skel, .wl-desc--wait')) n.remove();
        if (offline) globalThis.addEventListener?.('online', again, { once: true });
        else if (tries < 3) setTimeout(again, [3000, 9000, 25_000][tries]);
      }
    } finally {
      untouch();
    }
  }
  // ‹2› anime/work-page.js: declarations that were here moved with the section above

  async function seriesBackdrop(m) {
    const own = artOf(m)?.imdb;
    const order = [RELATION_AR.PARENT, RELATION_AR.PREQUEL, RELATION_AR.ALTERNATIVE];
    const seen = new Set();
    const ups = order.flatMap(label => (m?.relations ?? []).filter(r => r.relation === label))
      .filter(r => !seen.has(r.id) && seen.add(r.id)).slice(0, 3);
    const found = await Promise.all(ups.map(async r => {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 1500);
      try {
        const art = await loadAnimeArt(r.id, { signal: ctrl.signal, timeoutMs: 1500 });
        return /^tt\d+$/.test(art?.imdb ?? '') && art.imdb !== own ? officialBackdrops(art, ['medium'])[0] ?? null : null;
      } catch { return null; }
      finally { clearTimeout(timer); ctrl.abort(); }
    }));
    return found.find(Boolean) ?? null;
  }
  // ‹3› anime/work-page.js: declarations that were here moved with the section above
  // Moved to anime/episodes.js (13 declarations; 9 stateful statements stay here in order). Created lazily.
  var animeEpisodesSection$;
  function animeEpisodesSection() {
    return (animeEpisodesSection$ ??= createAnimeEpisodes({
      get el() { return el; },
      get artOf() { return artOf; },
      get image() { return image; },
      get state() { return state; },
      get unitLabel() { return unitLabel; },
      get playEpisode() { return playEpisode; },
      get bindLongPress() { return bindLongPress; },
      get openEpisodeMenu() { return openEpisodeMenu; },
      get button() { return button; },
      get toggleSeen() { return toggleSeen; },
      get epRecord() { return epRecord; },
      get progress() { return progress; },
      get minutesLeft() { return minutesLeft; },
      get paintCta() { return paintCta; },
      get paintEpisodeHead() { return paintEpisodeHead; },
      get paintSide() { return paintSide; },
      get paintHero() { return paintHero; },
      get markSeenRange() { return markSeenRange; },
      get toast() { return toast; },
      get isMovie() { return isMovie; },
      get paintLook() { return paintLook; },
      get pageFor() { return pageFor; },
      get controlsFor() { return controlsFor; },
      get deps() { return deps; },
      get openMarkSheet() { return openMarkSheet; },
      get swapWhenReady() { return swapWhenReady; },
      get seasonNumber() { return seasonNumber; },
      get openAnime() { return openAnime; },
      get centerInStrip() { return centerInStrip; },
    }));
  }
  function markUpTo() { return animeEpisodesSection().markUpTo.apply(this, arguments); }
  function openEpisodeTools() { return animeEpisodesSection().openEpisodeTools.apply(this, arguments); }
  function paintEpisodeList() { return animeEpisodesSection().paintEpisodeList.apply(this, arguments); }
  function patchStills() { return animeEpisodesSection().patchStills.apply(this, arguments); }
  function patchTitles() { return animeEpisodesSection().patchTitles.apply(this, arguments); }
  function repaintRows() { return animeEpisodesSection().repaintRows.apply(this, arguments); }
  function rowOf() { return animeEpisodesSection().rowOf.apply(this, arguments); }
  function seasonsStrip() { return animeEpisodesSection().seasonsStrip.apply(this, arguments); }
  function upgradeStills() { return animeEpisodesSection().upgradeStills.apply(this, arguments); }

  /** ضغطة مطوّلة (لمس أو زر الفأرة الأيمن) بلا أن تصير لمسة تشغيل بعدها. */
  function bindLongPress(node, run) {
    if (node._episodeLongPressBound) return;
    node._episodeLongPressBound = true;
    let timer = null;
    let x = 0;
    let y = 0;
    const cancel = () => {
      clearTimeout(timer);
      timer = null;
    };
    node.addEventListener('pointerdown', (e) => {
      node._held = false;
      x = e.clientX;
      y = e.clientY;
      cancel();
      timer = setTimeout(() => {
        timer = null;
        node._held = true;
        run();
      }, 480);
    });
    node.addEventListener('pointermove', (e) => {
      if (timer && Math.hypot(e.clientX - x, e.clientY - y) > 8) cancel();
    });
    for (const k of ['pointerup', 'pointercancel', 'pointerleave']) node.addEventListener(k, cancel);
    node.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      if (node._held) return;
      node._held = true;
      run();
    });
  }
  // ‹2› anime/episodes.js: declarations that were here moved with the section above

  function toggleSeen(m, n) {
    const on = !epRecord(m, n).done;
    setSeen(m, n, on);
    account?.markEpisode(m, n, on);
    paintEpisodeList(m);
    const row = rowOf(n);
    if (row) pop(row.querySelector('.an-er-icon'));
    paintCta(m);
    paintEpisodeHead(m);
    paintSide(m);
    paintHero(m);
  }
  // ‹3› anime/episodes.js: declarations that were here moved with the section above

  /** قائمة الحلقة (ضغطة مطوّلة): شغّل، شوهدت، كل ما قبلها، ومن ← إلى. */
  function openEpisodeMenu(m, n) {
    const e = epRecord(m, n);
    const title = episodeTitleOf(m, n, { mal: state.malTitles, art: artOf(m) });
    deps.openSheet((body) => {
      const head = el('div', 'an-sheet-head');
      const t = el('div', 'an-sheet-title', title || m.title);
      t.dir = 'auto';
      head.append(el('div', 'an-sheet-kicker', unitLabel(m, n)), t);
      const item = (icon, label, run, { pressed } = {}) => {
        const b = el('button', 'sheet-item');
        b.type = 'button';
        b.innerHTML = glyph(icon, { filled: icon === 'play' });
        b.append(el('span', null, label));
        if (pressed !== undefined) b.setAttribute('aria-pressed', String(pressed));
        b.onclick = () => {
          deps.closeSheet();
          run();
        };
        return b;
      };
      body.append(
        head,
        item('play', e.position > 5000 && !e.done ? 'تابع المشاهدة' : 'شغّل الحلقة', () => playEpisode(m, n)),
        item('check', e.done ? 'ألغِ «شوهدت»' : 'علّمها شوهدت', () => toggleSeen(m, n), { pressed: e.done }),
      );
      if (n > 1) body.append(item('layers', `شاهدت كل ما قبلها (1–${n})`, () => markUpTo(m, n)));
      body.append(item('eye', 'علّم حلقات: من ← إلى', () => openMarkSheet(m, episodeCount(m))));
    }, { tone: 'anime' });
  }

  /** رأس الحلقات: العدد، وموعد القادمة بتوقيت مكة لما يُعرض. */
  function paintEpisodeHead(m) {
    const sub = state.view?.episodeControls?.subtitle;
    if (!sub) return;
    const total = episodeCount(m);
    const seen = seenCountOf(m);
    const lines = [];
    if (m.status === 'RELEASING' && m.next) {
      lines.push(`${total}${m.episodes ? ` من ${m.episodes}` : ''} حلقة`);
      const live = el('span', 'aw-next');
      live.textContent = `الحلقة ${m.next.episode} ${relativeAr(m.next.at)} · ${meccaTime(m.next.at)}`;
      sub.replaceChildren(document.createTextNode(lines.join(' · ')), live);
      return;
    }
    if (m.status === 'NOT_YET_RELEASED') {
      sub.textContent = m.next ? `يبدأ ${relativeAr(m.next.at)} · ${meccaTime(m.next.at)}` : m.season && m.year ? `يبدأ ${SEASON_AR[m.season]} ${m.year}` : 'لم يُحدَّد موعده';
      return;
    }
    if (total) lines.push(`${total} حلقة`);
    if (m.duration) lines.push(`${m.duration} دقيقة`);
    if (seen) lines.push(`شاهدت ${seen}`);
    sub.textContent = lines.join(' · ') || 'لم تُعرض بعد';
  }

  function pageFor(m, pageSize = animeEpisodesSection().EP_PAGE) {
    const watch = localWatch()[m.id];
    return episodePage({ total: episodeCount(m), pageSize, pageIndex: state.episodeRange, only: state.local?.ref === `anime:${m.id}` ? state.local.numbers : null,
      currentEpisode: resumePoint(m).episode, query: state.epQuery,
      newestFirst: state.newestFirst, hideSeen: state.hideSeen,
      titleOf: n => episodeTitleOf(m,n,{mal:state.malTitles,art:artOf(m)}) ?? '',
      isSeen: signedIn() ? n => account.isSeen(m.id,n) : n => Boolean(watch?.episodes?.[n]?.done) });
  }

  function controlsFor(m, page) {
    const v = state.view;
    if (!v.episodeControls) v.episodeControls = createEpisodeControls({document, el, glyph,
      onQuery: value => {state.epQuery=value;state.episodeRange=0;paintEpisodeList(state.detail)},
      onPage: index => {state.episodeRange=index;paintEpisodeList(state.detail)},
      onTools: () => openEpisodeTools(state.detail)});
    if(!v.lw&&!v.unbindEpisodeRails)v.unbindEpisodeRails=bindRails(v.episodeControls.root);
    v.episodeControls.update({page,query:state.epQuery,seasonNode:seasonsStrip(m)});
    return v.episodeControls;
  }

  function renderEpisodes(host, m) {
    if (isMovie(m)) {host.replaceChildren();host.hidden=true;return;}
    if (state.view?.lw) {host.replaceChildren();host.hidden=true;paintLook(m);return;}
    host.hidden=false;
    const controls=controlsFor(m,pageFor(m));
    let list=host.querySelector('.an-er-list');
    if (!list) {list=el('div','an-er-list');host.replaceChildren(controls.root,list);}
    paintEpisodeList(m);
  }
  // ‹4› anime/episodes.js: declarations that were here moved with the section above

  /**
   * عين الحلقات: «من ← إلى» دفعة واحدة، «شاهدته كله»، «ألغِ الكل»، و«أكملته».
   * تُحفظ في حسابك فتظهر في كل أجهزتك وفي ملفك.
   */
  /** «شاهدته سابقًا»: علّم كل ما عُرض دفعة واحدة، أو مدى منه (سجلّ الحلقات نفسه، لا سجل جديد). */
  function openPreviousSheet(m, total) {
    deps.openSheet((body) => {
      const seen = seenCountOf(m);
      body.append(el('h3', null, 'مشاهدتك لهذا العمل'));
      const note = el('p', null, seen ? `علّمت ${seen} من ${total} حلقة.` : 'شاهدته من قبل؟ علّم ما شاهدته ويظهر في سجلّك.');
      note.style.marginBottom = '8px';
      body.append(note);
      const item = (icon, label, onClick) => button('sheet-item', `${glyph(icon)}<span>${label}</span>`, onClick, label);
      body.append(
        item('check', 'نعم، كله', () => {
          deps.closeSheet();
          const n = markSeenRange(m, 1, total, true);
          repaintRows(m);
          toast(n ? `علّمت ${n} حلقة مشاهدة` : 'كلها مشاهدة من قبل');
        }),
        item('eye', 'من حلقة إلى حلقة', () => { deps.closeSheet(); setTimeout(() => openMarkSheet(m, total), 0); }),
      );
    });
  }

  function openMarkSheet(m, total) {
    deps.openSheet((body) => {
      // البداية بعد آخر حلقة معلّمة: الغالب أنك تكمل من حيث وقفت
      let last = 0;
      for (let n = 1; n <= total; n++) if (epRecord(m, n).done) last = n;
      buildMarkSheet(body, {
        el,
        button,
        title: m.title,
        total,
        start: Math.min(total, last + 1),
        count: () => seenCountOf(m),
        apply: (nums, on) => {
          const n = markSeenRange(m, nums[0], nums[nums.length - 1], on);
          repaintRows(m);
          return n;
        },
      });
      const completed = el('label', 'an-mark-toggle');
      completed.hidden = !signedIn();
      const box = el('input');
      box.type = 'checkbox';
      box.checked = signedIn() && account.isCompleted(m.id);
      box.onchange = () => {
        account.setCompleted(m, box.checked);
        toast(box.checked ? 'أُضيف إلى «المكتمل»' : 'أُزيل من «المكتمل»');
      };
      completed.append(box, el('span', null, 'أكملته (يظهر في «المكتمل» بملفك)'));
      body.append(completed);
    });
  }

  // Moved to anime/sources.js (14 declarations; 6 stateful statements stay here in order). Created lazily.
  var animeSourcesSection$;
  function animeSourcesSection() {
    return (animeSourcesSection$ ??= createAnimeSources({
      get state() { return state; },
      get readJson() { return readJson; },
      get FOUND_TTL() { return FOUND_TTL; },
      get writeJson() { return writeJson; },
      get button() { return button; },
      get deps() { return deps; },
      get el() { return el; },
      get toast() { return toast; },
    }));
  }
  function discoveryButton() { return animeSourcesSection().discoveryButton.apply(this, arguments); }
  function keepWork() { return animeSourcesSection().keepWork.apply(this, arguments); }
  function knownWork() { return animeSourcesSection().knownWork.apply(this, arguments); }
  function onePerSource() { return animeSourcesSection().onePerSource.apply(this, arguments); }
  function refreshSourceNames() { return animeSourcesSection().refreshSourceNames.apply(this, arguments); }
  function sameWork() { return animeSourcesSection().sameWork.apply(this, arguments); }
  function seasonOf() { return animeSourcesSection().seasonOf.apply(this, arguments); }
  function sourceName() { return animeSourcesSection().sourceName.apply(this, arguments); }
  function verifySource() { return animeSourcesSection().verifySource.apply(this, arguments); }
  function workScope() { return animeSourcesSection().workScope.apply(this, arguments); }
  const FOUND_TTL = 7 * 24 * 3600e3;
  // ‹2› anime/sources.js: declarations that were here moved with the section above
  const withSeasonHint = (m, copies) => m._sourceCopy ? copies
    : copies.map(c => (!String(c.sourceId).startsWith('addon|') || String(c.sourceId).startsWith('addon|cs3|')) && c.requestedSeason == null ? { ...c, seasonHint: seasonOf(m) } : c);
  // ‹3› anime/sources.js: declarations that were here moved with the section above

  /** يبحث عن الأنمي في كل المصادر العربية (محرك التطبيق): أول مصدر يطابق يكفي، والبقية تُضاف حين تصل. */
  async function locateWork(m, token = state.detailToken, signal = null) {
    if (!engine.available()) return null;
    const link = controller => {
      if (!signal) return;
      if (signal.aborted) controller.abort(signal.reason);
      else signal.addEventListener('abort', () => controller.abort(signal.reason), { once: true });
    };
    if (sameWork(m) && state.workController) link(state.workController);
    if (sameWork(m) && state.work) { state.workTrace?.record('memory_cache_reused'); return state.work; }
    // صفحة العمل وزر تشغيل الحلقة يصلان غالبًا قبل انتهاء البحث: يشتركان في طلب واحد.
    if (sameWork(m) && state.workPending) return state.workPending;
    state.workController?.abort();
    const controller = new AbortController();
    state.workController = controller;
    link(controller);
    state.work = null;
    state.workError = false;
    state.workFor = m.id;
    state.workScope = workScope(m);
    animeSourcesSection().human.clear();
    state.workTrace = beginDiscovery({ workId: m.id, title: m.title, format: m.format, entry: m._sourceCopy ? 'explicit_source' : 'general_card', sourceId: m._sourceCopy?.sourceId });
    const trace = state.workTrace;
    trace.record('discovery_started');
    const titles = [m.title, m.romaji, m.native, ...(m.synonyms ?? [])];
    // موسم لاحق باسم فرعي: المواقع ترقّمه؛ نضيف «الاسم الأصلي Season N» للمطابقة واسم الموسم الأول للبحث
    const aliases = m._sourceCopy ? Promise.resolve({ titles: [], queries: [] })
      : Promise.race([engine.seasonAliases(m, fetchAnimeDetail), new Promise(r => setTimeout(() => r({ titles: [], queries: [] }), 5000))]).catch(() => ({ titles: [], queries: [] }));
    const search = (onWork) => aliases.then(a => { if (a.titles.length) trace.record('season_aliases', a); return engine.findWorkStream([...titles, ...a.titles], onWork, { year: m.year ?? null, format: m.format ?? null, signal: controller.signal, diagnostic: trace, queries: a.queries }); });
    const generation = ++state.workGeneration;
    const current = () => token === state.detailToken && sameWork(m) && generation === state.workGeneration;
    const adopt = (work) => {
      if (controller.signal.aborted) return;
      if (!current()) return;
      const copies = [...(state.work?.copies ?? []), ...work.copies];
      state.work = { ...work, copies: onePerSource(copies) };
      if (!m._sourceCopy) keepWork(m.id, state.work);
      paintSources(m, 'found');
      for (const listener of workListeners) listener(m.id, state.work);
    };
    // ما يحتاجه سؤال مصدر واحد لاحقًا (بعد تحققه): الأسماء نفسها، والضم نفسه (anime/sources.js: askVerified)
    state.workSearch = { id: m.id, adopt, names: aliases.then((a) => ({ titles: [...titles, ...a.titles], queries: a.queries })) };
    if (m._sourceCopy) { trace.record('explicit_source_selected', { sourceId: m._sourceCopy.sourceId }); const work = { title: m.title, copies: [m._sourceCopy] }; adopt(work); return work; }
    const remembered = knownWork(m.id);
    if (remembered) {
      trace.record('disk_cache_reused', { sources: remembered.copies.map(c => c.sourceId) });
      state.work = remembered;
      paintSources(m, 'found');
      // تحديث صامت: مصدر جديد أو رابط تغيّر يدخل للفتحة القادمة بلا انتظار الآن
      void search(adopt).then((fresh) => fresh && adopt(fresh)).catch(error => trace.record('core_search_failed', { error }));
      void engine.withAddonCopies([], animeAddonIdentity(m)).then(copies => copies.length && adopt({ title: m.title, copies })).catch(error => trace.record('addon_search_failed', { error }));
      return remembered;
    }
    paintSources(m, 'loading');
    const pending = (async () => {
      try {
        let sourceError = null;
        // The first match only resolves (later growth comes through onWork): when the addons win the race below it
        // was never adopted, so CloudStream/Aniyomi copies were missing from a Torrentio-first sheet.
        const core = search(adopt).then(work => { if (work?.copies?.length) adopt(work); return work; }).catch(error => { trace.record('core_search_failed', { error }); sourceError = error; return null; });
        const addons = engine.withAddonCopies([], animeAddonIdentity(m)).then(copies => { trace.record('addon_copies', { sources: copies.map(c => c.sourceId) }); if (copies.length) adopt({ title: m.title, copies }); return copies; }).catch(error => { trace.record('addon_search_failed', { error }); throw error; });
        const work = await engine.firstAvailableCopies(core, addons);
        if (!work?.copies?.length && sourceError) throw sourceError;
        if (!current()) return null;
        if (work?.copies?.length) adopt(work);
        else paintSources(m, 'none');
        return work?.copies?.length ? state.work : null;
      } catch (error) {
        trace.record('discovery_failed', { error });
        if (current() && !controller.signal.aborted) { state.workError = true; paintSources(m, 'error'); }
        return null;
      } finally {
        if (state.workPending === pending) state.workPending = null;
      }
    })();
    state.workPending = pending;
    return pending;
  }

  /** المصادر سطرًا هادئًا واحدًا: نقطة حالة، ومن أين تشاهد. لا شرائح بإطارات. */
  const offDiagnostics = diagnosticsUi.subscribe(() => {
    const health = document.querySelector('.an-health');
    if (health) void renderSourcesHealth(health);
    const m = state.detail;
    if (m?.id != null) paintSources(m);
    else if (!diagnosticsUi.visible()) { const host = q('animeSources'); if (host) { host.hidden = true; host.replaceChildren(); } }
  });
  // ‹4› anime/sources.js: declarations that were here moved with the section above

  function paintSources(m, phase = state.work && sameWork(m) ? 'found' : engine.available() ? 'loading' : 'web') {
    const host = q('animeSources');
    if (!host) return;
    host.hidden = !diagnosticsUi.visible();
    if (!diagnosticsUi.visible()) { host.replaceChildren(); return; }
    host.dataset.state = phase;
    const dot = el('i', 'aw-dot');
    const text = el('span', 'aw-sources-text');
    host.replaceChildren(dot, text);
    if (diagnosticsUi.visible()) host.append(discoveryButton(m));
    if (phase === 'web') {
      text.textContent = 'التشغيل من المصادر العربية داخل تطبيق أندرويد';
      return;
    }
    if (phase === 'loading') {
      text.textContent = 'نبحث في المصادر العربية…';
      return;
    }
    if (phase !== 'found') {
      text.textContent = phase === 'error' ? 'تعذّر البحث في المصادر' : 'غير متوفر في المصادر العربية حاليًا';
      host.append(button('aw-link', 'ابحث مجددًا', () => {
        state.workFor = null;
        void locateWork(m);
      }));
      return;
    }
    const names = [...new Set(state.work.copies.map((c) => sourceLabel(c.sourceId, { names: animeSourcesSection().SOURCE_NAMES, title: c.title })))];
    const shown = names.slice(0, 3);
    text.append(document.createTextNode('متوفر في '));
    shown.forEach((name, i) => {
      if (i) text.append(document.createTextNode('، '));
      const b = el('bdi', null, name);
      text.append(b);
    });
    if (names.length > shown.length) text.append(document.createTextNode(` و${names.length - shown.length} غيرها`));
    text.title = names.join('، ');
  }
  // ‹5› anime/sources.js: declarations that were here moved with the section above
  void refreshSourceNames();

  // Moved to anime/playback.js (10 declarations; 12 stateful statements stay here in order). Created lazily.
  var animePlaybackSection$;
  function animePlaybackSection() {
    return (animePlaybackSection$ ??= createAnimePlayback({
      get readJson() { return readJson; },
      get writeJson() { return writeJson; },
      get deps() { return deps; },
      get state() { return state; },
      get currentUser() { return currentUser; },
      get account() { return account; },
      get readWatch() { return readWatch; },
      get recordWatch() { return recordWatch; },
      get repaintRows() { return repaintRows; },
    }));
  }
  function flushOutbox() { return animePlaybackSection().flushOutbox.apply(this, arguments); }
  function flushWatch() { return animePlaybackSection().flushWatch.apply(this, arguments); }
  function preferredCode() { return animePlaybackSection().preferredCode.apply(this, arguments); }
  function rememberCode() { return animePlaybackSection().rememberCode.apply(this, arguments); }
  function workingServer() { return animePlaybackSection().workingServer.apply(this, arguments); }
  // كل مستمع لأحداث المحرك يُفكّ في destroy: كان خمسة منها يبقى بعد تبديل الحساب ويمسك الأنمي والقشرة القديمين
  const onEngine = (event, handler) => animePlaybackSection().unlisten.push(engine.on(event, handler));
  onEngine('playback', (p) => {
    const cur = state.playing;
    if (!cur || (p.animeId ? String(p.animeId) !== String(cur.m.id) : p.session !== cur.session)) return;
    // An old native player must never credit playback to the account now signed in.
    if (cur.userId !== currentUser()) return;
    // ANX1: زمن التشغيل الفعلي لهذه الحلقة في الجلسة (قفزة لا تُعد)؛ الرفع لا يبدأ قبل 30 ث منه
    {
      const key = animePositionKey(cur.m.id, Number.isFinite(p.episode) && p.episode > 0 ? p.episode : cur.n);
      const last = positionClock.get(key);
      if (Number.isFinite(p.position) && last != null) positions.played(key, p.position - last);
      if (Number.isFinite(p.position)) positionClock.set(key, p.position);
    }
    if (!nativeFollowTime() && Number.isFinite(p.position)) {
      const now = Date.now();
      const d = animePlaybackSection().watchClock.pos === null ? 0 : p.position - animePlaybackSection().watchClock.pos;
      const elapsed = animePlaybackSection().watchClock.at === null ? 0 : Math.max(0, now - animePlaybackSection().watchClock.at);
      // قفزة المشغّل لا تُحتسب متابعة؛ السرعات >1× تُحسب بوقت الشخص الفعلي.
      if (d > 0 && d <= 15_000) animePlaybackSection().watchClock.acc += Math.min(d, elapsed + 1000);
      animePlaybackSection().watchClock.pos = p.position;
      animePlaybackSection().watchClock.at = now;
      if (animePlaybackSection().watchClock.acc >= 15_000) flushWatch();
    }
    if (p.final) {
      void flushFollowTime(deps.sync).catch(() => {});
      flushWatch({ final: true });
      animePlaybackSection().watchClock.pos = null;
      animePlaybackSection().watchClock.at = null;
    }
    const n = Number.isFinite(p.episode) && p.episode > 0 ? p.episode : cur.n;
    if (p.duration > 0) {
      // 80% تغطية فعلية (+ التخطي الرسمي للمقدمة والنهاية) = شوهدت، في حسابك (مرة واحدة)
      const watchedRatio = Number.isFinite(p.watchedRatio) ? p.watchedRatio : (nativeFollowTime() ? 0 : 0);
      recordWatch(cur.m, n, p.position, p.duration, cur.userId, watchedRatio);
      // الرقم وحده إلى حسابك: الجهاز الآخر يكمل من الدقيقة نفسها (ANX1)
      positions.record(`anime:${cur.m.id}`, animePositionKey(cur.m.id, n), p.position, p.duration, { final: Boolean(p.final), leaving: Boolean(p.leaving) });
      if (p.final) { positions.end(animePositionKey(cur.m.id, n)); positionClock.clear(); }
      account?.recordView(cur.m, n);
      if (watchedRatio >= 0.8) watchedHere({ ref: `anime:${cur.m.id}`, number: n });
      if (watchedRatio >= 0.8 && account) {
        if (!account.isSeen(cur.m.id, n)) account.markEpisode(cur.m, n, true);
        // «أنهى الحلقة N» من المشغّل وحده: تعليم العين يدويًّا لا يعلن شيئًا
        account.completeEpisode(cur.m, n);
      }
    }
    if (p.code) rememberCode(cur.m.id, p.code);
    cur.n = n;
    if (p.final) {
      // المشغّل أُغلق (التبديل بين الحلقات داخله ليس نهاية)
      state.playing = null;
      deps.setWatching?.(null);
      // المشغّل أُغلق: صفوف الحلقات وزر «تابع» يتحدّثان في مكانهما
      if (state.view?.id === cur.m.id && state.detail?.id === cur.m.id) repaintRows(state.detail);
    } else {
      deps.setWatching?.({ ref: `anime:${cur.m.id}`, title: cur.m.title, episode: n });
    }
  });
  // موسم آخر اختاره مضيف الغرفة من المشغّل الأصلي: غرفة الموسم الجديد تُفتح للجميع
  onEngine('togetherWork', (e) => { deps.together?.()?.switchWork?.(e?.code, e?.key, e?.label ?? '', e?.mode ?? 'sync'); });
  onEngine('episode', (e) => {
    const cur = state.playing;
    if (!cur || String(e.animeId) !== String(cur.m.id)) return;
    cur.session = e.session;
    cur.n = e.episode;
  });
  onEngine('server', (e) => {
    if (e?.animeId && e.code) {
      rememberCode(e.animeId, e.code);
      if (e.sourceId && e.server) {
        const working = readJson(animePlaybackSection().WORKING_SERVER_KEY, {});
        const route = { sourceId: e.sourceId, server: e.server, quality: e.quality ?? null };
        working[e.animeId] = route;
        working.lastWorking = route;
        writeJson(animePlaybackSection().WORKING_SERVER_KEY, working);
      }
    }
  });
  // ‹2› anime/playback.js: declarations that were here moved with the section above
  onEngine('outbox', () => void flushOutbox());
  // قياس «تعذّر» من المشغّل الأصلي (أنمي وسينما): محاولة الحلقة وكل سيرفر، عدّادات بلا هوية
  animePlaybackSection().unlisten.push(engine.on('playstat', (e) => {
    reportSource(e);
    // زمن البدء الحقيقي على هذا الجهاز يدخل ترشيح «الأفضل» القادم (server-sheet.js)
    learnStart(e);
  }));
  const onVisible = () => {
    if (document.visibilityState === 'visible') void flushOutbox();
  };
  document.addEventListener('visibilitychange', onVisible);
  animePlaybackSection().unlisten.push(() => document.removeEventListener('visibilitychange', onVisible));
  animePlaybackSection().unlisten.push(offDiagnostics, () => animeSourcesSection$?.releaseHuman());
  const firstFlush = setTimeout(() => void flushOutbox(), 2500);
  animePlaybackSection().unlisten.push(() => clearTimeout(firstFlush));

  /**
   * لمسة الحلقة: الورقة تفتح فورًا والسيرفرات تتجهّز خلفها واحدًا واحدًا.
   * الورقة نفسها في السينما (server-sheet.js): «الأفضل لك» فوق، ثم المباشر
   * فالتورنت بأسماء بشرية وجودة ولغة وصحة سرب. الأفضل يرجّح سيرفرك السابق
   * لهذا الأنمي دون أن يقفل عليه.
   */
  function playEpisode(m, n, { position = null, clip = null, hostPick = false, quiet = null } = {}) {
    // على الجهاز: الملف المحفوظ بالمشغّل نفسه، بلا ورقة سيرفرات ولا شبكة
    if (state.local?.ref === `anime:${m.id}`) {
      if (state.local.numbers.has(Number(n))) return void state.local.play(Number(n), { position });
      return toast('لم يتم تحميل هذه الحلقة');
    }
    if (isMovie(m)) n = 1;
    if (!engine.available()) {
      deps.openSheet((body) => {
        const head = el('div', 'an-sheet-head');
        const t = el('div', 'an-sheet-title', m.title);
        t.dir = 'auto';
        head.append(el('div', 'an-sheet-kicker', unitLabel(m, n)), t);
        const note = el('div', 'an-sheet-note');
        note.innerHTML = `${glyph('layers', { size: 22 })}<div><b>التشغيل داخل التطبيق</b><span>المصادر العربية والسيرفرات تعمل في تطبيق VANTARA على أندرويد.</span></div>`;
        body.append(head, note);
      });
      return;
    }
    const saved = epRecord(m, n);
    const startAt = clip?.startMs ?? position ?? (!saved.done ? saved.position : 0);
    const prefer = preferredCode(m.id);
    const previousServer = workingServer(m.id);
    const sheet = { session: null, routes: [], retryAt: 0, done: false, closed: false, launched: false, busy: false, work: null, touched: false };
    if (!quiet) state.sheetFor = { id: m.id, sheet }; // ورقة هذا العمل حيّة أو آخر حالة لها، لملخص التشخيص
    void refreshSourceNames();
    // Together: دخلت من بطاقة «مشاهدة معًا» (أو دعوت الحين) ← بلا اختيار: أول سيرفر جاهز عندك يشتغل على طول
    const hub = deps.together?.() ?? null;
    const togetherRef = `anime:${m.id}`;
    // الغرفة أولًا (قرار المالك 14 نوفمبر): في الجوال، داخل غرفة، لا تشغيل تلقائي ولا ورقة سيرفرات قبل الغرفة.
    // حين تبدأ جلسة التجهيز يُفتح المشغّل الأصلي على الغرفة بلا سيرفر (pick)، والكل يختار سيرفره منها.
    sheet.roomFirst = Boolean(hub?.matches(togetherRef, n)) && !quiet && !globalThis.VantaraDesktop && isNative();
    let paintQueued = false;
    let paintFrame = null;
    let off = [];
    const controller = new AbortController();
    const preparation = new AbortController();
    let cooldownTimer = null;
    let reconciliationTimer = null;
    let reconciliationBusy = false;
    const closeSession = session => { if (session) void Promise.resolve().then(() => engine.closeSession(session)).catch(() => {}); };
    const wait = (operation, signal = controller.signal, timeout = null) => new Promise((resolve, reject) => {
      const cleanup = () => { signal.removeEventListener('abort', aborted); clearTimeout(timer); };
      const aborted = () => { cleanup(); reject(signal.reason ?? new Error('تم إلغاء التجهيز')); };
      const timer = timeout == null ? null : setTimeout(() => { cleanup(); reject(new Error('انتهت مهلة تجهيز التشغيل')); }, timeout);
      if (signal.aborted) aborted();
      else signal.addEventListener('abort', aborted, { once: true });
      Promise.resolve(operation).then(value => { cleanup(); resolve(value); }, error => { cleanup(); reject(error); });
    });

    // صفحة كاملة لا ورقة: قرار قبل التشغيل فيه جودة ولغة وسيرفر.
    // quiet («اللحظة»، anime/quiet.js): الورقة نفسها بلا شاشة، فالاختيار والتسخين والمهل هي هي
    const { openSheet, closeSheet } = quiet ?? deps;
    openSheet((body) => {
      // The shell reuses this body across cinema/anime sheets. Preparation is
      // asynchronous, so a previous session must not identify the new sheet.
      delete body.dataset.vantaraPlaybackSession;
      // رأس الورقة (server-sheet.js): لقطة الحلقة بشعار العمل، ثم تقييمها وتاريخها ومدتها ووصفها من ani.zip
      const art = state.art?.id === m.id ? state.art : null;
      const shot = episodeStill(m, n, art, { full: true });
      const thumb = shot.still ? shot.src : null;
      const epTitle = episodeTitleOf(m, n, { mal: state.malTitles, art });
      const epArt = art?.episodes?.[String(n)] ?? null;
      const minutes = epArt?.runtime || m.duration;
      const media = {
        title: m.title,
        logo: art?.logo ?? null,
        backdrop: thumb ?? m.banner ?? m.poster,
        backdropFallbacks: thumb ? shot.fallbacks : [],
        backdropFallback: m.banner ?? m.poster ?? null,
        backdropPosition: thumb || m.banner ? null : 'center 25%',
        label: unitLabel(m, n),
        episodeTitle: epTitle,
        description: epArt?.overview ?? null,
        rating: epArt?.rating ? { value: epArt.rating } : null,
        date: epArt?.airDate ?? null,
        duration: minutes ? `${minutes} د` : null,
        resume: clip ? `اللقطة ${engine.clock(clip.startMs)}–${engine.clock(clip.endMs)}` : startAt > 5000 ? `تكمل من ${engine.clock(startAt)}` : null,
      };

      const extraFoot = [];
      // داخل أي غرفة: لا «شاهد مع أصدقائك» ثانية (كانت تنشئ غرفة جديدة وتخرجك من الأولى بصمت، TG18)
      if (hub && !hub.session) {
        const withFriends = button('an-pick-together', `${glyph('users', { size: 20 })}<span>شاهد مع أصدقائك</span>`, () => {
          hub.openInvite({
            kind: 'anime',
            key: `${togetherRef}#${n}`,
            label: `${m.title} — ${unitLabel(m, n)}`,
            seriesRef: togetherRef,
            title: m.title,
            cover: m.poster ?? m.posterSmall ?? null,
            // شاشة الغرفة: بنر الحلقة (أو بنر العمل) وعنوانها؛ الشعار يُكمَّل من ani.zip
            banner: thumb ?? m.banner ?? null,
            episodeTitle: epTitle ?? null,
            episode: n,
          }, {
            // ورقة الدعوة أغلقت ورقة السيرفرات: نعيد فتحها والغرفة نشطة، والمضيف يختار سيرفره منها بنفسه
            // (بالسيدرز والسرب كالعادة). التشغيل التلقائي لأول سيرفر جاهز للمدعوين فقط (قرار المالك 14 نوفمبر).
            onStarted: () => playEpisode(m, n, { hostPick: true }),
          });
        }, 'شاهد مع أصدقائك');
        extraFoot.push(withFriends);
      }
      const verifySlot = animeSourcesSection().human.mount();
      extraFoot.push(verifySlot.host);

      // انتهى التجهيز بلا أي سيرفر جاهز: الزر يعيد المحاولة بدل أن يبقى معطّلًا
      const exhausted = () => sheet.done && !sheet.routes.some(isValid);

      const playRoute = async (r, meta) => {
        if (sheet.closed || sheet.busy) return;
        sheet.touched = true;
        sheet.busy = true;
        paint();
        // من الضغطة نفسها: الحضور يبدأ مع pick لا بعده (كان كل انتظار يتلو الآخر قبل فتح المشغّل)
        const marks = { tapAt: meta?.tapAt ?? Date.now() };
        const presence = Promise.resolve().then(() => deps.playerPresence?.()).catch(() => null);
        try {
          const candidate = await wait(engine.pick(sheet.session, r.id), controller.signal, 15000);
          marks.pickedAt = Date.now();
          if (sheet.closed) return;
          if (!candidate) {
            toast('هذا السيرفر لم يعد متاحًا — جرّب غيره');
            return;
          }
          rememberCode(m.id, r.code);
          await launch(candidate, r.code, { marks, presence });
        } catch (e) {
          if (!sheet.closed || sheet.launched) toast(`تعذّر التشغيل: ${e?.message ?? e}`);
        } finally {
          sheet.busy = false;
          queuePaint();
        }
      };

      // بلا جاهز بعد: «شغّل أول سيرفر يجهز» ينتظره المحرك ويزن الموثوقية وسيرفرك السابق
      const playBest = async () => {
        if (sheet.closed || sheet.busy || !sheet.session) return;
        sheet.busy = true;
        paint();
        try {
          const out = await wait(engine.best(sheet.session, prefer), controller.signal, 15000);
          if (sheet.closed) return;
          if (!out?.candidate) {
            toast('لم يجهز أي سيرفر لهذه الحلقة الآن');
            return;
          }
          await launch(out.candidate, out.code);
        } catch (e) {
          if (!sheet.closed || sheet.launched) toast(`تعذّر التشغيل: ${e?.message ?? e}`);
        } finally {
          sheet.busy = false;
          queuePaint();
        }
      };

      // المقترح يُسخَّن، وحقائق المحرك عنه (حجم القطعة والسرب المقاس) تعود لدرجته
      const totalMs = Number(saved.duration) > 0 ? Number(saved.duration) : Number(m.duration) > 0 ? Number(m.duration) * 60000 : 0;
      const tops = engine.topWarmer((facts) => { sheet.facts = facts; queuePaint(); }, { at: engine.resumeFraction(startAt, totalMs) });
      off.push(() => tops.stop());
      // ما يحتاجه فتح المشغّل يُجهَّز الآن لا عند الضغطة: ربط IMDb (شبكة في أول مرة) والإضافات ووحدتا اللون
      try { engine.warmOpen?.(animeAddonIdentity(m, n)); } catch { /* تحسين لا شرط */ }
      const ui = createServerSheet(body, {
        el,
        kicker: unitLabel(m, n),
        title: m.title,
        media,
        extraFoot,
        diagnosticAction: () => discoveryButton(m),
        prefer,
        // المصادر العربية تترجم الحلقة على الصورة نفسها؛ المدبلج يُقال صراحة
        directLang: 'مترجم عربي',
        sourceName: (r) => sourceName(r.sourceId),
        sourceIcon: (r) => animeSourcesSection().SOURCE_ICONS[r.sourceId] ?? null,
        onBack: () => deps.closeSheet(),
        onPick: (r, meta) => playRoute(r, meta),
        onBest: () => playBest(),
        onTop: (r) => { if (sheet.session && !sheet.closed) tops.top(sheet.session, r.id); },
        onWarmRows: (ids) => { if (sheet.session && !sheet.closed) tops.rows(sheet.session, ids); },
        onHover: (r) => { if (sheet.session && !sheet.closed) tops.hover(sheet.session, r.id); },
        noSourcesTitle: 'أضف مصدرًا لتشاهد',
        ...(deps.addSource ? { onAddSource: () => { deps.closeSheet(); deps.addSource('anime'); } } : {}),
        // من داخل مصدر: سيرفراته وحده، و«جرّب البدائل» يفتح العمل نفسه (هوية AniList) بكل المصادر على الحلقة نفسها
        ...(m._sourceCopy ? { pinnedSource: { name: sourceName(m._sourceCopy.sourceId) || 'هذا المصدر', onAlternatives: m._officialIdentity && Number.isFinite(Number(m.id)) ? () => { deps.closeSheet(); const { _sourceCopy, _officialIdentity, ...plain } = m; void openAnime(plain, { episode: n, play: true }); } : null } } : {}),
        onRetry: () => {
          if (engine.retrySeconds(sheet.retryAt)) return;
          deps.closeSheet();
          playEpisode(m, n, { position });
        },
        onUnavailable: (r) => deps.toast(validity(r).reason ?? 'لم يُستخرج رابط فيديو من المشغّل', 5000),
      });
      void deps.playableSources?.('anime').then((count) => {
        if (count !== 0 || sheet.closed) return;
        sheet.noSources = true;
        paint();
      }, () => {});

      const statusLine = () => {
        // العدّ كما تعرضه الورقة: التورنت الواحد من عدة مزوّدين (Torrentio مرتين أو ثلاثًا) يُعدّ مرة
        const seen = new Set();
        const shown = sheet.routes.filter((r) => {
          const info = (r.type === 'torrent' || String(r.sourceId).startsWith('addon|')) ? describeRoute(r).info : null;
          const key = info?.filename ? `${info.filename}|${info.size ?? ''}` : null;
          if (!key) return true;
          if (seen.has(key)) return false;
          seen.add(key);
          return true;
        });
        const ready = shown.filter(isValid).length;
        const total = shown.length;
        if (sheet.prepareError) return { text: 'تعذّر تجهيز بعض السيرفرات — أعد المحاولة' };
        if (!sheet.session) {
          if (sheet.searchError) return { text: 'تعذّر البحث في المصادر — أعد المحاولة' };
          if (sheet.work === false) return { text: 'غير متوفر في المصادر العربية حاليًا' };
          return { text: m._sourceCopy ? `نجهّز سيرفرات ${sourceName(m._sourceCopy.sourceId) || 'هذا المصدر'}…` : 'نبحث في المصادر العربية والإضافات…', spin: true };
        }
        if (!sheet.done && ready) return { text: `${ready} ${ready === 1 ? 'سيرفر جاهز' : 'سيرفرات جاهزة'} من ${total} · البقية تصل`, spin: true };
        if (!sheet.done) return { text: 'نجهّز السيرفرات…', spin: true };
        return { text: ready ? `${ready} ${ready === 1 ? 'سيرفر جاهز' : 'سيرفرات جاهزة'}${total > ready ? ` من ${total}` : ''}` : 'لم يجهز أي سيرفر لهذه الحلقة الآن' };
      };

      // قياس من لمسة الحلقة (Debug فقط، محلي): أول سيرفر يظهر، وأول سيرفر صالح قابل للاختيار
      const tappedAt = Date.now();
      const timing = { first: false, ready: false };
      const measure = () => {
        if (!timing.first && sheet.routes.length) { timing.first = true; state.workTrace?.record('sheet_first_route', { ms: Date.now() - tappedAt, pinned: Boolean(m._sourceCopy), sourceId: sheet.routes[0].sourceId }); }
        const ready = !timing.ready && sheet.routes.find(isValid);
        if (ready) { timing.ready = true; state.workTrace?.record('sheet_first_valid_route', { ms: Date.now() - tappedAt, pinned: Boolean(m._sourceCopy), sourceId: ready.sourceId, server: ready.server }); }
      };
      const paint = () => {
        paintQueued = false;
        if (sheet.closed) return;
        measure();
        clearTimeout(cooldownTimer);
        const retryWait = exhausted() ? engine.retrySeconds(sheet.retryAt) : 0;
        if (retryWait) cooldownTimer = setTimeout(paint, 1000);
        ui.update({
          routes: sheet.routes,
          facts: sheet.facts,
          busy: sheet.busy,
          settled: sheet.done,
          missing: sheet.work === false,
          // لا مصدر مشاهدة في الحساب: «أضف مصدرًا» بدل «غير متوفر» (لا نلوم المصادر على غيابها)
          noSources: sheet.noSources === true && !sheet.routes.length,
          error: Boolean(sheet.searchError || sheet.prepareError),
          status: statusLine(),
          retry: exhausted() ? { wait: retryWait } : null,
        });
        quiet?.update({ sheet, top: ui.top(), prefer, launch });
      };
      const queuePaint = () => {
        if (sheet.closed || paintQueued) return;
        paintQueued = true;
        // Native player activities can pause WebView animation frames while
        // Android bridge callbacks and route snapshots continue to arrive.
        // Apply the data to the DOM even when requestAnimationFrame is
        // throttled; paint() itself ignores updates after the sheet closes.
        queueMicrotask(paint);
      };

      const onWork = (id, work) => {
        if (sheet.closed || sheet.expired || id !== m.id || (!quiet && !sameWork(m))) return;
        sheet.work = work;
        // مصدر في الجلسة لا يُضاف مرة ثانية بصفحة أخرى
        const fresh = work.copies.filter(c => !(sheet.copies ?? []).some(x => x.sourceId === c.sourceId));
        sheet.copies = onePerSource([...(sheet.copies ?? []), ...work.copies]);
        if (sheet.session && fresh.length) void engine.extend(sheet.session, withSeasonHint(m, fresh)).catch(() => {});
      };
      workListeners.add(onWork);
      off.push(() => workListeners.delete(onWork));
      paint();
      let preparationComplete = false;
      let lateDeadline = null;
      const stopDeadline = () => { if (preparationComplete && sheet.done) { clearTimeout(deadline); clearTimeout(lateDeadline); } };
      const fail = error => {
        state.workTrace?.record('preparation_failed', { error });
        if (sheet.closed || sheet.expired) return;
        sheet.expired = true;
        sheet.prepareError = error || true;
        sheet.done = true;
        sheet.busy = false;
        sheet.routes = sheet.routes.map(route => isChecking(route) ? { ...route, state: 'FAILED', reason: 'TIMEOUT' } : route);
        // A new attempt must not reuse a search that never completed.
        if (!sheet.work && sameWork(m) && state.workPending) {
          state.workGeneration++;
          state.workPending = null;
        }
        clearTimeout(deadline);
        clearTimeout(lateDeadline);
        clearTimeout(reconciliationTimer);
        preparation.abort(error);
        for (const unsubscribe of off) unsubscribe();
        off = [];
        paint();
      };
      // 45 ث لبدء الجلسة. بعد بدئها لا تُقتل سيرفرات ما زال المحرك يجهّزها (كانت تُعلَّم «تعذّر» عند 45 ث):
      // المحرك الأصلي يُنهي الجلسة وحده عند 90 ث، وهذا سقف أخير بعده.
      const deadline = setTimeout(() => {
        if (!sheet.session) return fail(new Error('انتهت مهلة تجهيز السيرفرات'));
        lateDeadline = setTimeout(() => fail(new Error('انتهت مهلة تجهيز السيرفرات')), SHEET_LATE_MS);
      }, 45000);
      const buffered = [];
      // Native extractors often complete after prepare() returns. A WebView
      // listener can attach after an early native event; a single routes()
      // snapshot is also racy. Reconcile the *same* bounded session while the
      // sheet is visible. Never resurrect an expired or closed session.
      const reconciliationEndsAt = Date.now() + 45_000 + SHEET_LATE_MS;
      const reconcileNativeRoutes = async () => {
        if (sheet.closed || sheet.expired || !sheet.session || reconciliationBusy) return;
        reconciliationBusy = true;
        const session = sheet.session;
        try {
          const snapshot = await engine.routes(session, { signal: preparation.signal });
          if (sheet.closed || sheet.expired || session !== sheet.session) return;
          for (const route of snapshot?.routes ?? []) {
            const previous = sheet.routes.find(row => row.id === route.id);
            // Late or cached RESOLVING snapshots must not downgrade a probed READY route.
            if (previous?.state === 'READY' && previous.probed === true && !(route.state === 'READY' && route.probed === true)) continue;
            sheet.routes = engine.upsertRoute(sheet.routes, route);
          }
          sheet.done = sheet.done || Boolean(snapshot?.done);
          queuePaint();
        } catch {
          // The absolute sheet deadline owns failures; a transient snapshot
          // failure never hides already delivered playable routes.
        } finally {
          reconciliationBusy = false;
          if (!sheet.closed && !sheet.expired && Date.now() < reconciliationEndsAt &&
              !(sheet.done && !sheet.routes.some(isChecking))) {
            reconciliationTimer = setTimeout(reconcileNativeRoutes, 1200);
          }
        }
      };
      const applyEvent = (type, event) => {
        if (sheet.closed || sheet.expired || event.session !== sheet.session) return;
        sheet.retryAt = Math.max(sheet.retryAt, Number(event.retryAt) || 0);
        if (type === 'route' && event.route) sheet.routes = engine.upsertRoute(sheet.routes, event.route);
        if (type === 'prepared') { sheet.done = true; stopDeadline(); }
      };
      const receiveEvent = (type, event) => {
        if (sheet.closed || sheet.expired) return;
        // The bridge may emit before its prepare reply identifies this session.
        if (!sheet.session || !preparationComplete) buffered.push({ type, event });
        if (sheet.session) { applyEvent(type, event); queuePaint(); }
      };
      off.push(engine.on('route', event => receiveEvent('route', event)), engine.on('prepared', event => receiveEvent('prepared', event)));
      void (async () => {
        try {
          // A fast tap can precede AniList aliases. Searching only the initial
          // display title can settle this sheet as missing before the romaji
          // match arrives. Share the in-flight detail request and sheet deadline.
          const detailLoad = state.detailLoad;
          const hasKnownCopies = m._sourceCopy || (sameWork(m) && state.work?.copies?.length) || knownWork(m.id);
          if (!hasKnownCopies && detailLoad?.id === m.id && detailLoad.token === state.detailToken) {
            let full;
            try { full = await wait(detailLoad.promise, preparation.signal); }
            catch (error) { if (preparation.signal.aborted) throw error; }
            if (sheet.closed || sheet.expired) return;
            if (full?.id === m.id) m = { ...m, ...full };
          }
          const work = quiet ? await wait(quiet.locate(m, preparation.signal), preparation.signal)
            : state.work && sameWork(m) ? state.work : await wait(locateWork(m, state.detailToken, preparation.signal), preparation.signal);
          if (sheet.closed || sheet.expired) return;
          if (!work) {
            sheet.searchError = sameWork(m) && state.workError;
            sheet.work = sheet.searchError ? null : false;
            sheet.done = true;
            preparationComplete = true;
            stopDeadline();
            paint();
            return;
          }
          sheet.work = work;
          const copies = previousServer?.sourceId
            ? [...work.copies].sort((a, b) => Number(b.sourceId === previousServer.sourceId) - Number(a.sourceId === previousServer.sourceId))
            : work.copies;
          engine.warmArt([state.view?.id === m.id ? state.view.heroSrc : null, artOf(m)?.fanart, artOf(m)?.logo]);
          const preparing = Promise.resolve(engine.prepare({ copies: withSeasonHint(m, copies), identity: animeAddonIdentity(m, n), pinned: Boolean(m._sourceCopy), episode: isMovie(m) ? -1 : n, preferredSourceId: previousServer?.sourceId, preferredServer: previousServer?.server, probe: true, signal: preparation.signal }));
          // A bridge that ignores cancellation can reply after close or deadline.
          void preparing.then(out => { if (sheet.closed || sheet.expired) closeSession(out?.session); }, () => {});
          const out = await wait(preparing, preparation.signal);
          if (sheet.closed || sheet.expired) return;
          if (!out?.session) throw new Error('لم تبدأ جلسة تجهيز السيرفرات');
          sheet.session = out.session;
          state.workTrace?.record('sheet_session_started', { ms: Date.now() - tappedAt, pinned: Boolean(m._sourceCopy), copies: (out.copies ?? copies).map(c => c.sourceId) });
          // Associate this visible server sheet with its actual native playback session.
          // The delivery QA must never count READY from another or previous sheet.
          body.dataset.vantaraPlaybackSession = out.session;
          sheet.copies = out.copies ?? copies;
          sheet.routes = out.routes ?? [];
          sheet.done = Boolean(out.done);
          sheet.retryAt = Math.max(sheet.retryAt, Number(out.retryAt) || 0);
          for (const { type, event } of buffered) applyEvent(type, event);
          if (sheet.roomFirst && !sheet.launched) { sheet.roomFirst = false; queueMicrotask(() => { if (!sheet.closed) void launch(null, null); }); }
          paint();
          if (sameWork(m) && state.work) onWork(m.id, state.work);
          const snap = await wait(engine.routes(out.session, { signal: preparation.signal }), preparation.signal);
          if (sheet.closed || sheet.expired) return;
          sheet.retryAt = Math.max(sheet.retryAt, Number(snap?.retryAt) || 0);
          for (const route of snap?.routes ?? []) sheet.routes = engine.upsertRoute(sheet.routes, route);
          sheet.done = sheet.done || Boolean(snap?.done);
          // Events newer than the snapshot win, including those emitted before prepare returned.
          for (const { type, event } of buffered) applyEvent(type, event);
          buffered.length = 0;
          preparationComplete = true;
          stopDeadline();
          queuePaint();
          reconciliationTimer = setTimeout(reconcileNativeRoutes, 1200);
        } catch (error) {
          fail(error);
        }
      })();

      return () => {
        if (sheet.closed) return;
        sheet.closed = true;
        if (body.dataset.vantaraPlaybackSession === sheet.session) delete body.dataset.vantaraPlaybackSession;
        clearTimeout(deadline);
        clearTimeout(lateDeadline);
        clearTimeout(cooldownTimer);
        clearTimeout(reconciliationTimer);
        if (paintFrame != null) globalThis.cancelAnimationFrame?.(paintFrame);
        controller.abort();
        preparation.abort();
        ui.destroy?.();
        verifySlot.release();
        for (const unsubscribe of off) unsubscribe();
        off = [];
        buffered.length = 0;
        if (!sheet.work && sameWork(m) && state.workPending) {
          state.workGeneration++;
          state.workPending = null;
        }
        if (!sheet.launched) closeSession(sheet.session);
      };
    }, { tone: 'anime', full: true });

    async function launch(candidate, code, { marks = null, presence: early = null, moment = null } = {}) {
      sheet.launched = true;
      const session = sheet.session;
      closeSheet();
      const watch = localWatch()[m.id]?.episodes ?? {};
      const resume = {};
      for (const [ep, e] of Object.entries(watch)) if (!e.done && e.position > 5000) resume[ep] = e.position;
      flushWatch({ final: true });
      animePlaybackSection().watchClock.pos = null;
      animePlaybackSection().watchClock.at = null;
      state.playing = { session, m, n, userId: currentUser() };
      deps.setWatching?.({ ref: `anime:${m.id}`, title: m.title, episode: n });
      const presence = await (early ?? deps.playerPresence?.());
      await engine.open({
        marks,
        session,
        candidate,
        prefer: code ?? prefer,
        title: m.title,
        animeId: String(m.id),
        country: m.country ?? null,
        subtitleIdentity: { ...animeAddonIdentity(m, n), externalIds: { ...animeAddonIdentity(m, n).externalIds, ...(sheet.copies?.find(c => c.identity?.externalIds?.kitsu)?.identity?.externalIds ?? {}) } },
        usageUserId: currentUser(),
        episode: n,
        total: isMovie(m) ? 1 : m.aired || m.episodes || 0,
        format: m.format ?? null,
        position: startAt,
        ...(clip ? { clipStart: clip.startMs, clipEnd: clip.endMs } : {}),
        ...(moment ?? {}),
        poster: m.poster ?? m.posterSmall ?? null,
        // شاشة التحميل في المشغّل: شعار العمل وخلفيته العريضة (الغلاف إن لم توجد)
        logo: artOf(m)?.logo ?? null,
        backdrop: (state.view?.id === m.id ? state.view.heroSrc : null) ?? artOf(m)?.fanart ?? null,
        friends: deps.momentTargets?.() ?? (deps.friends?.() ?? []).map((f) => ({ userId: f.userId, displayName: f.displayName })),
        copies: sheet.copies ?? sheet.work.copies,
        malId: m.idMal ?? null,
        resume,
        presenceEndpoint: presence?.endpoint ?? null,
        presenceAuthorization: presence?.authorization ?? null,
        presenceUserId: presence?.userId ?? null,
        presenceDeviceId: presence?.deviceId ?? null,
        presenceDeviceCredential: presence?.deviceCredential ?? null,
        ...(globalThis.VantaraDesktop && hub ? { roomHub:hub } : {}),
        // pick: دخل الغرفة بلا سيرفر، فالمشغّل يعرض «اختر سيرفر» بدل أن يختار الأفضل وحده
        ...(hub?.matches(togetherRef) ? { together: { ...hub.handOff(togetherRef), pick: candidate == null } } : {}),
      });
    }
  }

  /**
   * «اللحظة» (moment/moments.js): حلقة تُجهَّز بلا صفحة ولا ورقة. `onUpdate` يستلم حالة الورقة نفسها مع «الأفضل لك»
   * و`launch`. يرجع دالة الإيقاف: تغلق جلستها إن لم تنتقل إلى المشغّل.
   */
  function prepareMoment(w, n, clip, onUpdate) {
    const controller = new AbortController();
    const host = quietHost({
      onUpdate,
      locate: quietLocate({ engine, known: knownWork, keep: keepWork, onePerSource, identity: (x) => animeAddonIdentity(x), fetchDetail: fetchAnimeDetail, onGrow: (id, work) => { for (const listener of workListeners) listener(id, work); } }),
    });
    void (async () => {
      const detail = Promise.resolve().then(() => fetchAnimeDetail(w.id, { signal: controller.signal })).catch(() => null);
      // مصادره معروفة: التفاصيل تحسين (المدة لموضع التسخين) لا شرط
      const full = knownWork(w.id) ? await Promise.race([detail, new Promise((r) => setTimeout(() => r(null), 900))]) : await detail;
      if (controller.signal.aborted) return;
      playEpisode({ title: w.title, poster: w.cover ?? null, posterSmall: w.cover ?? null, ...(full ?? {}), id: w.id }, n, { clip, quiet: host });
    })();
    return () => { controller.abort(); host.closeSheet(); };
  }

  // ───────────── اكتشف وصفحات «الكل» (anime-discover.js) ─────────────

  const discover = createAnimeDiscover({
    q, el, button, image, genreAr, toast,
    posterCard: (m, opts) => posterCard(m, opts),
    openAnime: (m) => void openAnime(m),
    openSheet: deps.openSheet,
    closeSheet: deps.closeSheet,
    showPage: deps.showPage,
    openWorld: deps.openWorld,
    genres: ANIME_GENRES,
    trending: () => state.home?.trending ?? [],
  });
  // «اكتشف» الواحد: القشرة تأخذ ما يفتح تصنيفًا أو قائمة؛ وما لا تأخذه يبقى لصفحات القسم
  const openDiscover = (opts) => deps.openWorld?.('anime', opts) || discover.open(opts);
  const openCollection = (spec) => discover.openCollection(spec);
  const showDiscover = () => discover.show();

  // ───────────── مكتبتي: سجل المشاهدة + قائمتي ─────────────

  function openLibrary(tab) {
    state.libraryTab = tab;
    deps.showPage('library');
  }

  // Moved to anime/library.js (5 declarations; 11 stateful statements stay here in order). Created lazily.
  var animeLibrarySection$;
  function animeLibrarySection() {
    return (animeLibrarySection$ ??= createAnimeLibrary({
      get localWatch() { return localWatch; },
      get saveWatch() { return saveWatch; },
      get signedIn() { return signedIn; },
      get deps() { return deps; },
      get state() { return state; },
      get q() { return q; },
      refreshRow: () => animeHomeSection().refreshRow(),
      get watching() { return watching; },
      get renderLibrary() { return renderLibrary; },
      get toast() { return toast; },
      get el() { return el; },
      get button() { return button; },
      get verifySource() { return verifySource; },
      get HOME_KEY() { return HOME_KEY; },
      get STALE_MS() { return STALE_MS; },
      get today() { return today; },
    }));
  }
  function removeWatch() { return animeLibrarySection().removeWatch.apply(this, arguments); }
  function renderSourcesHealth() { return animeLibrarySection().renderSourcesHealth.apply(this, arguments); }
  function warmToday() { return animeLibrarySection().warmToday.apply(this, arguments); }

  /** ورقة ⋮ لبطاقة «آخر المشاهدات»: نفس أفعال صفحة العمل (المفضلة، القائمة) والحذف. */
  function openContinueMenu(w) {
    const m = { id: w.id, title: w.title, poster: w.poster, posterSmall: w.poster, banner: w.banner, color: w.color };
    const listName = signedIn() ? 'أتابعها' : 'قائمتي';
    openWatchMenu({
      openSheet: deps.openSheet,
      closeSheet: deps.closeSheet,
      el,
      title: w.title,
      tone: 'anime',
      items: watchMenuItems({ favorite: signedIn() ? Boolean(account.inCollection('favorite', w.id)) : null, list: { on: inList(w.id), name: listName } }),
      actions: {
        favorite: () => {
          const on = !account.inCollection('favorite', w.id);
          account.setCollection('favorite', m, on);
          toast(on ? `أُضيف إلى المفضلة: ${w.title}` : 'أُزيل من المفضلة');
        },
        list: () => {
          const on = toggleList(m);
          toast(on ? `أُضيف إلى ${listName}: ${w.title}` : `أُزيل من ${listName}`);
        },
        remove: () => (deps.forgetWork ? deps.forgetWork(`anime:${w.id}`) : removeWatch(w)),
      },
    });
  }

  /**
   * «آخر المشاهدات» في مكتبتي بهوية الأنمي: لقطة الحلقة نفسها عريضة بتوهّج لون العمل،
   * شارة الحلقة ووقتها، زر «تابع» زجاجي، شريط التقدّم مضيئًا، والبوستر يطلّ من الزاوية.
   * اللقطة من ani.zip (مخبّأة) تحلّ محل البنر متى وصلت؛ بلا لقطة يبقى البنر أو الغلاف.
   */
  const PLAY_TRI = artMark('play');
  function historyCard(w) {
    if (removedAnime(w)) return hideIfRemoved(el('div', 'an-hc'), w);
    const e = w.episodes?.[w.episode] ?? {};
    const ratio = e.duration ? Math.min(1, e.position / e.duration) : e.done ? 1 : 0;
    const c = asButton(el('div', `an-hc${e.done ? ' done' : ''}`), `تابع ${w.title} — ${unitLabel(w, w.episode)}`);
    c.dataset.ref = `anime:${w.id}`;
    cardWork(c, { ref: `anime:${w.id}`, work: { title: w.title, format: w.format, poster: w.poster, banner: w.banner, color: w.color } });
    tint(c, w.color);
    const stage = el('div', 'an-hc-stage');
    const wide = w.banner ?? w.poster ?? null;
    const still = image(wide, 'an-img an-hc-still', { position: w.banner ? 'center' : 'center 22%' });
    stage.append(still, el('span', 'an-hc-shade'));
    const chip = el('span', 'an-hc-chip');
    chip.append(el('small', null, isMovie(w) ? 'الفيلم' : 'الحلقة'));
    if (!isMovie(w)) chip.append(el('b', null, String(w.episode)));
    const play = el('span', 'an-hc-play');
    // التصميم المعتمد (docs/brand/library، 3 ديسمبر): مثلث التشغيل الأبيض بفراغ على شكله، على حافة اللقطة يمينًا
    // المثلث وحده ظاهر، وكلمة الحالة («تابع»، «التالية»، «أعد المشاهدة») لقارئ الشاشة
    play.innerHTML = PLAY_TRI;
    play.append(el('span', 'an-hc-sr', e.done ? isMovie(w) ? 'أعد المشاهدة' : 'التالية' : 'تابع'));
    const bar = el('span', 'an-hc-bar');
    const fill = el('i');
    fill.style.width = `${(ratio * 100).toFixed(1)}%`;
    bar.append(fill);
    stage.append(bar);

    const foot = el('div', 'an-hc-foot');
    const poster = el('span', 'an-hc-poster');
    // بلا غلاف (صف view.add بـcoverUrl null) أو غلاف لم يُحمَّل: أول حرف من الاسم، لا بلاطة فارغة فوق صورة
    // الحلقة (#323 U-15)
    const initial = () => { poster.classList.add('an-hc-poster--initial'); poster.replaceChildren(el('b', null, [...String(w.title ?? '').trim()][0]?.toUpperCase() ?? '؟')); };
    if (w.poster) {
      const cover = image(w.poster);
      const failed = cover.onerror;
      cover.onerror = () => { failed?.(); if (cover.classList.contains('failed')) initial(); };
      poster.append(cover);
    } else initial();
    const info = el('div', 'an-hc-info');
    const t = el('b', 'an-hc-title', w.title);
    t.dir = 'auto';
    const name = el('span', 'cw-name');
    name.append(t, moreButton(el, () => openContinueMenu(w), `خيارات ${w.title}`));
    const meta = el('span', 'an-hc-meta');
    // «الحلقة 7 • باقي 10 د» في سطر واحد واضح
    meta.append(chip, el('i', 'an-hc-dot'), el('span', e.done ? 'an-hc-left done' : 'an-hc-left', e.done ? 'شوهدت كاملة' : minutesLeft(e) ?? unitLabel(w, w.episode)));
    // وتحته الوقت كله سطرًا واحدًا بمحاذاة الاسم: متى، ثم كم شاهد. المجموع يصل من الخادم بعدها، فمكانه آخر السطر ولا يزيح شيئًا
    const time = el('span', 'an-hc-time');
    time.append(clockText(el('span', 'an-hc-when'), () => relativeAr(w.at)), el('span', 'an-hc-watched'));
    info.append(name, meta, time);
    // البوستر في زاوية النهاية: بداية شريط التقدّم (جهة البداية) تبقى ظاهرة
    foot.append(info, poster, play);
    c.append(stage, foot);
    c.onclick = () => void openAnime({ id: w.id, title: w.title, format: w.format, poster: w.poster, posterSmall: w.poster, banner: w.banner, color: w.color }, { episode: w.episode });

    // لقطة الحلقة نفسها حين تصل (لا وميض: تُبدَّل بعد أن تُحمَّل)
    void loadAnimeArt(w.id).then((art) => {
      const shot = episodeStill({}, w.episode, art);
      if (!shot.still || !c.isConnected) return;
      const pre = new Image();
      pre.onload = () => {
        pre.className = `${still.className} loaded`;
        pre.style.objectPosition = 'center';
        c.classList.add('has-still');
        swapImage(still, pre);
      };
      pre.src = shot.src;
    }).catch(() => {
      // فن الحلقة تحسين لا شرط: فشل جلبه يُبقي الغلاف، ولا يترك رفضًا غير معالج (كان يُسقط بناء الـCI بعد انتهاء الاختبار)
    });
    return c;
  }

  /** وقت المشاهدة من الخادم كما وصل آخر مرة: يُرسم مع البطاقة من أول إطار، لا بعدها فيزيح ما تحتها. */
  let watched = { owner: null, ms: new Map() };
  const paintWatched = (box) => {
    for (const row of box.querySelectorAll('.an-hc[data-ref]')) {
      const ms = watched.owner === currentUser() ? watched.ms.get(row.dataset.ref) : 0, text = ms >= 60000 ? `شاهدت ${insightDuration(ms)}` : '', node = row.querySelector('.an-hc-watched');
      if (node.textContent !== text) node.textContent = text;
    }
  };
  function renderLibrary() {
    const host = q('animeLibrary');
    if (!host) return;
    // التبويبات بأسمائها وترتيبها من library-model.js (واحدة للأقسام الثلاثة). «المصادر» ليست مجموعة
    // أعمال: صارت في الإعدادات ← الإعدادات المتقدمة ← «صحة مصادر الأنمي»
    const KEY = { all: 'all', following: 'list', recent: 'history', later: 'read_later', favorite: 'favorite', completed: 'completed' };
    if (state.libraryTab === 'sources' || !Object.values(KEY).includes(state.libraryTab)) state.libraryTab = 'list';
    const shelfOf = (k) => {
      if (!signedIn()) return k === 'list' || k === 'all' ? Object.values(readJson(LIST_KEY, {})).sort((a, b) => (b.at ?? 0) - (a.at ?? 0)) : [];
      if (k === 'all') {
        const seen = new Set();
        return ['library', 'read_later', 'favorite', 'completed'].flatMap((x) => account.shelf(x)).filter((m) => !seen.has(String(m.id)) && seen.add(String(m.id)));
      }
      return account.shelf(k === 'list' ? 'library' : k);
    };
    const itemsOf = (k) => (k === 'history' ? watching() : shelfOf(k));
    const kinds = LIBRARY_TABS.map((t) => [KEY[t.id], t]).filter(([k]) => signedIn() || ['all', 'list', 'history'].includes(k));
    const counts = new Map(kinds.map(([k]) => [k, itemsOf(k).length])), shown = itemsOf(state.libraryTab);
    // الرجوع إلى مكتبة لم يتغيّر فيها شيء يجدها كما تُركت: لا بطاقة تُبنى ولا غلاف يُطلب
    const says = [signedIn(), state.libraryTab, [...counts], shown.map((w) => [w.id, w.title, w.poster, w.banner, w.score, ...(state.libraryTab === 'history' ? [w.episode, w.episodes?.[w.episode], w.at] : [])])];
    paintSays(host, says, () => {
      const tabs = el('div', 'segmented library-tabs');
      tabs.setAttribute('role', 'tablist');
      for (const [k, t] of kinds) {
        const b = el('button', `library-tab${state.libraryTab === k ? ' active' : ''}`, t.label);
        b.type = 'button';
        b.setAttribute('role', 'tab');
        b.setAttribute('aria-selected', String(state.libraryTab === k));
        const n = counts.get(k);
        if (n) b.append(el('b', null, String(n)));
        b.onclick = () => {
          state.libraryTab = k;
          renderLibrary();
        };
        tabs.append(b);
      }
      const nodes = [tabs];
      if (state.libraryTab === 'history') {
        const items = shown;
        if (!items.length) nodes.push(emptyBox('clock', 'لا مشاهدات بعد', 'أول حلقة تشاهدها تظهر هنا بتقدّمها.'));
        else {
          nodes.push(
            // لمسة واحدة كانت تمسح السجل كله ومواضعه بلا رجعة (#323 U-04): تأكيد بنفس ورقة الخطر في التطبيق
            button('an-clear', 'مسح الكل', () => deps.openSheet((body) => {
              body.append(el('h3', null, 'تمسح سجل المشاهدة؟'), el('p', null, `ينمسح ${items.length === 1 ? 'عمل واحد' : `${items.length} أعمال`} من «آخر المشاهدات» ومواضع توقّفك فيها. لا يمكن استرجاعها.`));
              const actions = el('div', 'sheet-actions');
              const cancel = el('button', 'btn btn-secondary', 'لا، خلّه');
              cancel.type = 'button';
              cancel.onclick = () => deps.closeSheet();
              const go = el('button', 'btn btn-danger', 'امسح الكل');
              go.type = 'button';
              go.dataset.key = 'confirm-clear';
              go.onclick = () => {
                deps.closeSheet();
                saveWatch({});
                if (signedIn()) for (const w of items) deps.sync.enqueue('view.remove', { seriesRef: `anime:${w.id}` });
                renderLibrary();
                toast('مُسح سجل المشاهدة');
              };
              actions.append(cancel, go);
              body.append(actions);
            })),
          );
          const list = el('div', 'an-hc-list');
          list.dataset.history = '';
          list.append(...items.map(historyCard));
          nodes.push(list);
        }
      } else {
        // رفوف الحساب (تظهر في ملفك ولأصدقائك)، أو قائمة الجهاز لمن لم يسجّل
        const kind = state.libraryTab;
        const id = Object.entries(KEY).find(([, v]) => v === kind)?.[0] ?? 'following';
        const [title, hint] = EMPTY_COPY[id];
        const icon = { all: 'library', following: 'library', later: 'clock', favorite: 'heart', completed: 'check' }[id] ?? 'library';
        const items = shown;
        if (!items.length) {
          const box = emptyBox(icon, title, hint);
          box.append(button('an-btn an-btn--primary', 'اكتشف أنمي', () => openDiscover({})));
          nodes.push(box);
        } else {
          const grid = el('div', 'an-grid');
          grid.append(...items.map((m) => posterCard(m)));
          nodes.push(el('p', 'an-count', `${items.length} ${items.length === 1 ? 'عمل' : 'أعمال'}`), grid);
        }
      }
      host.replaceChildren(...nodes);
      paintWatched(host);
      stripIn([...host.querySelectorAll('.an-hc, .an-card')].slice(0, 10));
    });
    const historyOwner = currentUser();
    if (state.libraryTab === 'history' && signedIn()) void deps.sync.insights(historyOwner).then((data) => {
      if (!host.isConnected || state.libraryTab !== 'history' || currentUser() !== historyOwner || !data?.content) return;
      const next = new Map(data.content.map((item) => [item.seriesRef, item.activeMs]));
      const news = watched.owner !== historyOwner || next.size !== watched.ms.size || [...next].some(([ref, ms]) => watched.ms.get(ref) !== ms);
      watched = { owner: historyOwner, ms: next };
      if (news) weave(host, () => paintWatched(host));
    });
  }
  /** «صحة مصادر الأنمي» من الإعدادات: الشاشة نفسها التي كانت تبويبًا في المكتبة، في ورقة. */
  function openSourcesHealth() {
    deps.openSheet((body) => {
      body.append(el('h3', null, 'صحة مصادر الأنمي'));
      const box = el('div', 'an-health');
      box.append(el('p', 'an-note', 'نقرأ صحة المصادر…'));
      body.append(box);
      void renderSourcesHealth(box);
    }, { tone: 'anime' });
  }
  // ‹2› anime/library.js: declarations that were here moved with the section above

  // تقدّم الحلب يحدّث شاشة الصحة إن كانت مفتوحة
  onEngine('catalog', () => {
    const box = document.querySelector('.an-health');
    if (box?.isConnected) void renderSourcesHealth(box);
  });

  function emptyBox(icon, title, text) {
    const box = el('div', 'an-empty');
    box.innerHTML = `<div class="an-empty-icon">${glyph(icon, { size: 30 })}</div><h3>${title}</h3><p>${text}</p>`;
    return box;
  }

  function shareCurrent() {
    const m = state.detail;
    if (!m) return;
    // داخل الحساب: ترشيح في المجلس لصديق أو للجميع (نفس ورقة المانجا)
    if (deps.share) {
      deps.share({ ref: `anime:${m.id}`, title: m.title, cover: m.poster ?? m.posterSmall ?? null });
      return;
    }
    const url = `https://anilist.co/anime/${m.id}`;
    if (navigator.share) void navigator.share({ title: m.title, url }).catch(() => {});
    else void navigator.clipboard?.writeText(url).then(() => toast('نُسخ الرابط'));
  }
  // ‹3› anime/library.js: declarations that were here moved with the section above
  if (deps.warmToday) {
    const idle = globalThis.requestIdleCallback ? (f) => globalThis.requestIdleCallback(f, { timeout: 5000 }) : (f) => setTimeout(f, 2000);
    idle(() => void warmToday());
  }

  const destroy = () => { for (const off of animePlaybackSection().unlisten.splice(0)) { try { void off?.(); } catch { /* مصدر مغلق */ } } animeHomeSection$?.stopAddonRows(); discover.destroy(); };
  /** ترتيب «رئيسيتي» تغيّر: الرئيسية المرسومة تُبنى من بياناتها نفسها. */
  function refreshHome() { if (state.home) renderHome(state.home); }
  /** عادت رئيسيته إلى الشاشة (رجوع من صفحة أو من المشغّل). */
  function back() { if (!state.home) return; animeHomeSection().refreshHome(state.home); void loadHome(); }
  /** العمل المفتوح لمن يكتب على صفحته من خارجها (extras/): معرّفه في MAL، وما لم يُشاهد من حلقاته المعروضة. */
  const openNow = () => {
    const m = state.detail;
    if (!m || isMovie(m)) return null;
    return { idMal: m.idMal ?? null, left: () => { const seen = seenCountOf(m); return { unseen: Math.max(0, episodeCount(m) - seen), minutes: m.duration ?? null, started: seen > 0 }; } };
  };
  /** عاد إلى صفحة عمل غادرها وهي تُجلب. */
  const returned = () => { const fill = state.whenBack; state.whenBack = null; fill?.(); };
  return { show, back, returned, loadHome, refreshHome, refreshRow: () => animeHomeSection().refreshRow(), homeData: () => state.home, watchOf: (id) => localWatch()[id] ?? null, forget: (id) => removeWatch({ id }), openNow, openAnime, play: playEpisode, prepareMoment, showDiscover, renderLibrary, openDiscover, openCollection, shareCurrent, openSourcesHealth, sourcesAvailable: () => engine.available(), leaveDetail: () => {state.view?.episodeControls?.suspend();}, watchRecovery: animePlaybackSection().watchRecovery, destroy };
}
