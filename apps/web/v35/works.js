/**
 * أعمال مصادرنا بشكل v35.
 *
 * واجهة v35 كُتبت على `Media` من AniList. هنا المصدر محرّك الإضافات: الكتالوج
 * يُسأل من كل المصادر معًا ويُدمج العمل الواحد عبرها (`lib/catalog.js`)، ثم
 * يُبنى نفس الشكل الذي تقرؤه البطاقات والبانر وصفحة العمل.
 *
 * ولا يُخترع ما لم يقله المصدر: لا تقييم ولا شعبية، فتختفي من البطاقة كما
 * تختفي في v35 حين تغيب.
 */

import engine from '../lib/extension-engine.js';
import { storageFor } from '../lib/roomy-storage.js';
import { saveWithRelief } from '../lib/storage-relief.js';
import { onEntitlementChange } from '../lib/source-entitlement.js';
import { MIRROR_FAMILIES, canonicalIndex, chapterNumberOf, countMainChapters, gather, mirrorFamily, mergeChapters, normalizeTitle, rankListing, slugName, sourcePackage, titleForms, titleNear } from '../lib/catalog.js';
import { aliasMap, canonicalRefOf, editionRef, editionWork, identityGraph, learnAliases, linkEdition, loadAliases, noteRefAliases, officialIdMap, setTwinAliases, splitSet, twinsAt, ambiguousNames } from '../lib/manga-alias-store.js';
import { RANK, editionKey } from '../lib/work-identity.js';
import { detailEvidence, detailNames, isPartName, listingEvidence, namesPointElsewhere, officialConflict, ownNames, pickEdition } from '../lib/work-evidence.js';
import { twinAliases } from '../lib/manga-twins.js';
import { coverCandidates, coverRank, pickCover } from '../lib/manga-cover.js';
import { isOfficialArt } from '../lib/art.js';
import { aliasesFromText } from '../lib/manga-aliases.js';
import { knownEmpty, noteEditionChapters, withMangaDexNames } from '../lib/manga-evidence.js';
import { outcomeOf, reportSource } from '../lib/source-report.js';
import { isSourceChallenge } from '../lib/source-verification.js';
import { readKv, readWork, writeKv, writeWork } from '../lib/chapter-store.js';
import { noteListed, topChapters } from '../lib/update-engine.js';
import { adultManga, adultSource, blockKey, ecchiManga, isBlockedKey } from '../lib/adult-filter.js';
import { ARABIC, FOREIGN, buildsLibrary, enrichOnly, noteSourceTiers, searchable, tierOf } from '../lib/source-policy.js';
import { needsVerdict, noteVerdicts, workVerdict } from '../lib/manga-verdict.js';
import { fetchMangaDexNames, fetchMangaMatches } from '../lib/manga-meta.js';

/** حالات `SManga` في tachiyomi إلى حالات v35. */
export const STATUS_BY_SMANGA = {
  1: 'RELEASING',
  2: 'FINISHED',
  3: 'FINISHED',
  4: 'FINISHED',
  5: 'CANCELLED',
  6: 'HIATUS',
};

/** مرجع العمل في المزامنة: ثابت لنفس العنوان المطبَّع، وموسوم بمصدره. */
/**
 * الأعمال المحفوظة على الجهاز (نسخ كل عمل فُتح، ليُفتح من المكتبة بلا بحث). SY4: كان المخزن كله يُقرأ ويُحلَّل نصًا مع كل
 * workFromRef (21 موضعًا، منها رسم المكتبة لمئات الأعمال)، ويكبر بلا حد في localStorage المشترك (SY2). هنا: يُقرأ مرة
 * ويبقى في الذاكرة، والكتابة تحدّثه، وسقف بالأحدث استعمالًا.
 */
export const MAX_SAVED_WORKS = 3000;
export function createSavedWorks({ key, storage = storageFor(key), max = MAX_SAVED_WORKS } = {}) {
  let all = null;
  const load = () => {
    if (all) return all;
    try { all = JSON.parse(storage?.getItem(key) ?? '{}') ?? {}; } catch { all = {}; }
    return all;
  };
  return {
    get: (ref) => load()[ref] ?? null,
    put(ref, value) {
      const map = load();
      delete map[ref]; // الأحدث آخرًا: السقف يُسقط الأقدم استعمالًا
      map[ref] = value;
      const keys = Object.keys(map);
      for (const k of keys.slice(0, Math.max(0, keys.length - max))) delete map[k];
      return saveWithRelief(storage, key, JSON.stringify(map));
    },
  };
}

export function seriesRefOf(work) {
  return `ext:${work.key}`;
}

/** مفتاح نسخة المصدر في رسم الهوية (العائلة + مسار الرابط). */
export const editionKeyOf = (edition) => editionKey(mirrorFamily(edition?.sourceId), edition?.manga?.url);
/** مرجع العمل الذي رُبطت به النسخة بدليل موثَّق، أو null. */
const editionRefOf = (edition) => editionWork(editionKeyOf(edition));
/** خيارات الفهرس الواحدة لكل قائمة: الأسماء والمعرّفات الرسمية وفصل المستخدم وروابط الهوية. */
const indexOptions = () => ({ aliases: aliasMap(), officialIds: officialIdMap(), separate: splitSet(), editionRefOf, ambiguous: ambiguousNames() });

/**
 * فهرس الأعمال بالهوية الواحدة (ZERO DUPLICATE): نفس العمل بأسماء مختلفة بين
 * المصادر بطاقة واحدة، بالأسماء البديلة المعروفة (المشحونة + ما تعلّمه الجهاز).
 * البطاقة التي صارت جزءًا من عمل قانوني تُسجَّل مرجعًا قديمًا له، فتقدّمها
 * ومكتبتها تُقرأ معه (`refsOf`).
 */
/** أعمال مكررة بأسماء متقاربة: تُحسب من أعلى الفصول لدى الخادم كل ست ساعات (manga-twins.js). */
let twinsLoading = null;
function loadTwins() {
  if (twinsLoading || Date.now() - twinsAt() < 6 * 3_600_000) return;
  twinsLoading = topChapters()
    .then((rows) => { if (rows) setTwinAliases(twinAliases(rows)); })
    .catch(() => {})
    .finally(() => { twinsLoading = null; });
}

function workIndex() {
  void loadAliases();
  loadTwins();
  const index = canonicalIndex(indexOptions());
  const list = index.list;
  index.list = () => {
    const works = list();
    noteRefAliases(works.flatMap((w) => (w.keys ?? []).map((own) => [`ext:${own}`, `ext:${w.key}`])));
    return works;
  };
  return index;
}

/**
 * مفاتيح الهوية الواحدة لأحداث «آخر التحديثات»: الخط الزمني كان يجمّع بالعنوان الخام
 * (`ext:<عنوان>`) فيظهر «Magic Emperor» و«Demonic Emperor» بطاقتين. نفس `canonicalIndex`
 * الذي تبني به القوائم، بأدلته وحارسه: مصدر يعرض العنوانين عملين لا يُدمجان.
 * يعيد Map<مفتاح الحدث، مفتاح العمل>.
 */
export function canonicalEventWorks(events) {
  void loadAliases();
  loadTwins();
  const index = canonicalIndex(indexOptions());
  const own = new Map();
  for (const e of events ?? []) {
    const work = String(e?.work ?? '');
    if (e?.section !== 'manga' || !work.startsWith('ext:') || own.has(work)) continue;
    const title = String(e.title ?? '');
    const key = normalizeTitle(title);
    if (!key) continue;
    const sources = (e.sources ?? []).filter((x) => x?.s);
    for (const x of sources.length ? sources : [{ s: 'updates' }]) index.add({ sourceId: x.s, label: x.s, manga: { title, url: x.u ?? '', memo: x.m ?? '' } });
    own.set(work, key);
  }
  const out = new Map();
  for (const [work, key] of own) out.set(work, `ext:${index.keyOf(key)}`);
  return out;
}

/** كل نسخ العمل ردّت حديثًا بلا فصل: لا تُعرض بطاقةً «لا فصول متاحة». */
const isEmptyWork = (work) => knownEmpty(work, mirrorFamily);

/** أجمل أغلفة نسخ العمل (coverOrder). مكان واحد لكل قائمة وبحث: كان كل مسار يأخذ غلاف أوثق مصدر فصولًا أو أول من ردّ. */
const coverOf = (work) => pickCover((work.editions ?? []).map((e) => ({ url: e.manga?.thumbnailUrl, sourceId: e.sourceId })), { rank: coverOrder }) ?? work.thumbnailUrl ?? null;
export function toV35Work(work) {
  const cover = coverOf(work);
  // القوائم تحمل أحيانًا التصنيف والحالة؛ ما لم تحمله يأتي مع التفاصيل
  const listed = work.editions?.map((e) => e.manga).find((m) => m?.genre || m?.status) ?? null;
  const fields = listed ? detailFields(listed) : null;
  return {
    id: seriesRefOf(work),
    title: { english: work.title, romaji: null, native: null },
    synonyms: work.aliases ?? [],
    status: fields?.status ?? null,
    format: null,
    countryOfOrigin: null,
    startDate: { year: null },
    chapters: null,
    volumes: null,
    genres: fields?.genres ?? [],
    averageScore: null,
    popularity: null,
    coverImage: { extraLarge: cover, large: cover, medium: cover, color: null },
    bannerImage: cover,
    description: undefined,
    staff: { edges: [] },
    foreignLang: workForeignLang(work),
    _work: work,
  };
}

export function detailFields(manga) {
  const genres = String(manga?.genre ?? '')
    .split(',')
    .map((g) => g.trim())
    .filter(Boolean);
  const edges = [];
  if (manga?.author) edges.push({ role: 'Story', node: { name: { full: manga.author } } });
  if (manga?.artist) edges.push({ role: 'Art', node: { name: { full: manga.artist } } });
  return {
    description: manga?.description ?? '',
    genres,
    status: STATUS_BY_SMANGA[manga?.status] ?? null,
    staff: { edges },
  };
}

// ───────────────────────── المحرّك ─────────────────────────

let sourcesPromise = null;
let sourcesAt = 0;
/**
 * قائمة المصادر تُقرأ من المحرك وتُحفظ للحظات فقط: تثبيت إضافة أو حذفها أو تحديثها يمسحها فورًا (onSourcesChanged)،
 * ومهلة قصيرة احتياطًا. كانت تُحفظ للجلسة كلها، فإضافة ثُبّتت والتطبيق مفتوح لا تُسأل عن أي عمل حتى إعادة التشغيل
 * (بلاغ المالك 21 نوفمبر: Manga Million تعمل ولا تظهر في «المصادر»).
 */
const SOURCES_TTL_MS = 60_000;
const fillerIds = new Set();
function sources() {
  if (sourcesPromise && Date.now() - sourcesAt > SOURCES_TTL_MS) sourcesPromise = null;
  if (!sourcesPromise) sourcesAt = Date.now();
  // إضافة مستودع للكبار لا تُستعمل أبدًا، والإضافة غير العربية تكملة فصول فقط
  sourcesPromise ??= engine.sources().then((list) => {
    // المتخصص في الإباحية يختفي؛ العام «المختلط» يبقى وأعماله تُفلتر بـisAdult (قرار المالك، 16 نوفمبر). كان كل مصدر
    // مختلط ثبّته المستخدم (MangaDex مثلًا) يُستبعد كله
    const clean = (list ?? []).filter((s) => !adultSource(s));
    // سياسة المصادر (قرار المالك، 22 نوفمبر): عربي آمن يبني المكتبة، وأجنبي آمن للبحث، ومختلط للإثراء فقط
    noteSourceTiers(clean);
    for (const s of clean) {
      if (s.filler) fillerIds.add(String(s.id));
      if (s.lang) langById.set(String(s.id), String(s.lang).toLowerCase());
    }
    return clean;
  }).catch((error) => {
    sourcesPromise = null;
    throw error;
  });
  return sourcesPromise;
}

/** تصنيف مصدر مانجا على هذا الجهاز بعد قراءة بيان المصادر (عربي/أجنبي/مختلط/محظور). */
export async function mangaSourceTier(sourceId) {
  try { await sources(); } catch { /* بلا بيان: الحكم بالمعرّف وحده، بتشدد */ }
  return tierOf(sourceId);
}

/** المصادر التي يشغّلها هذا الجهاز الآن، أو null إن تعذّر معرفتها. */
async function runnableSources() {
  if (!available()) return null;
  try {
    return new Map((await sources()).map((source) => [String(source.id), source]));
  } catch {
    return null;
  }
}

/** قائمة المصادر تُعاد من المحرّك (بعد تثبيت إضافة أو إزالتها، وفي الاختبارات). */
let sourcesEpoch = 0;
/** جيل المصادر: ما جُمع من جيل أقدم فيه أعمال مصادر أُزيلت، وينقصه ما أُضيف. */
export const sourcesVersion = () => sourcesEpoch;
export function resetSources() {
  sourcesEpoch += 1;
  sourcesPromise = null;
  discovered.clear();
}

// مصدر أُضيف أو أُزيل (أو وصل صف الحساب من المزامنة): القائمة تُقرأ من جديد
onEntitlementChange(() => resetSources());
engine.onSourcesChanged?.(() => resetSources());

export const available = () => engine.isAvailable();

let sharedLatest = null;
export function setSharedLatest(fetchShared) { sharedLatest = fetchShared; }

/**
 * صيغ البحث بالترتيب (بلاغ المالك 22 نوفمبر: «The Savior’s Bucket List» لا نتائج): كما كُتب، ثم بفواصل
 * مستقيمة (’ ← ')، ثم بلا علامات. بحث أغلب المواقع حرفي، فالفاصلة المنحنية أو النقطتان تُفوّت العمل.
 * الصيغة التالية تُجرَّب على المصدر فقط إن لم تجد السابقة شيئًا: لا كلفة على البحث العادي.
 */
export function searchVariants(query) {
  const q = String(query ?? '').trim().replace(/\s+/g, ' ');
  if (!q) return [];
  const straight = q.replace(/[\u2018\u2019\u201A\u201B\u2032\u00B4`]/g, "'").replace(/[\u201C\u201D\u201E\u2033]/g, '"');
  const bare = straight.replace(/['"]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').replace(/\s+/g, ' ').trim();
  // «SPY×FAMILY» يكتبه الموقع «Spy x Family» (titleForms)
  return [...new Set([q, straight, ...titleForms(straight).slice(1), bare].filter(Boolean))];
}

/**
 * صيغ احتياطية عند فشل العنوان الكامل في محرك بحث موقع حرفي (مثل «The Northern Grand Duke’s Mad Son-in-Law»):
 * إزالة صيغة الملكية ('s → "") ثم الكلمات الدالة الثلاث الأولى حتى يرجع العمل ويرتّبه searchScore أولًا.
 */
export function searchFallbacks(query) {
  const base = searchVariants(query);
  const q = String(query ?? '').trim().replace(/\s+/g, ' ');
  if (!q) return [];
  const straight = q.replace(/[\u2018\u2019\u201A\u201B\u2032\u00B4`]/g, "'").replace(/[\u201C\u201D\u201E\u2033]/g, '"');
  const noPossessive = straight.replace(/'s\b/gi, '').replace(/['"]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').replace(/\s+/g, ' ').trim();
  const extra = [noPossessive];
  const core = noPossessive.split(' ').filter((w) => w.length >= 2 && !SEARCH_STOPWORDS.has(w.toLowerCase()));
  if (core.length >= 3) extra.push(core.slice(0, 3).join(' '));
  return [...new Set([...base, ...extra].filter(Boolean))];
}

/**
 * قرب العمل مما كُتب في البحث (بلاغ المالك: «بطاقة وحدة من العمل، وممكن تطلع 50 عمل غيره عادي، الأقرب أول»).
 * على كل أسماء العمل (عنوان كل نسخة وأسماؤها البديلة) بعد الطيّ نفسه: 4 مطابق تمامًا، 3 مطابق بلا مسافات،
 * 2 يبدأ به، 1 فيه كل كلماته، وإلا نسبة الكلمات المشتركة.
 */
const SEARCH_STOPWORDS = new Set([
  'the', 'a', 'an', 'of', 'in', 'on', 'at', 'to', 'for', 'and', 'or', 'my', 'your', 'our', 'his', 'her', 'its',
  'no', 'wa', 'ga', 'ni', 'wo', 'de', 'to', 'mo', 'kara', 'made',
  'من', 'في', 'على', 'عن', 'الى', 'إلى', 'مع', 'او', 'أو', 'و', 'ال',
]);

function boundedEditDistance(a, b, maxDist = 2) {
  const al = a.length;
  const bl = b.length;
  if (Math.abs(al - bl) > maxDist) return maxDist + 1;
  let prev = Array.from({ length: bl + 1 }, (_, j) => j);
  for (let i = 1; i <= al; i++) {
    const cur = [i];
    let rowMin = i;
    for (let j = 1; j <= bl; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      const val = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
      cur[j] = val;
      if (val < rowMin) rowMin = val;
    }
    if (rowMin > maxDist) return maxDist + 1;
    prev = cur;
  }
  return prev[bl];
}

function isNearWordMatch(qw, nw) {
  if (qw.length < 5 || nw.length < 5 || qw[0] !== nw[0]) return false;
  let prefix = 0;
  const limit = Math.min(qw.length, nw.length);
  while (prefix < limit && qw[prefix] === nw[prefix]) prefix++;
  const dist = boundedEditDistance(qw, nw, 2);
  if (dist <= 1 && qw.length >= 6) return true;
  return prefix >= 4 && dist <= 2 && dist / Math.max(qw.length, nw.length) <= 0.35;
}

export function searchScore(work, query) {
  const q = normalizeTitle(query);
  if (!q) return 0;
  const qCompact = q.replace(/ /g, '');
  const qWords = q.split(' ').filter(Boolean);
  const meaningful = qWords.length > 1 ? qWords.filter((w) => w.length >= 2 && !SEARCH_STOPWORDS.has(w)) : qWords;
  const coreWords = meaningful.length ? meaningful : qWords;
  const names = new Set(
    (work?.editions ?? [])
      .flatMap((e) => [e?.manga?.title, ...(e?.manga?.altNames ?? []), slugName(e?.manga)])
      .concat(work?.title)
      .map((t) => normalizeTitle(t))
      .filter(Boolean),
  );
  // A literal possessive may be omitted by a source. Only match the full normalized title, never arbitrary plural stems.
  const withoutPossessive = /['’]s\b/i.test(String(query)) ? normalizeTitle(String(query).replace(/['’]s\b/gi, '')) : '';
  let best = 0;
  for (const n of names) {
    const nCompact = n.replace(/ /g, '');
    const nWords = n.split(' ').filter(Boolean);
    let s = 0;
    if (n === q) {
      s = 4;
    } else if (nCompact === qCompact) {
      s = 3;
    } else if (withoutPossessive && n === withoutPossessive) {
      s = 1;
    } else if (n.startsWith(q)) {
      s = 2;
    } else if (q.length === 1) {
      // Single-character progressive query ("L"): only match titles with a word starting with that letter
      s = nWords.some((w) => w.startsWith(q)) ? 1 : 0;
    } else if (qCompact.length >= 3 && nCompact.includes(qCompact)) {
      s = 1.5;
    } else {
      // Multi-word progressive matching: exact or prefix match on meaningful words (never match stop-words alone)
      const matched = coreWords.filter((qw) =>
        nWords.some((nw) => nw === qw || (qw.length >= 2 && nw.startsWith(qw))),
      ).length;
      if (matched === coreWords.length) {
        s = 1;
      } else if (coreWords.length >= 2 && matched >= Math.ceil(coreWords.length * 0.6)) {
        s = matched / (coreWords.length + 1);
      } else {
        const fuzzyMatched = coreWords.filter((qw) =>
          nWords.some((nw) => nw === qw || (qw.length >= 2 && nw.startsWith(qw)) || isNearWordMatch(qw, nw)),
        ).length;
        s = fuzzyMatched === coreWords.length ? 0.35 : 0;
      }
    }
    if (s > best) best = s;
    if (best === 4) break;
  }
  return best;
}

