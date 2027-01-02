/**
 * الترجمة داخل القارئ: أي فصل، متى، وبأي ترتيب.
 *
 * - الإعدادات (`lib/translate-settings.js`) تحكم كل شيء: مغلقة = لا زرّ ولا
 *   عمل. تلقائي = كل فصل ليس عربيًا يُترجم حين تدخله. عند الطلب = تضغط «ترجم»
 *   ويستمر للعمل إلى أن تخرج من بطاقته.
 * - أول تفعيل بلا نماذج على الجهاز: بطاقة «تحميل ملفات الترجمة» بالحجم، مرة
 *   واحدة، ثم تعمل محليًّا.
 * - كل صفحة تمر من خط واحد (`lib/translate-line.js`). الفقاعات تُعرض طبقة فوق الصفحة لحظة وصول عربيها
 *   (`reader-bubbles.js`)، ثم تحل الصورة النهائية محلها بلا وميض. لا شاشة انتظار: تقرأ فورًا.
 * - الترتيب يتبع موضع القراءة: الصفحة الظاهرة ثم ما بعدها، ثم بقية الفصل والفصل التالي. وزمن
 *   انتظار القارئ على صفحة لم تجهز يُسجَّل (`createStallClock`)، وهدفه صفر. صفحة تفشل لسبب عابر تُعاد وحدها، وما
 *   استنفد محاولاته يقول ذلك في مكانه وفيه زرّ إعادة.
 */

import { chapterLang } from './works.js';
import { TRANSLATE_ERRORS, forgetPage } from '../lib/translate.js';
import { packId } from '../lib/lettering.js';
import { choosePack, chosenPack, forcedPack, onTranslateSettings, packOf, readTranslateSettings, setTranslationLocked } from '../lib/translate-settings.js';
import { supports } from '../lib/capabilities.js';
import { hasJob } from '../lib/translate-jobs.js';
import { pageLine } from '../lib/translate-line.js';
import { downloadModels, focusPage, formatBytes, modelsStatus, nativeTranslationAvailable, quickEyesAvailable, warmUp } from '../lib/translation-native.js';
import { hiddenIn, layerOf, markText, paintLayer, removeLayer, unmark, warmLetters } from './reader-bubbles.js';
import { askedLang, isForeignRow, learnOnce } from '../lib/translate-learn.js';
import { recordPerf } from '../lib/translate-perf.js';

/** إعادة الصفحة بعد فشل عابر. */
const RETRY_DELAYS_MS = [3_000, 10_000, 30_000, 90_000];
/** أخطاء لا يحلّها الانتظار: توقف الترجمة وتُقال مرة. */
const BLOCKING = new Set(['translation_locked', 'models_missing', 'translation_not_configured', 'weekly_limit', 'monthly_budget', 'no_credit', 'member_budget', 'key_rejected', 'key_no_credit', 'key_unreadable']);
/** لماذا صفحة أمامك بلا عربي والترجمة متوقفة، بكلمات قليلة عليها. */
const STOPPED = {
  no_credit: 'انتهى رصيد الترجمة', key_no_credit: 'انتهى رصيد المفتاح', key_rejected: 'المفتاح منتهٍ أو مرفوض', key_unreadable: 'المفتاح يحتاج إعادة إدخال', translation_not_configured: 'لا مفتاح ترجمة',
  weekly_limit: 'انتهت حصة الأسبوع', monthly_budget: 'وصلت الترجمة سقف الشهر', member_budget: 'وصلت إلى سقفك لهذا الشهر', models_missing: 'ملفات الترجمة غير محمّلة',
};
/** الأعمال التي فعّلتها بنفسك في وضع «عند الطلب»: للجلسة، وتُنسى بالخروج من العمل. */
const sessionWorks = new Set();
/** نوع الترجمة لكل عمل في هذه الجلسة (ذكية/سريعة) كما اخترته عند «ترجم»؛ وإلا من الإعدادات. */
const sessionSpeed = new Map();
export const speedOf = (ref) => sessionSpeed.get(ref) ?? readTranslateSettings().speed;

export const translationReady = result => Boolean(result) && !result.error && !result.incomplete;

/**
 * Reader stall clock: time the reader spends on a page that needs translation
 * while its translated image is not ready. Page-size independent success metric.
 */
