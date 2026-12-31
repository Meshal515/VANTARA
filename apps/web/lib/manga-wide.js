/**
 * البنر الرسمي لعمل مانجا، بكل أسمائه. كان يُسأل عنه باسم المصدر وحده، ولا يُسأل أصلًا إن فاز غلاف المصدر، فتبقى أعمال كثيرة بلا بنر
 * وبنرها موجود: 43 من أشهر 48 مانجا لها بنر رسمي (المالك، 31 ديسمبر 2026: «آلاف الأعمال لها بانر بس ما تيجي هنا»).
 *
 * الترتيب: رقمه الرسمي إن عُرف، ثم أسماؤه اللاتينية كلها في طلب واحد، ثم اسمه العربي عند MangaDex (يعرفه ويربطه برقم AniList).
 * المطابقة مؤكدة وحدها (matchMangaArt): بنر عمل آخر أسوأ من لا بنر.
 */
import { anilistFetch } from './anilist.js';
import { normalizeTitle } from './catalog.js';
import { fetchMangaDexIdentity, fetchMangaMatches, kinBanner } from './manga-meta.js';
import { ambiguousNames, officialIdMap } from './manga-alias-store.js';
import { officialArt } from './official-art.js';

const ARABIC = /[\u0600-\u06ff]/;
/** أسماء العمل: ما على صفحته، ثم ما تسميه به مصادره. */
export function namesOf(w) {
  const t = w?.title;
  return [...new Set([w?._work?.title, t?.english, t?.romaji, typeof t === 'string' ? t : null, ...(w?._work?.editions ?? []).map((e) => e?.manga?.title)]
    .filter((x) => typeof x === 'string' && x.trim()).map((x) => x.trim()))].slice(0, 10);
}
async function byId(id, fetchImpl) {
  const res = await fetchImpl('https://graphql.anilist.co', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ query: 'query ($id: Int) { Media(id: $id, type: MANGA) { id isAdult bannerImage relations { edges { relationType node { type bannerImage } } } } }', variables: { id } }),
  });
  if (!res?.ok) throw new Error(`anilist_${res?.status}`);
  const m = (await res.json())?.data?.Media;
  return m && !m.isAdult ? m.bannerImage || kinBanner(m) : null;
}
/** نسبة صورة عريضة حقًا، لا غلاف سمّته الخدمة بنرًا. */
const WIDE = 1.2;
/**
 * بنر العمل من القرار المحفوظ (lib/art.js)، وإلا يُسأل عنه ويُفك ويُقاس ويُحفظ. واحد لصفحة العمل ولـ«المشهد». null: لا بنر له، أو سُئل
 * عنه قريبًا. يرمي بلا شبكة، ولا يُحفظ شيء.
 */
export async function settleWide(store, ref, w, { ask = wideOf } = {}) {
  const now = store.get(ref);
  if (now?.wide && now.banner) return now.banner;
  if (now?.cover && !store.lacksWide(ref)) return null;
  const url = await ask(w);
  if (!url) { store.widen(ref, null); return null; }
  const img = Object.assign(new Image(), { decoding: 'async', src: url });
  await img.decode();
  if (!(img.naturalWidth / img.naturalHeight >= WIDE)) { store.widen(ref, null); return null; }
  store.widen(ref, { url, width: img.naturalWidth, height: img.naturalHeight });
  return url;
}
/** رابط البنر، أو null لعمل لا بنر له. يرمي إن لم يصل جواب: يُسأل في الفتحة القادمة. */
export async function wideOf(w, { fetchImpl = anilistFetch, matches = fetchMangaMatches, dex = fetchMangaDexIdentity, ids = officialIdMap(), shared = ambiguousNames() } = {}) {
  const names = namesOf(w), latin = names.filter((n) => !ARABIC.test(n)), own = Number(/^(?:anilist:|manga:)?(\d+)$/.exec(String(w?.id ?? ''))?.[1]) || null;
  const id = own ?? names.map((n) => normalizeTitle(n)).filter((k) => !shared.has(k)).map((k) => ids.get(k)).find(Boolean) ?? null;
  const direct = id ? await byId(id, fetchImpl) : null;
  if (direct) return officialArt(direct);
  if (id) return null;
  if (latin.length) {
    const found = await matches(latin);
    for (const n of latin) { const b = officialArt(found.get(n)?.art?.banner); if (b) return b; }
    if (latin.some((n) => found.get(n)?.art)) return null; // عُرف العمل ولا بنر له
  }
  for (const n of names.filter((x) => ARABIC.test(x)).slice(0, 2)) {
    const who = await dex(n);
    if (who?.id) return officialArt(await byId(who.id, fetchImpl));
  }
  return null;
}
