/** تقييم المانجا من AniList فقط عند مطابقة عنوان العمل نفسه بثقة. */
import { anilistFetch } from './anilist.js';
import { normalizeTitle } from './catalog.js';
import { dexFetch } from './dex-fetch.js';
import { adultGenre, adultMedia, dirtyEcchiGenre, suggestiveMedia } from './adult-filter.js';


const MANGA_GENRES = new Set(['Action','Adventure','Comedy','Drama','Ecchi','Fantasy','Horror','Mahou Shoujo','Mecha','Music','Mystery','Psychological','Romance','Sci-Fi','Slice of Life','Sports','Supernatural','Thriller']);
const MANGA_TAGS = { Isekai: 'Isekai', 'Martial Arts': 'Martial Arts', Historical: 'Historical', 'School Life': 'School' };

/** An AniList catalogue item keeps the same identity as the manga home. Actual chapters still use installed sources. */
export function mangaMetadata(m) {
  const title = m.title?.english || m.title?.romaji || m.title?.native;
  const key = normalizeTitle(title);
  if (!title || !key) return null;
  return {
    id: `ext:${key}`, title: { english: title, romaji: m.title?.romaji, native: m.title?.native },
    synonyms: m.synonyms ?? [], coverImage: m.coverImage, bannerImage: m.coverImage?.large,
    wideBanner: m.bannerImage ?? null, genres: m.genres ?? [], status: m.status,
    popularity: m.popularity, averageScore: m.averageScore, chapters: m.chapters, staff: { edges: [] },
    _metaId: m.id, _work: { key, title, thumbnailUrl: m.coverImage?.large ?? null, editions: [] },
  };
}

/** True genre/tag catalogue independent of installed manga extensions; never disguise source absence as no manga. */
export async function fetchMangaGenre(genre, { page = 1, fetchImpl = anilistFetch, timeoutMs = 12_000 } = {}) {
  if (typeof genre !== 'string' || !genre.trim()) return fetchMangaPopular({page,fetchImpl,timeoutMs});
  const byGenre = MANGA_GENRES.has(genre);
  const value = byGenre ? genre : (MANGA_TAGS[genre] ?? genre);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl('https://graphql.anilist.co', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        query: `query ($page: Int, $value: String) { Page(page: $page, perPage: 24) { pageInfo { hasNextPage }
          media(type: MANGA, sort: POPULARITY_DESC, isAdult: false, format_not: NOVEL, ${byGenre ? 'genre' : 'tag'}: $value) {
            id format title { english romaji native } synonyms coverImage { extraLarge large }
            bannerImage genres tags { name rank } popularity averageScore status chapters isAdult
          } } }`,
        variables: { page, value },
      }),
    });
    if (!response.ok) throw new Error(`anilist_genre_${response.status}`);
    const data = (await response.json())?.data?.Page;
    if (!Array.isArray(data?.media)) throw new Error('anilist_genre_no_data');
    const seen = new Set();
    const items = data.media
      .filter((m) => !adultMedia(m) && !suggestiveMedia(m) && m.format !== 'NOVEL')
      .map(mangaMetadata).filter((m) => m && !seen.has(m.id) && seen.add(m.id));
    return { items, hasNextPage: Boolean(data.pageInfo?.hasNextPage), page };
  } finally { clearTimeout(timer); }
}

