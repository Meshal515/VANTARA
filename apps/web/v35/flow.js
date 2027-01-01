/**
 * وصل عملين في مكان واحد بتقدّم واحد (بلاغ المالك، 30 ديسمبر 2026: «وميض، اهتزاز، يختفي ويرجع»).
 *
 * كان كل بنر يُخفي القديم ثم يبدّل محتواه ثم يُظهر الجديد، ويصفّر أسلوبه حين يُرفع الإصبع فيرجع القديم كاملًا لحظة.
 * هنا القديم والجديد موجودان معًا، وt من 0 إلى 1 يقود كل طبقاتهما: الإصبع يحركه، والرفع يكمله من حيث هو، واللمسة في
 * منتصفه تمسكه حيث هو. لا تصفير ولا مؤقتات ولا استبدال. والمشترك بين العملين (الأزرار) يبقى في مكانه ولا يخفت.
 *
 * الطبقة: `{ node, at(t), base?, z?, solid?, cover? }` ترجع وضعها أرقامًا `{ x, y, s, o, w? }`، فتُحسب المفاتيح مسبقًا وتجري على خيط الرسم.
 * `solid`: صورة تملأ المكان وتغطي ما تحتها (‏`cover()` كم تغطي: 1 ما لم تقل غير ذلك)، وترتيبها فوق بعض يكتبه المحرك.
 */
import { DUR, EASE, SWIPE, drag, reduced } from './motion-system.js';

const STEPS = 12;
const lerp = (a, b, t) => a + (b - a) * t;
const full = (p) => ({ x: 0, y: 0, s: 1, o: 1, ...p });
export const css = (p, base = '') => ({
  transform: `${base}${base && ' '}translate3d(${p.x.toFixed(2)}px, ${p.y.toFixed(2)}px, 0) scale(${p.s.toFixed(4)})`, opacity: p.o.toFixed(4),
  ...(p.w === undefined ? null : { clipPath: `inset(0 ${p.w.toFixed(2)}px round 99px)` }),
});
const each = (a, b, fn) => Object.fromEntries(Object.keys(a).map((k) => [k, fn(a[k], b[k] ?? 0)]));

/**
 * مفاتيح طبقة من t0 إلى t1 بادئةً بوضعها الظاهر: إن كان غير وضعها المحسوب (قُوطعت حركة قبلها) يذوب الفرق مع الطريق.
 */
export function frames(layer, t0, t1, now = null) {
  const from = full(layer.at(t0)), off = now ? each(now, from, (a, b) => a - b) : each(from, from, () => 0);
  return Array.from({ length: STEPS + 1 }, (_, k) => {
    const left = (1 - k / STEPS) ** 2;
    return each(full(layer.at(lerp(t0, t1, k / STEPS))), off, (v, d) => v + d * left);
  });
}

/**
 * @param {{ layers: (from: any, to: any, side: number) => Array<{ node: HTMLElement, at: (t: number) => object }>, onRest?: (at: any) => void }} o
 *   onTurn(i): تقرر العمل الذي ستستقر عليه، والحركة بدأت: أزراره تُلمس من هذه اللحظة
 *   side: ‏1 التالي و‎-1 السابق. و`to` قد يكون null: لا جار، أو استقرار من منتصف حركة قُوطعت
 */
