/**
 * بيانات «اكتشف» الواحد: الأنمي والمانجا من AniList، والأفلام والمسلسلات من Cinemeta، بشكل واحد للعمل.
 *
 * الحمل محسوب: الصفحة كلها طلبا AniList (بأسماء مستعارة) وست قوائم Cinemeta من شبكة توزيع، وتُحفظ على الجهاز ست
 * ساعات. فتح الصفحة يرسم المحفوظ فورًا ولا يطلب شيئًا ما دام طازجًا. «لأنك تتابع» طلب واحد في اليوم لكل بذرة.
 */
import { anilistFetch } from './anilist.js';
import { CLEAN_RULES, adultGenre, adultMedia, adultTitle, isBlockedKey, suggestiveMedia } from './adult-filter.js';
import { unreachable } from './reach.js';
import { isNudeWork } from './nudity-gate.js';
import { searchSecond } from './second-index.js';
import { imdbBackdrop, officialArt } from './official-art.js';
import { catalog, detail as cinemaDetail, search as searchCinema } from './cinema-meta.js';
import { aliasEvidence, normalizeTitle, titleNear } from './catalog.js';
import { canonicalRefOf } from './manga-alias-store.js';
import { mangaMetadata } from './manga-meta.js';
import { isRemovedAny } from './removed-works.js';
import { isPartName } from './work-evidence.js';
import { storageFor } from './roomy-storage.js';
import { KIND_FACES, mangaKindSpecs } from './manga-kinds.js';

export const FEED_KEY = 'vantara.discover.feed.v1';
export const RELATED_KEY = 'vantara.discover.related.v1';
export const FEED_TTL = 6 * 3600e3;
const RELATED_TTL = 24 * 3600e3;
const ENDPOINT = 'https://graphql.anilist.co';

/** تصنيفات كل عالم. «الكل» ما تعرفه المصادر الثلاثة معًا، فلا تصنيف يفتح عالمًا فارغًا. */
export const GENRES = Object.freeze({
  all: ['Action', 'Fantasy', 'Mystery', 'Romance', 'Sci-Fi', 'Drama', 'Adventure', 'Horror', 'Comedy', 'Thriller'],
  anime: ['Action', 'Adventure', 'Fantasy', 'Romance', 'Mystery', 'Sci-Fi', 'Comedy', 'Horror', 'Drama', 'Sports', 'Supernatural', 'Slice of Life', 'Psychological', 'Music', 'Thriller', 'Mecha'],
  manga: ['Action', 'Fantasy', 'Drama', 'Romance', 'Horror', 'Adventure', 'Mystery', 'Sports', 'Comedy', 'Psychological', 'Supernatural', 'Slice of Life', 'Sci-Fi', 'Thriller', 'Isekai', 'Martial Arts', 'Historical', 'School Life'],
  cinema: ['Action', 'Sci-Fi', 'Crime', 'Horror', 'Romance', 'Fantasy', 'Mystery', 'War', 'Animation', 'Drama', 'Thriller', 'Comedy', 'Adventure', 'History', 'Family', 'Documentary'],
});

/**
 * وجه كل تصنيف: مشهد اختير باليد من عمل يمثّله، لا أول نتيجة. رقم = AniList (a أنمي، m مانجا)، tt = خلفية IMDb.
 * `at` موضع القص حتى يبقى الوجه ظاهرًا في البلاطة.
 */
export const FACES = Object.freeze({
  all: {
    Action: ['tt1392190'], Fantasy: ['tt0944947'], Mystery: ['a1535', '50% 20%'], Romance: ['a21519'], 'Sci-Fi': ['tt0816692', '30% 50%'],
    Drama: ['m30656', '40% 30%'], Adventure: ['a97986'], Horror: ['a20605', '80% 40%'], Comedy: ['a140960', '50% 30%'], Thriller: ['tt1375666'],
  },
  anime: {
    Action: ['a113415', '55% 30%'], Adventure: ['a97986'], Fantasy: ['a154587', '55% 30%'], Romance: ['a21519'], Mystery: ['a1535', '50% 20%'], 'Sci-Fi': ['a120377', '55% 30%'],
    Comedy: ['a140960', '50% 30%'], Horror: ['a20605', '80% 40%'], Drama: ['a101348', '80% 50%'], Sports: ['a20464', '40% 30%'], Supernatural: ['a171018'], 'Slice of Life': ['a20954'],
    Psychological: ['a30'], Music: ['a130003', '55% 30%'], Thriller: ['a19'], Mecha: ['a30'],
  },
  manga: {
    Action: ['m105398', '60% 60%'], Fantasy: ['m119257'], Drama: ['m30656', '40% 30%'], Romance: ['m140475', '50% 40%'], Horror: ['m30002', '80% 30%'], Adventure: ['m30013'],
    Mystery: ['m85143', '50% 30%'], Sports: ['m30051', '45% 20%'], Comedy: ['m108556', '50% 30%'], Psychological: ['m34632', '60% 30%'], Supernatural: ['m87216', '30% 30%'], 'Slice of Life': ['m97852', '60% 30%'],
    'Sci-Fi': ['m30003', '50% 30%'], Thriller: ['m30001', '80% 40%'], 'Martial Arts': ['m31706'], Historical: ['m30642', '70% 50%'], 'School Life': ['m106130'], Isekai: ['m118586', '60% 30%'],
  },
  cinema: {
    Action: ['tt1392190'], 'Sci-Fi': ['tt0816692', '30% 50%'], Crime: ['tt2442560', '55% 40%'], Horror: ['tt1396484'], Romance: ['tt3783958'], Fantasy: ['tt0944947'],
    Mystery: ['tt1130884'], War: ['tt8579674', '55% 60%'], Animation: ['tt4633694'], Drama: ['tt0068646'], Thriller: ['tt1375666'], Comedy: ['tt2278388', '50% 30%'],
    Adventure: ['tt0120737', '50% 30%'], History: ['tt15398776'], Family: ['tt2380307'], Documentary: ['tt5491994'],
  },
});
const FACE_IDS = [...new Set(Object.values(FACES).flatMap((w) => Object.values(w).map(([ref]) => ref)).filter((r) => /^[am]\d+$/.test(r)).map((r) => Number(r.slice(1))))];
/** خلفية عمل برقم IMDb: الرسمية وحدها (official-art.js)، أو null فيحل محلها الملصق. */
export const imdbScene = (id) => imdbBackdrop(id);

