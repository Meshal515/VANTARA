/**
 * انتقال الصفحات الواحد في VANTARA (قرار المالك، 31 ديسمبر 2026: «فيد إن فيد أوت، مع اندفاع للداخل واندفاع للخارج. هذه
 * معتمدة… أنا عندي العملية أهم من الشكل»). لكل صفحة وطبقة: قسم وعمل وتصنيف وبحث وإعدادات وملف ومحادثة.
 *
 *   فتح    الجديدة تظهر وهي تندفع للداخل، والقديمة الثابتة تحتها تخفت معها في المدة نفسها.
 *   رجوع   العكس نفسه: الصفحة تتلاشى وهي تندفع للخارج، والتي تحتها تضيء معها حيث تُركت.
 *
 * الاثنتان معًا، لا واحدة بعد الأخرى (المالك، 1 يناير 2027، بمقطعين لنا ولـNuvio: «تلاشي حقنا مب سلس»). كان الستار يسوّد القديمة في
 * 93ms ثم تظهر الجديدة من السواد: في كل فتح ورجوع نزلت إضاءة الشاشة إلى العُشر ثم عادت، فتُقرأ رمشة مهما كان عدد الإطارات سليمًا. وNuvio
 * (Navigation 3) يبدّلهما معًا بالمنحنى نفسه فلا تنزل إضاءته عن ثلاثة أرباعها. والقديمة تخفت مرتين (الستار، وما يظهر فوقها) فلا يختلط النصان.
 *
 * لا غلاف ولا مشهد ولا حقل يطير بين صفحتين. ولا ملف آخر يكتب انتقال صفحة
 * (motion-owner.test.js). والثمن طبقتان: الصفحة المتحركة، وستار مصمت لا يأخذ ذاكرة رسوم. وتُزال الترقية بعد الوصول.
 */
// 560ms بمنحنى واحد للاتجاهين (المالك، 1 يناير 2027: «Nuvio أسلس، وحقنا مقطّع ومستعجل»). كانت 300 تُعتَّم في ثلثها الأول وتُضاء في الباقي، فيتغير
// 19% من الصورة في إطار واحد (120Hz)؛ ومعًا على المدة كلها 6% (وNuvio 700ms و4%). والجديدة تُرى من أول إطار، فالمدة لا تؤخر شيئًا.
import { DUR, installSizeSwap, installTabMotion, run, woven } from './motion-system.js';
export const MOTION = Object.freeze({ ms: DUR.expand, push: 0.96, enter: 'cubic-bezier(0.4, 0, 0.2, 1)', exit: 'cubic-bezier(0.4, 0, 0.2, 1)' });
const MS = MOTION.ms;
const EASE = MOTION.exit;
const EASE_IN = MOTION.enter;
const DEPTH = MOTION.push;
const TIMING = Object.freeze({ duration: MS, easing: EASE, fill: 'both' });

export function motionReduced(doc = globalThis.document) {
  return Boolean(globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches) || doc?.documentElement?.dataset.motion === 'off';
}
const running = new Set();
const active = new WeakMap();
/** ما ينتظر انتهاء حركة صفحة (رسم بيانات وصلت أثناءها). */
const waiters = new WeakMap();
const playing = new WeakSet();
/**
 * هل يُمنع رسم الصفحة الآن؟ وهي تغادر (من أول لحظة، ولو كانت الحركة تنتظر البوابة: المغادرة ظاهرة كما هي)،
 * أو وهي تدخل والحركة جارية. أما انتظار البوابة قبل الدخول فهو بالضبط وقت الرسم: الصفحة ما زالت لا تُرى.
 */
export const motionActive = (page) => Boolean(page && (playing.has(page) || page.classList?.contains('page-out')));
/**
 * هل يُرسم ما وصل الآن؟ نعم ما لم تبدأ الحركة، وبعد أن تنتهي. كان مسموحًا في أول الدخول («ما يُكتب يدخل معها ولا يُرى»)، ورسم 391
 * فصلًا هناك جمّد الدخول 225 ثم 200ms والصفحة عند 40% (مقطع المالك من جواله، 31 ديسمبر 2026: «يدرّق»).
 */
export const paintable = (page) => !motionActive(page);
/**
 * لا يُعاد بناء صفحة وهي تتحرك: ما يصل من بيانات أثناء دخولها أو خروجها يُرسم حين تنتهي الحركة. كان الرسم
 * يستبدل محتواها في منتصف الحركة، فيقفز ما فيها أو يختفي، ويختلف الخروج من مرة لأخرى بحسب وصول الشبكة.
 * `fn` يُنادى فورًا إن لم تكن تتحرك.
 */
