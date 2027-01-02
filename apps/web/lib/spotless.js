/**
 * بوابة «إنجليزي فقط»: لا عمل وسخ نهائيًا (المالك، 2 يناير 2027: «أهم شي مابي عمل وسخ نهائي أبدًا»).
 *
 * فلتر القوائم (adult-filter.js) يحجب ما عُرف أنه وسخ. هنا العكس: لا يدخل إلا ما شُهد له، وأي شك أو صمت يعني لا يظهر.
 *   1. AniList: التصنيفات **والوسوم** (Nudity وسم لا تصنيف، فكان يفوت)، وكل الأعمال التي تحمل الاسم نفسه نظيفة، لا أحدها.
 *   2. MangaDex: درجته «safe» وحدها. «suggestive» ليست نظيفة، وما ليس عنده لا يدخل. يُربط برقم AniList لا بالاسم.
 *   3. صفحة العمل في مصدره: تصنيفاتها وقصتها.
 * قيس على 353 عملًا حقيقيًا (2 يناير 2027): من 97 إباحيًا و132 مثيرًا لم يمر واحد، ومر 45 من 124 نظيفًا. الرفض الزائد مقصود.
 * تغيير أي قاعدة يرفع RULES، فيُعاد الحكم على كل ما حُفظ.
 */
import { adultGenre, adultTitle, ecchiGenre } from './adult-filter.js';
import { anilistFetch } from './anilist.js';
import { normalizeTitle } from './catalog.js';
import { dexFetch } from './dex-fetch.js';

export const RULES = 1;
const fold = (s) => String(s ?? '').normalize('NFKC').toLowerCase().replace(/[’'`]/g, '').replace(/[_\-–—]+/g, ' ').replace(/\s+/g, ' ').trim();

/** وسوم AniList خارج باب «Sexual Content» (وهو محجوب كله بتصنيفه). بأي درجة: وسم بعشرة بالمئة يكفي للشك. */
const TAGS = new Set([
  'nudity', 'boys love', 'yuri', 'teens love', 'cheating', 'female harem', 'male harem', 'mixed gender harem', 'incest', 'inseki', 'polyamorous',
  'ero guro', 'psychosexual', 'lgbtq+ themes', 'bisexual', 'transgender', 'femboy', 'gender bending', 'crossdressing', 'succubus', 'oiran',
]);
/** تصنيفات المواقع ووسوم MangaDex. */
const GENRES = new Set([
  'ecchi', 'hentai', 'mature', 'adult', 'smut', 'harem', 'reverse harem', 'gender bender', 'genderswap', 'crossdressing', 'sexual violence', 'sexual', 'incest', 'ntr', 'netorare',
  'cheating', 'cheating/infidelity', 'infidelity', 'adultery', 'boys love', 'girls love', 'shounen ai', 'shoujo ai', 'yaoi', 'yuri', 'bl', 'gl', 'loli', 'shota', 'lolicon', 'shotacon', 'nudity',
  'fan service', 'fanservice', 'suggestive', 'erotica', 'omegaverse', 'milf', 'prostitution', 'monster girls', 'doujinshi', 'lgbtq+', 'lgbtq', 'lgbt', '18+', 'r 18', 'seinen(m)',
  'إيتشي', 'ايتشي', 'حريم', 'ناضج', 'للكبار', 'للبالغين',
]);
/** كلمات في القصة نفسها. القصة يكتبها الناشر، فما فيها منه وصف للعمل لا تهمة. */
const STORY = /\b(?:sex(?:ual(?:ly|ity)?|y|es)?|erotic\w*|nud(?:e|ity|es)|naked|lewd\w*|pervert\w*|seduc\w*|prostitut\w*|brothels?|gigolo|porn\w*|rap(?:e|ed|es|ist)|harems?|one[\s-]night stand|virginity|lust\w*|aphrodisiac|18\s?\+|r-?18|mature (?:content|audiences?|readers?)|boys[’']? love|girls[’']? love|yaoi|yuri|ecchi|hentai|smut)\b/i;

const listOf = (genre) => (Array.isArray(genre) ? genre : String(genre ?? '').split(/[,،;|•]/)).map((g) => fold(typeof g === 'string' ? g : g?.name)).filter(Boolean);
const dirtyGenre = (genre) => listOf(genre).find((g) => GENRES.has(g)) ?? (adultGenre(genre) ? 'adult_genre' : ecchiGenre(genre) ? 'ecchi' : null);

/** لماذا لا يُقبل هذا العمل من AniList، أو null. */
export function mediaStain(m) {
  if (!m) return 'unknown';
  if (m.isAdult !== false) return 'adult';
  const genre = dirtyGenre(m.genres);
  if (genre) return `genre:${genre}`;
  // بلا وسوم واحدة: لم يصنفه أحد بعد، فلا يُعرف حاله
  if (!Array.isArray(m.tags) || !(m.genres?.length || m.tags.length)) return 'undescribed';
  const tag = m.tags.find((t) => t?.isAdult || fold(t?.category) === 'sexual content' || TAGS.has(fold(t?.name)));
  if (tag) return `tag:${fold(tag.name)}`;
  const names = [m.title?.english, m.title?.romaji, ...(m.synonyms ?? [])];
  if (names.some(adultTitle)) return 'title';
  return STORY.test(String(m.description ?? '').replace(/<[^>]+>/g, ' ')) ? 'story' : null;
}

/**
 * حكم عنوان من نتائج بحث AniList: كل عمل يحمل الاسم نظيف، وإلا فلا. المقبول أشهرها.
 * @returns {{ media: object } | { why: string }}
 */
export function judgeTitle(title, candidates) {
  const key = normalizeTitle(title);
  const named = (candidates ?? []).filter((m) => m?.format !== 'NOVEL' && [m?.title?.romaji, m?.title?.english, m?.title?.native, ...(m?.synonyms ?? [])].some((n) => n && normalizeTitle(n) === key));
  if (!key || !named.length) return { why: 'unknown' };
  for (const m of named) { const why = mediaStain(m); if (why) return { why }; }
  return { media: [...named].sort((a, b) => (b.popularity ?? 0) - (a.popularity ?? 0))[0] };
}

const FIELDS = 'id format isAdult genres tags { name category isAdult } title { romaji english native } synonyms description(asHtml: false) countryOfOrigin status chapters popularity averageScore startDate { year } coverImage { extraLarge large color } bannerImage';
async function within(ms, run) {
  const controller = new AbortController(), timer = setTimeout(() => controller.abort(), ms);
  try { return await run(controller.signal); } finally { clearTimeout(timer); }
}

/** حكم AniList لعشرة عناوين في طلب واحد. يرمي إن لم يردّ: الصمت ليس شهادة. */
export async function askAniList(titles, { fetchImpl = anilistFetch, timeoutMs = 15_000 } = {}) {
  const names = [...new Set(titles.filter(Boolean))].slice(0, 10), out = new Map();
  if (!names.length) return out;
  const query = `query (${names.map((_, i) => `$q${i}: String!`).join(', ')}) { ${names.map((_, i) => `p${i}: Page(perPage: 6) { media(search: $q${i}, type: MANGA) { ${FIELDS} } }`).join(' ')} }`;
  const body = await within(timeoutMs, async (signal) => {
    const res = await fetchImpl('https://graphql.anilist.co', { method: 'POST', signal, headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ query, variables: Object.fromEntries(names.map((n, i) => [`q${i}`, n])) }) });
    if (!res.ok) throw Object.assign(new Error(`anilist_${res.status}`), { status: res.status });
    return res.json();
  });
  if (!body?.data) throw new Error('anilist_no_data');
  names.forEach((n, i) => { const list = body.data[`p${i}`]?.media; if (Array.isArray(list)) out.set(n, judgeTitle(n, list)); });
  return out;
}

