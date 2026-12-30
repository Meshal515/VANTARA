/**
 * الوصل (Shared element): شيء واحد يتحوّل إلى التالي من موضعه، بأي مقاس وأي قص، بعمق ثلاثي الأبعاد.
 *
 * النافذة (joint) عنصر حقيقي على الشاشة لا شبح يُبدَّل: تأخذ مكانها الجديد في التخطيط فورًا، ثم تُرى آتية من حيث
 * كانت. مقاسها يتغير بـscale، والصورة داخلها يُعكس عليها التكبير فلا تتمدد، وتبقى مقصوصة كـobject-fit: cover في
 * كل لحظة. لذلك كل الحركة transform وopacity على المؤلِّف، ولا قفزة عند النهاية: آخر إطار هو أسلوب الراحة نفسه.
 *
 *   const j = createJoint(host, { place });          نافذة داخل حاوية
 *   j.go(spec, { from, turn, lift, flip, scrub })    من حيث هي الآن (أو من عنصر) إلى مكان spec
 *   flight.join(from, to, …)                         نافذة عابرة بين صفحتين (createFlight)
 *   flipKeyed(root, mutate)                          ما يبقى بين قائمتين ينتقل إلى مكانه الجديد
 *
 * المقاطعة تكمل من الموضع الظاهر. والسحب يمسك الحركة بالإصبع (seek) ثم يطلقها أمامًا أو خلفًا. وبعد كل حركة لا
 * يبقى منها شيء: لا طبقة ولا مؤقت ولا أسلوب مثبت. و«تقليل الحركة» تلاشٍ قصير في المكان نفسه.
 */
import { DUR, EASE, reduced } from './motion-system.js';

const STEPS = 30;
const mix = (a, b, t) => a + (b - a) * t;
const bell = (t) => Math.sin(Math.PI * t);
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const px = (n) => `${n.toFixed(2)}px`;

// ───── الحساب (نقي، له اختبارات) ─────
/** مقاس الصورة التي تغطي صندوقًا (object-fit: cover). */
export const coverSize = (w, h, a) => (a > w / h ? { w: h * a, h } : { w, h: w / a });

/** وضع ناقصه مكمَّل: مستطيل على شاشة حاويته، وميله، وعمقه، وكم يتجاوز حدوده (bleed) كي تخرج زواياه من القص، وكم من هذا
 *  التجاوز تغطيه الصورة (over): صفر في الراحة لأنه خارج القص، وكله في الطريق لأنه يُرى. */
export const pose = (p) => ({ bleed: 0, over: 0, ry: 0, rx: 0, rz: 0, z: 0, p: 1100, r: 0, shadow: 0, gloss: 0, ...p });

const LERP = ['x', 'y', 'w', 'h', 'bleed', 'ry', 'rx', 'rz', 'z', 'p', 'shadow', 'gloss'];
export function mixPose(a, b, t) {
  const o = { r: b.r };
  for (const k of LERP) o[k] = mix(a[k], b[k], t);
  return o;
}
const EDGE = 0.08;
/** تغطية الهامش: تبدأ من حيث هي (المقاطعة لا تقفز)، وتعود إلى الصفر في آخر خطوة من الطريق. */
const covered = (q, a, t) => { q.over = mix(a.over, q.bleed * clamp((1 - t) / EDGE), clamp(t / EDGE)); return q; };
/** مقياس نافذة وضعها `q` وصندوقها في التخطيط `F`. */
const scaleOf = (q, F) => ({ sx: (q.w + 2 * q.bleed) / F.w, sy: (q.h + 2 * q.bleed) / F.h });

