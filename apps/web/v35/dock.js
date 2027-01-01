import { createGlassLens } from './glass-lens.js';
import { liveAccent, sectionNavColor } from './appearance.js';
import { DUR, EASE } from './motion-system.js';
import { holdDepth, readDepth } from './page-motion.js';
/**
 * الشريط العائم: أربع وجهات ومبدّل الأقسام في قلبه، وانتقال الأقسام كطبقات.
 *
 * الأقسام ثلاث طبقات ثابتة الترتيب: السينما فوق، ثم الأنمي، ثم المانجا في القاع.
 * الأعلى يدخل من اليسار فوق الحالي، والحالي ينزاح قليلًا ويعتم؛ والنزول يكشف ما تحته. الضغط والسحب حركة واحدة (المالك، 1 يناير
 * 2027: رجع الانزلاق بعد يوم صار فيه الضغط تلاشيًا لم يطلبه، والسحب وحده ينزلق). وعلى الشاشة العريضة glideFrame.
 * القفز بين المانجا والسينما لا يظهر فيه الأنمي. كل الحركة transform وopacity على مؤقت واحد قابل للمقاطعة:
 * اختيار جديد في منتصف الحركة يكمل من موضعه، بلا قفزة ولا تراكم.
 *
 * المؤقت يُكمل نفسه بمهلة احتياطية: إن توقف rAF في WebView لا تبقى طبقة معلّقة.
 */

export const ORDER = ['manga', 'anime', 'cinema'];
/** اسم القسم بالعربية لقارئ الشاشة (sections.js محمي بحارس النطاق، فلا يُضاف إليه). */
const AR_NAMES = { manga: 'مانجا', anime: 'أنمي', cinema: 'سينما' };
// خفيف لا ثقيل: إزاحة وتعتيم قليلان، بلا ظل حافة (رأي المالك: «ثقيل و3D»). وأقصر من هذه المدة «أسرع من أن تُرى» (رأيه أيضًا)
export const T = { enter: DUR.big, exit: DUR.big, glide: DUR.expand };
export const SHIFT = 8;
export const DIM = 0.18;
/** إزاحة القسم على الشاشة العريضة، من عرض الطبقة. */
export const GLIDE = 4.5;
/** عتمة ستار المبدّل كما في core.css (.dock-scrim). */
export const SCRIM = 0.45;
const over = (a, b) => 1 - (1 - a) * (1 - b);

/** منحنى cubic-bezier كدالة زمن ← تقدّم (حل نيوتن ثم تنصيف عند الحاجة). */
export function bezier(x1, y1, x2, y2) {
  const cx = 3 * x1, bx = 3 * (x2 - x1) - cx, ax = 1 - cx - bx;
  const cy = 3 * y1, by = 3 * (y2 - y1) - cy, ay = 1 - cy - by;
  const X = (t) => ((ax * t + bx) * t + cx) * t;
  const Y = (t) => ((ay * t + by) * t + cy) * t;
  const dX = (t) => (3 * ax * t + 2 * bx) * t + cx;
  return (x) => {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    let t = x;
    for (let i = 0; i < 8; i++) {
      const err = X(t) - x;
      if (Math.abs(err) < 1e-6) return Y(t);
      const d = dX(t);
      if (Math.abs(d) < 1e-6) break;
      t -= err / d;
    }
    let lo = 0, hi = 1;
    t = x;
    for (let i = 0; i < 30; i++) {
      const v = X(t);
      if (Math.abs(v - x) < 1e-6) break;
      if (v < x) lo = t;
      else hi = t;
      t = (lo + hi) / 2;
    }
    return Y(t);
  };
}
export const easeOut = bezier(0.16, 1, 0.3, 1);
export const easeInOut = bezier(0.4, 0, 0.2, 1);
/** الذهاب والرجوع بمنحنى واحد متناظر وتسارع خفيف: الحركة نفسها بالعكس. */
export const easeSwap = bezier(0.32, 0, 0.24, 1);
const linear = (x) => x;
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const rank = (id) => ORDER.indexOf(id);

/** الطبقة المجاورة في اتجاه (+1 للأعلى، -1 للأسفل)، أو null عند الطرف. */
export function adjacent(id, step) {
  return ORDER[rank(id) + step] ?? null;
}

/** حركة الانتقال بين قسمين: الاتجاه ومدته ومنحناه، ومن يظهر فيه فقط. */
export function layerPlan(from, to) {
  const up = rank(to) > rank(from);
  return { up, duration: T.enter, ease: easeSwap, shown: [from, to] };
}

/**
 * لقطة الطبقات: لكل طبقة ظاهرة «تغطيتها» (0 خارج الشاشة يسارًا، 1 في مكانها).
 * إزاحة الطبقة وتعتيمها من أعلى طبقة فوقها؛ الظل على الحافة للطبقة التي تتحرك.
 */
export function layerFrame(cover) {
  const ids = ORDER.filter((id) => id in cover);
  const out = {};
  ids.forEach((id, i) => {
    const c = clamp(cover[id]);
    const above = ids.slice(i + 1).reduce((m, a) => Math.max(m, clamp(cover[a])), 0);
    out[id] = {
      x: -(1 - c) * 100 + SHIFT * above,
      dim: DIM * above,
      z: i + 1,
    };
  });
  return out;
}

/** القسمان يتبادلان الظهور معًا (كصفحتين في page-motion.js)، بإزاحة `travel` من العرض. لا لحظة معتمة بينهما. */
const blendFrame = (travel) => (cover) => {
  const ids = ORDER.filter((id) => id in cover);
  const out = {};
  ids.forEach((id, i) => {
    const c = clamp(cover[id]), above = ids.slice(i + 1).reduce((m, a) => Math.max(m, clamp(cover[a])), 0);
    out[id] = { x: travel * (above - (1 - c)) || 0, opacity: i ? c : 1, dim: above, z: i + 1 };
  });
  return out;
};
/** «تلاشٍ» (look.sections): في المكان، بلا إزاحة. */
export const fadeFrame = blendFrame(0);
/**
 * «انزلاق» على شاشة عريضة: الجهة نفسها والترتيب نفسه، بإزاحة قصيرة يتبادل فيها القسمان الظهور معًا. الانزلاق بعرض الشاشة كله يقطع في
 * الإطار الواحد على 60Hz نحو 105 بكسل على شاشة 1440 و150 على 1920 (وعلى الجوال 19): كل إطار يصل في وقته والعين ترى قفزات،
 * فلا يكشفها عدّاد إطارات (المالك، 1 يناير 2027: «في البي سي قفزات حتى ممكن القياسات ما تجيبها»). وهنا 5 إلى 7 بكسل.
 */
export const glideFrame = blendFrame(GLIDE);

/** التغطية التي ينتهي إليها الانتقال إلى `to` من الطبقات الظاهرة الآن. */
export function targetCover(cover, to) {
  const next = {};
  for (const id of Object.keys(cover)) next[id] = rank(id) > rank(to) ? 0 : cover[id];
  next[to] = 1;
  return next;
}

/** طبقة جديدة تدخل اللقطة: فوق الكل تبدأ خارج الشاشة، وتحت الكل تبدأ في مكانها. */
export function admit(cover, to) {
  if (to in cover) return { ...cover };
  const ranks = Object.keys(cover).map(rank);
  const start = ranks.length && rank(to) < Math.min(...ranks) ? 1 : 0;
  return { ...cover, [to]: start };
}

/** القسم الظاهر فعلًا: أعلى طبقة مكتملة التغطية. */
export function settledSection(cover) {
  return ORDER.filter((id) => (cover[id] ?? 0) >= 1).pop() ?? ORDER.find((id) => id in cover);
}


/**
 * فيزياء الحبّة الزجاجية: نابض بكتلة وسرعة (لا منحنى ثابت). يبدأ من موضع وسرعة
 * حاليين — فالضغطة الجديدة في منتصف الحركة تكمل من حيث الحبّة وبسرعتها — ويستقر
 * عند الهدف بتجاوز صغير. الوحدات px وms. يعيد عيّنات {t,x,v} كل 8ms حتى الاستقرار.
 */
export function springPath(x0, v0, x1, { omega = 0.019, zeta = 0.78, step = 8, max = 1000 } = {}) {
  const out = [{ t: 0, x: x0, v: v0 }];
  let x = x0, v = v0, t = 0;
  const sub = 4, dt = step / sub;
  while (t < max) {
    for (let i = 0; i < sub; i++) {
      const a = -2 * zeta * omega * v - omega * omega * (x - x1);
      v += a * dt;
      x += v * dt;
    }
    t += step;
    out.push({ t, x, v });
    if (Math.abs(x - x1) < 0.15 && Math.abs(v) < 0.004) break;
  }
  out[out.length - 1] = { t, x: x1, v: 0 };
  return out;
}
/** موضع وسرعة الحبّة في مسار عند زمن مضى. */
export function sampleAt(path, t) {
  if (t <= 0) return path[0];
  const last = path[path.length - 1];
  if (t >= last.t) return last;
  const i = path.findIndex((s) => s.t >= t);
  const a = path[i - 1], b = path[i];
  const k = (t - a.t) / (b.t - a.t);
  return { t, x: a.x + (b.x - a.x) * k, v: a.v + (b.v - a.v) * k };
}
/** تمطّط الحبّة باتجاه حركتها بقدر سرعتها، وتنضغط عموديًا بالقدر نفسه تقريبًا (حجم ثابت). */
export function stretchOf(v) {
  const sx = 1 + Math.min(0.42, Math.abs(v) * 0.17);
  return { sx, sy: 1 / Math.sqrt(sx) };
}