export function afterMotion(page, fn) {
  if (!motionActive(page)) return fn();
  const list = waiters.get(page) ?? [];
  list.push(fn);
  waiters.set(page, list);
}
export function finishPageMotion() {
  settling?.cancel();
  settling = null; // ما يبدأ بعد المقاطعة ينتظر هدوءه هو
  for (const stop of [...running]) stop();
}
/** ما يندفع في الصفحة الجارية: يُقرأ عند المقاطعة ليكمل الخروج من حيث وصل الدخول. */
const pushes = new WeakMap();
/**
 * أين وصلت حركة هذه الصفحة، يُقرأ مرة قبل المقاطعة: شفافيتها ومقياسها، و`cover` كم يغطيها لون الخلفية الآن (صفحة تظهر
 * نصف ظهور كصفحة كاملة فوقها نصف ستار)، و`veil` شفافية الستار نفسه. رجوع سريع يكمل من هنا ولا يومض.
 */
export function pageMotionState(page) {
  if (!page || !active.has(page)) return null;
  const css = globalThis.getComputedStyle?.(page);
  if (!css) return null;
  const unit = pushes.get(page)?.find((u) => u.isConnected);
  const scale = unit ? Number.parseFloat(globalThis.getComputedStyle(unit).scale) : NaN;
  const veil = veilNode?.isConnected ? Number(globalThis.getComputedStyle(veilNode).opacity) : 0;
  const opacity = Number(css.opacity), over = page.classList.contains('page-in') || page.classList.contains('page-over');
  return { opacity, scale: Number.isFinite(scale) ? scale : 1, veil, cover: over ? 1 - opacity : veil, scrollTop: globalThis.scrollY || 0 };
}
/**
 * دورة حياة انتقال واحدة: تبدأ الحركة حين تفتح `gate` (أو فورًا بلا بوابة)، وتنتهي بانتهاء أول حركة أو
 * بمقاطعة finishPageMotion، فتُعاد الصفحة كما كانت. الحارس الزمني يبدأ مع التشغيل لا مع التجهيز.
 */
/** `begin` يُنادى مرة لحظة البدء نفسها (أو عند الإيقاف قبلها): ما يجب أن يتغير مع أول إطار من الحركة لا قبله. */
function track(page, animations, restore, gate = null, later = null, begin = null, limit = SETTLE_MS) {
  let done = false;
  const first = () => { const fn = begin; begin = null; fn?.(); };
  let guard;
  const stop = () => {
    if (done) return;
    done = true;
    first();
    clearTimeout(guard);
    running.delete(stop);
    if (active.get(page) === stop) active.delete(page);
    pushes.delete(page);
    playing.delete(page);
    for (const a of animations) { a.onfinish = null; a.oncancel = null; a.cancel(); }
    restore();
    const queued = waiters.get(page);
    if (queued && !motionActive(page)) { waiters.delete(page); for (const fn of queued) queueMicrotask(() => afterMotion(page, fn)); }
  };
  running.add(stop); active.set(page, stop);
  /** ما يُقاس (مكان الاندفاع) يُبنى بعد البناء وقبل البدء: طبقاته تُرسم في وقت الهدوء، لا في أول إطار من الحركة. */
  const prepare = (hold) => {
    if (done || !later) return;
    const more = later();
    later = null;
    if (hold) for (const a of more) a.pause?.();
    animations.push(...more);
  };
  const go = () => {
    if (done) return;
    prepare(false);
    first();
    for (const a of animations) a.play?.();
    playing.add(page);
    // صفحة ثابتة تحت التي تتحرك: لا حركة عليها (ولا طبقة)، وتُعدّ متحركة حتى تنتهي فلا يُعاد بناؤها في منتصفها
    guard = setTimeout(stop, animations.length ? MS + 150 : MS);
    if (!animations.length) return;
    // لا `finished`: WebView 113 وأقدم يُبقي للأبد كل حركة أُلغيت بعد طلبه، ومعها صفحتها والقشرة كلها
    animations[0].onfinish = (event) => {
      // finish يصل قبل تسليم آخر إطار للرسم. فكّ الطابور هنا كان يرسم الفصول والحلقات
      // ويقيس الصفحة كلها داخل هذا الإطار. نبقيها على قيمتها النهائية حتى المهمة التالية.
      if (event?.type !== 'finish' || !page.classList.contains('page-in') || !waiters.has(page)) return stop();
      clearTimeout(guard);
      guard = setTimeout(stop, 0);
    };
    animations[0].oncancel = stop;
  };
  const quiet = whenQuiet(gate, limit);
  if (!quiet) return go();
  // مجهّزة ومتوقفة على إطارها الأول: المغادرة كما هي والداخلة لا تُرى، إلى أن تُبنى وتُرسم
  for (const a of animations) a.pause?.();
  if (gate) gate.then(() => prepare(true), () => prepare(true)); else prepare(true);
  quiet.then(go, go);
}

/** بعد البناء: إطاران على الأقل، ثم حتى يخرج إطار في وقته، وبحد أعلى. الإطار التالي لا يأتي قبل أن يُرسم الذي قبله. */
const SETTLE_MS = 220, ON_TIME = 26;
/** الرجوع إلى صفحة رُسمت من قبل: ينتظر إطارها لا أكثر، فالضغطة تُجاب قبل أن يُحسّ التأخر. */
const BACK_MS = 90;
let settling = null;
/**
 * لا حركة تبدأ على شاشة مشغولة. الحركة كانت تبدأ فور البناء، والمعالج والرسوم ما زالا يرسمان الصفحة أول مرة: فيضيع أول الحركة ثم تقفز
 * إلى منتصفها (الخروج على جوال المالك: 108ms ظهرت من 300)، أو تقف في وسطها. كل ما يتحرك معًا (القديمة والجديدة والستار والشريط)
 * ينتظر هدوءًا واحدًا فيبدأ في إطار واحد. بلا إطارات (اختبار، صفحة مخفية): null، فيبدأ فورًا.
 */
