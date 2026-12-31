import { isNudeWork } from './nudity-gate.js';
import { isRemovedAny } from './removed-works.js';
import { officialArt } from './official-art.js';
/**
 * بيانات أعمال VANTARA CINEMA: Cinemeta (قاعدة ستريمو المفتوحة) للبحث والقوائم
 * والمواسم والحلقات، بلا مفتاح ولا حساب. القصة تُعرَّب في الخادم
 * (`/v1/cinema/overviews`) وتُحفظ للجميع. التشغيل نفسه ليس من هنا: من المصادر العربية في
 * محرك التطبيق (`anime-engine.js` بمحتوى `cinema`).
 */

const CINEMETA = 'https://v3-cinemeta.strem.io';

export const GENRES_AR = {
  Action: 'أكشن', Adventure: 'مغامرة', Animation: 'رسوم متحركة', Biography: 'سيرة', Comedy: 'كوميديا', Crime: 'جريمة',
  Documentary: 'وثائقي', Drama: 'دراما', Family: 'عائلي', Fantasy: 'فانتازيا', History: 'تاريخي', Horror: 'رعب',
  Mystery: 'غموض', Romance: 'رومانسي', 'Sci-Fi': 'خيال علمي', Sport: 'رياضة', Thriller: 'إثارة', War: 'حرب', Western: 'غربي',
  Music: 'موسيقى', Musical: 'موسيقي', 'Reality-TV': 'واقع', 'Talk-Show': 'حواري', 'Game-Show': 'مسابقات',
};
export const TYPE_AR = { movie: 'فيلم', series: 'مسلسل' };

async function getJson(url, fetchImpl = globalThis.fetch) {
  let lastError;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const init = typeof AbortSignal?.timeout === 'function' ? { signal: AbortSignal.timeout(10_000) } : undefined;
      const res = await (init ? fetchImpl(url, init) : fetchImpl(url));
      if (!res.ok) {
        const err = new Error(`HTTP ${res.status}`);
        if (attempt === 0 && res.status >= 500) {
          lastError = err;
          continue;
        }
        err.noRetry = true;
        throw err;
      }
      return res.json();
    } catch (err) {
      lastError = err;
      if (attempt === 1 || err?.noRetry) throw err;
    }
  }
  throw lastError;
}

const year = (m) => {
  const y = Number.parseInt(String(m.year ?? m.releaseInfo ?? ''), 10);
  return Number.isFinite(y) ? y : null;
};
/** نهاية عرض المسلسل من «2011–2021»؛ null لمسلسل مستمر أو فيلم. */
const endYear = (m) => {
  const y = /^\s*\d{4}\s*[–-]\s*(\d{4})/.exec(String(m.releaseInfo ?? m.year ?? ''));
  return y ? Number(y[1]) : null;
};

/** مواسم مرتبة من `videos` (الموسم 0 = إضافات، في الآخر). */
export function seasonsOf(videos = []) {
  const map = new Map();
  for (const v of videos) {
    const s = Number(v.season);
    const e = Number(v.episode ?? v.number);
    if (!Number.isFinite(s) || !Number.isFinite(e)) continue;
    if (!map.has(s)) map.set(s, []);
    map.get(s).push({
      n: e,
      title: v.name || v.title || null,
      overview: v.overview || v.description || null,
      thumb: v.thumbnail || null,
      rating: Number.parseFloat(v.rating) > 0 ? Number.parseFloat(v.rating) : null,
      // بعض أعمال Cinemeta (Besstydniki) تعطي firstAired بدل released
      released: v.released || v.firstAired ? Date.parse(v.released || v.firstAired) || null : null,
    });
  }
  return [...map.entries()]
    .sort(([a], [b]) => (a === 0) - (b === 0) || a - b)
    .map(([n, eps]) => ({ n, episodes: eps.sort((a, b) => a.n - b.n) }));
}

/**
 * ملصقات IMDb (m.media-amazon.com) تصل من بحث Cinemeta بمقاس 250px (`._V1_SX250.jpg`) فتغبش على الشاشة.
 * المقاس جزء من الرابط نفسه: نطلب 780px، أوضح بثلاث مرات بنفس الصورة. وmetahub الصغير (240px) إلى المتوسط.
 */