/** مؤقت واحد قابل للإلغاء، يكمل نفسه بمهلة احتياطية. */
export function tween({ duration, ease = linear, update, done, raf = globalThis.requestAnimationFrame?.bind(globalThis), now = () => globalThis.performance?.now?.() ?? Date.now(), timer = globalThis.setTimeout?.bind(globalThis), clear = globalThis.clearTimeout?.bind(globalThis) }) {
  let live = true;
  const start = now();
  const finish = () => {
    if (!live) return;
    live = false;
    clear?.(guard);
    update(1, 1);
    done?.();
  };
  const step = () => {
    if (!live) return;
    const t = duration > 0 ? clamp((now() - start) / duration) : 1;
    if (t >= 1) return finish();
    update(ease(t), t);
    raf?.(step);
  };
  const guard = timer?.(finish, duration + 120);
  if (!raf || duration <= 0) finish();
  else raf(step);
  return {
    cancel() {
      live = false;
      clear?.(guard);
    },
    finish,
  };
}

/** اهتزاز خفيف عبر Capacitor إن وُجد، وإلا اهتزاز المتصفح؛ بلا أثر حيث لا يدعمان. */
export function haptic(kind = 'light') {
  try {
    const h = globalThis.Capacitor?.Plugins?.Haptics;
    if (h?.impact) return void h.impact({ style: kind === 'medium' ? 'MEDIUM' : 'LIGHT' }).catch?.(() => {});
    if (h?.selectionChanged) return void h.selectionChanged();
    globalThis.navigator?.vibrate?.(kind === 'medium' ? 12 : 6);
  } catch {
    // الاهتزاز تجميل فقط
  }
}

/**
 * إيقاف الحركة: إعداد النظام «تقليل الحركة»، أو إعداد التطبيق (<html data-motion="off">).
 * يعني انتقالًا فوريًا نظيفًا بلا أي مدة، لا حركة أخف ولا انتظارًا يعوّضها.
 */
export const isReduced = () =>
  globalThis.document?.documentElement?.dataset?.motion === 'off' ||
  (globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false);
/** الشاشة ذات القائمة الجانبية (wide.css). */
export const isWide = () => globalThis.matchMedia?.('(min-width: 1024px)').matches ?? false;
const cssEase = { swap: 'cubic-bezier(0.32, 0, 0.24, 1)', out: 'cubic-bezier(0.16, 1, 0.3, 1)', inOut: 'cubic-bezier(0.4, 0, 0.2, 1)', linear: 'linear' };
const clockNow = () => globalThis.performance?.now?.() ?? Date.now();
const SAMPLES = 7;

/**
 * محرّك حركة واحد بلغة الإطارات: `frameAt(e)` يعيد لكل عنصر خصائصه (transform وopacity فقط)
 * عند تقدّم e. حيث تتوفر Web Animations تُبنى الحركة إطارات مفتاحية تُسلَّم للمركّب (GPU):
 * تجري بمعدّل الشاشة (120Hz) ولا تتأثر بانشغال الخيط الرئيسي برسم قسم أو صفحة.
 * وحيث لا تتوفر (اختبارات) تُرسم بالمؤقت. التقدّم الحالي يُحسب من زمن الحركة نفسها والمنحنى نفسه،
 * فالمقاطعة تبدأ من الموضع الفعلي بلا قراءة من الشاشة. لا من الساعة: جوال مشغول يبدأ الحركة متأخرة عن إنشائها،
 * فالساعة تسبق الظاهر.
 */
function drive({ frameAt, e0 = 0, e1 = 1, duration, ease = easeOut, easing = cssEase.out, done, samples = SAMPLES }) {
  const initial = frameAt(e0);
  const els = [...initial.keys()];
  const waapi = els.length > 0 && els.every((el) => typeof el.animate === 'function');
  const t0 = clockNow();
  let live = true, anims = [], fallback = null, guard = null;
  const elapsed = () => {
    if (!anims[0] || !('currentTime' in anims[0])) return clockNow() - t0;
    return typeof anims[0].currentTime === 'number' ? anims[0].currentTime : 0; // null: لم تبدأ بعد
  };
  const at = () => e0 + (e1 - e0) * ease(clamp(duration > 0 ? elapsed() / duration : 1));
  const apply = (frame) => {
    for (const [el, style] of frame) for (const [k, v] of Object.entries(style)) el.style[k] = v;
  };
  const stop = (e) => {
    apply(frameAt(e)); // الخاصية المضمّنة أولًا ثم إلغاء الحركة: لا وميض بينهما
    for (const a of anims) a.cancel();
    anims = [];
    fallback?.cancel();
    clearTimeout(guard);
  };
  const finish = () => {
    if (!live) return;
    live = false;
    stop(e1);
    done?.();
  };
  if (duration <= 0) {
    finish();
  } else if (waapi) {
    const frames = Array.from({ length: samples }, (_, i) => i ? frameAt(e0 + ((e1 - e0) * i) / (samples - 1)) : initial);
    for (const el of els) {
      const keys = frames.map((f, i) => ({ ...f.get(el), offset: i / (samples - 1) }));
      const same = keys.every((k) => Object.keys(k).every((p) => p === 'offset' || k[p] === keys[0][p]));
      if (same) {
        apply(new Map([[el, frames[0].get(el)]]));
        continue;
      }
      anims.push(el.animate(keys, { duration, easing, fill: 'both' }));
    }
    if (anims.length) anims[0].onfinish = finish;
    // إن توقف مؤقت الحركة في WebView لا تبقى معلّقة. وإن كانت تجري لكنها بدأت متأخرة تُترك تكمل: إنهاؤها من الساعة
    // كان يقطعها في منتصفها، فيقفز الشريط ويبتعد التحديد عن زره (حتى 6px على جوال مشغول)
    let seen = -1;
    const watch = () => {
      const now = elapsed();
      if (now >= duration || now <= seen) return finish();
      seen = now;
      guard = setTimeout(watch, duration - now + 150);
    };
    guard = setTimeout(watch, duration + 150);
    if (!anims.length) finish();
  } else {
    fallback = tween({ duration, ease, update: (k) => live && apply(frameAt(e0 + (e1 - e0) * k)), done: finish });
  }
  return {
    /** أوقف الآن وثبّت الموضع الحالي؛ يعيد التقدّم الذي وصلته. */
    halt() {
      if (!live) return e1;
      live = false;
      const e = at();
      stop(e);
      return e;
    },
    finish,
    get progress() { return live ? at() : e1; },
    get live() { return live; },
  };
}

/**
 * طبقات الأقسام فوق رئيسياتها. `views` رئيسية كل قسم، و`host` الصفحة التي تحويها،
 * و`label` خانة اسم القسم تحت الشعار (يتبدّل مع الحركة)، و`wordOf(id)` نصه. و`onStandby(view, y)`: قسم جُهّز خارج الشاشة.
 */
