import { adultManga, adultSource, ecchiManga, isBlockedKey } from './adult-filter.js';
/**
 * سياسة المصادر المركزية الإلزامية في VANTARA:
 *
 * - `arabic`  عربي آمن (SAFE): أولوية 1 — يبني الرئيسية و«آخر التحديثات» والأقسام والبحث والخيطين.
 *             مصدر SAFE موثوق: يحجب الإباحية الصريحة فقط ولا يبالغ في حجب الأعمال السائدة.
 * - `foreign` إنجليزي (أو غيره) آمن (SAFE): أولوية 2 في «آخر التحديثات» والبحث والخيطين، مع طبقة أمان
 *             مخصصة للإيتشي والمحتوى غير اللائق في الإنجليزي (`adultManga` + `ecchiManga`).
 * - `mixed`   مختلط (MIXED في بيانات الإضافة الأصلية) أو مجهول التصنيف: **للإثراء فقط** (Enrichment-Only).
 *             لا يظهر في الرئيسية ولا «آخر التحديثات» ولا أقسام المصادر ولا البحث ولا الخيطين.
 * - `blocked` إباحي/NSFW/Adult/BL/GL: بوابة حجب إلزامية نهائية على مستوى المحركات والمستودعات والتثبيت
 *             والنسخ الاحتياطي والمزامنة.
 */
export const ARABIC = 'arabic';
export const FOREIGN = 'foreign';
export const MIXED = 'mixed';
export const BLOCKED = 'blocked';

const langOfId = (id) => /@([a-z]{2,3}(?:-[a-z0-9]{2,4})?)$/i.exec(id)?.[1]?.toLowerCase()
  ?? /\.extension\.([a-z]{2,3}(?:-[a-z0-9]{2,4})?|all)\./i.exec(id)?.[1]?.toLowerCase() ?? null;

const normLang = (lang, id) => String(lang ?? langOfId(id) ?? '').trim().toLowerCase();

/** مجمّعات غير مفلترة تُصنَّف MIXED دائمًا (للإثراء فقط كما في Stable: لا رئيسية ولا آخر تحديثات ولا تصفح مباشر). */
const UNMODERATED_AGGREGATOR_RE = /(?:^|[^a-z0-9])(?:mangakakalot|manganato|natomanga|nelomanga|manganelo|mangabat|mangairo|bato|batoto|xbato|zbato|mangatoto|mangapark|mangabuddy|mangareader|mangahub|mangago|harimanga|zinmanga|manhwatop|kunmanga|manhuafast|manhuaplus|1stkiss|1stkissmanga|kissmanga|coffeemanga|kaliscan|mangaclash|mangaowl|mangakomi)(?:$|[^a-z0-9])/iu;

export function isUnmoderatedAggregator(source) {
  if (!source) return false;
  const fields = typeof source === 'string'
    ? [source]
    : [source.id, source.pkg, source.name, source.label, source.domain, source.baseUrl, source.homepage];
  return fields.some((v) => typeof v === 'string' && UNMODERATED_AGGREGATOR_RE.test(v));
}

