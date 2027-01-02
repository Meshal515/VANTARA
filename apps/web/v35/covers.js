/**
 * الأغلفة: من أين تُجلب، وأين تُحفظ.
 *
 * كان الغلاف رابطًا واحدًا يطلبه `<img>` مباشرة. مصادر تطلب `Referer` أو كوكي
 * Cloudflare (AriaToon مثلًا) تردّ 403، فيظهر الحرف الأول مكان الغلاف، ولا
 * يظهر الغلاف إلا بعد فتح العمل. وما نزل لا يبقى: بلا شبكة يختفي كل شيء.
 *
 * الآن:
 *   - المرشّحون كل أغلفة العمل من كل نسخه، لا غلاف أول مصدر وحده.
 *   - في التطبيق يُجلب الغلاف بمحرّك مصدره (ترويساته وكوكيه) ويُحفظ على
 *     الجهاز (`ExtensionEngine.cover`)، والفهرس هنا يحفظ أين: فتحة التطبيق
 *     التالية تعرض الغلاف من الملف فورًا ولو بلا شبكة.
 *   - عشرة أغلفة معًا على الأكثر: شبكة من ستين بطاقة لا تخنق المصدر. وما يراه المستخدم الآن (`urgent`) يسبق ما ينتظر من شاشة قبلها.
 */

import engine from '../lib/extension-engine.js';
import { outcomeOf, reportSource } from '../lib/source-report.js';
import { normalizeTitle } from '../lib/catalog.js';
import { isOfficialArt } from '../lib/art.js';
import { artRank, coverRank } from '../lib/manga-cover.js';

const INDEX_KEY = 'vantara.covers.v1';
const MAX_INDEX = 3000;
const MAX_PARALLEL = 10;

let index = (() => {
  try {
    const parsed = JSON.parse(localStorage.getItem(INDEX_KEY) ?? '{}');
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
})();
let saveTimer = null;
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    const keys = Object.keys(index);
    if (keys.length > MAX_INDEX) for (const k of keys.slice(0, keys.length - MAX_INDEX)) delete index[k];
    try {
      localStorage.setItem(INDEX_KEY, JSON.stringify(index));
    } catch {
      // الفهرس تسريع لا حقيقة: ضياعه يعني جلبًا من الملف المحفوظ مرة ثانية
    }
  }, 500);
}

/** الأجمل أولًا (coverRank)، وغلاف مصدرك قبل غلاف AniList أيًّا كان موضعه؛ والرسمي احتياط لما لا غلاف له عند مصدر. المتساويان على ترتيبهما. */
const bestFirst = (list) => list.map((c) => [isOfficialArt(c.url) ? 99 : coverRank(c.sourceId), c]).sort((a, b) => a[0] - b[0]).map(([, c]) => c);
/** أغلفة للعمل أعلى مرتبة من غلافه المحسوم `d`، لم تُجرَّب في الأيام السبعة الأخيرة. */
export function betterCovers(work, d, now = Date.now()) {
  if (d?.next) return [];
  return coverSources(work, { limit: 8 }).filter((c) => c.sourceId && !isOfficialArt(c.url) && (!d || (coverRank(c.sourceId) < artRank(d) && !(now - (d.seen?.[c.sourceId] ?? 0) < 7 * 86_400_000))));
}

/** كل أغلفة العمل، ومصدر كل واحد: الغلاف المعروض أولًا، ثم غلاف كل نسخة. */
export function coverCandidates(work) {
  const editions = work?._work?.editions ?? [];
  const sourceOf = (url) => editions.find((e) => e.manga?.thumbnailUrl === url)?.sourceId ?? work?._coverSource ?? editions[0]?.sourceId ?? null;
  const urls = [work?.coverImage?.extraLarge, work?.coverImage?.large, work?.bannerImage, ...editions.map((e) => e.manga?.thumbnailUrl)];
  const seen = new Set();
  const out = [];
  for (const url of urls) {
    if (typeof url !== 'string' || !url || seen.has(url)) continue;
    seen.add(url);
    out.push({ url, sourceId: sourceOf(url) });
  }
  return bestFirst(out);
}

/**
 * مصغّرٌ خفيف لغلافٍ ثقيل، من مصدر نعرف أنه ينشره بجانبه. أغلفة Team-X الأصلية
 * تبلغ ميغابايتين فتنتهي مهلتها على شبكة جوال ويظهر الحرف؛ مصغّرها (100×130،
 * بضعة كيلوبايت) يظهر فورًا إلى أن يصل الكبير. `null` لغير ذلك.
 */