const MEDIA = 'id type format status episodes chapters averageScore popularity seasonYear startDate{year} countryOfOrigin isAdult genres tags{name rank} synonyms title{romaji english native} coverImage{extraLarge large color} bannerImage';
const FULL = `${MEDIA} description(asHtml:false)`;

export const seasonNow = (d = new Date()) => ({ season: ['WINTER', 'SPRING', 'SUMMER', 'FALL'][Math.floor(d.getMonth() / 3)], year: d.getFullYear() });

export const FEED_QUERY = `query($season:MediaSeason,$year:Int,$from:Int,$to:Int){
aTrend:Page(perPage:16){media(type:ANIME,sort:TRENDING_DESC,isAdult:false){${FULL}}}
aTop:Page(perPage:10){media(type:ANIME,sort:SCORE_DESC,popularity_greater:60000,isAdult:false){${FULL}}}
aSeason:Page(perPage:12){media(type:ANIME,season:$season,seasonYear:$year,sort:POPULARITY_DESC,isAdult:false){${MEDIA}}}
air:Page(perPage:50){airingSchedules(airingAt_greater:$from,airingAt_lesser:$to,sort:TIME_DESC){episode airingAt media{${MEDIA}}}}
mTrend:Page(perPage:16){media(type:MANGA,sort:TRENDING_DESC,format_not:NOVEL,isAdult:false){${FULL}}}
mTop:Page(perPage:10){media(type:MANGA,sort:SCORE_DESC,popularity_greater:30000,format_not:NOVEL,isAdult:false){${FULL}}}
}`;
export const SHELF_QUERY = `query($ids:[Int]){
aGems:Page(perPage:12){media(type:ANIME,sort:SCORE_DESC,popularity_lesser:70000,popularity_greater:12000,isAdult:false){${MEDIA}}}
aFilm:Page(perPage:12){media(type:ANIME,format:MOVIE,sort:POPULARITY_DESC,isAdult:false){${MEDIA}}}
aShort:Page(perPage:12){media(type:ANIME,format:TV,status:FINISHED,episodes_lesser:14,sort:POPULARITY_DESC,isAdult:false){${MEDIA}}}
mKr:Page(perPage:12){media(type:MANGA,countryOfOrigin:KR,sort:POPULARITY_DESC,format_not:NOVEL,isAdult:false){${MEDIA}}}
mDone:Page(perPage:12){media(type:MANGA,status:FINISHED,sort:POPULARITY_DESC,format_not:NOVEL,isAdult:false){${MEDIA}}}
mGems:Page(perPage:12){media(type:MANGA,sort:SCORE_DESC,popularity_lesser:25000,popularity_greater:5000,format_not:NOVEL,isAdult:false){${MEDIA}}}
f1:Page(perPage:50){media(id_in:$ids){id bannerImage}}
}`;

const FORMAT = { TV: 'مسلسل', TV_SHORT: 'مسلسل قصير', MOVIE: 'فيلم', OVA: 'OVA', ONA: 'مسلسل', SPECIAL: 'حلقة خاصة' };
const clean = (s) => String(s ?? '').replace(/<[^>]+>/g, ' ').replace(/\(Source:[^)]*\)/gi, '').replace(/\s+/g, ' ').trim();
/** أول جملتين على الأكثر: الوصف في المشهد تعريف لا مقال، ولا يُقطع وسط كلمة. */
export function brief(text, max = 190) {
  const s = clean(text);
  if (s.length <= max) return s;
  const stop = Math.max(s.lastIndexOf('. ', max), s.lastIndexOf('! ', max), s.lastIndexOf('? ', max));
  if (stop > 60) return s.slice(0, stop + 1);
  return `${s.slice(0, s.lastIndexOf(' ', max))}…`;
}

