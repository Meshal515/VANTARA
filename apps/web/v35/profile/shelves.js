/**
 * أعمال الملف الشخصي: آخر المشاهدات والمكتبة والمفضلة وما بعدها، صفحات متجاورة (المالك، 30 ديسمبر 2026: «يوم أبدل بينها
 * يعيد رسم الأغلفة بدل ما ينتقل بانتقال سلس»).
 *
 * كل قسم يُبنى مرة ويبقى حيًا، وما لا يُرى منه نائم (content-visibility) بصوره المفكوكة، فلا غلاف يُطلب مرتين. والانتقال
 * بتقدّم واحد (flow.js) يمشي مع الإصبع: القسمان جنبًا إلى جنب، والتبويبان يتبادلان الحجم، والعمل الظاهر في القسمين يمشي من
 * مكانه إلى مكانه. وارتفاع الصفحة لا يقفز: القصير يبقى له ما يكفي موضع القارئ حتى يصعد.
 */
import { whenArrived } from '../arrival.js';
import { createFlow } from '../flow.js';
import { DUR, SWIPE, drag, run, weave } from '../motion-system.js';

export const PAGE = 18;
const GAP = 16;
const SOFT = 40, WIDE = 700;

/** المشترك الظاهر في القسمين: غلافه في كلٍّ منهما ومكانه. الغلاف وحده يمشي، والكلام مع قسمه فلا يمر اسم فوق غلاف غيره. */
export function sharedCards(from, to, view) {
  const seen = (r) => r.height > 0 && r.bottom > 0 && r.top < view;
  const out = [];
  for (const [id, one] of from) {
    const face = (c) => c?.querySelector('.pf-card-frame') ?? null, a = face(one), b = face(to.get(id));
    if (!a || !b) continue;
    const ra = a.getBoundingClientRect(), rb = b.getBoundingClientRect(), img = b.querySelector('img');
    if (seen(ra) && seen(rb) && img?.complete && img.naturalWidth) out.push({ a, b, ra, rb });
  }
  return out;
}

/**
 * @param {{ el: Function, card: (item: object) => HTMLElement, more: (id: string, count: number, open: () => void) => HTMLElement, seal?: (id: string) => HTMLElement|null,
 *   keyOf: (item: object) => string, fmt: (n: number) => string, warm?: (view: HTMLElement) => void, onShown?: (id: string) => void }} o
 */