function whenQuiet(gate, limit = SETTLE_MS) {
  const raf = globalThis.requestAnimationFrame;
  if (typeof raf !== 'function' || globalThis.document?.hidden) return gate;
  if (settling) return settling.promise;
  // رجوع فوري أو انتقال آخر يلغي فحص الإطارات السابق، حتى لو لم تفتح البوابة بعد.
  let cancelled = false, finish;
  const wait = { cancel() { cancelled = true; finish?.(); } };
  const quiet = () => new Promise((done) => {
    if (cancelled) return done();
    let last = null, frame;
    const t0 = performance.now();
    finish = () => {
      clearTimeout(late);
      globalThis.cancelAnimationFrame?.(frame);
      finish = null;
      done();
    };
    const late = setTimeout(finish, limit);
    const tick = (now) => {
      if (!finish) return;
      if ((last !== null && now > last && now - last <= ON_TIME) || performance.now() - t0 > limit) return finish();
      last = now;
      frame = raf(tick);
    };
    frame = raf(tick);
  });
  const mine = Promise.resolve(gate).then(quiet, quiet);
  wait.promise = mine;
  settling = wait;
  void mine.then(() => { if (settling === wait) settling = null; });
  return mine;
}

/**
 * بوابة جاهزية صفحة العمل: تفتح حين يعلن القسم أن أساس الصفحة جاهز (البيانات والغلاف المحسوم)، أو عند
 * المهلة أيهما أسبق. الانتقال لا يبدأ على صفحة نصف مبنية تكتمل أمام العين.
 */
export const WORK_READY_MS = 280;
export function readyGate(ms = WORK_READY_MS) {
  let resolve;
  const gate = { opened: false };
  const promise = new Promise((r) => { resolve = r; });
  const open = (why) => { if (gate.opened) return; gate.opened = true; resolve(why); };
  const timer = setTimeout(() => open('deadline'), ms);
  return Object.assign(gate, { promise, ready: () => { clearTimeout(timer); open('ready'); } });
}
const save = (page, props) => {
  const previous = Object.fromEntries(props.map(k => [k, page.style[k] ?? '']));
  return () => Object.assign(page.style, previous);
};

/** تبدأ من نقطة لا تراها العين لا من صفر: المتصفح لا يرسم طبقة شفافة تمامًا، فكان أول رسم للصفحة يقع في وسط حركتها. */
const UNSEEN = 0.004;
const SHOW = Object.freeze([{ v: UNSEEN }, { v: 1 }]);
const COVER = Object.freeze([{ v: 0 }, { v: 1 }]);
const PUSH = Object.freeze([{ v: DEPTH }, { v: 1 }]);
/** شاشتا الدخول كلام فوق فن واحد لا ينقطع: كلامهما لا يتداخل، فيذهب الأول قبل أن يُقرأ الثاني (account.css: data-entry-cover بالتوقيت نفسه). */
const STAGE = Object.freeze({ ...TIMING, duration: DUR.page });
const STAGE_SHOW = Object.freeze([{ v: UNSEEN }, { v: UNSEEN, offset: 0.3 }, { v: 1 }]);
const STAGE_AWAY = Object.freeze([{ v: 1 }, { v: 0, offset: 0.4 }, { v: 0 }]);
const STAGE_PUSH = Object.freeze([{ v: DEPTH }, { v: DEPTH, offset: 0.3 }, { v: 1 }]);
const back$ = (track) => track.map((_, i, all) => { const { v, offset } = all[all.length - 1 - i]; return offset === undefined ? { v } : { v, offset: 1 - offset }; });
/** المسار من قيمة ظاهرة الآن (قُوطعت حركة قبله). */
const from = (track, now) => (now == null || Math.abs(now - track[0].v) < 0.01 ? track : [{ v: now }, track.at(-1)]);
const keys = (track, make) => track.map(({ v, offset }) => (offset === undefined ? make(v) : { ...make(v), offset }));
const fade = (node, track, timing = TIMING) => node.animate(keys(track, (v) => ({ opacity: v })), timing);

/**
 * ما يندفع: الصفحة نفسها طبقةً واحدة. إلا صفحة فيها شريط ثابت (يعلن نفسه بـdata-motion-fixed): transform على سلفه يجعله
 * مرجعه بدل الشاشة فيقفز، فيندفع ما حوله مما على الشاشة، وتبقى الأشرطة في مكانها.
 */