/** عمل AniList (أنمي أو مانجا) بالشكل الواحد، أو null إن لم يصلح للعرض. */
export function fromAnilist(m, { search = false } = {}) {
  if (!m || adultMedia(m) || !m.coverImage) return null;
  const title = m.title?.english || m.title?.romaji || m.title?.native;
  if (!title || (m.type === 'MANGA' ? suggestiveMedia(m) : isNudeWork(m, { animated: true, anilist: m.id }))) return null;
  const manga = m.type === 'MANGA';
  const meta = manga ? mangaMetadata(m) : null;
  if (manga && (!meta || m.format === 'NOVEL' || isBlockedKey(meta._work.key))) return null;
  const ref = manga ? meta.id : `anime:${m.id}`;
  if (isRemovedAny([ref, String(m.id)])) return null;
  return {
    kind: manga ? 'manga' : 'anime', ref, n: m.id, title, names: m.title, synonyms: manga ? (search ? m.synonyms ?? [] : (m.synonyms ?? []).slice(0, 5)) : [],
    cover: m.coverImage.extraLarge || m.coverImage.large, small: m.coverImage.large || m.coverImage.extraLarge,
    wide: officialArt(m.bannerImage), logo: null, color: m.coverImage.color || null, genres: (m.genres ?? []).slice(0, 5),
    score: m.averageScore ? m.averageScore / 10 : null, year: m.seasonYear ?? m.startDate?.year ?? null,
    form: manga ? ({ KR: 'مانهوا', CN: 'مانها', TW: 'مانها' }[m.countryOfOrigin] ?? 'مانجا') : FORMAT[m.format] ?? 'أنمي',
    count: manga ? m.chapters ?? null : m.format === 'MOVIE' ? null : m.episodes ?? null,
    status: m.status ?? null, popularity: m.popularity ?? 0, text: brief(m.description),
  };
}

/** عمل Cinemeta بالشكل الواحد. */
export function fromCinema(m) {
  if (!m?.id || !m.title || adultTitle(m.title) || adultGenre(m.genres)) return null;
  return {
    kind: 'cinema', ref: `cinema:${m.id}`, n: m.id, type: m.type, title: m.title, cover: m.poster, small: m.poster,
    wide: officialArt(m.background) ?? imdbScene(m.id), logo: m.logo || null, color: null, genres: (m.genres ?? []).slice(0, 5),
    score: m.rating ?? null, year: m.year ?? null, form: m.type === 'series' ? 'مسلسل' : 'فيلم', count: null,
    status: null, popularity: 0, text: brief(m.description),
  };
}

/** بطاقة المانجا كما تعرفها صفحة العمل (الهوية نفسها التي في الرئيسية). */
export const mangaWork = (x) => mangaMetadata({
  id: x.n, title: x.names ?? { english: x.title }, synonyms: x.synonyms, coverImage: { extraLarge: x.cover, large: x.small }, bannerImage: x.wide,
  genres: x.genres, status: x.status, popularity: x.popularity, averageScore: x.score ? Math.round(x.score * 10) : null, chapters: x.count,
});

export const unique = (list, skip = new Set()) => {
  const seen = new Set(skip);
  return (list ?? []).filter((x) => x?.ref && !seen.has(x.ref) && seen.add(x.ref));
};
const namesOf = (x) => [x.title, x.names?.english, x.names?.romaji, x.names?.native, ...(x.synonyms ?? [])].filter((n) => typeof n === 'string' && n);
/** اسم عند هذا هو اسم عند ذاك، في أي الاتجاهين: مصدر يكتب عدة أسماء في نص واحد. */
const shareName = (a, b) => a.some((n) => aliasEvidence(normalizeTitle(n), b)) || b.some((n) => aliasEvidence(normalizeTitle(n), a));
/** بطاقات من مصادرك اسمها قريب من عمل رسمي في القائمة ولم تُضم إليه: أزواج تستحق أن تُفتح صفحة المصدر ليُسأل عن أسمائها. */
export const almostSame = (list) => (list ?? []).filter((s) => s.work && s.n == null).flatMap((s) => {
  const [near, x] = (list ?? []).filter((y) => y !== s && y.n != null).map((y) => [Math.max(0, ...namesOf(y).map((n) => titleNear(s.title, n))), y]).sort((a, b) => b[0] - a[0])[0] ?? [0];
  return near ? [[x, s]] : [];
}).slice(0, 3);
/**
 * نتائج مصادرك مع نتائج AniList في قائمة واحدة، والعمل الواحد بطاقة واحدة. كانت المقارنة بالمرجع وحده، وهو العنوان، فعمل
 * اسمه عند المصدر «Demonic Emperor» وعند AniList «The Devil Butler» ظهر مرتين. البطاقة تبقى الرسمية في مكانها، وتأخذ عمل
 * المصدر (فتُفتح بفصوله) وغلافه ومعه أسماؤها، فتنضم إليه بقية نسخه حين يُفتح.
 *
 * عنوان المصدر يسبق أسماءه البديلة: قصة جانبية تذكر سلسلتها الأم في أسمائها ولا تصير هي.
 */
export function withSources(official, found) {
  const out = [...(official ?? [])], names = out.map(namesOf);
  for (const s of found ?? []) {
    if (!s?.ref) continue;
    const alt = (s.work?.synonyms ?? []).filter((n) => typeof n === 'string' && !isPartName(normalizeTitle(n), normalizeTitle(s.title)));
    // المرجع نفسه، أو مرجعان ثبت أنهما عمل واحد (صفحة العمل أو صفحة المصدر أكدت الاسم)
    let i = out.findIndex((x) => x.ref === s.ref || (x.kind === 'manga' && canonicalRefOf(x.ref) === canonicalRefOf(s.ref)));
    if (i < 0) i = names.findIndex((n) => shareName([s.title], n));
    if (i < 0 && alt.length) i = names.findIndex((n) => shareName(alt, n));
    if (i < 0) { out.push(s); names.push([...namesOf(s), ...alt]); continue; }
    const x = out[i];
    if (!x.work && s.work && x !== s) out[i] = { ...x, ...(s.cover ? { cover: s.cover, small: s.small ?? s.cover, official: x.cover ?? null } : {}), work: { ...s.work, synonyms: [...new Set([...(s.work.synonyms ?? []), ...names[i]])] } };
  }
  return out;
}
/** قوائم بالتناوب: عمل من كل عالم ثم الذي يليه. */
export function weave(...lists) {
  const out = [];
  for (let i = 0; i < Math.max(0, ...lists.map((l) => l?.length ?? 0)); i++) for (const l of lists) if (l?.[i]) out.push(l[i]);
  return unique(out);
}