export function createShelves({ el, card, more, seal = () => null, keyOf, fmt, warm = null, onShown = null }) {
  const node = el('section', 'pf-section pf-works');
  const bar = el('div', 'pf-tabs');
  bar.setAttribute('role', 'tablist');
  bar.dataset.tabMotion = 'self';
  const stage = el('div', 'pf-panes');
  node.append(bar, stage);
  const shelves = new Map(); // المعرّف ← { tab, count, pane, grid, cards, items, limit, y }
  // resting: المختار في تخطيط الشريط الآن (الذي استقر عليه آخر مرة)، وflown: ما أُزيح منذئذٍ
  let order = [], held = null, resting = null;
  const flown = new Set();
  const stands = new Map(); // أين يقف الشريط حين يُختار كل قسم في هذه الحركة

  const shelf = (id) => shelves.get(id);
  const at = () => flow.at ?? order[0];
  const next = (id, side) => order[order.indexOf(id) + side] ?? null;

  function build(id) {
    const s = shelf(id);
    if (s.pane) return s;
    s.pane = el('div', 'pf-pane pf-off');
    s.pane.inert = true;
    s.grid = el('div', 'pf-grid');
    s.pane.append(s.grid);
    stage.append(s.pane);
    fill(s);
    warm?.(s.pane);
    return s;
  }
  /** بطاقات القسم على ما فيه الآن: الباقية نفسها بصورها، والجديدة وحدها تُبنى. */
  function fill(s) {
    if (!s.pane) return;
    const items = s.items.slice(0, s.limit), keep = new Set(items.map(keyOf));
    for (const [k, c] of s.cards) if (!keep.has(k)) { c.remove(); s.cards.delete(k); }
    items.forEach((item, i) => {
      const k = keyOf(item), fresh = card(item, s.cards.get(k));
      if (s.cards.get(k) !== fresh) { s.cards.get(k)?.remove(); s.cards.set(k, fresh); }
      if (s.grid.children[i] !== fresh) s.grid.insertBefore(fresh, s.grid.children[i] ?? null);
    });
    s.more?.remove();
    s.more = s.items.length > s.limit ? more(s.id, s.items.length, () => { s.limit = Infinity; weave(s.pane, () => fill(s)); }) : null;
    if (s.more) s.grid.append(s.more);
  }

  const awake = (s, on) => { s.pane.classList.toggle('pf-off', !on); s.pane.inert = !on; };
  const top = () => stage.getBoundingClientRect().top;
  const inset = () => bar.offsetHeight;

  // ───── الحركة ─────
  /** اقرأ المواضع الأصلية: ما أزاحته حركة قُوطعت يُرفع لحظة القياس، والفرق عن الظاهر يذيبه flow.js. */
  function natural(read) {
    const posed = [stage, bar].flatMap((n) => [...n.querySelectorAll('*')]).filter((n) => n.style.transform).map((n) => [n, n.style.transform]);
    for (const [n] of posed) n.style.transform = '';
    const out = read();
    for (const [n, was] of posed) n.style.transform = was;
    return out;
  }
  /** الشريط على تخطيط `id`: المختار في وسطه فيظهر جاراه (وعند الطرفين يقصّه المتصفح إلى ما يسعه التخطيط). */
  function stand(id, was) {
    bar.scrollLeft = was;
    const r = shelf(id).tabBox.getBoundingClientRect(), b = bar.getBoundingClientRect();
    if (r.width) bar.scrollLeft += r.left + r.width / 2 - (b.left + b.width / 2);
    return bar.scrollLeft || 0;
  }
  /**
   * التبويبات: كل اسم ورمز من مكانه وحجمه حين يُختار `from` إلى مكانه وحجمه حين يُختار `to`، وتمرير الشريط داخل الطريق نفسه
   * لا تمريرًا ثانيًا بجانبه. تخطيط الشريط يبقى على ما استقر آخر مرة (resting) حتى النهاية، ولو قُوطعت الحركة باختيار ثالث.
   */
  function tabLayers(from, to) {
    const parts = order.flatMap((id) => { const { tab, tabBox } = shelf(id); return [tab.firstElementChild, tabBox.children[1]?.firstElementChild].filter(Boolean); });
    const was = bar.scrollLeft || 0;
    const boxes = (id) => {
      for (const x of shelves.values()) x.tab.classList.toggle('is-on', x.id === id);
      if (id === resting) bar.scrollLeft = was; else stands.set(id, stand(id, was));
      return parts.map((n) => { const r = n.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, h: r.height }; });
    };
    const base = boxes(resting), before = from === resting ? base : boxes(from), after = to === from ? before : boxes(to);
    boxes(resting);
    return parts.map((node, i) => {
      const go = (k, t) => before[i][k] + (after[i][k] - before[i][k]) * t;
      return { node, at: (t) => ({ x: go('x', t) - base[i].x, y: go('y', t) - base[i].y, s: go('h', t) / (base[i].h || 1) }) };
    });
  }
  /** ما يلزم للانتقال من قسم إلى قسم، يُقاس مرة عند أوله. */
  function measure(from, to) {
    if (held?.from === from && held.to === to) return held;
    const a = build(from), b = build(to);
    awake(b, true);
    return (held = natural(() => {
      const high = globalThis.innerHeight || 800, wide = stage.clientWidth || 1, soft = wide >= WIDE;
      // نازل في القسم: الداخل يبدأ من حيث تركته، أو من أوله تحت أعلى الشاشة، لا من موضعك في غيره
      const y0 = top(), y = y0 < inset() ? inset() - (b.y ?? 0) - y0 : 0;
      const shared = sharedCards(a.cards, b.cards, high).filter(({ rb }) => rb.bottom + y > 0), own = new Set(shared.flatMap((s) => [s.a, s.b]));
      /** ما يُرى من بطاقات قسم: البطاقة كلها، أو كلامها وحده إن كان غلافها يمشي. */
      const loose = (s, dy) => (soft ? [...s.cards.values(), s.more].filter(Boolean).filter((c) => { const r = c.getBoundingClientRect(); return r.bottom + dy > 0 && r.top + dy < high; }).flatMap((c) => (own.has(c.firstElementChild) ? [...c.children].slice(1) : [c])) : []);
      return { from, to, y, shared, soft, cards: { out: loose(a, 0), into: loose(b, y) }, width: wide + GAP, tabs: tabLayers(from, to) };
    }));
  }
  const flow = createFlow({
    layers: (from, to, side) => {
      const a = build(from), b = to === null ? null : shelf(to), all = [];
      if (!b) all.push({ node: a.pane, at: () => ({}) }, ...natural(() => tabLayers(from, from)));
      else {
        const { y, shared, tabs, soft, width, cards } = measure(from, to), w = side * width; // التالي يدخل من اليسار (اتجاه القراءة)
        const ax = (t) => (soft ? 0 : w * t), bx = (t) => (soft ? 0 : -w * (1 - t));
        stage.classList.add('flowing');
        a.pane.style.zIndex = '1';
        b.pane.style.zIndex = '';
        all.push(
          { node: a.pane, at: (t) => ({ x: ax(t) }) },
          { node: b.pane, at: (t) => ({ x: bx(t), y }) },
          // شاشة واسعة: لا تعبرها الصفحة كلها، بل يذوب ما اختلف في مكانه وينزاح قليلًا. الخارج يتأخر عن الداخل فلا تنكشف الخلفية بينهما
          ...cards.out.map((node) => ({ node, at: (t) => ({ x: side * SOFT * t, o: 1 - t * t }) })),
          ...cards.into.map((node) => ({ node, at: (t) => ({ x: -side * SOFT * (1 - t), o: t }) })),
          // المشترك: غلافه يمشي من مكانه إلى مكانه فوق ما ينزلق. نسخته التالية تحته في الموضع نفسه، ثم تتسلّم منه
          ...shared.flatMap(({ a: out, b: into, ra, rb }) => {
            const dx = rb.left - ra.left, dy = rb.top + y - ra.top;
            return [
              { node: out, z: () => 2, at: (t) => ({ x: dx * t - ax(t), y: dy * t, o: 1 - Math.max(0, t - 0.6) / 0.4 }) },
              // تظهر وهي مغطاة: لو قُوطعت الحركة والخارج في غير موضعه لا تنكشف نسخة ثانية
              { node: into, at: (t) => ({ x: -dx * (1 - t) - bx(t), y: -dy * (1 - t), o: Math.min(1, Math.max(0, (t - 0.2) / 0.4)) }) },
            ];
          }),
          ...tabs,
        );
      }
      // ما أزاحته حركة قُوطعت في هذين القسمين يعود إلى مكانه معهما
      const own = new Set(all.map((l) => l.node));
      for (const n of flown) if (!own.has(n) && (a.pane.contains(n) || b?.pane.contains(n))) all.push({ node: n, at: () => ({}) });
      for (const n of own) flown.add(n);
      return all;
    },
    onRest: (id) => {
      const now = build(id), was = held, y = was?.to === id ? was.y : 0;
      if (was?.to === id) shelf(was.from).y = Math.max(0, inset() - top());
      held = null;
      resting = id;
      flown.clear();
      // الارتفاع يُثبَّت قبل أن ينام الخارج: بلا هذا تقصر الصفحة فيقصّ المتصفح التمرير قبل أن يُقاس
      const tall = stage.offsetHeight;
      if (was) stage.style.minHeight = `${tall}px`;
      stage.classList.remove('flowing');
      for (const s of shelves.values()) {
        const on = s === now;
        s.tab.classList.toggle('is-on', on);
        s.tab.setAttribute('aria-selected', String(on));
        s.tab.tabIndex = on ? 0 : -1;
        if (!s.pane) continue;
        s.pane.style.zIndex = '';
        for (const c of s.cards.values()) if (c.firstElementChild.style.zIndex) c.firstElementChild.style.zIndex = '';
        awake(s, on);
      }
      bar.scrollLeft = stands.get(id) ?? (was ? bar.scrollLeft : stand(id, bar.scrollLeft || 0));
      stands.clear();
      if (was) settleHeight(now, y, tall);
      onShown?.(id);
      for (const side of [1, -1]) { const k = next(id, side); if (k) idle(() => shelves.has(k) && build(k)); }
    },
  });
  // اللوحان المجاوران يُبنيان بعد أن يصل الملف: فراغ المعالج يأتي أيضًا وهو يدخل
  const idle = (fn) => (globalThis.requestIdleCallback ? requestIdleCallback(() => whenArrived(node.closest?.('.page'), fn, { calm: true }), { timeout: 600 }) : setTimeout(fn, 60));

  /**
   * القسم استقر وارتفاعه ارتفاع الصفحة. الصفحة لا تقصر عن موضع القارئ (يقفز المتصفح بها)، فيبقى لها ما يلزمه حتى يصعد.
   * و`y` ما أُزيح به الداخل لأنك نازل: يصير تمريرًا في الإطار نفسه، فلا يتحرك شيء على الشاشة.
   */
  function settleHeight(now, y, tall) {
    globalThis.removeEventListener?.('scroll', loosen);
    const high = globalThis.innerHeight || 0, scroll = globalThis.scrollY || 0, box = stage.getBoundingClientRect();
    const below = Math.max(0, document.documentElement.scrollHeight - scroll - box.top - tall);
    const goal = Math.ceil(high - (box.top + y) - below);
    stage.style.minHeight = now.pane.offsetHeight < goal ? `${goal}px` : '';
    if (y) {
      globalThis.scrollTo?.({ top: scroll - y, behavior: 'instant' });
      run(bar, [{ opacity: 0 }, { opacity: 1 }], { duration: DUR.small }); // كان فوق الشاشة وصار في أعلاها
    }
    if (stage.style.minHeight) globalThis.addEventListener?.('scroll', loosen, { passive: true });
  }
  /** صعد القارئ: ما زاد عن حاجته يُرد. */
  function loosen() {
    const left = document.documentElement.scrollHeight - (globalThis.innerHeight || 0) - (globalThis.scrollY || 0);
    if (left < 1) return;
    const h = Number.parseFloat(stage.style.minHeight) - left, real = shelf(at())?.pane?.offsetHeight ?? 0;
    stage.style.minHeight = h > real ? `${Math.ceil(h)}px` : '';
    if (h <= real) globalThis.removeEventListener?.('scroll', loosen);
  }

  function go(id, options) {
    const from = flow.moving ? flow.to : flow.at; // مقاطعة: القسم الذي كانت ذاهبة إليه صار هو الحالي
    if (id === from) return;
    aim(id);
    flow.go(id, Math.sign(order.indexOf(id) - order.indexOf(from)) || 1, options);
  }
  /** التبويب المقصود يأخذ لونه من أول اللمسة. */
  const aim = (id) => { for (const s of shelves.values()) s.tab.classList.toggle('is-aim', s.id === id); };

  let slop = 0, grab = null; // grab: انتقال أُمسك في منتصفه، يبقى زوجه وتقدّمه بيد الإصبع
  drag(stage, {
    start: () => { slop = 0; grab = flow.take(); if (grab) flow.pose(grab.to, grab.side, grab.t, grab.from); },
    move: (dx) => {
      slop ||= Math.sign(dx) * SWIPE.slop;
      const p = (dx - slop) / ((stage.clientWidth || 1) * 0.92) + (grab ? grab.side * grab.t : 0), side = Math.sign(p) || 1, id = side === grab?.side ? grab.to : next(at(), side);
      if (id) flow.pose(id, side, Math.abs(p));
    },
    end: (step) => {
      const held = grab && flow.to === grab.to ? grab : null, id = held ? ((step ? step === held.side : flow.t > 0.5) ? held.to : null) : step && next(at(), step);
      grab = null;
      if (id) go(id, { duration: DUR.big }); else { flow.back(); aim(at()); }
    },
    // لمسة بلا سحب: تكمل من حيث أُمسكت إلى حيث كانت ذاهبة
    rest: () => { const was = grab; grab = null; if (flow.moving) return; if (was?.on) go(was.to); else flow.back(); },
  });
  bar.addEventListener('keydown', (e) => {
    const id = next(at(), { ArrowLeft: 1, ArrowRight: -1 }[e.key] ?? 0);
    if (!e.key.startsWith('Arrow') || !id || id === at()) return;
    e.preventDefault();
    go(id);
    shelf(id).tab.focus({ preventScroll: true });
  });

  return {
    node,
    get current() { return at(); },
    go,
    /** @param {Array<{ id: string, label: string, items: object[] }>} list القسم الذي خلا يخرج، والباقي في مكانه */
    set(list, first = null) {
      const ids = list.map((s) => s.id);
      for (const { id, label, items } of list) {
        let s = shelf(id);
        if (!s) {
          s = { id, cards: new Map(), limit: PAGE, tabBox: el('span', 'pf-tab-box'), tab: el('button', 'pf-tab'), count: el('sup') };
          s.tab.type = 'button';
          s.tab.dataset.kind = id;
          s.tab.setAttribute('role', 'tab');
          const name = el('span', 'pf-tab-name');
          name.append(el('span', null, label), s.count);
          s.tab.append(name);
          s.tab.onclick = () => go(id);
          s.tabBox.append(s.tab, ...[seal(id)].filter(Boolean));
          shelves.set(id, s);
        }
        s.items = items;
        const n = fmt(items.length);
        if (s.count.textContent !== n) s.count.textContent = n;
      }
      for (const [id, s] of shelves) if (!ids.includes(id)) { s.tabBox.remove(); s.pane?.remove(); shelves.delete(id); }
      order = ids;
      order.forEach((id, i) => { if (bar.children[i] !== shelf(id).tabBox) bar.insertBefore(shelf(id).tabBox, bar.children[i] ?? null); });
      const id = shelves.has(flow.at) ? flow.at : ids.includes(first) ? first : ids[0];
      const change = () => { for (const s of shelves.values()) fill(s); };
      if (flow.at === id && shelf(id).pane) weave(shelf(id).pane, change); else change();
      if (flow.at !== id) { aim(id); flow.set(id); }
    },
    destroy() { globalThis.removeEventListener?.('scroll', loosen); },
  };
}