export function createStallClock({ now = () => Date.now(), record = recordPerf } = {}) {
  let open = null;
  const close = (outcome) => {
    if (!open) return;
    const stallMs = Math.max(0, now() - open.since);
    record({ at: now(), from: 'stall', runId: open.runId, chapterKey: open.chapterKey, pageIndex: open.pageIndex, stallMs, outcome });
    open = null;
  };
  return {
    /** The reader is now on this page; `ready` = its translation is already shown. */
    view({ chapterKey, pageIndex, runId = null, ready }) {
      if (open && open.chapterKey === chapterKey && open.pageIndex === pageIndex) return;
      close('left');
      if (!ready) open = { chapterKey, pageIndex, runId, since: now() };
    },
    /** A result (or a final failure) arrived for this page. */
    settled({ chapterKey, pageIndex }, outcome = 'ready') {
      if (open && open.chapterKey === chapterKey && open.pageIndex === pageIndex) close(outcome);
    },
    stop() { close('left'); },
    pending: () => open,
  };
}

export const needsTranslation = (row) => Boolean(row) && (row.lang ? isForeignRow(row) : chapterLang(row.sourceId) !== 'ar');

/** خرجت من صفحة العمل: ينتهي تفعيل «عند الطلب» وإيقاف «تلقائي» واختيار ذكية/سريعة لهذا العمل. */
export function endWorkSession(ref) {
  if (!ref) return;
  sessionWorks.delete(ref);
  sessionWorks.delete(`off:${ref}`);
  sessionSpeed.delete(ref);
}

/** هل الترجمة شغّالة لهذا العمل الآن؟ تلقائي = نعم؛ عند الطلب = إن فعّلتها في هذه الجلسة. */
export function translationOn(ref) {
  const s = readTranslateSettings();
  if (!s.enabled || !ref || !supports('translation')) return false;
  // تلقائي: شغّالة ما لم توقفها مؤقتًا لهذا العمل؛ عند الطلب: إن فعّلتها في هذه الجلسة
  // فصول جهّزتها مقدمًا تُعرض عربية دائمًا، ولو بعد إعادة فتح التطبيق
  return s.mode === 'auto' ? !sessionWorks.has(`off:${ref}`) : sessionWorks.has(ref) || hasJob(ref);
}

/** تشغيل/إيقاف الترجمة لعمل في هذه الجلسة، من صفحة العمل أو زر القارئ. */
export function setTranslation(ref, on) {
  if (!ref) return;
  if (readTranslateSettings().mode === 'auto') {
    if (on) sessionWorks.delete(`off:${ref}`);
    else sessionWorks.add(`off:${ref}`);
  } else if (on) sessionWorks.add(ref);
  else sessionWorks.delete(ref);
}

const el = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
};

/**
 * يبدّل صورة الصفحة بين الأصل والمترجم. يحتفظ بالأصل في `img.dataset.original`
 * فالعودة له لا تعيد التحميل. صفحة بلا ترجمة (لا نص، مؤثرات فقط) تبقى الأصل.
 */
export function swapPageImage(img, result, on, onBroken = null) {
  if (!img) return;
  if (!img.dataset.original) img.dataset.original = img.src;
  // مقاس الأصل: ترجمة محفوظة أصغر منه (نسخ قديمة صغّرت الصفحات الطويلة فبدت مبكسلة) تُعاد بمقاسه
  if (img.src === img.dataset.original && img.naturalHeight > 0) img.dataset.originalHeight = String(img.naturalHeight);
  const translated = on && Boolean(result?.image);
  const target = translated ? result.image : img.dataset.original;
  const broken = () => {
    img.onerror = null;
    img.onload = null;
    img.src = img.dataset.original;
    img.classList.remove('rd-page--translated');
    onBroken?.();
  };
  // ملف الترجمة المحفوظ قد يختفي (أندرويد ينظّف الكاش): الأصل فورًا، ثم ترجمة جديدة
  img.onerror = translated ? broken : null;
  img.onload = translated
    ? () => {
        img.onload = null;
        // مؤقتة بقصد (refining): الكاملة قادمة، فقصرها ليس عطبًا (RT2: كان يحذفها ويعيدها بلا نهاية)
        if (!result.refining && smallerThanOriginal(img)) broken();
      }
    : null;
  if (img.src !== target) img.src = target;
  img.classList.toggle('rd-page--translated', translated);
}

/** الترجمة المعروضة أقصر من الأصل بوضوح (أكثر من 2%): محفوظة من نسخة صغّرتها. */
export function smallerThanOriginal(img) {
  const original = Number(img.dataset.originalHeight ?? 0);
  return original > 0 && img.naturalHeight > 0 && img.naturalHeight < original * 0.98;
}