export function createFlow({ layers, onRest = null, onTurn = null }) {
  let a = null, b = null, side = 1, t = 0, run = null, grip = null;
  const seen = new Map(); // ما على الشاشة الآن: العقدة ووضعها
  const bases = new WeakMap(); // تحويل ثابت يسبق الوضع (عنصر يتوسّط مكانه بأسلوبه)
  const solid = new WeakMap(); // صورة معتمة تحت غيرها: تبقى حتى تُغطى، فلو خفتت لظهر سواد من خلفها. وقيمتها كم تغطي
  let pile = []; // المعتمة كما هي فوق بعض الآن، من الأسفل
  const put = (node, p) => { seen.set(node, p); Object.assign(node.style, css(p, bases.get(node))); };
  const layersOf = () => { const all = layers(a, b, side); for (const l of all) { if (l.base) bases.set(l.node, l.base); if (l.solid) solid.set(l.node, l.cover ?? null); } restack(all); return all; };
  /**
   * زوج جديد يغيّر من فوق مَن: الذي كان مغطى يصير هو الذي يدخل. ما تراه العين من كل صورة شفافيتها في ما تركه ما فوقها، فتُعاد كتابة
   * الشفافيات للترتيب الجديد على ما كانت تراه نفسه. كان السابق محسوبًا «ظاهرًا كله» وهو تحت الحالي، فمن قلب ورجع قبل أن تهدأ رآه كاملًا
   * إطارًا ثم يخفت (مقطع المالك، 1 يناير 2027).
   */
  function restack(mine) {
    const own = mine.filter((l) => l.solid).map((l) => l.node);
    if (!own.length) return;
    const was = pile.filter((n) => seen.has(n)), next = [...was.filter((n) => !own.includes(n)), ...own], share = new Map();
    const covers = (n) => solid.get(n)?.() ?? 1;
    let clear = 1;
    for (const n of [...was].reverse()) { const k = seen.get(n).o * covers(n); share.set(n, clear * k); clear *= 1 - k; }
    clear = 1;
    for (const n of [...next].reverse()) {
      if (!share.has(n)) continue;
      const k = clear > 1e-3 ? Math.min(1, share.get(n) / clear) : 1;
      seen.set(n, { ...seen.get(n), o: Math.min(1, k / covers(n)) });
      clear *= 1 - k;
    }
    next.forEach((n, i) => { n.style.zIndex = String(i - next.length); });
    pile = next;
  }
  /** من فوق مَن: يتبدل في المنتصف، حيث يتساوى الاثنان. */
  const stack = (all, at) => { for (const l of all) if (l.z) l.node.style.zIndex = String(l.z(at)); };
  const fade = (node, p, k) => (solid.has(node) ? p : { ...p, o: p.o * k });

  /**
   * أوقف الحركة حيث تراها العين. العمل الذي كانت ذاهبة إليه صار هو الحالي، وما بقي من غيره يذوب مع ما بعدها.
   * ترجع ما أُمسك `{ from, to, side, t, on }` (‏on: كانت ذاهبة إلى to) لمن يكمل الزوج نفسه: ‎`pose(to, side, t, from)`.
   */
  function take() {
    grip = null;
    if (!run) return null;
    const { sets, t0, t1, anims } = run, p = anims[0].effect?.getComputedTiming?.().progress ?? 0;
    const was = b === null ? null : { from: a, to: b, side, t: lerp(t0, t1, p), on: t1 === 1 };
    run = null;
    const k = Math.min(STEPS - 1, Math.floor(p * STEPS)), f = p * STEPS - k;
    for (const { node, set } of sets) put(node, each(set[k], set[k + 1], (x, y) => lerp(x, y, f)));
    for (const x of anims) { x.onfinish = x.oncancel = null; x.cancel(); }
    if (t1 === 1) a = b;
    b = null; t = 0;
    return was;
  }

  function rest() {
    if (t >= 1) a = b;
    b = null; t = 0; grip = null;
    for (const node of seen.keys()) { node.style.transform = ''; node.style.opacity = ''; node.style.clipPath = ''; }
    seen.clear();
    onRest?.(a);
  }

  function play(t1, { duration = DUR.enter, easing = EASE.enter } = {}) {
    grip = null;
    onTurn?.(t1 === 1 ? b : a);
    const mine = layersOf(), own = new Set(mine.map((l) => l.node));
    // ما بقي ظاهرًا من عمل ثالث (قلبتان متتاليتان) يخفت من وضعه، لا يُقطع
    const left = [...seen].filter(([node, p]) => !own.has(node) && p.o > 0.001);
    const sets = [
      ...mine.map((l) => ({ node: l.node, set: frames(l, t, t1, seen.get(l.node)) })),
      ...left.map(([node, p]) => ({ node, set: frames({ at: (q) => fade(node, p, 1 - q) }, 0, 1) })),
    ];
    for (const { node, set } of sets) put(node, set.at(-1));
    if (reduced() || !sets[0]?.node.animate) { t = t1; return rest(); }
    const anims = sets.map(({ node, set }) => node.animate(set.map((p) => css(p, bases.get(node))), { duration, easing, fill: 'both' }));
    const t0 = t, me = (run = { sets, t0, t1, anims }), clock = anims[0].effect;
    if (mine.some((l) => l.z)) (function watch() {
      if (run !== me) return;
      const at = lerp(t0, t1, clock?.getComputedTiming?.().progress ?? 1);
      stack(mine, at);
      if (at < 0.5 && t1 === 1) requestAnimationFrame(watch);
    }());
    // إلغاء خارجي (إخفاء الصفحة أو فصل العنصر) ينهي الزوج أيضًا. المقاطعة بالإصبع تفصل المعالج في take.
    anims[0].onfinish = anims[0].oncancel = () => {
      if (run !== me) return;
      run = null;
      anims[0].onfinish = anims[0].oncancel = null;
      t = t1;
      rest();
      for (const x of anims) x.cancel();
    };
  }

  return {
    get at() { return a; },
    get to() { return b; },
    get t() { return t; },
    get moving() { return Boolean(run); },
    take,
    /** بلا حركة: هذا هو المعروض. */
    set(i) { take(); a = i; t = 0; rest(); },
    /** الإصبع: `next` هو الجار الذي يطل، و`p` كم وصل. `from` حين تجاوز الإصبع عملًا كاملًا إلى ما بعده. */
    pose(next, dir, p, from = a) {
      if (run) take();
      const same = grip && grip.next === next && grip.from === from && grip.dir === dir && grip.width === globalThis.innerWidth;
      a = from; b = next; side = dir; t = Math.max(0, Math.min(1, p));
      // لا نعيد قياس النقاط وكتابة ترتيب الصور في كل حركة للإصبع على الزوج نفسه.
      const mine = same ? grip.layers : layersOf();
      // أول لمسة لهذا الزوج: ما تراه العين قد يخالف وضعه المحسوب (مُسك في منتصف حركة)، والفرق يذوب مع مشي الإصبع
      if (!same) {
        const off = new Map();
        for (const l of mine) if (seen.has(l.node)) off.set(l.node, each(seen.get(l.node), full(l.at(t)), (x, y) => x - y));
        const own = new Set(mine.map((l) => l.node));
        grip = { next, from, t, dir, width: globalThis.innerWidth, layers: mine, off, left: [...seen].filter(([node]) => !own.has(node)) };
      }
      stack(mine, t);
      const k = Math.max(0, 1 - Math.abs(t - grip.t) / 0.35) ** 2;
      for (const [node, seenAt] of grip.left) put(node, fade(node, seenAt, k));
      for (const l of mine) { const off = grip.off.get(l.node), at = full(l.at(t)); put(l.node, off ? each(at, off, (v, d) => v + d * k) : at); }
    },
    /** أكمل إلى `next` من حيث تراه العين. */
    go(next, dir, options) {
      if (run) take();
      if (next === a) return void play(0, options);
      if (b !== next) t = 0;
      b = next; side = dir;
      play(1, options);
    },
    /** ارجع إلى الحالي، أو استقر عليه من منتصف حركة. */
    back(options) { if (run) take(); if (b !== null || seen.size) play(0, options); },
  };
}

