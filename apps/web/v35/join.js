/**
 * الوصل: الشيء نفسه يصير التالي من موضعه، لا قص ولا تلاشٍ وحده (المالك، 30 ديسمبر 2026: «أهم شيء عندي أنيميشن موصل»).
 *   - `joinSwipe`  لوحان ملتصقان بحافة واحدة في فراغ ثلاثي الأبعاد: يتبعان الإصبع، ويرجعان إن تركته قبل منتصف الطريق،
 *                  وإمساكهما وهما يستقران يكمل من حيث وصلا.
 *   - `joinTabs`   تبويبات صفحة العمل ألواح متجاورة: تسحب «الفصول» فتدخل «عن العمل» من جانبها، والتبويب يتبعها.
 *   - `joinStill`  لقطة الحلقة تكبر من صفها حتى تصير صورة ورقة التشغيل، وترجع إلى صفها حين تُغلق.
 * المدد والمنحنيات من motion-system.js، والحركة transform وopacity وحدهما. الإصبع يكتب الموضع مباشرة، والتمرير لا يمرّ من هنا.
 */
import { DUR, EASE, reduced, run } from './motion-system.js';

const TURN = 24; // ميل اللوح عند حافة الوصل (درجات)
const SLOP = 9; // قبلها لا يُعرف أهي سحبة أم تمرير

/** موضع اللوحين عند تقدم p: موجب = اللوح التالي يدخل من اليسار (اتجاه العربية). */
export function platesAt(p, width, turn = TURN) {
  const x = p * width, s = Math.sign(p) || 1;
  return {
    current: { origin: s > 0 ? '0% 50%' : '100% 50%', transform: `translate3d(${x.toFixed(1)}px, 0px, 0px) rotateY(${(p * turn).toFixed(2)}deg)` },
    other: { origin: s > 0 ? '100% 50%' : '0% 50%', transform: `translate3d(${(x - s * width).toFixed(1)}px, 0px, 0px) rotateY(${((p - s) * turn).toFixed(2)}deg)` },
  };
}
/** هل تكتمل السحبة؟ من تجاوز الثلث، أو من رمى الإصبع في اتجاهها. */
export const settles = (p, speed) => Math.abs(p) > 0.34 || (Math.abs(speed) > 0.45 && Math.sign(speed) === Math.sign(p) && Math.abs(p) > 0.04);

/** صف يُسحب أفقيًا بنفسه (المصادر، النطاقات) أو خانة كتابة: السحبة له لا للوح. */
function scrollsSideways(node, stop) {
  for (let n = node; n && n !== stop; n = n.parentElement) {
    if (n.matches?.('input, textarea')) return true;
    if (n.scrollWidth > n.clientWidth + 1 && /auto|scroll/.test(getComputedStyle(n).overflowX)) return true;
  }
  return false;
}

/**
 * @param {{ surface: HTMLElement, current: () => HTMLElement|null, neighbour: (dir: 1|-1) => HTMLElement|null, follow?: (p: number) => void,
 *   commit: (dir: 1|-1, plate: HTMLElement) => void, discard?: (plate: HTMLElement) => void, width?: () => number }} o
 *   `neighbour` يعيد لوح الجار في مكانه من الصفحة (أو null فتقاوم الحافة). `commit` يجعله الحالي.
 * @returns {() => void} الفك
 */