async function gql(query, variables, { fetchImpl = anilistFetch, priority = 'user', signal, timeoutMs = 14_000 } = {}) {
  const ctrl = new AbortController();
  const stop = () => ctrl.abort();
  signal?.addEventListener('abort', stop, { once: true });
  const timer = setTimeout(stop, timeoutMs);
  try {
    const res = await fetchImpl(ENDPOINT, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ query, variables }), signal: ctrl.signal,
    }, { priority });
    const body = await res.json().catch(() => null);
    if (!res.ok || !body?.data) throw new Error(`anilist_${res.status}`);
    return body.data;
  } finally { clearTimeout(timer); signal?.removeEventListener('abort', stop); }
}

const media = (page, opts) => unique((page?.media ?? []).map((m) => fromAnilist(m, opts)).filter(Boolean));

/** حلقات صدرت فعلًا: أحدث حلقة لكل عمل، بلا أعمال لا يعرفها أحد. */
export function aired(page, now = Date.now()) {
  const list = (page?.airingSchedules ?? []).filter((s) => s.airingAt * 1000 <= now && (s.media?.popularity ?? 0) >= 4000)
    .map((s) => { const x = fromAnilist(s.media); return x && { ...x, unit: s.episode, at: s.airingAt * 1000 }; }).filter(Boolean);
  // أشهر ما صدر في النافذة، ثم الأحدث أولًا: عمل نادر صدر قبل دقيقة لا يدفع ما ينتظره الناس
  return unique(list).sort((a, b) => b.popularity - a.popularity).slice(0, 12).sort((a, b) => b.at - a.at);
}

/** Cinemeta لا يرتّب بالتقييم فعلًا (قائمة «imdbRating» عنده أعمال مختارة): نرتّب الأشهر عنده بتقييم IMDb المرفق. */
const byScore = (list) => unique(list).filter((x) => x.score).sort((a, b) => b.score - a.score);
const readStore = (storage, key) => { try { return JSON.parse(storage?.getItem(key) ?? 'null'); } catch { return null; } };
const writeStore = (storage, key, value) => { try { storage?.setItem(key, JSON.stringify(value)); } catch { /* ذاكرة مساعدة: ضياعها يعني طلبًا أقدم */ } };

/**
 * المحفوظ مهما كان عمره (الرسم الأول)، أو null. وما جُلب في هذه الجلسة يبقى في الذاكرة: على جهاز امتلأ تخزينه كانت الكتابة تضيع
 * بصمت، فيفتح البحث فارغًا (يقرأ المحفوظ وحده) وتُطلب الصفحة كلها من جديد مع كل فتح.
 */
let live = null;
const home = () => storageFor(FEED_KEY);
export const savedFeed = (storage = home()) => { if (live?.storage === storage) return live.feed; const v = readStore(storage, FEED_KEY); return v?.v === 1 && v.rules === CLEAN_RULES ? v : null; };
export const fresh = (feed, now = Date.now()) => Boolean(feed && now - feed.at < FEED_TTL && now >= feed.at && !feed.partial);

let inflight = null;
/** الصفحة كلها. كل مصدر مستقل: تعطل أحدها يترك مكانه من المحفوظ ولا يُسقط غيره. */
export function loadFeed({ storage = home(), now = Date.now(), force = false, fetchImpl, cinema = catalog } = {}) {
  const old = savedFeed(storage);
  if (!force && fresh(old, now)) return Promise.resolve(old);
  inflight ??= (async () => {
    const { season, year } = seasonNow(new Date(now));
    const to = Math.floor(now / 1000);
    const opts = fetchImpl ? { fetchImpl } : {};
    const cine = (type, id, extra = {}) => cinema(type, id, extra).then((l) => unique(l.map(fromCinema).filter(Boolean)));
    const [main, shelf, movies, series, moreMovies, moreSeries, newMovies, newSeries] = await Promise.allSettled([
      gql(FEED_QUERY, { season, year, from: to - 4 * 86_400, to }, opts), gql(SHELF_QUERY, { ids: FACE_IDS }, opts),
      cine('movie', 'top'), cine('series', 'top'), cine('movie', 'top', { skip: 50 }), cine('series', 'top', { skip: 50 }),
      cine('movie', 'year', { genre: String(year) }), cine('series', 'year', { genre: String(year) }),
    ]);
    const jobs = [main, shelf, movies, series, moreMovies, moreSeries, newMovies, newSeries];
    if (jobs.every((j) => j.status === 'rejected')) { if (old) return old; throw main.reason; }
    const partial = jobs.some((j) => j.status === 'rejected');
    // مصدر رفض: مكانه من المحفوظ، وإلا من البذرة. قسم بلا قائمة كان يبقى فارغًا وتصنيفاته مربعات سوداء
    const out = { ...(partial ? (await starterFeed()) ?? {} : {}), ...(old ?? {}), v: 1, rules: CLEAN_RULES, at: now, partial };
    if (main.value) {
      const d = main.value;
      Object.assign(out, { aTrend: media(d.aTrend), aTop: media(d.aTop), aSeason: media(d.aSeason), aired: aired(d.air, now), mTrend: media(d.mTrend), mTop: media(d.mTop) });
    }
    if (shelf.value) {
      const d = shelf.value;
      Object.assign(out, { aGems: media(d.aGems), aFilm: media(d.aFilm), aShort: media(d.aShort), mKr: media(d.mKr), mDone: media(d.mDone), mGems: media(d.mGems) });
      out.faces = Object.fromEntries((d.f1?.media ?? []).map((m) => [m.id, officialArt(m.bannerImage)]).filter(([, src]) => src));
    }
    for (const [key, job] of Object.entries({ movies, series, newMovies, newSeries })) if (job.value?.length) out[key] = job.value.slice(0, 16);
    if (movies.value) out.topMovies = byScore([...movies.value, ...(moreMovies.value ?? [])]).slice(0, 12);
    if (series.value) out.topSeries = byScore([...series.value, ...(moreSeries.value ?? [])]).slice(0, 12);
    // الوصف للمشهد والقمة وحدهما: بقية القوائم أغلفة، والمخزن محدود
    for (const [key, list] of Object.entries(out)) if (Array.isArray(list) && !/^(aTrend|mTrend|movies|series|aTop|mTop|topMovies|topSeries)$/.test(key)) out[key] = list.map((x) => ({ ...x, text: '' }));
    writeStore(storage, FEED_KEY, out);
    live = { storage, feed: out };
    return out;
  })().finally(() => { inflight = null; });
  return inflight;
}

