/**
 * بطل صفحة العمل وهو ينطوي مع التمرير (الأنمي والسينما).
 *
 * طبقتان بسرعتين: الخلفية أبطأ من الصفحة (تبدو كأنها تنكمش خلفها)، والشعار فوقها
 * بسرعة ثالثة يصغر ويخفت. وحين يقترب البطل من الترويسة تصير الترويسة صلبة (لا
 * محتوى يظهر من خلفها) ويدخلها الشعار صغيرًا. كله transform وopacity فقط، كل
 * إطار مرة واحدة (rAF)، ومن طلب تقليل الحركة يرى الطيّ وحده بلا انزلاق.
 */

// «الحركة الكاملة» مطفأة في المظهر كتقليل الحركة من النظام: بلا هذا يحل مسار JavaScript محل الخط الزمني المطفأ
const reduced = () => globalThis.document?.documentElement?.dataset?.motion === 'off' || (globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false);
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));

/** نسبة الطيّ 0..1 من التمرير وارتفاع البطل والترويسة. */
export function collapseProgress(scrollY, heroHeight, barHeight) {
  const span = Math.max(1, heroHeight - barHeight);
  return clamp(scrollY / span);
}

/** قيم الطبقات لنسبة طيّ وتمرير معيّنين (منفصلة لتُختبر). */
export function heroFrame(scrollY, p, { still = false } = {}) {
  if (still) return { bg: null, head: null, headOpacity: 1, collapsed: p >= 0.9 };
  const y = Math.max(0, scrollY);
  return {
    // الخلفية تنزل بنصف سرعة الصفحة وتكبر فتغوص خلفها (العمق)، ولا يظهر حدّها
    bg: `translate3d(0, ${(y * 0.5).toFixed(1)}px, 0) scale(${(1 + p * 0.12).toFixed(4)})`,
    // الشعار أقرب للعين: يسبق الصفحة صعودًا وينحني للخلف بمنظور خفيف ويصغر نحو الترويسة
    head: `perspective(800px) translate3d(0, ${(-y * 0.18).toFixed(1)}px, 0) rotateX(${(p * 14).toFixed(2)}deg) scale(${(1 - p * 0.14).toFixed(4)})`,
    headOpacity: clamp(1 - (p - 0.2) / 0.5),
    collapsed: p >= 0.9,
  };
}

/**
 * طبقة عمق إضافية لها معادلة CSS نفسها: `range(span, vh)` يعطي بداية المدى ونهايته بالبكسل،
 * و`at(t, span)` قيم الطبقة عند نسبة t من 0 إلى 1. يُكتب منها فقط حين لا يدعم المحرك الخط الزمني،
 * أو أثناء الانزلاق بعد رفع الإصبع؛ فالمعادلتان يجب أن تتطابقا وإلا قفزت الطبقة عند التسليم.
 * @typedef {{ node: HTMLElement, range: (span: number, vh: number) => [number, number], at: (t: number, span: number) => { transform: string, opacity: number } }} DepthLayer
 */

/** قيمة خطية بين a وb عند t (نفس استيفاء CSS لـkeyframes ذات الدوال المتطابقة). */
export const lerp = (a, b, t) => a + (b - a) * t;
/** نسبة التقدم داخل مدى [start, end] من التمرير، محصورة بين 0 و1. */
export const rangeProgress = (y, [start, end]) => clamp((y - start) / Math.max(1, end - start));

/**
 * هل تحبس حركةٌ مربوطة بالتمرير تمريرَ الصفحة كلها في هذا المحرك؟ Android WebView من 153 إلى 156 وحدها.
 *
 * ما دام على الصفحة `animation-timeline` يعمل على المؤلِّف، تؤجَّل تحديثات التمرير «طوال سحبة الإصبع كلها» ثم تُلقى دفعة واحدة (نص إصلاح
 * Chromium نفسه: crbug 572898003، التغيير 8618458). أُصلح في 157.0.8103.24، وChrome نفسه سليم. كان الالتفاف القديم يفصل الحركة بعد
 * رفع الإصبع ويعيدها مع كل لمسة، في كل نسخة: يفوته نصف الخلل حيث يوجد (الإصبع على الشاشة)، ويدفع أربع إعادات أسلوب لكل سحبة حيث لا
 * خلل. فالآن: في النسخ المعطوبة لا حركة مربوطة أصلًا (القيم نفسها تُكتب من هنا مرة في الإطار)، وفيما سواها CSS وحده ولا يلمسه أحد.
 */
export function scrollTimelineStalls(ua = globalThis.navigator?.userAgent ?? '', cap = globalThis.Capacitor) {
  const inApp = /; wv\)/.test(ua) || Boolean(cap?.isNativePlatform?.() && cap?.getPlatform?.() === 'android');
  const engine = Number(/Chrome\/(\d+)/.exec(ua)?.[1] ?? 153);
  return inApp && engine >= 153 && engine <= 156;
}

/**
 * `bar` اختياري: صفحة تملك طيّ شريطها بنفسها (المانجا) تمرّر null فلا يُلمس شريطها ولا يُطرح من المدى.
 * @param {{ hero: HTMLElement, bar?: HTMLElement|null, bg?: HTMLElement|null, head?: HTMLElement|null, layers?: DepthLayer[], active: () => boolean }} o
 * @returns {(() => void) & { pose: (y: number) => void }} فكّ الربط، و`pose` يضع الطبقات كما تكون عند موضع معيّن
 */