/**
 * @param {{ sync, ref: string, title: string, root: HTMLElement, toast: (t: string) => void,
 *   getImage: (seg, index) => Promise<string>, keyOf: (row) => string }} deps
 */
export function createReaderTranslation(deps) {
  const { sync, ref, title, root, toast, getImage, keyOf, rows, pagesOf, imageOf } = deps;
  const runId = globalThis.crypto?.randomUUID?.() ?? `reader-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  let lessonStarted = false;
  let stopped = false;
  let disabledReason = null;
  let modelsCard = null;
  let currentSegs = [];
  let currentSeg = null;
  const stall = createStallClock();
  const line = deps.line ?? pageLine();
  /** صفحات أُعيدت ترجمتها لعطب في هذه الجلسة (RT2). */
  const rebuilt = new Map();

  // الـPWA بلا ترجمة مانجا: لا زرّ ولا ترجمة تلقائية مهما قال تخزين المتصفح
  const enabled = () => readTranslateSettings().enabled && supports('translation');
  const isOn = () => translationOn(ref);
  root.classList.toggle('rd-tl-off', !isOn());
  if (enabled()) warmLetters(packOf(ref));

  // تغيّرت الإعدادات والقارئ مفتوح: يُطبَّق فورًا
  const unsubscribe = onTranslateSettings(() => {
    if (stopped) return;
    if (!enabled()) sessionWorks.delete(ref);
    applyState();
  });

  // عاد الاتصال: ما استنفد محاولاته بلا شبكة يُعاد، وإلا بقي إنجليزيًا حتى تخرج من الفصل
  const onOnline = () => {
    if (stopped || disabledReason || !isOn()) return;
    for (const seg of currentSegs) {
      if (!seg.tl?.failed.size) continue;
      const again = [...seg.tl.failed];
      seg.tl.failed.clear();
      for (const index of again) { seg.tl.tries.delete(index); enqueuePage(seg, index); }
    }
  };
  globalThis.addEventListener?.('online', onOnline);

  /** فصول لها صفحات في الطابور. ما خرج منها من القارئ (قفزة لفصل بعيد، مصدر آخر) تخرج صفحاته: لا تُدفع ترجمة ما لن تقرأه. */
  const queued = new Set();
  const edition = (row) => (row.chapter?.url ? String(row.chapter.url) : null);
  const queuePrefix = (seg) => `${keyOf(seg.row)}|${seg.row.sourceId}|${edition(seg.row) ?? ''}#`;
  function leave(seg) {
    queued.delete(seg);
    seg.tl.left = true;
    unqueue(seg);
  }
  function unqueue(seg) {
    const prefix = queuePrefix(seg);
    if ([...queued].some((x) => x !== seg && queuePrefix(x) === prefix)) return;
    line.drop((key) => key.startsWith(prefix));
  }

  function attach(seg) {
    if (!needsTranslation(seg.row)) return;
    if (isOn()) warmUp(); // قائمة الصفحات وصلت وصورها في الطريق
    seg.tl = { results: new Map(), bubbles: new Map(), hidden: new Set(), extra: new Map(), queued: false, failed: new Set(), tries: new Map() };
  }

  /** تُقرأ بالعربي الآن: الصورة النهائية، أو الفقاعات وقد غطّت كل نصها. */
  const pageReady = (seg, index) => translationReady(seg.tl.results.get(index)) || Boolean(seg.tl.bubbles.get(index)?.ready && !seg.tl.hidden.has(index));
  const near = (seg, index) => seg === currentSeg && Math.abs(index - (currentSeg.current ?? 0)) <= 3;

  function paint(seg, index) {
    const result = seg.tl?.results.get(index);
    const slot = seg.slots[index];
    const img = slot?.frame.querySelector(':scope > img');
    if (!img) return;
    if (!result) {
      const state = seg.tl?.bubbles.get(index);
      if (!state) return;
      // حزمة خطوط جديدة والصورة المعروضة بالقديمة: الأصل أولًا، ثم الطبقة بالجديدة إلى أن تُرسم صورتها
      if (img.classList.contains('rd-page--translated')) swapPageImage(img, null, false);
      // الغطاء يُقرأ من بكسلات الصفحة: صورة لم تُحمّل بعد لا يُعرف داخل فقاعاتها
      if (!img.complete) return void img.addEventListener('load', () => paintSoon(seg, index), { once: true });
      paintLayer(slot.frame, img, state, () => paintSoon(seg, index));
      if (!hiddenIn(slot.frame)) seg.tl.hidden.delete(index);
      else if (!seg.tl.hidden.has(index)) { seg.tl.hidden.add(index); line.needsFinal?.(state.hash); }
      return;
    }
    // ما تُرجم بعد اكتمال الصفحة: فوق صورتها النهائية وحده، إلى أن تُرسم صورتها الجديدة
    const extra = seg.tl.extra.get(index);
    if (extra && img.complete && isOn()) return void paintLayer(slot.frame, img, extra, () => paintSoon(seg, index));
    const swap = () => {
      swapPageImage(img, result, isOn(), () => {
        seg.tl?.results.delete(index);
        // إعادة ترجمة صفحة «معطوبة» مرة واحدة في الجلسة على الأكثر: لا حلقة بلا نهاية مهما كان سبب العطب (RT2)
        const redo = rebuilt.get(`${seg.row.sourceId}|${index}|${result.hash}`) ?? 0;
        if (redo >= 1) return;
        rebuilt.set(`${seg.row.sourceId}|${index}|${result.hash}`, redo + 1);
        void forgetPage(result.hash, result.cacheKey, result.sourceHash).then(() => enqueuePage(seg, index, { again: true }));
      });
      // الطبقة تُرفع والصورة تحتها مرسومة، لا قبلها
      if (!line || !isOn() || !layerOf(slot.frame)) return;
      if (img.complete) removeLayer(slot.frame);
      else img.addEventListener('load', () => { if (seg.tl?.results.get(index) === result) removeLayer(slot.frame); }, { once: true });
    };
    if (line && result.image && isOn() && img.src !== result.image && near(seg, index)) void decoded(result.image).then(() => {
      if (!stopped && seg.tl.results.get(index) === result && slot.frame.querySelector(':scope > img') === img) { img.decoding = 'sync'; swap(); }
    });
    else swap();
  }

  /** الصورة النهائية مفكوكة في الذاكرة قبل وضعها: التبديل في إطار واحد، لا لحظة فارغة. */
  async function decoded(src) {
    const probe = new Image();
    probe.src = src;
    try { await probe.decode(); } catch { /* مفقودة أو تالفة: التبديل نفسه يكشفها ويرجع للأصل */ }
  }

  /** رسم الطبقات بدفعات قصيرة: وصول ست صفحات معًا من Luna لا يأخذ إطارًا من التمرير. الأقرب إليك أولًا. */
  const toPaint = new Map();
  let painting = false;
  const frameOf = globalThis.requestAnimationFrame ?? ((fn) => setTimeout(fn, 16));
  function paintSoon(seg, index) {
    toPaint.set(`${queuePrefix(seg)}${index}`, { seg, index });
    if (painting) return;
    painting = true;
    frameOf(function flush() {
      const until = performance.now() + 5;
      const order = [...toPaint].sort(([, a], [, b]) => far(a) - far(b));
      for (const [key, item] of order) {
        toPaint.delete(key);
        if (!stopped && item.seg.tl && !item.seg.tl.left) paint(item.seg, item.index);
        if (performance.now() > until) break;
      }
      if (toPaint.size) frameOf(flush); else painting = false;
    });
  }
  const far = ({ seg, index }) => (seg === currentSeg ? 0 : 10_000) + Math.abs(index - (seg.current ?? 0));

  /** صفحة استنفدت محاولاتها: تقول ذلك في مكانها، وفيها زرّ إعادة. لا دوران ولا صمت. */
  function markFailed(seg, index, code) {
    const frame = seg.slots[index]?.frame;
    if (!frame?.append) return;
    clearFailed(seg, index);
    const box = el('button', 'rd-tl-retry');
    box.type = 'button';
    box.append(el('span', null, code === 'offline' ? 'لا اتصال' : STOPPED[code] ?? 'لم تُترجم هذه الصفحة'), el('strong', null, 'أعد'));
    box.onclick = (e) => {
      e.stopPropagation();
      clearFailed(seg, index);
      seg.tl.failed.delete(index);
      seg.tl.tries.delete(index);
      if (!disabledReason) return enqueuePage(seg, index, { retry: true });
      // شحنت الرصيد أو بدّلت المفتاح: الفصل كله يكمل، لا هذه الصفحة وحدها
      for (const s of currentSegs) if (s.tl) { s.tl.failed.clear(); s.slots.forEach((_slot, i) => clearFailed(s, i)); }
      applyState();
    };
    frame.append(box);
  }
  const clearFailed = (seg, index) => seg.slots[index]?.frame.querySelector?.(':scope > .rd-tl-retry')?.remove();

  /** الصورة وُضعت: إن سبقتها الترجمة تُبدَّل الآن. */
  function onImage(seg, index) {
    if (!seg.tl) return;
    paint(seg, index);
    if (seg.tl.failed.has(index)) markFailed(seg, index);
  }

  function enqueue(seg) {
    if (!seg.tl || seg.tl.queued || stopped || !isOn()) return;
    if (disabledReason) {
      seg.tl.queued = true;
      seg.slots.forEach((_slot, index) => void showSaved(seg, index));
      return;
    }
    seg.tl.queued = true;
    queued.add(seg);
    seg.slots.forEach((_slot, index) => enqueuePage(seg, index));
  }

  /** الترجمة متوقفة (رصيد، حصة، خادم بلا مفتاح): ما تُرجم قبل ومحفوظ على الجهاز يُعرض، ولا يُطلب شيء جديد. */
  async function showSaved(seg, index) {
    if (pageReady(seg, index)) return;
    const meta = metaOf(seg, index);
    const saved = (await line.saved(meta)) ?? (await getImage(seg, index).then((src) => line.saved(meta, src)).catch(() => null)); // الصورة لم تصل: تبقى كما هي
    if (!saved || stopped || seg.tl.left) return;
    if (saved.final) seg.tl.results.set(index, saved.final);
    else seg.tl.bubbles.set(index, saved.bubbles);
    seg.tl.failed.delete(index);
    clearFailed(seg, index);
    paintSoon(seg, index);
    if (pageReady(seg, index)) stall.settled({ chapterKey: keyOf(seg.row), pageIndex: index });
  }

  const metaOf = (seg, index) => ({
    seriesRef: ref, seriesTitle: title, sourceId: seg.row.sourceId, chapterKey: keyOf(seg.row),
    chapterNumber: Number.isFinite(seg.row.number) && seg.row.number >= 0 ? seg.row.number : null,
    pageIndex: index, pageCount: seg.slots.length, edition: edition(seg.row), sourceLang: askedLang(seg.row.lang), runId,
    ...(speedOf(ref) === 'fast' ? { speed: 'fast' } : {}), ...(forcedPack(ref) ? { pack: forcedPack(ref) } : {}),
  });

  /** صفحة في خط الصفحة السريعة: عربيها يُعرض وهو يصل، والصورة النهائية تتبعه. */
  function enqueuePage(seg, index, { again = false, retry = false } = {}) {
    if (!seg.tl || seg.tl.left || stopped || disabledReason || !isOn() || translationReady(seg.tl.results.get(index))) return;
    line.add({ ...specOf(seg, index), again, retry });
  }

  /** الصفحة كما يعرفها الخط: مكانها وصورتها وما يُفعل بما يصل منها. */
  function specOf(seg, index) {
    const chapterKey = keyOf(seg.row);
    const settle = () => {
      if (!pageReady(seg, index)) return;
      seg.tl.failed.delete(index);
      clearFailed(seg, index);
      stall.settled({ chapterKey, pageIndex: index });
    };
    const live = (fn) => (value) => { if (!stopped && !seg.tl.left) fn(value); };
    return {
      key: `${queuePrefix(seg)}${index}`, chapterKey, index, meta: metaOf(seg, index), sync, via: 'reader',
      apart: () => root.dataset?.mode === 'paged',
      load: () => getImage(seg, index),
      on: {
        bubbles: live((state) => {
          seg.tl.bubbles.set(index, state);
          if (state.touched && seg.tl.results.has(index)) {
            const ids = new Set([...(seg.tl.extra.get(index)?.regions ?? []).map((r) => r.id), ...state.touched]);
            seg.tl.extra.set(index, { ...state, regions: state.regions.filter((r) => ids.has(r.id)) });
            paintSoon(seg, index);
          } else if (!seg.tl.results.has(index)) paintSoon(seg, index);
          settle();
        }),
        // النص اكتمل والرسم النهائي لم يكتمل بعد محاولاته: الفقاعات هي ما يُعرض
        text: live((state) => {
          seg.tl.bubbles.set(index, state);
          paintSoon(seg, index);
          settle();
          if (pageReady(seg, index)) return;
          stall.settled({ chapterKey, pageIndex: index }, 'failed');
          if (!Object.values(state.arabic).some((hit) => hit.arabic)) { seg.tl.failed.add(index); markFailed(seg, index); }
        }),
        final: live((result) => {
          seg.tl.results.set(index, result);
          seg.tl.extra.delete(index);
          seg.tl.failed.delete(index);
          clearFailed(seg, index);
          paint(seg, index);
          settle();
        }),
        fail: live((code) => failed(seg, index, code)),
      },
    };
  }

  /**
   * ضغطة مطوّلة (`tap-gesture.js`): `look` يُعرف ما تحت الإصبع، `show` يُحدَّد نصه، `done` يُترجم ويبقى التحديد حتى يحل العربي
   * محله، `drop` كأن شيئًا لم يكن. لا نص أجنبي تحت الإصبع = لا تحديد ولا نداء، ولا رسالة في أي حال.
   */
  let held = null;
  function hold(step, on = null) {
    if (step === 'look') {
      const img = on.seg?.slots[on.index]?.frame.querySelector(':scope > img');
      if (stopped || !on.seg?.tl || !img?.naturalWidth || !isOn() || disabledReason || !quickEyesAvailable()) return;
      // الصورة داخل إطارها بقاعدة الاحتواء: في الصفحات قد يكون على جانبيها فراغ
      const [box, size] = [img.getBoundingClientRect(), { width: img.naturalWidth, height: img.naturalHeight }];
      const k = Math.min(box.width / size.width, box.height / size.height);
      const at = [(on.x - box.left - box.width / 2) / k / size.width + 0.5, (on.y - box.top - box.height / 2) / k / size.height + 0.5];
      if (at.some((v) => !(v >= 0 && v < 1))) return;
      const mine = { ...on, at, frame: img.parentElement, mark: null };
      held = mine;
      mine.found = line.find(specOf(on.seg, on.index), at, size).catch(() => null);
      return;
    }
    const mine = held;
    if (!mine) return;
    if (step === 'show') void mine.found.then((found) => { if (found && held === mine && !stopped) mine.mark = markText(mine.frame, found); });
    else held = null;
    if (step === 'drop') unmark(mine.mark);
    if (step === 'done') void translateHeld(mine);
  }
  async function translateHeld(mine) {
    const found = await mine.found;
    if (!found || stopped || !mine.seg.tl) return unmark(mine.mark);
    mine.mark ??= markText(mine.frame, found);
    const out = await line.touch(specOf(mine.seg, mine.index), mine.at, found.eyes);
    const arrived = () => mine.frame.querySelector(`:scope > .rd-tl-layer .rd-tl-texts > [data-id="${CSS.escape(found.region.id)}"]`) || mine.seg.tl?.results.get(mine.index)?.regions?.some((r) => r.id === found.region.id && r.arabic === out.arabic);
    const end = Date.now() + 15_000;
    while (out.found && !stopped && mine.mark.isConnected && !arrived() && Date.now() < end) await new Promise((r) => setTimeout(r, 60));
    unmark(mine.mark);
  }

  function failed(seg, index, code) {
    if (!seg.tl) return;
    // خطأ عام (لا نماذج، لا مفتاح، حد أسبوعي) يوقف الطابور مرة ويقال مرة
    if (BLOCKING.has(code)) {
      if (code === 'translation_locked') setTranslationLocked(true);
      seg.tl.failed.add(index);
      if (!disabledReason) toast(TRANSLATE_ERRORS[code]);
      disabledReason = code;
      if (code === 'models_missing') void offerModels();
      // لا نداء آخر مرفوض لبقية الصفحات: تخرج من الخط، وما حُفظ منها يُعرض
      for (const other of currentSegs) if (other.tl) { unqueue(other); other.slots.forEach((_slot, i) => void showSaved(other, i)); }
      return;
    }
    // عابر (صورة لم تصل بعد، نت، انشغال): يُعاد بعد مهلة تكبر، حتى أربع مرات
    const tries = (seg.tl.tries.get(index) ?? 0) + 1;
    seg.tl.tries.set(index, tries);
    if (tries <= RETRY_DELAYS_MS.length) {
      setTimeout(() => enqueuePage(seg, index), RETRY_DELAYS_MS[tries - 1]);
      return;
    }
    seg.tl.failed.add(index);
    stall.settled({ chapterKey: keyOf(seg.row), pageIndex: index }, 'failed');
    markFailed(seg, index, code);
  }

  /**
   * موضعك يقود الأولوية: الصفحة الظاهرة ثم ما بعدها، ثم بقية الفصل
   * (والفصل التالي) تُجهَّز خلفها. هدف القارئ: لا ينتظر صفحة أبدًا.
   */
  function focus(seg, index, segs) {
    currentSegs = segs;
    currentSeg = seg;
    for (const old of [...queued]) if (!segs.includes(old)) leave(old);
    const i = segs.indexOf(seg);
    const ranks = {};
    if (segs[i + 1]) ranks[keyOf(segs[i + 1].row)] = 1;
    if (segs[i - 1]) ranks[keyOf(segs[i - 1].row)] = 2;
    ranks[keyOf(seg.row)] = 0;
    // ثبّت focus native/JS على أول صفحة: ترتيب التنفيذ لا يقفز مع التمرير.
    const at = Math.max(0, Math.min(seg.slots.length - 1, Number(index) || 0));
    line.focus(keyOf(seg.row), at, ranks);
    focusPage(keyOf(seg.row), at, seg.slots.length);
    if (!isOn()) { stall.stop(); return; }
    if (seg.tl && !disabledReason) stall.view({ chapterKey: keyOf(seg.row), pageIndex: at, runId, ready: pageReady(seg, at) || seg.tl.failed.has(at) });
    if (disabledReason && seg.tl && !pageReady(seg, at) && !seg.slots[at]?.frame.querySelector?.(':scope > .rd-tl-retry')) markFailed(seg, at, disabledReason);
    if (!ensureModelsOrOffer()) return;
    startLesson();
    if (seg.tl && !seg.tl.opened) { seg.tl.opened = true; recordPerf({ at: Date.now(), from: 'open', runId, chapterKey: keyOf(seg.row), pageIndex: at, pages: seg.slots.length }); }
    enqueue(seg);
    if (segs[i + 1]) enqueue(segs[i + 1]);
  }

  /** Luna تتعلم من الفصول العربية لهذا العمل مرة، في الخلفية، قبل/مع أول صفحة. */
  function startLesson() {
    if (lessonStarted || disabledReason || !rows || !pagesOf || !imageOf || !sync?.translation) return;
    lessonStarted = true;
    void learnOnce({ sync, ref, title, rows, pagesOf, imageOf }).then((outcome) => {
      if (outcome === 'learned') toast('تعلّمت Luna أسماء العمل ومصطلحاته من فصوله العربية');
    });
  }

  // ── ملفات الترجمة على الجهاز ──

  let modelsKnown = null; // null = لم نسأل بعد؛ true/false
  let postponed = false; // قال «لاحقًا»: لا تعود البطاقة مع كل صفحة. تعود حين يشغّل الترجمة بنفسه أو يفتح القارئ من جديد
  function ensureModelsOrOffer() {
    if (!nativeTranslationAvailable()) return true;
    if (modelsKnown === true) return true;
    if (modelsKnown === null) {
      void modelsStatus().then((s) => {
        modelsKnown = Boolean(s.installed);
        if (modelsKnown) applyState();
        else void offerModels(s);
      }).catch(() => { modelsKnown = true; applyState(); }); // تعذّر السؤال: المحرك نفسه يقول إن نقصته ملفاته
      return false;
    }
    if (!postponed) void offerModels();
    return false;
  }

  /** بطاقة «تحميل ملفات الترجمة»: مرة واحدة، بالحجم، وبشريط تقدم. */
  async function offerModels(status = null) {
    if (modelsCard || stopped) return;
    const s = status ?? (await modelsStatus());
    if (s.installed) {
      modelsKnown = true;
      return;
    }
    modelsCard = el('div', 'rd-tl-gate');
    modelsCard.setAttribute('role', 'dialog');
    const card = el('div', 'rd-tl-card');
    card.append(el('strong', null, 'الترجمة تحتاج ملفاتها على الجوال'));
    const line = el('span', 'rd-tl-line', `تحميل مرة واحدة (${formatBytes(s.expectedBytes)})، وبعدها تعمل الترجمة على الجهاز بلا خادم.`);
    const bar = el('div', 'progress-bar');
    bar.hidden = true;
    const fill = el('i');
    bar.append(fill);
    const dl = el('button', 'btn btn-primary', 'حمّل ملفات الترجمة');
    dl.type = 'button';
    const later = el('button', 'btn btn-secondary', 'لاحقًا');
    later.type = 'button';
    later.onclick = () => { postponed = true; closeModels(); };
    dl.onclick = async () => {
      dl.disabled = true;
      later.disabled = true;
      bar.hidden = false;
      line.textContent = 'جارٍ التحميل…';
      try {
        await downloadModels(({ received, total }) => {
          fill.style.width = `${Math.min(100, (received / Math.max(1, total)) * 100)}%`;
          line.textContent = `جارٍ التحميل… ${formatBytes(received)} من ${formatBytes(total)}`;
        });
        modelsKnown = true;
        disabledReason = null;
        closeModels();
        toast('ملفات الترجمة جاهزة');
        applyState();
      } catch {
        line.textContent = 'لم يكتمل التحميل. جرّب من جديد من الإعدادات ← الترجمة';
        dl.disabled = false;
        later.disabled = false;
        bar.hidden = true;
      }
    };
    card.append(line, bar, dl, later);
    modelsCard.append(card);
    root.append(modelsCard);
  }
  function closeModels() {
    modelsCard?.remove();
    modelsCard = null;
  }

  /** الحالة الحالية على كل الصفحات الظاهرة: الصور تتبدّل فورًا، والطابور يقف أو يكمل. */
  function applyState() {
    const on = isOn();
    root.classList.toggle('rd-tl-off', !on);
    for (const s of currentSegs) {
      if (!s.tl) continue;
      s.slots.forEach((_slot, index) => {
        if (s.tl.results.has(index) || s.tl.bubbles.has(index)) paint(s, index);
      });
    }
    if (on && currentSeg) {
      disabledReason = null;
      for (const s of currentSegs) if (s.tl) s.tl.queued = false;
      focus(currentSeg, currentSeg.current ?? 0, currentSegs);
    }
  }

  /** زرّ «ترجم/عربي» في الشريط: يقلب حالة هذا العمل (في «عند الطلب» للجلسة). */
  function toggle(segs, current) {
    currentSegs = segs;
    currentSeg = current ?? currentSeg;
    if (!enabled()) return;
    const on = !isOn();
    if (readTranslateSettings().mode === 'manual') {
      if (on) sessionWorks.add(ref);
      else sessionWorks.delete(ref);
    } else {
      // في «تلقائي» الزرّ يوقف العرض مؤقتًا لهذا العمل فقط
      if (on) sessionWorks.delete(`off:${ref}`);
      else sessionWorks.add(`off:${ref}`);
    }
    applyState();
    toast(on ? 'الترجمة العربية شغّالة لهذا العمل' : 'تعرض الأصل الآن');
  }

  /**
   * اخترت من ورقة «ترجم»: ذكية أو سريعة. يشغّل الترجمة إن كانت موقفة. ومن
   * سريعة إلى ذكية: الصفحات تُترجم من جديد (السريعة تبقى معروضة حتى تجهز الذكية).
   */
  function start(segs, current, speed) {
    currentSegs = segs;
    currentSeg = current ?? currentSeg;
    if (!enabled()) return;
    const upgraded = isOn() && speedOf(ref) === 'fast' && speed === 'smart';
    sessionSpeed.set(ref, speed === 'fast' ? 'fast' : 'smart');
    if (readTranslateSettings().mode === 'manual') sessionWorks.add(ref);
    else sessionWorks.delete(`off:${ref}`);
    if (upgraded) {
      for (const seg of currentSegs ?? []) {
        if (!seg.tl) continue;
        unqueue(seg);
        seg.tl.results.clear();
        seg.tl.failed.clear();
        seg.tl.tries.clear();
        seg.tl.queued = false;
      }
    }
    applyState();
    toast(speed === 'fast' ? 'ترجمة سريعة شغّالة لهذا العمل' : 'ترجمة ذكية شغّالة لهذا العمل');
  }

  /** حزمة خطوط لهذا العمل: صفحاته المترجمة تُرسم بها من عربيها المحفوظ، بلا ترجمة جديدة. */
  function setPack(segs, current, pack) {
    if (chosenPack(ref) === pack) return;
    choosePack(ref, pack);
    warmLetters(pack);
    currentSegs = segs;
    currentSeg = current ?? currentSeg;
    for (const seg of currentSegs ?? []) {
      if (!seg.tl) continue;
      unqueue(seg);
      seg.tl.results.clear();
      seg.tl.extra.clear();
      seg.tl.bubbles.clear();
      seg.tl.queued = false;
    }
    applyState();
  }

  function destroy() {
    stopped = true;
    stall.stop();
    unsubscribe();
    closeModels();
    // صفحات هذه الجلسة التي لم تبدأ تخرج من الطابور المشترك: عودتك للفصل تبدأها من جديد
    for (const seg of [...queued]) leave(seg);
    globalThis.removeEventListener?.('online', onOnline);
    // التفعيل واختيار ذكية/سريعة يبقيان حتى تخرج من صفحة العمل (`endWorkSession`)، لا من الفصل
  }

  return { attach, onImage, enqueue, focus, hold, toggle, start, speed: () => speedOf(ref), pack: () => packId(packOf(ref)), setPack, destroy, needs: needsTranslation, isOn, enabled };
}