export function motionUnits(page) {
  const fixed = [...(page.querySelectorAll?.('[data-motion-fixed]') ?? [])];
  if (!fixed.length) return [page];
  const containers = new Set([page]);
  for (const f of fixed) for (let n = f.parentElement; n && n !== page; n = n.parentElement) containers.add(n);
  const skip = new Set(fixed);
  return [...containers].flatMap((c) => [...(c.children ?? [])].filter((child) => !containers.has(child) && !skip.has(child)));
}
/**
 * نقطة الاندفاع على الشاشة: مركز غلاف العمل إن كان ظاهرًا، فيبقى الغلاف في مكانه ويندفع ما حوله، وإلا ثلث الشاشة العلوي. وتُحصر
 * داخل الشاشة: غلاف مُرِّر بعيدًا كان يزيح الصفحة كلها بدل أن تندفع في مكانها.
 */
const COVER_ART = '#detailCover,.aw-cover,.wl-stage3d > .wl-card,.wl-cover,.wl-series > img,.cn-poster,.cn-detail-art';
function originOf(page, box) {
  const vw = globalThis.innerWidth || 0, vh = globalThis.innerHeight || 0, c = page.querySelector?.(COVER_ART)?.getBoundingClientRect();
  if (c?.height > 0) return { x: c.left + c.width / 2, y: vh ? Math.min(vh, Math.max(0, c.top + c.height / 2)) : c.top + c.height / 2 };
  return { x: box.left + box.width / 2 || vw / 2, y: Math.min(box.height / 2, (vh || box.height) * 0.3) };
}
/** القياس كله أولًا ثم بدء الحركات. scale/translate المنفردتان: لا تمسحان transform الوحدة. */
function planPush(page) {
  const vh = globalThis.innerHeight || 0, o = originOf(page, page.getBoundingClientRect());
  const plan = motionUnits(page).map((u) => [u, u.getBoundingClientRect()]).filter(([u, r]) => u.animate && r.width && r.height && (!vh || (r.bottom > 0 && r.top < vh)));
  return { o, plan };
}
function push(page, track, { o, plan } = planPush(page), timing = TIMING) {
  pushes.set(page, plan.map(([u]) => u));
  return plan.map(([u, r]) => u.animate(keys(track, (s) => ({ scale: String(s), translate: `${((1 - s) * (o.x - r.left - r.width / 2)).toFixed(2)}px ${((1 - s) * (o.y - r.top - r.height / 2)).toFixed(2)}px` })), timing));
}

/** ستار بلون الخلفية بين الصفحتين، بمكان الصفحة وحدها (الشريط الجانبي على الكمبيوتر خارجه). واحد في كل وقت. */
let veilNode = null;
function curtain(page, r) {
  veilNode?.remove();
  veilNode = null;
  const node = page.ownerDocument?.createElement?.('div') ?? null;
  if (!node?.animate || !page.before) return null;
  node.className = 'page-veil';
  node.setAttribute('aria-hidden', 'true');
  Object.assign(node.style, { left: `${r.left}px`, width: `${r.width}px` });
  page.before(node);
  veilNode = node;
  return { node, remove: () => { node.remove(); if (veilNode === node) veilNode = null; } };
}

/**
 * جواب اللمسة: القديمة تبدأ تخفت مع اللمسة نفسها، على المؤلِّف، والجديدة تُبنى تحتها. كان البناء كله يقع بين الإصبع وأول إطار («في شيء
 * يضغط على الدخول السلس»، 31 ديسمبر 2026). ويقف الخفوت عند خُمسها: كان يمضي إلى السواد، فتدخل الجديدة من شاشة سوداء كلما تأخر
 * بناؤها (1 يناير 2027). وما بقي يكتمل مع ظهور الجديدة نفسه.
 */
const LEAD_TO = 0.2;
const LEAD = Object.freeze({ duration: MS, easing: 'cubic-bezier(0.16, 1, 0.3, 1)', fill: 'both' });
/** صفحة طُلبت ولم تأتِ (عمل حُذف، طلب سبقه غيره): الستار لا يبقى على الشاشة. */
const LEAD_LIMIT = 1200;
let lead = null;
function startLead(page, r = page.getBoundingClientRect(), now = 0) {
  const veil = curtain(page, r);
  if (!veil) return null;
  const mine = { page, veil, late: 0, motion: veil.node.animate([{ opacity: now }, { opacity: Math.max(now, LEAD_TO) }], LEAD) };
  mine.late = setTimeout(() => { if (lead === mine) dropLead(true); }, LEAD_LIMIT);
  return (lead = mine);
}
/** يُسلَّم الستار الجاري للصفحة المغادرة كما هو، بلا إعادة بدء. */
function takeLead(page) {
  const mine = lead?.page === page && lead.veil.node.isConnected !== false ? lead : null;
  if (lead) clearTimeout(lead.late);
  if (lead && !mine) lead.veil.remove();
  lead = null;
  return mine;
}
/** لا صفحة تغادر بعده: يُزال، و`soft` يخفت أولًا (شيء ما زال تحته يُرى). */
export function dropLead(soft = false) {
  const mine = lead;
  if (!mine) return;
  clearTimeout(mine.late);
  lead = null;
  if (!soft) return mine.veil.remove();
  const node = mine.veil.node, now = Number(globalThis.getComputedStyle?.(node)?.opacity ?? 1);
  node.animate([{ opacity: now }, { opacity: 0 }], { duration: 180, easing: EASE, fill: 'both' });
  setTimeout(mine.veil.remove, 200);
}
/**
 * جواب الضغطة هو البطاقة نفسها وهي تنضغط (‎:active)، ويُرسم إطارها قبل أن يبدأ البناء. كان نصف تعتيم على الصفحة كلها يبقى معلقًا حتى
 * تجهز الجديدة: 0.8 ثانية على جوال المالك، فبدا الدخول واقفًا (31 ديسمبر 2026). يعيد وعدًا يُوفى بعد ذلك الإطار، أو null بلا حركة.
 */
