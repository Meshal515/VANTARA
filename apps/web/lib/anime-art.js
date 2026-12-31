/**
 * فن صفحة الأنمي كالمسلسلات: صورة لكل حلقة (لقطة منها) وشعار العنوان بدل النص.
 *
 * AniList لا يعطي لقطات إلا لما على Crunchyroll (`streamingEpisodes`)، وكثير من الأعمال
 * بلا شيء، فصارت الحلقات بلاطات بأرقام. ani.zip يربط AniList ← TVDB/IMDb ويعطي لكل حلقة
 * لقطتها، ومن IMDb نأخذ الشعار من metahub (نفس مصدر شعارات السينما وغرفة المشاهدة).
 * الطلب نفسه مخبّأ في `together/art.js` فلا يتكرّر بين الصفحة والغرفة.
 * لا لقطة؟ غلاف العمل. لا شعار؟ الاسم نصًا — لا تخمين.
 */
import { sharpNow } from './same-frame.js';
import { aniZipArt, logoOfImdb } from './together/art.js';
import { keepLogo } from './work-logos.js';

/** معرّف AniList رقمي فقط؛ أعمال الإضافات (`addon-…`) لا تُربط. */
export const anilistIdOf = (id) => (/^\d+$/.test(String(id ?? '')) && Number(id) > 0 ? Number(id) : null);

/**
 * صورة الحلقة بأعلى دقة متاحة، ومعها بدائلها بالترتيب:
 * 1. لقطة metahub الأصلية 1920×1080 (ثم 780) حين تُطابَق الحلقة بالتاريخ (`art.hd`، loadHdStills)،
 * 2. لقطة AniList (Crunchyroll)، 3. لقطة ani.zip من TVDB (غالبًا 640×360)،
 * 4. غلاف العمل (ثم بنره). `fallbacks` تُجرَّب واحدة بعد الأخرى إن تعذّر تحميل ما قبلها.
 * @returns {{ src: string|null, still: boolean, fallbacks: string[] }}
 */
export function episodeStill(m, n, art = null, { full = false, width = null, dpr = 1 } = {}) {
  const hd = art?.hd?.[String(n)] ?? null;
  const low = [m?.thumbs?.[n]?.thumbnail, art?.episodes?.[String(n)]?.image].filter(Boolean);
  // 1920 للصورة الكبيرة وحدها؛ صفوف الحلقات (عرضها ~170px) تكفيها 780، وعشرات الصور بدقة 1920
  // كانت تؤخر ظهور الصفوف على الجوال
  // Only rewrite our verified metahub source, never source/addon URLs or query strings.
  // A 170px row at DPR 2 fits TMDB's native 342px still; larger cards keep 780.
  const pixels = Number(width) * Math.max(1, Number(dpr) || 1);
  const small = !full && pixels > 0 && pixels <= 342 && /^https:\/\/episodes\.metahub\.space\//.test(hd?.mid ?? '')
    ? hd.mid.replace(/\/w\d+\.jpg$/, '/w342.jpg') : null;
  const chain = [...new Set((full ? [hd?.src, hd?.mid, ...low] : [small, hd?.mid, ...low]).filter(Boolean))];
  if (chain.length) return { src: chain[0], still: true, fallbacks: [...new Set(chain.slice(1))] };
  return { src: (full ? m?.poster ?? m?.posterSmall : m?.posterSmall ?? m?.poster) ?? m?.banner ?? null, still: false, fallbacks: [] };
}

const DAY = 86400000;
const HD_CACHE_MAX = 100;
const HD_CACHE_TTL_MS = 30 * 60_000;
const HD_CACHES = new WeakMap();
const FALLBACK_HD_CACHE = new Map();

function hdCacheFor(fetchImpl) {
  if (typeof fetchImpl !== 'function') return FALLBACK_HD_CACHE;
  let map = HD_CACHES.get(fetchImpl);
  if (!map) {
    map = new Map();
    HD_CACHES.set(fetchImpl, map);
  }
  return map;
}

/** «2022-09-13» أو «2022-09-13T07:00:00.000Z» ← ميلي ثانية، أو null. */
const dayOf = (v) => {
  const t = Date.parse(String(v ?? ''));
  return Number.isFinite(t) ? t : null;
};

/**
 * لقطات الحلقات بدقة 1920×1080 من metahub (مصدر صور حلقات Cinemeta/Stremio). ترقيم حلقات
 * الأنمي يختلف بين المواقع، فلا تُعتمد صورة إلا إذا طابقت الحلقةُ في Cinemeta الموسمَ
 * والرقمَ وتاريخَ العرض (±3 أيام) كما في ani.zip؛ غير ذلك تبقى لقطة TVDB. لا يرمي.
 * @returns {Promise<Record<string, {src: string, mid: string}>>}
 */