export function bindCollapsingHero({ hero, bar = null, bg = null, head = null, layers = [], active }) {
  let cachedHeroHeight = 0;
  let cachedBarHeight = 0;
  let cachedVh = globalThis.innerHeight || window.innerHeight || 800;
  const measure = () => {
    cachedHeroHeight = hero?.offsetHeight ?? 0;
    cachedBarHeight = bar?.offsetHeight ?? 0;
    cachedVh = globalThis.innerHeight || window.innerHeight || 800;
  };
  let queued = false, disposed = false;
  let last = null;
  const still = reduced();
  // عنصر يحرّكه CSS بخط زمني للتمرير (depth.js) لا يُكتب عليه transform: الكتابة من هنا متأخرة إطارًا عن التمرير.
  // يبقى هذا المسار لما لا يدعمه المحرك أو يعطبه (scrollTimelineStalls).
  const scrollDriven = (node) => !!node && (globalThis.getComputedStyle?.(node)?.animationName ?? 'none') !== 'none';
  const cssBg = scrollDriven(bg), cssHead = scrollDriven(head);
  // طبقة قد تكون دالة تُرجع العنصر الحالي: أنماط الصفحة تعيد رسم محتواها حين تصل البيانات
  const nodeOf = (l) => (typeof l.node === 'function' ? l.node() : l.node);
  const cssLayers = new Set(layers.filter((l) => scrollDriven(nodeOf(l))));
  const linked = cssBg || cssHead || cssLayers.size > 0;
  /** CSS يملك العمق كله: لا قيمة تُبنى هنا، وبلا شريط لا عمل مع التمرير أصلًا. */
  const whole = linked && (!bg || cssBg) && (!head || cssHead) && cssLayers.size === layers.length;
  // ما كُتب على كل عنصر: فوق مدى الطبقة أو تحته لا يتغير شيء، فلا تُبنى قيمة ولا تُكتب
  const wrote = new Map();
  const write = (node, key, style) => {
    if (wrote.get(node) === key) return;
    wrote.set(node, key);
    Object.assign(node.style, style());
  };
  const pose = (y) => {
    if (cachedHeroHeight <= 0) measure();
    const span = Math.max(1, cachedHeroHeight - cachedBarHeight);
    const p = collapseProgress(y, cachedHeroHeight, cachedBarHeight);
    const f = heroFrame(y, p, { still: still || whole });
    if (bg && f.bg && !cssBg) write(bg, f.bg, () => ({ transform: f.bg }));
    if (head && !cssHead) write(head, `${f.head}|${f.headOpacity}`, () => ({ ...(f.head && { transform: f.head }), opacity: String(f.headOpacity) }));
    for (const l of layers) {
      if (still || cssLayers.has(l)) continue;
      const node = nodeOf(l);
      if (!node) continue;
      const t = rangeProgress(y, l.range(span, cachedVh));
      write(node, `${t}|${span}|${cachedVh}`, () => { const v = l.at(t, span); return { transform: v.transform, ...(l.fades !== false && { opacity: String(v.opacity) }) }; });
    }
    return f;
  };
  const frame = () => {
    queued = false;
    // تبديل الأقسام يعيد الصفحة إلى أعلاها والقسم المغادر ما زال يُرى: بنره يبقى كما هو
    if (disposed || !hero.isConnected || !active() || hero.closest?.('.layering')) return;
    const { collapsed } = pose(window.scrollY);
    if (collapsed !== last) {
      last = collapsed;
      bar?.classList.toggle('collapsed', collapsed);
    }
  };
  const soon = () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(frame);
  };
  /** صفحة مخفية لا يُطلب لها إطار مع كل تمرير، ولا تُقاس حين يتغير حجمها: تُقاس حين تظهر. */
  const shown = () => !disposed && hero.isConnected && active();
  const onScroll = () => { if (!(whole && !bar) && shown()) soon(); };
  const onResize = () => {
    if (!shown()) { cachedHeroHeight = 0; return; }
    measure();
    soon();
  };
  let ro = null;
  if (typeof globalThis.ResizeObserver === 'function') {
    try {
      ro = new globalThis.ResizeObserver(onResize);
      if (hero) ro.observe(hero);
      if (bar) ro.observe(bar);
    } catch { ro = null; }
  }
  // بنر عاد إلى الشاشة بلا حدث تمرير (صفحته رجعت في موضع آخر)
  let eye = null;
  if (!linked && layers.length && typeof globalThis.IntersectionObserver === 'function') {
    try { eye = new globalThis.IntersectionObserver((seen) => { if (seen.some((e) => e.isIntersecting)) soon(); }); eye.observe(hero); } catch { eye = null; }
  }
  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', onResize, { passive: true });
  frame();
  const off = () => {
    disposed = true;
    window.removeEventListener('scroll', onScroll);
    window.removeEventListener('resize', onResize);
    ro?.disconnect?.();
    eye?.disconnect?.();
  };
  off.pose = (y) => { if (!linked) pose(Math.max(0, y)); };
  return off;
}