/** transform النافذة: مركزها ينتقل، ثم المنظور حول مركزها هي (فلا يميل طريقها). */
export function boxTransform(q, F) {
  const { sx, sy } = scaleOf(q, F);
  return `translate3d(${px(q.x + q.w / 2 - F.x - F.w / 2)}, ${px(q.y + q.h / 2 - F.y - F.h / 2)}, 0px) perspective(${px(q.p)}) translate3d(0px, 0px, ${px(q.z)}) rotateY(${q.ry.toFixed(2)}deg) rotateX(${q.rx.toFixed(2)}deg) rotateZ(${q.rz.toFixed(2)}deg) scale(${sx.toFixed(5)}, ${sy.toFixed(5)})`;
}
/** transform اللوح (الصورة كاملة بلا قص) داخل النافذة: يعكس مقياسها فتبقى الصورة بنسبتها ومقصوصة في موضعها. */
export function plateTransform(q, F, img, zoom = 1) {
  const { sx, sy } = scaleOf(q, F);
  const m = q.over ?? 0, W = q.w + 2 * m, H = q.h + 2 * m;
  const base = coverSize(F.w, F.h, img.a), d = coverSize(W, H, img.a);
  const w = d.w * zoom, h = d.h * zoom;
  const ox = q.bleed - m + (W - w) * img.x, oy = q.bleed - m + (H - h) * img.y;
  return `translate(${px(ox / sx)}, ${px(oy / sy)}) scale(${(w / base.w / sx).toFixed(5)}, ${(h / base.h / sy).toFixed(5)})`;
}
/** نص داخل نافذة تتغير: يبقى بمقاسه وعلى مسافته من زاويته السفلية اليمنى. */
export function uprightTransform(q, F, gap) {
  const { sx, sy } = scaleOf(q, F);
  return `translate(${px(gap.right * (1 - 1 / sx))}, ${px(gap.bottom * (1 - 1 / sy))}) scale(${(1 / sx).toFixed(5)}, ${(1 / sy).toFixed(5)})`;
}

/** طريق الطيّ: يصغر قليلًا ويبتعد ويميل في منتصفه، ثم يستقر. */
export const foldPath = (a, b, { turn = 0, tip = 0, lift = 0, dip = 0 } = {}) => (t) => {
  const q = covered(mixPose(a, b, t), a, t), k = bell(t);
  q.ry += turn * k; q.rx += tip * k; q.z -= lift * k;
  if (dip) { const cut = dip * k; q.x += (q.w * cut) / 2; q.y += (q.h * cut) / 2; q.w *= 1 - cut; q.h *= 1 - cut; }
  return q;
};
/** طريق القلب: ورقة تدور حتى حدّها، والوجه الآخر يكمل الدورة. الوجهان لا يُريان معًا أبدًا. */
export const flipPath = (a, b, { turn = 1, lift = 0 } = {}) => (t, back = t > 0.5) => {
  const q = covered(mixPose(a, b, t), a, t);
  q.ry = back ? mix(-90 * turn, b.ry, (t - 0.5) * 2) : mix(a.ry, 90 * turn, t * 2);
  q.z -= lift * bell(t);
  return q;
};

/** منحنى المكعّب كما يحسبه المتصفح، ومعكوسه: من موضع الإصبع إلى زمن الحركة الذي يطابقه، فالإطلاق بلا قفزة. */
export function bezier(css) {
  const [x1, y1, x2, y2] = (css.match(/-?[\d.]+/g) ?? [0, 0, 1, 1]).map(Number);
  const at = (a, b, s) => 3 * (1 - s) ** 2 * s * a + 3 * (1 - s) * s ** 2 * b + s ** 3;
  const solve = (f, v) => { let lo = 0, hi = 1; for (let i = 0; i < 26; i++) { const m = (lo + hi) / 2; if (f(m) < v) lo = m; else hi = m; } return (lo + hi) / 2; };
  return {
    ease: (t) => (t <= 0 ? 0 : t >= 1 ? 1 : at(y1, y2, solve((s) => at(x1, x2, s), t))),
    invert: (v) => (v <= 0 ? 0 : v >= 1 ? 1 : at(x1, x2, solve((s) => at(y1, y2, s), v))),
  };
}

// ───── مسار واحد لكل ما يتحرك معًا ─────
/**
 * حركات بزمن واحد: تبدأ وتقف وتنعكس معًا. `parts`: ‏[عنصر، إطارات]. `seek(p)` يمسكها بالإصبع، و`release(on)` يكملها أو
 * يعيدها. `onEnd(on)` مرة واحدة؛ والحركات تُحرَّر بعده فيرجع كل عنصر لأسلوبه.
 */