/**
 * أسماء العمل المقصود بالبحث (بلاغ المالك 22 نوفمبر: «أي اسم بأي لغة»). المصادر تعرف العمل بالإنجليزي أو الروماجي أو
 * العربي، فالبحث بالياباني أو باسم بديل مختصر («OHSHC»، «몬스터») لا يجده عندها (6.7% و10.8% في القياس). الأسماء من
 * قاموس الجهاز إن طابق عملًا واحدًا، وإلا من AniList بمطابقة اسم عمل واحد بالضبط (الغموض لا أسماء)، والكبار لا يوسَّعون.
 * طلب واحد للعبارة في الجلسة.
 */
const queryNameCache = new Map();
export async function queryNames(query, { fetchMatches = fetchMangaMatches } = {}) {
  const q = normalizeTitle(query);
  if (!q) return [];
  if (queryNameCache.has(q)) return queryNameCache.get(q);
  let names = [];
  const hits = [...aliasMap()].filter(([key, list]) => key === q || (list ?? []).some((n) => normalizeTitle(n) === q));
  if (hits.length === 1) names = [hits[0][0], ...hits[0][1]];
  else if (!hits.length) {
    try {
      const found = (await fetchMatches([query])).get(query);
      if (found?.identity?.names?.length && found.verdict !== 'adult') names = found.identity.names;
    } catch { return []; /* بلا شبكة: البحث بما كُتب يكفي الآن، ولا يُحفظ «لا أسماء»: كان العمل لا يُوجد بقية الجلسة ولو عاد الاتصال */ }
  }
  const out = [...new Set(names.filter((n) => typeof n === 'string' && normalizeTitle(n) && normalizeTitle(n) !== q))];
  if (queryNameCache.size > 200) queryNameCache.delete(queryNameCache.keys().next().value);
  queryNameCache.set(q, out);
  return out;
}
export function _resetQueryNames() { queryNameCache.clear(); }
/**
 * الاسم الذي تفهمه المصادر (لاتيني أو عربي)، واحد فقط: اسمان (إنجليزي وروماجي) يجلبان نسختين لا دليل على أنهما عمل
 * واحد على جهاز جديد فتظهران بطاقتين (القياس: 209 من 453). بقية النسخ تنضم حين تُفتح البطاقة (discoverEditions).
 */
const sourceQueryNames = (names, query) => {
  const seen = new Set([normalizeTitle(query).replace(/ /g, '')]);
  return names.filter((n) => /^[\p{Script=Latin}\p{Script=Arabic}\p{N}\p{P}\p{Zs}\p{S}]+$/u.test(n)).filter((n) => {
    const k = normalizeTitle(n).replace(/ /g, '');
    if (!k || seen.has(k)) return false;
    seen.add(k);
    return true;
  }).slice(0, 1);
};
/** أعلى قرب بين النتائج: 3 فما فوق = وجدنا العمل بما كُتب، فلا حاجة لأسماء أخرى. */
const bestScore = (index, query) => Math.max(0, ...index.list().map((w) => searchScore(w, query)));

function listingPage(source, { kind = 'catalogue', page, query, genre }) {
  const request = () => requestSource(source, async () => {
    if (genre) return engine.genre(source.id, genre, page);
    if (query) {
      let last = null;
      for (const variant of searchVariants(query)) {
        last = await engine.search(source.id, variant, page);
        if (last?.mangas?.length) return last;
      }
      return last;
    }
    if (kind === 'popular') return engine.popular(source.id, page);
    if (kind === 'latest' || kind === 'latestListing') return engine.latest(source.id, page);
    return engine.catalogue(source.id, page);
  }, LISTING_TIMEOUT_MS);
  if (page === 1 && sharedLatest && !query && !genre && (kind === 'latest' || kind === 'latestListing')) {
    return sharedLatest(source.id, request);
  }
  return request();
}

const CHAPTER_UPDATES_KEY = 'chapterUpdates.v2';
const chapterId = (chapter) => {
  const number = chapterNumberOf(chapter);
  return number >= 0 ? `n:${number}` : `name:${normalizeTitle(chapter?.name) || chapter?.url || ''}`;
};
/** Per-pass page budget; the next page is persisted rather than discarded. */
const LATEST_PAGES = 4;
const CURSOR_KEYS = 150;
const listKey = (manga) => String(manga?.url ?? '') || normalizeTitle(manga?.title);

/**
 * أي أعمال قائمة Latest صعدت منذ المسح السابق (`prev`: ترتيب مفاتيحه حينها).
 *
 * القائمة مرتّبة بآخر تحديث: ما تحدّث بعد المسح السابق يعلو كل ما لم يتحدّث،
 * وما لم يتحدّث يبقى بترتيبه القديم. فمن الأسفل: ما دامت الأعمال القديمة بنفس
 * ترتيبها فهي لم تتحرك، وأول عمل يكسر الترتيب هو وكل ما فوقه صعد. الحدّ لا يُعدّ
 * مؤكدًا إلا بعملين قديمين متتاليين في الترتيب. يرجع فهرس أول عمل ثابت، أو -1
 * إن لم يتأكد حدّ في الصفحات المقروءة بعد (فكل ما فيها صعد، والصفحة التالية تُقرأ).
 */
export function latestBoundary(keys, prev) {
  const at = new Map(prev.map((k, i) => [k, i]));
  let min = Infinity;
  let stable = -1;
  for (let i = keys.length - 1; i >= 0; i -= 1) {
    const p = at.get(keys[i]);
    if (p == null) continue;
    if (p > min) break;
    if (min !== Infinity) stable = i;
    min = p;
  }
  return stable;
}

/**
 * Audit every work on fetched pages, including stationary works. Continue beyond
 * the page budget on the next pass. Chapter failures and cancellation retain the
 * full work payload so a work removed from Latest can still be retried.
 * Source baselines on the server, rather than list motion, decide real advances.
 */
export async function collectLatestChapters(list, page, {
  latest = null,
  chapters = (id, manga) => engine.chapters(id, manga),
  listed = noteListed,
  now = Date.now(),
  onUpdate = () => {},
  known = { initialized: false, workChapters: {}, observed: {}, lastUpdate: {}, cursors: {} },
  concurrency = 8,
  shouldContinue = () => true,
  maxPages = LATEST_PAGES,
} = {}) {
  known ??= { initialized: false, workChapters: {}, observed: {}, lastUpdate: {}, cursors: {} };
  const entries = [];
  const next = {
    initialized: true,
    workChapters: { ...(known.workChapters ?? {}) },
    observed: { ...(known.observed ?? {}) },
    lastUpdate: { ...(known.lastUpdate ?? {}) },
    cursors: { ...(known.cursors ?? {}) },
  };
  let hasNextPage = false;

  const diagnostics = { pages: 0, chapterRequests: 0, failedPages: 0, failedChapters: 0, pendingSources: 0 };
  // Four pages is a per-pass budget, not a coverage cap. Continue deeper pages
  // next time while revisiting the head, and retain actual failed manga payloads.
  const plan = async (source) => {
    const prev = known.cursors?.[source.id] ?? null;
    const mangas = [];
    let more = false;
    let nextPage = prev?.nextPage ?? page;
    const pages = [page];
    for (let p = Math.max(page + 1, nextPage); pages.length < maxPages; p++) pages.push(p);
    let stopped = false;
    for (const p of pages) {
      if (!shouldContinue()) { stopped = true; break; }
      let value;
      try {
        diagnostics.pages++;
        value = await (latest
          ? withTimeout(latest(source.id, p), LISTING_TIMEOUT_MS)
          : listingPage(source, { kind: 'latest', page: p }));
      } catch {
        diagnostics.failedPages++;
        nextPage = p;
        stopped = true;
        break;
      }
      more = Boolean(value?.hasNextPage);
      if (p === page) hasNextPage ||= more;
      const seen = new Set(mangas.map(listKey));
      for (const manga of value?.mangas ?? []) {
        const key = listKey(manga);
        if (key && !seen.has(key)) { mangas.push(manga); seen.add(key); }
      }
      nextPage = p + 1;
      if (!more) { nextPage = page; break; }
    }
    const keys = mangas.map(listKey);
    const stable = prev ? latestBoundary(keys, prev.keys ?? []) : -1;
    const moved = !prev ? 0 : stable >= 0 ? stable : keys.length;
    const tasks = new Map();
    // Retry even when the work disappeared from the next listing. The timestamp
    // is only a listing hint; the server requires a real chapter baseline.
    for (const [key, value] of Object.entries(prev?.retry ?? {})) {
      if (value?.manga) tasks.set(key, { source, manga: value.manga, position: value.position ?? keys.length, key, since: value.since ?? null });
    }
    const retryKeys = new Set(tasks.keys());
    keys.forEach((key, position) => {
      const oldRetry = prev?.retry?.[key];
      const since = tasks.get(key)?.since ?? (typeof oldRetry === 'number' ? oldRetry : null) ?? (prev && position < moved ? prev.at : null);
      // Every fetched page is audited: stationary works can publish chapters.
      if (!tasks.has(key)) tasks.set(key, { source, manga: mangas[position], position, key, since });
    });
    if (!tasks.size && !stopped) return null;
    const tail = (prev?.keys ?? []).filter(k => !keys.includes(k));
    const pending = nextPage !== page || stopped;
    if (pending) diagnostics.pendingSources++;
    return { tasks: [...tasks.values()].filter(t => retryKeys.has(t.key)).reverse().concat([...tasks.values()].filter(t => !retryKeys.has(t.key)).reverse()), cursor: {
      at: pending ? prev?.at ?? now : now,
      keys: [...keys, ...tail].slice(0, CURSOR_KEYS),
      ...(pending ? { nextPage } : {}),
    } };
  };

  const fetchChapters = async ({ source, manga, position, since }) => {
    if (since) listed(source.id, manga, since);
    diagnostics.chapterRequests++;
    const rows = await withTimeout(chapters(source.id, manga), LISTING_TIMEOUT_MS);
    if (!rows.length) return;
    const id = normalizeTitle(manga.title);
    if (!id) return;
    const before = new Set(known.workChapters?.[id] ?? []);
    const unseen = known.initialized ? rows.filter((r) => !before.has(chapterId(r))) : [];
    const latestKnown = rows.find((r) => chapterId(r) === known.lastUpdate?.[id]);
    const pick = latestKnown && !unseen.length ? latestKnown : (unseen.length ? unseen : rows).reduce((best, row) =>
      !best || chapterNumberOf(row) > chapterNumberOf(best) ? row : best, null);
    const observedAt = unseen.length ? now : known.observed?.[id] ?? 0;
    next.workChapters[id] = [...new Set([...(next.workChapters[id] ?? []), ...rows.map(chapterId)])];
    next.observed[id] = Math.max(next.observed[id] ?? 0, observedAt);
    if (unseen.length) next.lastUpdate[id] = chapterId(pick);
    entries.push({ source, manga, chapter: pick, chapters: rows, observedAt, position });
    onUpdate(entries, hasNextPage);
  };

  // مصدر لكل عامل: فصول المصدر الواحد واحدًا بعد واحد (لا نُغرق موقعًا)، والمصادر بالتوازي
  let sourceCursor = 0;
  const worker = async () => {
    while (sourceCursor < list.length && shouldContinue()) {
      const source = list[sourceCursor++];
      let planned;
      try {
        planned = await plan(source);
      } catch {
        planned = null;
      }
      if (!planned) continue; // مصدر لا يرد لا يحبس المصادر الأسرع، ومؤشره القديم يبقى
      const retry = {};
      for (const task of planned.tasks) {
        if (!shouldContinue()) { retry[task.key] = { manga: task.manga, since: task.since, position: task.position }; continue; }
        try {
          await fetchChapters(task);
        } catch {
          // عملٌ لم يُجلب يُعاد في المسح التالي ما دامت شهادته قائمة
          diagnostics.failedChapters++;
          retry[task.key] = { manga: task.manga, since: task.since, position: task.position };
        }
      }
      next.cursors[source.id] = { ...planned.cursor, ...(Object.keys(retry).length ? { retry } : {}) };
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, Math.max(1, list.length)) }, worker));
  entries.sort((a, b) => b.observedAt - a.observedAt || a.position - b.position || sourceRank(a.source.id) - sourceRank(b.source.id));
  next.scan = { ...diagnostics, at: now };
  return { entries, hasNextPage, known: next, diagnostics };
}

function recentWorks(entries) {
  const index = workIndex();
  const observed = new Map();
  for (const { source, manga, chapter, chapters, observedAt } of entries) {
    const hit = index.add({ sourceId: source.id, label: source.label, manga, chapters });
    if (!hit) continue;
    if (!observed.has(hit.key) || observedAt > observed.get(hit.key).at) observed.set(hit.key, { chapter, at: observedAt });
  }
  const works = index.list().filter((w) => !isWestern(w) && !isAdult(w) && surfaceAllows(w));
  // ما رُصد لكل نسخة يصير للبطاقة التي انضمت إليها (الأحدث يفوز)
  for (const [own, seen] of [...observed]) {
    const key = index.keyOf(own);
    if (key === own) continue;
    observed.delete(own);
    if (!observed.has(key) || seen.at > observed.get(key).at) observed.set(key, seen);
  }
  for (const w of works) {
    w.editions.sort((a, b) => sourceRank(a.sourceId) - sourceRank(b.sourceId));
    w.title = w.editions[0]?.manga?.title ?? w.title;
    w.thumbnailUrl = coverOf(w);
  }
  works.sort((a, b) => observed.get(b.key).at - observed.get(a.key).at);
  return works.map((w) => {
    const count = mergeChapters(w.editions, { rank: sourceRank }).length;
    const light = { ...w, editions: w.editions.map(({ chapters, ...edition }) => edition) };
    return { ...toV35Work(light), chapters: count || null, _latestChapter: observed.get(w.key).chapter };
  });
}

/** عدد الفصول المتاحة من اتحاد المصادر، أو null إن لم يرد أي مصدر. */
export async function countWorkChapters(v35work) {
  if (Number.isInteger(v35work?.chapters) && v35work.chapters >= 0) return v35work.chapters;
  const cached = await readWork(String(v35work?.id));
  if (cached?.editions?.some((e) => e.chapters?.length) && Date.now() - (cached.at ?? 0) < 10 * 60_000)
    return mergeChapters(cached.editions, { rank: sourceRank }).length;
  const editions = v35work?._work?.editions ?? [];
  if (!editions.length) return null;
  const { ok } = await gather(editions, async (e) => ({
    ...e, chapters: await withTimeout(engine.chapters(e.sourceId, e.manga), LISTING_TIMEOUT_MS),
  }));
  if (!ok.length) return null;
  return mergeChapters(ok.map((r) => r.value), { rank: sourceRank }).length;
}

/** بطاقة العمل تقرأ العدد المحفوظ فقط؛ لا تسأل المصادر أثناء رسم الرئيسية أو البحث. */
export async function cachedWorkChapterCount(v35work) {
  if (Number.isInteger(v35work?.chapters) && v35work.chapters >= 0) return v35work.chapters;
  const cached = await readWork(String(v35work?.id)).catch(() => null);
  return cached?.editions?.some((e) => e.chapters?.length)
    ? countMainChapters(mergeChapters(cached.editions, { rank: sourceRank })) : null;
}

/**
 * مصدر «تكملة» (`<pkg>@<lang>`، الإنجليزية: MangaDex وWeeb Central وغيرهما):
 * العربي أولًا دائمًا. لا يبني قوائم؛ يملأ فقط فصول عملٍ له نسخة عربية، والفصل
 * العربي بنفس الرقم يغلبه متى نزل. ويظهر في المصادر بعد العربي، بوسم «إنجليزي».
 */
export const isFiller = (sourceId) => String(sourceId ?? '').includes('@') || fillerIds.has(String(sourceId ?? ''));

/**
 * لغة مصدر غير عربي (قرار المالك، 16 نوفمبر): البطاقة والفصل يقولان «إنجليزي» أو «ياباني»… بصدق؛ العربي بلا وسم.
 * من المصدر نفسه (lang)، أو لاحقة `@en`، أو مقطع اللغة في اسم حزمة Mihon (`extension.en.`).
 */
const LANG_NAMES = {
  en: 'إنجليزي', ja: 'ياباني', ko: 'كوري', zh: 'صيني', 'zh-hans': 'صيني', 'zh-hant': 'صيني', es: 'إسباني', 'es-419': 'إسباني',
  pt: 'برتغالي', 'pt-br': 'برازيلي', it: 'إيطالي', fr: 'فرنسي', de: 'ألماني', ru: 'روسي', tr: 'تركي', id: 'إندونيسي',
  vi: 'فيتنامي', th: 'تايلندي', pl: 'بولندي', uk: 'أوكراني', fa: 'فارسي', hi: 'هندي', ms: 'ماليزي', fil: 'فلبيني', nl: 'هولندي',
};
const langById = new Map();
export function sourceLang(sourceId) {
  const id = String(sourceId ?? '');
  const known = langById.get(id);
  if (known) return known;
  const suffix = /@([a-z]{2,3}(?:-[a-z0-9]{2,4})?)$/i.exec(id)?.[1];
  if (suffix && suffix !== 'filler') return suffix.toLowerCase();
  return /\.extension\.([a-z]{2,3}(?:-[a-z0-9]{2,4})?)\./i.exec(id)?.[1]?.toLowerCase() ?? null;
}
/** لغة فصول المصدر للترجمة: `ar` للعربي، ورمز لغته لغيره. مجهولة = إنجليزي كما كانت، وإضافة متعددة اللغات = auto. */
export function chapterLang(sourceId) {
  const lang = sourceLang(sourceId);
  if (!isFiller(sourceId) || lang === 'ar') return 'ar';
  return !lang ? 'en' : lang === 'all' ? 'auto' : lang.split('-')[0];
}
/** اسم اللغة بالعربي لمصدر غير عربي، أو null للعربي والمجهول. */
export function foreignLangName(sourceId) {
  const lang = sourceLang(sourceId);
  if (!lang || lang === 'ar' || lang === 'all') return isFiller(sourceId) ? 'أجنبي' : null;
  return LANG_NAMES[lang] ?? LANG_NAMES[lang.split('-')[0]] ?? 'أجنبي';
}
/** عمل بلا نسخة عربية: لغة نسخه (واحدة إن اتفقت، وإلا «أجنبي»)؛ null إن كان فيه عربي. */
export function workForeignLang(work) {
  const editions = work?.editions ?? [];
  if (!editions.length || editions.some((e) => !foreignLangName(e.sourceId))) return null;
  const names = new Set(editions.map((e) => foreignLangName(e.sourceId)));
  return names.size === 1 ? [...names][0] : 'أجنبي';
}

