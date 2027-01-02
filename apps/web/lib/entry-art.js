/**
 * أعمال جدار الدخول: من كتالوج التطبيق نفسه وقت التشغيل، لا صور محزومة. الطلبات هي طلبات الرئيسيات نفسها وتُحفظ في
 * مخزنها (anime.home، manga.global-popular)، فالرئيسية التي تلي الدخول تجدها جاهزة: لا طلب يُدفع مرتين.
 * بلا شبكة: null، والجدار بطاقات بلا صور.
 */
import { CLEAN_RULES, adultGenre, ecchiGenre } from './adult-filter.js';
import { readKv, writeKv } from './chapter-store.js';

const KEY = 'vantara.entry.art.v1';
const ANIME_HOME = 'anime.home.v2';
const MANGA_POPULAR = 'manga.global-popular.1';
export const WALL_SECTIONS = Object.freeze(['manga', 'anime', 'cinema']);
const PER_SECTION = 9;

const OWN = '/v35/demo';
/** صور صنعها المالك للعرض: معاينة «اختر فانتاراك» والمظهر وحدها. لا تظهر في الدخول (قراره، 31 ديسمبر 2026). */
export const OWN_WORKS = Object.freeze([
  { section: 'anime', title: 'A Geometry of Sleep', cover: `${OWN}/geometry-cover.webp`, wide: `${OWN}/geometry-wide.webp` },
  { section: 'manga', title: 'Knuckle Weather', cover: `${OWN}/knuckle-cover.webp`, wide: `${OWN}/knuckle-wide.webp` },
  { section: 'cinema', title: 'Room Without Noon', cover: `${OWN}/room-cover.webp`, wide: `${OWN}/room-wide.webp` },
]);

const clean = (list) => {
  const seen = new Set();
  return (Array.isArray(list) ? list : []).filter((x) => typeof x === 'string' && /^(https:\/\/|data:image\/|\/)/.test(x) && !seen.has(x) && seen.add(x)).slice(0, PER_SECTION);
};
/** أول شاشة يراها أي أحد: قاعدة الرئيسيات نفسها، لا إيتشي ولا محتوى للكبار (قرار المالك، 22 نوفمبر). */
const decent = (work) => Boolean(work) && !adultGenre(work.genres) && !ecchiGenre(work.genres);
const enough = (wall) => Boolean(wall) && WALL_SECTIONS.every((s) => wall[s]?.length >= 4);

/** ما حُفظ من المرة السابقة: يُعرض فورًا بلا انتظار شبكة. */
export function savedWall(storage = globalThis.localStorage) {
  try {
    const raw = JSON.parse(storage?.getItem(KEY) ?? 'null');
    const wall = Object.fromEntries(WALL_SECTIONS.map((s) => [s, clean(raw?.[s])]));
    return raw?.rules === CLEAN_RULES && enough(wall) ? wall : null;
  } catch { return null; }
}

/** قائمة محفوظة عند الرئيسيات، أو null. `readKv` يرمي بلا قاعدة (نافذة خاصة). */
const stored = async (key) => { try { return (await readKv(key))?.value ?? null; } catch { return null; } };

async function animeCovers(load, network) {
  let home = await stored(ANIME_HOME);
  if (!home?.trending?.length) {
    if (!network) return [];
    home = await (load ?? (await import('./anime-meta.js')).fetchAnimeHome)();
    void Promise.resolve(writeKv(ANIME_HOME, home)).catch(() => {});
  }
  // أغلفة AniList الرسمية وحدها: المشاهد العريضة من مصادر أخرى فيها رسوم معجبين
  const lists = [home.trending, home.popular, home.season].map((list) => (list ?? []).filter(decent));
  const mix = [];
  for (let i = 0; i < PER_SECTION; i += 1) for (const list of lists) if (list[i]) mix.push(list[i].poster ?? list[i].posterSmall);
  return clean(mix);
}
async function mangaCovers(load, network) {
  let page = await stored(MANGA_POPULAR);
  if (page?.rules !== CLEAN_RULES) page = null;
  if (!page?.items?.length) {
    if (!network) return [];
    page = { ...(await (load ?? (await import('./manga-meta.js')).fetchMangaPopular)({ page: 1 })), at: Date.now(), rules: CLEAN_RULES };
    void Promise.resolve(writeKv(MANGA_POPULAR, page)).catch(() => {});
  }
  return clean(page.items.filter(decent).map((w) => w.coverImage?.extraLarge ?? w.coverImage?.large));
}
async function cinemaCovers(load, network) {
  const home = await stored('cinema.home.v3');
  if (!home?.movies?.length && !network) return [];
  const list = home?.movies?.length ? [...home.movies, ...(home.series ?? [])] : await (load ?? (await import('./cinema-meta.js')).catalog)('movie', 'top');
  return clean(list.filter(decent).map((m) => m.poster));
}

let pending = null;
/**
 * جدار من الأقسام الثلاثة، أو null بلا شبكة. قسم لم يصل لا يمنع غيره: مكانه من القسمين الآخرين.
 * `network: false` من داخل التطبيق (قفل، أو إنشاء خادم من الإعدادات): ما حفظته الرئيسيات وحده، بلا طلب واحد.
 * @returns {Promise<Record<string, string[]> | null>}
 */
export function loadWall({ storage = globalThis.localStorage, network = true, anime, manga, cinema } = {}) {
  pending ??= (async () => {
    const [a, m, c] = await Promise.all([animeCovers(anime, network), mangaCovers(manga, network), cinemaCovers(cinema, network)].map((p) => p.catch(() => [])));
    const wall = { manga: m, anime: a, cinema: c };
    const all = clean([...a, ...m, ...c]);
    if (all.length < 4) return null;
    for (const s of WALL_SECTIONS) if (wall[s].length < 4) wall[s] = clean([...wall[s], ...[...a, ...m, ...c].filter((x) => !wall[s].includes(x))]);
    try { storage?.setItem(KEY, JSON.stringify({ ...wall, rules: CLEAN_RULES })); } catch { /* تخزين ممتلئ: يُجلب في المرة القادمة */ }
    return wall;
  })().finally(() => { pending = null; });
  return pending;
}