/** Global readership, cached by the caller as a stable ranking snapshot. */
export async function fetchMangaPopular({ page = 1, fetchImpl = anilistFetch, timeoutMs = 12_000 } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl('https://graphql.anilist.co', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({ query: `query ($page: Int) { Page(page: $page, perPage: 24) { pageInfo { hasNextPage }
        media(type: MANGA, sort: POPULARITY_DESC, isAdult: false, format_not: NOVEL) { id format title { english romaji native } synonyms
          coverImage { extraLarge large } bannerImage genres tags { name rank } popularity averageScore status chapters isAdult } } }`, variables: { page } }),
    });
    if (!response.ok) throw new Error(`anilist_${response.status}`);
    const data = (await response.json())?.data?.Page;
    if (!data?.media) throw new Error('anilist_no_popularity');
    // الرواية الخفيفة ليست بطاقة مانجا: باسم مانجاها نفسه كانت تصير بطاقة ثانية بمرجع واحد
    const items = data.media.filter((m) => !adultMedia(m) && !suggestiveMedia(m) && m.format !== 'NOVEL').map(mangaMetadata).filter((w, i, all) => w && all.findIndex((x) => x.id === w.id) === i);
    return { items, hasNextPage: Boolean(data.pageInfo?.hasNextPage), page };
  } catch (primaryError) {
    // A provider outage must not turn global popularity back into source ranking.
    const url = `https://kitsu.io/api/edge/manga?sort=-userCount&page[limit]=24&page[offset]=${(page - 1) * 24}`;
    const response = await fetchImpl(url, { signal: AbortSignal.timeout(timeoutMs), headers: { Accept: 'application/vnd.api+json' } });
    if (!response.ok) throw primaryError;
    const data = await response.json();
    if (!Array.isArray(data.data)) throw primaryError;
    const items = data.data.filter((m) => m.attributes && !['R18', 'R18+'].includes(m.attributes.ageRating)).map((m) => {
      const a = m.attributes, title = a.titles?.en || a.canonicalTitle, key = normalizeTitle(title);
      const cover = a.posterImage?.original || a.posterImage?.large || a.posterImage?.medium || null;
      return { id: `ext:${key}`, title: { english: title, romaji: a.titles?.en_jp }, coverImage: { large: cover, extraLarge: cover },
        genres: [], status: a.status, popularity: a.userCount, chapters: a.chapterCount, staff: { edges: [] },
        _work: { key, title, thumbnailUrl: cover, editions: [] } };
    }).filter((w) => w.title.english && w._work.key);
    return { items, page, hasNextPage: Boolean(data.links?.next) };
  } finally { clearTimeout(timer); }
}

export function matchMangaRating(title, candidates) {
  const key = normalizeTitle(title);
  if (!key) return null;
  const named = (candidates ?? []).filter((m) =>
    [m.title?.romaji, m.title?.english, m.title?.native, ...(m.synonyms ?? [])]
      .some((candidate) => normalizeTitle(candidate) === key));
  // العمل نفسه (بالاسم، بلا لبس) للكبار في AniList: البطاقة تُحجب لا تُقيَّم
  if (named.length === 1 && adultMedia(named[0])) return { id: named[0].id, adult: true };
  if (named.length === 1 && suggestiveMedia(named[0])) return { id: named[0].id, suggestive: true };
  const matches = named.filter((m) => !m.isAdult);
  if (matches.length !== 1) return null;
  const m = matches[0];
  const score = Number(m.averageScore);
  if (!Number.isFinite(score) || score <= 0 || score > 100) return null;
  return { id: m.id, score: Math.round(score) / 10 };
}

/**
 * فن العمل الرسمي من AniList للعمل نفسه (المطابقة نفسها: الاسم بلا لبس، وليس للكبار): الغلاف بأعلى دقة
 * والبنر العريض. هذا المصدر الرئيسي لأغلفة المانجا وبنراتها؛ غلاف المصدر يأتي بعده إلا إن كان أعلى جودة.
 * @returns {{ cover: string|null, banner: string|null, color: string|null }|null}
 */
const KIN = ['ADAPTATION', 'PARENT', 'PREQUEL', 'SEQUEL', 'SIDE_STORY', 'ALTERNATIVE', 'SOURCE', 'SPIN_OFF'];
/**
 * بنر من قريب رسمي: أنمي المانجا أولًا، ثم أجزاؤها. مانجا بلا بنر كانت تظهر ضبابًا وبنر أنميها موجود (المالك، 31 ديسمبر 2026: «عشان ما
 * في عمل يكون كذا مغبش»). من عينة 350 عملًا: 65% لها بنر، و72% مع أقاربها. ظهور شخصية في عمل آخر ليس قرابة.
 */
export function kinBanner(m) {
  const near = (m?.relations?.edges ?? []).filter((e) => e?.node?.bannerImage && KIN.includes(e.relationType));
  const rank = (e) => KIN.indexOf(e.relationType) - (e.node.type === 'ANIME' ? 0.5 : 0);
  return near.sort((a, b) => rank(a) - rank(b))[0]?.node.bannerImage ?? null;
}
export function matchMangaArt(title, candidates) {
  const key = normalizeTitle(title);
  if (!key) return null;
  const clean = (candidates ?? []).filter((m) => !adultMedia(m)), is = (names) => names.some((c) => normalizeTitle(c) === key);
  // الاسم الرسمي قبل البديل: رواية جانبية تضع «My Hero Academia» في أسمائها البديلة كانت تجعل الاسم غامضًا، فيبقى أشهر الأعمال بلا فنه
  const official = clean.filter((m) => is([m.title?.romaji, m.title?.english, m.title?.native]));
  const named = official.length ? official : clean.filter((m) => is(m.synonyms ?? []));
  if (named.length !== 1) return null;
  const m = named[0];
  const cover = m.coverImage?.extraLarge || m.coverImage?.large || null;
  const banner = m.bannerImage || kinBanner(m);
  if (!cover && !banner) return null;
  return { id: m.id, cover, banner, color: m.coverImage?.color || null };
}