export function pressPage(page, doc = globalThis.document) {
  if (!page?.animate || !page.before || motionReduced(doc) || active.has(page) || typeof globalThis.requestAnimationFrame !== 'function' || doc?.hidden) return null;
  startLead(page);
  return new Promise((done) => { const late = setTimeout(done, 60); globalThis.requestAnimationFrame(() => { clearTimeout(late); setTimeout(done, 0); }); });
}

const isScrollLinked = (a) => Boolean(a.timeline) && a.timeline !== globalThis.document?.timeline && a.timeline?.constructor?.name !== 'DocumentTimeline';
/** قراءة قيم الطبقات المربوطة بالتمرير قبل أي كتابة (بلا Forced Reflow). */
function readScrollLayers(animations) {
  const targets = [...new Set(animations.filter(isScrollLinked).map((a) => a.effect?.target).filter(Boolean))];
  const css = globalThis.getComputedStyle;
  return targets.map((n) => { const c = css?.(n); return [n, c?.transform ?? 'none', c?.opacity ?? '1']; });
}
/** يثبت شكل كل عنصر تحركه حركة مربوطة بالتمرير كما قُرئت قيمته، ويفصله عنها. يعيد دالة الاستعادة. */
function applyScrollLayers(values) {
  const undo = values.map(([n, transform, opacity]) => {
    const prev = save(n, ['animation', 'transform', 'opacity']);
    Object.assign(n.style, { animation: 'none', transform, opacity });
    return prev;
  });
  return () => { for (const u of undo) u(); };
}

/** قيم طبقات العمق داخل عنصر كما هي على الشاشة الآن (قراءة فقط)، ودالة تثبّتها وتعيد فكّها: لتبديل الأقسام (dock.js). */
export const readDepth = (view) => readScrollLayers(view?.getAnimations?.({ subtree: true }) ?? []);
export const holdDepth = applyScrollLayers;

/**
 * الصفحة التي نغادرها. `back`: هي الظاهرة فوق، فيذهب محتواها ثم ينكشف الستار. وإلا فهي القديمة: تثبت كما هي والستار يغطيها
 * حين تجهز الجديدة (`gate`). والضغطة تُجاب قبلها بتعتيم خفيف.
 */