/** عمق المشهد: الجديد يظهر فوق القديم وهو في مكانه، وكلاهما ينزاح ويكبر قليلًا فلا تنكشف حافة. */
export function pictureLayers(out, into, side, width, { covers = null, through = 0 } = {}) {
  const shift = side * width * 0.05, cover = (node) => (covers ? () => covers(node) : null);
  return [
    out && { node: out, solid: true, cover: cover(out), at: (t) => ({ x: shift * t, s: 1 + 0.12 * t }) },
    // `through`: الجديد يُرى الآن من خلف الحالي (لم تُرسم صورته بعد)، فيبدأ مما يُرى منه لا من العدم
    into && { node: into, solid: true, cover: cover(into), at: (t) => ({ x: -shift * (1 - t), s: 1.12 - 0.12 * t, o: through + (1 - through) * t }) },
  ].filter(Boolean);
}
/** كلام القديم ينتهي قبل أن يبدأ كلام الجديد: لا نصّان فوق بعض في منتصف الطريق (المالك، 31 ديسمبر 2026). */
const TURN = 0.45;
const leaves = (t) => Math.max(0, 1 - t / TURN), enters = (t) => Math.max(0, (t - TURN) / (1 - TURN));
/** الكلام: القديم يمشي مع الإصبع ويخفت، والجديد يدخل من الجهة الأخرى معه. */
export function copyLayers(out, into, side, width) {
  const shift = side * width * 0.6; // اسمان لا يتراكبان وهما يمران
  return [
    ...out.map((node) => ({ node, at: (t) => ({ x: shift * t, o: leaves(t) }) })),
    ...into.map((node) => ({ node, at: (t) => ({ x: -shift * (1 - t), o: enters(t) }) })),
  ];
}
/**
 * الأزرار في مكانها: ما تشابه منها لا يتغير فيه بكسل (home-look.css يجمع الطبقتين جمعًا)، وما اختلف يذوب. وبلا جار (`into` فارغ: لمسة
 * أمسكت القلبة في منتصفها) تبقى أزرار الحالي كاملة: كانت تسقط من الطبقات فتُحسب بقايا عمل سابق، فيذوب «شاهد» تحت الإصبع ثم يرجع دفعة
 * واحدة (مقطع المالك، 31 ديسمبر 2026).
 */
