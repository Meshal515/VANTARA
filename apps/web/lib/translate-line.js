/**
 * خط الصفحة: طريق واحد لكل صفحة، من صورتها إلى عربيها، للقارئ وللترجمة المقدّمة معًا.
 *
 *   صورة وبصمة ← كشف وقراءة سريعان (`quickPage`) ← Luna تبث ← كل فقاعة تُعرض لحظة وصولها
 *              ← في الخلفية: `renderPage` (تحلل ما وصل عربيه وحده، ثم تبيّض وترسم) ← الصورة النهائية تحل محل الفقاعات
 *
 * مواقع المانهوا تقطع الشريط صورًا، فيقع الحد في وسط فقاعة. `quickSeam` يقرؤها موصولة من الصورتين، فتُسأل عنها Luna مرة مع
 * الصفحة السفلى، وعربيها للاثنتين. لا تنتظر الجارة إلا الفقاعة المقطوعة، ومهلة قصيرة إن كنت أمامها (`SEAM_WAIT_MS`).
 *
 * نص بكتابة لا يقرؤها الجهاز، أو شكّ فيه (`needsEyes`): مقصوصته تذهب مع سطور صفحتها في الطلب نفسه (`sheet`)، وLuna تقرؤه
 * وتترجمه معًا. السطور المقروءة قبله في الرد فلا تنتظره، والصفحة لا تكتمل بدونه.
 *
 * `analyzePage` قراءة ثانية لحالتين: صفحة تعثرت سريعتها، ورسم لم يكتمل من أول مرة.
 *
 * مجدول واحد يرى كل الصفحات وكل المراحل ويختار التالي بقاعدة واحدة (`pump`):
 *   1. النص قبل الجمال: لا مرحلة ثقيلة وصفحة تنتظر كشفها. الاستثناء: الصفحة أمامك (والتي بعدها) إن كان فيها نص فوق
 *      رسم لا تغطيه الفقاعات، فهذا لا يُقرأ بالعربي إلا بعد الرسم.
 *   2. داخل كل مرحلة: الظاهرة، ثم `LEAD` بعدها، ثم ما فاتك قريبًا، ثم بقية الفصل، ثم الفصل التالي، ثم المقدّمة.
 *   3. لكل مورد حده: الكشف على الجهاز (`quickParallel` كما يقوله الجهاز)، الشبكة، والرسم والقراءة الثانية واحد لكل منهما.
 *      أولوية نداء النموذج نفسه داخل الجهاز عند Kotlin وحده.
 *
 * مراجعة ذاتية (اختيار، `translate-settings.js`): بعد أن تكتمل الصفحة بصورتها، وحين يفرغ الخط كله والقارئ واقف، تُرسل مقصوصات ما
 * بقي أجنبيًا بلا قصد (`translate-review.js`) مرة واحدة إلى Luna، ويُضاف ما رجع فوق الصفحة. لا تؤخر شيئًا: أي عمل للقارئ يسبقها.
 * وضغطة مطوّلة (`touch`) تترجم ما تحت الإصبع أيًا كان، ولو بعد اكتمال الصفحة.
 *
 * الحفظ: الفقاعات بمواضعها وعربيها تُحفظ لحظة اكتمال رد Luna، فالعودة للصفحة تعرضها بلا جهاز ولا شبكة، وبلا دفع ثانٍ،
 * والرسم النهائي يكمل من عربيها. ومحفوظ أقدم من هذا الخط: الكامل يُعرض كما هو ولا يُسأل عنه ثانية (يُبيَّض مرة من جديد إن كان بتبييض أقدم، [wantsRedraw])، والناقص (أو ما
 * نظّف أندرويد صورته) يؤخذ عربيه بنصه، ويُسأل عن الباقي وحده.
 */

import { createHand } from './letter-hand.js';
import { readKv, writeKv } from './chapter-store.js';
import {
  CLEANER, MAX_REPAIRS, askLuna, classifyTranslationError, expectLuna, filePathFromSrc, incompleteReasonsOf, keptArabic, leftAsIs, logPage, otherPages, pageCacheKey,
  pageHashOf, pageIdentity, readPageCache, rememberPageFile, renderPlan, savedFor, settleLuna, showable, unansweredIds, wantsRedraw, wantsUpgrade, wireMeta, writePageCache,
} from './translate.js';
import { analyzePage, nativeFileSrc, quickEyes, quickEyesAvailable, quickPage, quickSeam, renderPage, stagedPathFromSrc } from './translation-native.js';
import { canAcceptTranslationRepair } from './translation-repair-admission.js';
import { recordPerf, stopwatch } from './translate-perf.js';
import { packOf, readTranslateSettings, rememberWork } from './translate-settings.js';
import { roomFor, spokenAs } from './lettering.js';
import { leftovers, recordLeft, stillForeign, thumbOf } from './translate-review.js';
import { runtimeCapacity } from './runtime-capacity.js';

export const LEAD = 6;
/**
 * الصورة المصغّرة لا تُرسل إلى Luna مع كل صفحة: النص وحده يساويها على الصفحات المرجعية (قياس المترجم، 30 ديسمبر 2026)
 * إلا حيث أخطأت القراءة نفسها. صفحة فيها منطقة أقل ثقة من هذا تُرسل بصورتها.
 */
export const DOUBTFUL = 0.8;
const QUICK_PREFIX = 'tl-quick-v1:';
const QUICK_PAGE_PREFIX = 'tl-quick-page-v1:';
const PEEKS = 8;
const LOADS = 4;
/**
 * نص الصفحات أمام القارئ: حين يقل المغطّى عن `REFILL` يُملأ إلى `AHEAD` دفعة سريعة، ثم يرتاح المعالج. أبعد من ذلك بوتيرة
 * هادئة (`PACE`)، لأن الحرارة من عمل الجهاز لا من الشبكة، وصفحة لم تصلها قد لا تُقرأ.
 */
export const AHEAD = 20;
export const REFILL = 10;
/** الصورة النهائية لصفحة تُقرأ كاملة من فقاعاتها: الظاهرة وما بعدها فقط، وحين تستقر على صفحة لا وأنت تقلّب. */
const DRAW_AHEAD = 2;
const DWELL_MS = 2_000;
/** فقاعة مقطوعة تنتظر الصورة الجارة: وأنت قربها، وفي المقدّمة. بعدها تُترجم بما معها. */
const MAX_ROUNDS = 400;
const SEAM_WAIT_MS = 3_000;
const SEAM_JOB_WAIT_MS = 30_000;
const JOIN_WAIT_MS = 1_200;
/** فشل المراجعة يُعاد مرة بعد مهلة. */
const REVIEW_AGAIN_MS = 10_000;
const REVIEW_TRIES = 2;
/**
 * وتيرة ما ليس قربك، حسب حرارة الجهاز (0 بارد، 1 دافئ: thermal 2، 2 ساخن أو ذاكرة ضيقة): `burst` صفحات متتابعة لدفعة واحدة
 * إلى Luna، ثم راحة `rest` أضعاف زمنها. null = يقف. المقدّمة طلبتها أنت، فتعمل بأقصى سرعة ما دام الجهاز باردًا؛ والساخن
 * يجرّب صفحة كل نصف دقيقة، فقراءتها هي التي تخبرنا أنه برد.
 */
const PACE = Object.freeze({
  far: [{ burst: 6, rest: 3 }, null, null],
  job: [{ burst: Infinity }, { burst: 6, rest: 1 }, { burst: 1, rest: 0, atLeast: 30_000 }],
});
/** صفحات عند Luna معًا (الدفعات والطلبات المتوازية عند translate-batch.js). */
const MAX_ASKING = 24;
const TIMEOUT = Object.freeze({ load: 60_000, quick: 30_000, ask: 150_000, analyze: 180_000, render: 180_000 });
const AS_IS = new Set(['sfx', 'credit', 'sign']);
const JOB_RANK = 1_000_000_000;
/** أسباب «ناقصة» لا يحلها رسم آخر: منطقة لا نثق بقراءتها. */
const LEFT_AS_IS = new Set(['unreadable', 'coverageUnknown']);

const quickKey = (hash) => QUICK_PREFIX + hash;
const quickPageKey = (meta) => pageCacheKey(meta)?.replace(/^tl-page-v1:/, QUICK_PAGE_PREFIX) ?? null;
const hasArabic = (hit) => typeof hit?.arabic === 'string' && Boolean(hit.arabic.trim());
export const readableRegions = (regions = []) => regions.filter((r) => (r.status ?? 'pending') === 'pending' && (r.needsEyes ? Number.isInteger(r.crop) : r.source));

/** ما يُعرض فوق الصفحة: منطقة مسطحة لها عربي، وليست مؤثرًا ولا حقوقًا (تلك تبقى أصلها). */
export const bubbleShown = (region, hit) => region.flat !== false && hasArabic(hit) && !['sfx', 'credit'].includes(hit.kind);
/** هل تُقرأ الصفحة كلها بالعربي من الفقاعات وحدها؟ */
export const bubblesReady = (regions, arabic) => readableRegions(regions).every((r) => bubbleShown(r, arabic[r.id]) || (arabic[r.id] && AS_IS.has(arabic[r.id].kind)));

const within = (promise, ms) => {
  let timer;
  return Promise.race([promise, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('timeout')), ms); })]).finally(() => clearTimeout(timer));
};
const center = (b) => [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2];
const holds = (box, [x, y]) => Array.isArray(box) && x >= box[0] && x <= box[2] && y >= box[1] && y <= box[3];

/** الصورة النهائية لا تُسقط فقاعة عُرضت: كل عربي ظهر له منطقة في الخطة (بمعرّفها أو في مكانها). */
export function lostBubbles(quick, arabic, finalRegions = []) {
  const drawn = finalRegions.filter(hasArabic);
  return (quick?.regions ?? []).filter((r) => bubbleShown(r, arabic[r.id]) &&
    !drawn.some((d) => d.id === r.id || holds(d.box, center(r.box)))).length;
}