export function joinSwipe({ surface, current, neighbour, follow = null, commit, discard = null, turn = TURN, width = () => surface.clientWidth || 1 }) {
  let g = null; // السحبة أو الاستقرار الجاري
  const paint = (p) => {
    g.p = p;
    const at = platesAt(p, g.w, turn);
    g.cur.style.transformOrigin = at.current.origin;
    g.cur.style.transform = at.current.transform;
    if (g.other) { g.other.style.transformOrigin = at.other.origin; g.other.style.transform = at.other.transform; }
    follow?.(p);
  };
  const clean = (n) => { if (n) { n.style.transform = ''; n.style.transformOrigin = ''; } };
  const wanted = (p) => {
    const dir = p > 0 ? 1 : -1;
    if (g.dir === dir) return;
    if (g.other) { discard?.(g.other); g.other = null; }
    g.dir = dir;
    g.other = neighbour(dir);
  };
  const settle = (to) => {
    const from = g.p, mine = g;
    const a = platesAt(from || Math.sign(to) * 0.0001, g.w, turn), b = platesAt(to || Math.sign(from) * 0.0001, g.w, turn);
    const time = { duration: DUR.enter, easing: EASE.enter };
    mine.settling = { from, to };
    if (mine.other) run(mine.other, [{ transform: a.other.transform }, { transform: b.other.transform }], time);
    const land = () => {
      if (g !== mine || !mine.settling) return;
      g = null;
      clean(mine.cur); clean(mine.other);
      follow?.(0);
      if (Math.abs(to) === 1 && mine.other) commit(mine.dir, mine.other); else if (mine.other) discard?.(mine.other);
    };
    mine.anim = run(mine.cur, [{ transform: a.current.transform }, { transform: b.current.transform }], { ...time, onDone: land });
    // حركة أُلغيت من خارج الوصل (الصفحة تُفك أو تتبدل): الموضع النهائي فورًا، لا لوحان معلّقان
    mine.anim?.addEventListener?.('cancel', land);
  };
  /** أُمسك وهو يستقر: يكمل الإصبع من الموضع الظاهر. */
  const hold = () => {
    const t = g.anim?.effect?.getComputedTiming?.().progress ?? 1;
    const { from, to } = g.settling;
    g.anim.onfinish = null; g.anim.cancel?.();
    g.other?.getAnimations?.().forEach((x) => x.cancel());
    g.settling = null; g.anim = null;
    g.start = from + (to - from) * t;
    paint(g.start);
  };
  const down = (e) => {
    if (e.button > 0 || reduced() || e.pointerType === 'mouse') return;
    if (g?.settling) { hold(); Object.assign(g, { id: e.pointerId, x: e.clientX, y: e.clientY, on: true, v: 0, last: [e.clientX, e.timeStamp] }); return; }
    if (g || scrollsSideways(e.target, surface)) return;
    const cur = current();
    if (cur) g = { id: e.pointerId, x: e.clientX, y: e.clientY, w: width(), cur, other: null, dir: 0, start: 0, p: 0, v: 0, on: false, last: [e.clientX, e.timeStamp] };
  };
  const move = (e) => {
    if (!g || g.settling || e.pointerId !== g.id) return;
    const dx = e.clientX - g.x, dy = e.clientY - g.y;
    if (!g.on) {
      if (Math.abs(dy) > SLOP && Math.abs(dy) >= Math.abs(dx)) { g = null; return; }
      if (Math.abs(dx) < SLOP) return;
      g.on = true;
      g.x += Math.sign(dx) * SLOP;
      try { surface.setPointerCapture?.(e.pointerId); } catch { /* مؤشر انتهى بين الحدثين */ }
    }
    const dt = e.timeStamp - g.last[1];
    if (dt > 0) g.v = (e.clientX - g.last[0]) / dt;
    g.last = [e.clientX, e.timeStamp];
    let p = Math.max(-1, Math.min(1, g.start + (e.clientX - g.x) / g.w));
    if (p) wanted(p);
    if (!g.other) p *= 0.22; // لا موسم بعده: الحافة تقاوم
    paint(p);
  };
  const up = (e) => {
    if (!g || g.settling || e.pointerId !== g.id) return;
    if (!g.on) { g = null; return; }
    const go = g.other && e.type !== 'pointercancel' && settles(g.p, g.v);
    // الإصبع كان يسحب لا يضغط: لا يفتح ما تحته
    const mute = (x) => { x.preventDefault(); x.stopPropagation(); };
    surface.addEventListener('click', mute, { capture: true, once: true });
    setTimeout(() => surface.removeEventListener('click', mute, { capture: true }), DUR.tap);
    settle(go ? Math.sign(g.p) : 0);
  };
  const list = [['pointerdown', down], ['pointermove', move], ['pointerup', up], ['pointercancel', up]];
  for (const [k, fn] of list) surface.addEventListener(k, fn, { passive: true });
  const off = () => { for (const [k, fn] of list) surface.removeEventListener(k, fn); };
  /** الوصل نفسه بلا إصبع (ضغطة تبويب). يعيد false حين لا جار أو حركة جارية. */
  off.go = (dir) => {
    const cur = g || reduced() ? null : current();
    if (!cur) return false;
    g = { w: width(), cur, other: null, dir: 0, start: 0, p: 0, v: 0, on: true, last: [0, 0] };
    wanted(dir);
    if (!g.other) { g = null; return false; }
    paint(dir * 0.0001);
    settle(dir);
    return true;
  };
  return off;
}