/**
 * هوية العمل الرسمية (ID1، ID2): معرّف AniList وأسماؤه، فقط حين تكون المطابقة مؤكدة. الحارس: عمل واحد بالضبط يحمل هذا
 * الاسم بين النتائج (غموض ⇒ لا دليل)، ولا رواية (رواية وأصلها لا يُدمجان: الاسم نفسه والعمل غيره).
 * @returns {{ id: number, names: string[] }|null}
 */
export function matchMangaIdentity(title, candidates) {
  const key = normalizeTitle(title);
  if (!key) return null;
  const named = (candidates ?? []).filter((m) =>
    [m.title?.romaji, m.title?.english, m.title?.native, ...(m.synonyms ?? [])].some((c) => normalizeTitle(c) === key));
  if (named.length !== 1 || !Number.isFinite(named[0].id) || named[0].format === 'NOVEL') return null;
  const m = named[0];
  const names = [...new Set([m.title?.romaji, m.title?.english, m.title?.native, ...(m.synonyms ?? [])].filter((n) => typeof n === 'string' && n.trim()))];
  return { id: m.id, names };
}

/**
 * اسمٌ يحمله أكثر من عمل في AniList (غير الروايات): «Naruto» السلسلة والفصل التجريبي، «Monster» لمؤلفين. الاسم وحده
 * لا يفرّقها، فلا يُدمج به بين مصدرين (بلاغ المالك: «0% دمج خاطئ»). المقياس: 63 دمجًا خاطئًا من هذا وحده.
 */
export function mangaNameAmbiguous(title, candidates) {
  const key = normalizeTitle(title);
  if (!key) return false;
  const ids = new Set((candidates ?? []).filter((m) => m?.format !== 'NOVEL' && Number.isFinite(m?.id) &&
    [m.title?.romaji, m.title?.english, m.title?.native, ...(m.synonyms ?? [])].some((c) => normalizeTitle(c) === key)).map((m) => m.id));
  return ids.size > 1;
}

/**
 * حكم المحتوى الرسمي لعنوان (قرار المالك، 22 نوفمبر: «ما لا يُعرف حاله لا يُعرض حتى يُتحقق منه»):
 * `adult` عمل واحد بهذا الاسم وهو للكبار أو إيتشي بتصنيف يوحي بوساخة، `ecchi` إيتشي نظيف البقية (للبحث المقصود)،
 * `clean` نظيف، `unknown` لا عمل بهذا الاسم أو اسم مشترك بين أعمال أحدها للكبار (لا يُحكم له).
 */
export function mangaContentVerdict(title, candidates) {
  const key = normalizeTitle(title);
  if (!key) return 'unknown';
  const named = (candidates ?? []).filter((m) => m?.format !== 'NOVEL'
    && [m.title?.romaji, m.title?.english, m.title?.native, ...(m.synonyms ?? [])].some((c) => normalizeTitle(c) === key));
  if (!named.length) return 'unknown';
  const dirty = (m) => adultMedia(m) || dirtyEcchiGenre(m.genres);
  if (named.some(dirty)) return named.length === 1 ? 'adult' : 'unknown';
  return named.some((m) => suggestiveMedia(m)) ? 'ecchi' : 'clean';
}

/**
 * استعلام واحد لثمانية عناوين بدل طلب لكل بطاقة، مع مهلة واضحة: التقييم والفن الرسمي معًا، فلا طلب ثانٍ للفن.
 * @returns {Promise<Map<string, { rating: object|null, art: object|null }>>}
 */
