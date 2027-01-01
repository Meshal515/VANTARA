/**
 * نافذة البطاقة: الغلاف نفسه يتحول من موضعه وميله إلى مشهد العمل، ثم يعود إليه.
 *
 * شكلان لشيء واحد:
 *  - المشهد (الأنمي والسينما): الغلاف يتسع إلى المشهد العريض الرسمي، والشعار والمعلومات والأزرار فوقه.
 *  - الكتاب (المانجا، وكل عمل بلا مشهد): الغلاف يبقى غلافًا، وتُفتح بجانبه صفحة فيها المعلومات.
 *
 * النافذة عنصر واحد فوق الصفحة (joint من shared-element.js)، فلا جارة تُدفع ولا تخطيط يتغير. الخروج عكس الدخول،
 * والمقاطعة تكمل من الوضع الظاهر. وبعد الإغلاق لا يبقى منها عنصر ولا مؤقت.
 */
import { DUR, EASE, SHIFT, cancel, reduced, run } from './motion-system.js';
import { createJoint, ratioOf, rectIn } from './shared-element.js';
import { darkInk } from './discover/parts.js';

const clamp = (v, a, b) => Math.max(a, Math.min(Math.max(a, b), v));
const GAP = 12;

/**
 * أين تقف النافذة: فوق غلافها، كاملة داخل المساحة، وتغطيه كله. حساب خالص بلا DOM.
 * @param {{ x: number, y: number, w: number, h: number }} art الغلاف
 * @param {{ x: number, y: number, w: number, h: number }} view المساحة المسموحة
 * @param {'scene'|'page'} shape
 */
export function windowPlace(art, view, shape) {
  const cx = art.x + art.w / 2, cy = art.y + art.h / 2;
  const fitX = (w, x) => clamp(x, view.x + GAP, view.x + view.w - GAP - w);
  const fitY = (h, y) => clamp(y, view.y + GAP, view.y + view.h - GAP - h);
  if (shape === 'scene') {
    const w = Math.round(Math.min(view.w - GAP * 2, clamp(art.w * (art.w > art.h ? 1.4 : 2.8), 520, 720)));
    const h = Math.round(Math.min(view.h - GAP * 2, Math.max(w * 0.625, art.h * 1.05)));
    const box = { x: fitX(w, cx - w / 2), y: fitY(h, cy - h / 2), w, h };
    return { shape, box, cover: box, copy: box, side: null };
  }
  // الغلاف يكبر قليلًا، والصغير (صف قائمة) يكبر حتى يُقرأ بجانب صفحته
  const h = Math.round(Math.min(view.h - GAP * 2, clamp(art.h * 1.07, 292, 440)));
  const cw = Math.round(h * clamp(art.w / art.h, 0.6, 0.76));
  const pw = Math.round(Math.min(view.w - GAP * 2 - cw, clamp(cw * 1.6, 310, 420)));
  const y = fitY(h, cy - h / 2), x = cx - cw / 2;
  const left = x - pw >= view.x + GAP, right = x + cw + pw <= view.x + view.w - GAP;
  // الصفحة تُفتح يسار الغلاف كما يُفتح الكتاب العربي؛ وعند حافة الشاشة من الجهة الأخرى
  const side = left || !right ? 'left' : 'right';
  const x0 = side === 'left' ? fitX(cw + pw, x - pw) : fitX(cw + pw, x);
  const cover = { x: side === 'left' ? x0 + pw : x0, y, w: cw, h };
  const page = { x: side === 'left' ? x0 : x0 + cw, y, w: pw, h };
  return { shape: 'page', box: { x: x0, y, w: cw + pw, h }, cover, copy: page, side };
}

const pictureOf = (art) => {
  const i = art.matches?.('img') ? art : art.querySelector('img');
  if (!i?.naturalWidth) return null;
  const [x, y] = getComputedStyle(i).objectPosition.split(' ').map((v) => (parseFloat(v) || 0) / 100);
  return { src: i.currentSrc || i.src, a: i.naturalWidth / i.naturalHeight, x: Number.isFinite(x) ? x : 0.5, y: Number.isFinite(y) ? y : 0.5 };
};

