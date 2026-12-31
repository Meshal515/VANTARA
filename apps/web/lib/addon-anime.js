/**
 * أعمال كتالوجات الأنمي في الإضافات: معرّفاتها من Kitsu أو MAL أو AniList أو IMDb، وصفحة الأنمي عندنا بمعرّف AniList. الربط
 * من جدول ani.zip (الذي يربط صور الأنمي وترجماته عندنا)، لا من تشابه الاسم. ما لا رابط له يُقال ولا يُفتح على عمل آخر.
 */
import { normalize } from './cinema-meta.js';
import { isNudeWork } from './nudity-gate.js';
import { isRemovedAny } from './removed-works.js';

const ID = /^(anilist|kitsu|mal):(\d+)$/;
/** معرّف العمل كما ترسله الإضافة، أو null إن لم يكن معرّف أنمي نعرفه. */
export const animeIdOf = (meta) => { const m = ID.exec(String(meta?.id ?? '')); return m ? { source: m[1], id: Number(m[2]) } : null; };

const num = (v) => { const n = Number.parseFloat(v); return Number.isFinite(n) && n > 0 ? n : null; };
/** عمل من كتالوج إضافة بشكل البطاقة عندنا، أو null. في الأنمي والموحدة يُقبل معرّف الأنمي وIMDb معًا. */
export function normalizeAddonMeta(meta) {
  const own = animeIdOf(meta);
  if (!own) { const w = normalize(meta); return w && { ...w, banner: w.background, score: w.rating }; }
  if (!meta.name || (own.source === 'anilist' && isRemovedAny([`anime:${own.id}`])) || isNudeWork(meta, { animated: true })) return null;
  return {
    id: own.source === 'anilist' ? own.id : String(meta.id), type: 'anime', addonId: own, title: meta.name, poster: meta.poster || null, banner: meta.background || null, background: meta.background || null,
    logo: meta.logo || null, year: Number(/\d{4}/.exec(String(meta.releaseInfo ?? meta.year ?? ''))?.[0]) || null, score: num(meta.imdbRating), rating: num(meta.imdbRating), genres: meta.genres ?? meta.genre ?? [], description: meta.description || null,
  };
}

const known = new Map();
/** معرّف AniList لعمل إضافة، أو null: لا رابط له أو تعذّر الجدول. النتيجة الناجحة تُحفظ للجلسة. */
export async function anilistIdOf(work, { fetchImpl = globalThis.fetch, timeoutMs = 6000 } = {}) {
  const own = work?.addonId;
  if (!own) return null;
  if (own.source === 'anilist') return own.id;
  const key = `${own.source}:${own.id}`;
  if (known.has(key)) return known.get(key);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetchImpl(`https://api.ani.zip/mappings?${own.source}_id=${own.id}`, { signal: ctrl.signal });
    if (!res.ok) return null;
    const id = Number((await res.json())?.mappings?.anilist_id);
    if (!(id > 0)) return null;
    known.set(key, id);
    if (known.size > 300) known.delete(known.keys().next().value);
    return id;
  } catch { return null; } finally { clearTimeout(timer); }
}