export async function fetchMangaMatches(titles, { fetchImpl = anilistFetch, timeoutMs = 12_000 } = {}) {
  const names = [...new Set(titles.filter(Boolean))].slice(0, 20);
  const output = new Map(names.map((title) => [title, { rating: null, art: null, identity: null }]));
  if (!names.length) return output;
  const variables = Object.fromEntries(names.map((name, i) => [`q${i}`, name]));
  const args = names.map((_, i) => `$q${i}: String!`).join(', ');
  // AniList يرفض ما كلفته فوق 500 حقل (400 بلا رد): 20 عنوانًا × 25 حقلًا = 500 بالضبط. حقل واحد زائد أسقط أغلفة كل دفعة كاملة (2 يناير 2027)
  // بلا isAdult:false: عمل للكبار يجب أن يُعرف فيُحجب، لا أن يختفي من البحث فيبقى في القائمة
  const pages = names.map((_, i) => `p${i}: Page(perPage: 5) { media(search: $q${i}, type: MANGA) { id format title { romaji english native } synonyms averageScore isAdult genres tags { name rank } coverImage { extraLarge color } bannerImage relations { edges { relationType node { type bannerImage } } } } }`).join(' ');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl('https://graphql.anilist.co', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ query: `query (${args}) { ${pages} }`, variables }), signal: controller.signal,
    });
    if (!response.ok) throw new Error(`anilist_${response.status}`);
    const body = await response.json();
    if (!body?.data) throw new Error('anilist_no_data');
    names.forEach((title, i) => {
      const media = body.data[`p${i}`]?.media;
      const art = matchMangaArt(title, media);
      output.set(title, { rating: matchMangaRating(title, media), art, genres: (art && media?.find((m) => m.id === art.id)?.genres) ?? [], identity: matchMangaIdentity(title, media), ambiguous: mangaNameAmbiguous(title, media), verdict: mangaContentVerdict(title, media) });
    });
    return output;
  } finally {
    clearTimeout(timer);
  }
}

/** التقييم وحده (للمستدعين القدامى). */
export async function fetchMangaRatings(titles, options = {}) {
  const found = await fetchMangaMatches(titles, options);
  return new Map([...found].map(([title, m]) => [title, m.rating]));
}

/**
 * هوية عمل باسمه العربي من MangaDex (مهمة التكرار، 22 نوفمبر): AniList لا يعرف الأسماء العربية، وMangaDex يعرفها
 * (altTitles بالعربي) ويربط عمله برقم AniList (`links.al`). الحارس كحارس AniList: عمل واحد بالضبط يحمل هذا الاسم بعد
 * التطبيع، وله رقم، وليس للكبار. وإلا لا دليل.
 * @returns {Promise<{ id: number, names: string[] }|null>}
 */
