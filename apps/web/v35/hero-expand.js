/**
 * البنر المتوسّع: شكل «الهادي» لرئيسيتي الأنمي والسينما في كل المقاسات (اعتماد المالك، 30 ديسمبر 2026).
 *
 * العمل المختار مفتوح عريضًا وبقية الأعمال شرائح نحيفة بجانبه؛ الضغط على شريحة أو السحب يفتحها وتنكمش السابقة معها.
 * الاتساع بلا تغيير عرض ولا قص متحرك: كل لوحة بعرضها الكامل، ونافذتان (overflow) تنزلقان عكس ما بداخلهما بالمنحنى
 * نفسه، فلا يتحرك إلا transform وopacity ولا يعاد تخطيط شيء. وكل إزاحة خطية في عرض النافذة وموضعها، فإطاران يكفيان
 * من أي حالة إلى أي حالة، ومن منتصف حركة قُوطعت.
 */
import { DUR, EASE, drag, reduced } from './motion-system.js';

const lerp = (a, b, t) => a + (b - a) * t;

/**
 * مقاسات اللوحات لعرض متاح. `full` عرض المفتوحة، و`slim` عرض الشريحة، و`edge` هامش الطرف.
 * الجوال: المفتوحة بعرض الشاشة تقريبًا والجاران يطلان من الطرفين. الأوسع: كل اللوحات ظاهرة معًا.
 */
export function expandLayout(width, viewHeight, count) {
  if (width < 660) {
    const full = width - 56;
    return { peek: true, gap: 8, slim: 20, edge: 16, full, height: Math.round(full / 1.6), width };
  }
  const gap = 10, minSlim = 44, rest = Math.max(0, count - 1);
  let height = Math.round(Math.min(width < 1000 ? 340 : 480, viewHeight * 0.52));
  let full = Math.round((height * 16) / 9);
  const room = width - rest * (minSlim + gap);
  if (full > room) { full = room; height = Math.round((full * 9) / 16); }
  const slim = rest ? Math.min(120, (width - full - rest * gap) / rest) : 0;
  // عملان أو ثلاثة: الشرائح لا تتضخم، والزائد للمفتوحة
  full = width - rest * (slim + gap);
  return { peek: false, gap, slim, edge: 0, full, height, width };
}