/** A clicked release contributes its provider even when this work is already saved. */
export function withUpdateSources(base, group) {
  const editions=new Map((base._work?.editions??[]).map(e=>[e.sourceId,e]));
  const locks=new Map((base._lockedSources??[]).map(s=>[s.sourceId,s]));
  for(const s of group.sources??[])if(s?.s&&Object.prototype.hasOwnProperty.call(s,'lockedMax')){
    if(Number.isFinite(s.lockedMax)&&s.lockedMax>=0)locks.set(s.s,{sourceId:s.s,label:sourceLabel({sourceId:s.s,label:s.s}),lockedMax:s.lockedMax});
    else locks.delete(s.s);
  }
  const incoming=(group.sources??[]).filter(s=>s?.s&&s.u).map(s=>{
    const old=editions.get(s.s);
    // غلاف الحدث لمصدره وحده (coverSource): كان يُنسب لكل نسخ العمل فيُطلب بترويسات مصدر آخر ويُرفض (حرف بدل غلاف)
    const ownCover=group.cover&&(group.coverSource==null||group.coverSource===s.s)?group.cover:null;
    return {sourceId:s.s,label:old?.label??s.s,manga:{...old?.manga,url:s.u,title:s.t??group.title,thumbnailUrl:ownCover??old?.manga?.thumbnailUrl??null,memo:s.m??old?.manga?.memo??''}};
  });
  for(const e of incoming)editions.set(e.sourceId,e);
  return {...base,_work:{...base._work,editions:[...editions.values()]},_updateEditions:incoming,_lockedSources:[...locks.values()]};
}

const arabicSource = id => /@ar$/.test(String(id)) || !isFiller(id);
export function requestedChapterRow(work,number,{arabicOnly=false}={}) {
  return work?._chapters?.find(row=>row.number===number&&(!arabicOnly||(/@ar$/.test(String(row.sourceId))||((!row.lang||row.lang==='ar')&&arabicSource(row.sourceId)))))??null;
}
/** أسماء المصادر المعروفة حين لا يحمل المصدر اسمًا (حزمة بلا name، أو نسخة من الخادم بلا label). */
const KNOWN_NAMES = {
  teamx: 'Team X', mangaswat: 'MangaSwat', manga3asq: '3asq', mangastarz: 'Manga Starz', mangaspark: 'MangaSpark',
  mangalek: 'Mangalek', hizomanga: 'HizoManga', mangalink: 'Manga Link', mangalionz: 'MangaLionz', azora: 'Azora',
  lavascans: 'Lava Scans', mangadex: 'MangaDex', mangadar: 'MangaDar', olympustaff: 'Olympus Staff',
};
/**
 * اسم بشري دائمًا: معرّف حزمة (`eu.kanade.tachiyomi.extension.ar.teamx`) لا يظهر
 * للقارئ أبدًا. الاسم المعطى يُحترم إن لم يكن هو المعرّف نفسه.
 */