export async function fetchMangaDexIdentity(title, { fetchImpl = dexFetch, timeoutMs = 8000 } = {}) {
  const key = normalizeTitle(title);
  if (!key || typeof fetchImpl !== 'function') return null;
  const url = new URL('https://api.mangadex.org/manga');
  url.searchParams.set('title', String(title).trim());
  url.searchParams.set('limit', '10');
  for (const r of ['safe', 'suggestive']) url.searchParams.append('contentRating[]', r);
  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = setTimeout(() => controller?.abort(), timeoutMs);
  try {
    const res = await fetchImpl(url.toString(), { signal: controller?.signal, headers: { Accept: 'application/json' } });
    if (!res?.ok) return null;
    const data = await res.json();
    const named = (data?.data ?? []).map((m) => {
      const a = m?.attributes ?? {};
      const names = [...Object.values(a.title ?? {}), ...(a.altTitles ?? []).flatMap((t) => Object.values(t ?? {}))].filter((n) => typeof n === 'string' && n.trim());
      const al = Number(a.links?.al);
      const tags = (a.tags ?? []).map((t) => t?.attributes?.name?.en ?? '');
      return { names, al: Number.isSafeInteger(al) && al > 0 ? al : null, adult: adultGenre(tags) || dirtyEcchiGenre(tags) };
    }).filter((m) => m.names.some((n) => normalizeTitle(n) === key));
    if (named.length !== 1 || !named[0].al || named[0].adult) return null;
    return { id: named[0].al, names: [...new Set(named[0].names)] };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * أغلفة مجلدات العمل الحقيقية من MangaDex، بترتيبها: بها يُملأ مكان المشهد لعمل لا بنر له ولا لأقاربه. الحارس نفسه: رقم AniList للعمل، أو
 * عمل واحد بالضبط بهذا الاسم، وليس للكبار.
 * @returns {Promise<string[]>}
 */
export async function fetchMangaVolumes(title, { officialId = null, limit = 8, fetchImpl = dexFetch, timeoutMs = 8000 } = {}) {
  const key = normalizeTitle(title);
  if (!key || typeof fetchImpl !== 'function') return [];
  const controller = new AbortController(), timer = setTimeout(() => controller.abort(), timeoutMs);
  const get = async (path, params) => {
    const url = new URL(`https://api.mangadex.org/${path}`);
    for (const [k, v] of params) url.searchParams.append(k, v);
    const res = await fetchImpl(url.toString(), { signal: controller.signal, headers: { Accept: 'application/json' } });
    return res?.ok ? (await res.json())?.data ?? [] : [];
  };
  try {
    const found = (await get('manga', [['title', String(title).trim()], ['limit', '10'], ['contentRating[]', 'safe'], ['contentRating[]', 'suggestive']])).map((m) => {
      const a = m?.attributes ?? {}, tags = (a.tags ?? []).map((t) => t?.attributes?.name?.en ?? '');
      return { id: m.id, al: Number(a.links?.al) || null, clean: !adultGenre(tags) && !dirtyEcchiGenre(tags), names: [...Object.values(a.title ?? {}), ...(a.altTitles ?? []).flatMap((t) => Object.values(t ?? {}))] };
    });
    const same = found.filter((m) => m.names.some((n) => normalizeTitle(n) === key));
    const hit = (officialId && found.find((m) => m.al === officialId)) || (same.length === 1 ? same[0] : null);
    if (!hit?.clean || !/^[0-9a-f-]{36}$/.test(hit.id)) return [];
    const seen = new Set(), out = [];
    for (const c of await get('cover', [['manga[]', hit.id], ['limit', '40'], ['order[volume]', 'asc']])) {
      const { volume, fileName } = c?.attributes ?? {}, at = volume ?? fileName;
      if (!/^[\w-]+\.(?:jpe?g|png|webp|gif)$/i.test(fileName ?? '') || seen.has(at)) continue;
      seen.add(at);
      out.push(`https://uploads.mangadex.org/covers/${hit.id}/${fileName}.512.jpg`);
      if (out.length === limit) break;
    }
    return out;
  } catch { return []; } finally { clearTimeout(timer); }
}

/**
 * أسماء العمل الأخرى كما يعرفها MangaDex، العربي أولًا ثم اللاتيني (مهمة الإضافات في البطاقة العامة، 22 نوفمبر؛ واتسعت للإنجليزي بعد بلاغ
 * المالك، 2 يناير 2027: «لا فصول متاحة» لعمل يسمّيه كل موقع باسم: «Pick up a Grimoire, Become a Mage» و«A Grimoire Changed My Fate»).
 * الحارس رقم AniList للعمل (`links.al` = رقمه)، أو صفحة بلا رقم تحمل اسمه الأصلي بحروفه (`native`)، أو، بلا رقم عندنا، عمل واحد بالضبط
 * بهذا الاسم. للكبار لا شيء.
 * @returns {Promise<string[]>}
 */
export async function fetchMangaDexNames(title, { officialId = null, native = null, fetchImpl = dexFetch, timeoutMs = 8000 } = {}) {
  const key = normalizeTitle(title);
  if (!key || typeof fetchImpl !== 'function') return [];
  const url = new URL('https://api.mangadex.org/manga');
  url.searchParams.set('title', String(title).trim());
  url.searchParams.set('limit', '10');
  for (const r of ['safe', 'suggestive']) url.searchParams.append('contentRating[]', r);
  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = setTimeout(() => controller?.abort(), timeoutMs);
  try {
    const res = await fetchImpl(url.toString(), { signal: controller?.signal, headers: { Accept: 'application/json' } });
    if (!res?.ok) return [];
    const all = ((await res.json())?.data ?? []).map((m) => {
      const a = m?.attributes ?? {};
      const names = [...Object.values(a.title ?? {}), ...(a.altTitles ?? []).flatMap((t) => Object.values(t ?? {}))].filter((n) => typeof n === 'string' && n.trim());
      const tags = (a.tags ?? []).map((t) => t?.attributes?.name?.en ?? '');
      return { names, al: Number(a.links?.al) || null, adult: adultGenre(tags) || dirtyEcchiGenre(tags) };
    });
    const own = normalizeTitle(native ?? ''), linked = all.filter((m) => m.al === officialId);
    const pick = !Number.isSafeInteger(officialId) ? all.filter((m) => m.names.some((n) => normalizeTitle(n) === key))
      : linked.length ? linked : all.filter((m) => !m.al && own && m.names.some((n) => normalizeTitle(n) === own));
    if (pick.length !== 1 || pick[0].adult) return [];
    const names = [...new Set(pick[0].names.map((n) => n.trim()))], arabic = names.filter((n) => /[؀-ۿ]/.test(n));
    return [...arabic, ...names.filter((n) => /^[\x20-\x7e\u2018-\u201d]+$/.test(n))].slice(0, 12);
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}