// الشعار يُجهَّز قبل الفتح: نسبته وهل حبره أغمق من أن يُقرأ على أسود. مرة لكل شعار
const linear = (v) => (v / 255) ** 2.2;
/** فوق مشهد مظلَّل: ثلث الحبر على الأقل بتباين 3 إلى 1 مع الأسود الغامق، وإلا كُتب الشعار أبيض. الأحمر الغامق يفشل والأحمر الصريح يكفي. */
export const OVER_SCENE = Object.freeze({ share: 0.34, bright: (r, g, b) => 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b) > 0.13 });
const logos = new Map();
export function logoReady(src) {
  if (!src) return Promise.resolve(null);
  if (logos.has(src)) return logos.get(src);
  const i = new Image();
  i.crossOrigin = 'anonymous';
  i.referrerPolicy = 'no-referrer';
  const job = new Promise((ok) => {
    i.onload = () => ok(i.naturalWidth > 20 ? { src, a: i.naturalWidth / i.naturalHeight, dark: darkInk(i, OVER_SCENE) } : null);
    i.onerror = () => { logos.delete(src); ok(null); };
  });
  i.src = src;
  logos.set(src, job);
  while (logos.size > 60) logos.delete(logos.keys().next().value);
  return job;
}
/**
 * بيت النافذة في كل طبقة: يُبنى مرة ويبقى. كانت تُضاف إلى الصفحة وتُزال منها مباشرة، وإزالة ابن من جذر التطبيق تعيد حساب أسلوب كل ما فيه:
 * 4325 عنصرًا في توقف واحد عند كل إغلاق (بلاغ المالك من ويندوز، 31 ديسمبر 2026: «أحس في لاق»).
 */
const hosts = new WeakMap();
function hostOf(layer) {
  let host = hosts.get(layer);
  if (!host) { host = layer.ownerDocument.createElement('div'); host.className = 'cl-host'; hosts.set(layer, host); }
  if (host.parentNode !== layer) layer.append(host);
  return host;
}
/** أول مشهد يصل ويصلح نافذة: عريض وواضح. يُنزَّل واحد ثم التالي عند فشله، لا كلهم معًا. */
export async function sceneReady(urls, load = ratioOf) {
  for (const src of urls ?? []) {
    const a = await load(src);
    if (a && a > 1.25) return { src, a, x: 0.5, y: 0.3 };
  }
  return null;
}