export function coverPreview(url) {
  const m = typeof url === 'string' && /^(https:\/\/(?:www\.)?olympustaff\.com\/images\/manga\/)(?!thumbnail_)([^/?#]+)$/.exec(url);
  return m ? `${m[1]}thumbnail_${m[2]}` : null;
}

export const cachedCover = (url) => (typeof url === 'string' && url && Object.hasOwn(index, url) ? index[url] ?? null : null);
export function forgetCover(url) {
  if (typeof url !== 'string' || !url || !Object.hasOwn(index, url)) return;
  delete index[url];
  save();
}

/** طابور بحد توازٍ: عشرة للطلب العادي، واثنان للمحاولة الصبورة (لا تزاحم حدّ سرعة الإضافة نفسه). `urgent` بترتيبه قبل غيره. */
function queue(max) {
  let active = 0;
  const waiting = [], first = [];
  return (task, urgent = false) => new Promise((resolve, reject) => {
    const run = () => {
      active += 1;
      task()
        .then(resolve, reject)
        .finally(() => {
          active -= 1;
          (first.shift() ?? waiting.shift())?.();
        });
    };
    if (active < max) run();
    else (urgent ? first : waiting).push(run);
  });
}
const limited = queue(MAX_PARALLEL);
const patiently = queue(2);
/** المحاولة الصبورة: مهلة أطول بعد فشل، لموقع بطيء أو إضافة تحدّ سرعة طلباتها (وضع المصدر يطلب شبكة أغلفة دفعة واحدة). */
export const PATIENT_BUDGET_MS = 15_000;

const inflight = new Map();
/**
 * الغلاف بمحرّك مصدره، محفوظًا. `null` إن تعذّر. طلب واحد في آنٍ لكل (مصدر، رابط)، والطلب يُنسى حين يستقر:
 * الناجح محفوظ في الفهرس (يُعاد منه فورًا)، والفاشل قد ينجح لاحقًا (#311 D-004، D-020: كانت الخريطة بلا حد
 * ومفتاحها الرابط وحده، فرابط واحد من مصدرين بترويسات مختلفة يأخذ نتيجة الأول).
 */
export function nativeCover(url, sourceId, { patient = false, timeoutMs = 0, section = 'manga', urgent = false } = {}) {
  if (typeof url !== 'string' || !url || !/^https?:\/\//i.test(url)) return Promise.resolve(null);
  if (!engine.isAvailable()) return Promise.resolve(null);
  if (Object.hasOwn(index, url) && index[url]) return Promise.resolve(index[url]);
  const key = `${patient ? 'patient|' : ''}${sourceId ?? ''}|${url}`;
  if (inflight.has(key)) return inflight.get(key);
  const t0 = Date.now();
  const promise = (patient ? patiently : limited)(() => {
    const req = engine.cover(sourceId, url, patient ? { budgetMs: PATIENT_BUDGET_MS } : {});
    if (!(timeoutMs > 0)) return req;
    return new Promise((resolve, reject) => {
      let settled = false;
      const timer = setTimeout(() => { if (!settled) { settled = true; resolve(null); } }, timeoutMs);
      req.then(
        (v) => { clearTimeout(timer); if (!settled) { settled = true; resolve(v); } },
        (e) => { clearTimeout(timer); if (!settled) { settled = true; reject(e); } },
      );
    });
  }, urgent)
    .then((src) => {
      if (src) { index[url] = src; save(); }
      return src ?? null;
    })
    .catch((error) => {
      // سبب الفشل يُعدّ في تشخيص المصدر (مهلة؟ 403؟ ليست صورة؟): الغلاف الفارغ له دليل لا تخمين
      if (sourceId) reportSource({ section, sourceId, stage: patient ? 'cover_retry' : 'cover', outcome: outcomeOf(error), reason: String(error?.message ?? error ?? '').slice(0, 80), ms: Date.now() - t0 });
      return null;
    })
    .finally(() => inflight.delete(key));
  inflight.set(key, promise);
  return promise;
}
/** للاختبارات: عدد الطلبات المعلقة. */
export const _inflightCovers = () => inflight.size;

// ── غلاف كل عمل، لا كل رابط ──
// الغلاف الصحيح قد لا يُعرف إلا من تفاصيل العمل (القائمة بلا غلاف أو برابط
// مكسور). ما عُرف مرة لعملٍ يُحفظ باسمه، فكل بطاقة للعمل نفسه — في الرئيسية
// والمكتبة والسجل — تبدأ منه، ولا يلزم فتح صفحة العمل ليُكتشف.

const WORK_KEY = 'vantara.covers.work.v1';
let byWork = (() => {
  try {
    const parsed = JSON.parse(localStorage.getItem(WORK_KEY) ?? '{}');
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
})();
let workTimer = null;
export const knownCover = (workId) => (typeof workId === 'string' && workId && Object.hasOwn(byWork, workId) ? byWork[workId] ?? null : null);
export function rememberCover(workId, url) {
  if (typeof workId !== 'string' || !workId || typeof url !== 'string' || !url || (Object.hasOwn(byWork, workId) && byWork[workId] === url)) return;
  byWork[workId] = url;
  clearTimeout(workTimer);
  workTimer = setTimeout(() => {
    const keys = Object.keys(byWork);
    if (keys.length > MAX_INDEX) for (const k of keys.slice(0, keys.length - MAX_INDEX)) delete byWork[k];
    try {
      localStorage.setItem(WORK_KEY, JSON.stringify(byWork));
    } catch {
      // تسريع لا حقيقة
    }
  }, 500);
}
const listeners = new Set();
/** غلافٌ مرشّح عُرف للتوّ (من تفاصيل العمل): البطاقات الظاهرة بلا غلاف تجرّبه. */
export function announceCover(workId, url) {
  for (const fn of listeners) fn(workId, url);
}
/** يُنادى حين يُعرف غلافٌ جديد لعمل: البطاقات الظاهرة بلا غلاف تعيد المحاولة. */
export function onCoverKnown(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

// ── أي رابط غلاف يُطلب، وبأي مصدر: نقطة واحدة للبطاقات وصفحة العمل ──
/**
 * مرشّحو غلاف عمل مرتّبين، كلٌّ بالمصدر الذي نشره فعلًا (يُطلب بمحرّكه وترويساته لا بمحرّك مصدر آخر):
 * غلاف الخادم الثابت (بمصدره `canonicalSource` من صفّ `works`)، ثم المعروف على الجهاز، ثم غلاف البطاقة،
 * ثم أغلفة النسخ. كان القطع بعد اثنين يُسقط الصالح حين يكون الاثنان الأولان قديمين.
 */
export function coverSources(work, { canonical = null, canonicalSource = null, known = null, limit = 4 } = {}) {
  const editions = work?._work?.editions ?? [];
  const own = [work?.coverImage?.extraLarge, work?.coverImage?.large, work?._work?.thumbnailUrl];
  const urls = [canonical, known, ...own, ...editions.map((e) => e.manga?.thumbnailUrl)];
  const sourceOf = (url) => editions.find((e) => e.manga?.thumbnailUrl === url)?.sourceId
    ?? (url === canonical ? canonicalSource : null)
    ?? work?._coverSource ?? editions[0]?.sourceId ?? null;
  const seen = new Set();
  const out = [];
  for (const url of urls) {
    if (typeof url !== 'string' || !url || seen.has(url)) continue;
    seen.add(url);
    out.push({ url, sourceId: sourceOf(url) });
  }
  return bestFirst(out).slice(0, limit);
}

// ── حدثٌ مستعاد من الخادم: بلا غلاف ولا رابط نسخة ──
// نسخة «آخر التحديثات» الاحتياطية على الخادم تحفظ الهوية والوقت ومعرّف المصدر فقط (الخادم يرفض أي رابط:
// `urls_not_allowed`)، فالحدث المستعاد أو المزامَن من جهاز آخر لا يحمل غلافًا ولا `manga.url`. هنا يُستعاد
// لعمله غلافه ونسخته من مصادر حدثه بعنوانه، ثم يُحفظ على الجهاز (النسخة في الأعمال المحفوظة، والغلاف هنا)،
// فلا يتكرر البحث بعد إغلاق التطبيق، ولا بين البطاقات وصفحة العمل.
const BACKFILL_KEY = 'vantara.covers.backfill.v1';
const BACKFILL_SOURCES = 3; // مصادر الحدث المجرَّبة على الأكثر لعمل واحد
const BACKFILL_SEARCH_MS = 6000;
const BACKFILL_BUDGET_MS = 14_000;
const BACKFILL_NO_MATCH_MS = 24 * 3_600_000; // المصادر أجابت ولا عنوان مطابق: لا إعادة قبل يوم
const BACKFILL_UNREACHED_MS = 30 * 60_000; // لم يُجب أحد (شبكة أو مهلة): محاولة بعد نصف ساعة
const BACKFILL_MAX = 800;
let attempts = (() => {
  try {
    const parsed = JSON.parse(localStorage.getItem(BACKFILL_KEY) ?? '{}');
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
})();
function noteAttempt(work, retryAfterMs) {
  if (retryAfterMs == null) delete attempts[work];
  else attempts[work] = Date.now() + retryAfterMs;
  const keys = Object.keys(attempts);
  if (keys.length > BACKFILL_MAX) for (const k of keys.slice(0, keys.length - BACKFILL_MAX)) delete attempts[k];
  try {
    localStorage.setItem(BACKFILL_KEY, JSON.stringify(attempts));
  } catch {
    // تسريع لا حقيقة
  }
}
const backfilling = new Map();
const backfillQueue = queue(3);

async function installedAmong(ids) {
  try {
    const list = typeof engine.sources === 'function' ? await engine.sources() : null;
    const have = new Set((Array.isArray(list) ? list : []).map((x) => x?.id));
    // قائمة فارغة لا تُصدَّق (لم تكتمل بعد): تُجرَّب كلها
    return have.size ? ids.filter((id) => have.has(id)) : ids;
  } catch {
    return ids;
  }
}

/**
 * نسخة العمل (`{ sourceId, label, manga }`) من أول مصدر لحدثه يجيب بعنوان مطابق، أو null. طلب واحد لكل عمل،
 * ثلاثة مصادر على الأكثر بالتتابع، وميزانية زمنية واحدة. الفشل محفوظ على الجهاز بوقت إعادة المحاولة.
 */
export function backfillEdition({ work, title, sources }) {
  if (typeof work !== 'string' || !work || typeof title !== 'string' || !title.trim() || !Array.isArray(sources)) return Promise.resolve(null);
  const ids = [...new Set(sources.filter((id) => typeof id === 'string' && id))];
  if (!ids.length || !engine.isAvailable()) return Promise.resolve(null);
  if (backfilling.has(work)) return backfilling.get(work);
  if (Date.now() < (attempts[work] ?? 0)) return Promise.resolve(null);
  const wanted = normalizeTitle(title);
  const promise = backfillQueue(async () => {
    const started = Date.now();
    let answered = false;
    for (const sourceId of (await installedAmong(ids)).slice(0, BACKFILL_SOURCES)) {
      const left = BACKFILL_BUDGET_MS - (Date.now() - started);
      if (left < 500) break;
      let page = null;
      try {
        page = await Promise.race([
          engine.search(sourceId, title, 1),
          new Promise((resolve) => setTimeout(() => resolve(null), Math.min(BACKFILL_SEARCH_MS, left))),
        ]);
      } catch (error) {
        reportSource({ section: 'manga', sourceId, stage: 'cover_backfill', outcome: outcomeOf(error), reason: String(error?.message ?? error ?? '').slice(0, 80), ms: Date.now() - started });
        continue;
      }
      if (!Array.isArray(page?.mangas)) continue;
      answered = true;
      // عنوانٌ مطابق بعد التطبيع فقط: غلاف عملٍ آخر أسوأ من الحرف
      const hit = page.mangas.find((m) => m?.url && normalizeTitle(m.title) === wanted);
      if (hit) return { sourceId, label: sourceId, manga: { url: hit.url, title: hit.title ?? title, thumbnailUrl: hit.thumbnailUrl ?? null, memo: '' } };
    }
    noteAttempt(work, answered ? BACKFILL_NO_MATCH_MS : BACKFILL_UNREACHED_MS);
    return null;
  })
    .catch(() => null)
    .then((edition) => {
      if (edition) {
        noteAttempt(work, null);
        if (edition.manga.thumbnailUrl) rememberCover(work, edition.manga.thumbnailUrl);
      }
      return edition;
    })
    .finally(() => backfilling.delete(work));
  backfilling.set(work, promise);
  return promise;
}
/** الاستعلام الجاري لهذا العمل إن وُجد، وإلا null. */
export const pendingBackfill = (work) => backfilling.get(work) ?? null;