export function sharpArt(url, width = 780) {
  if (typeof url !== 'string' || !url) return url ?? null;
  if (/m\.media-amazon\.com\/images\//.test(url)) return url.replace(/\._V1_[^/]*?\.(jpe?g|png|webp)$/i, `._V1_SX${width}.$1`);
  return url.replace(/(metahub\.space\/poster)\/small\//, '$1/medium/');
}

/**
 * نوع العمل. Cinemeta يردّ على `/meta/movie/<مسلسل>` بنوع «movie» (Cyberpunk: Edgerunners ظهر فيلمًا)، لكن
 * `slug` يبقى «series/…»: هذا الاتجاه وحده مُثبت. أما «movie/…» فليس حكمًا (Game of Thrones له بذرة فيلم
 * بـslug «movie/…» بلا حلقات).
 */
export function kindOf(m) {
  if (String(m?.slug ?? '').startsWith('series/')) return 'series';
  return m?.type === 'series' ? 'series' : 'movie';
}

/** حلقات العمل نفسه في رد «مسلسل» (videos بمعرّف tt…:موسم:حلقة). */
const episodesOf = (m, id) => (m?.videos ?? []).filter((v) => String(v?.id ?? '').startsWith(`${id}:`)).length;

/** شكل واحد للعمل في كل الواجهة. */
export function normalize(m) {
  if (!m?.id || !/^tt\d+$/.test(String(m.imdb_id ?? m.id))) return null;
  // عمل حذفه المالك من التطبيق: لا يظهر في أي قائمة ولا بحث ولا تفاصيل (كأنه غير موجود)
  if (isRemovedAny([`cinema:${m.imdb_id ?? m.id}`, String(m.imdb_id ?? m.id)]) || isNudeWork(m)) return null;
  const rating = Number.parseFloat(m.imdbRating);
  const type = kindOf(m);
  return {
    id: String(m.imdb_id ?? m.id),
    type,
    // مسلسل بشهادة slug أو حلقاته: يُصحّح بطاقة محفوظة أو ممرَّرة «فيلمًا» (الاتجاه الوحيد المثبت)
    // مسلسل بحلقتين فأكثر للمعرّف نفسه. slug وحده ليس دليلًا: رد «النوع الخاطئ» قد يكون عملًا آخر
    // بالرقم نفسه وslug مسلسل (Fight Club ← «NICK …» مسلسل 2002)
    typeCertain: type === 'series' && episodesOf(m, String(m.imdb_id ?? m.id)) >= 2,
    title: m.name,
    poster: sharpArt(m.poster) || null,
    background: officialArt(m.background ? m.background.replace(/\._V1_[^/]*?\.(jpe?g|png|webp)$/i, '._V1_.$1') : null),
    logo: m.logo || null,
    year: year(m),
    endYear: type === 'series' ? endYear(m) : null,
    rating: Number.isFinite(rating) && rating > 0 ? rating : null,
    genres: m.genres ?? m.genre ?? [],
    country: m.country ?? null,
    description: m.description || null,
    runtime: m.runtime || null,
    director: m.director ?? [],
    cast: (m.cast ?? []).slice(0, 8),
    status: m.status || null,
    seasons: m.videos ? seasonsOf(m.videos) : null,
    released: m.released ? Date.parse(m.released) || null : null,
  };
}

/**
 * الأعلى تقييمًا فعلًا (`rated`). قائمة Cinemeta `imdbRating` ليست مرتّبة بالتقييم: قيست 30 ديسمبر وأول اثنين فيها بلا
 * تقييم أصلًا، فكان «1» في الرئيسية فيلمًا لم يقيّمه أحد. هنا أشهر 150 عملًا، المقيَّم منها وحده، من الأعلى.
 */
const RATED_PAGES = [0, 50, 100];
async function topRated(type, options) {
  const pages = await Promise.all(RATED_PAGES.map((skip) => catalog(type, 'top', { ...options, skip }).catch(() => [])));
  const seen = new Set();
  return pages.flat().filter((m) => m.rating && !seen.has(m.id) && seen.add(m.id)).sort((a, b) => b.rating - a.rating);
}

/** قائمة: `top` (الأشهر)، `imdbRating` (الأعلى تقييمًا)، `year` (بسنة في `genre`). */
export async function catalog(type, id = 'top', { genre = '', skip = 0, fetchImpl } = {}) {
  if (id === 'rated') return skip ? [] : topRated(type, { genre, fetchImpl });
  const extra = [genre && `genre=${encodeURIComponent(genre)}`, skip && `skip=${skip}`].filter(Boolean).join('&');
  const data = await getJson(`${CINEMETA}/catalog/${type}/${id}${extra ? `/${extra}` : ''}.json`, fetchImpl);
  return (data.metas ?? []).map(normalize).filter(Boolean);
}

/** `strict`: تعطّل الطلبان معًا يُرمى، فتقول الشاشة «ما وصلنا» لا «ما لقينا» وأنت بلا إنترنت. */
export async function search(query, { fetchImpl, strict = false } = {}) {
  const q = encodeURIComponent(query.trim());
  if (!q) return [];
  const failed = [];
  const [movies, series] = await Promise.all(
    ['movie', 'series'].map((t) => getJson(`${CINEMETA}/catalog/${t}/top/search=${q}.json`, fetchImpl).then((d) => d.metas ?? []).catch((error) => { failed.push(error); return []; })),
  );
  if (strict && failed.length === 2) throw failed[0];
  // بالتناوب: أفضل فيلم ثم أفضل مسلسل…، لا كل الأفلام قبل أي مسلسل
  const out = [];
  for (let i = 0; i < Math.max(movies.length, series.length); i++) out.push(movies[i], series[i]);
  return out.filter(Boolean).map(normalize).filter(Boolean);
}

export async function detail(type, id, { fetchImpl } = {}) {
  const data = await getJson(`${CINEMETA}/meta/${type}/${id}.json`, fetchImpl);
  return normalize(data.meta);
}

const plainName = (s) => String(s ?? '').toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, '');
/** الاسم نفسه (أو أحدهما يحوي الآخر، كـ«Cyberpunk: Edgerunners» و«Edgerunners»). */
function sameWorkName(a, b) {
  const x = plainName(a);
  const y = plainName(b);
  if (!x || !y) return false;
  return x === y || (Math.min(x.length, y.length) >= 5 && (x.includes(y) || y.includes(x)));
}

/**
 * هوية العمل من رقم IMDb، بالنوعين معًا دائمًا. Cinemeta يرد على النوع الخاطئ بعمل **آخر** يحمل
 * الرقم نفسه (والصور والتقييم من metahub بالرقم، فيبدو صحيحًا):
 *   - `/meta/series/tt0137523` (Fight Club) ← «NICK …» مسلسل 2002 بحلقة واحدة وslug مسلسل.
 *   - `/meta/movie/tt12590266` (Cyberpunk: Edgerunners) ← «I See Ice» فيلم كوميدي 1938.
 *   - `/meta/movie/<مسلسل>` أحيانًا المسلسل نفسه موسومًا فيلمًا (slug series/) أو بذرة بلا حلقات.
 * الحكم بالترتيب:
 *   1. الاسم المعروف (من البطاقة/السجل) يطابق أحد الردين وحده ⇒ هو، مؤكد.
 *   2. رد «مسلسل» بحلقتين فأكثر للرقم نفسه ⇒ مسلسل.
 *   3. رد «فيلم» بـslug فيلم ⇒ فيلم. وslug مسلسل في رد «فيلم» ⇒ المسلسل نفسه.
 * `{ work, certain }`: certain=false إن فشل طلب أو بقي الحكم ظنيًا، فلا يُحفظ النوع.
 * `hint` نوع البطاقة: لا يحكم، يرجّح فقط حين يتعادل كل شيء.
 */
export async function resolveWork(id, { title = null, hint = null, fetchImpl } = {}) {
  const ask = (type) => getJson(`${CINEMETA}/meta/${type}/${id}.json`, fetchImpl).then((d) => ({ meta: d?.meta ?? null }), () => ({ failed: true }));
  const [movie, series] = await Promise.all([ask('movie'), ask('series')]);
  const ours = (m) => (m && String(m.imdb_id ?? m.id) === String(id) ? m : null);
  const mv = ours(movie.meta);
  const sr = ours(series.meta);
  const eps = episodesOf(sr, id);
  const both = !movie.failed && !series.failed;
  const pick = (meta, isSeries, certain) => {
    const work = normalize(meta ? { ...meta, type: isSeries ? 'series' : 'movie' } : null);
    if (work) work.typeCertain = Boolean(certain);
    return { work, certain: Boolean(work && certain) };
  };
  if (title) {
    const m = sameWorkName(mv?.name, title);
    const s = sameWorkName(sr?.name, title);
    if (m !== s) {
      // فيلم مطابق بالاسم لكنه المسلسل نفسه موسومًا (slug series/) ⇒ مسلسل بحلقاته إن وُجدت
      if (m && String(mv.slug ?? '').startsWith('series/')) return pick(eps ? sr : mv, true, true);
      return pick(m ? mv : sr, s, true);
    }
  }
  if (eps >= 2) return pick(sr, true, both || !series.failed);
  if (mv && String(mv.slug ?? '').startsWith('series/')) return pick(eps ? sr : mv, true, both);
  if (mv) return pick(mv, false, both && eps < 2 && (!hint || hint === 'movie' || !sr));
  if (sr) return pick(sr, true, false);
  return { work: null, certain: false };
}

/** توافق مع المستدعين القدامى: الحكم نفسه بلا اسم. */
export const detailAnyType = (id, opts = {}) => resolveWork(id, opts);

/** أسماء الأعمال تبقى كما هي (الإنجليزية)؛ القصة وحدها تُعرَّب. */
export const displayTitle = (m) => m?.title || '';

const CAST_CACHES = new WeakMap();
const FALLBACK_CAST_CACHE = new Map();
const CAST_CACHE_MAX = 120;
const CAST_CACHE_TTL_MS = 30 * 60_000;
const castCacheFor = (fetchImpl) => {
  if (typeof fetchImpl !== 'function') return FALLBACK_CAST_CACHE;
  let map = CAST_CACHES.get(fetchImpl);
  if (!map) {
    map = new Map();
    CAST_CACHES.set(fetchImpl, map);
  }
  return map;
};
const normName = (s) => String(s ?? '').toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, '');