export function createLayers({ views, host, current, label, wordOf = (id) => id.toUpperCase(), onSettle, onStandby, reduced = isReduced, wide = isWide, style = () => 'slide', onEnter = null, timing = {} }) {
  let section = current;
  let cover = null; // null = لا انتقال جارٍ
  let start = null, goal = null, motion = null, words = null;
  let offsets = {};
  let kind = 'slide'; // slide الطبقة بعرضها (الجوال، وكل سحب) · glide الشاشة العريضة · fade اختيار المستخدم. يُحسم عند أول الانتقال ولا يتبدّل في وسطه
  const frameOf = (cover) => ({ slide: layerFrame, glide: glideFrame, fade: fadeFrame })[kind](cover);
  let standby = false;
  let pageViews = null, restorePage = null, queued = null, pageDrag = null;
  const viewOf = (id) => (pageViews ?? views)[id];
  const fade = label ?? null;
  // الترويسة جزء من أعلى الصفحة: قسمان في أعلاهما تبقى ثابتة وتتبدل كلمتها وحدها. وإن كان أحدهما نازلًا فترويسة أعلى
  // الصفحة تخص الآخر وحده: تخرج معه أو تدخل معه. وكلاهما نازل: لا ترويسة أصلًا (بلاغ المالك، 30 ديسمبر 2026: كانت
  // «VANTARA» تومض أول الحركة وآخرها وهو نازل، لأن التبديل يعيد الصفحة لأعلاها).
  const header = host.querySelector?.(':scope > .header') ?? null;
  let headerFrom = 1;
  // ستار المبدّل يُسلَّم للطبقات لحظة الاختيار ([البداية، النهاية] لكل طبقة): الخارجة تغادر معتمة كما هي، والداخلة تصل مضيئة.
  // كان يُرفع عن الشاشة كلها أثناء الحركة، فيخفت القسم الخارج عند الفتح ثم يضيء وهو يغادر (بلاغ المالك، 30 ديسمبر 2026)
  let veil = {};
  const veilAt = (id, e) => (veil[id] ? veil[id][0] + (veil[id][1] - veil[id][0]) * e : 0);
  const isDown = (id) => (id === section ? savedScroll : scrolls[id] ?? 0) > 8;
  const headerOwner = () => {
    if (pageViews || !words) return 'both';
    const [leaving, entering] = [isDown(section), isDown(words.to)];
    return !leaving && !entering ? 'both' : !leaving ? section : !entering ? words.to : null;
  };

  const dimOf = (v) => v.querySelector(':scope > .layer-dim');

  /** خصائص كل عنصر عند تقدّم e من start إلى goal. */
  const frameAt = (e) => {
    const out = new Map();
    const now = {};
    for (const id of Object.keys(goal)) now[id] = start[id] + (goal[id] - start[id]) * e;
    if (reduced()) {
      for (const id of Object.keys(now)) {
        out.set(viewOf(id), { transform: `translate3d(0,${offsets[id] ?? 0}px,0)`, opacity: id === words.to ? String(e) : '1' });
      }
    } else {
      for (const [id, f] of Object.entries(frameOf(now))) {
        out.set(viewOf(id), { transform: `translate3d(${f.x.toFixed(3)}%,${offsets[id] ?? 0}px,0)`, opacity: (f.opacity ?? 1).toFixed(3) });
        const dim = dimOf(viewOf(id));
        if (dim) out.set(dim, { opacity: over(f.dim, veilAt(id, e)).toFixed(3) });
      }
    }
    const owner = headerOwner();
    if (header && owner !== 'both') {
      // تتبع صفحتها يمينًا ويسارًا، وتظهر أو تختفي قبل أن تغطيها الصفحة الأخرى أو تنكشف
      const x = owner && !reduced() ? frameOf(now)[owner]?.x ?? 0 : 0;
      const gone = headerFrom * (1 - Math.min(1, Math.max(0, e) / 0.35));
      const come = owner === words.to ? Math.min(1, Math.max(0, (e - 0.3) / 0.6)) : 0;
      out.set(header, { transform: `translate3d(${x.toFixed(3)}%,0,0)`, opacity: Math.max(gone, come).toFixed(3) });
    } else if (header) out.set(header, { transform: 'translate3d(0,0,0)', opacity: (headerFrom + (1 - headerFrom) * Math.min(1, Math.max(0, e))).toFixed(3) });
    const word = owner === 'both' || !words ? null : wordOf(owner ?? words.to);
    if (fade) for (const [el, s] of word ? fade.frame(word, word, 0) : fade.frame(wordOf(words.from), wordOf(words.to), e, kind === 'fade' ? 0 : rank(words.to) > rank(words.from) ? 1 : -1)) out.set(el, s);
    return out;
  };
  const coverAt = (e) => {
    const now = {};
    for (const id of Object.keys(goal)) now[id] = start[id] + (goal[id] - start[id]) * e;
    return now;
  };

  /** `y`: موضع تمرير الطبقة. العتمة بارتفاع الشاشة داخلها، فتنزل معه وإلا بقيت فوق ما يُرى. */
  const mount = (id, y = 0) => {
    const v = viewOf(id);
    v.classList.remove('layer-standby');
    v.removeAttribute('aria-hidden');
    v.hidden = false;
    if (!dimOf(v)) {
      const dim = document.createElement('div');
      dim.className = 'layer-dim';
      dim.setAttribute('aria-hidden', 'true');
      v.append(dim);
    }
    dimOf(v).style.translate = y ? `0 ${y}px` : '';
  };
  const order = () => {
    const ids = ORDER.filter((id) => id in cover);
    ids.forEach((id, i) => (viewOf(id).style.zIndex = String(i + 1)));
  };

  /**
   * الطبقات بارتفاع الشاشة لا بطول الصفحة: طبقة بآلاف البكسلات يرسمها كرت الشاشة صورة ضخمة
   * لكل إطار (إطار واحد في الثانية على الجهاز). موضع القارئ يُحفظ داخل طبقته (scrollTop)،
   * ويُستعاد للصفحة إن رجع للقسم نفسه.
   */
  let savedScroll = 0;
  // عمق بنر الرئيسية مربوط بتمرير الصفحة، والتبديل يعيد الصفحة لأعلاها: بلا تثبيت يعود البنر الخارج مضيئًا
  // فجأة، والداخل يقفز إلى عمقه بعد الحركة. لكل قسم شكل بنره كما تركه القارئ.
  const depths = {};
  let released = [];
  const hold = (id) => { if (!pageViews && depths[id]?.length) released.push(holdDepth(depths[id])); };
  const scrolls = {}; // موضع القارئ في كل قسم
  // موضع الصفحة بدقة كسرية: offsetTop يقرّب لعدد صحيح، والترويسة بالمساحة الآمنة كسرية (بكسل أو اثنان)
  // ويُقاس من أسفل الترويسة لا من موضع الصفحة الحالية: هامش أول عنصر في صفحة (6px في المانجا) يتسرّب
  // خارجها في التدفق العادي، فموضع صفحة لا يصلح لغيرها؛ والحشوة تبقي هامش كل صفحة داخلها هي
  const topOf = (v) => {
    const header = host.querySelector?.(':scope > .header');
    const h = host.getBoundingClientRect?.();
    const r = (header ?? v).getBoundingClientRect?.();
    if (!r || !h || !(r.height || r.top || h.top)) return v.offsetTop || 0;
    const position = header ? globalThis.getComputedStyle?.(header)?.position : null;
    if (position === 'fixed') return r.bottom;
    // اللاصقة (سينما الكمبيوتر بعد التمرير) تبقى أعلى الشاشة بينما يعلو المضيف: طرحه منها كان يضيف التمرير
    // إلى الحشوة مرة ثانية فتقفز الصفحة الخارجة لأسفل بمقدار ما تمرّره صاحبها
    if (position === 'sticky') return Math.min(r.bottom, r.bottom - h.top);
    return (header ? r.bottom : r.top) - h.top;

  };
  const enterLayering = (to) => {
    if (pageViews) return;
    const top = topOf(views[section]);
    const scrollY = globalThis.scrollY || 0;
    savedScroll = scrollY;
    scrolls[section] = scrollY;
    // نازل: ترويسته فوق الشاشة لا عليها، فلا تظهر حين تعود الصفحة لأعلاها
    depths[section] = scrollY > 0 ? readDepth(views[section]) : null;
    headerFrom = scrollY > 8 ? 0 : 1;
    // وما لم تظهر لا تُلمس: زر القائمة تحت الإصبع ولا يُرى
    if (header) { header.style.opacity = String(headerFrom); header.inert = !headerFrom; }
    host.style.minHeight = `${globalThis.innerHeight || 0}px`;
    host.style.setProperty('--layer-top', `${top}px`);
    host.classList.add('layering');
    offsets = {};
    if (scrollY > 0) {
      hold(section);
      globalThis.scrollTo?.({ top: 0, behavior: 'instant' });
      views[section].scrollTop = scrollY; // الحشوة بارتفاع الترويسة: المحتوى في موضعه نفسه على الشاشة
    }
  };

  /**
   * القسم الظاهر فعلًا هو المرجع، لا آخر ما أُبلغنا به: إبلاغ يصل أثناء حركة (sync) كان يضيع، فيُجهَّز القسم الظاهر نفسه كأنه
   * غائب ويصير شفافًا: رئيسية سوداء كلها خلف المبدّل (صورة المالك، 31 ديسمبر 2026، 6:39).
   */
  const heal = () => { if (!cover && !pageViews) section = Object.keys(views).find((id) => views[id].hidden === false) ?? section; };

  const dropStandby = () => {
    if (!standby) return;
    standby = false;
    for (const v of Object.values(views)) { v.classList.remove('layer-standby'); v.removeAttribute('aria-hidden'); }
    if (!cover) host.classList.remove('layer-ready');
  };

  const settle = () => {
    const shown = settledSection(cover);
    // كتابة scrollTop بعد كل تعديل للأسلوب تفرض تخطيطًا كاملًا لكل قسم، حتى القسم النائم.
    for (const id of Object.keys(cover)) {
      if ((id === section ? savedScroll : scrolls[id]) > 0) views[id].scrollTop = 0;
    }
    for (const [id, v] of Object.entries(views)) {
      v.hidden = id !== shown;
      v.classList.remove('layer-standby');
      v.removeAttribute('aria-hidden'); // النائم يخفيه content-visibility عن شجرة الوصول
      v.style.transform = '';
      v.style.zIndex = '';
      v.style.opacity = '';
      v.querySelectorAll(':scope > .layer-dim').forEach((n) => n.remove());
    }
    restorePage?.();
    restorePage = pageViews = null;
    standby = false;
    host.classList.remove('layering', 'layer-ready');
    host.style.removeProperty('min-height');
    host.style.removeProperty('--layer-top');
    const from = section;
    section = shown;
    cover = start = goal = motion = words = null;
    kind = 'slide';
    offsets = {};
    veil = {};
    fade?.rest(wordOf(shown));
    if (header) { header.style.opacity = header.style.transform = ''; header.inert = false; }
    headerFrom = 1;
    // رجع للقسم نفسه (سحب أُلغي أو اختيار عُكس): يعود القارئ لموضعه
    const back = shown === from ? savedScroll : scrolls[shown] ?? 0;
    if (back > 0) globalThis.scrollTo?.({ top: back, behavior: 'instant' });
    for (const undo of released.splice(0).reverse()) undo();
    savedScroll = 0;
    onSettle?.(shown, from);
    const next = queued;
    queued = null;
    if (next && next !== shown) api.go(next);
  };

  /** ثبّت هدفًا جديدًا من الموضع الحالي (توقف الحركة الجارية حيث هي). */
  const aim = (to, dim = 0) => {
    let shownWord = section, reached = words?.e ?? 0;
    if (motion) {
      const e = (reached = motion.halt());
      cover = coverAt(e);
      if (header) headerFrom = header.style.opacity === '' ? headerFrom : Number(header.style.opacity);
      shownWord = e >= 0.5 ? words.to : words.from;
    } else if (words) {
      shownWord = words.e >= 0.5 ? words.to : words.from;
    }
    motion = null;
    if (!cover) {
      enterLayering(to);
      cover = { [section]: 1 };
    }
    words = { from: shownWord, to, e: 0 };
    veil = Object.fromEntries(Object.keys(cover).map((id) => { const v = over(veilAt(id, reached), dim); return [id, [v, id === to ? 0 : v]]; }));
    if (!pageViews) headerFrom *= 1 - dim;
    cover = admit(cover, to);
    if (to !== section && (scrolls[to] ?? 0) > 0) hold(to);
    if (!pageViews) mount(section, savedScroll);
    if (to !== section) {
      // القسم يدخل بموضع قارئه من أول إطار، ضغطًا كان أو سحبًا (السحب كان يدخله من أعلاه ثم يقفز عند نهايته)
      mount(to, scrolls[to]);
      onEnter?.(to, scrolls[to] ?? 0);
      if (scrolls[to] > 0) viewOf(to).scrollTop = scrolls[to];
    }
    order();
    start = { ...cover };
    goal = targetCover(cover, to);
  };

  const run = (duration, ease, easing, from = 0, to = 1) => {
    const span = Math.abs(to - from);
    const r = reduced();
    const m = drive({
      frameAt: (e) => {
        if (words) words.e = e;
        return frameAt(e);
      },
      e0: from,
      e1: to,
      duration: r ? 0 : duration * Math.max(0.35, span), // إيقاف الحركة: فوري تمامًا
      ease: r ? linear : ease,
      easing: r ? cssEase.linear : easing,
      done: () => {
        cover = coverAt(to);
        settle();
      },
    });
    if (m.live) motion = m;
  };

  const api = {
    get section() { return section; },
    get moving() { return Boolean(cover || pageDrag); },
    /** القسم الذي تتجه إليه الحركة الجارية (أو null). */
    get target() { return words?.to ?? null; },
    /** الإصبع ما زال يمسك الطبقات (سحب لم يُفلت). */
    get held() { return Boolean(pageDrag || (words && !motion)); },
    /**
     * جهّز الأقسام الأخرى قبل الاختيار (عند فتح المبدّل أو لمسه): تُبنى وتُرسم وهي مخفية
     * خارج الشاشة، فلا يدفع الانتقال كلفة أول رسم في إطاره الأول.
     */
    prepare() {
      if (cover || standby) return;
      heal();
      standby = true;
      const top = topOf(views[section]);
      host.classList.add('layer-ready');
      host.style.setProperty('--layer-top', `${top}px`);
      // تبقى hidden في نظر بقية الكود (البانر لا يدور، والتحميل لا يظن أنها ظاهرة)؛ CSS يخطّطها
      for (const [id, v] of Object.entries(views)) {
        if (id === section) continue;
        v.classList.add('layer-standby');
        // المجهّز شفاف لا مخفي (core.css: لا خاصية موروثة تنقلب عند الدخول): قارئ الشاشة لا يصله
        v.setAttribute('aria-hidden', 'true');
        onStandby?.(v, scrolls[id] ?? 0);
      }
    },
    /** لم يُختر شيء: أعِد الأقسام المجهّزة لنومها. */
    unprepare: () => dropStandby(),
    /** انتقل إلى قسم؛ مقاطعة الحركة الجارية تكمل من موضعها. `home`: أين تُركت رئيسية القسم الحالي حين غادرها إلى `outgoing`. `dim`: عتمة ستار المبدّل لحظة الاختيار (dock.takeScrim). */
    go(to, { outgoing = null, scrollY = 0, home = null, dim = 0 } = {}) {
      if (!views[to]) return;
      pageDrag = null;
      // The same layer model owns this transition. Rapid choices keep only
      // the latest destination; never snap the outgoing document away.
      if (pageViews) { queued = to; return; }
      if (!outgoing) heal();
      if (home !== null) scrolls[section] = home; // غادر رئيسية القسم إلى صفحة عمل، ومنها إلى قسم آخر
      if (outgoing && to !== section && !reduced()) {
        const previous = { style: outgoing.getAttribute('style'), home: outgoing.getAttribute('data-home'), scroll: outgoing.scrollTop };
        const css = globalThis.getComputedStyle?.(outgoing);
        if (css) {
          // getComputedStyle حيّ. قراءة متغيّر بعد كتابة سابقه تفرض إعادة حساب الصفحة لكل لون.
          const palette = [];
          for (const name of css) if (name.startsWith('--')) palette.push([name, css.getPropertyValue(name)]);
          const color = css.backgroundColor === 'rgba(0, 0, 0, 0)'
            ? globalThis.getComputedStyle(outgoing.closest('.app')).backgroundColor : css.backgroundColor;
          for (const [name, value] of palette) outgoing.style.setProperty(name, value);
          outgoing.style.backgroundColor = color;
        }
        outgoing.dataset.home = section; // its content keeps the old section identity
        outgoing.classList.add('page-leaving');
        host.classList.add('section-page-layer');
        outgoing.scrollTop = Math.max(0, scrollY);
        pageViews = { [section]: outgoing, [to]: host };
        restorePage = () => {
          for (const node of [outgoing, host]) {
            node.querySelectorAll(':scope > .layer-dim').forEach(n => n.remove());
            node.style.transform = ''; node.style.zIndex = ''; node.style.opacity = '';
          }
          outgoing.classList.remove('page-leaving');
          host.classList.remove('section-page-layer');
          host.scrollTop = 0;
          if (previous.style === null) outgoing.removeAttribute('style'); else outgoing.setAttribute('style', previous.style);
          if (previous.home === null) delete outgoing.dataset.home; else outgoing.dataset.home = previous.home;
          outgoing.scrollTop = previous.scroll;
        };
      }
      if (!cover && to === section) return dropStandby();
      if (pageViews) mount(section, Math.max(0, scrollY));
      if (!cover) kind = style() === 'fade' ? 'fade' : wide() ? 'glide' : 'slide';
      const topBefore = cover ? Math.max(...Object.keys(cover).map(rank)) : rank(section);
      aim(to, dim);
      const up = rank(to) > topBefore || (rank(to) === topBefore && start[to] < 1);
      const delta = Math.max(...Object.keys(goal).map((id) => Math.abs(goal[id] - start[id])));
      // التبادل كتبديل الصفحات: بمدتها ومنحناها
      if (kind !== 'slide') run(T.glide * Math.max(delta, 0.35), easeInOut, cssEase.inOut);
      else run((up ? timing.enter ?? T.enter : timing.exit ?? T.exit) * Math.max(delta, 0.35), easeSwap, cssEase.swap);
      dropStandby();
    },
    /** سحب بالإصبع: يثبّت الهدف ثم يتبع التقدّم 0..1. */
    drag(to, p) {
      if (!views[to]) return;
      if (pageViews || pageDrag) { pageDrag = to; return; }
      if (!words) heal();
      if (!words || words.to !== to || motion) aim(to);
      const e = clamp(p);
      words.e = e;
      for (const [el, style] of frameAt(e)) for (const [k, v] of Object.entries(style)) el.style[k] = v;
    },
    /** إفلات: يكمل للهدف، أو يرجع بلطف لما كان. */
    release(commit) {
      if (pageDrag) {
        const to = pageDrag; pageDrag = null;
        if (commit) api.go(to);
        return;
      }
      if (!words) return dropStandby();
      const e = words.e;
      run(commit ? T.enter : T.exit, easeSwap, cssEase.swap, e, commit ? 1 : 0);
    },
    /** قسم تغيّر من خارج المبدّل (فتح عمل من إضافة): لا حركة، فقط الحالة. */
    sync(id) {
      if (!cover && views[id]) section = id;
    },
    /** أنهِ فورًا (اختبارات، أو مغادرة الصفحة). */
    finish() {
      queued = pageDrag = null;
      if (motion) motion.finish();
      else if (cover) settle();
      dropStandby();
    },
  };
  return api;
}

