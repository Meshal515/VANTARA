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
 *   - ستة أغلفة معًا على الأكثر: شبكة من ستين بطاقة لا تخنق المصدر.
 */

import engine from '../lib/extension-engine.js';
import { outcomeOf, reportSource } from '../lib/source-report.js';

const INDEX_KEY = 'vantara.covers.v1';
const MAX_INDEX = 3000;
const MAX_PARALLEL = 6;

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
  return out;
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

/** طابور بحد توازٍ: ستة للطلب العادي، واثنان للمحاولة الصبورة (لا تزاحم حدّ سرعة الإضافة نفسه). */
function queue(max) {
  let active = 0;
  const waiting = [];
  return (task) => new Promise((resolve, reject) => {
    const run = () => {
      active += 1;
      task()
        .then(resolve, reject)
        .finally(() => {
          active -= 1;
          waiting.shift()?.();
        });
    };
    if (active < max) run();
    else waiting.push(run);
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
export function nativeCover(url, sourceId, { patient = false, timeoutMs = 0 } = {}) {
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
  })
    .then((src) => {
      if (src) { index[url] = src; save(); }
      return src ?? null;
    })
    .catch((error) => {
      // سبب الفشل يُعدّ في تشخيص المصدر (مهلة؟ 403؟ ليست صورة؟): الغلاف الفارغ له دليل لا تخمين
      if (sourceId) reportSource({ section: 'manga', sourceId, stage: patient ? 'cover_retry' : 'cover', outcome: outcomeOf(error), reason: String(error?.message ?? error ?? '').slice(0, 80), ms: Date.now() - t0 });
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