export function pageOut(page, { back = false, still = false, visual = null, scrollTop = 0, gate = null, doc = globalThis.document } = {}) {
  active.get(page)?.();
  if (!page?.animate || motionReduced(doc)) return;
  // ── مرحلة القراءة الكاملة (قبل أي كتابة في DOM أو style: صفر Forced Reflow) ──
  const sub = [...(page.getAnimations?.({subtree:true}) ?? [])].filter(a => a.effect?.target !== page);
  const scrollLayerValues = readScrollLayers(sub);
  const frozen = sub.filter(a => a.playState === 'running' && !isScrollLinked(a));
  const frozenTimes = frozen.map(a => a.currentTime);
  const r = page.getBoundingClientRect();
  const plan = back && !still ? planPush(page) : null;
  const viewHeight = globalThis.innerHeight || r.height;
  const top = Math.max(0, Number.isFinite(r.top) ? r.top : -scrollTop);
  const offset = Math.max(0, -r.top);
  const previousScroll = page.scrollTop || 0;
  const boxHeight = Math.max(1, Math.min(r.height, viewHeight - top));
  const targetScroll = previousScroll + offset;
  // صفحة أقصر من موضع التمرير المطلوب (الجذر كان أطول منها بحشوة الشريط): يُحسب الفرق من scrollHeight
  // في مرحلة القراءة قبل الكتابة، فلا يُقرأ scrollTop بعد التثبيت ولا يقع Forced Reflow.
  const hasRealScrollHeight = Number.isFinite(page.scrollHeight) && page.scrollHeight > 0;
  const maxScroll = hasRealScrollHeight ? Math.max(0, Math.max(r.height, page.scrollHeight) - boxHeight) : targetScroll;
  const short = hasRealScrollHeight ? Math.max(0, targetScroll - maxScroll) : 0;
  const finalTop = short > 0.5 ? top - short : top;
  // الصفحة نفسها تُقص الآن إلى طول الشاشة: مركز اندفاعها مركز ما بقي منها، لا مركز طولها كله (كانت تنزلق للأعلى بقدر طولها)
  for (const unit of plan?.plan ?? []) if (unit[0] === page) unit[1] = { left: r.left, top: finalTop, width: r.width, height: boxHeight };
  const restore = save(page, ['position','top','left','width','height','minHeight','overflow']);

  // ── مرحلة الكتابة الكاملة (دفعة واحدة بلا قراءات تخطيط متداخلة) ──
  // طبقات العمق مربوطة بتمرير الجذر، والجذر يعود لموضع الوجهة لحظة الرجوع: تُثبَّت قيمتها وتُفصل حتى تنتهي المغادرة.
  const baked = applyScrollLayers(scrollLayerValues);
  for (let i = 0; i < frozen.length; i++) { const a = frozen[i]; a.pause(); if (frozenTimes[i] != null) a.currentTime = frozenTimes[i]; }
  page.classList.add('page-out');
  // الصفحة المغادرة تبقى بموضعها المرئي: نافذة ثابتة بحجم الشاشة يُعوَّض فيها تمرير الجذر الذي يعود للداخلة.
  // بلا transform ولا contain عليها، فأشرطتها الثابتة تبقى على الشاشة كما هي دون أي تثبيت يدوي.
  Object.assign(page.style, { position:'fixed', top: `${finalTop}px`, left: `${r.left}px`, width: `${r.width}px`, height: `${boxHeight}px`, minHeight: '0', overflow: 'hidden' });
  if (offset) page.scrollTop = targetScroll;
  // الفتح: ستاره بدأ مع اللمسة، أو يبدأ الآن والجديدة تُبنى (لا مع انتهاء بنائها). وبلا انتظار (لا إطارات) يبدآن معًا كما كانا
  const ahead = back || still ? null : takeLead(page) ?? (typeof globalThis.requestAnimationFrame === 'function' && !doc?.hidden ? startLead(page, r, visual?.cover ?? 0) && takeLead(page) : null);
  const veil = ahead?.veil ?? curtain(page, r);
  if (back) page.classList.add('page-over');
  // المغطّاة تبدأ من مقدار ما يغطيها الآن، والذاهبة من شفافيتها ومقياسها: لا قفزة عند المقاطعة
  const animations = back
    ? [fade(page, from(back$(SHOW), visual?.opacity)), ...(plan ? push(page, from(back$(PUSH), visual?.scale), plan) : []), ...(veil ? [fade(veil.node, from(back$(COVER), visual?.veil))] : [])]
    : veil && !ahead ? [fade(veil.node, from(COVER, visual?.cover))] : [];
  // بدأت الجديدة: يكتمل خفوت القديمة معها من حيث وصل، وينتهيان في إطار واحد (لو سبقته لنزلت تحته فاسودّت الشاشة لحظة)
  const finish = ahead ? () => {
    const a = fade(veil.node, from(COVER, Number(globalThis.getComputedStyle?.(veil.node)?.opacity ?? 0) || 0.02)), stop = active.get(page);
    ahead.motion.cancel(); // حركة واحدة على الستار: اثنتان معًا لا يسرّعهما المحرك، فتقع إطاراتهما على الخيط الرئيسي
    a.onfinish = () => stop?.();
  } : null;
  track(page, animations, () => {
    // ما أوقفناه وما زال متوقفًا وحده يكمل: حركة ألغاها CSS أثناء المغادرة (هيكل انتهى انتظاره) تصير idle، وتشغيلها من جديد
    // كان يحييها بلا نهاية على عنصر يُحذف، فتبقى صفحة العمل كلها في الذاكرة
    // قراءة playState لحركة CSS بعد إخفاء الصفحة أو تشغيل جارتها قد تفرض حساب الأسلوب مجددًا.
    const resume = frozen.filter((a) => a.effect?.target?.isConnected && a.playState === 'paused');
    // لا نُجبر المتصفح على تخطيط الصفحة بعد إخفائها. نستعيد التمرير وهي لا تزال ثابتة.
    if (offset) page.scrollTop = previousScroll;
    // تُشغَّل قبل الإخفاء: ما يلغيه CSS بعده يبقى ملغى. تشغيلها بعده يحييها على صفحة تُحذف إن قرأ أحد التخطيط بينهما
    for (const a of resume) a.play();
    veil?.remove();
    page.classList.remove('page-out', 'page-over'); restore();
    baked();
  }, gate, null, finish, back ? BACK_MS : SETTLE_MS);
}
/**
 * الصفحة الداخلة تبقى في تدفق المستند (لا تُثبَّت): تمرير الجذر وخطوطه الزمنية وأشرطتها الثابتة تعمل من أول إطار.
 * `back`: هي التي تحت، تظهر كاملة حيث تُركت حين ينكشف الستار، ولا شيء يتحرك فيها. ولا شيء ينتظر في أولها.
 */
export function pageIn(page, { back = false, still = false, gate = null, from: seen = null, doc = globalThis.document } = {}) {
  active.get(page)?.();
  if (!page?.animate || motionReduced(doc)) return;
  if (back) {
    page.classList.add('page-under');
    return void track(page, [], () => { page.classList.remove('page-under'); }, gate, null, null, BACK_MS);
  }
  page.classList.add('page-in');
  track(page, [fade(page, from(SHOW, seen?.opacity))], () => { page.classList.remove('page-in'); }, gate, still ? null : () => push(page, from(PUSH, seen?.scale)));
}