/**
 * @param {HTMLElement} box فيه شريط `[role=tablist]` وألواح `.mw-tab[data-panel]`. الضغط على التبويب يبقى كما هو.
 * @returns {() => void} الفك
 */
export function joinTabs(box) {
  const bar = box?.querySelector('[role="tablist"]');
  if (!bar || !box.addEventListener) return () => {};
  box.classList.add('join-tabs');
  bar.dataset.tabMotion = 'self'; // الألواح تتحرك هنا، لا بمفتاح التبويبات العام (motion-system.js)
  const tabs = () => [...bar.querySelectorAll('[role="tab"]')].filter((t) => !t.hidden);
  const panelOf = (t) => box.querySelector(`.mw-tab[data-panel="${t?.dataset.tab}"]`);
  const at = () => tabs().findIndex((t) => t.getAttribute('aria-selected') === 'true');
  let next = null, asked = null, landing = false;
  const seat = (panel) => { panel.hidden = true; panel.classList.remove('join-panel'); panel.style.top = ''; };
  const swipe = joinSwipe({
    surface: box,
    turn: 9,
    current: () => panelOf(tabs()[at()]),
    neighbour: (dir) => {
      next = asked ?? tabs()[at() + dir] ?? null;
      const panel = panelOf(next);
      if (!panel) return null;
      if (next.dataset.tab === 'similar') next.dispatchEvent(new CustomEvent('join:fill', { bubbles: true }));
      // وأنت في آخر الفصول: اللوح التالي يدخل من أوله تحت الشريط، لا من فوق الشاشة
      const b = box.getBoundingClientRect(), head = bar.getBoundingClientRect();
      const top = Math.max(head.bottom - b.top, head.height + safeTop() - b.top);
      panel.hidden = false;
      panel.classList.add('join-panel');
      panel.style.top = `${top}px`;
      box.style.perspectiveOrigin = `50% ${Math.round((globalThis.innerHeight || 800) / 2 - b.top)}px`;
      return panel;
    },
    discard: seat,
    commit: (_dir, panel) => {
      panel.classList.remove('join-panel');
      panel.style.top = '';
      landing = true;
      next?.click();
      landing = false;
      const head = bar.getBoundingClientRect();
      if (head.top < safeTop()) globalThis.scrollBy?.(0, head.top - safeTop());
    },
  });
  // ضغطة التبويب تمر بالوصل نفسه: لوحه يدخل ملتصقًا بلوحك، من جهته
  bar.addEventListener('click', (e) => {
    const tab = e.target.closest?.('[role="tab"]');
    if (landing || !tab || !box.animate) return;
    const from = at(), to = tabs().indexOf(tab);
    if (from < 0 || to < 0 || from === to) return;
    asked = tab;
    const went = swipe.go(Math.sign(to - from));
    asked = null;
    if (went) { e.stopPropagation(); e.preventDefault(); }
  }, true);
  return swipe;
}
/** أسفل شريط الصفحة الثابت. */
const safeTop = () => globalThis.document.querySelector('.mw-bar')?.getBoundingClientRect().bottom ?? 0;