export async function loadHdStills(art, { fetchImpl = globalThis.fetch, timeoutMs = 6000, now = Date.now() } = {}) {
  const imdb = art?.imdb;
  if (!/^tt\d+$/.test(imdb ?? '') || !art?.episodes) return {};
  const cache = hdCacheFor(fetchImpl);
  let entry = cache.get(imdb);
  if (entry && entry.at != null && (now - entry.at < 0 || now - entry.at >= HD_CACHE_TTL_MS)) {
    cache.delete(imdb);
    entry = null;
  }
  if (!entry) {
    const ctrl = new AbortController();
    let timer;
    const expired = new Promise((_, reject) => {
      timer = setTimeout(() => {
        ctrl.abort();
        reject(new Error('hd_art_timeout'));
      }, timeoutMs);
    });
    const request = Promise.resolve().then(async () => {
      const r = await fetchImpl(`https://v3-cinemeta.strem.io/meta/series/${imdb}.json`, { signal: ctrl.signal });
      if (!r.ok) throw new Error(`hd_art_${r.status}`);
      const videos = (await r.json())?.meta?.videos;
      return Array.isArray(videos) ? videos : [];
    });
    // Prevent late abort rejection after Promise.race settles on timeout.
    request.catch(() => {});
    const record = { at: null, promise: null };
    const pending = Promise.race([request, expired]).then((videos) => {
      // Transient empty responses must not suppress HD art for the rest of the session.
      if (!videos.length) {
        if (cache.get(imdb) === record) cache.delete(imdb);
        return [];
      }
      record.at = now;
      return videos;
    }).catch(() => {
      if (cache.get(imdb) === record) cache.delete(imdb);
      return [];
    }).finally(() => clearTimeout(timer));
    record.promise = pending;
    cache.set(imdb, record);
    while (cache.size > HD_CACHE_MAX) cache.delete(cache.keys().next().value);
    entry = record;
  } else {
    // LRU touch
    cache.delete(imdb);
    cache.set(imdb, entry);
  }
  const videos = await entry.promise;
  const out = {};
  for (const [n, e] of Object.entries(art.episodes)) {
    const a = dayOf(e.airDate);
    if (a == null) continue;
    const near = (x, span) => {
      const b = dayOf(x?.released ?? x?.firstAired);
      return b != null && Math.abs(a - b) <= span;
    };
    // الموسم والرقم والتاريخ معًا؛ وإن اختلف الترقيم (Bleach TYBW: TVDB 17 وIMDb غيره) يُقبل
    // التاريخ وحده بشرط أن تكون حلقة واحدة فقط (بموسم ورقم صالحين) عُرضت ذلك اليوم
    let v = videos.find((x) => x?.season === e.season && x?.episode === e.number && near(x, 3 * DAY));
    if (!v) {
      const same = videos.filter((x) => x?.season > 0 && x?.episode > 0 && near(x, DAY / 2));
      if (same.length === 1) v = same[0];
    }
    const mid = typeof v?.thumbnail === 'string' && /^https:\/\/episodes\.metahub\.space\//.test(v.thumbnail) ? v.thumbnail : null;
    if (!mid) continue;
    // الأصل من اللقطة نفسها حين يُعرف (lib/same-frame.js): تخمين رابطه كان يأتي بلقطة أخرى
    out[n] = { get src() { return sharpNow(mid); }, mid };
  }
  return out;
}

/** عنوان الحلقة: MAL أولًا (الأدق)، ثم AniList، ثم ani.zip. */
export const episodeTitleOf = (m, n, { mal = null, art = null } = {}) =>
  mal?.[n] ?? m?.thumbs?.[n]?.title ?? art?.episodes?.[String(n)]?.title ?? null;

/** شعار العنوان: من IMDb العمل إن عُرف، وإلا الشعار الرسمي في TVDB (أعمال الموسم الجديد بلا IMDb أشهرًا). */
export const animeLogoOf = (art) => logoOfImdb(art?.imdb ?? null) ?? art?.clear ?? null;

/** فن العمل من ani.zip (مخبّأ). لا يرمي: بلا شبكة يرجع null وتبقى الصفحة كما هي. */
export async function loadAnimeArt(id, opts) {
  const anilist = anilistIdOf(id);
  if (!anilist) return null;
  try {
    const z = await aniZipArt(anilist, opts);
    if (!z) return null;
    const logo = animeLogoOf(z);
    if (logo) keepLogo(`anime:${anilist}`, logo);
    return { ...z, logo };
  } catch {
    return null;
  }
}

/** شعار عمل أنمي لمن ينتظره (watchLogo): `null` معروف أن لا شعار له، و`undefined` لم يُعرف بعد فيُسأل ثانية. */
export async function askAnimeLogo(id) {
  if (!anilistIdOf(id)) return null;
  const art = await loadAnimeArt(id);
  return art ? art.logo : undefined;
}