/** البذرة المشحونة مع التطبيق (discover-seed.js): قوائم حقيقية بتاريخ البناء، لجهاز لم ينجح له طلب بعد. */
let starter = null;
export const starterFeed = () => (starter ??= import('./discover-seed.js').then(({ SEED }) => Object.fromEntries(Object.entries(SEED).map(([k, v]) => [k, Array.isArray(v) ? v.map((x) => (x.kind === 'cinema' ? { ...x, wide: imdbScene(x.n) } : x)) : v]))).catch(() => { starter = null; return null; }));
/** ما يُرسم الآن: المحفوظ، أو الشبكة إن ردت خلال مهلة قصيرة، وإلا البذرة وتلحقها الشبكة في الزيارة القادمة. */
export async function readyFeed({ patience = 1500, ...o } = {}) {
  const kept = savedFeed(o.storage ?? home());
  if (kept) return kept;
  const asked = loadFeed(o);
  const got = await Promise.race([asked.catch(() => null), new Promise((r) => setTimeout(r, patience, null))]);
  return got ?? await starterFeed() ?? asked;
}

/** مشهد التصنيف: من اختيارنا، ويسبقه رقم AniList حين يصل بنره. */
export function faceOf(feed, world, genre) {
  const [ref, at = '50% 35%'] = FACES[world]?.[genre] ?? [];
  if (!ref) return null;
  const src = ref.startsWith('tt') ? imdbScene(ref) : feed?.faces?.[ref.slice(1)] ?? null;
  return src ? { src, at } : null;
}

const KIND_KEY = 'vantara.discover.kinds.v1', KIND_TTL = 30 * 86_400_000;
let kindAsk = null;
/** مشاهد أنواع المانجا الرسمية: طلب واحد في الشهر لكلها، ويُرجع المحفوظ إن تعذّر. `{ [رقم العمل]: رابط }` */
export function kindScenes({ storage = storageFor(KIND_KEY), now = Date.now(), ...opts } = {}) {
  const kept = readStore(storage, KIND_KEY);
  if (kept?.at && now - kept.at < KIND_TTL && KIND_FACES.every((id) => id in kept.art)) return Promise.resolve(kept.art);
  kindAsk ??= gql('query($ids:[Int]){Page(perPage:50){media(id_in:$ids){id bannerImage}}}', { ids: [...new Set(KIND_FACES)] }, { ...opts, priority: 'background' }).then((d) => {
    const got = new Map((d.Page?.media ?? []).map((m) => [m.id, officialArt(m.bannerImage)])), art = Object.fromEntries(KIND_FACES.map((id) => [id, got.get(id) ?? kept?.art?.[id] ?? null]));
    writeStore(storage, KIND_KEY, { at: now, art });
    return art;
  }).catch(() => kept?.art ?? {}).finally(() => { kindAsk = null; });
  return kindAsk;
}

/** ما يعرضه عالم: القوائم نفسها لكل العوالم، و«الكل» منسوج منها. */
export function worldOf(feed, world) {
  const f = (k) => feed?.[k] ?? [];
  if (world === 'anime') return { hero: f('aTrend'), top: f('aTop'), latest: f('aired'), pool: unique([...f('aTrend'), ...f('aTop'), ...f('aSeason'), ...f('aGems'), ...f('aFilm'), ...f('aShort')]) };
  if (world === 'manga') {
    // AniList لا يعرف مصادرك: ما سُئلت عنه ولم تجده لا يُعرض (lib/reach.js)
    const g = (k) => f(k).filter((x) => !unreachable(x.ref));
    return { hero: g('mTrend'), top: g('mTop'), latest: [], pool: unique([...g('mTrend'), ...g('mTop'), ...g('mKr'), ...g('mDone'), ...g('mGems')]) };
  }
  if (world === 'cinema') return { hero: weave(f('movies'), f('series')), top: byScore([...f('topMovies'), ...f('topSeries')]), latest: [], pool: unique([...weave(f('movies'), f('series')), ...weave(f('topMovies'), f('topSeries'))]) };
  const w = ['cinema', 'anime', 'manga'].map((k) => worldOf(feed, k));
  return { hero: weave(w[1].hero, w[0].hero, w[2].hero), top: weave(w[0].top, w[1].top, w[2].top).sort((a, b) => (b.score ?? 0) - (a.score ?? 0)), latest: f('aired'), pool: weave(...w.map((x) => x.pool)) };
}