export function track(parts, { ms = DUR.join, easing = EASE.move, held = false, onEnd = () => {} } = {}) {
  const curve = bezier(easing);
  const list = parts.filter(([n]) => n?.animate).map(([n, frames]) => n.animate(frames, { duration: ms, easing: held ? EASE.linear : easing, fill: 'both' }));
  let over = false, on = true, p = 0;
  const finish = (reached) => {
    if (over) return;
    over = true;
    if (list[0]) { list[0].onfinish = null; }
    onEnd(reached);
    for (const a of list) a.cancel();
  };
  if (!list.length) { over = true; onEnd(true); }
  else {
    list[0].onfinish = () => finish(on);
    if (held) for (const a of list) { a.pause(); a.currentTime = 0; }
  }
  return {
    get over() { return over; },
    /** أين هي الآن على طريقها (بعد المنحنى). */
    progress: () => (over ? 1 : held ? p : list[0]?.effect?.getComputedTiming?.().progress ?? 1),
    seek(v) { if (over || !held) return; p = clamp(v, 0, 0.999); for (const a of list) a.currentTime = p * ms; },
    release(forward) {
      if (over || !held) return;
      held = false; on = forward;
      const t = curve.invert(p) * ms;
      // الإصبع بلغ الطرف الذي تقصده: تنتهي هنا. `play()` من هناك تعيدها من الطرف الآخر (مواصفة Web Animations)، فكان سحبٌ
      // رجع إلى بدايته يومض العمل التالي كاملًا
      if (forward ? t >= ms - 1 : t <= 1) return finish(forward);
      for (const a of list) { a.effect.updateTiming({ easing }); a.playbackRate = forward ? 1 : -1; a.currentTime = t; a.play(); }
    },
    pause() { if (!over) for (const a of list) a.pause(); },
    resume() { if (!over && !held) for (const a of list) a.play(); },
    /** مقاطعة: الموضع قُرئ قبلها، ومن يليها يكمل منه. */
    drop() { if (over) return; over = true; if (list[0]) list[0].onfinish = null; for (const a of list) a.cancel(); },
  };
}

// ───── الصور ─────
const sizes = new Map();
/** نسبة الصورة بعد فكّها، من ذاكرة صغيرة: النافذة تحتاج النسبة قبل أول إطار. */
export function ratioOf(src) {
  if (!src) return Promise.resolve(null);
  const hit = sizes.get(src);
  if (hit) return hit;
  const img = new Image();
  img.referrerPolicy = 'no-referrer';
  img.decoding = 'async';
  const job = new Promise((ok) => {
    img.onload = () => { img.onload = img.onerror = null; job.a = img.naturalWidth / img.naturalHeight || 1; ok(job.a); };
    img.onerror = () => { img.onload = img.onerror = null; sizes.delete(src); ok(null); };
  });
  img.src = src;
  sizes.set(src, job);
  while (sizes.size > 80) sizes.delete(sizes.keys().next().value);
  return job;
}
export const knownRatio = (src) => sizes.get(src)?.a ?? null;

/** مستطيل عنصر داخل حاوية، بلا ما عليه من ميل: أساس كل «من» و«إلى». */
export function rectIn(node, host) {
  const r = node.getBoundingClientRect(), h = host.getBoundingClientRect();
  return { x: r.left - h.left, y: r.top - h.top, w: r.width, h: r.height };
}
const layoutBox = (n) => ({ x: n.offsetLeft, y: n.offsetTop, w: n.offsetWidth || 1, h: n.offsetHeight || 1 });

// ───── النافذة ─────
/**
 * `spec`: { id, image: { src, a, x, y }, place(node), rest } — place يضع النافذة في مكانها بأصناف CSS أو أسلوب، وrest
 * ميلها وعمقها حين تستقر.
 */