/**
 * محتوى وصل بعد أن ظهرت الصفحة (فصول، حلقات، مواسم): يظهر في مكانه المحجوز بتلاشٍ واحد بدل أن يظهر
 * دفعة. لا حركة موضع؛ عنصر واحد لكل دفعة.
 */
export function settleIn(node, { doc = globalThis.document } = {}) {
  if (!node?.animate || motionReduced(doc) || woven() || node.closest?.('.page-in')) return;
  run(node, [{ opacity: 0 }, { opacity: 1 }], { duration: 240, easing: EASE_IN, fill: 'backwards' });
}

/**
 * صفحات الموحد الفرعية (الرائج، اكتشف، البحث، الجدول) طبقة ثابتة فوق الصفحات، بانتقال الصفحات نفسه.
 * حين تُفتح منها صفحة عمل فهي القديمة: تذهب إلى لون الخلفية ثم تظهر الصفحة تحتها. وفي الرجوع إليها تنكشف كما تُركت.
 */
export function handoffSurface(node, { enter = false, gate = null, doc = globalThis.document, onComplete = () => {} } = {}) {
  active.get(node)?.();
  if (!node?.animate || motionReduced(doc)) { onComplete(); return; }
  const cover = COVER.map(({ v, ...at }) => ({ v: 1 - v, ...at }));
  track(node, [fade(node, enter ? back$(cover) : cover)], onComplete, gate);
}
/** فتح طبقة فرعية: ستار يغطي ما تحتها، ثم تظهر وهي تندفع للداخل. `onComplete`: وصلت، فيُنوَّم ما تحتها إن شاء صاحبها. */
export function layerIn(node, { onComplete = () => {}, doc = globalThis.document } = {}) {
  active.get(node)?.();
  if (!node?.animate || motionReduced(doc)) return onComplete();
  const veil = layerVeil(node);
  track(node, [fade(node, SHOW), ...push(node, PUSH), ...(veil ? [fade(veil.node, COVER)] : [])], () => { veil?.remove(); onComplete(); });
}
/**
 * شاشتان فوق فن واحد لا ينقطع (شاشات الدخول): الانتقال نفسه بتوقيته، بلا ستار، فالستار كان سيغطي الفن. القديمة تبقى كما هي حتى تُبنى
 * الجديدة وتُرسم، ثم تذهب وتظهر الأخرى. كانت القديمة تُزال في إطار واحد، فيبقى الفن وحده بلا كلام (صورة المالك، 31 ديسمبر 2026).
 * `done` يزيل القديمة، ويُنادى مرة واحدة مهما قُطعت الحركة.
 * `scene`: فن يدخل معها حين لم يكن موجودًا قبلها (من الرئيسية): تذهب الرئيسية إلى السواد أولًا، فلا يُرى من خلالها.
 */
export function swapStage(old, next, { back = false, scene = null, done = () => {}, doc = globalThis.document } = {}) {
  active.get(old)?.();
  active.get(next)?.();
  if (!old?.animate || !next?.animate || motionReduced(doc)) return done();
  track(next, [fade(next, back ? back$(STAGE_AWAY) : STAGE_SHOW, STAGE)], () => {}, null, back ? null : () => push(next, STAGE_PUSH, undefined, STAGE));
  if (scene?.animate) track(scene, [fade(scene, STAGE_SHOW, STAGE)], () => {});
  track(old, [fade(old, back ? back$(STAGE_SHOW) : STAGE_AWAY, STAGE)], done, null, back ? () => push(old, back$(STAGE_PUSH), undefined, STAGE) : null);
}
/**
 * صفحة كتابة أو لوحة رمز فوق الفن نفسه: تظهر بعد أن يذهب كلام التي تحتها، والعكس في الإغلاق. `begin`: يُغطّى ما تحتها أو يُكشف مع أول إطار
 * (‏:root[data-entry-cover] في account.css بالتوقيت نفسه). كانت تظهر فوق كلامه وهو ما زال ظاهرًا، فتختلط الكتابتان.
 */
export function stageIn(node, { begin = () => {}, doc = globalThis.document } = {}) {
  active.get(node)?.();
  if (!node?.animate || motionReduced(doc)) return begin();
  track(node, [fade(node, STAGE_SHOW, STAGE)], () => {}, null, null, begin);
}
export function stageOut(node, { begin = () => {}, done = () => {}, doc = globalThis.document } = {}) {
  active.get(node)?.();
  if (!node?.animate || motionReduced(doc)) { begin(); return done(); }
  track(node, [fade(node, back$(STAGE_SHOW), STAGE)], done, null, null, begin);
}
/** إغلاقها: تتلاشى وهي تندفع للخارج، ثم ينكشف ما تحتها، ثم `done` (إزالتها). بلا حركة: فورًا. */
export function layerOut(node, done = () => {}, { doc = globalThis.document } = {}) {
  active.get(node)?.();
  if (!node?.animate || motionReduced(doc)) return done();
  const veil = layerVeil(node);
  track(node, [fade(node, back$(SHOW)), ...push(node, back$(PUSH)), ...(veil ? [fade(veil.node, back$(COVER))] : [])], () => { veil?.remove(); done(); });
}
/** ستار الطبقة بمستواها هي: قبلها في الترتيب فيُرسم تحتها مباشرة. */
function layerVeil(node) {
  const veil = curtain(node, node.getBoundingClientRect());
  if (veil) veil.node.style.zIndex = globalThis.getComputedStyle?.(node).zIndex ?? '';
  return veil;
}
/**
 * الرئيسية تحت طبقة الموحد العائدة: مخفية طوال دخول الطبقة ثم تظهر تحتها وقد صارت الطبقة معتمة. بلا هذا
 * تُرى الرئيسية من خلال الطبقة وهي تتلاشى (صفحة ثالثة بين المغادرة والعائدة).
 */