/**
 * صور الممثلين: Cinemeta يعطي الأسماء وحدها، وWikidata يربط العمل بمعرّف IMDb
 * (P345) بممثليه (P161) وصورهم من ويكيميديا (P18) — مجاني وبلا مفتاح ويسمح بالطلب من
 * المتصفح. الصورة لاسم مطابق حرفيًا فقط (لا تخمين)، ومصغّرة من المصدر.
 * @returns {Promise<Map<string,{name:string,src:string}>>} اسم مطبَّع ← الاسم ورابط الصورة
 */
export function castPhotos(imdb, { fetchImpl = globalThis.fetch, now = Date.now() } = {}) {
  if (!/^tt\d+$/.test(imdb ?? '')) return Promise.resolve(new Map());
  const cache = castCacheFor(fetchImpl);
  let entry = cache.get(imdb);
  if (entry && entry.at != null && (now - entry.at < 0 || now - entry.at >= CAST_CACHE_TTL_MS)) {
    cache.delete(imdb);
    entry = null;
  }
  if (!entry) {
    const query = `SELECT ?name ?img WHERE { ?w wdt:P345 "${imdb}" . ?w wdt:P161 ?p . ?p wdt:P18 ?img . ?p rdfs:label ?name FILTER(lang(?name)="en") }`;
    const reqInit = {
      headers: { Accept: 'application/sparql-results+json' },
      ...(typeof AbortSignal?.timeout === 'function' ? { signal: AbortSignal.timeout(8_000) } : {}),
    };
    const record = { at: null, promise: null };
    record.promise = fetchImpl(`https://query.wikidata.org/sparql?format=json&query=${encodeURIComponent(query)}`, reqInit)
      // 429/503 فشل عابر لا «لا صور» (#311 D-012): كان null يُحفظ قائمة فارغة لا تُطلب ثانية طوال الجلسة
      .then((r) => { if (!r.ok) throw new Error(`wikidata_${r.status}`); return r.json(); })
      .then((d) => {
        if (!d || typeof d !== 'object') throw new Error('wikidata_body');
        const out = new Map();
        for (const b of d?.results?.bindings ?? []) {
          const key = normName(b.name?.value);
          const src = String(b.img?.value ?? '').replace(/^http:/, 'https:');
          if (key && src && !out.has(key)) out.set(key, { name: b.name.value, src: `${src}?width=240` });
        }
        record.at = now;
        return out;
      })
      .catch(() => {
        if (cache.get(imdb) === record) cache.delete(imdb);
        return new Map();
      });
    cache.set(imdb, record);
    while (cache.size > CAST_CACHE_MAX) cache.delete(cache.keys().next().value);
    entry = record;
  } else {
    cache.delete(imdb);
    cache.set(imdb, entry);
  }
  return entry.promise;
}
export const castKey = normName;