export function createJoint(host, { doc = host.ownerDocument, className = '' } = {}) {
  const make = (cls, tag = 'span') => { const n = doc.createElement(tag); n.className = cls; return n; };
  const node = make(`jt ${className}`.trim());
  const shadow = make('jt-shadow', 'i'), clip = make('jt-clip'), gloss = make('jt-gloss', 'i');
  clip.append(gloss);
  node.append(shadow, clip);
  host.append(node);
  let layers = [], spec = null, run = null, path = null, fades = null;

  function plate(image) {
    const p = make('jt-plate');
    const i = doc.createElement('img');
    i.alt = ''; i.decoding = 'async'; i.draggable = false; i.referrerPolicy = 'no-referrer';
    i.src = image.src;
    i.style.objectPosition = `${image.x * 100}% ${image.y * 100}%`;
    p.append(i);
    clip.insertBefore(p, gloss);
    return { node: p, image };
  }
  /** مكان المواصفة وحدها: ما كتبته حركة سابقة على النافذة يُمحى قبلها. */
  const lay = (s) => { node.style.cssText = ''; s.place(node); };
  const settleStyle = (s) => {
    const r = pose({ ...layoutBox(node), ...s.rest });
    node.style.transform = r.ry || r.rx || r.rz ? boxTransform({ ...r, bleed: 0 }, r) : '';
    shadow.style.opacity = String(r.shadow);
    gloss.style.opacity = String(r.gloss);
    clip.style.borderRadius = r.r ? `${r.r}px` : '';
    for (const l of layers) { l.node.style.cssText = ''; }
  };
  const restPose = (s) => pose({ ...layoutBox(node), ...s.rest });

  /** أين النافذة وماذا فيها هذه اللحظة. */
  function now() {
    if (!spec) return null;
    if (!run || run.over) return { pose: restPose(spec), top: 1 };
    const t = run.progress();
    return { pose: path(t), top: fades(t) };
  }
  function show(next) {
    run?.drop(); run = null;
    for (const l of layers) l.node.remove();
    layers = next.image?.src ? [plate(next.image)] : [];
    spec = next;
    lay(next);
    settleStyle(next);
  }

  /**
   * @param {object} next
   * @param {{ from?: object|null, turn?: number, tip?: number, lift?: number, dip?: number, flip?: boolean, held?: boolean, link?: (at: Function) => any[], ms?: number, onEnd?: (on: boolean) => void }} o
   */
  function go(next, o = {}) {
    if (!spec && !o.from) { show(next); o.link?.(); o.onEnd?.(true); return null; }
    const was = now();
    const start = o.from ? pose(o.from) : was.pose;
    const prev = spec;
    run?.drop();
    // طبقة لم تكتمل قبل المقاطعة تبقى بشفافيتها الظاهرة، والجديدة فوقها: لا ومضة ولا رجوع
    const top = layers[layers.length - 1];
    if (top && was) top.o = (top.o ?? 1) * was.top;
    const same = top && next.image && top.image.src === next.image.src;
    const fresh = same || !next.image?.src ? null : plate(next.image);
    if (fresh) layers.push(fresh);
    const mark = layers.length;
    spec = next;
    lay(next);
    const end = restPose(next);
    // الصندوق في التخطيط هو الأكبر من الطرفين: المتصفح يرسم النافذة بمقاسه ثم يصغّرها، فلا تُرى مكبّرة مغبّشة
    if (start.w * start.h > node.offsetWidth * node.offsetHeight) Object.assign(node.style, { inset: 'auto', margin: '0', aspectRatio: 'auto', left: px(start.x), top: px(start.y), width: px(start.w), height: px(start.h) });
    const F = layoutBox(node);

    if (reduced() || !node.animate) {
      lay(next);
      settleStyle(next);
      o.link?.();
      const done = () => { prune(); o.onEnd?.(true); };
      const a = fresh && node.animate && doc.documentElement.dataset.motion !== 'off' ? fresh.node.animate([{ opacity: 0 }, { opacity: 1 }], { duration: DUR.small, easing: EASE.linear }) : null;
      if (a) a.onfinish = done; else done();
      return null;
    }

    const turned = o.flip && Math.abs(start.ry) < 90;
    path = turned ? flipPath(start, end, o) : foldPath(start, end, o);
    fades = turned ? (t) => (t > 0.5 ? 1 : 0) : (t) => (fresh ? clamp((t - 0.24) / 0.36) : 1);
    const times = [];
    for (let i = 0; i <= STEPS; i++) times.push([i / STEPS, i / STEPS > 0.5]);
    if (turned) times.splice(STEPS / 2 + 1, 0, [0.5, true]);
    const at = (fn) => times.map(([t, back]) => ({ offset: t, ...fn(path(t, back), t, back) }));
    const small = start.r && start.w * start.h < end.w * end.h ? start : end.r ? end : start;
    const ss = scaleOf(small, F);
    clip.style.borderRadius = small.r ? `${px(small.r / ss.sx)} / ${px(small.r / ss.sy)}` : '0';
    shadow.style.borderRadius = clip.style.borderRadius;
    node.style.transform = '';
    const parts = [
      [node, at((q) => ({ transform: boxTransform(q, F) }))],
      [shadow, at((q) => ({ opacity: q.shadow }))],
      [gloss, at((q) => ({ opacity: q.gloss }))],
    ];
    layers.forEach((l) => {
      const base = coverSize(F.w, F.h, l.image.a);
      Object.assign(l.node.style, { inset: 'auto', left: '0', top: '0', width: px(base.w), height: px(base.h) });
      const fit = l === fresh || !same ? l.image : null;
      const from = l.image, to = same && l === top ? next.image : l.image;
      const f = l === fresh ? fades : () => l.o ?? 1;
      const grow = same && l === top ? (t) => mix(l.o ?? 1, 1, clamp(t * 2)) : f;
      parts.push([l.node, at((q, t, back) => ({
        transform: plateTransform(q, F, fit ?? { a: from.a, x: mix(from.x, to.x, t), y: mix(from.y, to.y, t) }, 1 + 0.06 * bell(t)),
        opacity: turned && l === fresh ? (back ? 1 : 0) : grow(t),
      }))]);
    });
    if (same) { top.image = next.image; top.node.firstChild.style.objectPosition = `${next.image.x * 100}% ${next.image.y * 100}%`; }
    parts.push(...(o.link?.() ?? []).filter(Boolean));

    run = track(parts, {
      held: o.held, ms: o.ms ?? DUR.join, easing: o.easing ?? EASE.move,
      onEnd(on) {
        if (on) { if (top) top.o = 1; lay(next); settleStyle(next); prune(); } else {
          // رجعت بالإصبع: ما كان قبلها يعود مالكًا، والجديدة تُزال
          if (fresh) { fresh.node.remove(); layers = layers.filter((l) => l !== fresh); }
          spec = prev;
          if (prev) { lay(prev); settleStyle(prev); }
        }
        o.onEnd?.(on);
      },
    });
    /** بعد الاستقرار صورة واحدة. طبقات أُضيفت بعد هذه الحركة ليست لها. */
    function prune() { const keep = layers[mark - 1]; for (const l of layers.slice(0, mark - 1)) l.node.remove(); layers = [keep, ...layers.slice(mark)].filter(Boolean); if (keep) keep.o = 1; }
    return run;
  }

  const api = {
    node, show, go, now,
    get spec() { return spec; },
    get moving() { return Boolean(run && !run.over); },
    get track() { return run; },
    /** صورة أوضح للعمل نفسه وصلت متأخرة: تحل محل الظاهرة في مكانها بتلاشٍ. */
    refine(image) {
      if (!spec || spec.image?.src === image.src) return;
      if (run && !run.over) return void setTimeout(() => { if (node.isConnected) this.refine(image); }, DUR.exit);
      const next = { ...spec, image };
      const fresh = plate(image);
      const old = layers;
      layers = [fresh]; spec = next;
      const a = fresh.node.animate?.([{ opacity: 0 }, { opacity: 1 }], { duration: DUR.big, easing: EASE.move });
      const done = () => { for (const l of old) l.node.remove(); };
      if (a) { a.onfinish = done; a.oncancel = done; } else done();
    },
    destroy() { run?.drop(); node.remove(); layers = []; spec = null; node.joint = null; },
    /** وضعها على الشاشة وصورتها: بداية وصل يخرج منها إلى صفحة أخرى. */
    source() { const h = host.getBoundingClientRect(), q = now()?.pose; return q && spec.image ? { node, image: { ...spec.image }, pose: { ...q, x: q.x + h.left, y: q.y + h.top, bleed: 0, shadow: 0 } } : null; },
  };
  node.joint = api;
  return api;
}

