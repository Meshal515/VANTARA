/**
 * البنر المتوسّع: شكل «الهادي» لرئيسيتي الأنمي والسينما في كل المقاسات (اعتماد المالك، 30 ديسمبر 2026).
 *
 * العمل المختار مفتوح عريضًا وبقية الأعمال شرائح نحيفة بجانبه؛ الضغط على شريحة أو السحب يفتحها وتنكمش السابقة معها.
 * الاتساع بلا تغيير عرض ولا قص متحرك: كل لوحة بعرضها الكامل، ونافذتان (overflow) تنزلقان عكس ما بداخلهما بالمنحنى
 * نفسه، فلا يتحرك إلا transform وopacity ولا يعاد تخطيط شيء. وكل إزاحة خطية في عرض النافذة وموضعها، فإطاران يكفيان
 * من أي حالة إلى أي حالة، ومن منتصف حركة قُوطعت. والكلام والأزرار بالتقدّم نفسه (flow.js).
 */
import { createFlow, steadyLayers } from './flow.js';
import { DUR, EASE, SWIPE, drag, reduced, run } from './motion-system.js';

const lerp = (a, b, t) => a + (b - a) * t;

/**
 * مقاسات اللوحات لعرض متاح. `full` عرض المفتوحة، و`slim` عرض الشريحة، و`edge` هامش الطرف.
 * الجوال: المفتوحة بعرض الشاشة تقريبًا والجاران يطلان من الطرفين. الأوسع: المفتوحة وثلاث شرائح.
 */
export function expandLayout(width, viewHeight, count) {
  if (width < 660) {
    const full = width - 56;
    return { peek: true, gap: 8, slim: 20, edge: 16, full, height: Math.round(full / 1.6), width };
  }
  // الحجم من الشاشة وحدها لا من عدد الأعمال (المالك، 30 ديسمبر: «خل حجم ثابت، عادي لو 50 حلقة نزلت»): ثلاث شرائح
  // ظاهرة على الأكثر بجانب المفتوحة، وما زاد خلف الطرفين يدخل وأنت تقلّب. كانت كل الأعمال تُحشر في العرض فيصغر البنر
  const gap = 10, seen = Math.min(width < 900 ? 2 : 3, Math.max(0, count - 1)), slim = Math.round(Math.min(96, Math.max(48, width * 0.06)));
  const full = width - seen * (slim + gap);
  const height = Math.round(Math.min((width * 0.8 * 9) / 16, viewHeight * 0.62, 640));
  return { peek: false, gap, slim, edge: 0, full, height, width, seen };
}

/** موضع كل لوحة وعرض نافذتها حين تكون `open` هي المفتوحة. right: من يمين البنر (اتجاه القراءة). */
export function expandState(layout, count, open) {
  const { peek, gap, slim, edge, full, width, seen } = layout;
  const size = (i) => (i === open ? full : slim);
  let start;
  if (peek) {
    const right = open === 0 ? edge : open === count - 1 ? width - edge - full : (width - full) / 2;
    start = right - open * (slim + gap);
  } else {
    // كم شريحة على يمين المفتوحة: واحدة، إلا عند الطرفين فتُملأ من الجهة التي فيها أعمال
    const before = Math.min(open, Math.max(1, seen - (count - 1 - open)));
    start = (before - open) * (slim + gap);
  }
  const out = [];
  let right = start;
  for (let i = 0; i < count; i++) { out.push({ right, win: size(i), on: i === open ? 1 : 0 }); right += size(i) + gap; }
  return out;
}

const mix = (a, b, t) => a.map((s, i) => ({ right: lerp(s.right, b[i].right, t), win: lerp(s.win, b[i].win, t), on: lerp(s.on, b[i].on, t) }));

/** أساليب طبقات اللوحة الأربع عند حالة: الموضع، نافذة اليمين، نافذة اليسار، الصورة. */
export function panelFrame({ right, win, on }, { full, width }) {
  const a = (full - win) / 2;
  const x = (v) => `translate3d(${v.toFixed(3)}px,0,0)`;
  return { panel: x(width - right - win - a), end: x(-a), start: x(2 * a), art: x(-a), picture: `scale(${(1.08 - 0.08 * on).toFixed(4)})`, dim: (0.45 * (1 - on)).toFixed(3) };
}

