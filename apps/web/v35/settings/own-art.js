/**
 * أعمال المستخدم في الإعدادات: «رئيسيتي» وأبوابها ورؤوس الفئات تعرض ما في رئيسيته وحسابه هو، لا أعمالًا تجريبية.
 * رسوم المعاينة مكانها «المظهر» وحده (قرار المالك، 30 ديسمبر 2026).
 */
const PER_SECTION = 8;
const uniq = (list) => [...new Map(list.filter((w) => w?.title && (w.cover || w.wide)).map((w) => [w.title, w])).values()].slice(0, PER_SECTION);
const fromManga = (w) => ({ title: w?.title?.english ?? w?.title?.romaji ?? (typeof w?.title === 'string' ? w.title : null), cover: w?.coverImage?.extraLarge ?? w?.coverImage?.large ?? null, wide: w?.wideBanner ?? null, genres: w?.genres ?? [] });
const fromAnime = (m) => ({ title: m?.title, cover: m?.poster ?? null, wide: m?.banner ?? null, story: m?.description ?? '', genres: m?.genres ?? [] });
const fromCinema = (m) => ({ title: m?.title, cover: m?.poster ?? null, wide: m?.background ?? null, story: m?.description ?? '', genres: m?.genres ?? [] });
const SECTION_OF = (ref) => (/^anime:/.test(ref) ? 'anime' : /^cinema:/.test(ref) ? 'cinema' : 'manga');

/** بيانات رئيسية كل قسم كما هي في الذاكرة الآن، ثم ما تابعه المستخدم لمن لم تُفتح رئيسيته بعد. */
export function ownWorks({ manga = null, anime = null, cinema = null, views = [] } = {}) {
  const seen = { manga: [], anime: [], cinema: [] };
  for (const r of [...views].sort((a, b) => (b.viewed_at ?? 0) - (a.viewed_at ?? 0))) seen[SECTION_OF(String(r.series_ref ?? ''))].push({ title: r.series_title, cover: r.cover_url ?? null, wide: null });
  const wideFirst = (list) => [...list.filter((w) => w.wide), ...list.filter((w) => !w.wide)];
  return {
    manga: uniq([...wideFirst([...(manga?.trending ?? []), ...(manga?.updates ?? [])].map(fromManga)), ...seen.manga]),
    anime: uniq([...wideFirst([...(anime?.trending ?? []), ...(anime?.season ?? []), ...(anime?.popular ?? [])].map(fromAnime)), ...seen.anime]),
    cinema: uniq([...wideFirst([...(cinema?.movies ?? []), ...(cinema?.series ?? [])].map(fromCinema)), ...seen.cinema]),
  };
}
/** صورة قسم لباب أو رأس فئة؛ قسم بلا أعمال بعد يأخذ من غيره، ومن لا أعمال له null (الشاشة ترسم أرضيتها). */
export const ownArt = (works) => (section, kind) => { const w = works[section]?.[0] ?? Object.values(works).find((l) => l.length)?.[0]; return (kind === 'cover' ? w?.cover ?? w?.wide : w?.wide ?? w?.cover) ?? null; };

/** «كيف يراك أصدقاؤك» من صفوف الحساب نفسها: آخر غلاف في كل قائمة، وآخر ما تابعه خلال ساعة هو «الآن». */
export function mirrorOf({ views = [], library = [], collections = [], works = [], now = Date.now() }) {
  // صف المفضلة مرجع بلا غلاف: غلافه من صف العمل نفسه
  const covers = new Map([...works, ...views, ...library].filter((r) => r.cover_url).map((r) => [r.series_ref, r.cover_url]));
  const list = (kind) => last(collections.filter((c) => c.member && c.kind === kind).map((c) => ({ ...c, cover_url: covers.get(c.series_ref) })), 'updated_at')?.cover_url ?? null;
  const last = (rows, at) => rows.filter((r) => r.cover_url && !r.removed).sort((a, b) => (b[at] ?? 0) - (a[at] ?? 0))[0] ?? null;
  const view = last(views, 'viewed_at');
  const live = view && now - (view.viewed_at ?? 0) < 3_600_000;
  return {
    now: live ? { title: view.series_title, verb: SECTION_OF(String(view.series_ref)) === 'manga' ? 'يقرأ' : 'يشاهد', pic: view.cover_url } : null,
    showRecentViews: view?.cover_url ?? null,
    shareLibrary: last(library, 'added_at')?.cover_url ?? null,
    shareFavorites: list('favorite'),
    shareReadLater: list('read_later'),
  };
}