// ───── بين صفحتين ─────
/**
 * هواء فوق الصفحات: نافذة تعبر من عنصر في صفحة إلى عنصر في أخرى، ثم تُزال وقد غطّت الحقيقي تمامًا. كل عبور جديد
 * يلغي ما قبله (رجوع سريع لا يترك نافذة معلّقة).
 */
/** كلمات عنصر نصي بمواضعها على الشاشة وحجم خطها. */
export function textPose(node) {
  const doc = node?.ownerDocument, view = doc?.defaultView, words = [];
  if (!view?.NodeFilter || !doc.createRange) return null;
  const walk = doc.createTreeWalker(node, view.NodeFilter.SHOW_TEXT), range = doc.createRange();
  for (let n = walk.nextNode(); n; n = walk.nextNode()) for (const m of n.data.matchAll(/\S+/g)) {
    range.setStart(n, m.index);
    range.setEnd(n, m.index + m[0].length);
    const r = range.getBoundingClientRect();
    words.push({ t: m[0], x: r.left, y: r.top, w: r.width, h: r.height });
  }
  return words.length ? { size: parseFloat(view.getComputedStyle(node).fontSize) || 16, words } : null;
}

export function createFlight(root) {
  const doc = root.ownerDocument;
  let air = null;
  const live = new Set();
  const layer = () => { if (!air?.isConnected) { air = doc.createElement('div'); air.className = 'jt-air'; air.setAttribute('aria-hidden', 'true'); root.append(air); } return air; };
  const clean = () => { if (!live.size) { air?.remove(); air = null; } };
  const fixed = (r) => (n) => Object.assign(n.style, { left: px(r.x), top: px(r.y), width: px(r.w), height: px(r.h) });

  return {
    get busy() { return live.size > 0; },
    layer,
    /** يحمل عناصر عابرة ويضمن إزالتها. */
    hold(cleanup) { const h = { stop: () => { if (live.delete(h)) { cleanup(); clean(); } } }; live.add(h); return h; },
    stop() { for (const h of [...live]) h.stop(); clean(); },
    /**
     * @param {object} from وضع البداية (مستطيل على الشاشة + r، ry…)
     * @param {object} to وضع النهاية
     * @param {{ images: object[], veil?: HTMLElement|null, fade?: boolean, melt?: HTMLElement|null, onEnd?: Function }} o
     *   `melt`: الهدف الحقيقي. يظهر تحت الطائر في نصف الطريق الثاني والطائر يذوب فيه، فتظليل الوجهة لا يحل فجأة في آخر إطار.
     */
    join(from, to, { images, veil = null, fade = false, melt = null, onEnd = () => {}, ...o }) {
      if (reduced()) { onEnd(); return null; }
      const host = layer();
      const j = createJoint(host, { className: 'jt--air' });
      const first = images[0], last = images[images.length - 1];
      const rest = { r: 0, ...to };
      const h = this.hold(() => { j.destroy(); });
      const end = () => {
        onEnd();
        if (!fade) return h.stop();
        const a = j.node.animate([{ opacity: 1 }, { opacity: 0 }], { duration: DUR.small, easing: EASE.linear, fill: 'forwards' });
        a.onfinish = h.stop; a.oncancel = h.stop;
      };
      j.show({ id: 'a', image: first, place: fixed(from), rest: { ...from, x: undefined, y: undefined, w: undefined, h: undefined } });
      if (veil) { veil.classList.add('jt-veil'); j.node.querySelector('.jt-clip').append(veil); }
      j.go({ id: 'b', image: last, place: fixed(to), rest }, {
        from, ...o,
        link: () => [...(veil ? [[veil, [{ opacity: from.veil ?? 0 }, ...(from.veil && !to.veil ? [{ opacity: 0, offset: 0.55 }] : !from.veil && to.veil && to.late ? [{ opacity: 0, offset: 0.45 }] : []), { opacity: to.veil ?? 1 }]]] : []),
          ...(melt ? [
            [melt, [{ opacity: 0, offset: 0 }, { opacity: 0, offset: 0.45 }, { opacity: 1, offset: 0.7 }, { opacity: 1, offset: 1 }]],
            [j.node.querySelector('.jt-clip'), [{ opacity: 1, offset: 0 }, { opacity: 1, offset: 0.6 }, { opacity: 0, offset: 1 }]],
          ] : []),
          ...(o.link?.() ?? [])],
        onEnd: end,
      });
      return j;
    },
    /**
     * نص يعبر كلمةً كلمة: كل كلمة من مكانها في المصدر إلى مكانها في الوجهة، بحجم الوجهة من أول إطار فلا يتشوش. فاسم من سطر
     * يصير سطرين بلا قفزة. `from` من `textPose` قبل التبديل. ويبقى حتى يتلاشى المشهد الطائر تحته، فلا يخفت الاسم لحظة التسليم.
     */
    text(node, from, { onEnd = () => {} } = {}) {
      const to = reduced() ? null : textPose(node);
      if (!to || !from || from.words.length !== to.words.length) { onEnd(); return; }
      const cs = doc.defaultView.getComputedStyle(node), k = from.size / to.size, box = doc.createElement('div');
      box.className = 'jt-words';
      const moves = to.words.map((b, i) => {
        const a = from.words[i], n = doc.createElement('span');
        n.textContent = b.t;
        Object.assign(n.style, { position: 'absolute', left: px(b.x), top: px(b.y), width: px(b.w), height: px(b.h), lineHeight: px(b.h), transformOrigin: '0 0', whiteSpace: 'nowrap', font: cs.font, letterSpacing: cs.letterSpacing, color: cs.color });
        n.style.lineHeight = px(b.h);
        box.append(n);
        const one = { transform: `translate3d(${px(a.x - b.x)}, ${px(a.y - b.y)}, 0px) scale(${k.toFixed(4)})` }, two = { transform: 'translate3d(0px, 0px, 0px) scale(1)' };
        // كلمة تنتقل إلى سطر آخر تعبر جارتها: تخفت وهي تعبر فلا تتراكب الحروف
        const line = (w, all) => Math.round((w.y - all[0].y) / (w.h || 1));
        if (line(a, from.words) === line(b, to.words)) return [n, [one, two]];
        return [n, [{ ...one, opacity: 1, offset: 0 }, { opacity: 0, offset: 0.12 }, { opacity: 0, offset: 0.55 }, { ...two, opacity: 1, offset: 1 }]];
      });
      layer().append(box);
      const h = this.hold(() => box.remove());
      track(moves, { onEnd: () => track([[box, [{ opacity: 1 }, { opacity: 1 }]]], { ms: DUR.small, onEnd: () => { onEnd(); h.stop(); } }) });
    },
  };
}