/**
 * اسم القسم تحت الشعار: القديم والجديد معًا بتقدّم الحركة نفسه، كلٌّ يمشي مع طبقته. مجموع ظهورهما ثابت فلا يخلو مكانهما
 * (كان القديم يختفي في النصف الأول ثم يظهر الجديد في الثاني). يعطي خصائص الإطار لـ createLayers.
 */
const WORD = 10;
export function createCrossfade(slot) {
  const make = () => {
    const s = document.createElement('span');
    s.className = 'brand-word';
    return s;
  };
  const a = slot.querySelector('.brand-word') ?? slot.appendChild(make());
  const b = make();
  b.setAttribute('aria-hidden', 'true');
  b.style.opacity = '0';
  slot.append(b);
  return {
    /** خصائص الكلمتين عند e (للحركة المركّبة). `dir`: 1 طبقة أعلى تدخل من اليسار، و-1 الحالية تخرج إليه، و0 في مكانهما. */
    frame(fromText, toText, e, dir = 1) {
      if (a.textContent !== fromText) a.textContent = fromText;
      if (b.textContent !== toText) b.textContent = toText;
      const p = clamp(e);
      return new Map([
        [a, { opacity: (1 - p).toFixed(3), transform: `translateX(${(WORD * dir * p).toFixed(2)}px)` }],
        [b, { opacity: p.toFixed(3), transform: `translateX(${(-WORD * dir * (1 - p)).toFixed(2)}px)` }],
      ]);
    },
    /** الحالة الساكنة: كلمة واحدة في مكانها. */
    rest(text) {
      a.textContent = text;
      a.style.opacity = '';
      a.style.transform = '';
      b.style.opacity = '0';
      b.style.transform = '';
    },
  };
}

/**
 * الشريط المقسوم: ثلاث كبسولات عائمة مستقلة متساوية.
 *   اليمنى: الرئيسية واكتشف · الوسطى: مبدّل الأقسام · اليسرى: مكتبتي والأصدقاء.
 *
 * المؤشر دائرة داخل كل كبسولة تنقّل، لا يغادرها ولا يمر فوق المبدّل أبدًا:
 *   - داخل الكبسولة: تنزلق بنابض (springPath) وتتمطّط بسرعتها، وتُسحب بالإصبع.
 *   - بين الكبسولتين: تنكمش القديمة وتتلاشى في مكانها، والجديدة تكبر في مكانها، والكبر
 *     يبدأ قبل نهاية الانكماش فتُقرأ حركة واحدة منتقلة لا اختفاءً ثم ظهورًا.
 * المبدّل: الكبسولات نفسها تتحول إلى المانجا والأنمي والسينما، طبقات تنفتح من المنتصف
 * للخارج: «مانجا» تنزلق من اليسار إلى اليمين، و«سينما» من اليمين إلى اليسار، و«أنمي»
 * تحل محل المربعات في مكانها. كل الحركة transform وopacity على المركّب.
 * ومن أوقف الحركة: كل شيء فوري، بلا أي مدة.
 */