export const steadyLayers = (out, into) => (into ? [...out.map((node) => ({ node, at: (t) => ({ o: 1 - t }) })), ...into.map((node) => ({ node, at: (t) => ({ o: t }) }))] : out.map((node) => ({ node, at: () => ({}) })));

/**
 * بنر أعمال يُقلَّب بالإصبع: كل عمل يُبنى مرة ويبقى هو وجاراه في الصفحة، فلا شيء يُعاد رسمه وأنت تقلّب.
 *
 * @param {object} o
 *   stage   ما يُسحب، وpictures حاوية الصور، وlines حاوية الكلام والأزرار
 *   build(i) → { art, root, copy: Node[], steady: Node[], shown: Promise, covers?: () => number } ‏(shown: صورته رُسمت، وcovers كم تغطي ما خلفها قبل ذلك)
 *   dots نقاط البنر (home-look.js) تمشي مع الإصبع. next(i, side) الجار أو null عند الطرف، وready(i) جهز ليظهر، وonLate(i, side) قُلب إليه قبل أن يجهز
 *   onAim(i, side) تقرر العمل الجديد (النقاط والتشكيلة)، وonRest(i) استقر، وonGrab الإصبع على البنر، وonRelease رُفع بلا قلب
 */
export function createWorkFlow({ stage, pictures, lines, build, next, dots = null, ready = () => true, onAim = null, onRest = null, onGrab = null, onRelease = null, onLate = null, rtl = () => true }) {
  const works = new Map();
  // الصور تُرتَّب بأرقام سالبة (layers)، فحاويتها طبقة وحدها دائمًا: بلا ذلك تنزل الصورة خلف خلفية الحاوية وتختفي مع أول سحبة. كانت
  // كذلك صدفةً ما دامت حركة التمرير تعمل عليها، لا على جوال المالك ولا في أعلى الصفحة (فيديو شاشة المحاكي، 1 يناير 2027)
  pictures.style.isolation = 'isolate';
  // عرض البنر يُقرأ مرة لكل عرض شاشة: قراءته مع كل حركة إصبع، بعد كتابة أوضاع الطبقات، تعيد تخطيط الصفحة في كل إطار
  let wide = 0, at = null;
  const width = () => { if (!wide || at !== globalThis.innerWidth) { at = globalThis.innerWidth; wide = stage.clientWidth; } return wide || 1; };
  const signOf = (side) => (rtl() ? side : -side);
  const show = (node, on) => node.classList.toggle('flow-off', !on);
  const get = (i) => {
    let w = works.get(i);
    if (!w) {
      w = { shownYet: false, ...build(i) };
      works.set(i, w);
      for (const n of [w.art, ...w.copy, ...w.steady]) show(n, false);
      w.root.inert = true;
      void Promise.resolve(w.shown).then(() => { w.shownYet = true; });
    }
    if (!w.art.isConnected) pictures.prepend(w.art);
    if (!w.root.isConnected) lines.append(w.root);
    return w;
  };
  let under = null; // صورة السابق تبقى تحت الجديدة حتى تُرسم: لا إطار فارغ
  const flow = createFlow({
    layers: (from, to, side) => {
      const out = get(from), into = to === null ? null : get(to), dir = signOf(side);
      // ما ليس في الحركة تحت الجميع، والمحرك يرتب ما فيها (restack)
      for (const w of works.values()) if (w !== out && w !== into) w.art.style.zIndex = '-9';
      lines.classList.add('flowing');
      const covers = (node) => (node === out.art ? out : into).covers?.() ?? 1;
      return [...pictureLayers(out.art, into?.art, dir, width(), { covers, through: into && into.art === under && !out.shownYet ? 1 - covers(out.art) : 0 }), ...copyLayers(out.copy, into?.copy ?? [], dir, width()), ...steadyLayers(out.steady, into?.steady), ...(dots?.layers(from, to ?? from) ?? [])];
    },
    onTurn: (i) => { for (const [k, w] of works) { for (const n of [...w.copy, ...w.steady]) show(n, k === i); w.root.inert = k !== i; } },
    onRest: (i) => {
      const now = get(i), keep = new Set([i, next(i, 1), next(i, -1)]);
      lines.classList.remove('flowing');
      dots?.set(i);
      if (!now.shownYet && under && under !== now.art) {
        const old = under;
        void Promise.resolve(now.shown).then(() => setTimeout(() => { if (flow.at === i && !flow.moving) show(old, false); }, DUR.big));
      }
      for (const [k, w] of works) {
        const on = k === i;
        for (const n of [...w.copy, ...w.steady]) show(n, on);
        show(w.art, on || (w.art === under && !now.shownYet));
        w.art.style.zIndex = on ? '-1' : '-9'; // الذي ينتظر تحته لا يعلوه بعد سحبة رجعت
        w.root.inert = !on;
        if (!keep.has(k) && (now.shownYet || w.art !== under)) { w.art.remove(); w.root.remove(); works.delete(k); }
      }
      if (now.shownYet) under = now.art;
      else void Promise.resolve(now.shown).then(() => { if (flow.at === i) under = now.art; });
      onRest?.(i);
      for (const k of keep) if (k !== null && k !== undefined && ready(k)) get(k);
    },
  });
  const go = (i, side, options) => { flow.go(i, side, options); onAim?.(i, side); };

  let slop = 0;
  drag(stage, {
    start: () => { slop = 0; onGrab?.(); flow.take(); },
    move: (dx) => {
      if (flow.at === null) return;
      slop ||= Math.sign(dx) * SWIPE.slop; // ما قبل أن يُعدّ سحبًا لا يقفز به البنر
      const p = (dx - slop) / (width() * 0.8), side = signOf(Math.sign(p) || 1), i = next(flow.at, side);
      // عند الطرف، أو جار لم يجهز: يلين قليلًا ثم يرجع
      if (i === null || !ready(i)) flow.pose(null, side, Math.min(0.16, Math.abs(p) * 0.3));
      else flow.pose(i, side, Math.abs(p));
    },
    end: (step) => {
      if (flow.at === null) return;
      const i = step ? next(flow.at, step) : null;
      if (i === null) flow.back();
      else if (ready(i)) go(i, step, { duration: DUR.big });
      else { flow.back(); onLate?.(i, step); }
    },
    rest: () => { if (!flow.moving) { flow.back(); if (!flow.moving) onRelease?.(); } },
  });
  return { go, get at() { return flow.at; }, get moving() { return flow.moving; }, set: (i) => { get(i); flow.set(i); }, warm: (i) => get(i).shown, drawn: (i) => Boolean(works.get(i)?.shownYet) };
}
