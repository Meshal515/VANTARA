// Extracted from shell.js (mountV35) by tools/agent/module-split.mjs factory.
// Closure inputs: stable = destructured once; live = read through ctx getters so reassignments stay visible.
import { glyph } from '../icons.js';
import { countLabel } from '../plural.js';
import { duration as insightDuration } from '../insights.js';
import { EMPTY_COPY, LIBRARY_TABS } from '../library-model.js';
import { GENRES_AR as CINEMA_GENRES_AR } from '../../lib/cinema-meta.js';
import { weave } from '../motion-system.js';
import { paintSays } from '../arrival.js';

export function createLibrary(ctx) {
  const { AR_GENRE, GENRES, applySection, el, emptyState, libraryCards, libraryEntry, libraryWorks, mountImage, navTo, openAnimeRef, openCinemaRef, openWork, removeView, renderGrid, sync, timeAgo, titleOf, uniqueById, viewRows, workFromRef } = ctx;
  // live: currentPage, genreArtUsed, genrePins, me, q, root, state, unifiedData, unifiedDiscover, unifiedLibrary, unifiedReturn, unifiedSearch, unifiedView, writeSection

  // ───────────────────────── المكتبة ─────────────────────────

  // ── «آخر المشاهدات»: قائمة لا شبكة — الغلاف، الاسم، آخر فصل ومتى، وحذف ──
  let historyInsights = null;

  let historyInsightsAt = 0;

  let historyInsightsOwner = null;

  function viewedLabel(at) {
    const days = Math.floor((Date.now() - at) / 86_400_000);
    if (days < 7) return timeAgo(at).replace(/^الآن$/, 'منذ أقل من دقيقة');
    return new Date(at).toLocaleDateString('ar', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', numberingSystem: 'latn' }).replace('، ', ' - ');
  }

  /** ما يُكتب على الصف، وهو نفسه ما يقرر إعادة رسمه: كان الشرط يحسب الدقائق والمعروض «اليوم». */
  const dayOf = (at) => { const start = new Date().setHours(0, 0, 0, 0); return at >= start ? 'اليوم' : at >= start - 86_400_000 ? 'أمس' : viewedLabel(at); };

  /**
   * @param {HTMLElement} target
   * @param {{ userId?: string, own?: boolean, limit?: number, profile?: boolean }} [opts]
   */
  function renderHistoryList(target, { userId = ctx.me(), own = userId === ctx.me(), limit = Infinity, profile = false } = {}) {
    if (historyInsightsOwner !== ctx.me()) { historyInsights = null; historyInsightsOwner = ctx.me(); }
    const rows = viewRows(userId);
    if (!rows.length) {
      emptyState(target, {
        icon: 'history',
        title: own ? 'لم تقرأ شيئًا بعد' : 'لا مشاهدات',
        text: own ? 'يظهر العمل هنا بعد قراءة 20% من فصل أو تعليم فصل كمقروء.' : 'حين يقرأ فصلًا يظهر هنا.',
      });
      return;
    }
    const list = el('div', 'rv-list');
    for (const v of rows.slice(0, limit)) {
      const at = v.viewed_at ?? Date.now();
      const d = dayOf(at);
      const work = workFromRef(v.series_ref, v.series_title, v.cover_url);
      const item = el('div', 'rv-row');
      const open = el('button', 'rv-open');
      open.type = 'button';
      const cover = el('span', 'rv-cover');
      void mountImage(cover, work);
      const copy = el('span', 'rv-copy');
      copy.append(el('bdi', 'rv-title', titleOf(work)));
      const meta = el('span', 'rv-meta');
      if (v.chapter_label || v.chapter_number != null) {
        const ch = el('span', 'rv-chapter');
        ch.innerHTML = glyph('book', { size: 17 });
        ch.append(el('bdi', null, v.chapter_label || `الفصل ${v.chapter_number}`));
        meta.append(ch);
      }
      if (own) {
        const spent = el('span', 'rv-duration');
        spent.dataset.ref = v.series_ref;
        meta.append(spent);
      }
      const when = el('time', 'rv-time', d);
      when.innerHTML = glyph('calendar', { size: 16 });
      when.append(document.createTextNode(d));
      meta.append(when);
      if (profile) {
        when.replaceChildren(document.createTextNode(d));
        meta.removeChild(when);
        copy.append(meta, when);
      } else {
        // سطران: الفصل بارزًا، ثم المدة وآخر مرة بهدوء
        const ch = meta.querySelector('.rv-chapter');
        if (ch) copy.append(ch);
        copy.append(meta);
      }
      open.append(cover, copy);
      open.onclick = () => void openWork(work);
      item.append(open);
      if (own) {
        const del = el('button', 'rv-del');
        del.type = 'button';
        del.innerHTML = glyph('trash', { size: 22 });
        del.setAttribute('aria-label', `احذف ${titleOf(work)} من آخر المشاهدات`);
        del.onclick = () => {
          item.classList.add('rv-row--gone');
          setTimeout(() => removeView(v.series_ref), 180);
        };
        item.append(del);
      }
      list.append(item);
    }
    // المدة كما وصلت آخر مرة مع الصف من أول إطار، لا بعده فتزيح ما بجانبها
    if (own) paintTimes(list);
    target.replaceChildren(list);
    if (own) refreshTimes(target, userId);
  }
  function paintTimes(box) {
    const byRef = new Map((historyInsights?.content ?? []).map((x) => [x.seriesRef, x.activeMs]));
    for (const span of box.querySelectorAll('.rv-duration')) {
      const ms = byRef.get(span.dataset.ref), text = ms > 0 ? insightDuration(ms) : '';
      if (span.textContent === text) continue;
      span.innerHTML = text && glyph('hourglass', { size: 16 });
      span.append(document.createTextNode(text));
    }
  }
  function refreshTimes(target, userId = ctx.me()) {
    if (historyInsights && Date.now() - historyInsightsAt < 60000) return;
    void sync.insights(userId).then((data) => {
      if (ctx.me() !== userId || !data?.content) return;
      const same = JSON.stringify(data.content.map((x) => [x.seriesRef, x.activeMs])) === JSON.stringify((historyInsights?.content ?? []).map((x) => [x.seriesRef, x.activeMs]));
      historyInsights = data;
      historyInsightsAt = Date.now();
      if (!same && target.isConnected) weave(target, () => paintTimes(target));
    });
  }

  // ‹2› stateful statements in between stay in shell.js
  function renderUnifiedLibrary() {
    ctx.unifiedLibrary.render(ctx.q('unifiedLibrary'));
  }

  const unifiedCard = (it, group) => group === 'manga'
      ? { title: titleOf(it), cover: it.coverImage?.large ?? null, sub: (it.genres ?? []).slice(0, 2).map((g) => AR_GENRE[g] ?? g).join('، ') }
      : group === 'anime'
        ? { title: it.title, cover: it.posterSmall ?? it.poster ?? null, sub: [it.year, it.score ? it.score.toFixed(1) : null].filter(Boolean).join(' · ') }
        : { title: it.title, cover: it.poster ?? null, sub: [it.type === 'series' ? 'مسلسل' : 'فيلم', it.year].filter(Boolean).join(' · ') };

  function mixedTrending(filter = 'all') {
    const pools = [
      ['anime', ctx.unifiedData.anime?.trending ?? []],
      ['manga', uniqueById([...(ctx.state.home.trending ?? []), ...(ctx.state.home.popular ?? [])])],
      ['cinema', ctx.unifiedData.cinema?.series ?? []],
      ['cinema', ctx.unifiedData.cinema?.movie ?? []],
    ].filter(([g]) => filter === 'all' || g === filter);
    const out = [];
    for (let i = 0; i < 12; i++) for (const [group, list] of pools) if (list[i]) out.push({ item: list[i], group });
    return out;
  }

  // ‹3› stateful statements in between stay in shell.js
  const unifiedSurfaces = () => ({ discover: ctx.unifiedDiscover, view: ctx.unifiedView, search: ctx.unifiedSearch });

  function resumeRejectedUnifiedOrigin() {
    if (!ctx.unifiedReturn) return;
    unifiedSurfaces()[ctx.unifiedReturn.kind]?.resume?.();
    ctx.unifiedReturn = null;
  }

  /** Keep subpage DOM + its scroll when entering a work, instead of revealing Home beneath it. */
  function suspendUnifiedOrigin() {
    if (ctx.root.dataset.content !== 'unified' || ctx.unifiedReturn) return false;
    const page = ctx.currentPage();
    for (const kind of ['discover', 'view', 'search']) {
      if (!unifiedSurfaces()[kind]?.suspend?.()) continue;
      ctx.unifiedReturn = { kind, page };
      return true;
    }
    return false;
  }

  function openUnifiedResult(it, group) {
    suspendUnifiedOrigin();
    if (group === 'anime') return openAnimeRef(`anime:${it.id}`, { title: it.title, cover: it.posterSmall ?? it.poster });
    if (group === 'cinema') return openCinemaRef(`cinema:${it.id}`, { title: it.title, cover: it.poster, type: it.type ?? null });
    if (ctx.root.dataset.section !== 'manga') { ctx.writeSection('manga'); applySection('manga'); }
    void openWork(it);
  }

  // «اكتشف» الموحد: تصنيفات كل نوع بفلتره الحقيقي، والرائج المنوّع (unified-discover.js)
  const ANIME_GENRES = ['Action', 'Adventure', 'Comedy', 'Drama', 'Fantasy', 'Romance', 'Mystery', 'Horror', 'Psychological', 'Sci-Fi', 'Supernatural', 'Thriller', 'Sports', 'Slice of Life', 'Mecha', 'Music'];

  const CINEMA_GENRES = ['Action', 'Drama', 'Thriller', 'Comedy', 'Crime', 'Sci-Fi', 'Horror', 'Romance', 'Adventure', 'Mystery', 'Fantasy', 'Animation', 'War', 'History', 'Documentary', 'Family'];

  const genreLabel = (en) => AR_GENRE[en] ?? CINEMA_GENRES_AR[en] ?? GENRES.find((g) => g.en === en)?.ar ?? en;


  /** صورة كل تصنيف من عمل فيه، ولا تتكرر صورة في بلاطتين (عمل مشهور يحمل تصنيفات كثيرة). */
  function genreCover(type, en, used = new Set()) {
    const pools = type === 'anime' ? [ctx.unifiedData.anime?.trending, ctx.unifiedData.anime?.season, ctx.unifiedData.anime?.popular]
      : type === 'cinema' ? [ctx.unifiedData.cinema?.movie, ctx.unifiedData.cinema?.series]
        : [ctx.state.home.trending, ctx.state.home.popular];
    for (const list of pools) for (const x of list ?? []) {
      if (!(x.genres ?? []).includes(en)) continue;
      const src = type === 'manga' ? (x.wideBanner ?? null) : (x.background ?? x.backdrop ?? x.banner ?? null);
      if (src && !used.has(src) && !ctx.genreArtUsed.has(src)) { used.add(src); ctx.genreArtUsed.add(src); return src; }
    }
    return null;
  }

  // صورة عريضة لكل تصنيف من نوعه (كما في «حسب النوع» بالسينما)، مرة لكل تصنيف، وبلا تكرار صورة بين بلاطتين
  const genreArtCache = new Map();

  /**
   * صورة التصنيف تُثبَّت أول مرة تُعرف، وتُحفظ على الجهاز، ولا تتغيّر بعدها (خلل «تتبدّل وتجي»: كان كل رسم
   * يستبعد ما اختاره الرسم السابق عبر genreArtUsed فتأخذ البلاطة صورة أخرى أو لا شيء). تصنيف بلا صورة تُجلب له مرة.
   */
  const GENRE_PIN_KEY = 'vantara.unified.genre-art.v1';

  // ‹4› stateful statements in between stay in shell.js
  const pinGenre = (key, src) => {
    if (ctx.genrePins.has(key)) return ctx.genrePins.get(key);
    if (!src) return null;
    ctx.genrePins.set(key, src);
    ctx.genreArtUsed.add(src);
    try { localStorage.setItem(GENRE_PIN_KEY, JSON.stringify(Object.fromEntries(ctx.genrePins))); } catch { /* تفضيل قابل للتوليد */ }
    return src;
  };

  // ‹5› stateful statements in between stay in shell.js
  function renderLibrary() {
    // الأسماء والترتيب من library-model.js (واحدة للأقسام الثلاثة)؛ المفاتيح القديمة للمانجا باقية
    const KEY = { all: 'all', following: 'reading', recent: 'history', later: 'later', favorite: 'favorite', completed: 'completed' };
    const filter = ctx.state.libraryFilter, history = filter === 'history';
    const cards = libraryCards(), views = viewRows();
    const tabs = LIBRARY_TABS.map((t) => [KEY[t.id], t.label]).map(([k, l]) => [k, l, k === 'history' ? views.length : libraryWorks(k, cards).length]);
    const items = history ? views : libraryWorks(filter, cards), sort = ctx.q('librarySort')?.value || 'added';
    if (!history) {
      if (sort === 'title') items.sort((a, b) => titleOf(a).localeCompare(titleOf(b), 'ar'));
      else {
        const added = new Map(items.map((w) => [w, libraryEntry(w.id)?.addedAt || 0]));
        items.sort((a, b) => added.get(b) - added.get(a));
      }
    }
    const grid = ctx.q('libraryGrid');
    // الرجوع إلى مكتبة لم يتغيّر فيها شيء يجدها كما تُركت: لا بطاقة تُبنى ولا غلاف يُطلب
    const says = [ctx.me(), tabs, filter, sort, items.map((x) => (history ? [x.series_ref, x.series_title, x.cover_url, x.chapter_label, x.chapter_number, dayOf(x.viewed_at ?? Date.now())] : [x.id, titleOf(x), x.coverImage?.large, x._viewLabel, x._latestChapter?.chapterNumber, x._updateAt]))];
    const drawn = paintSays(grid.parentElement, says, () => {
      ctx.q('libraryTabs').replaceChildren(...tabs.map(([k, l, n]) => {
        const b = el('button', `library-tab${k === filter ? ' active' : ''}`, l);
        b.type = 'button';
        b.setAttribute('role', 'tab');
        b.setAttribute('aria-selected', String(k === filter));
        if (n) b.append(el('b', null, String(n)));
        b.onclick = () => {
          ctx.state.libraryFilter = k;
          renderLibrary();
        };
        return b;
      }));
      grid.classList.toggle('grid', !history);
      ctx.q('libraryToolbar').hidden = history || items.length < 2;
      if (history) return void renderHistoryList(grid);
      ctx.q('libraryCount').textContent = countLabel(items.length, 'work');
      if (items.length) return void renderGrid(grid, items);
      const copy = EMPTY_COPY[{ reading: 'following' }[filter] ?? filter] ?? EMPTY_COPY.all;
      emptyState(grid, {
        icon: { favorite: 'heart', later: 'clock' }[filter] ?? 'library',
        title: copy[0],
        text: copy[1],
        action: filter === 'all' ? { label: 'اكتشف أعمالًا', icon: 'compass', run: () => navTo('discover') } : undefined,
      });
    });
    if (history && !drawn) refreshTimes(grid);
  }

  return { ANIME_GENRES, CINEMA_GENRES, GENRE_PIN_KEY, genreArtCache, genreCover, genreLabel, mixedTrending, openUnifiedResult, pinGenre, renderHistoryList, renderLibrary, renderUnifiedLibrary, resumeRejectedUnifiedOrigin, suspendUnifiedOrigin, unifiedCard, unifiedSurfaces };
}
