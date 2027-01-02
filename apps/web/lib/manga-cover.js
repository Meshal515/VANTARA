import { enrichOnly } from './source-policy.js';

/**
 * غلاف واحد للعمل الواحد مهما تعددت مصادره، ويُحسم قبل العرض بقاعدة ثابتة لا تتبع
 * أيّ مصدر ردّ أولًا (فلا يتبدل الغلاف بين القائمة وصفحة العمل والسجل):
 *   1. غلاف المصادر (المالك، 2 يناير 2027: «خل الأغلفة تجي من مصادرك، هذا أنظف»): أوثقها (`rank(sourceId)` الأصغر أوثق) ثم أعلاها جودة.
 *   2. غلاف AniList الرسمي (s4.anilist.co، أو مرشح `official: 'anilist'`)، بأعلى دقة.
 *   3. غلاف MangaDex الرسمي (uploads.mangadex.org/covers)، الأصل قبل المصغرات .512/.256.
 *   التعادل الأخير بالرابط نفسه: النتيجة واحدة أيًّا كان ترتيب المرشحين.
 * القرار مشتق من مجموعة المرشحين وحدها؛ لا يُخزَّن حقل جديد (لا تغيير لشكل البيانات).
 *
 * @typedef {{ url?: string|null, sourceId?: string|null, official?: 'anilist'|'mangadex'|null }} CoverCandidate
 */

/**
 * ترتيب الأغلفة غير ترتيب الفصول (المالك، 2 يناير 2027: «أغلبية الأغلفة أسطورية فيها، Asura الإنجليزي وتيم إكس»): أجملها أولًا، ثم بقية المصادر، ثم المختلط،
 * ثم الرسمي. كان أسرع مصدر يرد هو الفائز.
 */
export const COVER_ORDER = Object.freeze(['asurascans', 'mangaswat', 'teamx']);
const REST = 10, MIXED = 20, OFFICIAL = 30;
export function coverRank(sourceId) {
  const pkg = String(sourceId ?? '').split('#')[0].split('@')[0].toLowerCase(), i = COVER_ORDER.findIndex((n) => pkg === n || pkg.endsWith(`.${n}`));
  return i >= 0 ? i : pkg && enrichOnly(sourceId) ? MIXED : REST;
}
/** مرتبة غلاف محسوم (lib/art.js). غلاف لا يُعرف مصدره لا يُستبدل: أعلى من الكل. */
export const artRank = (d) => (coverTier({ url: d?.cover }) ? OFFICIAL : d?.sid ? coverRank(d.sid) : -1);

const isUrl = (u) => typeof u === 'string' && /^(https?:)?\/\//.test(u.trim());

/** 0 = مصدر، 1 = AniList رسمي، 2 = MangaDex رسمي. */
export function coverTier(c) {
  const url = String(c?.url ?? '');
  if (c?.official === 'anilist' || /\/\/s\d+\.anilist\.co\//.test(url) || /\/\/img\.anili\.st\//.test(url)) return 1;
  if (c?.official === 'mangadex' || /\/\/uploads\.mangadex\.org\/covers\//.test(url)) return 2;
  return 0;
}

/** درجة جودة تقديرية من الرابط (الأكبر أفضل). لا شبكة. */
export function coverQuality(url) {
  const u = String(url ?? '').toLowerCase();
  if (/\/cover\/large\//.test(u)) return 3; // AniList extraLarge
  if (/\/cover\/medium\//.test(u)) return 2; // AniList large
  if (/\/cover\/small\//.test(u)) return 1;
  if (/\.(256|512)\.(jpe?g|png|webp)$/.test(u)) return u.includes('.512.') ? 2 : 1; // مصغرات MangaDex
  const wide = u.match(/[?&](?:w|width)=(\d+)/) ?? u.match(/[-_](\d{2,4})x\d{2,4}\./);
  if (wide) return Number(wide[1]) >= 500 ? 2.5 : Number(wide[1]) >= 250 ? 1.5 : 0.5;
  if (/thumb|small|mini|_s\.|-s\./.test(u)) return 0.5;
  return 2;
}

/**
 * @param {CoverCandidate[]} candidates
 * @param {{ rank?: (sourceId: string) => number }} [options]
 * @returns {string|null}
 */
export function pickCover(candidates, { rank = () => 0 } = {}) {
  let best = null;
  let bestKey = null;
  for (const c of candidates ?? []) {
    if (!c || !isUrl(c.url)) continue;
    const url = c.url.trim();
    const tier = coverTier(c);
    const trust = tier === 0 ? Number(rank(String(c.sourceId ?? ''))) || 0 : 0;
    const key = [tier, trust, -coverQuality(url), url];
    if (less(key, bestKey)) {
      best = url;
      bestKey = key;
    }
  }
  return best;
}

function less(a, b) {
  if (!b) return true;
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] < b[i];
  return a[3] < b[3];
}

/** مرشحو غلاف عمل مانجا (بطاقة V35 أو عمل الفهرس) بنسخه. */
export function coverCandidates(item) {
  const out = [];
  const official = item?._metaId != null ? 'anilist' : null;
  // غلاف البطاقة نفسها يُحسب فقط إن كان رسميًا؛ غلاف بطاقة المصادر مشتق من نسخها أصلًا
  const own = { url: item?.coverImage?.extraLarge || item?.coverImage?.large, official, sourceId: null };
  if (isUrl(own.url) && coverTier(own) > 0) out.push(own);
  for (const e of item?._work?.editions ?? item?.editions ?? []) out.push({ url: e?.manga?.thumbnailUrl, sourceId: e?.sourceId });
  return out;
}
