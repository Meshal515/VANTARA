/**
 * الأنمي الذي فيه عري واضح محذوف من التطبيق كله (قرار المالك، 31 ديسمبر 2026): «احذفها كلها… من الكتالوج نفسه، ومهما ضاف
 * كتالوج، ومهما تغيّر اسمه». حُذف من قسم الأنمي أولًا فبقي في السينما، لأن كل قسم يعرف العمل برقم موقع آخر.
 *
 * السجل (nudity-list.js) يعرف كل عمل بأرقامه في المواقع الستة وببصمات أسمائه، ويُسأل من البوابة الواحدة التي يمر عليها كل كرت وكل
 * فتح (removed-works.js). ما على الجهاز من سجل مشاهدة ومكتبة لا يُمحى، لا يظهر فقط. والمسلسلات الحية خارج هذا كله بقوله.
 */
import { NUDITY_LIST as LIST } from './nudity-list.js';

/** أرقام مرتبة مكتوبة بفروقها (varint) في base64. تُفك مرة عند أول سؤال. */
function unpack(text) {
  const raw = atob(text), out = new Set();
  let last = 0, value = 0, unit = 1;
  for (let i = 0; i < raw.length; i += 1) {
    const b = raw.charCodeAt(i);
    value += (b & 127) * unit;
    if (b & 128) { unit *= 128; continue; }
    last += value; out.add(last); value = 0; unit = 1;
  }
  return out;
}
const sets = new Map();
const listed = (kind, n) => { if (!sets.has(kind)) sets.set(kind, unpack(LIST[kind] ?? '')); return sets.get(kind).has(n); };

const SITE = { anilist: 'anilist', al: 'anilist', mal: 'mal', myanimelist: 'mal', kitsu: 'kitsu', tvdb: 'tvdb' };
/** مفتاح عمل بأي شكل يكتبه التطبيق أو إضافة: anime:11617، kitsu:6550، cinema:tt2230051، tmdb:tv:45950. رقم وحده بلا موقع لا يُحكم به. */
export function isNudeKey(key) {
  const k = String(key ?? '');
  const imdb = /(?:^|[:/])tt(\d{5,})/.exec(k);
  if (imdb) return listed('imdb', Number(imdb[1]));
  const tmdb = /(?:^|[:/])tmdb[:/](tv|series|movie)[:/](\d+)/.exec(k);
  if (tmdb) return listed(tmdb[1] === 'movie' ? 'movie' : 'tv', Number(tmdb[2]));
  const site = /(?:^|[:/])(anilist|al|mal|myanimelist|kitsu|tvdb)[:/](?:anime[:/])?(\d+)/.exec(k);
  if (site) return listed(SITE[site[1]], Number(site[2]));
  const own = /^anime:(\d+)(?::|$)/.exec(k);
  return own ? listed('anilist', Number(own[1])) : false;
}

/** حروف وأرقام فقط، بلا تشكيل ولا حالة. ومثله حرفيًا `plain` في tools/nudity-list/build.py. */
export const plainName = (name) => String(name ?? '').normalize('NFKC').toLowerCase().replaceAll('×', 'x').normalize('NFD').replace(/[^\p{L}\p{N}]/gu, '');
/** FNV-1a بـ32 بت على وحدات UTF-16، كما في build.py. */
function token(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193) >>> 0;
  return h;
}
/** ما تضيفه المصادر حول الاسم: الموسم والترجمة والجودة وما بين قوسين. */
const AROUND = /[([{][^)\]}]*[)\]}]|(?:^|\s)(?:انمي|أنمي|مسلسل|فيلم|مترجم[ةه]?|مدبلج[ةه]?|كامل[ةه]?|اون لاين|أون لاين|الموسم\s+\S+|بدون حذف|uncensored|(?:english\s+)?(?:sub|dub)(?:bed)?|bd|blu-?ray|season\s*\d+|s\d{1,2}|\d+(?:st|nd|rd|th)\s+season|part\s*\d+|cour\s*\d+|ova|ona|specials?)(?=\s|$)/giu;
const nameListed = (name) => {
  const text = String(name ?? '');
  return [text, text.replace(AROUND, ' ').replace(AROUND, ' ')].some((t) => { const p = plainName(t); return p.length >= (/[^\x00-\x7f]/.test(p) ? 4 : 6) && listed('names', token(p)); });
};
/**
 * هل هذا العمل في السجل؟ بأي شكل جاء: AniList، بطاقة التطبيق، كتالوج إضافة، مصدر. بأرقامه أولًا، ثم باسمه إن كان أنمي: Euphoria المسلسل
 * ليس Euphoria الأنمي. `animated` يؤكده القسم الذي جاء منه، أو نوعه، أو تصنيفه، أو كلمة «أنمي» في اسمه.
 */
export function isNudeWork(w, { animated = false, anilist = null } = {}) {
  if (!w) return false;
  if (anilist && listed('anilist', Number(anilist))) return true;
  const kind = String(w.type ?? '').toLowerCase(), tmdb = /^tmdb:(\d+)$/.exec(String(w.id ?? ''))?.[1] ?? w.moviedb_id;
  if ([w.id, w.imdb_id, w.imdbId, w.idMal && `mal:${w.idMal}`, tmdb && `tmdb:${kind === 'movie' ? 'movie' : 'tv'}:${tmdb}`].some((k) => k && isNudeKey(k))) return true;
  const title = w.title, names = [typeof title === 'object' && title ? Object.values(title) : title, w.name, w.romaji, w.native, w.names && Object.values(w.names), w.synonyms].flat().filter((t) => typeof t === 'string' && t);
  const anime = animated || kind === 'anime' || [w.genres, w.genre].flat().some((g) => /^(?:animation|anime|hentai|أنمي|انمي|رسوم متحركة)$/i.test(String(g?.name ?? g ?? ''))) || names.some((t) => /(?:^|\s)[أا]نمي(?=\s|$)/.test(t));
  return anime && names.some(nameListed);
}