/** تصنيف مصدر من بياناته الأصلية (`{ id, warning, lang, filler, user, nsfw }`). */
export function sourceTier(source) {
  if (!source || !source.id) return MIXED;
  if (adultSource(source)) return BLOCKED;
  const id = String(source.id);
  const warning = String(source.warning ?? '').toUpperCase();
  if (warning === 'MIXED' || source.nsfw === true || source.nsfw === 1 || source.mixed === true || isUnmoderatedAggregator(source)) return MIXED;
  // مثبّت من مستودع بلا تصنيف SAFE معلن: مجهول، يُعامل كمختلط للإثراء فقط حتى يُعرف
  if (warning !== 'SAFE' && (source.user || /[#@]/.test(id))) return MIXED;
  const lang = normLang(source.lang, id) || 'ar';
  return (lang === 'ar' || lang.startsWith('ar-')) && !source.filler && !id.includes('@') ? ARABIC : FOREIGN;
}

/** حكم احتياطي عند غياب بيان الجهاز (مثل حدث قادم من جهاز آخر): بتشدد. */
export function tierFromId(sourceId) {
  const id = String(sourceId ?? '');
  if (!id) return MIXED;
  if (adultSource({ id })) return BLOCKED;
  if (isUnmoderatedAggregator(id) || id.includes('@')) return MIXED;
  const base = id.split('#')[0];
  if (!base.includes('.')) return ARABIC;
  return /\.extension\.ar\./i.test(base) ? ARABIC : MIXED;
}

const TIER_CACHE_KEY = 'vantara.sourceTiers.v1';
const tiers = new Map();
const langs = new Map();

function hydrateCachedTiers() {
  try {
    const raw = globalThis.localStorage?.getItem(TIER_CACHE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return;
    for (const [id, entry] of Object.entries(parsed)) {
      if (!id || !entry || typeof entry !== 'object') continue;
      if (adultSource({ id })) { tiers.set(id, BLOCKED); continue; }
      if (isUnmoderatedAggregator(id)) { tiers.set(id, MIXED); }
      else if ([ARABIC, FOREIGN, MIXED, BLOCKED].includes(entry.t)) tiers.set(id, entry.t);
      if (typeof entry.l === 'string' && entry.l) langs.set(id, entry.l);
    }
  } catch { /* تخزين غير متاح */ }
}
hydrateCachedTiers();

function persistCachedTiers() {
  try {
    const obj = {};
    for (const [id, t] of tiers) obj[id] = { t, ...(langs.has(id) ? { l: langs.get(id) } : {}) };
    globalThis.localStorage?.setItem(TIER_CACHE_KEY, JSON.stringify(obj));
  } catch { /* تخزين ممتلئ */ }
}

/** يحفظ تصنيف ولغة مصادر هذا الجهاز من بيان المحرك الأصلي. */
export function noteSourceTiers(list) {
  let changed = false;
  for (const source of list ?? []) {
    if (!source?.id) continue;
    const id = String(source.id);
    const t = sourceTier(source);
    if (tiers.get(id) !== t) { tiers.set(id, t); changed = true; }
    const l = normLang(source.lang, id);
    if (l && langs.get(id) !== l) { langs.set(id, l); changed = true; }
  }
  if (changed) persistCachedTiers();
}

/** تصنيف مصدر: من بيانه الفعلي إن عرفه الجهاز، وإلا من معرّفه بتشدد. */
export function tierOf(sourceId) {
  return tiers.get(String(sourceId ?? '')) ?? tierFromId(sourceId);
}

/** لغة المصدر الفعلية كما أعلنتها الإضافة. */
export function langOfSource(sourceOrId) {
  if (sourceOrId && typeof sourceOrId === 'object') {
    const l = normLang(sourceOrId.lang, sourceOrId.id ?? sourceOrId.pkg);
    if (l) return l;
    return langs.get(String(sourceOrId.id ?? '')) ?? '';
  }
  const id = String(sourceOrId ?? '');
  return langs.get(id) ?? (langOfId(id) || '');
}

export const isBlockedSource = (source) => sourceTier(source) === BLOCKED;
export const isEnrichOnlySource = (source) => sourceTier(source) === MIXED;
export const isEnglishSource = (sourceOrId) => {
  const l = langOfSource(sourceOrId);
  return l === 'en' || l.startsWith('en-');
};

/** مؤهّل لآخر التحديثات (الكل + أقسام المصادر + الخيطين): عربي SAFE أولًا أو إنجليزي SAFE فقط. */
export function isLatestSafeSource(sourceOrId) {
  const tier = sourceOrId && typeof sourceOrId === 'object' ? sourceTier(sourceOrId) : tierOf(sourceOrId);
  if (tier === ARABIC) return true;
  if (tier === FOREIGN && isEnglishSource(sourceOrId)) return true;
  return false;
}

/**
 * فحص أمان عمل في «آخر التحديثات» والخيطين:
 * - عربي SAFE: يحجب الإباحية الصريحة فقط (`adultManga` + `isBlockedKey`) دون التشدد على الأعمال السائدة.
 * - إنجليزي SAFE: يطبّق طبقة أمان الإيتشي المخصصة (`adultManga` + `ecchiManga` + `isBlockedKey`).
 * - MIXED / BLOCKED / غير ذلك: ممنوع كليًا.
 */
export function isSafeItemForLatest(sourceId, item, workKey = null) {
  const tier = tierOf(sourceId);
  if (tier === BLOCKED || tier === MIXED) return false;
  if (tier === FOREIGN && !isEnglishSource(sourceId)) return false;
  const target = item?.ref ?? item;
  if (adultManga(target)) return false;
  if (workKey && isBlockedKey(workKey)) return false;
  if (tier === FOREIGN && ecchiManga(target)) return false;
  return true;
}

/** يبني المكتبة: الرئيسية والأقسام. */
export const buildsLibrary = (sourceId) => tierOf(sourceId) === ARABIC;
/** يظهر في البحث المقصود. */
export const searchable = (sourceId) => { const t = tierOf(sourceId); return t === ARABIC || t === FOREIGN; };
/** إثراء فقط: لا بطاقة ولا قائمة. */
export const enrichOnly = (sourceId) => tierOf(sourceId) === MIXED;

/** للاختبارات. */
export function _resetSourceTiers() {
  tiers.clear();
  langs.clear();
  try { globalThis.localStorage?.removeItem(TIER_CACHE_KEY); } catch {}
}