export function createPageLine({
  engine = { quickPage, quickSeam, quickEyes, analyzePage, renderPage, get eyes() { return quickEyesAvailable(); } }, ask = askLuna, capacity = runtimeCapacity, now = () => Date.now(),
  hashOf = pageHashOf, timeouts = TIMEOUT, record = recordPerf, asking = MAX_ASKING, dwell = DWELL_MS, seamWait = SEAM_WAIT_MS, reviewDwell = DWELL_MS, reviewing = () => readTranslateSettings().review, note = recordLeft,
} = {}) {
  /** الصفحات المطلوبة بمفتاحها، والعمل ببصمة صورته: قارئ ومقدّمة على الصفحة نفسها = عمل واحد. */
  const pages = new Map();
  const works = new Map();
  /** عمل توقف في منتصفه (فشل شبكة، خروج): كشفه وما وصل من عربيه، فالإعادة تكمل ولا تبدأ. */
  const paused = new Map();
  const busy = { peek: 0, load: 0, quick: 0, ask: 0, seam: 0, text: 0, review: 0, touch: 0, patch: 0, analyze: 0, render: 0 };
  let quickParallel = 1;
  let focusKey = null;
  let focusIndex = 0;
  let movedAt = -Infinity;
  /** عدد صفحات كل فصل: أول الفصل التالي يقترب مع آخر هذا. */
  const counts = new Map();
  let filling = true;
  const paces = { far: { count: 0, until: 0 }, job: { count: 0, until: 0 } };
  let quickMs = 1_000;
  let wakeAt = Infinity;
  let waker = null;
  let ranks = new Map();
  let seq = 0;
  let pumpQueued = false;

  const distance = (page) => {
    if (page.via === 'job') return JOB_RANK + page.seq;
    const rank = (page.chapterKey === focusKey ? 0 : ranks.get(page.chapterKey) ?? 3) * 1_000_000;
    if (page.chapterKey !== focusKey) return rank + Math.max(0, page.index);
    const d = page.index - focusIndex;
    if (d >= 0 && d <= LEAD) return d;
    if (d < 0 && d >= -LEAD) return 1_000 - d;
    return d > 0 ? 10_000 + d : 100_000 - d;
  };
  /** كم صفحة قبل أن يصلها القارئ. ما تركه خلفه قريبًا يُعد قريبًا، وغيره Infinity. */
  const aheadOf = (page) => {
    if (page.via === 'job') return Infinity;
    if (page.chapterKey === focusKey || focusKey === null) { const d = page.index - focusIndex; return d >= 0 ? d : d >= -LEAD ? LEAD : Infinity; }
    return ranks.get(page.chapterKey) === 1 && counts.has(focusKey) ? Math.max(0, counts.get(focusKey) - focusIndex) + page.index : Infinity;
  };
  const nearest = (work) => { let best = Infinity; for (const p of work.subs) best = Math.min(best, aheadOf(p)); return best; };
  const orderOf = (work) => { let best = Infinity; for (const p of work.subs) best = Math.min(best, distance(p)); return best; };
  const forReader = (work) => [...work.subs].some((p) => p.via !== 'job');
  /**
   * خطوط الصفحة تثبت عند أول فقاعة تُعرض فيها، وتُحفظ معها وتذهب للرسم النهائي: طابع العمل قد يصل مع رد صفحة لاحقة، فلا
   * يتبدل خط صفحة وهي أمامك. `meta.pack` = اخترتها أنت للعمل، فتغلب المحفوظ.
   */
  const packFixed = (work) => (work.pack ??= work.meta.pack ?? packOf(work.meta.seriesRef));
  const paint = (work) => ({ hash: work.hash, pack: packFixed(work), width: work.quick.width, height: work.quick.height, regions: work.quick.regions, arabic: work.arabic, answered: Boolean(work.reply), ready: bubblesReady(work.quick.regions, work.arabic) });
  const tell = (subs, event, value) => { for (const p of [...subs]) { try { p.on[event]?.(value); } catch (error) { console.error('[translate-line]', error); } } };

  // ── الحفظ ──

  const saveQuick = (work) => {
    const { width, height } = work.quick;
    const regions = work.quick.regions.map(({ id, kind, source, box, area, lines, shape, flat, fill, ink, glyphHeight, status, style, shared, edge, needsEyes, crop, print, cover, confidence, tap }) => ({ id, ...(needsEyes ? { needsEyes, crop } : {}), ...(print ? { print } : {}), ...(cover ? { cover } : {}), ...(tap ? { tap } : {}), ...(Number.isFinite(confidence) ? { confidence } : {}), ...(shared ? { shared } : {}), ...(edge ? { edge } : {}), kind, source, box, area, shape, flat, fill, ink, glyphHeight, status, ...(lines ? { lines } : {}), ...(style ? { style } : {}) }));
    const value = { hash: work.hash, look: work.oldLook ? 0 : CLEANER, width, height, ...(work.quick.edges ? { edges: work.quick.edges } : {}), regions, reply: { engine: work.reply.engine ?? null, regions: work.reply.regions ?? [] }, ...(unsent(work).length ? { partial: true } : {}), ...(work.reviewed ? { reviewed: true } : {}), ...(work.undrawn?.length ? { undrawn: work.undrawn } : {}), pack: packFixed(work), finalTries: work.finalTries ?? 0, at: now() };
    const alias = quickPageKey(work.meta);
    return Promise.all([writeKv(quickKey(work.hash), value), ...(alias ? [writeKv(alias, { hash: work.hash, ...pageIdentity(work.meta) })] : [])]).then((keys) => keys.every((k) => typeof k === 'string'));
  };
  const readQuick = async (hash) => { const v = (await readKv(quickKey(hash)))?.value; return v?.reply && Array.isArray(v.regions) ? v : null; };
  const quickByPage = async (meta) => {
    const key = quickPageKey(meta);
    const alias = key ? (await readKv(key))?.value : null;
    return alias?.hash && !otherPages(alias, meta) ? readQuick(alias.hash) : null;
  };
  /** ما يحتاجه العرض من رد Luna لكل فقاعة: عربيها ونوعها ونبرتها (العقد 5)، ووصفة اللحظة النادرة كما هي (العقد 6). */
  const hitOf = ({ arabic = null, kind = 'speech', mood, emphasis, recipe }) => ({ arabic, kind, ...(mood ? { mood } : {}), ...(emphasis ? { emphasis } : {}), ...(recipe ? { recipe } : {}) });
  const arabicOf = (reply) => Object.fromEntries((reply?.regions ?? []).map((r) => [r.id, hitOf(r)]));
  const fromSaved = (saved, meta) => { const arabic = arabicOf(saved.reply); return { hash: saved.hash, pack: meta?.pack ?? saved.pack ?? packOf(meta?.seriesRef), width: saved.width, height: saved.height, regions: saved.regions, arabic, answered: true, ready: bubblesReady(saved.regions, arabic), saved: true }; };
  const savedFast = (saved, meta) => meta?.speed !== 'fast' && String(saved.reply.engine ?? '').endsWith(':fast');

  /** الصورة المحفوظة مرسومة بحزمة خطوط أخرى، وعربيها محفوظ: تُرسم من جديد بلا Luna. صورة بلا عربي محفوظ تبقى كما هي. */
  const repack = async (final, hash, meta) => Boolean(meta?.pack && final.image && final.pack !== meta.pack && await readQuick(hash));

  /** المحفوظ على الجهاز لهذه الصفحة بلا أي عمل جديد: `{ final }` أو `{ bubbles }` أو null. */
  async function saved(meta, src = null) {
    const byPage = await readPageCache(null, meta);
    if (showable(byPage.value) && !(await repack(byPage.value, byPage.value.sourceHash, meta))) return { final: { ...byPage.value, hash: byPage.value.sourceHash ?? null, cacheKey: byPage.cacheKey, from: 'device', saved: true } };
    const early = await quickByPage(meta);
    if (early) return { bubbles: fromSaved(early, meta), record: early };
    if (!src) return null;
    const hash = await hashOf(src);
    const found = await readPageCache(hash, meta);
    if (showable(found.value) && !(await repack(found.value, hash, meta))) return { final: { ...found.value, hash, cacheKey: found.cacheKey, from: 'device', saved: true } };
    const quick = await readQuick(hash);
    return quick ? { bubbles: fromSaved(quick, meta), record: quick } : null;
  }

  /** حزمة خطوط أخرى أو «ذكية» بعد «سريعة»: المحفوظ يُعرض، والعمل يكمل. */
  const wantsBetter = (page) => savedFast(page.early.record, page.meta);

  // ── الصفحة: المحفوظ أولًا، ثم صورتها وبصمتها، ثم تنضم إلى عمل البصمة ──

  /** المحفوظ بعنوان الصفحة وحده: بلا صورة ولا جهاز، فيُسأل عن الفصل كله من البداية. */
  async function peek(page) {
    const { meta } = page;
    // العنوان الثابت (مصدر + فصل + رقم) قبل الصورة: صفحة محفوظة تُعرض ولو لم تصل صورتها من جديد
    const early = page.again ? null : await saved(meta);
    if (early?.final && page.alive) {
      if (!page.points) tell([page], 'final', early.final);
      if (!page.points && !wantsUpgrade(early.final, meta) && !redrawn(page, early.final)) {
        logPage({ via: page.via, runId: meta.runId }, meta, early.final.hash, stopwatch(), { from: 'cache', cacheKind: 'page', cacheKey: early.final.cacheKey, textless: !early.final.translated && !(early.final.regions ?? []).length, regions: (early.final.regions ?? []).length, translated: early.final.translated, incomplete: false, engine: early.final.engine ?? null });
        return closeSaved(page, early.final, early.final.hash);
      }
    } else if (early?.bubbles && page.alive) tell([page], 'bubbles', early.bubbles);
    page.early = early;
    page.step = 'image';
  }

  async function load(page) {
    const { meta, early } = page;
    const from = now();
    const src = await within(page.load(), timeouts.load);
    const path = filePathFromSrc(src) ?? await stagedPathFromSrc(src);
    if (!page.alive) return;
    if (!path) throw Object.assign(new Error('image'), { code: 'image_fetch_failed' }); // لم تُكتب ملفًا للمحرك: تُعاد وحدها
    const hash = await hashOf(src);
    if (!page.alive) return;

    const found = await readPageCache(hash, meta);
    const local = found.value;
    let refresh = false;
    let redraw = false;
    let shownFinal = false;
    if (showable(local) && !(await repack(local, hash, meta))) {
      if (!early?.final && !page.points) tell([page], 'final', { ...local, hash, cacheKey: found.cacheKey, from: 'device', saved: true });
      if (found.kind === 'hash' && found.cacheKey) void writeKv(found.cacheKey, { ...local, sourceHash: hash, ...pageIdentity(meta) });
      // «ذكية» بعد «سريعة»: تُعاد بعد كل ما ينتظر، والمعروض يبقى حتى تنجح. غير ذلك لا يُعاد دفع صفحة كاملة
      if (!page.points && wantsUpgrade(local, meta)) refresh = true;
      else if (page.points) shownFinal = true;
      else if (redrawn(page, local)) { refresh = true; redraw = true; }
      else return closeSaved(page, local, hash);
    }
    const id = `${hash}|${meta.speed === 'fast' ? 'fast' : 'smart'}`;
    let work = works.get(id);
    if (!work) {
      work = { ...(paused.get(id) ?? { id, hash, arabic: {}, step: 'quick', finalTries: 0 }), src, path, meta, sync: page.sync, subs: new Set(), busy: false, since: page.since, readyAt: now(), clock: stopwatch(), native: {} };
      work.clock.stages.image = now() - from;
      paused.delete(id);
      if (shownFinal) Object.assign(work, { shownFinal, local });
      if (refresh) Object.assign(work, { refresh: true, local, step: 'quick', reply: null, ...(redraw ? { redraw, paid: local } : {}) });
      else if (!work.reply) {
        const record_ = await readQuick(hash);
        // «سريعة» محفوظة والمطلوب «ذكية»: المعروض يبقى كاملًا حتى تكتمل الذكية، لا تحل محله فقاعة فقاعة
        if (record_ && savedFast(record_, meta)) work.hold = true;
        else if (record_) resume(work, record_);
        // محفوظ لا تُعرض صورته: عربيه مدفوع. (سريعة ناقصة والمطلوب ذكية: لا يُؤخذ منها)
        else if (local?.regions?.length && !(meta.speed !== 'fast' && String(local.engine ?? '').endsWith(':fast'))) work.paid = local;
      }
      if (works.has(id)) work = works.get(id); // سبقتها نسخة أخرى من الصفحة أثناء قراءة المحفوظ
      else works.set(id, work);
    }
    if (!page.alive) { if (!work.subs.size) works.delete(id); return; }
    if (page.retry) work.finalTries = 0;
    work.subs.add(page);
    page.work = work;
    page.step = 'work';
    if (work.quick && !work.refresh && !work.hold && Object.keys(work.arabic).length && !work.shownFinal) tell([page], 'bubbles', paint(work));
    if (work.reply && !work.refresh && !work.shownFinal && work.step === 'render') afterText(work);
  }
  function resume(work, record_) {
    work.quick = { width: record_.width, height: record_.height, ...(record_.edges ? { edges: record_.edges } : {}), regions: record_.regions };
    work.reply = record_.reply;
    work.arabic = arabicOf(record_.reply);
    work.pack = work.meta.pack ?? record_.pack ?? null;
    work.finalTries = record_.finalTries ?? 0;
    work.reviewed = record_.reviewed === true;
    work.undrawn = record_.undrawn ?? null;
    work.oldLook = (record_.look ?? 0) < CLEANER;
    // ورقة المقصوصات لا تُحفظ: تُقص من جديد لما بقي منها
    work.step = record_.partial ? (record_.regions.some((r) => r.needsEyes) ? 'quick' : 'ask') : 'render';
    work.restored = true;
  }
  const close = (page, code = null) => { for (const point of page.points?.splice(0) ?? []) point.done({ found: false, code }); page.alive = false; if (pages.get(page.key) === page) pages.delete(page.key); };

  // ── نهاية العمل ──

  function end(work, event = null, value = null) {
    if (works.get(work.id) === work) { works.delete(work.id); settleLuna(work.hash); }
    const subs = [...work.subs];
    for (const p of subs) close(p, event === 'fail' ? value : null);
    if (event) tell(subs, event, value);
    if (event !== 'fail') owe(work, subs);
  }
  const keep = (work) => {
    if (work.refresh) return;
    paused.set(work.id, { id: work.id, hash: work.hash, quick: work.quick, arabic: work.arabic, pack: work.pack, reply: work.reply, step: work.reply && !work.noQuick && !unsent(work).length ? 'render' : work.quick && !work.noQuick ? 'ask' : 'quick', finalTries: work.finalTries, noQuick: work.noQuick, paid: work.paid, reviewed: work.reviewed, undrawn: work.undrawn });
    if (paused.size > 60) paused.delete(paused.keys().next().value);
  };
  function fail(work, code) {
    logPage({ via: viaOf(work), runId: work.meta.runId, imagePath: work.path }, work.meta, work.hash, work.clock, { from: 'error', error: code, native: work.native });
    keep(work);
    end(work, 'fail', code);
  }
  const viaOf = (work) => (work.refresh ? 'repair' : forReader(work) ? 'reader' : 'job');

  const unkept = (readable, regions = []) => { const ids = new Set(regions.filter((r) => r.kept).map((r) => r.id)); return readable.filter((r) => !ids.has(r.id)); };

  // ── يد خطّاط الموقع (letter-hand.js) ──

  const hands = new Map();
  const handKey = (meta) => `tl-hand-v1:${meta.seriesRef}|${meta.sourceId ?? ''}`;
  /** يد هذا العمل من هذا المصدر: من المحفوظ أول مرة، ثم تكبر مع كل صفحة. */
  async function handOf(meta) {
    const key = handKey(meta);
    if (!hands.has(key)) hands.set(key, within(readKv(key), 400).then((saved) => ({ hand: createHand(Array.isArray(saved?.value) ? saved.value : []), fresh: 0 }), () => ({ hand: createHand(), fresh: 0 })));
    return hands.get(key);
  }
  /** الصفحة تضيف حروفها إلى يد الخطّاط، ثم تأخذ كل فقاعة حكمه فيها. يُحفظ مع أسلوبها فلا يتبدل صوتها حين تُقرأ صفحات بعدها. */
  async function heard(work, regions) {
    if (!work.meta.seriesRef || !regions.some((r) => r.style?.heft > 0)) return regions;
    const known = await handOf(work.meta), own = regions.filter((r) => r.style && (r.status ?? 'pending') === 'pending');
    known.hand.add(own.map((r) => r.style));
    known.fresh += own.length;
    if (known.fresh >= 24) { known.fresh = 0; void writeKv(handKey(work.meta), known.hand.saved()); }
    const { kind } = known.hand;
    return regions.map((r) => (r.style ? { ...r, style: { ...r.style, odd: known.hand.odd(r.style), hand: kind } } : r));
  }

  // ── المراحل ──

  /**
   * علامة الموقع تتكرر في كل صفحة، ولا يقرؤها الجهاز: قالت Luna مرة إنها ليست كلامًا، فلا تُسأل عنها في بقية فصول المصدر.
   * الشكل وحده لا يكفي (كلمتان قصيرتان تتشابهان): بالمقاس نفسه، وفي المكان نفسه من أعلى الصفحة أو من أسفلها.
   */
  const marks = new Map();
  const markOf = (work, { box: [x1, y1, x2, y2], print }) => ({ print, x: x1, wide: x2 - x1, tall: y2 - y1, top: y1, bottom: work.quick.height - y2, page: work.quick.width });
  const bitsApart = (a, b) => { let n = 0; for (let i = 0; i < a.length; i++) for (let v = Number.parseInt(a[i], 16) ^ Number.parseInt(b[i], 16); v; v &= v - 1) n += 1; return n; };
  const sameMark = (a, b) => {
    const close = (p, q) => Math.abs(p - q) <= a.page * 0.02;
    return a.page === b.page && a.print.length === b.print.length && close(a.x, b.x) && close(a.wide, b.wide) && close(a.tall, b.tall) && (close(a.top, b.top) || close(a.bottom, b.bottom)) && bitsApart(a.print, b.print) <= 6;
  };
  function skipMarks(work) {
    const known = marks.get(work.meta.sourceId);
    if (!known || !work.quick.regions.some((r) => r.needsEyes && r.print)) return;
    work.quick = { ...work.quick, regions: work.quick.regions.map((r) => (r.needsEyes && r.print && known.some((m) => sameMark(m, markOf(work, r))) ? { ...r, status: 'skipped:mark' } : r)) };
  }
  function learnMarks(work, asked, reply) {
    const silent = new Set((reply?.regions ?? []).filter((r) => ['sign', 'credit'].includes(r.kind) && !hasArabic(r)).map((r) => r.id));
    for (const r of asked) if (r.needsEyes && r.print && silent.has(r.id)) {
      const known = marks.get(work.meta.sourceId) ?? [];
      const mark = markOf(work, r);
      if (!known.some((m) => sameMark(m, mark))) marks.set(work.meta.sourceId, [...known, mark].slice(-20));
    }
  }

  const steps = {
    async quick(work) {
      const from = now();
      expectLuna(work.hash, work.meta);
      work.clock.stages.turn ??= from - work.readyAt;
      const out = await engine.quickPage({ path: work.path, pageHash: work.hash, chapterKey: work.meta.chapterKey, pageIndex: work.meta.pageIndex, priority: orderOf(work) <= 1 ? 'high' : 'low', thumbnail: Boolean(work.needImage) });
      work.clock.stages.quick = (work.clock.stages.quick ?? 0) + (now() - from);
      quickMs += 0.2 * (now() - from - quickMs);
      if (work.quick && work.needImage && out?.thumbnail) { work.quick = { ...work.quick, thumbnail: out.thumbnail }; work.step = 'ask'; return; }
      if (!out || !Array.isArray(out.regions) || (out.pageHash && out.pageHash !== work.hash)) { work.noQuick = true; work.step = 'analyze'; return; }
      if (Number(out.perf?.quickParallel) >= 1) quickParallel = Math.min(3, Math.floor(Number(out.perf.quickParallel)));
      capacity?.observePerf?.(out.perf, 'quick');
      work.native.quick = out.perf ?? null;
      work.quick = { ...out, regions: await heard(work, out.regions) };
      rememberPageFile(work.hash, { path: work.path, chapterKey: work.meta.chapterKey, pageIndex: work.meta.pageIndex });
      if (!out.thumbnail && out.regions.some((r) => Number(r.confidence ?? 1) < DOUBTFUL)) {
        // الكشف والقراءة محفوظان على الجهاز: النداء الثاني يصغّر الصورة فقط، وتعثره لا يوقف الترجمة
        const seen = await engine.quickPage({ path: work.path, pageHash: work.hash, chapterKey: work.meta.chapterKey, pageIndex: work.meta.pageIndex, priority: 'high', thumbnail: true }).catch(() => null);
        if (seen?.thumbnail) work.quick = { ...work.quick, thumbnail: seen.thumbnail };
      }
      work.step = 'ask';
    },

    async ask(work) {
      skipMarks(work);
      const { quick } = work;
      // المقروءة أولًا في الطلب، فتصل فقاعاتها قبل ما تقرؤه Luna من مقصوصته
      const readable = sendable(work).sort((a, b) => Boolean(a.needsEyes) - Boolean(b.needsEyes));
      if (!readable.length) return;
      // ما دُفع قبل هذا الخط يُعرض الآن، ولا يُسأل عنه
      const kept = work.redraw ? savedFor(readable, work.paid.regions) : work.paid ? keptArabic(readable, work.paid.regions) : [];
      if (kept.length && !work.hold && !work.refresh) { work.arabic = { ...work.arabic, ...arabicOf({ regions: kept }) }; work.firstAt ??= now(); tell(work.subs, 'bubbles', paint(work)); }
      const rest = unkept(readable, kept);
      // تبييض من جديد لما دُفع ثمنه: نص لا يعرفه المحفوظ لا يُسأل عنه، والمعروض يبقى
      if (work.redraw && rest.length) {
        const left = { ...work.local, cleaner: CLEANER };
        await writePageCache(work.hash, work.meta, left).written;
        const subs = [...work.subs];
        end(work);
        for (const p of subs) closeSaved(p, left, work.hash); // ومراجعته الصامتة كما كانت
        return;
      }
      const from = now();
      const at = orderOf(work);
      settleLuna(work.hash);
      let over = false;
      const res = !rest.length ? { status: 200, body: { engine: work.paid.engine ?? null, cached: true, regions: [] } } : await ask(work.sync, bodyOf(work, quick, rest), {
        interactive: at <= 1, soon: nearest(work) <= LEAD, background: paceOf(work) !== null,
        onRegion: (hit) => {
          if (over || !hit?.id) return;
          work.arabic = { ...work.arabic, [hit.id]: hitOf(hit) };
          share(work);
          if (work.refresh || work.hold) return;
          if (hasArabic(hit)) work.firstAt ??= now();
          // الرد النهائي يتأخر بعد آخر فقاعة (نظرة المحرّر): الصفحة تُقرأ من الآن
          if (bubblesReady(work.quick.regions, work.arabic)) work.readAt ??= now();
          tell(work.subs, 'bubbles', paint(work));
        },
      });
      over = true;
      work.clock.stages.luna = (work.clock.stages.luna ?? 0) + (now() - from);
      if (res.lunaPerf) work.native.luna = res.lunaPerf;
      if (res.status !== 200) {
        const code = res.body?.error ?? `http_${res.status}`;
        // خادم لا يترجم نصًا بلا صورته: مرة واحدة بالصورة (الكشف محفوظ على الجهاز فلا يُعاد)
        if (['need_image', 'bad_image'].includes(code) && !quick.thumbnail && !work.needImage) { work.needImage = true; work.step = 'quick'; return; }
        throw Object.assign(new Error(code), { code });
      }
      for (const r of readable) (work.sent ??= new Set()).add(r.id);
      if (readable.some((r) => r.needsEyes)) {
        learnMarks(work, readable, res.body);
        // ما قرأته Luna هو نص المنطقة من الآن: به تُعرف لو عادت بمعرّف آخر
        const seen = new Map((res.body.regions ?? []).map((r) => [r.id, r.source]));
        work.quick = { ...work.quick, regions: work.quick.regions.map((r) => (r.needsEyes && seen.has(r.id) ? { ...r, source: seen.get(r.id) ?? '', needsEyes: false } : r)) };
      }
      answered(work, { ...res.body, regions: [...kept, ...(res.body.regions ?? [])] });
      share(work);
      rememberWork(work.meta.seriesRef, res.body?.work);
      work.allAt = now();
      if (Object.values(work.arabic).some(hasArabic)) work.firstAt ??= work.allAt;
      const stored = work.refresh || await saveQuick(work);
      if (!work.refresh) tell(work.subs, 'bubbles', paint(work));
      work.storageFailed = !stored;
    },

    /** لم يبق ما يُسأل عنه: النص اكتمل. */
    async text(work) {
      work.texted = true;
      const { regions } = work.quick;
      const readable = readableRegions(regions);
      if (!readable.length) {
        // نقاط أو أرقام وحدها (`skipped:no_text`): صفحة بلا ما يُترجم. كل النص غير مقروء في السريعة: القراءة الثانية تحكم
        if (regions.every((r) => ['skipped:no_text', 'skipped:mark'].includes(r.status))) return done(work, { image: null, regions: [], translated: 0, engine: 'device', incomplete: false, textless: true, native: work.native });
        work.noQuick = true;
        work.step = 'analyze';
        return;
      }
      if (!work.refresh) {
        record({ at: now(), from: 'quick', via: viaOf(work), runId: work.meta.runId ?? null, chapterKey: work.meta.chapterKey ?? null, pageIndex: work.meta.pageIndex ?? null, hash: work.hash,
          regions: readable.length, bubbles: readable.filter((r) => bubbleShown(r, work.arabic[r.id])).length, waitForFinal: readable.filter((r) => r.flat === false).length,
          firstBubbleMs: (work.firstAt ?? now()) - work.since, allBubblesMs: (work.readAt ?? work.allAt ?? now()) - work.since, firstAt: work.firstAt ?? null, stages: { ...work.clock.stages }, native: work.native });
      }
      afterText(work);
    },

    /** ما تحت إصبع القارئ: طلبه صراحة، فيُترجم أيًا كان، مؤثرًا أو لافتة، ولو لم يكشفه الجهاز. */
    async touch(work) {
      const points = [...work.subs].flatMap((p) => p.points?.splice(0) ?? []);
      const fixed = [];
      for (const point of points) {
        try {
          // الإصبع بكسور من الصفحة: الجهاز قد يقرؤها بمقاس غير مقاس الصورة المعروضة
          const at = [Math.floor(point.at[0] * work.quick.width), Math.floor(point.at[1] * work.quick.height)];
          const out = point.eyes ?? await engine.quickEyes({ path: work.path, pageHash: work.hash, at, chapterKey: work.meta.chapterKey, pageIndex: work.meta.pageIndex, priority: 'high' });
          const [found] = out?.regions ?? [];
          const old = found && work.arabic[found.id];
          if (!found) point.done({ found: false });
          else if (hasArabic(old) && !stillForeign(old.arabic)) point.done({ found: true, known: true, arabic: old.arabic });
          else {
            const known = work.quick.regions.find((r) => r.id === found.id);
            const res = await ask(work.sync, bodyOf(work, { ...work.quick, sheet: out.sheet }, [{ ...found, needsEyes: true }], 'touch'), { interactive: true });
            const hit = res.status === 200 ? (res.body.regions ?? []).find((r) => r.id === found.id) : null;
            if (!hasArabic(hit) || stillForeign(hit.arabic)) { point.done({ found: false, code: res.status === 200 ? null : res.body?.error ?? `http_${res.status}` }); continue; }
            const why = known ? leftovers([known], work.reply)[0]?.why ?? 'chosen' : 'undetected';
            // مؤثر أو حقوق لا يُكتب عربيه في الطبقة: هنا طُلب، فيُكتب
            const voiced = { ...hit, kind: ['sfx', 'credit'].includes(hit.kind) ? 'speech' : hit.kind };
            put(work, { ...known, ...found, source: hit.source ?? '', needsEyes: false, status: 'pending', tap: at });
            (work.sent ??= new Set()).add(found.id);
            answered(work, { ...(work.reply ? {} : { engine: res.body.engine ?? null }), regions: [voiced] });
            fixed.push(found.id);
            void write(work, [{ region: found, why, outcome: 'touch', source: hit.source ?? '', arabic: hit.arabic }]);
            point.done({ found: true, flat: found.flat !== false, arabic: hit.arabic });
          }
        } catch (error) { point.done({ found: false, code: error?.code ?? classifyTranslationError(error) }); }
      }
      if (fixed.length) {
        Object.assign(work, { shownFinal: false, hidden: true, finalTries: 0 });
        if (work.step !== 'ask') work.step = work.texted || work.restored ? 'render' : 'ask';
        await saveQuick(work);
        tell(work.subs, 'bubbles', { ...paint(work), touched: fixed });
      } else if (work.shownFinal) end(work);
    },

    async analyze(work) {
      const { meta } = work;
      work.analysis = await work.clock.time('analyze', () => engine.analyzePage({ path: work.path, priority: orderOf(work) === 0 ? 'high' : 'low', chapterKey: meta.chapterKey, pageIndex: meta.pageIndex }));
      capacity?.observePerf?.(work.analysis?.perf, 'analyze');
      work.native.analyze = work.analysis?.perf ?? null;
      const regions = work.analysis?.regions ?? [];
      const readable = readableRegions(regions);
      const unknown = Number(work.analysis?.coverageUnknown ?? work.analysis?.perf?.counts?.coverageUnknown ?? 0);
      if (!readable.length) {
        const textless = !regions.length && unknown === 0;
        // القراءتان لم تفهما ما فيها (خط مرسوم، خربشة): محاولة ثالثة تعطي النتيجة نفسها، فتبقى بأصلها ولا يُطلب منك «أعد»
        return done(work, { image: null, regions, translated: 0, engine: 'device', incomplete: false, textless, unread: textless ? 0 : Math.max(1, regions.length), native: work.native });
      }
      // ما رأته القراءة الثانية ولم تره السريعة (أو صفحة بلا سريعة): يُسأل عنه، والخادم يسأل Luna عن الناقص وحده
      work.step = work.reply && !unansweredIds(readable, work.reply).length ? 'render' : 'patch';
    },

    async patch(work) {
      // ما أُخذ من محفوظ أقدم لا يعرفه الخادم: لا يدخل السؤال فلا يُدفع
      const all = readableRegions(work.analysis.regions);
      if (!work.reply && work.paid) {
        const kept = keptArabic(all, work.paid.regions);
        if (kept.length) work.reply = { engine: work.paid.engine ?? null, cached: true, regions: kept };
      }
      const readable = unkept(all, work.reply?.regions);
      if (!readable.length) { work.step = 'render'; return; }
      const from = now();
      settleLuna(work.hash);
      const res = await ask(work.sync, bodyOf(work, work.analysis, readable), { interactive: orderOf(work) === 0, background: orderOf(work) >= JOB_RANK });
      work.clock.stages.lunaPatch = now() - from;
      if (res.status === 200) {
        const known = new Map((work.reply?.regions ?? []).map((r) => [r.id, r]));
        for (const r of res.body?.regions ?? []) known.set(r.id, r);
        work.reply = { ...res.body, regions: [...known.values()] };
      } else if (!work.reply) {
        const code = res.body?.error ?? `http_${res.status}`;
        throw Object.assign(new Error(code), { code });
      }
      work.step = 'render';
    },

    async render(work) {
      const { meta, reply } = work;
      const analysis = work.analysis ?? work.quick;
      const { regions } = analysis;
      // منطقة ضغطها القارئ في جلسة سابقة لا يعرفها الجهاز: يُدل عليها ثانية قبل الرسم
      if (work.restored) for (const r of regions) if (r.tap && hasArabic(work.arabic[r.id])) await engine.quickEyes?.({ path: work.path, pageHash: work.hash, at: r.tap, chapterKey: meta.chapterKey, pageIndex: meta.pageIndex, priority: 'high' }).catch(() => null);
      // أسلوب كل فقاعة كما رُسمت في الطبقة، فالصورة النهائية بالحجم والأسطر نفسها ولا يقفز النص عند التبديل (العقد 5)
      // طبقة قيست بمقياس أقدم: الجهاز يقيسها من جديد وهو يرسم
      const styles = new Map((work.oldLook ? [] : [...regions, ...(work.quick?.regions ?? [])]).filter((r) => r.style).map((r) => [r.id, r.style]));
      // والصوت نفسه الذي عُرض: يُحسب من الأسلوب المحفوظ نفسه
      const plan = renderPlan(analysis, reply).map((r) => (styles.has(r.id) ? { ...r, style: styles.get(r.id), ...spokenAs({ style: styles.get(r.id) }, r) } : r));
      // ما سكتت عنه Luna لا يعيد قراءة الصفحة على الجهاز ولا يحبس صورتها: تُرسم بما وصل، وما بقي للمراجعة أو لضغطة القارئ
      const about = { coverageUnknown: Number(analysis.coverageUnknown ?? 0), regions, unanswered: plan.length && engine.eyes && work.quick && !work.noQuick ? 0 : unansweredIds(readableRegions(regions), reply).length };
      const base = { engine: reply.engine ?? 'device', cached: Boolean(reply.cached), native: work.native, image: null, translated: 0, regions };
      // كل ما في الصفحة مؤثرات وحقوق: تبقى صورتها الأصلية
      if (!plan.length) { const reasons = incompleteReasonsOf(about); return done(work, { ...base, incomplete: Boolean(reasons), incompleteReasons: reasons }); }
      const drawn = await work.clock.time('render', () => engine.renderPage({ path: work.path, regions: plan, leave: leftAsIs(reply), priority: orderOf(work) === 0 && !work.idle ? 'high' : 'low', chapterKey: meta.chapterKey, pageIndex: meta.pageIndex, pack: packFixed(work) }));
      capacity?.observePerf?.(drawn.perf, 'render');
      work.native.render = drawn.perf ?? null;
      const failed = drawn.failed ?? [];
      // ما قال الجهاز إنه رسم لا كلام (وجه، زخرفة) يبقى كما رُسم: ليس نقصًا تُعاد له الصفحة، ولا عربيّ له
      const drawing = new Set(failed.filter((f) => f.status === 'skipped:not_text').map((f) => f.id));
      const meant = drawing.size ? plan.filter((p) => !drawing.has(p.id)) : plan;
      if (failed.length) work.native.failed = failed;
      void write(work, failed.flatMap((f) => { const region = regions.find((r) => r.id === f.id); return region && hasArabic(work.arabic[f.id]) ? [{ region, why: 'draw', outcome: 'left', source: region.source, arabic: work.arabic[f.id].arabic }] : []; }));
      // المرسوم فعلًا كما يقوله الجهاز: عربي لم يدخل أو لم يظهر يبقى أصله، وصفحة لم يُرسم فيها شيء تبقى صورتها لا نسخة مبيّضة
      const count = Number.isFinite(drawn.translated) ? drawn.translated : plan.length - failed.length;
      const shown = plan.filter((p) => !failed.some((f) => f.id === p.id));
      const lost = work.quick && !work.noQuick ? lostBubbles(drawing.size ? { ...work.quick, regions: work.quick.regions.filter((r) => !drawing.has(r.id)) } : work.quick, work.arabic, regions.map((r) => ({ ...r, ...(shown.find((p) => p.id === r.id) ?? { arabic: null }) }))) : 0;
      const reasons = incompleteReasonsOf({ ...about, drawn: count, planned: meant.length, renderCounts: drawn.perf?.counts });
      const why = lost && count >= meant.length ? { ...reasons, lostBubbles: lost } : reasons;
      return done(work, { ...base, image: count ? nativeFileSrc(drawn.path) : null, translated: count, incomplete: Boolean(why), incompleteReasons: why, regions: regions.map((r) => ({ ...r, ...(meant.find((p) => p.id === r.id) ?? {}) })) });
    },
  };

  /** رد يُضم إلى ما قبله: الفقاعة المقطوعة يصل عربيها بعد بقية صفحتها. */
  function answered(work, reply) {
    const known = new Map((work.reply?.regions ?? []).map((r) => [r.id, r]));
    for (const r of reply.regions ?? []) known.set(r.id, r);
    work.reply = { ...work.reply, ...reply, regions: [...known.values()] };
    work.arabic = { ...work.arabic, ...arabicOf(work.reply) };
  }

  // ── المراجعة والضغطة ──

  const put = (work, region) => { for (const from of ['quick', 'analysis']) if (work[from]) { const { regions } = work[from]; work[from] = { ...work[from], regions: regions.some((r) => r.id === region.id) ? regions.map((r) => (r.id === region.id ? region : r)) : [...regions, region] }; } };
  /** صفحات اكتملت وبقي فيها ما يُراجع: مفتاح الصفحة ← { page, work? , final?, hash?, at, tries }. لا شيء منها يعمل قبل أن يفرغ الخط. */
  const debts = new Map();
  /** الصفحة التي تُراجع الآن. */
  let looking = null;
  const mayReview = () => Boolean(engine.eyes) && reviewing();
  const left = (work) => !work.reviewed && leftovers(work.quick.regions, work.reply).length > 0;
  function owe(work, subs) {
    if (work.idle || work.refresh || work.noQuick || !work.quick || !work.reply || !mayReview() || !(work.undrawn?.length || left(work))) return;
    for (const page of subs) if (page.via !== 'job' && !page.gone) { debts.set(page.key, { page, work, at: 0, tries: 0 }); schedule(); return; }
  }
  /** صورتها محفوظة ومعروضة: هل بقي فيها شيء؟ يُعرف حين يفرغ الخط، لا الآن. */
  const owesReview = (final) => !final.reviewed && (final.regions ?? []).some((r) => !hasArabic(r)) && mayReview();
  /** تبييض من جديد لمن يقرؤها الآن. صفحة تنتظر مراجعتها الصامتة ترسمها المراجعة بنفسها. */
  const redrawn = (page, final) => page.via !== 'job' && wantsRedraw(final) && !owesReview(final);
  function closeSaved(page, final, hash) {
    close(page);
    if (page.via !== 'job' && hash && owesReview(final)) { debts.set(page.key, { page, final, hash, at: 0, tries: 0 }); schedule(); }
  }
  /** لا عمل جارٍ، ولا صفحة قريبة تنتظر، والقارئ واقف. */
  function idle() {
    if (heat() > 1 || Object.entries(busy).some(([k, n]) => k !== 'review' && n)) return false;
    if ([...pages.values()].some((p) => p.step !== 'work' && aheadOf(p) <= (p.early?.bubbles?.ready ? DRAW_AHEAD : AHEAD))) return false;
    if ([...works.values()].some((w) => w.subs.size && nearest(w) <= (w.step === 'render' ? DRAW_AHEAD : AHEAD))) return false;
    if (now() - movedAt >= reviewDwell) return true;
    wake(movedAt + reviewDwell);
    return false;
  }
  /** إعادة رسم صورة أُضيف إليها، والمضاف ظاهر فوقها: جمال فقط، فتنتظر أن يُقرأ الفصل كله. ما لا تكتبه الطبقة لا ينتظر. */
  const mayDraw = ({ work }) => !work?.reviewed || work.quick.regions.some((r) => r.flat === false && work.undrawn?.includes(r.id)) ||
    (![...pages.values()].some((p) => p.step !== 'work' && !p.early?.bubbles?.ready) && ![...works.values()].some((w) => ['quick', 'ask', 'text'].includes(w.step)));
  function review() {
    if (!mayReview()) return debts.clear();
    if (busy.review || !idle()) return;
    // ما وصله القارئ وحده، والأقرب إليه أولًا
    const reached = [...debts.values()].filter(({ page }) => page.chapterKey === focusKey && page.index <= focusIndex + DRAW_AHEAD).filter(mayDraw);
    const debt = best(reached.filter((d) => d.at <= now()), ({ page }) => Math.abs(page.index - focusIndex));
    if (!debt) { if (reached.length) wake(Math.min(...reached.map((d) => d.at))); return; }
    const { key, meta } = debt.page;
    busy.review = 1;
    looking = key;
    const settle = () => { if (debts.get(key) === debt) debts.delete(key); };
    const standing = () => debts.get(key) === debt && mayReview() && idle();
    within(look(debt, standing), timeouts.ask).then((over) => { if (over) settle(); }, (error) => {
      record({ at: now(), from: 'draw', step: 'review', error: String(error?.code ?? error?.message ?? 'unknown').slice(0, 80), via: 'reader', runId: meta.runId ?? null, chapterKey: meta.chapterKey ?? null, pageIndex: meta.pageIndex ?? null });
      debt.at = now() + REVIEW_AGAIN_MS;
      if (++debt.tries >= REVIEW_TRIES) settle();
    }).finally(() => { busy.review = 0; looking = null; schedule(); });
  }
  /** خطوة واحدة لصفحة: قراءة ما بقي فيها، ثم (حين يفرغ الخط ثانية) رسمها. `standing()` كاذبة = بدأ عمل للقارئ فتتنحى. يرجع true: انتهت. */
  async function look(debt, standing) {
    const { page } = debt;
    if (!debt.work) {
      const record_ = await readQuick(debt.hash);
      if (!record_ || !(record_.undrawn?.length || left({ quick: record_, reply: record_.reply, reviewed: record_.reviewed }))) return true;
      const src = await within(page.load(), timeouts.load);
      const path = filePathFromSrc(src) ?? await stagedPathFromSrc(src);
      if (!path) return true;
      debt.work = { id: `review|${debt.hash}`, hash: debt.hash, src, path, meta: page.meta, sync: page.sync, subs: new Set([page]), since: now(), readyAt: now(), clock: stopwatch(), native: {}, local: debt.final };
      resume(debt.work, record_);
      // أُضيف في زيارة سابقة ولم تُرسم صورته بعد: يظهر الآن
      if (debt.work.undrawn?.length) tell([page], 'bubbles', { ...paint(debt.work), touched: debt.work.undrawn });
      if (!standing()) return false;
    }
    const { work } = debt;
    work.idle = true;
    if (!work.reviewed) {
      const items = leftovers(work.quick.regions, work.reply);
      debt.eyes ??= await engine.quickEyes({ path: work.path, pageHash: work.hash, ids: items.map((x) => x.region.id), chapterKey: work.meta.chapterKey, pageIndex: work.meta.pageIndex, priority: 'low' });
      if (!standing()) return false;
      await reread(work, items, debt.eyes);
      if (!work.undrawn?.length && showable(work.local)) { await writePageCache(work.hash, work.meta, { ...work.local, reviewed: true }).written; return true; }
      return false;
    }
    // صورتها فيها عربي من قراءة ثانية على الجهاز لا تعرفه السريعة: لا تُرسم من دونه، والمضاف يبقى فوقها
    const ids = new Set((work.analysis ?? work.quick).regions.map((r) => r.id));
    if ((work.local?.regions ?? []).some((r) => hasArabic(r) && !ids.has(r.id))) return true;
    work.finalTries = MAX_REPAIRS;
    await steps.render(work);
    return true;
  }
  async function reread(work, items, eyes) {
    const crops = (eyes?.regions ?? []).filter((r) => Number.isInteger(r.crop)).map((r) => ({ ...r, needsEyes: true }));
    const res = !crops.length ? { status: 200, body: { regions: [] } } : await ask(work.sync, bodyOf(work, { ...work.quick, sheet: eyes.sheet }, crops, 'review'), { soon: true });
    if (res.status !== 200) throw Object.assign(new Error('review'), { code: res.body?.error ?? `http_${res.status}` });
    work.reviewed = true;
    const hits = new Map((res.body.regions ?? []).map((r) => [r.id, r]));
    const seen = new Map(crops.map((r) => [r.id, r]));
    const notes = [];
    const fixed = [];
    for (const { region, why } of items) {
      const hit = hits.get(region.id);
      const good = hasArabic(hit) && !stillForeign(hit.arabic);
      const by = !good && hit && AS_IS.has(hit.kind) && !hasArabic(hit);
      const source = hit?.source || region.source || '';
      if (good) { put(work, { ...region, ...seen.get(region.id), source, needsEyes: false, status: 'pending' }); answered(work, { regions: [{ ...hit, source }] }); fixed.push(region.id); }
      // تركتها Luna بقصد بعد أن رأتها: ليست نقصًا، ولا سطر لها
      else if (by) { put(work, { ...region, status: 'skipped:by_choice' }); answered(work, { regions: [{ ...hit, source }] }); }
      // لا جواب: تبقى بأصلها ولا تحبس صورة الصفحة. وما كان له عربي ناقص يبقى عربيه
      else if (!hasArabic(work.arabic[region.id])) put(work, { ...region, status: 'skipped:left' });
      if (!by) notes.push({ region, why, outcome: good ? 'review' : 'left', source, ...(good ? { arabic: hit.arabic } : {}) });
    }
    void write(work, notes);
    work.undrawn = [...(work.undrawn ?? []), ...fixed];
    await saveQuick(work);
    if (fixed.length) tell(work.subs, 'bubbles', { ...paint(work), touched: work.undrawn });
  }
  /** سطر لكل منطقة في سجل الجهاز، ومعه مقصوصة صغيرة. لا يخرج منه شيء إلا مع «انسخ التقرير». */
  async function write(work, notes) {
    if (!notes.length) return;
    const { chapterKey, chapterNumber = null, pageIndex } = work.meta;
    note(await Promise.all(notes.map(async ({ region, ...rest }) => ({ id: region.id, at: now(), chapterKey, chapterNumber, pageIndex, ...rest, crop: await thumbOf(work.src, region.box) }))));
  }

  // ── حد صورتين يقطع فقاعة ──

  /** `${الفصل}#${الصفحة العليا}` ← { state: running | done | off, shared, above, below }. `off`: لم تصل الجارة، فكل صفحة بما معها. */
  const seams = new Map();
  const SIDES = [['top', -1], ['bottom', 1]];
  const placeOf = (work) => [...work.subs][0];
  const seamKey = (page, by) => `${page.chapterKey}#${by < 0 ? page.index - 1 : page.index}`;
  /** كل صفحة بمكانها، تُبنى مع كل دورة. */
  let places = new Map();
  const neighbour = (page, by) => places.get(`${page.chapterKey}#${page.index + by}`) ?? null;
  /** ok: لا شيء يُنتظر على هذا الطرف. ready: الصورتان قُرئتا وبينهما فقاعة. wait: لم تُقرأ الجارة أو يُقرأ الحد الآن. */
  function sideOf(work, [side, by]) {
    const page = placeOf(work);
    if (!page || !engine.quickSeam || work.noQuick) return 'ok';
    const seam = seams.get(seamKey(page, by));
    if (seam) return seam.state === 'running' ? 'wait' : 'ok';
    const next = neighbour(page, by);
    if (!next) return 'ok';
    const cut = Boolean(work.quick?.edges?.[side]);
    if (next.work?.quick && !next.work.noQuick) return cut || next.work.quick.edges?.[side === 'top' ? 'bottom' : 'top'] ? 'ready' : 'ok';
    return cut && !next.work?.noQuick ? 'wait' : 'ok';
  }
  const waits = (work) => SIDES.filter((s) => sideOf(work, s) !== 'ok');
  const settledIds = (work) => new Set([...(work.reply?.regions ?? []).map((r) => r.id), ...(work.sent ?? [])]);
  function unsent(work) { const known = settledIds(work); return readableRegions(work.quick?.regions).filter((r) => !known.has(r.id)); }
  /** عربيها يأتي من الصفحة السفلى ما دامت في الخط ولم يصل ردها. */
  const fromBelow = (work, id) => { const page = placeOf(work); const seam = page && seams.get(seamKey(page, 1)); return Boolean(seam?.shared?.includes(id) && works.get(seam.below?.id) === seam.below && !settledIds(seam.below).has(id)); };
  function sendable(work) {
    const held = new Set(waits(work).map(([side]) => side));
    return unsent(work).filter((r) => !held.has(r.edge) && !fromBelow(work, r.id));
  }
  /** عربي الفقاعة العابرة يُنسخ للصفحة العليا لحظة وصوله للسفلى. */
  function share(work) {
    const page = placeOf(work);
    const seam = page && seams.get(seamKey(page, -1));
    const above = seam?.shared?.length ? seam.above : null;
    if (!above || works.get(above.id) !== above) return;
    const hits = seam.shared.filter((id) => work.arabic[id] && work.arabic[id] !== above.arabic[id]);
    if (!hits.length) return;
    above.arabic = { ...above.arabic, ...Object.fromEntries(hits.map((id) => [id, work.arabic[id]])) };
    const final = (work.reply?.regions ?? []).filter((r) => seam.shared.includes(r.id));
    if (final.length) { answered(above, { engine: work.reply.engine ?? null, regions: final }); if (!above.refresh) void saveQuick(above); }
    if (!above.refresh && !above.hold) tell(above.subs, 'bubbles', paint(above));
  }
  function joinSeams() {
    for (const work of works.values()) {
      if (busy.seam || !work.quick || !work.subs.size || !['ask', 'render'].includes(work.step) || sideOf(work, SIDES[0]) !== 'ready') continue;
      const below = work;
      const page = placeOf(below);
      const above = neighbour(page, -1).work;
      if (above.busy && above.step === 'render') continue;
      const key = seamKey(page, -1);
      const seam = { state: 'running', shared: [], above, below };
      seams.set(key, seam);
      if (seams.size > 400) seams.delete(seams.keys().next().value);
      busy.seam += 1;
      void within(Promise.resolve().then(() => engine.quickSeam({ above: { path: above.path, pageHash: above.hash }, below: { path: below.path, pageHash: below.hash }, apart: Boolean(page.apart?.()), chapterKey: page.chapterKey, pageIndex: page.index, priority: orderOf(below) <= 1 ? 'high' : 'low' })), timeouts.quick)
        .then((out) => {
          if (!out?.changed) return;
          seam.shared = out.shared ?? [];
          above.quick = { ...above.quick, ...out.above };
          below.quick = { ...below.quick, ...out.below };
          // نصف الجملة الذي سبق عرضه وحده لا يبقى تحت الجملة الكاملة
          for (const w of [above, below]) {
            const ids = new Set(w.quick.regions.map((r) => r.id));
            w.arabic = Object.fromEntries(Object.entries(w.arabic).filter(([id]) => ids.has(id)));
            // من محفوظ: عربيها مدفوع ولو تبدّل معرّفها مع القراءة الجديدة
            const paid = keptArabic(unsent(w), w.reply?.regions);
            if (paid.length) answered(w, { regions: paid });
            if (w.step === 'render' && unsent(w).length) w.step = 'ask';
          }
        }).catch(() => {})
        .finally(() => { seam.state = 'done'; busy.seam -= 1; schedule(); });
    }
  }
  /** الجارة لم تصل في مهلتها وأنت تنتظر: كل صفحة تُترجم بما معها، ولا يُقرأ الحد بعدها. */
  function giveUp(work) {
    const limit = nearest(work) <= LEAD ? seamWait : forReader(work) ? null : SEAM_JOB_WAIT_MS;
    if (limit === null) return;
    work.heldAt ??= now();
    if (now() - work.heldAt < limit) return void wake(work.heldAt + limit);
    // لا دورة جديدة إلا إن تغيّر شيء. ما ينتظر حدًا يُقرأ الآن أو ردًّا في الطريق (وكلاهما بمهلته) يوقظه وصوله هو: كانت الدورة تُعاد في
    // اللحظة نفسها والسبب باقٍ، بلا نهاية، فيتجمّد التطبيق كله وأنت تقرأ (بلاغ المالك، 31 ديسمبر 2026)
    let freed = false;
    for (const [, by] of waits(work)) { const key = seamKey(placeOf(work), by); if (!seams.has(key)) { seams.set(key, { state: 'off' }); freed = true; } }
    if (freed) schedule();
  }

  /** كم حرفًا تتسع له الفقاعة بحجم مريح: يصوغ المترجم عليه، فلا يصغر الخط ليدخل الكلام. */
  const roomOf = (work, region, width) => { const room = roomFor(region, { pageWidth: width, pack: work.pack ?? work.meta.pack ?? packOf(work.meta.seriesRef) }); return room ? { room } : {}; };
  /** `reread`: مقصوصة لما سبق أن رُدّ عليه. لا يكفيها المحفوظ، و`touch` طلبها القارئ بيده فتُترجم أيًا كانت. */
  const bodyOf = (work, from, readable, reread = null) => ({
    ...wireMeta(work.meta), pageHash: work.hash,
    image: { mediaType: 'image/jpeg', data: from.thumbnail ?? '', width: from.width, height: from.height },
    ...(readable.some((r) => r.needsEyes) && from.sheet ? { sheet: from.sheet } : {}),
    ...(reread ? { beside: (work.reply?.regions ?? []).filter((r) => r.source && !readable.some((x) => x.id === r.id)).map(({ id, source }) => ({ id, source })) } : {}),
    regions: readable.map((r) => ({ id: r.id, ...(reread ? { reread } : {}), source: r.source, kind: r.kind, box: r.box, ...roomOf(work, r, from.width), ...(r.needsEyes ? { source: '', crop: r.crop, ...(r.print ? { print: r.print } : {}) } : {}), ...(Number.isFinite(r.confidence) ? { confidence: r.confidence } : {}) })),
  });

  /** النص اكتمل. للمقدّمة هذا يكفي إن كانت الفقاعات تغطي كل النص: الرسم النهائي حين تُفتح الصفحة، لا بطارية لما قد لا يُقرأ. */
  function afterText(work) {
    // أول رسم من السريعة مباشرة. رسم سبق ولم يكتمل: التحليل الكامل يرى ما فاتها
    work.step = work.finalTries ? 'analyze' : 'render';
    if (work.storageFailed && !forReader(work)) return end(work, 'fail', 'storage_failed');
    if (work.finalTries >= MAX_REPAIRS || (!forReader(work) && !work.refresh && bubblesReady(work.quick.regions, work.arabic))) {
      end(work, 'text', paint(work));
    }
  }

  async function done(work, drawn) {
    const { meta, hash } = work;
    // كل ما وصل عربيه رُسم، وما بقي لم يستطع الجهاز قراءته: يبقى أصله بقصد، ولا يحجب صورة الصفحة كلها
    const leftOnly = drawn.incomplete && drawn.image && Object.keys(drawn.incompleteReasons ?? { none: 1 }).every((k) => LEFT_AS_IS.has(k));
    const result = leftOnly ? { ...drawn, incomplete: false } : drawn;
    if (work.refresh && !canAcceptTranslationRepair(work.local, result)) {
      await writePageCache(hash, meta, { ...work.local, tries: (Number(work.local.tries) || 0) + 1, ...(work.redraw ? { cleaner: CLEANER } : {}) }).written;
      logPage({ via: 'repair', runId: meta.runId, imagePath: work.path }, meta, hash, work.clock, { from: 'repair', accepted: false, error: null, incomplete: Boolean(result.incomplete), translated: result.translated ?? 0, regions: (result.regions ?? []).length, native: result.native });
      return end(work);
    }
    const log = { textless: Boolean(result.textless), regions: (result.regions ?? []).length, translated: result.incomplete ? 0 : result.translated, incomplete: Boolean(result.incomplete), incompleteReasons: result.incompleteReasons ?? null, engine: result.engine ?? null, ...(result.unread ? { unread: result.unread } : {}), native: result.native };
    const deps = { via: viaOf(work), runId: meta.runId, imagePath: work.path };
    if (result.incomplete) {
      // لا تُنشر صورة فيها إنجليزي باقٍ: الفقاعات تبقى، والرسم يُعاد مرات معدودة بعد كل ما ينتظر
      work.finalTries = (work.finalTries ?? 0) + 1;
      logPage(deps, meta, hash, work.clock, { from: 'model', ...log, candidateTranslated: result.translated ?? 0 });
      if (work.reply && !work.noQuick) await saveQuick(work);
      if (work.finalTries < MAX_REPAIRS && forReader(work)) { work.step = 'analyze'; work.analysis = null; work.late = work.finalTries; work.clock = stopwatch(); return; }
      if (work.noQuick) { keep(work); return end(work, 'fail', 'incomplete'); }
      return end(work, 'text', paint(work));
    }
    const value = { image: result.image ?? null, regions: result.regions ?? [], translated: result.translated ?? 0, engine: result.engine ?? null, incomplete: false, cleaner: CLEANER, ...(result.unread ? { unread: result.unread } : {}), ...(work.reviewed ? { reviewed: true } : {}), at: now(), tries: 0, pack: packFixed(work) };
    const written = writePageCache(hash, meta, value);
    const persisted = (await written.written).every((k) => typeof k === 'string');
    logPage(deps, meta, hash, work.clock, { from: result.cached ? 'friends' : 'model', cacheKey: written.cacheKey, ...log, saved: persisted });
    if (!persisted && !forReader(work)) return end(work, 'fail', 'storage_failed');
    work.local = value;
    work.undrawn = null;
    end(work, 'final', { ...written.stored, hash, cacheKey: written.cacheKey, from: 'model', saved: persisted, textless: Boolean(result.textless) });
  }

  // ── المجدول ──

  function start(work, step) {
    work.busy = true;
    busy[step] += 1;
    Promise.resolve().then(() => within(steps[step](work), timeouts[{ patch: 'ask', text: 'quick', touch: 'ask' }[step] ?? step])).catch((error) => {
      if (works.get(work.id) !== work) return;
      const message = String(error?.message ?? '');
      // كان يُبتلع: تقرير يقول «0 فشل» ورسم يفشل صفحة بعد صفحة
      if (['quick', 'analyze', 'patch', 'render', 'touch'].includes(step)) record({ at: now(), from: 'draw', step, error: String(error?.code ?? message).slice(0, 80) || 'unknown', via: viaOf(work), runId: work.meta.runId ?? null, chapterKey: work.meta.chapterKey ?? null, pageIndex: work.meta.pageIndex ?? null });
      if (step === 'touch') return;
      if (message.includes('models')) return fail(work, 'models_missing');
      // السريعة تعثّرت لصفحة: التحليل الكامل طريقها، لا صفحة ميتة
      if (step === 'quick') { work.noQuick = true; work.step = 'analyze'; return; }
      // النص معروض والرسم تعثّر: الفقاعات تبقى، ومحاولات الرسم معدودة
      if ((step === 'analyze' || step === 'patch' || step === 'render') && work.reply && !work.noQuick && !work.refresh) {
        work.finalTries = (work.finalTries ?? 0) + 1;
        work.late = work.finalTries;
        work.step = 'analyze';
        if (work.finalTries >= MAX_REPAIRS) { void saveQuick(work); end(work, 'text', paint(work)); }
        return;
      }
      fail(work, error?.code ?? (message === 'timeout' ? 'timeout' : ['analyze', 'render'].includes(step) ? 'device_failed' : classifyTranslationError(error)));
    }).finally(() => {
      busy[step] -= 1;
      work.busy = false;
      // خرج القارئ أثناء المرحلة: ما دُفع حُفظ، ولا تبدأ مرحلة بعدها
      if (!work.subs.size && works.get(work.id) === work) { keep(work); works.delete(work.id); settleLuna(work.hash); }
      schedule();
    });
  }

  function best(list, order) {
    let pick = null;
    let at = Infinity;
    for (const x of list) { const d = order(x); if (d < at) { at = d; pick = x; } }
    return pick;
  }
  const waiting = (step) => [...works.values()].filter((w) => !w.busy && w.step === step && w.subs.size);
  const heat = () => capacity?.heat?.() ?? 0;

  /** null = قربك فيُعمل فورًا، وإلا وتيرته. الترقية وإعادة المحاولة ليست قراءة تنتظرها. */
  const paceOf = (work) => (!forReader(work) ? 'job' : work.refresh || nearest(work) > AHEAD ? 'far' : null);
  function wake(at) {
    if (at >= wakeAt) return;
    clearTimeout(waker);
    wakeAt = at;
    waker = setTimeout(() => { wakeAt = Infinity; schedule(); }, Math.max(0, at - now()));
  }
  function rested(kind) {
    if (!PACE[kind][heat()]) return false;
    const { until } = paces[kind];
    if (now() < until) wake(until);
    return now() >= until;
  }
  /** تُنادى مع بدء كل صفحة بعيدة: اكتملت الدفعة = راحة. */
  function spend(kind) {
    const pace = paces[kind];
    const { burst, rest = 0, atLeast = 0 } = PACE[kind][heat()] ?? {};
    pace.count += 1;
    if (!(pace.count >= burst)) return;
    pace.count = 0;
    pace.until = now() + Math.max(atLeast, burst * quickMs / quickParallel * (1 + rest));
  }

  const failed = (page) => (error) => { if (page.alive) { close(page); tell([page], 'fail', error?.code ?? (error?.message === 'timeout' ? 'timeout' : classifyTranslationError(error))); } };
  function pump() {
    places = new Map([...pages.values()].map((p) => [`${p.chapterKey}#${p.index}`, p]));
    // 1) المحفوظ أولًا، ثم الصور والبصمات. القريبة لا تنتظر أبدًا خلف تنزيل صفحات بعيدة
    const byDistance = (a, b) => distance(a) - distance(b);
    for (const page of [...pages.values()].filter((p) => p.step === 'load').sort(byDistance)) {
      if (busy.peek >= PEEKS) break;
      page.step = 'peeking';
      busy.peek += 1;
      peek(page).catch(failed(page)).finally(() => { busy.peek -= 1; schedule(); });
    }
    const images = [...pages.values()].filter((p) => p.step === 'image').sort(byDistance);
    // عربيها محفوظ ومعروض: صورتها تلزم للرسم النهائي وحده
    const shownSaved = (p) => !p.points?.length && p.early?.bubbles?.ready && !wantsBetter(p);
    const queuedFar = () => waiting('quick').filter((w) => paceOf(w) === 'far').length;
    for (const page of images) {
      if (busy.load >= LOADS + (distance(page) <= LEAD ? LEAD + 1 : 0)) break;
      const ahead = aheadOf(page);
      if (page.key === looking) continue; // مراجعتها جارية: تنتهي فتُقرأ بما أضافت
      if (page.points?.length) { /* يد القارئ على الشاشة: لا تنتظر دورًا */ }
      else if (page.via === 'job') { if (works.size >= asking * 2) break; }
      else if (shownSaved(page) && ahead > DRAW_AHEAD) continue;
      else if (ahead > AHEAD && (queuedFar() + busy.load >= PACE.far[0].burst || !rested('far'))) continue;
      page.step = 'loading';
      busy.load += 1;
      load(page).catch(failed(page)).finally(() => { busy.load -= 1; schedule(); });
    }

    const warm = heat();
    const penalty = (w) => orderOf(w) + (w.refresh ? JOB_RANK / 2 : 0) + (w.late ?? 0) * (JOB_RANK / 4);

    // 2) الكشف والقراءة: ما أمام القارئ دفعة سريعة، والباقي بوتيرته
    const unread = waiting('quick');
    const nearUnread = unread.filter((w) => paceOf(w) === null);
    if (nearUnread.some((w) => nearest(w) <= REFILL)) filling = true;
    // صفحة قرب القارئ صورتها في الطريق: المجهَّزة في الخلفية لا تسبقها إلى القراءة بفارق لحظة بين صورتين
    const coming = [...pages.values()].some((p) => p.step !== 'work' && !shownSaved(p) && aheadOf(p) <= AHEAD);
    if (!nearUnread.length && !coming) filling = false;
    const mayRead = (w) => { const pace = paceOf(w); return pace === null ? filling || nearest(w) <= REFILL : rested(pace) && !(pace === 'job' && (coming || (warm && busy.quick))); };
    while (busy.quick < quickParallel) {
      const work = best(waiting('quick').filter(mayRead), penalty);
      if (!work) break;
      const pace = paceOf(work);
      if (pace) spend(pace);
      start(work, 'quick');
    }

    // يد القارئ أولًا
    for (const w of works.values()) if (!w.busy && w.quick && [...w.subs].some((p) => p.points?.length)) start(w, 'touch');

    // 3) Luna: ما قُرئ يُرسل. الصفحة أمامك وما بعدها لا تنتظر السقف
    joinSeams();
    for (const work of waiting('ask')) {
      if (!waits(work).length && !unsent(work).length) work.step = 'text';
      else if (!sendable(work).length) giveUp(work);
    }
    for (const work of waiting('text')) start(work, 'text');
    // الصفحة السفلى تنتظر قراءة حدها (ثلث ثانية) فتُسأل مرة واحدة لا مرتين. والعليا على الجهاز الآن: تنتظرها لحظة لا أكثر
    const joining = (w) => {
      if (sideOf(w, SIDES[0]) === 'ok') return false;
      const above = neighbour(placeOf(w), -1)?.work;
      if (above?.quick) return true;
      if (!above?.busy || above.step !== 'quick') return false;
      w.joinBy ??= now() + JOIN_WAIT_MS;
      if (now() < w.joinBy) wake(w.joinBy);
      return now() < w.joinBy;
    };
    for (const step of ['ask', 'patch']) for (const work of waiting(step).sort((a, b) => penalty(a) - penalty(b))) {
      if (step === 'ask' && (joining(work) || !sendable(work).length)) continue;
      if (busy.ask + busy.patch >= asking && orderOf(work) > LEAD) break;
      start(work, step);
    }

    // 4) الثقيل: نافذة قرب القارئ. لا يؤخر نص صفحة قريبة، ولا ينتظر نص صفحة بعيدة
    const reading = [...works.values()].filter((w) => w.step === 'quick' && w.subs.size);
    const textBefore = (ahead) => reading.some((w) => nearest(w) <= ahead);
    const covered = (w) => !w.noQuick && !w.hidden && bubblesReady(w.quick?.regions, w.arabic);
    const settled = now() - movedAt >= dwell;
    const allowed = (w) => {
      const ahead = nearest(w);
      if (w.shownFinal) return false;
      // الصورتان تُرسمان بعد قراءة حدهما. وما عاد من المحفوظ وفيه فقاعة عابرة ينتظر جارته: الجهاز يحتاجها ليرسم نصفه
      if (waits(w).length || (w.restored && w.quick?.regions.some((r) => r.shared) && !SIDES.some(([, by]) => seams.get(seamKey(placeOf(w), by))?.shared?.length))) return false;
      // لا شيء يُرسم: الحكم وحده، بلا جهاز
      if (w.step === 'render' && !Object.values(w.arabic).some(hasArabic) && !w.noQuick) return true;
      if (!w.refresh && !w.late && ahead <= 1 && !covered(w)) return true;
      if (warm > 1) return false;
      if (!forReader(w)) return !reading.length;
      if (!w.refresh && !w.late && !covered(w)) return ahead <= LEAD && !textBefore(ahead);
      if (textBefore(LEAD)) return false;
      if (w.refresh || w.late) return ahead <= LEAD;
      if (ahead > (warm ? 1 : DRAW_AHEAD)) return false;
      if (!settled) wake(movedAt + dwell);
      return settled;
    };
    // صفحة قربك فيها نص لا تغطيه الفقاعات أولى بالرسم من صفحة تُقرأ كاملة وتنتظر جمالها فقط
    const drawOrder = (w) => penalty(w) + (covered(w) ? 5_000 : 0);
    if (!busy.render) {
      const work = best(waiting('render').filter((w) => w.analysis), penalty) ?? best(waiting('render').filter(allowed), drawOrder);
      if (work) start(work, 'render');
    }
    if (!busy.analyze && waiting('render').filter((w) => w.analysis).length < 2) {
      const work = best(waiting('analyze').filter(allowed), penalty);
      if (work) start(work, 'analyze');
    }

    // 5) لا شيء بقي للقارئ: ما فات
    if (debts.size) review();
  }
  /** دورات متتالية في اللحظة نفسها. فوق الحد لا يكون عملًا بل دورانًا: تنتظر الدورة التالية قليلًا، فيبقى اللمس والرجوع حيّين أيًا كان السبب. */
  let rounds = 0;
  const cycle = () => { pumpQueued = false; pump(); };
  function schedule() {
    if (pumpQueued) return;
    pumpQueued = true;
    if (!rounds) setTimeout(() => { rounds = 0; }, 0);
    rounds += 1;
    if (rounds <= MAX_ROUNDS) return void queueMicrotask(cycle);
    if (rounds === MAX_ROUNDS + 1) record({ at: now(), from: 'line', step: 'spin', error: 'spinning' });
    setTimeout(cycle, 50);
  }
  capacity?.subscribe?.(schedule);
  // التطبيق يغيب وقد لا يعود: ما بُثّ من صفحات في منتصفها مدفوع ومعروض، فيُحفظ الآن ويُسأل بعدها عن الباقي وحده
  globalThis.document?.addEventListener?.('visibilitychange', () => {
    if (document.visibilityState !== 'hidden') return;
    for (const work of works.values()) {
      if (!work.quick || work.refresh || work.hold || work.step !== 'ask') continue;
      const known = new Set((work.reply?.regions ?? []).map((r) => r.id));
      const streamed = work.quick.regions.filter((r) => hasArabic(work.arabic[r.id]) && !known.has(r.id)).map((r) => ({ id: r.id, source: r.source, ...work.arabic[r.id] }));
      if (streamed.length) void saveQuick({ ...work, reply: { engine: work.meta.speed === 'fast' ? 'streamed:fast' : 'streamed', regions: [...(work.reply?.regions ?? []), ...streamed] } });
    }
  });

  function leavePage(page) {
    close(page);
    const { work } = page;
    page.gone = true;
    if (!work) return;
    work.subs.delete(page);
    if (!work.subs.size && !work.busy) { keep(work); works.delete(work.id); settleLuna(work.hash); }
  }

  return {
    /**
     * صفحة في الخط. `on`: ‏`bubbles(state)` كلما وصل عربي، `text(state)` النص اكتمل ولا رسم بعده الآن، `final(result)`
     * الصورة النهائية (أو صفحة بلا نص)، `fail(code)`. بعد `text`/`fail` تخرج من الخط. `again`: لا تُقرأ من المحفوظ بعنوانها (ملفها النهائي ضاع). `retry`: ضغطت «أعد»، فمحاولات الرسم تبدأ من جديد.
     */
    add({ key, chapterKey, index, meta, load: loadImage, sync, via = 'reader', on, again = false, retry = false, apart = null, points = null }) {
      const known = pages.get(key);
      debts.delete(key);
      if (known) { known.on = on; if (points) known.points = [...(known.points ?? []), ...points]; return void schedule(); }
      if (Number(meta?.pageCount) > 0) counts.set(chapterKey, Number(meta.pageCount));
      pages.set(key, { key, chapterKey, index, meta, load: loadImage, sync, via, on, again, retry, apart, points, seq: seq++, since: now(), alive: true, step: 'load', work: null });
      schedule();
    },
    focus(chapterKey, index, chapterRanks = null) {
      if (chapterKey !== focusKey || index !== focusIndex) movedAt = now();
      focusKey = chapterKey;
      focusIndex = index;
      if (chapterRanks) ranks = new Map(Object.entries(chapterRanks));
      schedule();
    },
    /**
     * ما تحت الإصبع بلا أي نداء: `{ region, width, height, eyes }`، أو null (لا نص، أو عربيه موجود). `size`: مقاس الصورة المعروضة.
     */
    async find(spec, at, size) {
      const src = await spec.load();
      const path = filePathFromSrc(src) ?? await stagedPathFromSrc(src);
      const hash = path && await hashOf(src);
      if (!hash) return null;
      const live = [...works.values()].find((w) => w.hash === hash && w.quick);
      const kept = live ? null : await readQuick(hash);
      const { width, height } = live?.quick ?? kept ?? size;
      const eyes = await engine.quickEyes({ path, pageHash: hash, at: [Math.floor(at[0] * width), Math.floor(at[1] * height)], chapterKey: spec.chapterKey, pageIndex: spec.index, priority: 'high' });
      const [region] = eyes?.regions ?? [];
      const hit = region && (live?.arabic ?? arabicOf(kept?.reply))[region.id];
      return !region || (hasArabic(hit) && !stillForeign(hit.arabic)) ? null : { region, width, height, eyes };
    },
    /**
     * ضغطة مطوّلة على صفحة: `spec` كما في `add`، و`at` ‏[x, y] كسورًا من عرض الصفحة وارتفاعها، و`eyes` ما رجع من `find`. الوعد `{ found, flat?, known?, arabic?, code? }`،
     * والعربي نفسه يصل كغيره: `bubbles` (وفيها `touched`، المناطق الجديدة وحدها)، ثم `final`.
     */
    touch(spec, at, eyes = null) { return new Promise((done) => this.add({ ...spec, points: [{ at, eyes, done }] })); },
    /** في طبقتها فقاعة لم تُعرض: لا تُقرأ كاملة إلا بصورتها النهائية، فلا تنتظر دور الصفحات المكتملة. */
    needsFinal(hash) { for (const w of works.values()) if (w.hash === hash) w.hidden = true; schedule(); },
    /** تركتها: ما لم يبدأ لا يبدأ، وما دُفع يكتمل ويُحفظ. */
    drop(only) { for (const key of [...debts.keys()]) if (only(key)) debts.delete(key); for (const page of [...pages.values()]) if (only(page.key)) leavePage(page); schedule(); },
    saved,
    size: () => ({ pages: pages.size, works: works.size, debts: debts.size, ...busy }),
  };
}

let shared = null;
/** خط واحد للجهاز كله: القارئ والترجمة المقدّمة يمران منه، فلا يتزاحمان ولا يكرران صفحة. */
export const pageLine = () => (shared ??= createPageLine());