const RATINGS = ['safe', 'suggestive', 'erotica', 'pornographic'];
/**
 * شهادة MangaDex لعمل عرفنا رقمه في AniList. null: ليس عنده. يرمي إن لم يردّ.
 * @returns {Promise<{ why: string|null, arabic: boolean, names: string[] }|null>}
 */
export async function askMangaDex(title, officialId, { fetchImpl = dexFetch, timeoutMs = 10_000 } = {}) {
  const url = new URL('https://api.mangadex.org/manga');
  url.searchParams.set('title', String(title).trim());
  url.searchParams.set('limit', '15');
  // كل الدرجات: عمل درجته أعلى يجب أن يُرى فيُرفض، لا أن يغيب فيبدو مجهولًا
  for (const r of RATINGS) url.searchParams.append('contentRating[]', r);
  const data = await within(timeoutMs, async (signal) => {
    const res = await fetchImpl(url.toString(), { signal, headers: { Accept: 'application/json' } });
    if (!res?.ok) throw Object.assign(new Error(`mangadex_${res?.status}`), { status: res?.status });
    return res.json();
  });
  if (!Array.isArray(data?.data)) throw new Error('mangadex_no_data');
  const key = normalizeTitle(title);
  const all = data.data.map((m) => m?.attributes ?? {}).map((a) => ({
    rating: a.contentRating, al: Number(a.links?.al) || null, tags: (a.tags ?? []).map((t) => t?.attributes?.name?.en ?? ''), languages: a.availableTranslatedLanguages ?? [],
    names: [...Object.values(a.title ?? {}), ...(a.altTitles ?? []).flatMap((t) => Object.values(t ?? {}))].filter((n) => typeof n === 'string' && n.trim()),
    arabicNames: (a.altTitles ?? []).map((t) => t?.ar).filter(Boolean),
  }));
  const linked = all.filter((m) => m.al && m.al === officialId), named = all.filter((m) => m.names.some((n) => normalizeTitle(n) === key));
  const mine = linked.length ? linked : named;
  if (!mine.length) return null;
  // نسخة «رسمية ملونة» أو دوجين بالاسم نفسه برقم غيره لا يدين العمل؛ وما لا رقم له وهو بالاسم نفسه يدينه
  const suspects = [...new Set([...mine, ...named.filter((m) => !m.al)])];
  const bad = suspects.map((m) => (m.rating !== 'safe' ? `dex:${m.rating ?? 'unrated'}` : dirtyGenre(m.tags) ? `dex:${dirtyGenre(m.tags)}` : null)).find(Boolean) ?? null;
  return { why: bad, arabic: mine.some((m) => m.languages.includes('ar')), names: [...new Set(mine.flatMap((m) => m.arabicNames))].slice(0, 2) };
}

/** شهادة صفحة العمل في مصدره: التصنيفات، والعنوان، والقصة. */
export function sourceStain(manga) {
  if (!manga) return 'unread';
  const genre = dirtyGenre(manga.genre ?? manga.genres);
  if (genre) return `source:${genre}`;
  if (adultTitle(manga.title)) return 'source:title';
  return STORY.test(String(manga.description ?? '')) ? 'source:story' : null;
}