/**
 * @param {{ el: Function, items: Array<{ label: string, poster?: string|null, load: () => Promise<{ src: string|null, poster?: string|null }>, info: () => Promise<Node[]>|Node[], open: () => void }>,
 *   first?: number, label: string, onSelect?: (index: number, byUser: boolean) => void }} o
 */
export function createExpandBanner({ el, items, first = 0, label, onSelect = null }) {
  const node = el('div', 'xb');
  const stage = el('div', 'xb-stage');
  stage.setAttribute('role', 'listbox');
  stage.setAttribute('aria-label', label);
  const info = el('div', 'xb-info flow-lines');
  node.append(stage, info);
  let index = Math.max(0, Math.min(first, items.length - 1));
  let layout = null, state = null, moving = null;

  const panels = items.map((item, i) => {
    const panel = el('button', 'xb-panel');
    panel.type = 'button';
    panel.setAttribute('role', 'option');
    panel.setAttribute('aria-label', item.label);
    const end = el('span', 'xb-end'), start = el('span', 'xb-start'), art = el('span', 'xb-art'), dim = el('span', 'xb-dim');
    art.append(el('span', 'xb-shade'), dim);
    start.append(art); end.append(start); panel.append(end);
    panel.onclick = () => (i === index ? item.open() : select(i, true));
    panel.addEventListener('dragstart', (e) => e.preventDefault());
    stage.append(panel);
    return { panel, end, start, art, dim, picture: null, asked: false };
  });

  /** غلاف العمل ضبابيًا تحت مشهده حتى يصل: الغلاف في ذاكرة الجهاز غالبًا، فلا لوحة سوداء تمتلئ بعد لحظات (المالك، 31 ديسمبر 2026). */
  function under(i) {
    const p = panels[i], src = items[i].poster;
    if (p.under || p.picture || !src) return;
    p.under = Object.assign(new Image(), { alt: '', className: 'xb-under', decoding: 'async', draggable: false });
    p.under.onerror = () => { p.under?.remove(); };
    p.under.src = src;
    p.art.prepend(p.under);
  }
  function show(i) {
    const p = panels[i];
    if (!p || p.asked) return;
    p.asked = true;
    under(i);
    void Promise.resolve(items[i].load()).then((got) => {
      const src = got?.src ?? got?.poster;
      if (!src) return;
      const img = Object.assign(new Image(), { alt: '', className: 'xb-picture', decoding: 'async', draggable: false });
      if (i === index) img.fetchPriority = 'high';
      img.onload = () => {
        img.classList.add('in');
        // المشهد غطّى الغلاف: طبقته الضبابية لا تبقى خلفه
        if (p.under) setTimeout(() => { p.under?.remove(); p.under = null; }, DUR.big);
      };
      img.onerror = () => { if (got.poster && img.src !== got.poster) img.src = got.poster; };
      img.src = src;
      p.picture = img;
      if (layout) img.style.transform = panelFrame(state[i], layout).picture;
      if (p.under?.isConnected) p.under.after(img); else p.art.prepend(img);
    }).catch(() => { p.asked = false; });
  }

  /** صور ما يظهر حول المفتوح وما يليه، لا خمسون صورة دفعة واحدة. */
  const near = (i) => { for (let k = 0; k <= 4; k += 1) { show(i + k); show(i - k); } };
  /** ما تراه العين الآن: المفتوح وكل شريحة داخل العرض. */
  const seen = () => { show(index); if (layout) state.forEach((s, i) => { if (s.right + s.win > 0 && s.right < layout.width) show(i); }); };

  const each = (fn) => panels.forEach((p, i) => { for (const [n, key] of [[p.panel, 'panel'], [p.end, 'end'], [p.start, 'start'], [p.art, 'art'], [p.picture, 'picture'], [p.dim, 'dim']]) if (n) fn(n, key, i); });
  const prop = (key) => (key === 'dim' ? 'opacity' : 'transform');
  const paint = () => each((n, key, i) => { n.style[prop(key)] = panelFrame(state[i], layout)[key]; });

  /** أوقف الحركة الجارية حيث هي: الحالة الظاهرة تصير بداية ما بعدها. */
  function halt() {
    if (!moving) return;
    const { from, to, all } = moving;
    state = mix(from, to, all[0]?.effect?.getComputedTiming?.().progress ?? 1);
    moving = null;
    for (const a of all) { a.onfinish = null; a.cancel(); }
    paint();
  }
  function settle(open, animate, easing = EASE.move) {
    halt();
    const from = state, to = expandState(layout, items.length, open);
    state = to;
    paint();
    if (!animate || reduced() || !stage.animate) return;
    const all = [];
    const hidden = (s) => s.right + s.win < 0 || s.right > layout.width;
    each((n, key, i) => {
      if (hidden(from[i]) && hidden(to[i])) return; // خلف الطرفين قبل الحركة وبعدها
      const [a, b] = [panelFrame(from[i], layout)[key], panelFrame(to[i], layout)[key]];
      if (a !== b) all.push(n.animate([{ [prop(key)]: a }, { [prop(key)]: b }], { duration: DUR.expand, easing, fill: 'backwards' }));
    });
    if (!all.length) return;
    const mine = (moving = { from, to, all });
    all[0].onfinish = () => { if (moving === mine) moving = null; };
  }

  // كلام كل عمل يُبنى مرة ويبقى: الحالي وجاراه. القديم والجديد معًا بتقدّم اللوحات نفسه، والأزرار في مكانها
  const works = new Map();
  function lines(i) {
    let w = works.get(i);
    if (!w) {
      const root = el('div', 'xb-lines'), copy = el('div', 'xb-copy'), acts = el('div', 'xb-acts');
      root.append(copy, acts);
      w = { root, copy, acts };
      works.set(i, w);
      w.filled = Promise.resolve(items[i].info()).then((all) => {
        copy.append(...all.slice(0, -1)); acts.append(all.at(-1));
        // وصل بعد أن ظهر مكانه (بيانات بطيئة): يدخل بتلاشٍ لا فجأة
        if (w.waited) for (const n of [...copy.children, ...acts.children]) run(n, [{ opacity: 0 }, { opacity: 1 }], { duration: DUR.enter, easing: EASE.move });
      }, () => works.delete(i));
      off(w, true);
      place(w.root, i);
    }
    if (!w.root.isConnected) info.append(w.root);
    return w;
  }
  const off = (w, hide) => { for (const n of [w.copy, w.acts]) n.classList.toggle('flow-off', hide); w.root.inert = hide; };
  const flow = createFlow({
    // الكلام مثبت في لوحة عمله: ينزاح معها وهي تتسع أو تضيق، فلا يقف شعار فوق صورة عمل آخر
    layers: (a, b, side) => {
      const out = lines(a), into = b === null ? null : lines(b), rightOf = (i, open) => (layout ? expandState(layout, items.length, open)[i].right : 0);
      const gone = into ? rightOf(a, a) - rightOf(a, b) : side * -16, far = into ? rightOf(b, b) - rightOf(b, a) : 0;
      info.classList.add('flowing');
      return [
        { node: out.copy, at: (t) => ({ x: gone * t, o: into ? Math.max(0, 1 - t * 1.6) : 1 }) },
        ...(into ? [{ node: into.copy, at: (t) => ({ x: far * (1 - t), o: Math.max(0, (t - 0.375) * 1.6) }) }] : []),
        // الجوال: أزرار العملين في مكان واحد فلا تتحرك. الواسع: لكل لوحة أزرارها، فتمشي معها
        ...(layout?.peek ?? true ? steadyLayers([out.acts], into ? [into.acts] : null) : [
          { node: out.acts, at: (t) => ({ x: gone * t, o: into ? Math.max(0, 1 - t * 1.6) : 1 }) },
          ...(into ? [{ node: into.acts, at: (t) => ({ x: far * (1 - t), o: Math.max(0, (t - 0.375) * 1.6) }) }] : []),
        ]),
      ];
    },
    // زر العمل الجديد يُلمس من لحظة القلب لا بعد أن تهدأ: كان معطّلًا حتى الآخر، فتمر اللمسة من خلاله ولا يفتح شيء
    onTurn: (i) => { for (const [k, w] of works) off(w, k !== i); },
    onRest: (i) => {
      info.classList.remove('flowing');
      for (const [k, w] of works) { off(w, k !== i); if (Math.abs(k - i) > 1) { w.root.remove(); works.delete(k); } }
      const now = lines(i);
      off(now, false);
      now.waited = !now.copy.childElementCount;
      for (const k of [i - 1, i + 1]) if (k in items) lines(k);
    },
  });
  /** فوق اللوحة المفتوحة في الشاشات الواسعة: من يمينها هي. */
  function place(node, i) {
    node.style.insetInlineStart = layout && !layout.peek ? `${expandState(layout, items.length, i)[i].right}px` : '';
  }

  /** ضغطة: يتسع بهدوء من مكانه (بمنحنى الدخول كان أكثر الاتساع في أول 80ms). ورفع الإصبع بعد سحب: يكمل بسرعته كما كان. */
  function select(i, byUser = false, easing = EASE.move) {
    if (i < 0 || i >= items.length || i === index) { flow.back({ duration: DUR.expand, easing }); return void (layout && settle(index, true, easing)); }
    const side = Math.sign(i - index);
    index = i;
    mark();
    near(i);
    if (layout) settle(i, true, easing);
    flow.go(i, side, { duration: DUR.expand, easing });
    onSelect?.(i, byUser);
  }
  const mark = () => panels.forEach((p, i) => p.panel.setAttribute('aria-selected', String(i === index)));

  function measure() {
    const width = node.clientWidth;
    if (!width || (layout?.width === width && layout.view === globalThis.innerHeight)) return;
    halt();
    layout = Object.assign(expandLayout(width, globalThis.innerHeight || 800, items.length), { view: globalThis.innerHeight });
    node.classList.toggle('xb--peek', layout.peek);
    node.style.setProperty('--xb-w', `${layout.full}px`);
    node.style.setProperty('--xb-h', `${layout.height}px`);
    state = expandState(layout, items.length, index);
    paint();
    for (const [i, w] of works) place(w.root, i);
    seen();
  }

  // السحب يمينًا يفتح التالي (اتجاه القراءة)، والاتساع والكلام يتبعان الإصبع نفسه، من حيث تراهما العين ولو كانا يتحركان
  let origin = null, slop = 0;
  drag(node, {
    start: () => { halt(); flow.take(); origin = state; slop = 0; },
    move: (dx) => {
      if (!layout) return;
      slop ||= Math.sign(dx) * SWIPE.slop;
      const gone = dx - slop, side = Math.sign(gone) || 1, to = index + side, t = Math.min(1, Math.abs(gone) / (layout.full * 0.8));
      // لا عمل بعد الطرف: يلين قليلًا ثم يرجع
      state = to in items ? mix(origin, expandState(layout, items.length, to), t) : origin.map((s) => ({ ...s, right: s.right - gone * 0.12 }));
      paint();
      if (to in items) flow.pose(to, side, t); else flow.pose(null, side, t * 0.2);
    },
    end: (step) => select(step && index + step in items ? index + step : index, true, EASE.enter),
    // مُسك وهو يتحرك ثم رُفع بلا سحب: يكمل إلى مكانه
    rest: () => { if (layout && state === origin && !moving) select(index); },
  });
  stage.addEventListener('keydown', (e) => {
    const step = e.key === 'ArrowLeft' ? 1 : e.key === 'ArrowRight' ? -1 : 0;
    if (!step || !(index + step in items)) return;
    e.preventDefault();
    select(index + step, true);
    panels[index].panel.focus?.({ preventScroll: true });
  });

  const watch = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : null;
  watch?.observe(node);
  mark();
  // المفتوح وجاراه الآن، وكل ما يظهر حين يُعرف العرض (measure)، وما خلف الطرفين بعد أن يهدأ أول رسم. كانت الشريحتان الأخيرتان
  // تنتظران مع الخفي 1.2 ثانية وهما أمام العين سوداوان
  for (const k of [index, index + 1, index - 1]) show(k);
  setTimeout(() => near(index), 1200);
  flow.set(index);
  return { node, select, measure, get index() { return index; }, destroy: () => { halt(); watch?.disconnect(); } };
}