export function createDock({ bar, scrim, current, onPrepare, onClose, onDragStart, onDrag, onDragEnd, onNavigate, reduced = isReduced }) {
  const sw = bar.querySelector('.dock-switch');
  const caps = [...bar.querySelectorAll('.dock-cap--nav')];
  const opts = [...bar.querySelectorAll('.dock-opt')];
  const squares = [...sw.querySelectorAll('.dock-sq')];
  const sectionIcons = [...sw.querySelectorAll('.dock-section-icon')];
  const brandDock = bar.classList.contains('brand-dock');
  const navs = [...bar.querySelectorAll('.dock-cap--nav .nav')];
  const capOf = (page) => caps.find((c) => c.querySelector(`.nav[data-page="${page}"]`)) ?? null;
  // توحيد المحتوى: الشريط سطح واحد متصل، ومؤشر واحد على مستواه ينزلق بين الوجهات الأربع
  // (بدل «انكماش هنا وكبر هناك» الذي صُمّم للكبسولات المنفصلة)
  let barInd = bar.querySelector(':scope > .dock-ind');
  if (!barInd && bar.ownerDocument) {
    barInd = bar.ownerDocument.createElement('span');
    barInd.className = 'dock-ind';
    barInd.setAttribute('aria-hidden', 'true');
    bar.prepend(barInd);
  }
  const unified = () => Boolean(bar.closest?.('[data-content="unified"]'));
  const indOf = (cap) => (cap === bar ? barInd : cap?.querySelector('.cap-ind') ?? null);
  let open = false, section = current, dragged = 0, activePage = null;
  // Glass (خيار المظهر): العدسة السائلة (v9) ترسم التحديد وتستقبل اللمس بدل الدائرة. الحالة والتنقل هنا كما هما.
  let lens = null;
  const glassOn = () => !brandDock && bar.ownerDocument?.documentElement?.dataset?.material === 'glass';
  const indState = new Map(); // cap → { x, anims, path, start }

  const anim = (el, keys, opts) => (typeof el?.animate === 'function' ? el.animate(keys, opts) : null);
  const still = () => reduced();

  // ── المؤشر ───────────────────────────────────────────────
  /**
   * مركز الحبر المرسوم في الأيقونة لا مركز صندوقها: البيت مثلًا رسمه أدنى من مركز مربعه. يُحسب بوحدات
   * التخطيط (لا يتأثر بتحويلات المبدّل المفتوح)، مع إزاحة المحاذاة البصرية لكل أيقونة (--ox/--oy/--os).
   */
  const inkOffset = (nav) => {
    const svg = nav.querySelector?.('svg');
    const bb = svg?.getBBox?.();
    const vb = svg?.viewBox?.baseVal;
    if (!bb || !vb?.width || !svg.clientWidth) return [0, 0];
    const cs = getComputedStyle(svg);
    const os = parseFloat(cs.getPropertyValue('--os')) || 1;
    const k = (svg.clientWidth / vb.width) * os;
    return [
      (bb.x + bb.width / 2 - (vb.x + vb.width / 2)) * k + (parseFloat(cs.getPropertyValue('--ox')) || 0),
      (bb.y + bb.height / 2 - (vb.y + vb.height / 2)) * k + (parseFloat(cs.getPropertyValue('--oy')) || 0),
    ];
  };
  const slotCenter = (nav) => {
    // بدقة كسرية (offsetLeft يقرّب لعدد صحيح فتنزاح الحلقة نصف بكسل)، وبإلغاء تحجيم الجسم أثناء فتح المبدّل
    const body = nav.parentElement;
    if (nav.offsetWidth && body?.offsetWidth) {
      const b = body.getBoundingClientRect();
      const r = nav.getBoundingClientRect();
      const k = b.width / body.offsetWidth || 1;
      return (r.left - b.left + r.width / 2) / k + inkOffset(nav)[0];
    }
    const cap = nav.closest('.dock-cap');
    const c = cap.getBoundingClientRect();
    const r = nav.getBoundingClientRect();
    return r.left - c.left - (cap.clientLeft || 0) + r.width / 2;
  };
  /** مركز الوجهة على مستوى الشريط كله (للمؤشر الواحد في توحيد المحتوى). */
  const barCenter = (nav) => {
    const b = bar.getBoundingClientRect();
    const r = nav.getBoundingClientRect();
    // الشريط قد يكون مصغّرًا لحظة القياس (حركة الدمج/الفصل scale 0.94): القياس بوحدات التخطيط لا الشاشة،
    // وإلا وقعت الدائرة خارج مركز الأيقونة بعد التبديل بين الموحد والعادي
    const k = (bar.offsetWidth && b.width / bar.offsetWidth) || 1;
    return (r.left - b.left + r.width / 2) / k + inkOffset(nav)[0];
  };
  /** مجال المؤشر: الشريط كله في التوحيد، وإلا كبسولة الوجهة. */
  // الشريط المعتمد (brand-dock): تحديد واحد على مستوى الشريط كله ينزلق بنابض بين الخانات الأربع ويُسحب بالإصبع
  const barZone = () => brandDock || unified();
  const zoneOf = (page) => (barZone() ? bar : capOf(page));
  const centerIn = (zone, nav) => (zone === bar ? barCenter(nav) : slotCenter(nav));
  const slotsIn = (zone) => (zone === bar ? navs : [...zone.querySelectorAll('.nav')]);
  const IND = 40;
  const indTransform = (x, v = 0, s = 1, maxSx = Infinity) => {
    let { sx, sy } = stretchOf(v);
    if (sx > maxSx) (sx = Math.max(1, maxSx)), (sy = 1 / Math.sqrt(sx));
    return `translate3d(${(x - IND / 2).toFixed(2)}px,0,0) scale(${(sx * s).toFixed(4)},${(sy * s).toFixed(4)})`;
  };
  const stateOf = (cap) => {
    if (!indState.has(cap)) indState.set(cap, { x: null, anims: [], path: null, start: 0, shown: false });
    return indState.get(cap);
  };
  /** أوقف حركة مؤشر كبسولة حيث هو الآن؛ يعيد موضعه وسرعته. */
  const haltInd = (cap) => {
    const st = stateOf(cap);
    let now = null;
    // من زمن الحركة نفسها (ما يُرى)، لا من الساعة: حين تنشغل الصفحة (تبديل صفحة) تبدأ الحركة متأخرة عن لحظة إنشائها،
    // فالساعة كانت تسبق الظاهر وتقفز التحديد عشرات البكسلات عند الضغط السريع
    if (st.path) {
      const ct = st.anims[0]?.currentTime;
      now = sampleAt(st.path, typeof ct === 'number' ? ct : (st.anims[0] && 'currentTime' in st.anims[0] ? 0 : clockNow() - st.start));
    }
    for (const a of st.anims) a.cancel?.();
    st.anims = [];
    st.path = null;
    if (now) {
      st.x = now.x;
      indOf(cap).style.transform = indTransform(now.x, now.v);
    }
    return now;
  };
  const showInd = (cap, x, { scale = 1, opacity = 1 } = {}) => {
    const ind = indOf(cap);
    const st = stateOf(cap);
    st.x = x;
    st.shown = opacity > 0;
    ind.style.transform = indTransform(x, 0, scale);
    ind.style.opacity = String(opacity);
  };
  /** انزلاق داخل الكبسولة بنابض، يكمل من الموضع والسرعة الحاليين. */
  const slide = (cap, x1, v0 = 0) => {
    const st = stateOf(cap);
    const now = haltInd(cap);
    const x0 = now?.x ?? st.x ?? x1;
    const v = now?.v ?? v0;
    showInd(cap, x1);
    if (still() || (Math.abs(x1 - x0) < 0.5 && Math.abs(v) < 0.01)) return;
    const path = springPath(x0, v, x1, { omega: 0.024, zeta: 0.82 });
    const total = path[path.length - 1].t;
    const a = anim(indOf(cap), path.map((p) => ({ offset: p.t / total, transform: indTransform(p.x, p.v) })), { duration: total, easing: 'linear' });
    if (a) {
      st.anims = [a];
      st.path = path;
      st.start = clockNow();
      a.onfinish = () => { st.anims = []; st.path = null; };
    }
  };
  /** بين الكبسولتين: انكماش هنا وكبر هناك، متداخلان في الزمن. */
  const hop = (fromCap, toCap, x1) => {
    const from = stateOf(fromCap);
    haltInd(fromCap);
    haltInd(toCap);
    const fx = from.x;
    // الحالة النهائية مضمّنة أولًا؛ الحركة فوقها فلا يبقى شيء معلّق إن توقفت
    showInd(fromCap, fx ?? 0, { opacity: 0, scale: 0.4 });
    showInd(toCap, x1);
    if (still() || fx == null) return;
    const a1 = anim(indOf(fromCap), [
      { transform: indTransform(fx), opacity: 1 },
      { transform: indTransform(fx, 0, 0.4), opacity: 0 },
    ], { duration: 200, easing: 'cubic-bezier(0.4, 0, 1, 1)' });
    const a2 = anim(indOf(toCap), [
      { transform: indTransform(x1, 0, 0.4), opacity: 0 },
      { transform: indTransform(x1, 0, 1.04), opacity: 1, offset: 0.72 },
      { transform: indTransform(x1), opacity: 1 },
    ], { duration: 320, delay: 80, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)', fill: 'backwards' });
    if (a1) stateOf(fromCap).anims = [a1];
    if (a2) stateOf(toCap).anims = [a2];
  };
  const moveIndicator = (page) => {
    const nav = navs.find((n) => n.dataset.page === page);
    if (lens) {
      activePage = nav ? page : null;
      return lens.activate(page);
    }
    if (barZone() && barInd) {
      activePage = nav ? page : null;
      for (const c of caps) {
        haltInd(c);
        indOf(c).style.opacity = '0';
        stateOf(c).shown = false;
      }
      if (!nav) {
        haltInd(bar);
        barInd.style.opacity = '0';
        stateOf(bar).shown = false;
        return;
      }
      barInd.style.top = `calc(50% - 20px + ${inkOffset(nav)[1].toFixed(2)}px)`;
      const x1 = barCenter(nav);
      // أول ظهور يوضع بلا حركة؛ بعده انزلاق بنابض من الموضع والسرعة الحاليين، مهما بعدت الوجهة
      if (!stateOf(bar).shown) showInd(bar, x1);
      else slide(bar, x1, pendingV);
      pendingV = 0;
      return;
    }
    if (barInd && stateOf(bar).shown) {
      haltInd(bar);
      barInd.style.opacity = '0';
      stateOf(bar).shown = false;
    }
    const toCap = nav ? capOf(page) : null;
    const fromCap = activePage ? capOf(activePage) : null;
    activePage = nav ? page : null;
    if (!toCap) {
      // صفحة بلا زر (الإعدادات): لا مؤشر في أي كبسولة
      for (const c of caps) {
        haltInd(c);
        indOf(c).style.opacity = '0';
        stateOf(c).shown = false;
      }
      return;
    }
    const x1 = slotCenter(nav);
    indOf(toCap).style.top = `calc(50% - 20px + ${inkOffset(nav)[1].toFixed(2)}px)`;
    if (!fromCap || !stateOf(fromCap).shown) {
      for (const c of caps) if (c !== toCap) (indOf(c).style.opacity = '0'), (stateOf(c).shown = false);
      return showInd(toCap, x1);
    }
    if (fromCap === toCap) slide(toCap, x1, pendingV);
    else hop(fromCap, toCap, x1);
    pendingV = 0;
  };
  let pendingV = 0;

  // ── المبدّل: الكبسولات تتحول إلى الأقسام ─────────────────
  const mark = () => {
    for (const o of opts) {
      const on = o.dataset.arg === section;
      o.setAttribute('aria-checked', String(on));
      o.classList.toggle('current', on);
    }
    for (const s of squares) {
      s.classList.toggle('current', s.dataset.arg === section);
      if (brandDock) s.style.setProperty('--tone', sectionNavColor(s.dataset.arg));
    }
    // التحديد يأخذ طبقة خفيفة من لون القسم الحالي (قرار المالك)
    if (brandDock) bar.style.setProperty('--sel-tone', sectionNavColor(section));
    for (const icon of sectionIcons) {
      icon.hidden = icon.dataset.arg !== section;
      icon.style.setProperty('--tone', sectionNavColor(icon.dataset.arg));
    }
    if (brandDock) for (const o of opts) o.style.setProperty('--tone', sectionNavColor(o.dataset.arg));
    bar.dataset.section = section;
    sw.setAttribute('aria-label', `القسم الحالي: ${AR_NAMES[section] ?? section}. بدّل القسم`);
  };
  /** إطار المبدّل عند تقدّم e (0 مغلق، 1 مفتوح)؛ اتجاه كل طبقة من المنتصف للخارج. */
  const switchFrame = (e) => {
    const out = new Map();
    for (const o of opts) {
      if (brandDock) {
        const order = ['manga', 'anime', 'cinema'].indexOf(o.dataset.arg);
        // الأزرار تغيب قبل أن تُقرأ الأقسام، والعكس في الإغلاق: كانا معًا بنصف ظهور فوق بعضهما في الخانة نفسها
        const p = clamp((e - .35 - order * .06) / (.65 - order * .06));
        out.set(o, { opacity: p.toFixed(3), transform: `translateY(${(6 * (1-p)).toFixed(2)}px) scale(${(.9+.1*p).toFixed(4)})` });
        continue;
      }
      const dir = { manga: -1, anime: 0, cinema: 1 }[o.dataset.arg] ?? 0; // -1 تأتي من اليسار
      const x = dir === 0 ? 0 : dir * (1 - e) * 100;
      out.set(o, dir === 0
        ? { opacity: e.toFixed(3), transform: `scale(${(0.92 + 0.08 * e).toFixed(4)})` }
        : { opacity: Math.min(1, e * 1.6).toFixed(3), transform: `translate3d(${x.toFixed(2)}%,0,0)` });
    }
    const navs = brandDock ? clamp(1 - e / .5) : 1 - e;
    for (const c of caps) out.set(c.querySelector('.cap-body'), { opacity: navs.toFixed(3), transform: `scale(${(1 + (brandDock ? .08 : -.06) * e).toFixed(4)})` });
    out.set(sw, { opacity: navs.toFixed(3), transform: `scale(${(1 + (brandDock ? .08 : -.2) * e).toFixed(4)})` });
    if (veiled) out.set(scrim, { opacity: scrimAt(e).toFixed(3) });
    // التحديد جزء من حركة المبدّل نفسها: موضع زره (التخطيط + ما بقي من انتقاله)، مكبّرًا حول مركز كبسولة الزر بالمقياس
    // نفسه، ويتلاشى بالشفافية نفسها. إطارات مفتاحية واحدة على المركّب، لا حساب في كل إطار
    if (indTrack) {
      const { c, dx, end, from, to, cx, cy, iy } = indTrack;
      const q = to === from ? 1 : clamp((e - from) / (to - from));
      const sc = 1 + 0.08 * e;
      const X = cx + (c + dx + (end - dx) * q - cx) * sc;
      out.set(barInd, { opacity: navs.toFixed(3), transform: `translate3d(${(X - IND / 2).toFixed(2)}px,${((iy - cy) * (sc - 1)).toFixed(2)}px,0) scale(${sc.toFixed(4)})` });
    }
    return out;
  };
  let indTrack = null;
  /**
   * فتح المبدّل يعيد ترتيب الكبسولات: الحجم يتغيّر مرة واحدة فورًا، والأزرار والتحديد ينتقلون معًا
   * بـtransform على المركّب (FLIP)، بالمدة والمنحنى نفسيهما ومن الإطار نفسه، فالتحديد على مركز زره في كل إطار.
   * قراءة واحدة قبل التغيير وواحدة بعده، لا حساب في كل إطار. المقاطعة تبدأ من الموضع الظاهر (لا قفزة).
   * كان انتقال flex بعد الإغلاق (تخطيط كل إطار) يحرّك الأزرار والتحديد يظهر في موضعه الأخير قبلها: مائلًا ثم يقفز.
   */
  const navFlips = new Map();
  const flipCaps = (mutate, { duration, easing }) => {
    if (!brandDock || still() || typeof globalThis.Element?.prototype?.animate !== 'function') {
      mutate();
      return { dx: 0, c: null };
    }
    // من الموضع الظاهر الآن (يشمل حركة جارية إن قوطعت)
    const before = navs.map((n) => n.getBoundingClientRect());
    for (const a of navFlips.values()) a.cancel();
    navFlips.clear();
    mutate();
    // التخطيط الجديد بلا أي حركة عليه: موضع كل زر ومركز التحديد على الزر النشط
    const after = navs.map((n) => n.getBoundingClientRect());
    const current = activePage ? navs.find((n) => n.dataset.page === activePage) : null;
    const layoutC = current && brandDock ? barCenter(current) : null; // قبل أي حركة: موضع التخطيط
    // بالمركز لا بالحافة: عرض الزر نفسه يتغيّر بين الحالتين، فالحافة كانت تقفز الأيقونة نصف فرق العرض (3.4px)
    const mid = (r) => r.left + r.width / 2;
    const activeDx = current ? mid(before[navs.indexOf(current)]) - mid(after[navs.indexOf(current)]) : 0;
    navs.forEach((n, i) => {
      const dx = mid(before[i]) - mid(after[i]);
      if (!after[i].width || Math.abs(dx) < 0.5) return;
      const a = n.animate([{ transform: `translateX(${dx.toFixed(2)}px)` }, { transform: 'none' }], { duration, easing, fill: 'backwards' });
      navFlips.set(n, a);
      a.onfinish = a.oncancel = () => { if (navFlips.get(n) === a) navFlips.delete(n); };
    });
    return { dx: Math.abs(activeDx) < 0.5 ? 0 : activeDx, c: layoutC };
  };

  /**
   * الإغلاق: الأزرار تمشي إلى أماكنها الأخيرة مع حركة المبدّل نفسها. كان ترتيب الكبسولات يتبدّل بعدها، فتنزلق الأزرار والتحديد
   * 420ms أخرى وقد انتهى كل شيء (31 ديسمبر 2026). تُقاس أماكن الإغلاق الآن والترتيب المفتوح باقٍ، ويُسلَّم الترتيب عند الوصول
   * في موضعه بالضبط. الإزاحة داخل الجسم المكبّر (`s0`)، فتُقاس بلا مقياسه.
   */
  const closeCaps = ({ duration, easing, s0 }) => {
    if (!brandDock || still() || typeof globalThis.Element?.prototype?.animate !== 'function') return { dx: 0, end: 0, c: null };
    const mid = (r) => r.left + r.width / 2;
    const centers = () => navs.map((n) => { const cx = mid(n.closest('.cap-body').getBoundingClientRect()); return cx + (mid(n.getBoundingClientRect()) - cx) / s0; });
    const seen = centers();
    for (const a of navFlips.values()) a.cancel();
    navFlips.clear();
    const now = centers();
    const at = navs.findIndex((n) => n.dataset.page === activePage), c = at < 0 ? null : barCenter(navs[at]);
    bar.classList.remove('open');
    const last = centers();
    bar.classList.add('open');
    navs.forEach((n, i) => {
      const from = seen[i] - now[i], to = last[i] - now[i];
      if (Math.abs(from) < 0.5 && Math.abs(to) < 0.5) return;
      navFlips.set(n, n.animate([{ transform: `translateX(${from.toFixed(2)}px)` }, { transform: `translateX(${to.toFixed(2)}px)` }], { duration, easing, fill: 'both' }));
    });
    return at < 0 ? { dx: 0, end: 0, c: null } : { dx: seen[at] - now[at], end: last[at] - now[at], c };
  };

  // الستار معلّق ما دام المبدّل مفتوحًا بلا اختيار؛ والاختيار يسلّمه للطبقات (takeScrim)
  let switchP = 0, switchMotion = null, veiled = true, veilBase = 0;
  const scrimAt = (e) => clamp((e - veilBase) / (1 - veilBase));
  const animateSwitch = (to) => {
    const from = switchMotion ? switchMotion.halt() : switchP;
    switchMotion = null;
    scrim.style.pointerEvents = to ? '' : 'none'; // الإغلاق يوقف لمس الستار فورًا
    const span = Math.abs(to - from);
    const duration = still() ? 0 : (to ? (brandDock ? DUR.big : 340) : DUR.page) * span;
    const easing = to ? 'cubic-bezier(0.22, 1, 0.36, 1)' : 'cubic-bezier(0.4, 0, 0.2, 1)';
    // فُتح ثانيةً قبل أن يكتمل إغلاقه: الستار سُلّم، فيبدأ من صفر لا من تقدّم المبدّل
    if (to) { if (!veiled) veilBase = Math.min(from, 0.99); veiled = true; scrim.hidden = false; }
    // الأزرار تنتقل بتوقيت حركة المبدّل نفسه (والإغلاق المقاطِع يكمل من حيث وصلت)، والتحديد يركب الإطارات نفسها
    const track = brandDock && barInd && activePage && (stateOf(bar).shown || open || switchP > 0);
    const timing = { duration: Math.max(duration, 1), easing };
    const f = to ? flipCaps(() => bar.classList.add('open'), timing) : closeCaps({ ...timing, s0: 1 + 0.08 * from });
    indTrack = null;
    if (track && f.c != null) {
      const nav = navs.find((n) => n.dataset.page === activePage);
      const body = nav?.closest('.cap-body');
      const b = bar.getBoundingClientRect(), k = (bar.offsetWidth && b.width / bar.offsetWidth) || 1;
      const cb = body?.getBoundingClientRect(), ir = barInd.getBoundingClientRect();
      if (cb) {
        haltInd(bar);
        stateOf(bar).shown = true;
        // القياس يشمل مقياس الكبسولة الحالي (الإغلاق يبدأ وهي مكبّرة 1.08): يُعاد إلى التخطيط قبل أن يطبّق الإطار مقياسه،
        // وإلا تضاعف التكبير وانزاح التحديد عن زره (3.4px) ثم قفز إليه بعد الإغلاق
        const cx = (cb.left - b.left + cb.width / 2) / k, s0 = 1 + 0.08 * from, ink = inkOffset(nav)[0];
        const c = cx + (f.c - ink - cx) / s0 + ink;
        stateOf(bar).x = c;
        indTrack = { c, dx: to ? f.dx / k / s0 : f.dx / k, end: to ? 0 : f.end / k, from, to, cx, cy: (cb.top - b.top + cb.height / 2) / k, iy: (ir.top - b.top + ir.height / 2) / k };
      }
    }
    const done = () => {
      switchMotion = null;
      switchP = to;
      if (!to) {
        indTrack = null;
        veilBase = 0;
        barInd && (barInd.style.opacity = '1');
        for (const a of navFlips.values()) a.cancel();
        navFlips.clear();
        bar.classList.remove('open');
        scrim.hidden = true;
        scrim.style.opacity = '';
        for (const el of [...opts, sw, ...caps.map((c) => c.querySelector('.cap-body'))]) {
          el.style.transform = '';
          el.style.opacity = '';
        }
        // الأزرار وصلت أماكنها، والتحديد على مركز زره بالقياس الأخير
        if (brandDock && barInd && activePage && stateOf(bar).shown) reseat();
      }
    };
    const m = drive({
      frameAt: (k) => ((switchP = k), switchFrame(k)),
      e0: from,
      e1: to,
      duration,
      ease: to ? easeOut : easeInOut,
      easing,
      done,
    });
    if (m.live) switchMotion = m;
  };
  const setOpen = (next, { focus = true, instant = false } = {}) => {
    if (next) bar.classList.remove('d-compact');
    if (next === open) return;
    open = next;
    sw.setAttribute('aria-expanded', String(open));
    for (const o of opts) {
      o.toggleAttribute('inert', !open);
      o.setAttribute('aria-hidden', String(!open));
      o.setAttribute('tabindex', open && o.dataset.arg === section ? '0' : '-1');
    }
    for (const c of caps) c.querySelector('.cap-body')?.toggleAttribute('inert', open);
    if (open) {
      haptic();
      onPrepare?.();
    }
    animateSwitch(open ? 1 : 0);
    lens?.setOpen(open);
    if (instant) switchMotion?.finish();
    if (!open) onClose?.();
    // التركيز ينتقل للقسم الحالي فقط لمن يستعمل لوحة المفاتيح؛ اللمس لا يُظهر إطار تركيز
    if (focus && viaKeys) (open ? opts.find((o) => o.dataset.arg === section) : sw)?.focus?.({ preventScroll: true });
  };
  let viaKeys = false;
  const onKeys = () => { viaKeys = true; };
  const onPointer = () => { viaKeys = false; };
  const page = globalThis.document;
  page?.addEventListener?.('keydown', onKeys, true);
  page?.addEventListener?.('pointerdown', onPointer, true);

  // لوحة المفاتيح بين الأقسام المفتوحة (يمين = السابق في RTL)
  bar.addEventListener('keydown', (e) => {
    const i = opts.indexOf(document.activeElement);
    if (i < 0) return;
    const step = { ArrowLeft: 1, ArrowRight: -1, ArrowDown: 1, ArrowUp: -1 }[e.key];
    let j = null;
    if (step) j = (i + step + opts.length) % opts.length;
    else if (e.key === 'Home') j = 0;
    else if (e.key === 'End') j = opts.length - 1;
    else if (e.key === 'Tab') j = (i + (e.shiftKey ? -1 : 1) + opts.length) % opts.length;
    if (j == null) return;
    e.preventDefault();
    opts.forEach((o, k) => o.setAttribute('tabindex', k === j ? '0' : '-1'));
    opts[j].focus();
  });

  // ── سحب الدائرة داخل كبسولتها فقط ─────────────────────────
  // بعد سحب باللمس لا يرسل المتصفح نقرة غالبًا، فالعلامة كانت تبقى معلقة وتبلع أول ضغطة حقيقية بعدها
  // (قياس glass-touch.mjs قبل Glass وبعده). الآن تتجاهل نقرة المتصفح وحدها في نافذة قصيرة بعد رفع الإصبع.
  const TAP_AFTER_DRAG_MS = 450;
  const nowMs = () => globalThis.performance?.now?.() ?? Date.now();
  let scrub = null, scrubbed = 0;
  for (const cap of caps) {
    cap.addEventListener('pointerdown', (e) => {
      if (lens || open || e.button > 0 || !activePage) return; // Glass: العدسة تستقبل اللمس
      // في التوحيد السحب على الشريط كله؛ وإلا داخل كبسولة الوجهة الحالية وحدها
      const zone = zoneOf(activePage);
      if (zone !== bar && zone !== cap) return;
      scrub = { cap: zone, id: e.pointerId, x: e.clientX, on: false, track: [] };
      scrubbed = 0;
    });
  }
  bar.addEventListener('pointermove', (e) => {
    if (!scrub || e.pointerId !== scrub.id) return;
    if (!scrub.on) {
      if (Math.abs(e.clientX - scrub.x) < 8) return;
      scrub.on = true;
      scrubbed = Infinity; // حتى رفع الإصبع
      bar.setPointerCapture?.(e.pointerId);
      haltInd(scrub.cap);
      bar.classList.add('scrubbing');
    }
    const cap = scrub.cap;
    const slots = slotsIn(cap);
    const center = (n) => centerIn(cap, n);
    const centers = slots.map(center);
    const lo = Math.min(...centers), hi = Math.max(...centers);
    const capW = cap.getBoundingClientRect().width;
    const edge = IND / 2 + 3; // الدائرة كاملة داخل كبسولتها دائمًا
    const raw = e.clientX - cap.getBoundingClientRect().left - (cap.clientLeft || 0);
    // مقاومة مطاطية خفيفة بعد آخر زر، ولا تتجاوز حافة الكبسولة
    const rub = raw < lo ? lo - Math.min(10, (lo - raw) * 0.25) : raw > hi ? hi + Math.min(10, (raw - hi) * 0.25) : raw;
    const x = Math.min(capW - edge, Math.max(edge, rub));
    scrub.track.push([e.timeStamp, x]);
    if (scrub.track.length > 5) scrub.track.shift();
    const [t0, x0] = scrub.track[0];
    scrub.v = e.timeStamp > t0 ? (x - x0) / (e.timeStamp - t0) : 0;
    stateOf(cap).x = x;
    // التمطّط يصغر قرب الحافة كي لا تتجاوزها الدائرة
    const room = (2 * Math.min(x, capW - x) - 6) / IND;
    indOf(cap).style.transform = indTransform(x, scrub.v, 1, room);
    const near = slots.reduce((a, b) => (Math.abs(center(b) - x) < Math.abs(center(a) - x) ? b : a));
    for (const n of slots) n.classList.toggle('near', n === near);
  });
  const endScrub = (e) => {
    if (!scrub || e.pointerId !== scrub.id) return;
    const s = scrub;
    scrub = null;
    if (!s.on) return;
    scrubbed = nowMs() + TAP_AFTER_DRAG_MS;
    bar.classList.remove('scrubbing');
    const slots = slotsIn(s.cap);
    const center = (n) => centerIn(s.cap, n);
    for (const n of slots) n.classList.remove('near');
    if (e.type === 'pointercancel') {
      // إيماءة قطعها النظام: لا تنقّل، والدائرة ترجع لمكانها، ولا تُبتلع اللمسة التالية
      scrubbed = 0;
      const nav = navs.find((n) => n.dataset.page === activePage);
      if (nav) slide(s.cap, center(nav));
      return;
    }
    const v = s.v ?? 0;
    const x = (stateOf(s.cap).x ?? 0) + (Math.abs(v) > 1.1 ? v * 40 : 0);
    const target = slots.reduce((a, b) => (Math.abs(center(b) - x) < Math.abs(center(a) - x) ? b : a));
    pendingV = Math.max(-3, Math.min(3, v));
    haptic();
    if (target.dataset.page === activePage) slide(s.cap, center(target), pendingV), (pendingV = 0);
    else onNavigate?.(target.dataset.page);
  };
  bar.addEventListener('pointerup', endScrub);
  bar.addEventListener('pointercancel', endScrub);
  bar.addEventListener('click', (e) => {
    if (!scrubbed) return;
    const late = nowMs() > scrubbed;
    if (late || !e.isTrusted) { if (late) scrubbed = 0; return; }
    scrubbed = 0;
    e.stopPropagation();
    e.preventDefault();
  }, true);

  // ── السحب الأفقي على المبدّل: القسم المجاور، والصفحة تتبع الإصبع ──
  let drag = null;
  sw.addEventListener('pointerdown', (e) => {
    if (open || e.button > 0) return;
    drag = { x: e.clientX, y: e.clientY, t: e.timeStamp, id: e.pointerId, to: null, track: [] };
    dragged = 0;
    onPrepare?.();
  });
  sw.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (!drag.to) {
      if (Math.abs(dx) < 10 || Math.abs(dx) < Math.abs(dy) * 1.2) return;
      const to = adjacent(section, dx > 0 ? 1 : -1);
      if (!to) return;
      drag.to = to;
      drag.dir = Math.sign(dx);
      drag.from = dx; // الطبقة تبدأ من مكانها لا من مسافة تمييز السحب (كانت تقفز 12px في أول إطار)
      dragged = Infinity; // حتى رفع الإصبع
      sw.setPointerCapture?.(e.pointerId);
      onDragStart?.(to);
    }
    drag.track.push([e.timeStamp, dx]);
    if (drag.track.length > 6) drag.track.shift();
    const width = globalThis.innerWidth || 360;
    drag.progress = clamp(((dx - drag.from) * drag.dir) / (width * 0.9));
    onDrag?.(drag.to, drag.progress);
  });
  const endDrag = (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const d = drag;
    drag = null;
    if (!d.to) return onDragEnd?.(null, false);
    // نقرة المتصفح بعد السحب (إن جاءت) تصل خلال نافذة قصيرة؛ بعدها لا تُبتلع اللمسة التالية. الإلغاء لا نقرة بعده
    dragged = e.type === 'pointercancel' ? 0 : nowMs() + TAP_AFTER_DRAG_MS;
    const [t0, x0] = d.track[0] ?? [d.t, 0];
    const [t1, x1] = d.track[d.track.length - 1] ?? [e.timeStamp, 0];
    const v = t1 > t0 ? ((x1 - x0) * d.dir) / (t1 - t0) : 0;
    const commit = e.type !== 'pointercancel' && ((d.progress ?? 0) > 0.32 || v > 0.45);
    if (commit) haptic();
    onDragEnd?.(d.to, commit);
  };
  sw.addEventListener('pointerup', endDrag);
  sw.addEventListener('pointercancel', endDrag);

  // التحديد على مركز زره كلما تغيّر عرض الشريط، لا النافذة وحدها (الموحد يضيّق الشريط بـCSS). الأزرار تنتقل فورًا
  // مع العرض، فالتحديد يُوضع معها فورًا: متزامن بلا انزلاق متأخر
  const reseat = () => {
    if (lens) return lens.repaint(activePage, true);
    if (activePage) {
      const nav = navs.find((n) => n.dataset.page === activePage);
      const zone = zoneOf(activePage);
      if (!nav || !zone) return;
      haltInd(zone);
      showInd(zone, centerIn(zone, nav));
    }
  };
  globalThis.addEventListener?.('resize', reseat);
  let barWidth = 0;
  let barResize = null;
  if (typeof globalThis.ResizeObserver === 'function') {
    barResize = new globalThis.ResizeObserver(([entry]) => {
      const w = Math.round(entry?.contentRect?.width ?? 0);
      if (!w || w === barWidth) return;
      const first = !barWidth;
      barWidth = w;
      if (!first && !open) reseat();
    });
    barResize.observe(bar);
  }
  mark();

  /** تبديل المادة (من الإعدادات أو نزول مستوى الجهاز): ينشئ العدسة أو يزيلها ويرجع الدائرة الحالية كما هي. */
  const refreshMaterial = () => {
    if (glassOn()) bar.classList.remove('d-compact');
    if (glassOn() && !lens) {
      for (const c of caps) { haltInd(c); stateOf(c).shown = false; }
      if (barInd) { haltInd(bar); stateOf(bar).shown = false; }
      lens = createGlassLens({
        bar, navs, sw, opts, centerOf: barCenter, activePage, section, open, reduced: still, haptic: () => haptic(),
        colorOf: (id) => liveAccent(id, { unified: unified() }),
        onCommit: (page) => onNavigate?.(page),
      });
    } else if (!glassOn() && lens) {
      lens.destroy();
      lens = null;
      if (activePage) { const page = activePage; activePage = null; moveIndicator(page); }
    }
  };
  refreshMaterial();

  // شفافية المظهر الحالي بالاتجاه (قرار المالك 22 نوفمبر): لتحت يشف 50% بحجمه، ولفوق أو عند لمسه أو فتحه يرجع.
  // حالة صنف وانتقال CSS (core.css: .dock.d-compact).
  // يشف بعد تمرير حقيقي لتحت (40px متصلة)، لا لكل رجفة إصبع، ويرجع واضحًا لفوق (12px) أو قرب أعلى الصفحة.
  // وبعد الانتقال لقسم أو صفحة يرجع واضحًا ويبقى: رجوع الصفحة لموضع قارئها قفزة تمرير برمجية كانت تُحسب «لتحت»
  // فتعيده شفافًا فور الوصول (بلاغ المالك)، فتُتجاهل لحظة الانتقال.
  const FADE_AFTER = 40, CLEAR_AFTER = 12, SETTLE_MS = 700;
  let lastY = 0, run = 0, settleUntil = 0;
  // شريط يغادر مع صفحته (dockOut يجعله inert) لا يتبدّل فيه شيء: عودة التمرير إلى الأعلى كانت توسّعه من جديد وهو يغيب، 17 حركة معًا
  // على فتح العمل (31 ديسمبر 2026). يعود واضحًا وهو مخفي (shell.js: showPage)
  const clearDock = () => { if (!bar.inert) bar.classList.remove('d-compact'); run = 0; };
  const settle = () => { clearDock(); settleUntil = nowMs() + SETTLE_MS; };
  const plainScrolled = (y) => {
    const d = y - lastY;
    lastY = y;
    if (open || bar.inert || nowMs() < settleUntil) { run = 0; return; }
    if (y < 24) return clearDock();
    run = d > 0 ? Math.max(0, run) + d : Math.min(0, run) + d;
    if (run <= -CLEAR_AFTER) clearDock();
    else if (run >= FADE_AFTER) bar.classList.add('d-compact');
  };
  // اللمس يعيده واضحًا بانتقاله الهادئ. الحجم والمكان لا يتغيران، فالنقرة تصل للزر نفسه
  bar.addEventListener('pointerdown', clearDock, { capture: true });

  return {
    refreshMaterial,
    /** تمرير الصفحة (من مستمع shell الوحيد): Glass يصغر عند العدسة (85%)، والحالي يشف هنا 50% بحجمه. */
    scrolled: (y) => (lens ? lens.scrolled(y) : plainScrolled(y)),
    /** القشرة تُدمَّر (تبديل حساب): ما سُجّل على النافذة والمستند يُفكّ، وإلا بقي الشريط القديم كله حيًّا. */
    destroy() {
      page?.removeEventListener?.('keydown', onKeys, true);
      page?.removeEventListener?.('pointerdown', onPointer, true);
      globalThis.removeEventListener?.('resize', reseat);
      barResize?.disconnect();
      lens?.destroy();
      lens = null;
    },
    isOpen: () => open,
    /** اختير قسم: الستار يُرفع في هذا الإطار نفسه، وتأخذ عتمتَه الطبقةُ الخارجة (createLayers.go: dim). يعيد عتمته الآن. */
    takeScrim() {
      const now = veiled ? SCRIM * scrimAt(switchMotion?.progress ?? switchP) : 0;
      veiled = false;
      scrim.style.opacity = '0';
      return now;
    },
    toggle: () => setOpen(!open),
    open: () => setOpen(true),
    close: (o) => setOpen(false, o),
    consumeDrag() {
      const was = dragged && nowMs() <= dragged;
      dragged = 0;
      return was;
    },
    setSection(id) {
      section = id;
      mark();
      if (!lens) settle();
      lens?.setSection(id);
    },
    /** الوجهة المختارة تغيّرت: المؤشر ينزلق داخل الكبسولة أو ينتقل بينها انكماشًا وكبرًا. */
    activate(page) {
      // «اكتشف» الواحد ليس «بحث»: لا وجهة له في الشريط السفلي، فلا يُضاء زر غيره (قرار المالك)
      if (brandDock && page === 'discover' && bar.closest('.v35')?.dataset.discover !== 'world') page = 'search';
      if (brandDock) for (const n of navs) {
        n.classList.toggle('active', n.dataset.page === page);
        if (n.dataset.page === page) n.setAttribute('aria-current', 'page');
        else n.removeAttribute('aria-current');
      }
      if (!lens) settle();
      const visible = !bar.hidden && bar.getBoundingClientRect().width > 0;
      if (!visible) {
        activePage = navs.some((n) => n.dataset.page === page) ? page : null;
        if (lens) return lens.repaint(activePage);
        for (const c of caps) stateOf(c).shown = false; // يُوضع بلا حركة عند الظهور
        return;
      }
      moveIndicator(page);
    },
    /** `force`: أعد الدائرة لمركز وجهتها الآن (بعد تغيّر عرض الشريط) ولو كانت ظاهرة. */
    repaint(force = false) {
      if (lens) return lens.repaint(activePage, force);
      if (!activePage) return;
      const cap = zoneOf(activePage);
      if (force && cap) {
        const nav = navs.find((n) => n.dataset.page === activePage);
        if (nav) { haltInd(cap); showInd(cap, centerIn(cap, nav)); }
        return;
      }
      if (cap && !stateOf(cap).shown) {
        const page = activePage;
        activePage = null;
        moveIndicator(page);
      }
    },
  };
}