/** القوائم الجاهزة لكل عالم. `key` اسمها الثابت، و`from` ما يعرضها فورًا من صفحة «اكتشف». وصفها يُحسب الآن: الموسم والسنة يتغيران. */
export function catalogSpecs(now = new Date()) {
  const { season, year } = seasonNow(now);
  const SEASON = { WINTER: 'شتاء', SPRING: 'ربيع', SUMMER: 'صيف', FALL: 'خريف' };
  return [
    { key: 'anime.season', from: 'aSeason', title: `أنمي ${SEASON[season]} ${year}`, note: 'ما يُعرض هذا الموسم', world: 'anime', filters: { season, year } },
    { key: 'anime.gems', from: 'aGems', title: 'جواهر مخفية', note: 'تقييم عالٍ وقليل من يعرفها', world: 'anime', sort: 'score', filters: { popMax: 70_000, popMin: 12_000 } },
    { key: 'anime.films', from: 'aFilm', title: 'أفلام الأنمي', note: 'سهرة واحدة تكفي', world: 'anime', filters: { format: 'MOVIE' } },
    { key: 'anime.short', from: 'aShort', title: 'تنتهي في 13 حلقة', note: 'مكتملة وقصيرة', world: 'anime', filters: { epMax: 14, format: 'TV', status: 'FINISHED' } },
    { key: 'manga.korean', from: 'mKr', title: 'مانهوا كورية', note: 'ملوّنة وتُقرأ نزولًا', world: 'manga', filters: { country: 'KR' } },
    { key: 'manga.done', from: 'mDone', title: 'مكتملة للنهاية', note: 'تقرؤها بلا انتظار', world: 'manga', filters: { status: 'FINISHED' } },
    { key: 'manga.gems', from: 'mGems', title: 'كنوز مانجا', note: 'تقييم عالٍ وقليل من يعرفها', world: 'manga', sort: 'score', filters: { popMax: 25_000, popMin: 5000 } },
    ...mangaKindSpecs(),
    { key: 'cinema.newMovies', from: 'newMovies', title: `أفلام ${year}`, note: 'جديد هذه السنة', world: 'cinema', type: 'movie', sort: 'newest' },
    { key: 'cinema.newSeries', from: 'newSeries', title: `مسلسلات ${year}`, note: 'جديد هذه السنة', world: 'cinema', type: 'series', sort: 'newest' },
    { key: 'cinema.topMovies', from: 'topMovies', title: 'أفلام القمة', note: 'أعلى المشهور تقييمًا على IMDb', world: 'cinema', type: 'movie', sort: 'score' },
    { key: 'cinema.topSeries', from: 'topSeries', title: 'مسلسلات القمة', note: 'أعلى المشهور تقييمًا على IMDb', world: 'cinema', type: 'series', sort: 'score' },
  ];
}
const FRONT = ['anime.season', 'cinema.newMovies', 'manga.korean', 'anime.gems', 'cinema.topSeries', 'manga.done'];
/** كتالوجات فانتارا: كل واحد باب لقائمة لا تنتهي، ومعه أول أعماله (أغلفة الباب). */
export function catalogsOf(feed, world, now = new Date()) {
  const all = catalogSpecs(now);
  const pick = world === 'all' ? FRONT.map((k) => all.find((c) => c.key === k)) : all.filter((c) => c.world === world);
  return pick.filter((c) => c.from).map(({ from, ...c }) => ({ ...c, items: feed?.[from] })).filter((c) => c.items?.length >= 3);
}

// ───── صفحة تصنيف أو كتالوج: بلا نهاية ─────
const TAGS = { Isekai: 'Isekai', 'Martial Arts': 'Martial Arts', Historical: 'Historical', 'School Life': 'School' };
const SORTS = { popular: 'POPULARITY_DESC', trending: 'TRENDING_DESC', score: 'SCORE_DESC', newest: 'START_DATE_DESC' };
const BROWSE_QUERY = `query($page:Int,$type:MediaType,$genres:[String],$tags:[String],$sort:[MediaSort],$status:MediaStatus,$format:MediaFormat,$notNovel:MediaFormat,$season:MediaSeason,$year:Int,$after:FuzzyDateInt,$before:FuzzyDateInt,$minScore:Int,$popMin:Int,$popMax:Int,$epMax:Int,$country:CountryCode,$rank:Int,$noTags:[String]){
Page(page:$page,perPage:30){pageInfo{hasNextPage} media(type:$type,isAdult:false,genre_in:$genres,tag_in:$tags,tag_not_in:$noTags,minimumTagRank:$rank,sort:$sort,status:$status,format:$format,format_not:$notNovel,season:$season,seasonYear:$year,startDate_greater:$after,startDate_lesser:$before,averageScore_greater:$minScore,popularity_greater:$popMin,popularity_lesser:$popMax,episodes_lesser:$epMax,countryOfOrigin:$country){${MEDIA}}}}`;