export function veil(page, { doc = globalThis.document } = {}) {
  if (!page?.animate || motionReduced(doc)) return;
  track(page, [fade(page, [{ v: 0 }, { v: 0 }])], () => {});
}

/**
 * الشريط السفلي جزء من الصفحة التي يظهر فيها: يغيب مع تغطيتها، ويرجع حين ينكشف الستار عنها. كان يُكتب فوق نص صفحة العمل
 * وهي ما زالت ظاهرة. خاصية scale لا transform: translate الشريط محجوز لإزاحة لوحة المفاتيح.
 */
/**
 * Glass (خيار المظهر): opacity على الشريط تعزل زجاجه عمّا خلفه فيصير مسطحًا طوال الانتقال (مُقاس في Chromium 153،
 * docs/audits/GLASS_UI_PLACEMENT.md: F1 وR1). فالتلاشي نفسه بمدته ومنحناه يُطبَّق على طبقات الشريط كلٌّ وحدها:
 * زجاج كل كبسولة وحافتها وصبغتها وظلها، والعدسة، والأيقونات. scale يبقى على الشريط لأنه لا يعزل الزجاج.
 */
export function glassDockLayers(nav, from, to, timing) {
  if (nav.ownerDocument?.documentElement?.dataset?.material !== 'glass') return null;
  const out = [];
  for (const cap of nav.querySelectorAll('.dock-cap')) {
    const cs = nav.ownerDocument.defaultView?.getComputedStyle?.(cap);
    const on = { backgroundColor: cs?.backgroundColor ?? 'transparent', boxShadow: cs?.boxShadow ?? 'none' }, off = { backgroundColor: 'transparent', boxShadow: 'none' };
    out.push(cap.animate([from ? on : off, to ? on : off], timing));
    for (const pseudoElement of ['::before', '::after']) out.push(cap.animate([{ opacity: from }, { opacity: to }], { ...timing, pseudoElement }));
  }
  for (const el of nav.querySelectorAll('.g-lens, .g-glyphs')) out.push(el.animate([{ opacity: from }, { opacity: to }], timing));
  return out;
}
/** يغيب ويرجع مع صفحته، بمدتها ومنحناها. */
function dockTo(nav, shown, timing) {
  const small = { scale: String(DEPTH) }, full = { scale: '1' }, [a, b] = shown ? [0, 1] : [1, 0];
  const glass = glassDockLayers(nav, a, b, timing);
  const at = (on) => (glass ? {} : { opacity: on });
  return [nav.animate([{ ...at(a), ...(shown ? small : full) }, { ...at(b), ...(shown ? full : small) }], timing), ...(glass ?? [])];
}
export function dockIn(nav, { doc = globalThis.document } = {}) {
  if (!nav?.animate || motionReduced(doc)) return;
  track(nav, dockTo(nav, true, { ...TIMING, fill: 'backwards' }), save(nav, ['pointerEvents']));
}
export function dockOut(nav, { doc = globalThis.document, onComplete = () => {} } = {}) {
  if (!nav?.animate || motionReduced(doc)) return onComplete();
  nav.inert = true; // لا لمسة على شريط يغادر (والعدسة تثبت فورًا)
  track(nav, dockTo(nav, false, { ...TIMING, fill: 'forwards' }), () => { nav.inert = false; onComplete(); });
}

/** للتوافق: دخول قسم ظهر لأول مرة داخل الصفحة (تلاشٍ فقط، لا حركة تحرك ما حوله). */
export function fadeIn(node, { doc = globalThis.document } = {}) {
  if (!node?.animate || motionReduced(doc)) return;
  node.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 220, easing: EASE_IN, fill: 'backwards' });
}

/**
 * التبويبات داخل الصفحة (مكتبتي، الاجتماع، الأصدقاء، المجلس، جدول البث…): نظام واحد لـVANTARA كلها،
 * تنفيذه الواحد في نظام الحركة (installTabMotion). يُركَّب مرة على جذر التطبيق.
 */
export function bindTabMotion(root, { doc = globalThis.document } = {}) {
  installTabMotion(root, { isReduced: () => motionReduced(doc) });
  installSizeSwap(root, { isReduced: () => motionReduced(doc) });
}
