/**
 * وصل «اكتشف» الواحد بالقشرة: من أين يفتح العمل، وما تعرفه عن مكتبتك، وآخر التحديثات التي عند هذا الجهاز.
 * الصفحات القديمة الثلاث باقية بكودها حتى يعتمد المالك: `vantara.discover.legacy = 1` يعيدها للمقارنة.
 */
import { getAddonRuntime } from '../../addons/runtime.js';
import { fromAnilist, imdbScene, mangaWork, savedFeed, seasonNow } from '../../lib/discover-feed.js';
import { forgetMissing, probe } from '../../lib/reach.js';
import { onSourcesChanged } from '../../lib/extension-engine.js';
import { _inflightCovers } from '../covers.js';
import { aliasMap } from '../../lib/manga-alias-store.js';
import { recentStore } from '../../lib/recent-searches.js';
import { anilistIdOf } from '../../lib/addon-anime.js';
import { libraryShelves } from '../library-model.js';
import { createNewsPage } from '../discover/news.js';
import { createEnglishShell } from './english.js';
import { createSearchPage } from '../discover/search.js';
import { createDiscoverWorld } from '../discover/world.js';
import { glyph } from '../icons.js';
import { haptic } from '../dock.js';
import { arabicEditionOf, available, browseLive, confirmSameWork, isAdult } from '../works.js';

/** المرجع بلا موسم: «cinema:tt1:2» و«cinema:tt1» عمل واحد هنا. */
export const baseRef = (ref) => { const [kind, id] = String(ref ?? '').split(':'); return kind === 'cinema' ? `cinema:${id}` : String(ref ?? ''); };
export const kindOfRef = (ref) => (/^anime:\d+$/.test(ref) ? 'anime' : /^cinema:tt\d+/.test(ref) ? 'cinema' : /^ext:/.test(ref) ? 'manga' : null);

/**
 * ما لمسته الآن يظهر من اللمسة، ثم صف الحساب هو المرجع من لحظة وصوله. كانت اللمسة تغلبه حتى يُقفل التطبيق، فيبقى ✓ على
 * عمل أُزيل بعدها من صفحته أو من جهاز آخر.
 */
export function askedMarks() {
  const asked = new Map();
  return {
    set: (ref, on) => asked.set(ref, on),
    shows(ref, real) {
      if (asked.get(ref) === real) asked.delete(ref);
      return asked.has(ref) ? asked.get(ref) : real;
    },
  };
}