const visible = (r) => r && r.width > 1 && r.height > 1 && r.bottom > 0 && r.top < (globalThis.innerHeight || 0);

/** نسخة من الصورة تطير من مستطيل إلى آخر بلا تشويه، وتذوب في الهدف عند وصولها. */
function fly(src, from, to, { radius = 0, over = null, onDone } = {}) {
  const doc = globalThis.document;
  const img = doc.createElement('img');
  img.className = 'join-still';
  img.alt = '';
  img.src = src;
  img.setAttribute('aria-hidden', 'true');
  img.style.cssText = `left:${to.left}px;top:${to.top}px;width:${to.width}px;height:${to.height}px;border-radius:${radius}px`;
  doc.body.append(img);
  const s = Math.max(from.width / to.width, from.height / to.height);
  const x = from.left + from.width / 2 - (to.left + to.width / 2), y = from.top + from.height / 2 - (to.top + to.height / 2);
  // الأصل تحتها لا يُرى حتى تصل: صورة واحدة تنتقل، لا اثنتان
  if (over) run(over, [{ opacity: 0 }, { opacity: 0, offset: 0.72 }, { opacity: 1 }], { duration: DUR.big, easing: EASE.linear });
  run(img, [{ transform: `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0px) scale(${s.toFixed(4)})`, opacity: 1 }, { opacity: 1, offset: 0.8 }, { transform: 'translate3d(0px, 0px, 0px) scale(1)', opacity: 0 }], { duration: DUR.big, easing: EASE.move, onDone: () => { img.remove(); onDone?.(); } });
  return img;
}

/**
 * اللقطة المضغوطة داخل `root` (صف حلقة أو زر) توصل بصورة ورقة التشغيل حين تُفتح، وترجع إليها حين تُغلق.
 * `pictureOf` لزر لا صورة فيه وصورته في مكان آخر من الصفحة. لا يلمس التشغيل ولا الورقة: يقيس مكانيهما بعد أن تُفتح. بلا ورقة (تشغيل مباشر) لا يفعل شيئًا.
 */
export function joinStill(root, selector, pictureOf = (row) => row.querySelector('img')) {
  root.addEventListener('click', (e) => {
    const row = e.target.closest?.(selector);
    const img = row && pictureOf(row);
    if (!img?.naturalWidth || reduced()) return;
    const from = img.getBoundingClientRect(), src = img.currentSrc || img.src;
    if (!visible(from)) return;
    // الورقة تُبنى في معالج الضغطة نفسه؛ وضعها يُقاس في الإطار التالي
    requestAnimationFrame(() => {
      const card = globalThis.document.querySelector('.sheet-backdrop.show .ss-card') ?? globalThis.document.querySelector('.sheet-backdrop .ss-card');
      const sheet = card?.closest('.sheet-backdrop');
      if (!sheet || !visible(card.getBoundingClientRect())) return;
      const shift = new DOMMatrix(getComputedStyle(card.closest('.sheet') ?? card).transform).m42 || 0;
      const r = card.getBoundingClientRect();
      const to = { left: r.left, top: r.top - shift, width: r.width, height: r.height };
      fly(src, from, to, { over: card });
      const back = new MutationObserver(() => {
        if (sheet.classList.contains('show') && sheet.isConnected) return;
        back.disconnect();
        const home = img.isConnected ? img.getBoundingClientRect() : null;
        const card2 = card.isConnected ? card.getBoundingClientRect() : null;
        if (visible(home) && card2?.width) fly(src, card2, home, { over: img });
      });
      setTimeout(() => { if (sheet.classList.contains('show')) back.observe(sheet, { attributes: true, attributeFilter: ['class'] }); }, DUR.tap);
    });
  }, true);
}