const NOT_FOR_ALL = ["Boys' Love", 'Yuri', "Teens' Love", 'Ero Guro', 'Incest', 'Nudity'];
/** متغيّرات طلب AniList من وصف القائمة. ما لم يُختر لا يُرسل. */
export function browseVars(spec, page = 1) {
  const f = spec.filters ?? {};
  const manga = spec.world === 'manga';
  const genres = f.genres ?? (spec.genre ? [spec.genre] : []);
  const vars = {
    page, type: manga ? 'MANGA' : 'ANIME', genres: genres.filter((g) => !TAGS[g]), tags: [...(f.tags ?? []), ...genres.filter((g) => TAGS[g]).map((g) => TAGS[g])],
    // نوع من أنواعنا: وسمه قوي فيه، وبلا ما لا يناسب الجميع
    ...(f.tags && { rank: 60, noTags: NOT_FOR_ALL }),
    sort: [SORTS[spec.sort] ?? SORTS.popular], status: f.status, format: f.format, notNovel: manga && !f.format ? 'NOVEL' : undefined,
    season: f.season, year: f.season ? f.year : undefined,
    after: !f.season && f.yearFrom ? f.yearFrom * 10_000 : undefined, before: !f.season && f.yearTo ? (f.yearTo + 1) * 10_000 : undefined,
    minScore: f.minScore ? Math.round(f.minScore * 10) - 1 : undefined,
    // «الأعلى تقييمًا» و«الأحدث» بلا حد شهرة تمتلئ بما لا يعرفه أحد
    popMin: f.popMin ?? (spec.sort === 'score' ? 15_000 : spec.sort === 'newest' ? 1500 : undefined), popMax: f.popMax, epMax: f.epMax, country: f.country,
  };
  return Object.fromEntries(Object.entries(vars).filter(([, v]) => v != null && !(Array.isArray(v) && !v.length)));
}

const cinemaPass = (f = {}, genres = []) => (x) => genres.every((g) => x.genres.includes(g) || !x.genres.length)
  && (!f.minScore || (x.score ?? 0) >= f.minScore) && (!f.yearFrom || (Number.parseInt(x.year, 10) || 0) >= f.yearFrom) && (!f.yearTo || (Number.parseInt(x.year, 10) || 9999) <= f.yearTo);

async function browseCinema(spec, page, { cinema = catalog } = {}) {
  const f = spec.filters ?? {};
  const genres = f.genres ?? (spec.genre ? [spec.genre] : []);
  const types = spec.type ? [spec.type] : ['movie', 'series'];
  if (spec.sort === 'score') {
    // ثلاث صفحات من الأشهر معًا ثم الترتيب بالتقييم: دفعة كبيرة تكفي ليكون أولها أعلاها حقًا
    const batch = await Promise.all(types.flatMap((t) => [0, 1, 2].map((i) => cinema(t, 'top', { genre: genres[0] ?? '', skip: ((page - 1) * 3 + i) * 50 }).catch(() => []))));
    const all = batch.flat();
    return { items: byScore(all.map(fromCinema).filter(Boolean)).filter(cinemaPass(f, genres)), hasNext: all.length > 0 && page < 12 };
  }
  const id = spec.sort === 'newest' ? 'year' : 'top';
  const ask = id === 'year' ? String(new Date().getFullYear() - (page - 1)) : genres[0] ?? '';
  // Cinemeta يرد 50 تقريبًا في الصفحة، ولا يقول إن بقي شيء: صفحة فارغة = النهاية. «الأحدث» يرجع سنة سنة
  const lists = await Promise.all(types.map((t) => cinema(t, id, { genre: ask, skip: id === 'year' ? 0 : (page - 1) * 50 })));
  const got = lists.map((l) => l.map(fromCinema).filter(Boolean));
  return { items: weave(...got).filter(cinemaPass(f, genres)), hasNext: got.some((l) => l.length > 0) && page < 40 };
}

/** صفحة من قائمة. «الكل» ينسج العوالم الثلاثة، وتعطل واحد لا يمنع الاثنين. */
export async function browse(spec, page = 1, opts = {}) {
  if (spec.world === 'all') {
    const got = await Promise.allSettled(['anime', 'cinema', 'manga'].map((world) => browse({ ...spec, world }, page, opts)));
    if (got.every((g) => g.status === 'rejected')) throw got[0].reason;
    return { items: weave(...got.map((g) => g.value?.items ?? [])), hasNext: got.some((g) => g.value?.hasNext) };
  }
  if (spec.world === 'cinema') return browseCinema(spec, page, opts);
  const data = await gql(BROWSE_QUERY, browseVars(spec, page), opts);
  // AniList يقارن بمتوسط داخلي غير المعروض: عمل يُعرض 7.9 كان يمر من «8 فأعلى»
  const floor = spec.filters?.minScore ?? 0;
  return { items: media(data.Page).filter((x) => !floor || (x.score ?? 0) >= floor), hasNext: Boolean(data.Page?.pageInfo?.hasNextPage) };
}