export function createDiscoverShell(ctx) {
  try { if (localStorage.getItem('vantara.discover.legacy') === '1') return null; } catch { /* */ }
  const { el, q, root, sync, showPage, currentPage, openSheet, closeSheet } = ctx;
  root.dataset.discover = 'world';
  const rows = (table) => sync.rows(table, (r) => r.user_id === ctx.me() && !r.removed);

  async function openAddonItem(x) {
    const id = await anilistIdOf(x.addonWork);
    if (!id) return void ctx.toast('لم نجد صفحة هذا العمل. جرّب البحث باسمه.');
    return ctx.openAnimeRef(`anime:${id}`, { title: x.title, cover: x.cover });
  }
  function openItem(x) {
    if (x.addonWork) return void openAddonItem(x);
    if (x.kind === 'anime') return ctx.openAnimeRef(x.ref, { title: x.title, cover: x.small ?? x.cover });
    if (x.kind === 'cinema') return ctx.openCinemaRef(x.ref, { title: x.title, cover: x.cover, type: x.type ?? null });
    if (root.dataset.section !== 'manga') { ctx.writeSection('manga'); ctx.applySection('manga'); }
    return void ctx.openWork(x.work ?? mangaWork(x));
  }
  const entry = (x) => rows('library').find((r) => { const ref = baseRef(r.series_ref); return ref === x.ref || (x.work && ref === String(x.work.id)); }) ?? null;
  function toggleList(x) {
    const had = entry(x);
    if (had) sync.enqueue('library.remove', { seriesRef: had.series_ref });
    else sync.enqueue('library.add', { seriesRef: x.ref, seriesTitle: x.title, coverUrl: x.small ?? x.cover, sourceId: null });
    pending.set(x.ref, !had);
    haptic();
    ctx.toast(had ? 'أزيل من مكتبتك' : 'أضيف إلى مكتبتك');
  }
  // الحالة تظهر من اللمسة نفسها، ثم صف الحساب هو المرجع حين يصل
  const pending = askedMarks();
  const inList = (x) => pending.shows(x.ref, Boolean(entry(x)));

  const deps = {
    el, glyph, q, root, sync, showPage, currentPage, openSheet, closeSheet, haptic, openItem, inList, toggleList,
    goBack: () => ctx.goBack(),
    genreAr: (g) => ctx.genreLabel(g),
    openUpdates: (w) => news.open(w),
    timelineOptions: (section, visible) => ctx.timelineOptions(section, visible),
    wakeLatest: (section) => void ctx.latestRunnerRef?.refreshSource?.(section === 'anime' ? 'anilist' : section === 'cinema' ? 'cinemeta' : null)?.catch?.(() => {}),
    account: () => sync.user?.userId ?? null,
    addonRuntime: getAddonRuntime,
    /** أغلفة المانجا بمحمّلها في بقية التطبيق: ترويسة المصدر، والبدائل، والمحفوظ على الجهاز. صورة عادية تفشل مع أغلب المصادر. */
    mangaCover: (node, x) => { void ctx.mountImage(node, x.raw ?? x.work ?? ctx.workFromRef(String(x.ref), x.title, x.cover)); },
    /** الغلاف الذي حُسم لهذا العمل في بقية التطبيق (lib/art.js، ثم غلاف الخادم)، أو null لعمل لم يُفتح بعد. */
    decidedCover: (x) => { const id = String(x.work?.id ?? x.ref); return ctx.art?.get(id)?.cover ?? ctx.serverWork?.(id)?.cover_url ?? null; },
    recent: recentStore('vantara.unified.recent.v1'),
    owned: () => new Set(['library', 'work_views', 'completions'].flatMap((t) => rows(t).map((r) => baseRef(r.series_ref)))),
    /** بذور الترشيح: آخر ما فتحته ثم ما أضفته، من صفوف الجهاز. */
    seeds: () => {
      const seen = new Set();
      return [...rows('work_views').map((r) => ({ r, at: r.viewed_at })), ...rows('library').map((r) => ({ r, at: r.added_at ?? r.updated_at }))]
        .sort((a, b) => (b.at ?? 0) - (a.at ?? 0))
        .map(({ r }) => ({ ref: baseRef(r.series_ref), kind: kindOfRef(String(r.series_ref)), title: r.series_title ?? '' }))
        .filter((x) => x.kind && !seen.has(x.ref) && seen.add(x.ref));
    },
    /** ما رصده محرك «آخر التحديثات» على هذا الجهاز: فصول مصادرك، وحلقات المسلسلات والأفلام. */
    updates: (w) => {
      const out = [];
      if (w !== 'anime' && w !== 'cinema') for (const m of (ctx.state.home?.updates ?? []).slice(0, 10)) {
        out.push({ kind: 'manga', ref: String(m.id), raw: m, title: ctx.titleOf(m), cover: m.coverImage?.extraLarge ?? m.coverImage?.large, small: m.coverImage?.large, wide: m.wideBanner ?? null, genres: m.genres ?? [], unit: m._latestChapter?.chapterNumber, at: m._updateAt, work: m });
      }
      if (w !== 'anime' && w !== 'manga') for (const s of (ctx.unifiedData.series ?? []).slice(0, 10)) {
        out.push({ kind: 'cinema', ref: `cinema:${s.x.id}`, type: 'series', title: s.x.title, cover: s.x.poster, small: s.x.poster, wide: imdbScene(s.x.id), genres: [], unit: s.episode, at: s.released });
      }
      return out.filter((x) => x.cover && x.at);
    },
    looseAnime: async (term) => {
      const { searchAnime } = await import('../../lib/anime-meta.js');
      return ((await searchAnime({ search: term }))?.items ?? []).map((m) => fromAnilist({
        id: m.id, type: 'ANIME', title: { english: m.title, romaji: m.romaji }, coverImage: { extraLarge: m.poster, large: m.posterSmall, color: m.color }, bannerImage: m.banner,
        genres: m.genres, averageScore: m.score ? m.score * 10 : null, seasonYear: m.year, format: m.format, episodes: m.episodes, status: m.status,
      }, { search: true })).filter(Boolean);
    },
    /** أسماء يعرفها الجهاز بلا طلب: رئيسيتك وسجلك ومكتبتك وقاموس الأسماء (lib/near-names.js: «هل تقصد»). */
    knownNames: () => [
      ...Object.values(ctx.state.home ?? {}).flatMap((l) => (Array.isArray(l) ? l.map((w) => ctx.titleOf(w)) : [])), ...['library', 'work_views'].flatMap((k) => rows(k).map((r) => r.series_title)),
      ...Object.values(savedFeed() ?? {}).flatMap((l) => (Array.isArray(l) ? l.map((x) => x?.title) : [])), ...[...aliasMap().values()].flat(),
    ].filter((n) => typeof n === 'string' && n),
    /**
     * بحث مصادرك المركّبة، وهو أساس بحث المانجا (المالك، 31 ديسمبر 2026: «ما نعتمد على أنيليست في المانجا، المصادر»). `onPart` مع أول مصدر
     * يرد وكل ما بعده: كانت نتائجها كلها تنتظر أبطأ مصدر (20 ثانية). null: لم يرد مصدر واحد. قائمة فارغة: سُئلت ولا شيء بهذا الاسم.
     */
    sourceManga: async (term, alive, onPart = () => {}) => {
      if (!available()) return null;
      const cards = (items) => (items ?? []).filter((w) => !isAdult(w._work)).map((w) => ({
        kind: 'manga', ref: String(w.id), title: ctx.titleOf(w), cover: w.coverImage?.extraLarge ?? w.coverImage?.large ?? w._work?.thumbnailUrl, small: w.coverImage?.large ?? w._work?.thumbnailUrl,
        wide: w.wideBanner ?? null, genres: w.genres ?? [], score: null, year: null, form: 'مانجا', work: w,
      })).filter((x) => x.cover);
      const r = await browseLive({ query: term }, ({ items, answered }) => { const list = cards(items); if (list.length) onPart(list, answered); }, { shouldContinue: alive });
      return !r?.items?.length && !r?.okSources ? null : cards(r.items);
    },
    confirmSame: (x, s) => confirmSameWork(mangaWork(x), s.work),
    openSearch: () => search.open({ world: world.state().world }),
  };
  let search = null;
  const news = createNewsPage(deps);
  const english = createEnglishShell({
    get root() { return root; }, get handsDown() { return ctx.handsDown; }, get handsAt() { return ctx.handsAt; },
    changed: () => { ctx.homeChanged(); world.refreshNews(); },
    page: { ...deps, read: (w) => void openRead(w), addSource: () => ctx.addSource() },
  });
  /** «اقرأ» يبدأ القراءة نفسها، كزر الرئيسية. */
  function openRead(w) { if (root.dataset.section !== 'manga') { ctx.writeSection('manga'); ctx.applySection('manga'); } return ctx.openWork(w, { autoRead: true }); }
  deps.englishCard = () => english.card();
  /** أعمال AniList في القوائم تُسأل عنها مصادرك في الخلفية، واحدًا بعد واحد، والشاشة ساكنة ولا غلاف ينتظر (lib/reach.js). */
  let gone = false;
  const still = async () => { for (let i = 0; i < 40; i += 1) { if (gone || document.visibilityState === 'hidden') return false; if (!ctx.handsDown && Date.now() - ctx.handsAt > 2500 && _inflightCovers() === 0) return true; await new Promise((r) => setTimeout(r, 500)); } return false; };
  function reachable() {
    if (!available()) return;
    const feed = savedFeed() ?? {}, list = ['mTrend', 'mTop', 'mKr', 'mDone', 'mGems'].flatMap((k) => feed[k] ?? []).map((x) => ({ ref: x.ref, work: mangaWork(x) }));
    void probe([...list, ...(ctx.state.home?.trending ?? []).map((w) => ({ ref: w.id, work: w }))], { ask: (w) => arabicEditionOf(w, { any: true }), rest: still,
      onFound: (w, editions) => ctx.findFinerCover?.({ ...w, _work: { ...w._work, editions } }), onChange: () => { ctx.homeChanged(); world.refreshNews(); } });
  }
  const offSources = onSourcesChanged(forgetMissing);
  const world = createDiscoverWorld(deps);
  search = createSearchPage({ ...deps, openItem: (x, node) => world.open(x, node), browse: (spec) => world.browse(spec) });

  /**
   * ما كان يفتح اكتشاف قسم من داخل القسم (تصنيف في صفحة عمل، «الكل» في صف): الآن صفحة التصنيف الواحدة. ما لا
   * تعرفه يعود false فتفتحه صفحة القسم كما كانت.
   */
  function openFrom(kind, spec = {}) {
    if (spec.genre) { world.browse({ world: kind, genre: spec.genre, type: undefined }); return true; }
    if (spec.list) { const { id, type, genre, title } = spec.list; world.browse({ world: 'cinema', type, genre: genre || undefined, title, sort: id === 'imdbRating' ? 'score' : id === 'year' ? 'newest' : 'popular' }); return true; }
    const lists = { trending: ['الرائج الآن', { sort: 'trending', fixedSort: true }], popular: ['الأشهر على الإطلاق', {}], top: ['الأعلى تقييمًا', { sort: 'score', fixedSort: true }], season: ['الأفضل هذا الموسم', { filters: seasonNow() }], airing: ['يُعرض الآن', { filters: { status: 'RELEASING' } }] };
    if (kind === 'anime' && lists[spec.kind]) { world.browse({ world: kind, title: spec.title ?? lists[spec.kind][0], ...lists[spec.kind][1] }); return true; }
    if (spec.kind) return false;
    world.enter(kind);
    return true;
  }
  /** أعمال كتالوج صنعه من مكتبته: رف كامل، أو أعمال بعينها. أحدثها أولًا في الرف، وكما رتّبها في غيره. */
  function libraryItems(spec) {
    const shelves = libraryShelves(sync, ctx.me());
    const found = spec.shelf ? shelves[spec.shelf] ?? [] : (() => { const by = new Map(shelves.all.concat(shelves.recent).map((x) => [x.ref, x])); return (spec.refs ?? []).map((r) => by.get(r.ref) ?? { ref: r.ref, section: kindOfRef(r.ref), title: r.title, cover: null }); })();
    return found.filter((x) => x.title).map((x) => {
      const kind = x.section ?? kindOfRef(x.ref), id = String(x.ref).split(':')[1];
      return { kind, ref: x.ref, n: kind === 'anime' ? Number(id) : id, type: null, title: x.title, cover: x.cover, small: x.cover, wide: kind === 'cinema' ? imdbScene(id) : null, logo: null, color: null, genres: [], score: null, year: null, form: null, count: null, status: null, popularity: 0, text: '', ...(kind === 'manga' && { work: ctx.workFromRef(x.ref, x.title, x.cover) }) };
    });
  }
  const shelfSizes = (worlds) => Object.fromEntries(['favorite', 'later', 'following'].map((id) => [id, libraryItems({ shelf: id }).filter((x) => worlds.includes(x.kind)).length]));
  return {
    ...world, openFrom, libraryItems, shelfSizes, english,
    /** يفتح على ما كنت فيه: عالم «اكتشف» الظاهر، وإلا قسم التطبيق، و«الكل» حين يكون المحتوى موحّدًا. */
    search: (o) => search.open({ world: ctx.currentPage() === 'discover' ? world.state().world : ctx.root.dataset.content === 'unified' ? 'all' : ctx.root.dataset.section, ...o }),
    /** صفحة «آخر التحديثات» لكل الأقسام، من أي مكان كان يفتحها. */
    news: (section) => { news.open(section); return true; },
    destroy() { world.destroy(); search.destroy(); news.destroy(); english.destroy(); gone = true; offSources(); },
    show() { english.start(); reachable(); world.show(); void Promise.resolve(ctx.refreshMovieUpdates()).then(() => world.refreshNews(), () => {}); },
  };
}