export function createCardWindow({ root, doc, el, glyph, bounds, isReduced = reduced }) {
  const all = new Set();
  const icon = (cls, name, label, fn, on = null) => {
    const b = el('button', `cl-ic ${cls}`);
    b.type = 'button';
    b.innerHTML = glyph(name, { size: 20 });
    b.setAttribute('aria-label', label);
    b.title = label;
    if (on !== null) b.setAttribute('aria-pressed', String(on));
    b.onclick = (e) => { e.stopPropagation(); fn(b); };
    return b;
  };

  /** سطر الحقائق: التقييم، النوع، السنة، تصنيفان، العدد. مكانه محجوز ولو جاءت متأخرة. */
  function factsInto(line, facts) {
    line.replaceChildren();
    if (facts.score) { const s = el('span', 'cl-score'); s.innerHTML = glyph('star', { size: 13, filled: true }); s.append(el('b', null, Number(facts.score).toFixed(1))); s.setAttribute('aria-label', `التقييم ${Number(facts.score).toFixed(1)} من 10`); line.append(s); }
    for (const t of [facts.form, facts.year, facts.genres, facts.count].filter(Boolean)) line.append(el('span', null, String(t)));
  }
  /** كلام النافذة: الاسم أو شعاره، وسطر حقائق، وأين وقفت، والأزرار. */
  function copyOf(info, more, act) {
    const box = el('div', 'cl-copy');
    const name = el('strong', `cl-name${info.title.length > 34 ? ' cl-name--long' : ''}`, info.title);
    name.dir = 'auto';
    if (more.logo) {
      const i = el('img', `cl-logo${more.logo.dark ? ' is-dark' : ''}`);
      i.alt = ''; i.crossOrigin = 'anonymous'; i.referrerPolicy = 'no-referrer'; i.decoding = 'sync'; i.draggable = false;
      i.src = more.logo.src;
      name.className = 'cl-name cl-name--under'; // الشعار قد يكون يابانيًا: الاسم المقروء تحته دائمًا
      box.append(i);
    }
    box.append(name);
    const line = el('p', 'cl-facts');
    factsInto(line, more.facts ?? info.facts ?? {});
    box.append(line);
    const states = [info.fresh && ['spark', info.fresh], info.done && ['check', info.done], info.device && ['downloaded', 'محمّل على جهازك']].filter(Boolean);
    if (info.where || states.length) {
      const w = el('div', 'cl-where');
      if (info.where) {
        w.append(el('span', 'cl-at', info.where.label));
        if (info.where.ratio) { const bar = el('i', 'cl-bar'), fill = el('i'); fill.style.transform = `scaleX(${clamp(info.where.ratio, 0.02, 1)})`; bar.append(fill); w.append(bar); }
      }
      for (const [g, t] of states) { const s = el('span', 'cl-state'); s.innerHTML = glyph(g, { size: 15 }); s.append(el('span', null, t)); w.append(s); }
      box.append(w);
    }
    const acts = el('div', 'cl-acts');
    const go = el('button', 'cl-go');
    go.type = 'button';
    go.innerHTML = glyph(info.primary.icon, { size: 18, filled: true });
    go.append(el('span', null, info.primary.label));
    go.onclick = (e) => { e.stopPropagation(); act(info.primary.run); };
    acts.append(go);
    if (info.toggle) {
      const paint = (b, on) => { b.innerHTML = glyph(on ? 'check' : 'plus', { size: 20 }); b.setAttribute('aria-pressed', String(on)); const l = on ? 'في مكتبتي' : 'أضف إلى مكتبتي'; b.setAttribute('aria-label', l); b.title = l; };
      const b = icon('cl-save', 'plus', '', (x) => { const on = info.toggle(); paint(x, on); run(x.firstElementChild, [{ transform: 'scale(0.6)' }, { transform: 'none' }], { duration: DUR.enter, easing: EASE.spring }); });
      paint(b, Boolean(info.saved));
      acts.append(b);
    }
    // «التفاصيل» هي الضغط على النافذة نفسها أيضًا: تفسح مكانها للحذف حين يكون العمل في آخر المشاهدات
    if (info.forget) acts.append(icon('cl-forget', 'trash', 'احذف من آخر المشاهدات', () => act(info.forget)));
    else acts.append(icon('cl-info', 'info', 'التفاصيل', () => act(info.open)));
    if (info.options) acts.append(icon('cl-more', 'more', 'خيارات أخرى', () => act(info.options)));
    box.append(acts);
    return box;
  }

  function open(card, art, info, more, from, { onClosed = () => {} } = {}) {
    const cover = pictureOf(art);
    const layer = card.closest('[data-card-layer], .uv-page') ?? root;
    const air = el('div', `cl-air cl-air--${info.kind}`);
    if (info.tone) air.style.setProperty('--cl-tone', info.tone);
    hostOf(layer).append(air);
    const zero = air.getBoundingClientRect();
    const local = (r) => ({ ...r, x: r.x - zero.left, y: r.y - zero.top });
    const b = bounds?.(layer) ?? layer.getBoundingClientRect(), H = doc.defaultView.innerHeight;
    const view = local({ x: Math.max(0, b.left), y: 0, w: Math.min(b.right, doc.defaultView.innerWidth) - Math.max(0, b.left), h: H });
    const shape = more.scene && info.kind !== 'manga' ? 'scene' : 'page';
    const at = windowPlace(local(from), view, shape);
    const radius = parseFloat(getComputedStyle(art).borderTopLeftRadius) || 0;
    air.dataset.shape = at.shape;
    if (at.side) air.dataset.side = at.side;

    // ── الغلاف الذي يتحول ──
    const joint = createJoint(air, { doc, className: 'cl-win' });
    const place = (r) => (n) => Object.assign(n.style, { left: `${r.x}px`, top: `${r.y}px`, width: `${r.w}px`, height: `${r.h}px` });
    const outer = parseFloat(getComputedStyle(air).getPropertyValue('--cl-r')) || 14;
    const start = { image: cover, place: place(local(from)), rest: { r: radius } };
    const goal = { image: at.shape === 'scene' ? more.scene : cover, place: place(at.cover), rest: { r: at.shape === 'scene' ? outer : at.side === 'right' ? [outer, 0, 0, outer] : [0, outer, outer, 0], shadow: 1 } };

    // ── الصفحة (شكل الكتاب) أو ستار المشهد ──
    const sheet = el('div', at.shape === 'scene' ? 'cl-veil' : 'cl-page');
    // الصفحة تدخل تحت حافة غلافها ببكسل: لا شق بينهما يُرى منه ما خلف النافذة وهي تكبر
    const shade = at.shape === 'page' ? el('i', 'cl-shade') : null, rim = el('i', 'cl-edge');
    if (shade) { const leaf = { ...at.copy, x: at.side === 'right' ? at.copy.x - 1 : at.copy.x, w: at.copy.w + 1 }; place(leaf)(sheet); place(leaf)(shade); air.prepend(shade); }
    place(at.box)(rim);
    if (at.shape === 'page' && more.scene) { const p = el('img', 'cl-back'); p.alt = ''; p.decoding = 'async'; p.referrerPolicy = 'no-referrer'; p.draggable = false; p.src = more.scene.src; sheet.append(p); }
    if (at.shape === 'page') sheet.append(el('i', 'cl-fold'));
    const act = (fn) => { me.close({ quick: true }); fn?.(); };
    const copy = copyOf(info, more, act);
    place(at.copy)(copy);
    // ستار المشهد داخل النافذة نفسها فيكبر معها: كان بمقاسه الأخير من أول لحظة، فيُرى ظله خارج صورة لم تصل بعد
    if (at.shape === 'page') air.append(sheet);
    air.append(copy, rim);
    air.setAttribute('role', 'dialog');
    air.setAttribute('aria-label', info.title);
    air.addEventListener('click', (e) => { e.stopPropagation(); if (!e.target.closest('button')) act(info.open); });

    let over = false, closing = false;
    const items = () => [...copy.children];
    const seen = (n) => Number(getComputedStyle(n).opacity);
    /** من شفافيته الظاهرة إلى ما نريد: مقاطعة الظهور باختفاء تبدأ من حيث وصل. */
    const fade = (n, to, ms, delay = 0) => { const o = seen(n); n.style.opacity = String(to); run(n, [{ opacity: o }, { opacity: to }], { duration: ms, delay, easing: EASE.move, fill: 'both' }); };
    /**
     * صفحة الكتاب ملتصقة بحافة غلافها في كل لحظة وبمقياسه: جسم واحد يكبر ويصغر. كانت تظهر في مكانها الأخير والغلاف صغير بعيد عنها
     * (المالك، 31 ديسمبر 2026). `show`: تظهر أو تخفت، ومن شفافيتها الظاهرة الآن.
     */
    const page = (show) => (path) => {
      const C = at.cover, edge = (q) => (at.side === 'right' ? q.x + q.w : q.x), o = seen(sheet);
      sheet.style.opacity = shade.style.opacity = show ? '1' : '0';
      return path ? [sheet, shade].map((n) => [n, path((q, t) => ({ transform: `translate3d(${(edge(q) - edge(C)).toFixed(2)}px, ${(q.y + q.h / 2 - C.y - C.h / 2).toFixed(2)}px, 0px) scale(${(q.h / C.h).toFixed(4)})`, opacity: show ? clamp((t - 0.1) / 0.5, 0, 1) : o * (1 - clamp(t / 0.6, 0, 1)) }))]) : [];
    };

    function enter() {
      const calm = isReduced();
      joint.show(start);
      if (!cover) { const bare = art.cloneNode(true); bare.removeAttribute('style'); bare.classList.add('cl-bare'); joint.node.querySelector('.jt-clip').prepend(bare); }
      if (at.shape === 'scene') joint.node.querySelector('.jt-clip').append(sheet);
      // منحنى الدخول: يجيب المؤشر فورًا ثم يهدأ. جُرّب منحنى يبدأ ببطء فبدا التكبير متأخرًا عن اليد (المالك، 31 ديسمبر 2026)
      sheet.style.opacity = '0';
      joint.go(goal, { from: { ...local(from), r: radius }, ms: DUR.big, easing: EASE.enter, link: at.shape === 'page' ? page(true) : undefined });
      if (at.shape === 'scene') fade(sheet, 1, DUR.enter, calm ? 0 : 90);
      items().forEach((n, i) => run(n, [{ opacity: 0, transform: `translate3d(0, ${SHIFT.swap}px, 0)` }, { opacity: 1, transform: 'none' }], { duration: DUR.enter, delay: (calm ? 0 : 130) + i * SHIFT.stagger, easing: EASE.enter, fill: 'backwards' }));
      fade(rim, 1, DUR.small, calm ? 0 : DUR.big);
      air.classList.add('is-open');
    }
    function finish() {
      if (over) return;
      over = true;
      all.delete(me);
      joint.destroy();
      for (const n of [sheet, shade, rim, copy, ...items()]) if (n) cancel(n);
      air.remove();
      onClosed();
    }
    const me = {
      card, node: air, pinned: false,
      covers: (c) => c === card && !closing,
      contains: (n) => !closing && air.contains(n) && n !== air,
      /** حقائق وصلت والنافذة مفتوحة: تدخل في سطرها المحجوز. */
      facts(f) { const line = copy.querySelector('.cl-facts'); if (over || !line) return; factsInto(line, f); run(line, [{ opacity: 0 }, { opacity: 1 }], { duration: DUR.enter }); },
      focus: () => copy.querySelector('.cl-go')?.focus({ preventScroll: true }),
      /** ينقل التركيز بين الأزرار. `d` صفر: أولها. يرجع false حين لا يبقى زر في هذه الجهة. */
      step(d, stay = false) {
        const list = [...copy.querySelectorAll('button')], now = list.indexOf(doc.activeElement);
        const next = d === 0 || now < 0 ? 0 : now + d;
        const n = list[stay ? clamp(next, 0, list.length - 1) : next];
        n?.focus({ preventScroll: true });
        return Boolean(n);
      },
      /** عكس الدخول: الكلام يخفت أولًا، والنافذة تعود إلى غلافها حيث هو الآن. `quick`: صفحة أخرى تُفتح، فتخفت مكانها. */
      close({ quick = false } = {}) {
        if (over || closing) return;
        closing = true;
        air.classList.remove('is-open');
        air.classList.add('is-closing');
        const home = art.isConnected && art.getBoundingClientRect().width ? { ...rectIn(art, air) } : null;
        if (quick || !home || isReduced()) {
          const o = seen(air);
          air.style.opacity = '0';
          run(air, [{ opacity: o }, { opacity: 0 }], { duration: DUR.tap, easing: EASE.exit, onDone: finish });
          return;
        }
        fade(copy, 0, 100);
        fade(rim, 0, 60);
        if (at.shape === 'scene') fade(sheet, 0, DUR.small);
        joint.go({ ...start, place: place(home), rest: { r: radius } }, { ms: DUR.exit + 40, easing: EASE.move, onEnd: finish, link: at.shape === 'page' ? page(false) : undefined });
      },
      finish,
    };
    all.add(me);
    enter();
    return me;
  }
  return {
    open,
    count: () => all.size,
    destroy() { for (const w of [...all]) w.finish(); },
  };
}