// ───── البحث ─────
const SEARCH_QUERY = `query($q:String){a:Page(perPage:18){media(type:ANIME,search:$q,isAdult:false,sort:[SEARCH_MATCH,POPULARITY_DESC]){${MEDIA}}} m:Page(perPage:18){media(type:MANGA,search:$q,format_not:NOVEL,isAdult:false,sort:[SEARCH_MATCH,POPULARITY_DESC]){${MEDIA}}}}`;
/** العوالم الثلاثة: طلب AniList واحد وبحث Cinemeta، وكل عالم يصل وحده (`onWorld`). */
export async function searchAll(q, { onWorld = () => {}, signal, loose = null, cinema = searchCinema, second = searchSecond, ...opts } = {}) {
  const ani = gql(SEARCH_QUERY, { q }, { signal, ...opts }).then(async (d) => {
    let anime = media(d.a, { search: true });
    // «ناروتو» أو خطأ إملائي: بحث الأنمي المتسامح الموجود، فقط حين لا يجد الأول شيئًا
    if (!anime.length && loose) anime = await loose(q).catch(() => []);
    onWorld('anime', rankResults(q, anime));
    onWorld('manga', rankResults(q, media(d.m, { search: true })));
  }).catch(async () => {
    // رفض AniList ليس انقطاعًا: فهرس ثانٍ يرد مكانه، و«تعذّر» حين يفشل الاثنان
    const d = signal?.aborted ? null : await second(q, { signal }).catch(() => null);
    for (const [w, page] of [['anime', d?.a], ['manga', d?.m]]) onWorld(w, page ? rankResults(q, media(page, { search: true })) : null);
  });
  const cine = cinema(q, { strict: true }).then((l) => onWorld('cinema', rankResults(q, unique(l.map(fromCinema).filter(Boolean)).slice(0, 24))), () => onWorld('cinema', null));
  await Promise.all([ani, cine]);
}

const norm = (s) => String(s ?? '').toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
/** الاسم أولًا، والشهرة تفرّق: «solo» يعني Solo Leveling لا فيلمًا باسم Solo لا يعرفه أحد، و«attack» يعني هجوم العمالقة. */
function closeness(want, x, i) {
  const names = [x.title, x.names?.romaji, ...(x.synonyms ?? [])].map(norm);
  return (names.includes(want) ? 70 : names.some((n) => n.startsWith(want)) ? 50 : names.some((n) => n.includes(want)) ? 20 : 0)
    + (x.popularity ? Math.log10(x.popularity + 1) * 6 : x.score ? Math.max(0, 22 - i * 3) : 0) + (x.wide ? 4 : 0) - i;
}
/** نتائج عالم بترتيب ما يقصده الباحث. Cinemeta يرتّب بالشهرة أصلًا، فيبقى ترتيبه إلا لمطابقة أوضح. */
export const rankResults = (q, list) => { const want = norm(q); return (list ?? []).map((x, i) => [closeness(want, x, i), i, x]).sort((a, b) => b[0] - a[0] || a[1] - b[1]).map(([, , x]) => x); };
/** أقرب نتيجة بين العوالم، أو null إن لم يقترب شيء فعلًا. */
export function bestMatch(q, groups) {
  const want = norm(q);
  let best = null, top = 40;
  for (const list of Object.values(groups)) (list ?? []).slice(0, 6).forEach((x, i) => { const s = closeness(want, x, i); if (s >= top) { top = s; best = x; } });
  return best;
}

// ───── لأنك تتابع ─────
const REL = `recommendations(perPage:14,sort:RATING_DESC){nodes{mediaRecommendation{${MEDIA}}}}`;
/** ترشيحات بذرة واحدة من مكتبتك: AniList لما يشبه الأنمي والمانجا، وتصنيف العمل في Cinemeta للسينما. */
export async function related(seed, { storage = storageFor(RELATED_KEY), now = Date.now(), ...opts } = {}) {
  const saved = readStore(storage, RELATED_KEY) ?? {};
  const hit = saved[seed.ref];
  if (hit && hit.rules === CLEAN_RULES && now - hit.at < RELATED_TTL) return hit;
  let out;
  if (seed.kind === 'cinema') {
    const id = seed.ref.split(':')[1];
    const type = seed.type ?? 'series';
    const m = await (opts.detail ?? cinemaDetail)(type, id).then((x) => x ?? (opts.detail ?? cinemaDetail)('movie', id));
    const base = fromCinema(m);
    if (!base?.genres.length) return null;
    const genre = base.genres.find((g) => g !== 'Drama') ?? base.genres[0];
    const list = await (opts.cinema ?? catalog)(m.type, 'top', { genre });
    out = { seed: base, genre, items: byScore(list.map(fromCinema).filter((x) => x && x.ref !== seed.ref)).slice(0, 14) };
  } else {
    const anime = seed.kind === 'anime';
    const by = anime ? 'id:$id' : 'search:$q,format_not:NOVEL';
    const d = await gql(`query(${anime ? '$id:Int' : '$q:String'}){Media(${by},type:${anime ? 'ANIME' : 'MANGA'},isAdult:false){${MEDIA} ${REL}}}`,
      anime ? { id: Number(seed.ref.split(':')[1]) } : { q: seed.title }, { ...opts, priority: 'background' });
    const base = fromAnilist(d.Media);
    if (!base) return null;
    out = { seed: base, items: unique((d.Media.recommendations?.nodes ?? []).map((n) => n.mediaRecommendation).filter((m) => m?.type === d.Media.type || (m && !m.type)).map((m) => fromAnilist(m)).filter(Boolean), new Set([seed.ref])).slice(0, 14) };
  }
  if (out.items.length < 4) return null;
  out.at = now; out.rules = CLEAN_RULES;
  const keep = Object.entries({ ...saved, [seed.ref]: out }).sort(([, a], [, b]) => b.at - a.at).slice(0, 4);
  writeStore(storage, RELATED_KEY, Object.fromEntries(keep));
  return out;
}