// ───── ما يبقى بين قائمتين ─────
/**
 * `mutate()` يبدّل المحتوى داخل `root`. كل عنصر يحمل `data-join` وله نظير بالمفتاح نفسه يُرى آتيًا من مكان نظيره
 * بمقاسه وصورته، والنص داخله ثابت الحجم. ما لا نظير له يعود في `fresh` ليدخل بترتيبه.
 */
export function flipKeyed(root, mutate, { near = 300, leave = true } = {}) {
  const view = root.ownerDocument.defaultView;
  const seen = (r) => r.width > 0 && r.bottom > -near && r.top < (view?.innerHeight ?? 0) + near;
  const old = new Map();
  const quiet = reduced();
  if (!quiet) for (const n of root.querySelectorAll('[data-join]')) {
    const r = n.getBoundingClientRect();
    if (seen(r) && !old.has(n.dataset.join)) { const i = n.querySelector('img'); old.set(n.dataset.join, { n, r, src: i?.currentSrc || i?.src || null, a: i?.naturalWidth ? i.naturalWidth / i.naturalHeight : null, at: i ? view.getComputedStyle(i).objectPosition : '' }); }
  }
  mutate();
  const fresh = [], plans = [];
  if (quiet) return { fresh, tracks: [] };
  for (const n of root.querySelectorAll('.jt-gone')) n.remove();
  for (const n of root.querySelectorAll('[data-join]')) {
    const r = n.getBoundingClientRect();
    if (!seen(r)) continue;
    const o = old.get(n.dataset.join);
    if (!o) { fresh.push(n); continue; }
    old.delete(n.dataset.join);
    plans.push([n, o, r]);
  }
  const tracks = [];
  // ما لا مكان له في الوجهة يغادر من حيث كان: يغوص ويخفت بترتيبه، ثم يُزال. لا شيء ينقطع
  if (leave) {
    const base = root.getBoundingClientRect(), gone = [...old.values()].filter((o) => !o.n.isConnected);
    if (gone.length) tracks.push(track(gone.map((o, i) => {
      o.n.removeAttribute('data-join');
      o.n.setAttribute('aria-hidden', 'true');
      o.n.classList.add('jt-gone');
      Object.assign(o.n.style, { position: 'absolute', margin: '0', left: px(o.r.left - base.left), top: px(o.r.top - base.top + root.scrollTop), width: px(o.r.width), height: px(o.r.height) });
      root.append(o.n);
      const d = Math.min(0.3, i * 0.05), out = 'perspective(900px) translate3d(0px, 0px, -140px) rotateX(14deg)';
      return [o.n, [{ opacity: 1, transform: 'perspective(900px) translate3d(0px, 0px, 0px) rotateX(0deg)', offset: 0 }, { opacity: 1, transform: 'perspective(900px) translate3d(0px, 0px, 0px) rotateX(0deg)', offset: d }, { opacity: 0, transform: out, offset: d + 0.6 }, { opacity: 0, transform: out, offset: 1 }]];
    }), { ms: DUR.big, onEnd: () => { for (const o of gone) o.n.remove(); } }));
  }
  for (const [n, o, r] of plans) {
    const F = { x: r.left, y: r.top, w: r.width, h: r.height };
    const from = pose({ x: o.r.left, y: o.r.top, w: o.r.width, h: o.r.height }), end = pose(F);
    const moved = Math.abs(from.x - F.x) + Math.abs(from.y - F.y) + Math.abs(from.w - F.w) + Math.abs(from.h - F.h) > 1;
    const art = n.matches('[data-join-art]') ? n : n.querySelector('[data-join-art]');
    const ghosts = [];
    const parts = [];
    const walk = foldPath(from, end, { lift: 60 });
    const at = (fn) => Array.from({ length: 13 }, (_, i) => fn(walk(i / 12), i / 12));
    if (moved) parts.push([n, at((q) => ({ transform: boxTransform(q, F) }))]);
    const now = n.querySelector('img');
    if (art && o.src && o.a && now && now.src !== o.src) {
      // الصورة القديمة فوق الجديدة ثم تذوب: العنصر نفسه غيّر وجهه وهو يمشي
      const g = root.ownerDocument.createElement('img');
      g.src = o.src; g.className = 'jt-was'; g.alt = '';
      const [gx, gy] = o.at.split(' ').map((v) => (parseFloat(v) || 0) / 100);
      const base = coverSize(F.w, F.h, o.a);
      // ثابت في مكانه (أو مائل بأسلوبه): الوجه القديم يذوب فوق الجديد بمقاس الصندوق نفسه
      Object.assign(g.style, moved ? { width: px(base.w), height: px(base.h) } : { width: '100%', height: '100%', objectFit: 'cover', objectPosition: o.at });
      now.after(g);
      ghosts.push(g);
      parts.push([g, at((q, t) => ({ ...(moved ? { transform: plateTransform(q, F, { a: o.a, x: gx, y: gy }) } : {}), opacity: 1 - clamp((t - 0.1) / 0.7) }))]);
    }
    if (moved) for (const t of n.querySelectorAll('[data-join-text]')) {
      const b = t.getBoundingClientRect();
      const gap = { right: r.right - b.right, bottom: r.bottom - b.bottom };
      t.style.transformOrigin = '100% 100%';
      parts.push([t, at((q) => ({ transform: uprightTransform(q, F, gap) }))]);
    }
    if (parts.length) tracks.push(track(parts, { onEnd: () => { for (const g of ghosts) g.remove(); for (const t of n.querySelectorAll('[data-join-text]')) t.style.transformOrigin = ''; } }));
  }
  return { fresh, tracks };
}