export function displayName(label, sourceId) {
  const id = sourcePackage(sourceId);
  const raw = String(label ?? '').trim();
  // معرّف بأي صيغة (`pkg`، `pkg@lang`، `pkg#رقم`) ليس اسمًا: لا يظهر للقارئ
  if (raw && raw !== id && raw !== String(sourceId ?? '') && !/^[a-z]+(\.[a-z0-9_]+){2,}(?:[#@][\w-]+)?$/i.test(raw)) return raw;
  const slug = sourcePackage(raw || id).split('.').pop()?.toLowerCase() ?? '';
  if (KNOWN_NAMES[slug]) return KNOWN_NAMES[slug];
  return slug ? slug.charAt(0).toUpperCase() + slug.slice(1) : 'مصدر';
}
/** اسم المصدر كما يُعرض: غير العربي موسوم بلغته، فلا يلتبس MangaDex العربي بالإنجليزي ولا الكوري به. */
export const sourceLabel = (s) => {
  const name = displayName(s?.label, s?.sourceId);
  if (chapterLang(s?.sourceId) === 'ar') return name;
  return `${name} · ${sourceLang(s.sourceId) ? foreignLangName(s.sourceId) : LANG_NAMES.en}`;
};
/** شرائح المصادر: العربي أولًا ثم الإنجليزي ثم غيره، وداخل كلٍّ بالأوثق. */
const sourceList = (editions) =>
  [...editions]
    .sort((a, b) => sourceRank(a.sourceId) - sourceRank(b.sourceId) || String(a.sourceId).localeCompare(String(b.sourceId)))
    .map((v) => ({ sourceId: v.sourceId, label: sourceLabel(v), count: countMainChapters(v.chapters), lang: chapterLang(v.sourceId) }));
/**
 * مرايا الموقع الواحد مصدر واحد في القوائم والبحث: طلب واحد لا خمسة، ونسخة واحدة
 * لا خمس. يُختار أولها في ترتيب العائلة (Mangalek يعمل حتى عبر جالب الويب حيث
 * تتحدّى Cloudflare بقية النطاقات)، والبقية بدائل في صفحة العمل.
 */
export function collapseMirrors(list) {
  const slug = (s) => sourcePackage(s.id).split('.').pop()?.toLowerCase() ?? '';
  const rank = (s) => MIRROR_FAMILIES.find((f) => f.includes(slug(s)))?.indexOf(slug(s)) ?? 0;
  const best = new Map();
  for (const s of list) {
    const f = mirrorFamily(s.id);
    if (f === String(s.id)) continue;
    if (!best.has(f) || rank(s) < rank(best.get(f))) best.set(f, s);
  }
  return list.filter((s) => {
    const f = mirrorFamily(s.id);
    return f === String(s.id) || best.get(f) === s;
  });
}
/**
 * مصادر القائمة (قرار المالك، 22 نوفمبر، يحلّ محل قرار 16 نوفمبر «الأجنبي في كل مكان» الذي أغرق «آخر التحديثات»):
 * الرئيسية و«آخر التحديثات» والأقسام من المصدر العربي الآمن وحده، والبحث المقصود (`query`) من العربي والأجنبي الآمن.
 * المختلط لا يُسأل عن قائمة ولا بحث أبدًا: يُثري الأعمال الموجودة فقط (discoverEditions).
 */
const listingSources = async ({ query = '' } = {}) => {
  const all = await sources();
  const search = Boolean(String(query ?? '').trim());
  return collapseMirrors(all.filter((s) => (search ? searchable(s.id) : buildsLibrary(s.id))));
};

/**
 * بوابة العرض الأخيرة لكل بطاقة في قائمة أو بحث، فوق اختيار المصادر (بطاقة من الفهرس المحفوظ قد تحمل نسخًا قديمة). الإيتشي محجوب في الاثنين
 * (المالك، 2 يناير 2027؛ كان البحث يعرضه):
 * - المكتبة: نسخة عربية آمنة واحدة على الأقل.
 * - البحث: نسخة آمنة. وعمل بلا نسخة عربية: AniList يمنع ولا يسمح (المالك، 2 يناير 2027: «شهادته ليست مهمة»). ما يعرف أنه وسخ لا يظهر، وما لا يعرفه
 *   تحكم فيه صفحته في مصدره (vouch): تصنيفاتها نظيفة فيظهر في أي بحث، وبلا تصنيفات يظهر لمن كتب اسمه.
 */
export function surfaceAllows(work, { search = false, query = '' } = {}) {
  const editions = work?.editions ?? [];
  if (editions.some((e) => ecchiManga(e.manga))) return false;
  // ما عرفه AniList من قبل مثيرًا أو للكبار لا يعود إلى قائمة، ولو سكت عنه مصدره العربي
  const verdict = officialVerdict(work);
  if (verdict === 'adult' || verdict === 'ecchi') return false;
  if (!search) return editions.some((e) => buildsLibrary(e.sourceId));
  if (!editions.some((e) => searchable(e.sourceId))) return false;
  if (editions.some((e) => buildsLibrary(e.sourceId))) return true;
  const page = vouched.get(work.key);
  if (page === 'dirty') return false;
  return verdict === 'clean' || page === 'clean' || (page === 'silent' && named(work, query));
}
const officialVerdict = (work) => workVerdict((work.editions ?? []).map((e) => e.manga?.title).filter(Boolean));
/** مفتاح العمل ⇐ ما تقوله صفحته في مصدره: `clean` | `dirty` | `silent` (بلا تصنيفات). للجلسة. */
const vouched = new Map();
const named = (work, query) => { const s = searchScore(work, query); return s >= 3 || (s === 2 && normalizeTitle(query).split(' ').length > 1); };
/** ما يقول نوع العمل أو حالته لا محتواه: صفحة لا تحمل غيره بلا تصنيفات. */
const NOT_A_GENRE = /^(?:manga|manhwa|manhua|webtoons?|comics?|web ?comic|ongoing|completed?|hiatus|full colou?r|long strip|korean|chinese|japanese|english)$/i;
const describes = (manga) => [manga?.genre ?? manga?.genres ?? []].flat().flatMap((g) => String(g).split(',')).map((g) => g.trim()).some((g) => g && !NOT_A_GENRE.test(g));
/** أعمال إنجليزية لا يعرفها AniList: تُقرأ صفحة كل واحد في مصدره، أربعًا معًا، والأقرب لما كُتب أولًا. `onEach` بعد كل صفحة. */
export async function vouch(works, query, { limit = 12, onEach = () => {} } = {}) {
  const ask = works.filter((w) => foreignOnly(w) && !vouched.has(w.key) && !['clean', 'ecchi', 'adult'].includes(officialVerdict(w)))
    .map((w) => [searchScore(w, query), w]).sort((a, b) => b[0] - a[0]).slice(0, limit).map(([, w]) => w);
  let next = 0;
  const reader = async () => {
    while (next < ask.length) {
      const w = ask[next++], edition = w.editions.find((e) => searchable(e.sourceId));
      const page = edition && await withTimeout(engine.series(edition.sourceId, edition.manga), SEARCH_TIMEOUT_MS).catch(() => null);
      if (!page?.manga) continue; // لم تُقرأ: لا حكم، ويُسأل عنها في البحث التالي
      const seen = { ...edition.manga, ...page.manga, title: edition.manga.title };
      if (adultManga(seen)) for (const k of [w.key, ...(w.keys ?? [])]) blockKey(k);
      vouched.set(w.key, adultManga(seen) || ecchiManga(seen) ? 'dirty' : describes(seen) ? 'clean' : 'silent');
      onEach();
    }
  };
  await Promise.all(Array.from({ length: 4 }, reader));
}
/**
 * المختلط يكمل فصول عمل له مصدر آمن، ولا يفتح عملًا وحده (قرار المالك، 22 نوفمبر). كانت صفحة المصدر تطبّقه وحدها، فأعمال من «توب 10» والبحث لا
 * يملكها إلا مصدر مختلط تُفتح بفصوله (بلاغه، 2 يناير 2027). ما حُفظ من نسخه يبقى، ويعود حين يُعرف للعمل مصدر آمن.
 */
const backed = (editions) => (editions.some((e) => searchable(e.sourceId)) ? editions : editions.filter((e) => !enrichOnly(e.sourceId)));
const foreignOnly = (work) => !(work?.editions ?? []).some((e) => buildsLibrary(e.sourceId));

/**
 * يسأل AniList عن حكم عناوين الأعمال الأجنبية في نتائج البحث (20 عنوانًا للطلب، مرة لكل عنوان؛ المجهول يُعاد بعد أيام).
 * عنوان حكمه «للكبار» يُحجب مفتاح عمله في كل مكان.
 */
export async function verifyForeignWorks(works, { fetchMatches = fetchMangaMatches, limit = 40 } = {}) {
  const titles = [...new Set(works.filter(foreignOnly).flatMap((w) => (w.editions ?? []).map((e) => e.manga?.title)).filter((t) => t && needsVerdict(t)))].slice(0, limit);
  await Promise.all([0, 20].filter((i) => i < titles.length).map(async (i) => {
    const found = await fetchMatches(titles.slice(i, i + 20)).catch(() => null);
    if (found) noteVerdicts([...found].map(([title, m]) => [title, m?.verdict ?? 'unknown']));
  }));
  for (const w of works) if (workVerdict((w.editions ?? []).map((e) => e.manga?.title).filter(Boolean)) === 'adult') for (const k of [w.key, ...(w.keys ?? [])]) blockKey(k);
}
const PAGE_WAIT_MS = 1500;
/**
 * أعمال صفحة مصدر: ما عُرف أنه وسخ لا يظهر فيها، ولو سكت عنه الموقع. العربي بالمحفوظ وحده. والإنجليزي يُسأل AniList عن عناوينه قبل الرسم بمهلة
 * قصيرة، ولا إيتشي فيه؛ وما حُكم عليه بعدها يُبلَّغ به (`late`) فيُرفع. المجهول يبقى: المصدر آمن، فلا يُضيَّق عليه (المالك، 2 يناير 2027).
 */
export async function cleanListing(sourceId, items, late = () => {}, { waitMs = PAGE_WAIT_MS, fetchMatches = fetchMangaMatches } = {}) {
  const arabic = (await mangaSourceTier(sourceId)) === ARABIC, keyOf = (w) => normalizeTitle(w?.title ?? w?.name);
  const dirty = (w) => { const v = arabic ? null : workVerdict([w?.title ?? w?.name].filter(Boolean)); return isBlockedKey(keyOf(w)) || v === 'adult' || v === 'ecchi' || (!arabic && ecchiManga(w)); };
  if (arabic) return items.filter((w) => !dirty(w));
  const works = items.filter((w) => keyOf(w)).map((w) => ({ key: keyOf(w), editions: [{ sourceId, manga: { title: w.title ?? w.name } }] }));
  const asked = verifyForeignWorks(works, { fetchMatches }).catch(() => {});
  let drawn = false;
  void asked.then(() => { if (drawn) { const gone = items.filter(dirty); if (gone.length) late(gone); } });
  await Promise.race([asked, new Promise((r) => setTimeout(r, waitMs))]);
  drawn = true;
  return items.filter((w) => !dirty(w));
}
/**
 * فصول التكملة تُعرض كأي فصل: «الفصل 23» لا «Chapter 23»، وبلا اسم مصدرها.
 * القارئ لا يرى لغتين؛ والترجمة تعرف لغة الفصل من `lang`.
 */
export function localizeFiller(rows, { keepLabel = false } = {}) {
  return rows.map((row) =>
    chapterLang(row.sourceId) !== 'ar' && row.number >= 0
      ? {
          ...row,
          label: keepLabel ? sourceLabel(row) : null,
          lang: chapterLang(row.sourceId),
          langLabel: foreignLangName(row.sourceId),
          chapter: { ...row.chapter, name: `الفصل ${row.number}`, originalName: row.chapter?.name ?? null },
        }
      : row,
  );
}


// ───────────────── مانجا ومانهوا ومانها فقط ─────────────────
//
// لا كوميكس غربية ولا كرتون. أغلبها يأتي من مصادر عربية (Comic Verse يوسمها
// DC وMARVEL وIMAGE، وDilar «كوميك»، وMangaTime «comic»)، وبعض المصادر لا
// تعطي تصنيفًا في القوائم أصلًا (مانجا ستارز ومانجا سبارك) فيُعرف بعنوانه.
// وما كشفته صفحة تفاصيله يُحفظ على الجهاز فلا يعود للقوائم.

/** وسوم تصنيف تعني عملًا غربيًا. مطابقة كاملة للوسم: «كوميدي» ليس «كوميك». */
const WESTERN_TAGS = new Set([
  'comic', 'comics', 'western', 'western comic', 'american', 'oel', 'cartoon', 'cartoons', 'superhero comic',
  'marvel', 'marvel comics', 'dc', 'dc comics', 'image', 'image comics', 'dark horse', 'idw', 'boom! studios',
  'كوميك', 'كوميكس', 'كومكس', 'كوميكس غربي', 'كوميك غربي', 'غربي', 'غربية', 'امريكي', 'أمريكي', 'كرتون', 'كارتون', 'مارفل', 'دي سي',
]);
/** أعمال غربية لا تخطئها العين، لمصادر بلا تصنيف في القوائم. */
const WESTERN_TITLE = new RegExp(
  '\\b(' +
    [
      'batman', 'superman', 'spider[- ]?man', 'spider[- ]?verse', 'avengers', 'x-?men', 'deadpool', 'wolverine', 'iron man', 'captain america',
      'justice league', 'wonder woman', 'catwoman', 'harley quinn', 'teen titans', 'suicide squad', 'green lantern', 'aquaman',
      'fantastic four', 'guardians of the galaxy', 'doctor strange', 'black panther', 'hellboy', 'star wars', 'transformers',
      'walking dead', 'adventure time', 'simpsons', 'scooby[- ]?doo', 'ninja turtles', 'tmnt', 'lore olympus', 'gotham',
    ].join('|') +
    ')\\b',
  'i',
);
const tagsOf = (manga) =>
  String(manga?.genre ?? '')
    .split(',')
    .map((g) => g.trim().toLowerCase())
    .filter(Boolean);
/** نسخة عملٍ غربية: بوسمها أو بعنوانها. */
export function isWesternManga(manga) {
  if (!manga) return false;
  if (tagsOf(manga).some((t) => WESTERN_TAGS.has(t))) return true;
  return WESTERN_TITLE.test(String(manga.title ?? ''));
}
const WESTERN_KEY = 'vantara.western.v1';
const learnedWestern = (() => {
  try {
    return new Set(JSON.parse(localStorage.getItem(WESTERN_KEY) ?? '[]'));
  } catch {
    return new Set();
  }
})();
function learnWestern(key) {
  if (!key || learnedWestern.has(key)) return;
  learnedWestern.add(key);
  try {
    localStorage.setItem(WESTERN_KEY, JSON.stringify([...learnedWestern].slice(-3000)));
  } catch {
    // تفضيل جهاز لا حقيقة
  }
}
/** عملٌ لا نعرضه في القوائم: أي نسخة منه غربية، أو كشفته تفاصيله قبل. */
export const isWestern = (work) => learnedWestern.has(work?.key) || (work?.editions ?? []).some((e) => isWesternManga(e.manga));
/** محتوى للكبار (هنتاي، BL/GL…): لا يظهر في أي قائمة، حتى في البحث. انظر adult-filter.js. */
export const isAdult = (work) => isBlockedKey(work?.key) || (work?.keys ?? []).some(isBlockedKey) || (work?.editions ?? []).some((e) => adultManga(e.manga));

/**
 * صفحة من كل المصادر معًا، مدموجة أعمالًا.
 *
 * `kind`: `catalogue` (الكتالوج كاملًا)، `popular`، `latest`، أو بحث بنص.
 * المصدر الساقط لا يُسقط الصفحة (`gather` بـallSettled).
 */
export async function browse({ kind = 'catalogue', page = 1, query = '', genre = null, keepWestern = false } = {}) {
  await loadAliases(); // The first page must use the shipped aliases.
  const list = await listingSources({ query });
  const { ok } = await gather(list, (source) => listingPage(source, { kind, page, query, genre }));
  const index = workIndex();
  const positions = new Map();
  let hasNextPage = false;
  // بترتيب ثابت للمصادر لا بترتيب ردّها: العنوان والغلاف الأولان من أوثقها
  const pages = await Promise.all(ok.map(async ({ source, value }) => ({ source, value: await withMangaDexNames(source.id, value) })));
  for (const { source, value } of pages.sort((a, b) => sourceRank(a.source.id) - sourceRank(b.source.id) || String(a.source.id).localeCompare(String(b.source.id)))) {
    hasNextPage ||= Boolean(value?.hasNextPage);
    addPage(index, positions, source, value);
  }
  // البحث بالياباني أو باسم بديل: المصادر تُسأل بأسماء العمل التي تعرفها، والترتيب يعرف أنها أسماؤه
  const also = query && bestScore(index, query) < 3 ? await queryNames(query) : [];
  for (const name of sourceQueryNames(also, query)) {
    const more = await gather(list, (source) => listingPage(source, { kind, page, query: name, genre }));
    for (const { source, value } of more.ok) addPage(index, positions, source, await withMangaDexNames(source.id, value));
  }
  if (query && !also.length && !index.list().length && /['’]s\b/i.test(query)) {
    const ordinary = new Set(searchVariants(query));
    for (const variant of searchFallbacks(query).filter((v) => !ordinary.has(v)).slice(0, 2)) {
      const more = await gather(list, (source) => listingPage(source, { kind, page, query: variant, genre }));
      for (const { source, value } of more.ok) addPage(index, positions, source, await withMangaDexNames(source.id, value));
      if (bestScore(index, query) >= 1) break;
    }
  }
  // البحث: الأعمال الأجنبية تنتظر حكم AniList قبل أن تظهر (المجهول لا يُعرض)
  if (query) { await verifyForeignWorks(index.list()); await vouch(index.list(), query); }
  return { items: ranked(index, positions, query || genre ? 'search' : kind, { keepWestern, query, also }).map(toV35Work), hasNextPage, page };
}

// ───────────────── «إنجليزي فقط» (english-only.js): أعمال بلا نسخة عربية في مصادرك ─────────────────

/** المصادر الإنجليزية الآمنة وحدها. المختلط يُثري ولا يُتصفح (سياسة المصادر)، فلا يدخل هنا. */
const englishSources = async () => collapseMirrors((await sources()).filter((s) => tierOf(s.id) === FOREIGN && chapterLang(s.id) === 'en'));
const arabicSources = async () => collapseMirrors((await sources()).filter((s) => buildsLibrary(s.id))).sort((a, b) => sourceRank(a.id) - sourceRank(b.id));
/** ما يتغير به القسم: مصدر إنجليزي أُضيف أو أُزيل، أو مصدر عربي جديد قد يكون فيه العمل. */
export const englishShelf = async () => ({ english: (await englishSources()).map((s) => String(s.id)).sort(), arabic: (await arabicSources()).map((s) => String(s.id)).sort() });
/** الأشهر في المصادر الإنجليزية، مدموجًا أعمالًا. مرشحون فقط: لا يُعرض منهم شيء قبل حكم spotless.js. */
export async function englishCandidates(page = 1) {
  await loadAliases();
  const { ok } = await gather(await englishSources(), (source) => listingPage(source, { kind: 'popular', page }));
  const index = workIndex(), positions = new Map();
  let hasNextPage = false;
  for (const { source, value } of ok.sort((a, b) => String(a.source.id).localeCompare(String(b.source.id)))) { hasNextPage ||= Boolean(value?.hasNextPage); addPage(index, positions, source, value); }
  const works = index.list().filter((w) => !isWestern(w) && !isAdult(w) && !isEmptyWork(w) && foreignOnly(w) && !w.editions.some((e) => ecchiManga(e.manga)));
  const byWork = new Map();
  for (const [own, list] of positions) { const key = index.keyOf(own); byWork.set(key, [...(byWork.get(key) ?? []), ...list]); }
  return { items: rankListing(works, byWork, 'popular').map(toV35Work), hasNextPage, answered: ok.length };
}
const arabicListeners = new Set();
/** عمل كان بلا عربي فُتحت صفحته فوُجدت له نسخة: لم يعد «إنجليزي فقط». */
export const onArabicFound = (fn) => { arabicListeners.add(fn); return () => arabicListeners.delete(fn); };
/** صفحة العمل في أول مصدر إنجليزي يفتحها. */
export async function englishDetails(v35work) {
  let last = null;
  for (const e of v35work?._work?.editions ?? []) {
    try { const out = await withTimeout(engine.series(e.sourceId, e.manga), SEARCH_TIMEOUT_MS); if (out?.manga) return { ...e.manga, ...out.manga, url: e.manga.url }; } catch (error) { last = error; }
  }
  throw last ?? new Error('no_details');
}
/**
 * هل له نسخة في مصادرك العربية؟ (`any`: في أي مصدر آمن) يُسأل كل أربعة معًا ويقف عند أول نسخة: أشهر الأعمال مترجم فيكفيه سؤال. `sure`: ردّ أكثرها، فصمت مصدر
 * متعطل ليس «لا عربي له».
 */
export async function arabicEditionOf(v35work, { any = false } = {}) {
  const list = any ? collapseMirrors((await sources()).filter((s) => searchable(s.id))).sort((a, b) => coverOrder(a.id) - coverOrder(b.id)) : await arabicSources();
  if (!list.length) return { found: false, sure: false };
  let answered = 0;
  for (let i = 0; i < list.length; i += 4) {
    const found = await discoverEditions(v35work, { arabicOnly: !any, only: new Set(list.slice(i, i + 4).map((s) => String(s.id))) });
    if (found.length) return { found: true, sure: true, editions: found };
    answered += found.answered?.length ?? 0;
  }
  return { found: false, sure: answered * 10 >= list.length * 6 };
}

function addPage(index, positions, source, value) {
  const mangas = value?.mangas ?? [];
  mangas.forEach((manga, pos) => {
    const hit = index.add({ sourceId: source.id, label: source.label, manga });
    if (!hit) return;
    // بمفتاح النسخة: البطاقة التي تنضم إليها تُعرف عند الترتيب، بعد كل الأدلة
    const list = positions.get(hit.key) ?? [];
    list.push({ pos, len: mangas.length });
    positions.set(hit.key, list);
  });
}
function ranked(index, positions, kind, { keepWestern = false, query = '', also = [] } = {}) {
  // `keepWestern`: البحث عن عملٍ في مكتبتك بعنوانه يجده ولو كان كوميكس
  // قرار المالك (16 نوفمبر، UE10): عمل نسخه كلها من إضافة غير عربية يظهر في كل مكان، وبطاقته تحمل وسم لغته
  // (foreignLang). ترتيب النسخ يبقي العربي أولًا داخل كل عمل
  const search = Boolean(String(query ?? '').trim());
  const works = index.list().filter((w) => (keepWestern || !isWestern(w)) && !isAdult(w) && !isEmptyWork(w) && surfaceAllows(w, { search, query }));
  const byWork = new Map();
  for (const [own, list] of positions) {
    const key = index.keyOf(own);
    byWork.set(key, [...(byWork.get(key) ?? []), ...list]);
  }
  for (const w of works) {
    w.editions.sort((a, b) => sourceRank(a.sourceId) - sourceRank(b.sourceId) || String(a.sourceId).localeCompare(String(b.sourceId)));
    // العنوان من أوثق نسخة، لا من أول مصدر ردّ، والغلاف أجملها
    w.title = w.editions[0]?.manga?.title ?? w.title;
    w.thumbnailUrl = coverOf(w);
  }
  const order = rankListing(works, byWork, kind === 'latest' || kind === 'latestListing' ? 'latest' : 'popular');
  if (!query) return order;
  return rankSearchWorks(order, { query, also });
}

/** Pure exported search relevance filter+ranker using the exact production closeness & filtering rules. */
export function rankSearchWorks(works, { query = '', also = [] } = {}) {
  const q = String(query ?? '').trim();
  if (!q) return works;
  // البحث: الأقرب لما كُتب أولًا، والتعادل بترتيب المصادر نفسه (ترتيب ثابت)
  // اسم العمل المقصود من AniList أو القاموس (also) يقارب المطابقة، تحت ما كُتب حرفيًا
  const closeness = (w) => {
    const own = searchScore(w, q);
    const viaName = Math.max(0, ...also.map((n) => searchScore(w, n)));
    return Math.max(own, viaName >= 3 ? 3.9 : viaName * 0.9);
  };
  const score = new Map(works.map((w) => [w, closeness(w)]));
  const relevant = works.filter((w) => score.get(w) > 0);
  const hasNonLatin = /[\u0600-\u06ff\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/.test(q);
  const pool = relevant.length ? relevant : (hasNonLatin && !also.length ? works.slice(0, 12) : []);
  return pool.map((w, i) => ({ w, i })).sort((a, b) => score.get(b.w) - score.get(a.w) || a.i - b.i).map((x) => x.w);
}


/**
 * Combine paginated manga listings using the same guarded canonical identity
 * as each individual page. Deduplicating only by item.id leaves duplicate
 * cards when an alternate title first appears on a later source page.
 * Preserve the earliest card's position and every edition/source.
 */
const withCover = (item, cover) => ({
  ...item,
  coverImage: { ...item.coverImage, extraLarge: cover, large: cover, medium: cover },
  bannerImage: cover,
  ...(item._work ? { _work: { ...item._work, thumbnailUrl: cover } } : {}),
});

export function mergeWorkPages(items) {
  const index = workIndex();
  const positions = new Map();
  const editions = new Map();
  const originals = new Map();
  const unrelated = [];
  for (const [position, item] of items.entries()) {
    if (!item?._work?.editions?.length) {
      if (item?.id) unrelated.push({ position, item });
      continue;
    }
    for (const edition of item._work.editions) {
      const identity = `${edition.sourceId}|${edition.manga?.url || normalizeTitle(edition.manga?.title)}`;
      const prior = editions.get(identity);
      // A later page can carry detail/alias evidence missing from its first
      // appearance. Merge the same edition before building canonical identity.
      editions.set(identity, prior ? { ...prior, ...edition, manga: {
        ...prior.manga, ...edition.manga,
        thumbnailUrl: edition.manga?.thumbnailUrl || prior.manga?.thumbnailUrl || null,
        altNames: [...new Set([...(Array.isArray(prior.manga?.altNames) ? prior.manga.altNames : []), ...(Array.isArray(edition.manga?.altNames) ? edition.manga.altNames : [])])],
      } } : edition);
      positions.set(identity, Math.min(position, positions.get(identity) ?? Infinity));
      if (!originals.has(identity)) originals.set(identity, []);
      originals.get(identity).push(item);
    }
  }
  const positionsByKey = new Map();
  const originalsByKey = new Map();
  for (const [identity, edition] of editions) {
    const added = index.add(edition);
    if (!added) continue;
    positionsByKey.set(added.key, Math.min(positions.get(identity), positionsByKey.get(added.key) ?? Infinity));
    const previous = originalsByKey.get(added.key) ?? new Set();
    for (const item of originals.get(identity)) previous.add(item);
    originalsByKey.set(added.key, previous);
  }
  const formerRefs = [];
  const grouped = index.list().map((work) => {
    work.editions.sort((a, b) => sourceRank(a.sourceId) - sourceRank(b.sourceId) || String(a.sourceId).localeCompare(String(b.sourceId)));
    work.title = work.editions[0]?.manga?.title ?? work.title;
    work.thumbnailUrl = coverOf(work);
    const before = [...new Set(work.keys.flatMap((key) => [...(originalsByKey.get(key) ?? [])]))];
    const preserved = {};
    for (const item of before) for (const [key, value] of Object.entries(item)) {
      if (value != null && preserved[key] == null) preserved[key] = value;
    }
    const merged = { ...preserved, ...toV35Work(work) };
    for (const key of ['description', 'chapters', 'volumes', 'status']) if (preserved[key] != null) merged[key] = preserved[key];
    const detailed = before.flatMap((item) => item._editions ?? []);
    if (detailed.length) {
      const byEdition = new Map();
      for (const edition of detailed) {
        const identity = JSON.stringify([edition.sourceId, edition.manga?.url ?? '']);
        const previous = byEdition.get(identity);
        const chapters = new Map();
        for (const chapter of [...(previous?.chapters ?? []), ...(edition.chapters ?? [])]) {
          const key = chapter.url || JSON.stringify([chapter.chapterNumber, chapter.name]);
          chapters.set(key, chapter);
        }
        byEdition.set(identity, { ...previous, ...edition, chapters: [...chapters.values()] });
      }
      merged._editions = [...byEdition.values()];
      merged.chapters = countMainChapters(mergeChapters(merged._editions, { rank: sourceRank }));
      merged._sources = sourceList(work.editions);
    }
    // Record actual former ids too: a saved card may already have survived a
    // previous rename while its edition now uses another display title.
    for (const item of before) if (String(item.id).startsWith('ext:')) formerRefs.push([String(item.id), merged.id]);
    return { position: Math.min(...work.keys.map((key) => positionsByKey.get(key) ?? Infinity)), item: merged };
  });
  // ID6: بطاقة AniList بلا نسخ («الأكثر قراءة»، التصنيفات) تنضم لبطاقة المصدر التي تحمل اسمها الرسمي (الإنجليزي أو
  // الروماجي أو الأصلي، لا الأسماء البديلة العامة) أو معرّفها الرسمي المؤكد (ID1). بطاقة واحدة بالضبط وإلا لا دمج
  // (غموض). كانت تُترك «unrelated» فيظهر «Until No Demon Remains» بطاقة بجانب نسخة Asura.
  const nameOwners = new Map();
  grouped.forEach((g, i) => {
    const w = g.item._work;
    for (const n of [w?.key, ...(w?.keys ?? []), ...(w?.aliases ?? []).map(normalizeTitle)]) {
      if (!n) continue;
      if (!nameOwners.has(n)) nameOwners.set(n, new Set());
      nameOwners.get(n).add(i);
    }
  });
  const official = officialIdMap();
  for (const { item } of unrelated) {
    if (!Number.isSafeInteger(item._metaId) || !String(item.id).startsWith('ext:')) continue;
    const hits = new Set();
    for (const n of [item.title?.english, item.title?.romaji, item.title?.native].map(normalizeTitle).filter(Boolean)) {
      for (const i of nameOwners.get(n) ?? []) hits.add(i);
    }
    grouped.forEach((g, i) => { if ((g.item._work?.keys ?? []).some((k) => official.get(k) === item._metaId)) hits.add(i); });
    if (hits.size === 1) formerRefs.push([String(item.id), grouped[[...hits][0]].item.id]);
  }
  noteRefAliases(formerRefs);
  // بطاقة بلا نسخ (مرجع محفوظ من «الأكثر قراءة» أو جهاز آخر) لعمل له بطاقة بنسخ: بطاقة واحدة.
  // التجميع بفئة المرجع (`canonicalRefOf`)، والفائزة البطاقة التي تحمل نسخًا، في موضع أسبقهما.
  const byClass = new Map();
  for (const entry of [...grouped, ...unrelated]) {
    const cls = canonicalRefOf(String(entry.item.id));
    const prior = byClass.get(cls);
    if (!prior) { byClass.set(cls, entry); continue; }
    let richer = !prior.item._work?.editions?.length && entry.item._work?.editions?.length ? entry.item : prior.item;
    // غلاف واحد للعمل: غلاف المصدر من أيٍّ من البطاقتين يسبق الرسمي
    const cover = pickCover([...coverCandidates(prior.item), ...coverCandidates(entry.item)], { rank: coverOrder });
    if (cover && cover !== richer.coverImage?.large) richer = withCover(richer, cover);
    byClass.set(cls, { position: Math.min(prior.position, entry.position), item: richer });
  }
  return [...byClass.values()]
    .sort((a, b) => a.position - b.position)
    .map(({ item }) => item);
}

/**
 * مثل `browse` لكن لا ينتظر أبطأ مصدر: `onUpdate` يُنادى مع كل مصدر يردّ
 * بالقائمة المدموجة حتى الآن. مصدرٌ ثانٍ عنده نفس العمل يُضاف إليه نسخةً، فلا
 * يبقى العمل «عاشقيًّا» لأن العاشق ردّ أولًا.
 */
export async function browseLive({ kind = 'catalogue', page = 1, query = '', genre = null } = {}, onUpdate = () => {}, {
  concurrency = 6, shouldContinue = () => true, resting = null,
} = {}) {
  const [, list] = await Promise.all([
    loadAliases().catch(() => {}),
    listingSources({ query }),
  ]);
  if (!shouldContinue()) return { items: [], hasNextPage: false, page, okSources: 0, failedSources: 0, totalSources: list.length };
  const index = workIndex();
  const positions = new Map();
  const mode = query || genre ? 'search' : kind === 'latestListing' ? 'latest' : kind;
  let hasNextPage = false;
  let timer = null;
  let showedFirst = false;
  let okSources = 0;
  let failedSources = 0;
  let completedSources = 0;
  let also = [];
  let aliasPrefetch = null;
  const startAliasPrefetch = () => {
    if (!query || aliasPrefetch || !shouldContinue()) return;
    if (bestScore(index, query) >= 3) return;
    aliasPrefetch = queryNames(query).catch(() => []);
  };
  // الرسم التالي بعد هدوء بقدر ما كلّف هذا: كان كل مصدر يرد يعيد ترتيب القائمة كلها بعد 180ms، فلا يبقى لخيط الواجهة وقت يرد فيه على
  // ضغطة (مقطع المالك من جواله، 31 ديسمبر 2026)
  let cost = 0, asleep = null;
  /** القائمة مرتبة، تُحسب مرة لما وصل: كانت تُحسب ثانية عند آخر مصدر وهي هي. */
  let latest = null, saw = -1;
  const listed = () => { const now = okSources + also.length; if (query || !latest || now !== saw) { saw = now; latest = ranked(index, positions, mode, { query, also }).map(toV35Work); } return latest; };
  const later = () => { timer ??= setTimeout(flush, Math.max(180, cost * 8)); };
  const flush = () => {
    clearTimeout(timer);
    timer = null;
    if (!shouldContinue()) return;
    // القائمة ليست على الشاشة (المستخدم داخل عمل منها): ما يصل يُحفظ، ويُحسب مرة حين يرجع إليها
    const away = resting?.();
    if (away) { asleep ??= away.then(() => { asleep = null; flush(); }); return; }
    const from = performance.now();
    onUpdate({ items: listed(), hasNextPage, page, answered: completedSources >= list.length });
    cost = performance.now() - from;
  };
  const earlyAliasTimer = query ? setTimeout(startAliasPrefetch, 1500) : null;
  const maxWorkers = Math.max(1, Math.min(Number.isFinite(concurrency) ? concurrency : 6, list.length));
  let cursor = 0;
  const worker = async () => {
    while (cursor < list.length && shouldContinue()) {
      const source = list[cursor++];
      const t0 = Date.now();
      const stage = query ? 'search' : 'list';
      try {
        const value = await withMangaDexNames(source.id, await listingPage(source, { kind, page, query, genre }));
        if (!shouldContinue()) return;
        okSources += 1;
        completedSources += 1;
        hasNextPage ||= Boolean(value?.hasNextPage);
        reportSource({ section: 'manga', sourceId: source.id, stage, outcome: value?.mangas?.length ? 'ok' : 'empty', ms: Date.now() - t0 });
        addPage(index, positions, source, value);
        if (query && completedSources >= Math.min(3, list.length)) startAliasPrefetch();
        // أول مصدر يظهر مباشرة؛ الردود التالية المتلاحقة تُجمع في رسمة واحدة.
        if (!showedFirst && positions.size) {
          showedFirst = true;
          flush();
        } else later();
      } catch (error) {
        failedSources += 1;
        completedSources += 1;
        if (query && completedSources >= Math.min(3, list.length)) startAliasPrefetch();
        // مصدر غير متاح لا يؤخر نتائج بقية المصادر (ويُقاس سببه)
        reportSource({ section: 'manga', sourceId: source.id, stage, outcome: outcomeOf(error), reason: error?.message, ms: Date.now() - t0 });
      }
    }
  };
  await Promise.all(Array.from({ length: maxWorkers }, worker));
  clearTimeout(earlyAliasTimer);
  clearTimeout(timer);
  await resting?.();
  if (!shouldContinue()) return { items: [], hasNextPage: false, page, okSources, failedSources, totalSources: list.length };
  flush();
  // البحث بالياباني أو باسم بديل: جولة ثانية بأسماء العمل التي تعرفها المصادر (فقط إن لم يُوجد العمل بما كُتب)
  // الحكم على الإنجليزي يبدأ حين ترد المصادر، ومعه البحث عن أسماء أخرى لا بعده: AniList المزحوم كان يؤخره أكثر من 25 ثانية
  const judge = async () => {
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    await Promise.race([verifyForeignWorks(index.list()).catch(() => {}), wait(3500)]);
    if (shouldContinue()) flush();
    if (shouldContinue()) { await Promise.race([vouch(index.list(), query, { onEach: later }).catch(() => {}), wait(8000)]); flush(); }
  };
  const before = index.list().length, judged = query ? judge() : null;
  if (query && shouldContinue() && bestScore(index, query) < 3) {
    also = await (aliasPrefetch ?? queryNames(query).catch(() => []));
    for (const name of sourceQueryNames(also, query)) {
      if (!shouldContinue()) break;
      let aliasCursor = 0;
      const aliasWorker = async () => {
        while (aliasCursor < list.length && shouldContinue()) {
          const source = list[aliasCursor++];
          try {
            const value = await withMangaDexNames(source.id, await listingPage(source, { kind, page, query: name, genre }));
            if (!shouldContinue()) return;
            okSources += 1;
            addPage(index, positions, source, value);
            later();
          } catch {}
        }
      };
      await Promise.all(Array.from({ length: maxWorkers }, aliasWorker));
      clearTimeout(timer);
      flush();
    }
  }
  if (query && shouldContinue() && !also.length && !index.list().length && /['’]s\b/i.test(query)) {
    const ordinary = new Set(searchVariants(query));
    for (const variant of searchFallbacks(query).filter((v) => !ordinary.has(v)).slice(0, 2)) {
      await gather(list, async (source) => {
        if (!shouldContinue()) return null;
        const value = await withMangaDexNames(source.id, await listingPage(source, { kind, page, query: variant, genre }));
        if (shouldContinue()) addPage(index, positions, source, value);
        return value;
      });
      if (!shouldContinue()) break;
      flush();
      if (bestScore(index, query) >= 1) break;
    }
  }
  // ما جاءت به الأسماء الأخرى يُحكم عليه أيضًا؛ وما حُكم عليه لا يُسأل عنه ثانية
  if (query && shouldContinue()) { await judged; if (shouldContinue() && index.list().length > before) await judge(); }
  return {
    // البحث يحكم على الأجنبي بعد وصوله (AniList)، فيُعاد؛ والقائمة كما رُسمت آخر مرة
    items: shouldContinue() ? (query ? ranked(index, positions, mode, { query, also }).map(toV35Work) : listed()) : [],
    hasNextPage,
    page,
    okSources,
    failedSources,
    totalSources: list.length,
  };
}

/** التحقق من الفصول منفصل عن عرض قوائم latest، وبتوازي محدود. */
export async function scanLatestChapterUpdates({ onUpdate = () => {}, shouldContinue = () => true } = {}) {
  // Every available source participates; each source has its own resumable cursor.
  const list = await listingSources();
  const prior = (await readKv(CHAPTER_UPDATES_KEY))?.value;
  const { entries, known } = await collectLatestChapters(list, 1, {
    known: prior,
    concurrency: 3,
    shouldContinue,
    onUpdate: (found) => onUpdate(recentWorks(found)),
  });
  await writeKv(CHAPTER_UPDATES_KEY, known);
  return recentWorks(entries);
}

export { mirrorFamily } from '../lib/catalog.js';

const chapterPath = (url) => {
  if (typeof url !== 'string' || !url) return '';
  try { return new URL(url, 'https://source.invalid').pathname.replace(/\/+$/, ''); } catch { return ''; }
};
/**
 * بدائل تلقائية آمنة لفصل تعذّر من مصدره (P0، بلاغ المالك 27 نوفمبر: «رجل المنشار 232» من مانجا ليك عُرض فصلًا
 * من Lookism). كان القارئ يبدّل بصمت إلى «نفس الرقم» عند أي مصدر في البطاقة؛ ونسخة دُمجت في البطاقة خطأً تعني
 * صفحات عمل آخر. التبديل الصامت مسموح فقط بين مرايا الموقع نفسه (قاعدة بيانات واحدة) وبنفس مسار الفصل؛
 * أي مصدر آخر لا يُستعمل إلا باختيار المستخدم الصريح من ورقة المصدر.
 */
export function safeAlternates(row, candidates = []) {
  const path = chapterPath(row?.chapter?.url);
  if (!path) return [];
  const family = mirrorFamily(row.sourceId);
  return candidates.filter((alt) => alt && alt.sourceId !== row.sourceId
    && mirrorFamily(alt.sourceId) === family
    && chapterPath(alt.chapter?.url) === path);
}

/** خطأ المحرك → حالة التشخيص وسبب قصير يُعرض بدل «ما ردّ». */
export function failureOf(error) {
  const message = String(error?.message ?? error ?? '').trim();
  // موقعه يطلب تحققًا بيد المستخدم (lib/source-verification.js): زر «تحقّق»، والمضيف يقول أي صفحة تُفتح. لا يُحكم بنص الرسالة
  if (isSourceChallenge(error)) return { state: 'SOURCE_CHALLENGE', reason: 'يطلب تحققًا', needsVerification: true, verificationHost: error?.data?.verificationHost ?? error?.verificationHost ?? null };
  // أكمل التحقق والموقع ما زال يرفض: لا زر معه
  if (error?.code === 'SITE_PROTECTED') return { state: 'SOURCE_ERROR', reason: 'الموقع يرفض الوصول حتى بعد التحقق' };
  const timeout = /timeout|timed out|لم يرد|مهلة/i.test(message);
  const status = /\b(4\d\d|5\d\d)\b/.exec(message)?.[1] ?? null;
  return {
    state: timeout ? 'SOURCE_TIMEOUT' : 'SOURCE_ERROR',
    // الويب بلا «جسرك الخاص» والمصدر لا يسمح بالقراءة المباشرة (pwa/net/fetcher.js NEEDS_BRIDGE)
    // الويب (pwa/net/fetcher.js `FetchError('challenge')`): المتصفح لا يحل Cloudflare لموقع آخر ولا ينقل كوكيه، فلا نافذة
    // تحقق ولا إعادة محاولة بلا نتيجة؛ المسار المدعوم يُقال مرة: التطبيق أو «جسرك الخاص»
    reason: error?.code === 'needs_bridge' || /القراءة المباشرة من المتصفح/.test(message) ? 'يحتاج «جسرك الخاص» في الويب (الإعدادات)' : error?.code === 'bridge_key' ? 'مفتاح جسرك الخاص غير صحيح' : error?.code === 'challenge' ? 'حماية Cloudflare: افتحه في التطبيق أو عبر «جسرك الخاص» (الإعدادات)' : timeout ? 'لم يرد في الوقت' : status === '404' ? 'العمل غير موجود فيه (404)' : status ? `ردّ بخطأ ${status}` : /cloudflare|challenge/i.test(message) ? 'حماية Cloudflare' : message ? message.slice(0, 80) : 'ردّ بخطأ',
  };
}

/**
 * أسماء العمل الأخرى من صفحته (حقلها في الـPWA، أو آخر الوصف في إضافات الـAPK):
 * القوائم القادمة تجمع نسخه بأسمائها المختلفة في بطاقة واحدة. تُحفظ بمفتاح
 * البطاقة القانوني، فيبقى هو مفتاحها في كل قائمة بعدها.
 */
function learnDetailAliases(key, detail) {
  if (!key || !detail) return;
  const names = (detail.altNames?.length ? detail.altNames : aliasesFromText(detail.description)).filter((n) => typeof n === 'string');
  // الخطة ب: لا يُتعلَّم ما يجمع عملين. صفحة تسرد أسماء أعمال عدة (مجموعة قصص قصيرة) لا تُتعلَّم كلها، واسم عمل رسمي آخر
  // لا يُتعلَّم، واسم السلسلة الأم أو جزء منها لا يُتعلَّم (قصة زورو الجانبية تذكر «One Piece» في أسمائها)
  const officialOf = (k) => officialIdMap().get(k) ?? null;
  if (namesPointElsewhere(names, null, officialOf)) return;
  const own = officialOf(key);
  const clean = names.filter((n) => {
    const k = normalizeTitle(n);
    if (!k || k === key || isPartName(k, key)) return false;
    const id = officialOf(k);
    return !Number.isSafeInteger(id) || !Number.isSafeInteger(own) || id === own;
  });
  if (clean.length) learnAliases(key, clean);
}

/** تفاصيل العمل من نسخته الأولى، وفصوله اتحادُ فصول كل نسخه. */
export async function detail(v35work) {
  const work = v35work._work;
  // نسخة واحدة لكل موقع (المرايا عائلة واحدة)، وبقية العائلة بدائل بالترتيب
  const families = new Map();
  for (const e of work.editions) {
    const f = mirrorFamily(e.sourceId);
    if (!families.has(f)) families.set(f, []);
    families.get(f).push(e);
  }
  // بقية مرايا العائلة بدائل للنسخة نفسها (نفس قاعدة البيانات ونفس الروابط)،
  // ولو لم تظهر في القائمة: القوائم تسأل مرآة واحدة فقط
  const installed = await Promise.resolve().then(sources).catch(() => []);
  for (const [f, list] of families) {
    if (f === String(list[0].sourceId) && mirrorFamily(list[0].sourceId) === String(list[0].sourceId)) continue;
    for (const s of installed) {
      if (mirrorFamily(s.id) !== f || list.some((e) => e.sourceId === s.id)) continue;
      list.push({ ...list[0], sourceId: s.id, label: s.label });
    }
  }
  // عائلة لا يملك هذا الجهاز أي مرآة منها لا تُسأل ولا تُعدّ «لم يرد»: تُرمى فورًا بلا شبكة
  if (installed.length) {
    const runnable = new Set(installed.map((s) => String(s.id)));
    for (const [f, list] of families) {
      const own = list.filter((e) => runnable.has(String(e.sourceId)));
      if (own.length) families.set(f, own);
      else families.delete(f);
    }
  }
  const heads = [...families.values()].map((list) => list[0]);
  const [primary] = heads;
  const failures = new Map();
  const ask = async (edition, withDetail) => {
    const t0 = Date.now();
    const stage = withDetail ? 'details' : 'chapters';
    try {
      let out;
      if (withDetail) {
        const got = await engine.series(edition.sourceId, edition.manga);
        out = { ...edition, manga: { ...edition.manga, ...got.manga }, chapters: got.chapters, detail: got.manga };
      } else out = { ...edition, chapters: await engine.chapters(edition.sourceId, edition.manga) };
      reportSource({ section: 'manga', sourceId: edition.sourceId, stage, outcome: out.chapters?.length ? 'ok' : 'empty', ms: Date.now() - t0 });
      return out;
    } catch (error) {
      reportSource({ section: 'manga', sourceId: edition.sourceId, stage, outcome: outcomeOf(error), reason: error?.message, ms: Date.now() - t0 });
      throw error;
    }
  };
  const { ok } = await gather(heads, async (head) => {
    const list = families.get(mirrorFamily(head.sourceId));
    let last;
    for (const edition of list) {
      try {
        return await ask(edition, head === primary);
      } catch (error) {
        last = error;
        failures.set(edition.sourceId, failureOf(error));
      }
    }
    throw last;
  });
  const values = ok.map((r) => r.value);
  const main = values.find((v) => v.detail) ?? null;
  // أسماء العمل الأخرى من صفحته (حقلها في الـPWA، أو آخر الوصف في إضافات الـAPK):
  // القوائم القادمة تجمع نسخه بأسمائها المختلفة في بطاقة واحدة
  learnDetailAliases(work.key, main?.detail);
  for (const v of values) if (Array.isArray(v.chapters)) noteEditionChapters(mirrorFamily(v.sourceId), v.manga?.url, v.chapters.length);
  const chapters = localizeFiller(mergeChapters(values, { rank: sourceRank }));
  const answered = new Set(values.map((v) => v.sourceId));
  // غلافٌ غاب عن القائمة وجاء مع التفاصيل يصير غلاف العمل ويُحفظ معه
  const own = v35work.coverImage?.large, kept = own && !isOfficialArt(own) ? own : null;
  const cover = kept || pickCover(values.flatMap((v) => [{ url: v.detail?.thumbnailUrl, sourceId: v.sourceId }, { url: v.manga?.thumbnailUrl, sourceId: v.sourceId }]), { rank: coverOrder }) || own;
  const covered = cover && cover !== own
    ? { coverImage: { extraLarge: cover, large: cover, medium: cover, color: null }, bannerImage: cover, _work: { ...work, thumbnailUrl: cover } }
    : {};
  return {
    ...v35work,
    ...covered,
    ...(main ? detailFields(main.detail) : {}),
    chapters: countMainChapters(chapters) || null,
    _chapters: chapters,
    _editions: values,
    _sources: sourceList(values),
    // المصدر الذي لم يردّ يُقال إنه لم يردّ، لا يختفي كأنه غير موجود
    // ومعه سببه: «لم يرد في الوقت» غير «ردّ بخطأ 403» غير «العمل غير موجود فيه»
    _failedSources: heads
      .filter((e) => !answered.has(e.sourceId) && !values.some((v) => mirrorFamily(v.sourceId) === mirrorFamily(e.sourceId)) && !isFiller(e.sourceId))
      .map((e) => ({ sourceId: e.sourceId, label: e.label, ...(failures.get(e.sourceId) ?? { state: 'SOURCE_ERROR', reason: 'ردّ بخطأ' }) })),
  };
}

// ───────────────── VANTARA: مصدرٌ واحد من ستة عشر ─────────────────
//
// المستخدم يرى عملًا واحدًا وفصولًا واحدة. خلف ذلك:
//   - أولوية المصادر الموثوقة: الفصل يُقرأ من مانجا ليك ثم مانجا ستارز… متى
//     ملكاه، والبقية تكمل ما ينقص.
//   - الفصول المحفوظة تُعرض فورًا، والمصادر تُسأل في الخلفية وتضيف ما جدّ.
//   - المصدر الذي لا يردّ لا يُنقص شيئًا: فصوله من آخر مرة تبقى.
//   - البحث عن العمل في المصادر التي لم نعرفه فيها صامت، ويُعاد كل 12 ساعة
//     على الأكثر، ونتيجته تُحفظ للجميع (`work.describe`).

/** الغلاف بترتيب الأغلفة (lib/manga-cover.js)، والمتساويان بثقة المصدر. */
const coverOrder = (id) => coverRank(id) * 10_000 + sourceRank(id);
/** أولوية الثقة. من ليس هنا يأتي بعدها بعدد فصوله. */
const TRUSTED = ['mangalek', 'mangastarz', 'teamx', 'mangaswat', 'azora', 'mangaspark'];
/**
 * والإنجليزي بعد كل العربي، وبينه بالجودة: Weeb Central (نسخ رسمية وفرق
 * معروفة)، ثم Asura للمانهوا، ثم MangaDex، ثم الأرشيفات الكبيرة. وMangaFire
 * أخيرًا: خادم صوره خلف Cloudflare على الجوال، فلا يُقرأ منه إلا ما لا يملكه غيره.
 */
const TRUSTED_EN = ['weebcentral', 'asurascans', 'mangadex', 'mangakakalot', 'mangahere', 'mangafire'];
export function sourceRank(sourceId) {
  if (isFiller(sourceId)) {
    const pkg = sourcePackage(sourceId).toLowerCase();
    const i = TRUSTED_EN.findIndex((t) => pkg.endsWith(`.${t}`));
    // الإنجليزي قبل غيره: يُقرأ على الجهاز، فترجمته أسرع وأرخص. ومن أراد لغة أخرى يختار مصدرها
    return (chapterLang(sourceId) === 'en' ? 1000 : 2000) + (i < 0 ? TRUSTED_EN.length : i);
  }
  // المثبّتة من مستودع (`حزمة#رقم`) بترتيب حزمتها: مانجا ليك من المستودع أوثق كما هي مدمجة
  const id = sourcePackage(sourceId).toLowerCase();
  const i = TRUSTED.findIndex((t) => id.endsWith(`.${t}`) || id === t);
  return i < 0 ? TRUSTED.length : i;
}

const REDISCOVER_MS = 12 * 3600e3;
const DISCOVERY_VERSION = 2; // 2: يُسأل بأسماء العمل كلها، وما قرُب اسمه تُفتح صفحته (بلاغ المالك، 2 يناير 2027)
/** مصدر لم يرد (مهلة أول تحميل لإضافة، موقع بطيء): يُسأل من جديد بعد هذه المدة لا بعد 12 ساعة. */
const UNANSWERED_RETRY_MS = 10 * 60e3;
const CHAPTERS_TIMEOUT_MS = 30_000;
/**
 * أول فتحٍ لعمل بنسخة واحدة: كم ننتظر بقية المصادر قبل أن نعرض ما عندنا. كانت 3.5 ث، فتصل الفصول ولا تُرى («يكتشفها في أقل من
 * ثانية؟ بالذات المانجا»، المالك، 31 ديسمبر 2026). الآن لحظة تكفي مصدرًا سريعًا ثانيًا، وما يصل بعدها يكبر به العدد في مكانه.
 */
const FIRST_OPEN_HOLD_MS = 700;

/** العمل كاملًا من نسخٍ بفصولها: ما تعرضه صفحة العمل ويقرؤه القارئ. */
function assemble(v35work, editions, detail, failed = []) {
  const chapters = localizeFiller(mergeChapters(editions, { rank: sourceRank }));
  const own = v35work.coverImage?.large, kept = own && !isOfficialArt(own) ? own : null;
  const cover = kept || detail?.thumbnailUrl || pickCover(editions.map((e) => ({ url: e.manga?.thumbnailUrl, sourceId: e.sourceId })), { rank: coverOrder }) || own;
  const base = v35work._work ?? { key: String(v35work.id).replace(/^ext:/, ''), title: v35work.title?.english, editions: [] };
  const work = {
    ...base,
    thumbnailUrl: base.thumbnailUrl ?? cover,
    editions: editions.map(({ chapters: _c, ...e }) => e),
  };
  return {
    ...v35work,
    ...(cover && cover !== own ? { coverImage: { extraLarge: cover, large: cover, medium: cover, color: null }, bannerImage: cover } : {}),
    ...(detail ? detailFields(detail) : {}),
    _work: work,
    chapters: countMainChapters(chapters) || null,
    _chapters: chapters,
    _editions: editions,
    _sources: sourceList(editions),
    _failedSources: failed.filter((f) => !isFiller(f.sourceId)),
  };
}

/** نسخٌ بلا تكرار، والأحدث من كل مصدر يفوز. */
function unionEditions(...lists) {
  const map = new Map();
  for (const list of lists) for (const e of list ?? []) if (e?.sourceId) map.set(e.sourceId, { ...(map.get(e.sourceId) ?? {}), ...e });
  return [...map.values()];
}

const loading = new Map();

/** معرّف العمل الرسمي المؤكد: من مرجع بطاقته، ثم مفتاحه، ثم عنوانه، ثم معرّف بطاقة AniList نفسها. */
export function workOfficialOf(v35work) {
  const map = officialIdMap();
  for (const key of [String(v35work?.id ?? '').replace(/^ext:/, ''), v35work?._work?.key, normalizeTitle(v35work?.title?.english), normalizeTitle(v35work?._work?.title)]) {
    const id = key ? map.get(key) : null;
    if (Number.isSafeInteger(id)) return id;
  }
  return Number.isSafeInteger(v35work?._metaId) ? v35work._metaId : null;
}

/**
 * مراجعة نسخ العمل المحفوظة (الخطة ب). تبقى: نسخ البطاقة نفسها، والمربوطة بهذا العمل، والقديمة بلا تعارض. وتخرج: المربوطة
 * بعمل آخر يتعارض معه، وذات المعرّف الرسمي المختلف، وما اسمه اسم السلسلة الأم أو جزء منها بلا دليل من المصدر.
 * @returns {{ kept: object[], dropped: string[] }} `dropped`: مصادر تُسأل من جديد
 */
export function reviewStoredEditions(v35work, list, { detail = null } = {}) {
  const id = String(v35work?.id ?? '');
  const listed = new Set((v35work?._work?.editions ?? []).map(editionKeyOf));
  const workOfficial = workOfficialOf(v35work);
  const officialOf = (key) => officialIdMap().get(key) ?? null;
  const own = ownNames(v35work, { workOfficial, officialOf, more: detailNames(detail) });
  const graph = identityGraph();
  const kept = [];
  const dropped = [];
  for (const e of list ?? []) {
    const key = editionKeyOf(e);
    let ok = true;
    if (!listed.has(key)) {
      const linked = editionRef(key);
      if (linked && !graph.sameClass(linked, id)) ok = !graph.contradiction(linked, id, RANK.SOURCE);
      else if (!linked) {
        // نسخة محفوظة غير مربوطة تبقى بدليل الاسم فقط (مطابق أو توأم أو اسم بديل). كانت تبقى لمجرد أن اسمها ليس
        // جزءًا من اسم العمل، فنسخة «Lookism» دخلت بطاقة «رجل المنشار» مرة بقيت فيها للأبد (بلاغ المالك 27 نوفمبر).
        // منع الدمج الخاطئ أهم من رفع الدمج: المُسقطة يُسأل مصدرها من جديد، ولا يُحذف شيء من بيانات المستخدم.
        const title = normalizeTitle(e?.manga?.title);
        ok = !officialConflict(e?.manga, workOfficial, officialOf)
          && (!title || Boolean(listingEvidence(e?.manga, own, { workOfficial, officialOf })));
      }
    }
    if (ok) kept.push(e);
    else if (e?.sourceId) dropped.push(String(e.sourceId));
  }
  return { kept, dropped: [...new Set(dropped)] };
}

/** نسخ البطاقة التي تحمل اسمها نفسه: نسخها بدليل المصدر، فتُربط بها (لا تأخذها بطاقة أخرى بدليل ضعيف). */
function noteOwnEditions(v35work) {
  const id = String(v35work?.id ?? '');
  if (!id.startsWith('ext:')) return;
  const key = id.slice(4);
  for (const e of v35work?._work?.editions ?? []) {
    if (normalizeTitle(e?.manga?.title) === key) linkEdition(editionKeyOf(e), id, { rank: RANK.SOURCE, why: 'اسم البطاقة' });
  }
}

/** نسخٌ فُتحت على هذا الجهاز من داخل مصدر، بمرجع مختلف عن مرجع البطاقة العامة. */
function matchLocalSourceEditions(v35work, list, runnable, title) {
  const workOfficial = workOfficialOf(v35work);
  const ambiguous = ambiguousNames().has(title);
  const graph = identityGraph();
  const bySource = new Map();
  for (const edition of list) {
    const { sourceId, manga } = edition;
    if (!runnable?.has(String(sourceId)) || !manga?.url || adultManga(manga)) continue;
    if (enrichOnly(sourceId) && edition.evidence !== 'detail') continue;
    const providerId = Number(manga.officialId ?? manga.externalIds?.anilist);
    const officialId = Number.isSafeInteger(providerId) && providerId > 0 ? providerId : null;
    if (officialId !== null && Number.isSafeInteger(workOfficial) && officialId !== workOfficial) continue;
    if (ambiguous && (officialId === null || officialId !== workOfficial)) continue;
    const linked = editionRef(editionKeyOf(edition));
    if (linked && !graph.sameClass(linked, String(v35work.id))) continue;
    if (!bySource.has(sourceId)) bySource.set(sourceId, []);
    const verified = officialId === null ? edition : { ...edition, manga: { ...manga, officialId } };
    bySource.get(sourceId).push({ manga, ev: 'exact', edition: verified });
  }
  return [...bySource.values()].flatMap((candidates) => {
    const match = pickEdition(candidates);
    return match ? [{ ...match.edition, localOnly: true }] : [];
  });
}

/**
 * يفتح عملًا كـVANTARA: فورًا مما حُفظ، ثم يكبر مع كل مصدر يردّ.
 *
 * `onUpdate(full, { settled })` يُنادى بكل صورة أكمل من التي قبلها — ولا
 * تصغر أبدًا: فصلٌ عرفناه لا يختفي لأن مصدره تأخّر اليوم.
 * `only`: مصادر بعينها تُسأل من جديد (تحقق المستخدم من موقعها الآن)، والبقية كما هي في `v35work` المعروض بلا أي طلب.
 * @returns {Promise<object>} العمل بعد أن ردّ كل ما يمكن أن يردّ
 */
/**
 * عمل لا نعرف له إلا عنوانه (من مكتبتك على جهاز آخر، أو من إشعار): أسماؤه الرسمية من AniList قبل أن تُسأل المصادر، بمهلة قصيرة.
 * بطاقة «اكتشف» تحملها معها فلا تسأل، فلا يُغلق بابها انشغال AniList.
 */
async function withOfficialNames(work) {
  const title = work.title?.english ?? work.title?.romaji ?? work._work?.title;
  if (!title || work.synonyms?.length || Number.isSafeInteger(work._metaId)) return work;
  const found = await withTimeout(fetchMangaMatches([title]), 3500).then((m) => m.get(title), () => null);
  return found?.identity && found.verdict !== 'adult' ? { ...work, synonyms: found.identity.names, _metaId: found.identity.id } : work;
}

export async function loadWork(v35work, { onUpdate = () => {}, onStored = () => {}, discover = true, requestedChapter = null, arabicOnly = false, pinnedSource = null, fresh = false, only = null } = {}) {
  // WB1: فتح صريح من المستخدم يطلب قائمة الفصول طازجة (الويب وويندوز)، لا من كاش قد يعود لنصف ساعة
  const listOpts = fresh ? [{ fresh: true }] : [];
  const id = String(v35work.id);
  // مصدر محدد: نسخته وحدها، ولا اكتشاف في بقية المصادر (المعرّف قد يكون مشتركًا بهوية AniList/MangaDex)
  if (pinnedSource) discover = false;
  const scoped = (list) => (pinnedSource ? (list ?? []).filter((e) => e?.sourceId === pinnedSource) : list);
  const sourceTitle = pinnedSource ? '' : normalizeTitle(v35work._work?.title ?? v35work.title?.english);
  const stored = await (takePrimed(id, sourceTitle) ?? readWork(id, { sourceTitle }));
  // الخطة ب: نسخة محفوظة من فتحة سابقة تُراجع قبل أن تُعرض. نسخة مربوطة بعمل آخر يتعارض معه، أو بمعرّف رسمي مختلف،
  // أو اسمها اسم السلسلة الأم بلا دليل من المصدر (فصول ون بيس في قصة زورو)، لا تبقى في هذا العمل. لا يُحذف شيء: سجلها
  // في عملها باقٍ، ومصدرها يُسأل من جديد بالقواعد الجديدة
  const { kept: storedEditions, dropped } = reviewStoredEditions(v35work, stored?.editions ?? [], { detail: stored?.detail });
  const reviewed = stored ? { ...stored, editions: storedEditions } : stored;
  const cached = reviewed && pinnedSource ? { ...reviewed, editions: scoped(reviewed.editions) } : reviewed;
  const sameEdition = (a, b) => a.sourceId === b.sourceId && editionKeyOf(a) === editionKeyOf(b);
  let editions = unionEditions(
    (v35work._work?.editions ?? []).map((e) => ({ ...e, chapters: cached?.editions?.find((c) => sameEdition(c, e))?.chapters ?? null })),
    cached?.editions,
    scoped(v35work._updateEditions??[]).map(e=>({...e,chapters:cached?.editions?.find(c=>sameEdition(c,e))?.chapters??null})),
  );
  noteOwnEditions(v35work);
  if (pinnedSource) editions = scoped(editions);
  const localSourceEditions = stored?.localSourceEditions ?? [];
  const deviceEdition = (e) => e.localOnly || String(e.sourceId).includes('#');
  let unavailableEditions = [];
  if (localSourceEditions.length || editions.some(deviceEdition)) {
    const runnable = await runnableSources();
    if (runnable) {
      const known = new Set(editions.filter((e) => e.chapters?.length).map((e) => e.sourceId));
      const local = matchLocalSourceEditions(v35work, localSourceEditions, runnable, sourceTitle)
        .filter((e) => !known.has(e.sourceId));
      editions = unionEditions(editions, local);
      const unavailable = (e) => deviceEdition(e) && !runnable.has(String(e.sourceId));
      unavailableEditions = editions.filter(unavailable);
      editions = editions.filter((e) => !unavailable(e));
    }
  }
  let detail = cached?.detail ?? null;
  const failed = new Map(only ? (v35work._failedSources ?? []).filter((f) => !only.has(String(f.sourceId))).map((f) => [f.sourceId, f]) : []);
  let last = null;
  let held = false;
  let settledOnce = false;
  let holdTimer = null;
  const offered = () => (pinnedSource ? editions : backed(editions));
  const emit = (settled = false) => {
    if ((held && !settled) || (settledOnce && !settled)) return last;
    if (settled) settledOnce = true;
    const own = offered(), withChapters = own.filter((e) => e.chapters?.length);
    const full = assemble(own.length === editions.length ? v35work : { ...v35work, _work: { ...v35work._work, editions: own } }, withChapters.length ? withChapters : own, detail, [...failed.values()].filter((f) => own.length === editions.length || !enrichOnly(f.sourceId)));
    if (settled && !own.length) full._replies = replies; // لا نسخة له: كم مصدرًا ردّ وكم لم يرد (work-verify.js)
    // ردّ كل من يمكن أن يردّ ولا نبذة: نص فارغ («لا توجد نبذة من المصدر») لا undefined يُبقي القصة هيكلًا للأبد
    if (settled && full.description === undefined) full.description = '';
    if (!settled && last && (full._chapters?.length ?? 0) === (last._chapters?.length ?? 0) && full.description === last.description
      && full._sources.length === last._sources.length
      && full._sources.every((source, i) => source.sourceId === last._sources[i].sourceId && source.count === last._sources[i].count)) return last;
    last = full;
    onUpdate(full, { settled });
    return full;
  };
  if (offered().some((e) => e.chapters?.length)) emit();
  onStored(); // قُرئ ما على الجهاز: رُسم إن وُجد، وما بعده من الشبكة

  let readingDetail = false;
  let firstDetails = null;
  const triedDetails = new Set();
  let detailFallbacks = 0;
  const fetchDetail = async (edition, source) => {
    triedDetails.add(edition.sourceId);
    const out = await requestSource(source, () => engine.series(edition.sourceId, edition.manga, ...listOpts), CHAPTERS_TIMEOUT_MS);
    if (out?.manga) {
      detail = out.manga;
      if (isWesternManga(detail)) learnWestern(v35work._work?.key);
      if (adultManga(detail)) for (const k of [v35work._work?.key, ...(v35work._work?.keys ?? [])]) blockKey(k);
      learnDetailAliases(v35work._work?.key, detail);
    }
    return out;
  };
  // إن أخفقت النسخة الأولى، فالنبذة والتصنيف من التالية بالترتيب، بمحاولتين إضافيتين على الأكثر.
  const recoverDetail = async (list, runnable) => {
    if (detail || readingDetail || detailFallbacks >= 2) return;
    const rest = list.filter((e) => !triedDetails.has(e.sourceId) && (!runnable || runnable.has(String(e.sourceId))))
      .sort((a, b) => sourceRank(a.sourceId) - sourceRank(b.sourceId)).slice(0, 2 - detailFallbacks);
    readingDetail = true;
    try {
      for (const edition of rest) {
        detailFallbacks++;
        try { await fetchDetail(edition, runnable?.get(String(edition.sourceId))); }
        catch { continue; }
        if (detail) { emit(); break; }
      }
    } finally {
      readingDetail = false;
    }
  };
  const refresh = async (all, fromDiscovery = false) => {
    // نسخة من مصدر لا يملكه هذا الجهاز (عرفناها من جهاز آخر أو من وصف العمل المشترك، أو مصدر غير مضاف
    // لهذا الحساب) لا تُسأل: كانت ترمي فورًا وتظهر «لم يرد في الوقت» مع أن موقعها يعمل. فصولها المحفوظة تبقى.
    const runnable = await runnableSources();
    const list = runnable ? all.filter((e) => runnable.has(String(e.sourceId))) : all;
    // التفاصيل (النبذة والتصنيف) من أوثق نسخة
    const primary = [...list].sort((a, b) => sourceRank(a.sourceId) - sourceRank(b.sourceId))[0];
    await Promise.allSettled(
      list.map(async (edition) => {
        const started = Date.now();
        const takeDetail = edition === primary && !detail && !readingDetail && !triedDetails.has(edition.sourceId);
        if (takeDetail) readingDetail = true;
        const source = runnable?.get(String(edition.sourceId));
        try {
          if (takeDetail) {
            const request = fetchDetail(edition, source);
            if (!fromDiscovery) firstDetails = request;
            const out = await request;
            const ownTitle = normalizeTitle(edition.manga?.title);
            const evidence = pinnedSource && ownTitle && detailEvidence(out.manga, new Set([ownTitle]));
            edition = { ...edition, ...(evidence ? { evidence } : {}), manga: { ...edition.manga, ...out.manga }, chapters: out.chapters };
          } else {
            edition = { ...edition, chapters: await requestSource(source, () => engine.chapters(edition.sourceId, edition.manga, ...listOpts), CHAPTERS_TIMEOUT_MS) };
          }
          if (fromDiscovery) reportSource({ section: 'manga', sourceId: edition.sourceId, stage: 'discover_chapters', outcome: edition.chapters?.length ? 'ok' : 'empty', reason: 'no_chapters', ms: Date.now() - started });
          failed.delete(edition.sourceId);
          if (Array.isArray(edition.chapters)) noteEditionChapters(mirrorFamily(edition.sourceId), edition.manga?.url, edition.chapters.length);
          // مصدرٌ ردّ بلا فصول اليوم لا يمحو ما عرفناه منه أمس
          if (edition.chapters?.length || !editions.find((e) => e.sourceId === edition.sourceId)?.chapters?.length) {
            editions = unionEditions(editions, [edition]);
          }
          emit();
        } catch (error) {
          if (fromDiscovery) reportSource({ section: 'manga', sourceId: edition.sourceId, stage: 'discover_chapters', outcome: outcomeOf(error), reason: 'chapters_failed', ms: Date.now() - started });
          // السبب الحقيقي (مهلة، 403، حماية، خطأ) لا «لم يرد في الوقت» لكل شيء
          failed.set(edition.sourceId, { sourceId: edition.sourceId, label: edition.label, ...failureOf(error) });
        } finally {
          if (takeDetail) readingDetail = false;
        }
      }),
    );
    await recoverDetail(list, runnable);
  };

  // عملٌ لا نعرف له إلا نسخة واحدة ولا شيء محفوظ: فصولها وحدها ليست الحقيقة
  // (36 من العاشق وعند غيره 600). نسأل الباقين معها، ولا نعرض شيئًا حتى يردّوا
  // أو تمضي لحظة — الهيكل يبقى بلا رسالة «نبحث»، ثم تظهر فصولها ويضيف إليها من يردّ بعدها.
  const lonely = !cached && editions.length <= 1 && !pinnedSource && !only;
  if (lonely) {
    held = true;
    holdTimer = setTimeout(() => {
      held = false;
      emit();
    }, FIRST_OPEN_HOLD_MS);
  }
  // مصدرٌ جديد (إضافة ثُبّتت، تكملة بعد تحديث) أو لم يرد آخر مرة يُسأل عن العمل فورًا لا بعد 12 ساعة.
  // من لم يرد يُعاد بعد UNANSWERED_RETRY_MS فقط، فموقع ساقط لا يُسأل في كل فتحة.
  const sourceIds = available() ? (await sources().catch(() => [])).map((s) => String(s.id)) : [];
  const knownIds = editions.map((e) => String(e.sourceId));
  // (نسخةٌ محفوظة قبل هذا الحقل تُعامل كأنها لم تُسأل عن أي مصدر: تُكتشف مرة)
  const askedBefore = new Set(cached ? cached.discoveredSources ?? [] : []);
  const retryAt = { ...(cached?.discoveryRetryAt ?? {}) };
  // مصدر نسخته المحفوظة لم تثبت: يُسأل في هذه الفتحة
  for (const sid of dropped) { askedBefore.delete(sid); delete retryAt[sid]; }
  const now = Date.now();
  // سجل الإصدار السابق (بلا discoveryRetryAt) كان يحسب من فاتته المهلة «مسؤولًا»: لا يُوثق به، فيُعاد السؤال مرة كاملة
  // (بلاغ المالك 21 نوفمبر: عمل فُتح قبل الإصلاح بقي بلا مصدره العربي)
  // إعادة تقييم النتائج السلبية القديمة مرة واحدة عند فتح البطاقة العامة بعد تصحيح قواعد البحث.
  const oldSearchPolicy = fresh && requestedChapter == null && cached?.discoveryVersion !== DISCOVERY_VERSION;
  const legacyRecord = Boolean(cached) && (!('discoveryRetryAt' in cached) || oldSearchPolicy);
  // عمل لم تُوجد له نسخة بعد يُسأل عنه في كل فتحة: «لا فصول» ليست جوابًا يُحفظ 12 ساعة
  const interval = !only && (!cached || legacyRecord || !offered().length || now - (cached?.discoveredAt ?? 0) > REDISCOVER_MS);
  const pending = sourceIds.filter((sid) => !knownIds.includes(sid) && (only ? only.has(sid) : !askedBefore.has(sid) && (retryAt[sid] ?? 0) <= now));
  const due = discover && available() && (interval || pending.length > 0);
  const target=Number.isFinite(requestedChapter)&&requestedChapter>=0?requestedChapter:null;
  const hasTarget=()=>target!==null&&offered().some(e=>(!arabicOnly||arabicSource(e.sourceId))&&(e.chapters??[]).some(c=>chapterNumberOf(c)===target));
  const discoverMore = async (options = {}) => {
    const chapterRequests = [];
    const onFound = (edition) => {
      if (editions.some((e) => e.sourceId === edition.sourceId)) return;
      editions = unionEditions(editions, [{ ...edition, chapters: null }]);
      if (v35work?.foreignLang && buildsLibrary(edition.sourceId)) for (const fn of arabicListeners) fn(v35work);
      chapterRequests.push(refresh([edition], true));
    };
    try {
      const out = await discoverEditions(assemble(v35work, editions, detail), { ...options, moreNames: () => detailNames(detail), firstDetails: () => firstDetails, onFound });
      for (const c of out.challenged ?? []) if (!isFiller(c.sourceId)) failed.set(c.sourceId, c);
      replies = { answered: out.answered?.length ?? 0, unanswered: out.unanswered?.length ?? 0 };
      return { answered: out.answered ?? [], unanswered: out.unanswered ?? [] };
    } catch {
      // الاكتشاف تكميلي: ما عندنا يبقى
      return null;
    } finally {
      await Promise.allSettled(chapterRequests);
    }
  };
  // موعد الإعادة الدورية: الكل. وإلا: الجديد ومن لم يرد فقط، لا كل المصادر مع كل إضافة تُثبَّت
  let replies = null;
  if (due && !offered().length) v35work = await withOfficialNames(v35work);
  const discovery = due ? discoverMore({ refresh: Boolean(only)||target!==null&&!hasTarget(), ...(interval ? {} : { only: new Set(pending) }) }) : Promise.resolve(null);

  await Promise.all([refresh(only ? editions.filter((e) => only.has(String(e.sourceId))) : editions), discovery]);
  // An update names a particular chapter. A recent broad discovery must not
  // prevent searching other Arabic providers when that chapter is still absent.
  if(discover&&!due&&available()&&target!==null&&!hasTarget())await discoverMore({refresh:true,arabicOnly});
  if (!detail && !only) await recoverDetail(editions.filter((e) => e.chapters?.length), await runnableSources());
  clearTimeout(holdTimer);
  held = false;
  const full = emit(true);
  const discoveredNow = await discovery;
  // «سُئل» = من ردّ فعلًا (ومن عنده نسخة معروفة). من لم يرد يبقى مطلوبًا ويُعاد بعد مهلة قصيرة
  const answeredNow = discoveredNow?.answered ?? [];
  const unansweredNow = discoveredNow?.unanswered ?? [];
  const asked = discoveredNow
    ? [...new Set([...(interval ? [] : askedBefore), ...knownIds, ...answeredNow])].filter((sid) => !unansweredNow.includes(sid))
    : cached?.discoveredSources ?? [];
  const retries = Object.fromEntries(Object.entries(retryAt).filter(([sid, at]) => at > now && !answeredNow.includes(sid)));
  for (const sid of unansweredNow) retries[sid] = now + UNANSWERED_RETRY_MS;
  await writeWork(id, {
    // المصدر المحدد يحدّث نسخته فقط، ولا يمحو نسخ المصادر الأخرى المحفوظة لنفس العمل
    editions: unionEditions(pinnedSource ? stored?.editions : unavailableEditions, editions),
    detail,
    discoveredAt: discoveredNow && interval ? now : cached?.discoveredAt ?? 0,
    discoveryVersion: discoveredNow && interval ? DISCOVERY_VERSION : cached?.discoveryVersion,
    discoveredSources: asked,
    discoveryRetryAt: retries,
  });
  return full;
}

/**
 * لمسة الإصبع على بطاقة، قبل أن يُرفع: ما حُفظ من فصول العمل يُقرأ من الجهاز الآن، فإن صارت ضغطة وجدته حاضرًا وبُنيت الصفحة به
 * من أول مرة. قراءة محلية وحدها: لا مصدر يُسأل ولا طلب يخرج من لمسة قد تكون بداية تمرير. ولمسة واحدة في كل وقت.
 */
let primed = null;
const PRIMED_MS = 4000;
export function primeWork(v35work) {
  const id = String(v35work?.id ?? '');
  if (!id || !v35work._work?.editions?.length || (primed?.id === id && performance.now() - primed.at < PRIMED_MS)) return;
  const sourceTitle = v35work._pinnedSource ? '' : normalizeTitle(v35work._work?.title ?? v35work.title?.english);
  primed = { id, sourceTitle, at: performance.now(), reading: readWork(id, { sourceTitle }) };
  primed.reading.catch(() => {});
  if (available()) void sources().catch(() => {});
}
/** ما قرأته اللمسة لهذا العمل، مرة واحدة: ما بعدها يقرأ من الجهاز كما كان. */
function takePrimed(id, sourceTitle) {
  const p = primed;
  if (p?.id !== id || p.sourceTitle !== sourceTitle || performance.now() - p.at > PRIMED_MS) return null;
  primed = null;
  return p.reading;
}

/**
 * بداية مبكرة لفتح عمل: يُقرأ محفوظه وتُسأل مصادره من لحظة الضغطة، وصفحته تُبنى في أثنائها. كان السؤال يبدأ بعد بناء الصفحة كلها.
 * `attach` يسلّم ما وصل حتى الآن ثم كل ما بعده.
 */
export function startWork(v35work, opts) {
  let last = null, stored = false, sink = null, read;
  const reading = new Promise((done) => { read = done; });
  const promise = loadWork(v35work, { ...opts,
    onUpdate: (full, at) => { if (sink) sink.onUpdate(full, at); else last = [full, at]; },
    onStored: () => { stored = true; read(); sink?.onStored(); } });
  promise.catch(read); // يعالجه من يستلمه
  /** `reading`: قُرئ ما على الجهاز. `peek`: آخر ما وصل قبل أن يستلمه أحد. */
  return { promise, reading, peek: () => last?.[0] ?? null, attach(next) { sink = next; if (last) next.onUpdate(...last); if (stored) next.onStored(); return promise; } };
}

/** فتحٌ واحد لكل عمل في نفس الوقت: البطاقة والتسخين المسبق لا يسألان مرتين. */
export function loadWorkOnce(v35work, opts) {
  const id = String(v35work.id);
  if (!opts?.onUpdate && loading.has(id)) return loading.get(id);
  const p = loadWork(v35work, opts).finally(() => loading.delete(id));
  if (!opts?.onUpdate) loading.set(id, p);
  return p;
}

/**
 * تسخين مسبق: أعمال مكتبتك وآخر ما فتحت تُجمع فصولها في الخلفية، واحدًا
 * واحدًا وبلا استعجال، فتُفتح جاهزة. عملٌ جُمع خلال ست ساعات يُترك.
 */
export async function prewarm(works, { onDone = () => {}, maxAgeMs = 6 * 3600e3, shouldContinue = () => true } = {}) {
  if (!available()) return;
  for (const w of works) {
    if (!shouldContinue()) return;
    if (!w?._work?.editions?.length) continue;
    const cached = await readWork(String(w.id));
    if (cached && Date.now() - (cached.at ?? 0) < maxAgeMs) continue;
    try {
      const full = await loadWorkOnce(w, {});
      onDone(full);
    } catch {
      // التالي
    }
    await new Promise((r) => setTimeout(r, 1500));
  }
}

// ───────────────── نسخ العمل في كل المصادر ─────────────────
//
// الدمج بالعنوان لا يجمع إلا ما صادف أنه في نفس صفحة الكتالوج: عملٌ في
// الصفحة الأولى عند «العاشق» والعاشرة عند «مانجا ليك» كان يُفتح بنسخة واحدة
// وفصولها وحدها (37 إلى 68 مثلًا). فعند فتح العمل يُسأل كل مصدر عنه بعنوانه،
// وتُضم كل نسخة يطابق عنوانها، وتُجمع فصولها مع ما عندنا.

const SEARCH_TIMEOUT_MS = 15_000;
const LISTING_TIMEOUT_MS = 20_000;
const SOURCE_READY_TIMEOUT_MS = 45_000;
const discovered = new Map();
const preparations = new WeakMap();

const withTimeout = (promise, ms) => {
  let timer;
  return Promise.race([promise, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('timeout')), ms); })])
    .finally(() => clearTimeout(timer));
};

/** نداءات القائمة وصفحة العمل تتشارك تحميل المحرك، بمهلة منفصلة عن سؤال الموقع. */
function prepareSource(source) {
  if (source?.ready === false && typeof engine.prepare === 'function') {
    let ready = preparations.get(source);
    if (!ready) {
      const started = Date.now();
      ready = withTimeout(engine.prepare(source.id), SOURCE_READY_TIMEOUT_MS).then(() => {
        reportSource({ section: 'manga', sourceId: source.id, stage: 'source_ready', outcome: 'ok', ms: Date.now() - started });
      }, (error) => {
        preparations.delete(source);
        reportSource({ section: 'manga', sourceId: source.id, stage: 'source_ready', outcome: outcomeOf(error), reason: 'prepare_failed', ms: Date.now() - started });
        throw error;
      });
      preparations.set(source, ready);
    }
    return ready;
  }
  return null;
}

async function requestSource(source, fetch, timeout) {
  const ready = prepareSource(source);
  if (ready) await ready;
  return withTimeout(fetch(), timeout);
}

/** عناوين العمل كما تسمّيه نسخه المعروفة: كل واحد منها سؤال ومفتاح مطابقة. */
function titleVariants(v35work) {
  // أسماؤه البديلة أيضًا: مصدر يسمّيه «Demonic Emperor» يُسأل بهذا الاسم لا بـ«Magic emperor»
  // وصيغها المكافئة («SPY×FAMILY» ← «SPY x FAMILY»): موقع يكتب العمل بحرف x لا يجده سؤال «spy family»
  const raw = [v35work.title?.english, v35work.title?.romaji, v35work._work?.title, ...(v35work._work?.editions ?? []).flatMap((e) => [e.manga?.title, ...(e.manga?.altNames ?? [])]), ...(v35work.synonyms ?? []), ...(aliasMap().get(v35work._work?.key) ?? [])]
    .flatMap((t) => (typeof t === 'string' ? titleForms(t) : []));
  const seen = new Set();
  return raw.filter((t) => {
    if (typeof t !== 'string' || !t.trim() || t.startsWith('ext:')) return false;
    const key = normalizeTitle(t);
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** Recover a saved link from search results using the listing identity rules.
 * A similar title or an ambiguous set of results cannot supply its chapters. */
export function matchingWork(items, saved) {
  const exact = items.find((item) => item.id === saved.id);
  if (exact) return exact;
  const variants = titleVariants(saved);
  if (!variants.length) return null;
  const index = canonicalIndex(indexOptions());
  const own = index.add({ sourceId: 'saved-work-reference', manga: { title: variants[0], altNames: variants.slice(1) } }).key;
  const candidates = items.map((item) => ({ item, keys: (item._work?.editions ?? []).map((edition) => index.add(edition)?.key).filter(Boolean) }));
  const matches = candidates.filter(({ keys }) => keys.some((key) => index.keyOf(key) === index.keyOf(own)));
  return matches.length === 1 ? matches[0].item : null;
}

/**
 * هل بطاقة المصدر (`found`) هي العمل الرسمي (`official`)؟ «Copying Skills via Affinity» و«Copying Skills with Affinity!» بطاقتان في البحث لعمل
 * واحد (صورة المالك، 2 يناير 2027). الاسم القريب ليس دليلًا: صفحة المصدر تُسأل عن أسمائها، فإن قالت اسمًا للعمل ارتبطا في الهوية للأبد.
 */
export async function confirmSameWork(official, found) {
  const workOfficial = workOfficialOf(official), officialOf = (key) => officialIdMap().get(key) ?? null, own = ownNames(official, { workOfficial, officialOf });
  for (const e of (found?._work?.editions ?? []).slice(0, 2)) {
    const out = await withTimeout(engine.series(e.sourceId, e.manga), SEARCH_TIMEOUT_MS).catch(() => null), manga = out?.manga;
    if (!manga || adultManga(manga) || officialConflict(manga, workOfficial, officialOf) || !detailEvidence(manga, own, { workOfficial, officialOf })) continue;
    if (!linkEdition(editionKeyOf(e), String(official.id), { rank: RANK.SOURCE, why: 'بحث: صفحة المصدر' }).ok) continue;
    noteRefAliases([[String(official.id), String(found.id)]]);
    return true;
  }
  return false;
}
/** أسماء العمل الأخرى من MangaDex (العربي واللاتيني)، محفوظة للعمل (مرة كل أسبوعين للعمل الواحد، ولو لم تُوجد). */
const OTHER_NAMES_KEY = 'vantara.mangadex.names.v2';
const OTHER_NAMES_TTL = 14 * 86_400_000;
let otherNamesCache = null;
async function otherNamesOf(workKey, title, officialId, native) {
  otherNamesCache ??= (() => { try { localStorage.removeItem('vantara.mangadex.arabicNames.v1'); return JSON.parse(localStorage.getItem(OTHER_NAMES_KEY) ?? '{}') ?? {}; } catch { return {}; } })();
  const key = String(workKey ?? '');
  const hit = otherNamesCache[key];
  if (hit && Date.now() - (hit.at ?? 0) < OTHER_NAMES_TTL) return hit.names ?? [];
  const names = key && title ? await fetchMangaDexNames(title, { officialId: Number.isSafeInteger(officialId) ? officialId : null, native, timeoutMs: 3000 }).catch(() => []) : [];
  otherNamesCache[key] = { names, at: Date.now() };
  try { localStorage.setItem(OTHER_NAMES_KEY, JSON.stringify(Object.fromEntries(Object.entries(otherNamesCache).slice(-1500)))); } catch { /* تخزين ممتلئ: للجلسة */ }
  return names;
}
/**
 * أسماء تُسأل بها المصادر، الأبعد عما سُئل أولًا: «A Grimoire Changed My Fate» قبل صيغة رابعة من «Pick up a Grimoire». مواقع كثيرة تطابق النص
 * كما كُتب، فعلامة التعجب في آخر الاسم تُخفي العمل.
 */
const asTyped = (n) => String(n ?? '').trim().replace(/[\s!?.…~]+$/u, '');
function farthest(names, asked) {
  const words = (n) => normalizeTitle(n).split(' ').filter((w) => w.length > 2), seen = new Set(asked.flatMap(words));
  const left = [...new Set(names.map(asTyped))].filter(Boolean), out = [];
  while (left.length) {
    const fresh = left.map((n) => words(n).filter((w) => !seen.has(w)).length), at = fresh.indexOf(Math.max(...fresh)), [n] = left.splice(at, 1);
    out.push(n); for (const w of words(n)) seen.add(w);
  }
  return out;
}

/**
 * نسخ العمل في المصادر التي لم نعرف أنه فيها. تتشارك الاستدعاءات المتزامنة البحث نفسه.
 * موعد إعادة السؤال يُحفظ في سجل العمل.
 * @returns {Promise<Array<{sourceId, label, manga}>>}
 */
export function discoverEditions(v35work, { refresh = false, arabicOnly = false, only = null, moreNames = null, firstDetails = null, onFound = null } = {}) {
  const key = `${arabicOnly?`${v35work.id}|ar`:v35work.id}${only ? `|${[...only].sort().join(',')}` : ''}`;
  if(refresh)discovered.delete(key);
  const running = discovered.get(key);
  if (running) {
    if (onFound) {
      running.listeners.add(onFound);
      running.found.forEach(onFound);
    }
    return running.promise;
  }
  const job = { found: [], listeners: new Set(onFound ? [onFound] : []) };
  const promise = (async () => {
    await loadAliases();
    const variants = titleVariants(v35work);
    if (!variants.length) return [];
    const known = new Set((v35work._work?.editions ?? []).map((e) => e.sourceId));
    const others = (await sources()).filter((s) => !known.has(s.id)&&(!arabicOnly||arabicSource(s.id))&&(!only||only.has(String(s.id))));
    // خطة الأسئلة: العنوان كما يُكتب (بعض المواقع تطابق النص حرفيًّا)، ثم بلا رموز، ثم الاسم العربي للمصدر العربي أو اسم
    // النسخة الثانية، ثم أسماء العمل الموثوقة الأخرى (الروماجي حيث العنوان إنجليزي والعكس). تتوقف عند أول دليل، فالشائع سؤال
    // واحد، وخمسة على الأكثر. كانت ثلاثة ثابتة، فمصدر يسمّي العمل باسم رابع لا يُسأل به أبدًا
    const arabic = (v) => /[\u0600-\u06ff]/.test(v);
    const queriesFor = (source, own) => {
      const named = variants.filter((v) => own.has(normalizeTitle(v)));
      const head = [variants[0].trim(), normalizeTitle(variants[0]), (arabicSource(source.id) && variants.find(arabic)) || asTyped(variants[1]), asTyped(variants[1])].filter(Boolean);
      const plan = [...head, ...farthest(named.filter((v) => !arabic(v)), head)];
      const seen = new Set();
      return plan.filter((q) => {
        const plain = normalizeTitle(q), k = `${plain}|${q === plain}`;
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
      }).slice(0, known.size ? 5 : 7); // بطاقة من كتالوج بلا أي نسخة معروفة: اسمها كثيرًا ما يكون نطقًا لاتينيًا لا يكتبه أي موقع
    };
    // الخطة ب: أسماء العمل الموثوقة وحدها دليل قبول (لا ما تعلّمه الجهاز من النصوص)، ومعرّفه الرسمي حارس
    const workRef = String(v35work.id);
    const workOfficial = workOfficialOf(v35work);
    const officialOf = (key) => officialIdMap().get(key) ?? null;
    // المصدر يُسأل بالاسم الذي يكتبه هو: العربي إن عرفناه (تقارير الأجهزة: مصادر عربية ردّت «فارغ» على كل أسئلة الاكتشاف الإنجليزية)، وأسماء
    // العمل الإنجليزية الأخرى. من MangaDex مرة للعمل؛ وما طابق رقم العمل الرسمي اسمٌ موثوق له، يقبل نسخة بعنوانها
    const officialOthers = [];
    if (Number.isSafeInteger(workOfficial) && others.length && (!known.size || (!variants.some(arabic) && others.some((s) => arabicSource(s.id))))) {
      const names = await otherNamesOf(v35work._work?.key ?? v35work.id, variants[0], workOfficial, v35work.title?.native);
      variants.push(...names);
      officialOthers.push(...names);
    }
    // `moreNames`: أسماء العمل في صفحة تفاصيل نسخته (loadWork)، تُقرأ عند كل مصدر لأن التفاصيل قد تصل أثناء البحث
    const ownNow = () => ownNames(v35work, { workOfficial, officialOf, more: [...(moreNames?.() ?? []), ...officialOthers] });
    const graph = identityGraph();
    const ownedElsewhere = (manga, sourceId) => {
      const linked = editionRef(editionKeyOf({ sourceId, manga }));
      return Boolean(linked) && !graph.sameClass(linked, workRef) && Boolean(graph.contradiction(linked, workRef, RANK.SOURCE));
    };
    const ask = async (source) => {
      const started = Date.now();
      const report = (stage, outcome, reason, at = started) => reportSource({ section: 'manga', sourceId: source.id, stage, outcome, reason, ms: Date.now() - at });
      const reject = (reason) => { report('discover', 'no_match', reason); return null; };
      try {
        const ready = prepareSource(source);
        if (ready) await ready;
      }
      catch (error) { report('discover', outcomeOf(error), 'prepare_failed'); throw error; }
      const candidates = new Map();
      // «سُئل» = ردّ فعلًا على سؤال واحد على الأقل. مهلة أو خطأ في كل الأسئلة ليس جوابًا «ليس عندي»: كان يُحسب
      // مسؤولًا فلا يُسأل 12 ساعة، فإضافة جديدة تفوت مهلة أول تحميل لها تغيب عن العمل (بلاغ المالك 21 نوفمبر)
      let answered = false;
      let searchError;
      let results = 0;
      const guard = { workOfficial, officialOf };
      const rejectionOf = (manga) => {
        if (officialConflict(manga, workOfficial, officialOf)) return 'official_conflict';
        if (ownedElsewhere(manga, source.id)) return 'owned_elsewhere';
        return null;
      };
      for (const query of queriesFor(source, ownNow())) {
        const sent = Date.now();
        let mangas;
        try {
          // نتائج MangaDex بأسمائها ومعرّف AniList لكل نسخة (links.al): نسخة برقم عمل آخر تُرفض ولو طابق اسمها
          const page = await withMangaDexNames(source.id, await withTimeout(engine.search(source.id, query, 1), SEARCH_TIMEOUT_MS));
          if (!Array.isArray(page?.mangas)) throw new Error('invalid_search_response');
          mangas = page.mangas;
          answered = true;
          report('discover_search', mangas.length ? 'ok' : 'empty', 'no_candidates', sent);
        } catch (error) {
          searchError = error;
          report('discover_search', outcomeOf(error), 'search_failed', sent);
          continue;
        }
        results = Math.max(results, mangas.length);
        const own = ownNow();
        for (const manga of mangas) {
          const key = manga.url || normalizeTitle(manga.title);
          const previous = candidates.get(key);
          // الدليل اللاحق يكمل وصف الرابط الناقص، ويبقى تعارض الهوية مانعًا مهما كان ترتيب الأجوبة.
          if (!previous || rejectionOf(manga) || (!rejectionOf(previous) && !listingEvidence(previous, own, guard) && listingEvidence(manga, own, guard))) {
            candidates.set(key, manga);
          }
        }
        if ([...candidates.values()].some((candidate) => !rejectionOf(candidate) && listingEvidence(candidate, own, guard))) break;
      }
      if (!answered) {
        report('discover', outcomeOf(searchError), 'no_search_reply');
        throw searchError ?? new Error('unanswered');
      }
      if (!candidates.size) {
        report('discover', 'empty', 'no_candidates');
        return null;
      }
      // الأسماء من جديد بعد الأجوبة: صفحة تفاصيل نسخة العمل ربما وصلت أثناء البحث
      let own = ownNow();
      const rejections = new Set();
      const list = [...candidates.values()].filter((manga) => {
        const reason = rejectionOf(manga);
        if (reason) rejections.add(reason);
        return !reason;
      });
      if (!list.length) return reject([...rejections].sort().join(','));
      // 1) ما قاله المصدر في القائمة نفسها: عنوانها، أسماؤها البديلة، رابطها
      const listingMatches = () => list.map((manga) => ({ manga, ev: listingEvidence(manga, own, guard) })).filter((a) => a.ev);
      const accepted = listingMatches();
      // 2) الأسماء البديلة المحفوظة (المشحونة من صفحات المصادر، وما تعلّمه الجهاز): تقبل النسخة إن لم تكن اسم سلسلة
      // أم أو جزء منها (قصة زورو ليست ون بيس)، ولا تُحفظ في الهوية إلا بعد أن تؤكدها صفحة تفاصيل النسخة
      const index = canonicalIndex(indexOptions());
      const base = (v35work._work?.editions ?? []).map((e) => index.add(e)?.key).filter(Boolean);
      if (!base.length) base.push(index.add({ sourceId: 'known-work', manga: { title: variants[0], altNames: variants.slice(1) } }).key);
      const near = new Set(list.filter((manga) => {
        const key = index.add({ sourceId: source.id, manga })?.key;
        return key && base.some((k) => index.keyOf(k) === index.keyOf(key));
      }));
      const mains = [...own];
      for (const manga of near) {
        const key = normalizeTitle(manga.title);
        if (accepted.some((a) => a.manga === manga) || mains.some((m) => isPartName(key, m))) continue;
        accepted.push({ manga, ev: 'alias' });
      }
      let hit = pickEdition(accepted);
      if (!hit && accepted.length) return reject('ambiguous');
      // 3) لا دليل في القائمة: صفحة تفاصيل أقرب النتائج تُسأل عن أسمائها (عنوان عربي لعمل عرفناه بالإنجليزي). قليل
      // النتائج فقط (البحث وجد العمل لا قائمة عامة)، ونتيجتان على الأكثر لكل مصدر
      const verify = async (manga) => {
        let out;
        try { out = await withTimeout(engine.series(source.id, manga), SEARCH_TIMEOUT_MS); }
        catch (error) { report('discover', outcomeOf(error), 'details_failed'); throw error; }
        return detailEvidence(out?.manga, own, guard) ? { manga: { ...manga, ...(out?.manga ?? {}), url: manga.url }, ev: 'detail' } : null;
      };
      // التحقق لما يحتاجه فقط (كلفته طلب تفاصيل): نتيجة قريبة باسم محفوظ، أو عنوان بأبجدية غير أبجديات أسماء العمل كلها
      // (عربي لعمل عرفناه بالإنجليزي، وهي الحالة التي وُجد لها). وطلب واحد لكل مصدر: ثلاثون مصدرًا لا تصير ستين طلبًا
      const scripts = (t) => new Set([...String(t ?? '')].map((c) => (/[a-z0-9]/i.test(c) ? 'latin' : /[\u0600-\u06ff]/.test(c) ? 'arabic' : /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/.test(c) ? 'cjk' : null)).filter(Boolean));
      const ownScripts = new Set([...own].flatMap((n) => [...scripts(n)]));
      const foreign = (manga) => { const sc = scripts(normalizeTitle(manga.title)); return sc.size > 0 && [...sc].every((x) => !ownScripts.has(x)); };
      const close = list.map((manga) => [Math.max(0, ...mains.map((m) => titleNear(manga.title, m))), manga]).sort((a, b) => b[0] - a[0])[0], closest = close?.[0] ? close[1] : null;
      // واسم قريب («Copying Skills via Favorability» لعمل نعرفه «…with Affinity!») تُفتح صفحته ولو كثرت النتائج: كان يُرمى والعمل موجود
      const candidate = !hit ? (results <= 6 ? list.find((manga) => near.has(manga)) ?? list.find(foreign) : null) ?? closest : null;
      const pendingDetails = (candidate || hit?.ev === 'alias') && firstDetails?.();
      if (pendingDetails) {
        // قد تحمل تفاصيل النسخة المعروفة الاسم الموثوق الذي ينقصنا. أعد تقييم كل الروابط حتى يبقى حارس الغموض.
        await pendingDetails.catch(() => {});
        own = ownNow();
        const matches = listingMatches();
        if (matches.length) {
          hit = pickEdition(matches);
          if (!hit) return reject('ambiguous');
        }
      }
      if (!hit && candidate) {
        hit = await verify(candidate);
        if (!hit) return reject(foreign(candidate) ? 'foreign_title_unconfirmed' : 'details_unconfirmed');
      }
      if (!hit) return reject([...rejections, 'no_title_evidence'].sort().join(','));
      // اسم محفوظ وحده ليس دليلًا: صفحة تفاصيل النسخة تؤكده أو لا تُقبل (الفصل التجريبي ليس السلسلة، وقصة زورو ليست
      // ون بيس، ولو حمل الجهاز اسمًا متعلَّمًا يجمعهما)
      if (hit.ev === 'alias') hit = await verify(hit.manga);
      if (!hit) return reject('details_unconfirmed');
      // المختلط (قرار المالك، 22 نوفمبر): يُثري عملًا موجودًا من مصدر آمن فقط، بعد أن تؤكد صفحة تفاصيله أنه العمل نفسه
      // وأنه نظيف. لا يُقبل بدليل القائمة وحده، ونسخة للكبار تُرفض ولا تُلصق
      if (enrichOnly(source.id)) {
        if (hit.ev !== 'detail') hit = await verify(hit.manga);
        if (!hit) return reject('mixed_details_unconfirmed');
      }
      if (adultManga(hit.manga)) return reject('adult');
      // الربط في الهوية: النسخة صارت لهذا العمل في كل قائمة. نسخة لعمل آخر لا يتعارض معه تجمعهما (لا تكرار)،
      // والمتعارض يُرفض فلا تُلصق
      const link = linkEdition(editionKeyOf({ sourceId: source.id, manga: hit.manga }), workRef, { rank: RANK.SOURCE, why: `بحث صفحة العمل: ${hit.ev}` });
      if (!link.ok) return reject('identity_link_refused');
      report('discover', 'ok');
      const edition = { sourceId: source.id, label: source.label, manga: hit.manga, evidence: hit.ev };
      job.found.push(edition);
      for (const listener of job.listeners) listener(edition);
      return edition;
    };
    const first = await gather(others, ask);
    // جولة ثانية فورًا لمن لم يرد: أول بحث في إضافة لم تُحمَّل بعد يفوت مهلته وهو يفك حزمتها، أما الحظر/Cloudflare/429 فلا يُضاعَف
    const isBlockedErr = (err) => {
      if (isSourceChallenge(err)) return true;
      const msg = String(err?.message ?? err ?? '');
      return err?.code === 'challenge' || /\b(?:403|429|503)\b|cloudflare|challenge|تحقق/i.test(msg);
    };
    const retryable = first.failed.filter((r) => !isBlockedErr(r.error));
    const skippedFailed = first.failed.filter((r) => isBlockedErr(r.error));
    const second = retryable.length ? await gather(retryable.map((r) => r.source), ask) : { ok: [], failed: [] };
    const ok = [...first.ok, ...second.ok];
    const failed = [...skippedFailed, ...second.failed];
    const found = ok.map((r) => r.value).filter(Boolean);
    // من ردّ ومن لم يرد: الأول لا يُسأل حتى موعد الإعادة، والثاني يُسأل في الفتحة التالية (loadWork)
    // خاصيتان غير قابلتين للعدّ: النتيجة تبقى قائمة نسخ عادية لمن يقارنها أو يمرّ عليها
    return Object.defineProperties(found, {
      answered: { value: ok.map((r) => String(r.source.id)) },
      unanswered: { value: failed.map((r) => String(r.source.id)) },
      // من طلب تحققًا يُذكر للصفحة: له زر، وبقية من لم يرد تُسأل في الفتحة التالية بصمت
      challenged: { value: failed.filter((r) => isSourceChallenge(r.error)).map((r) => ({ sourceId: r.source.id, label: r.source.label, ...failureOf(r.error) })) },
    });
  })();
  // الذاكرة تجمع النداءات الجارية فقط. إبقاء جواب «لا نتائج» فيها كان يلغي إعادة السؤال بعد 12 ساعة.
  const clear = () => { if (discovered.get(key) === job) discovered.delete(key); };
  promise.then(clear, clear);
  job.promise = promise;
  discovered.set(key, job);
  return promise;
}

/**
 * يضيف نسخًا مكتشفة إلى عملٍ فُتح: فصولها تُجلب ثم يُعاد جمع الفصول كلها.
 * يرجع العمل كما هو إن لم تضف النسخ الجديدة شيئًا.
 */
export async function withEditions(full, found) {
  // ما صار نسخةً معروفة (من فتحة سابقة حُفظت) لا يُجلب مرتين
  const have = new Set((full._editions ?? []).map((e) => e.sourceId));
  found = found.filter((e) => !have.has(e.sourceId));
  if (!found.length) return full;
  const { ok, failed } = await gather(found, async (edition) => ({
    ...edition,
    chapters: await withTimeout(engine.chapters(edition.sourceId, edition.manga), 30_000),
  }));
  const fresh = ok.map((r) => r.value).filter((v) => v.chapters?.length);
  if (!fresh.length) return full;
  const editions = [...(full._editions ?? []), ...fresh];
  const chapters = localizeFiller(mergeChapters(editions, { rank: sourceRank }));
  const work = { ...full._work, editions: [...(full._work?.editions ?? []), ...fresh.map(({ chapters: _c, ...e }) => e)] };
  return {
    ...full,
    _work: work,
    chapters: countMainChapters(chapters) || null,
    _chapters: chapters,
    _editions: editions,
    _sources: sourceList(editions),
    _failedSources: [...(full._failedSources ?? []), ...failed.filter((f) => !isFiller(f.source.sourceId)).map((f) => ({ sourceId: f.source.sourceId, label: f.source.label, ...failureOf(f.error) }))],
  };
}

/**
 * فصول نسخةٍ واحدة كما هي عند مصدرها، بنفس شكل صفوف `mergeChapters`.
 *
 * اختيار مصدر في صفحة العمل يعرض هذه: رقم الفصل نفسه يبقى نفس مفتاح العين،
 * فما علّمته من مصدر يظهر مقروءًا في غيره.
 */
export function editionRows(v35work, sourceId) {
  const edition = v35work._editions?.find((e) => e.sourceId === sourceId);
  if (!edition) return [];
  // فصول مصدر إنجليزي بعينه: «الفصل 23» واسم مصدرها، والقارئ يعرف أنها تُترجم
  return localizeFiller(mergeChapters([edition]), { keepLabel: true });
}

const described = new Map();

/**
 * نبذة العمل وتصنيفه لورقة المعاينة، من نسخةٍ واحدة لا من كل المصادر.
 *
 * ورقة المعاينة في المجلس تحتاج سطرين لا فصول العمل كلها. فإن لم تكن نُسخه
 * معروفة هنا يُبحث عنه بعنوانه أولًا. والنتيجة تُحفظ للجلسة، والفشل لا يُحفظ.
 */
export function describe(v35work) {
  const key = v35work.id;
  if (described.has(key)) return described.get(key);
  const promise = (async () => {
    let work = v35work;
    if (!work._work?.editions?.length) {
      const title = work.title?.english ?? '';
      if (!title || title.startsWith('ext:')) return work;
      const { items } = await browse({ query: title, keepWestern: true });
      work = matchingWork(items, work) ?? work;
    }
    const primary = work._work?.editions?.[0];
    if (!primary) return work;
    const out = await engine.series(primary.sourceId, primary.manga);
    // الغلاف من التفاصيل: كثيرًا ما يكون هو الصحيح والقائمة بلا غلاف
    const thumb = out.manga?.thumbnailUrl || work._work?.thumbnailUrl || null;
    return {
      ...work,
      ...detailFields(out.manga),
      _work: { ...work._work, thumbnailUrl: thumb },
      ...(thumb && (!work.coverImage?.large || isOfficialArt(work.coverImage.large)) ? { coverImage: { extraLarge: thumb, large: thumb, medium: thumb, color: null }, bannerImage: thumb } : {}),
      _chapterCount: out.chapters ? countMainChapters(out.chapters) : null,
    };
  })();
  promise.catch(() => described.delete(key));
  described.set(key, promise);
  return promise;
}

// ───────────────── فحص المصادر ─────────────────

export const CHECK_STEPS = [
  ['list', 'القائمة'],
  ['search', 'البحث'],
  ['chapters', 'الفصول'],
  ['pages', 'الصفحات'],
  ['image', 'صورة صفحة'],
  ['cover', 'الغلاف'],
];

/**
 * يمرّ على مصدر كما يمرّ القارئ: قائمة ← بحث ← فصول ← صفحات ← صورة ← غلاف.
 * كل خطوة بوقتها وسببها إن سقطت، فالعطل يُعرف بمكانه لا بـ«المصدر خربان».
 */
export async function checkSource(source, onStep = () => {}) {
  const out = {};
  const step = async (key, fn) => {
    const t0 = performance.now();
    try {
      const detail = await withTimeout(fn(), 25_000);
      out[key] = { ok: true, ms: Math.round(performance.now() - t0), detail };
    } catch (error) {
      out[key] = { ok: false, ms: Math.round(performance.now() - t0), error: String(error?.message ?? error).slice(0, 160) };
    }
    onStep(key, out[key]);
    reportSource({ section: 'manga', sourceId: source.id, stage: `check_${key}`, outcome: out[key].ok ? 'ok' : outcomeOf(out[key].error), reason: out[key].error, ms: out[key].ms });
    return out[key].ok;
  };
  let manga = null;
  let candidates = [];
  let chapter = null;
  let page = null;
  if (
    !(await step('list', async () => {
      // «استكشاف» يتصفح الكتالوج لا الرائج: رائج MangaDex العربي فارغ وكتالوجه ~990 عملًا
      let res = await engine.popular(source.id, 1).catch(() => null);
      if (!res?.mangas?.length) res = await engine.catalogue(source.id, 1);
      candidates = res?.mangas ?? [];
      manga = candidates[0] ?? null;
      if (!manga) throw new Error('القائمة فاضية');
      return `${res.mangas.length} عمل`;
    }))
  )
    return out;
  await step('search', async () => {
    const word = String(manga.title ?? '').split(/\s+/).find((w) => w.length > 2) ?? manga.title;
    const res = await engine.search(source.id, word, 1);
    if (!res?.mangas?.length) throw new Error(`لا نتائج لـ«${word}»`);
    return `${res.mangas.length} نتيجة`;
  });
  if (
    await step('chapters', async () => {
      // عملٌ واحد بلا فصول (ون شوت محجوب، أو أُضيف للتو) لا يعني أن المصدر معطّل: حتى ثلاثة أعمال
      for (const candidate of candidates.slice(0, 3)) {
        const list = await engine.chapters(source.id, candidate);
        if (!list?.length) continue;
        manga = candidate;
        chapter = list[list.length - 1];
        return `${list.length} فصل`;
      }
      throw new Error('بلا فصول');
    })
  ) {
    if (
      await step('pages', async () => {
        const list = await engine.pages(source.id, chapter);
        if (!list?.length) throw new Error('بلا صفحات');
        page = list[0];
        return `${list.length} صفحة`;
      })
    ) {
      await step('image', async () => {
        const res = await engine.pageImage(source.id, page);
        return res?.bytes ? `${Math.round(res.bytes / 1024)} ك.ب` : 'وصلت';
      });
    }
  }
  if (manga.thumbnailUrl) await step('cover', async () => (await engine.cover(source.id, manga.thumbnailUrl), 'وصل'));
  else out.cover = { ok: false, ms: 0, error: 'المصدر لا يعطي غلافًا' };
  return out;
}

export async function checkAllSources(onSource = () => {}, onStep = () => {}) {
  const list = await sources();
  const queue = [...list];
  const results = new Map();
  const worker = async () => {
    for (let s = queue.shift(); s; s = queue.shift()) {
      onSource(s);
      results.set(s.id, await checkSource(s, (key, r) => onStep(s, key, r)));
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
  return { list, results };
}

/** عدد مصادر العمل: مصدر تعذّر الآن وفصوله المحفوظة معروضة مصدر واحد لا اثنان. */
export const sourceCountOf = (work) => new Set([...(work?._sources ?? []), ...(work?._failedSources ?? [])].map((s) => String(s.sourceId))).size;