/** موضع كل لوحة وعرض نافذتها حين تكون `open` هي المفتوحة. right: من يمين البنر (اتجاه القراءة). */
export function expandState(layout, count, open) {
  const { peek, gap, slim, edge, full, width } = layout;
  const size = (i) => (i === open ? full : slim);
  let start = 0;
  if (peek) {
    const right = open === 0 ? edge : open === count - 1 ? width - edge - full : (width - full) / 2;
    start = right - open * (slim + gap);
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
 * @param {{ el: Function, items: Array<{ label: string, load: () => Promise<{ src: string|null, poster?: string|null }>, info: () => Promise<Node[]>|Node[], open: () => void }>,
 *   first?: number, label: string, onSelect?: (index: number, byUser: boolean) => void }} o
 */
export function createExpandBanner({ el, items, first = 0, label, onSelect = null }) {
  const node = el('div', 'xb');
  const stage = el('div', 'xb-stage');
  stage.setAttribute('role', 'listbox');
  stage.setAttribute('aria-label', label);
  const info = el('div', 'xb-info');
  node.append(stage, info);
  let index = Math.max(0, Math.min(first, items.length - 1));
  let layout = null, state = null, moving = null, paintedInfo = 0;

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

  function show(i) {
    const p = panels[i];
    if (!p || p.asked) return;
    p.asked = true;
    void Promise.resolve(items[i].load()).then((got) => {
      const src = got?.src ?? got?.poster;
      if (!src) return;
      const img = Object.assign(new Image(), { alt: '', className: 'xb-picture', decoding: 'async', draggable: false });
      img.onload = () => img.classList.add('in');
      img.onerror = () => { if (got.poster && img.src !== got.poster) img.src = got.poster; };
      img.src = src;
      p.picture = img;
      if (layout) img.style.transform = panelFrame(state[i], layout).picture;
      p.art.prepend(img);
    }).catch(() => { p.asked = false; });
  }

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
  function settle(open, animate) {
    halt();
    const from = state, to = expandState(layout, items.length, open);
    state = to;
    paint();
    if (!animate || reduced() || !stage.animate) return;
    const all = [];
    each((n, key, i) => {
      const [a, b] = [panelFrame(from[i], layout)[key], panelFrame(to[i], layout)[key]];
      if (a !== b) all.push(n.animate([{ [prop(key)]: a }, { [prop(key)]: b }], { duration: DUR.expand, easing: EASE.enter }));
    });
    if (!all.length) return;
    const run = (moving = { from, to, all });
    all[0].onfinish = () => { if (moving === run) moving = null; };
  }

  /** معلومات المختار: القديمة تخفت مكانها والجديدة تدخل بعدها. طلب أحدث يسبق. */
  async function paintInfo(animate) {
    const turn = ++paintedInfo;
    const lines = await items[index].info();
    if (turn !== paintedInfo) return;
    const next = el('div', 'xb-lines');
    next.append(...lines);
    place(next);
    const old = [...info.children];
    info.append(next);
    if (!animate || reduced() || !next.animate) return void old.forEach((n) => n.remove());
    for (const n of old) { n.inert = true; const a = n.animate([{ opacity: 1 }, { opacity: 0 }], { duration: DUR.tap, easing: EASE.exit, fill: 'both' }); a.onfinish = a.oncancel = () => n.remove(); }
    next.animate([{ opacity: 0, transform: 'translate3d(0,14px,0)' }, { opacity: 1, transform: 'none' }], { duration: DUR.enter, delay: DUR.tap, easing: EASE.enter, fill: 'backwards' });
  }
  /** فوق اللوحة المفتوحة في الشاشات الواسعة: من يمينها هي. */
  function place(lines) {
    lines.style.insetInlineStart = layout && !layout.peek ? `${expandState(layout, items.length, index)[index].right}px` : '';
  }

  function select(i, byUser = false) {
    if (i < 0 || i >= items.length || i === index) return void (layout && settle(index, true));
    index = i;
    mark();
    for (const k of [i, i + 1, i - 1]) show(k);
    if (layout) settle(i, true);
    void paintInfo(true);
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
    for (const n of info.children) place(n);
  }

  // السحب يمينًا يفتح التالي (اتجاه القراءة)، والاتساع يتبع الإصبع نفسه
  drag(stage, {
    start: halt,
    move: (dx) => {
      if (!layout) return;
      const to = index + Math.sign(dx);
      const t = Math.min(1, Math.abs(dx) / (layout.full * 0.8));
      const rest = expandState(layout, items.length, index);
      // لا عمل بعد الطرف: يلين قليلًا ثم يرجع
      state = to in items ? mix(rest, expandState(layout, items.length, to), t) : rest.map((s) => ({ ...s, right: s.right - dx * 0.12 }));
      paint();
      info.style.opacity = String(Math.max(0, 1 - t * 2.4));
    },
    end: (step) => {
      info.style.opacity = '';
      if (!layout) return;
      if (step && index + step in items) select(index + step, true);
      else settle(index, true);
    },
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
  // المفتوح وجاراه أولًا، والبقية بعد أن يهدأ أول رسم: لا خمس صور كبيرة دفعة واحدة
  for (const k of [index, index + 1, index - 1]) show(k);
  setTimeout(() => items.forEach((_, i) => show(i)), 1200);
  void paintInfo(false);
  return { node, select, measure, get index() { return index; }, refreshInfo: () => paintInfo(false), destroy: () => { halt(); watch?.disconnect(); } };
}
