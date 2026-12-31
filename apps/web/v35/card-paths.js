/**
 * التنقل بين البطاقات على الكمبيوتر والآيباد: صفوف تتقلب صفحةً صفحة بسهمين يظهران عند المرور، والأسهم في لوحة المفاتيح
 * ويد التحكم تمشي بين البطاقات والصفوف كما تراها العين.
 *
 * الصف في card-life.css شريط أعمدته أعداد صحيحة: لا نصف بطاقة عند طرفه، والعجلة العمودية تبقى للصفحة.
 * سهمان اثنان للتطبيق كله ينتقلان إلى الصف الذي تحت المؤشر. ولا مؤقت ولا إطار حين لا يحدث شيء؛ ويد التحكم لا تُسأل
 * إلا وهي موصولة والنافذة ظاهرة.
 */
import { CARD } from './card-life.js';
import { reduced } from './motion-system.js';

/** كل صف بطاقات يعلن نفسه بـdata-shelf ونوعه (cover أو wide أو rank): تخطيطه في card-life.css، وتقليبه هنا. */
export const SHELVES = '[data-shelf], .ah-lineup';
const STOP = 'button:not([disabled]), a[href], input, [role="button"], [role="link"], [tabindex="0"]';
/** ما له أسهمه الخاصة: الحقول، والتبويبات، والمنزلقات، والقوائم، وكل ما يُفتح فوق التطبيق. */
const OWN_KEYS = 'input, textarea, select, [contenteditable="true"], [role="slider"], [role="listbox"], [role="menu"], .sheet, .modal, .rd, .fv, .vpin, .gate';
const DIR = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowDown: [0, 1], ArrowUp: [0, -1] };

const mid = (r) => [r.x + r.w / 2, r.y + r.h / 2];
const overlap = (a0, a1, b0, b1) => Math.max(0, Math.min(a1, b1) - Math.max(a0, b0));

/**
 * الجار في جهة، كما تراه العين. حساب خالص.
 * أفقيًا: من يشاركه السطر، الأقرب. رأسيًا: أقرب سطر، ومنه الأقرب إلى العمود الذي نمشي عليه.
 * @param {{ x: number, y: number, w: number, h: number }} from
 * @param {{ x: number, y: number, w: number, h: number }[]} list
 * @param {[number, number]} dir
 * @param {number} [column] مركز العمود الذي بدأنا منه
 * @returns {number} موضعه في القائمة، أو -1
 */
export function neighbour(from, list, [dx, dy], column = mid(from)[0]) {
  const [fx, fy] = mid(from);
  let best = -1, score = Infinity;
  list.forEach((r, i) => {
    if (!r.w || !r.h) return;
    const [x, y] = mid(r);
    let d;
    if (dx) {
      if ((x - fx) * dx < 4 || overlap(from.y, from.y + from.h, r.y, r.y + r.h) < Math.min(from.h, r.h) * 0.4) return;
      d = Math.abs(x - fx) + Math.abs(y - fy) * 0.3;
    } else {
      const gap = dy > 0 ? r.y - (from.y + from.h) : from.y - (r.y + r.h);
      if ((y - fy) * dy < 4 || gap < -Math.min(from.h, r.h) * 0.35) return;
      // السطر الأقرب أولًا، ثم العمود: فرق السطر أثقل من أي بعد أفقي
      d = Math.max(0, Math.round(gap / 24)) * 4000 + Math.max(0, Math.abs(x - column) - r.w / 2) + Math.abs(x - column) * 0.01;
    }
    if (d < score) { score = d; best = i; }
  });
  return best;
}

/** كم يتحرك الصف في ضغطة سهم: كل ما يُرى منه، فتبدأ الصفحة التالية ببطاقة كاملة. */
export function pageStep({ width, card, gap }) {
  const n = Math.max(1, Math.floor((width + gap + 1) / (card + gap)));
  return n * (card + gap);
}

export function installCardPaths(root, { el, glyph, life = null, back = () => {}, isReduced = reduced, win = globalThis }) {
  const doc = root.ownerDocument;
  const roomy = win.matchMedia?.('(min-width: 700px)');

  // ───── سهما الصف ─────
  const arrow = (dir) => {
    const b = el('button', `cl-turn cl-turn--${dir > 0 ? 'next' : 'prev'}`);
    b.type = 'button';
    b.tabIndex = -1;
    b.setAttribute('aria-label', dir > 0 ? 'التالي في الصف' : 'السابق في الصف');
    b.innerHTML = glyph('chevron', { size: 26 });
    b.onclick = (e) => { e.stopPropagation(); if (shelf) turn(shelf, dir); };
    return b;
  };
  const arrows = [arrow(-1), arrow(1)];
  let shelf = null, late = 0;

  const metrics = (s) => {
    const kids = [...s.children].filter((n) => n.offsetWidth);
    const style = getComputedStyle(s), pad = parseFloat(style.paddingInlineStart) + parseFloat(style.paddingInlineEnd);
    return { kids, width: s.clientWidth - pad, card: kids[0]?.offsetWidth ?? 0, gap: parseFloat(style.columnGap) || 0 };
  };
  function turn(s, dir) {
    const m = metrics(s);
    if (!m.card) return;
    life?.close();
    const rtl = getComputedStyle(s).direction === 'rtl' ? -1 : 1;
    s.scrollBy({ left: dir * rtl * pageStep(m), behavior: isReduced() ? 'auto' : 'smooth' });
  }
  const overflows = (s) => s.scrollWidth > s.clientWidth + 6 && /auto|scroll/.test(getComputedStyle(s).overflowX);
  function sync() {
    if (!shelf) return;
    const at = Math.abs(shelf.scrollLeft), max = shelf.scrollWidth - shelf.clientWidth;
    arrows[0].classList.toggle('is-on', at > 8);
    arrows[1].classList.toggle('is-on', at < max - 8);
  }
  function hold(s) {
    if (s === shelf) return;
    shelf = s;
    if (!s || !overflows(s)) { shelf = null; for (const a of arrows) { a.classList.remove('is-on'); a.remove(); } return; }
    // على منتصف الأغلفة لا منتصف الصف: تحت الأغلفة أسماؤها
    const host = s.parentElement, hb = host.getBoundingClientRect(), sb = s.getBoundingClientRect();
    const art = s.querySelector('img')?.closest(CARD)?.querySelector('img') ?? s.querySelector('img'), ab = art?.getBoundingClientRect();
    const y = (ab?.height ? ab.top + ab.height / 2 : sb.top + sb.height / 2) - hb.top;
    host.classList.add('cl-turning');
    for (const a of arrows) { a.style.top = `${y}px`; if (a.parentElement !== host) host.append(a); }
    arrows[0].style.right = `${hb.right - sb.right}px`;
    arrows[1].style.left = `${sb.left - hb.left}px`;
    sync();
  }
  function onOver(e) {
    if (e.pointerType === 'touch' || !roomy?.matches) return;
    if (root.dataset.keys) delete root.dataset.keys;
    if (e.target.closest?.('.cl-turn, .cl-air')) return;
    hold(e.target.closest?.(SHELVES) ?? null);
  }
  function onScroll(e) { if (e.target === shelf) { clearTimeout(late); late = setTimeout(sync, 90); } }

  // ───── الأسهم ─────
  let column = null, lastNode = null;
  const box = (n) => { const r = n.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; };
  const scopes = () => {
    const over = [...doc.querySelectorAll('.uv-page')].filter((n) => n.isConnected && n.offsetWidth).at(-1);
    return over ? [over] : [root.querySelector('.page.active'), root.querySelector('.drawer')].filter((n) => n && n.offsetWidth);
  };
  /** ما يُرى الآن ويُركَّز عليه: أزرار الأسهم والبطاقات داخل بطاقات أخرى خارج الحساب. */
  function stops() {
    const out = [];
    for (const s of scopes()) for (const n of s.querySelectorAll(STOP)) {
      if (n.tabIndex < 0 || n.closest('.cl-turn, .cl-air, [inert], [aria-hidden="true"]')) continue;
      if (n.parentElement?.closest(CARD)) continue;
      out.push(n);
    }
    return out;
  }
  function focus(n) {
    root.dataset.keys = '1';
    n.focus({ preventScroll: true });
    n.scrollIntoView({ block: 'center', inline: 'nearest', behavior: isReduced() ? 'auto' : 'smooth' });
  }
  /** @returns {boolean} تحرّك التركيز */
  function go(dir) {
    const now = doc.activeElement, list = stops(), rects = list.map(box);
    const W = win.innerWidth, H = win.innerHeight;
    if (!now || now === doc.body || !root.contains(now)) {
      // لا شيء مركّز: أول بطاقة على الشاشة من أعلاها
      const i = rects.map((r, k) => [r, k]).filter(([r, k]) => list[k].matches(CARD) && r.y > -r.h * 0.4 && r.y < H * 0.9 && r.x + r.w <= W + 4 && r.x > -4 && r.w).sort((a, b) => a[0].y - b[0].y || b[0].x - a[0].x)[0]?.[1];
      if (i === undefined) return false;
      focus(list[i]);
      return true;
    }
    const from = box(now);
    if (now !== lastNode) column = null;
    column ??= mid(from)[0];
    // القائمة الجانبية عالم وحدها: لا يُنزل إليها من الصفحة، ويُعبر إليها ومنها بيمين ويسار حين ينتهي السطر
    const railOf = (n) => Boolean(n.closest('.drawer')), here = railOf(now);
    const NONE = { x: 0, y: 0, w: 0, h: 0 };
    const pick = (same) => neighbour(from, rects.map((r, k) => {
      if (list[k] === now || railOf(list[k]) !== (same ? here : !here)) return NONE;
      const x = r.x + r.w / 2;
      if (dir[0]) return r;
      // رأسيًا: بطاقة، أو شيء عريض، أو زر في العمود نفسه. زر «الكل» عند الطرف الآخر لا يعترض النازل من منتصف الصف
      const inline = list[k].matches(CARD) || r.w > W * 0.4 || (r.x - 40 < column && r.x + r.w + 40 > column);
      return x > 0 && x < W && inline ? r : NONE;
    }), dir, column);
    let i = pick(true);
    if (i < 0 && dir[0]) i = pick(false);
    if (i < 0) return false;
    focus(list[i]);
    lastNode = list[i];
    if (dir[0]) column = null; // العمود الجديد هو عمود من وصلنا إليه
    return true;
  }
  const busy = () => Boolean(doc.querySelector('.rd, .fv, .vpin') || root.querySelector('.sheet-backdrop.show'));
  function onKey(e) {
    const dir = DIR[e.key];
    if (!dir || e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || !roomy?.matches) return;
    const t = e.target;
    if (t.closest?.(OWN_KEYS) || life?.opened?.contains(t) || busy()) return;
    if (t.closest?.('[role="tablist"]') && dir[0]) return;
    if (t !== doc.body && !root.contains(t)) return;
    if (go(dir)) e.preventDefault();
  }

  // ───── يد التحكم ─────
  let pads = 0, poll = 0, held = {}, wait = {};
  const press = {
    0: () => { const n = doc.activeElement; if (n && n !== doc.body) n.click(); else go([0, 1]); },
    1: () => { if (life?.opened) life.close(); else back(); },
    2: () => { const n = doc.activeElement; if (n?.matches?.(CARD)) void life?.open(n, { focus: true }); },
    4: () => { const s = doc.activeElement?.closest?.(SHELVES); if (s) turn(s, -1); },
    5: () => { const s = doc.activeElement?.closest?.(SHELVES); if (s) turn(s, 1); },
    12: () => arrowKey([0, -1]), 13: () => arrowKey([0, 1]), 14: () => arrowKey([-1, 0]), 15: () => arrowKey([1, 0]),
  };
  function arrowKey(dir) {
    if (life?.opened?.contains(doc.activeElement)) { if (dir[0]) life.opened.step(-dir[0], true); else life.close(); return; }
    go(dir);
  }
  function read() {
    if (doc.hidden || busy()) return;
    const t = win.performance.now();
    for (const pad of win.navigator.getGamepads?.() ?? []) {
      if (!pad?.connected) continue;
      const [x = 0, y = 0] = pad.axes;
      const on = new Set(Object.keys(press).filter((k) => pad.buttons[k]?.pressed));
      if (Math.abs(x) > 0.55 && Math.abs(x) > Math.abs(y)) on.add(x > 0 ? '15' : '14');
      if (Math.abs(y) > 0.55 && Math.abs(y) >= Math.abs(x)) on.add(y > 0 ? '13' : '12');
      for (const k of Object.keys(press)) {
        if (!on.has(k)) { held[k] = false; continue; }
        const repeats = Number(k) >= 12;
        if (held[k] && !(repeats && t > wait[k])) continue;
        wait[k] = t + (held[k] ? 130 : 380);
        held[k] = true;
        press[k]();
      }
    }
  }
  function onPad(e) {
    pads = Math.max(0, pads + (e.type === 'gamepadconnected' ? 1 : -1));
    clearInterval(poll);
    poll = pads ? setInterval(read, 50) : 0;
  }

  const passive = { passive: true };
  root.addEventListener('pointerover', onOver, passive);
  doc.addEventListener('scroll', onScroll, { capture: true, passive: true });
  doc.addEventListener('keydown', onKey);
  win.addEventListener?.('gamepadconnected', onPad);
  win.addEventListener?.('gamepaddisconnected', onPad);
  return {
    go, turn,
    get shelf() { return shelf; },
    destroy() {
      root.removeEventListener('pointerover', onOver, passive);
      doc.removeEventListener('scroll', onScroll, { capture: true });
      doc.removeEventListener('keydown', onKey);
      win.removeEventListener?.('gamepadconnected', onPad);
      win.removeEventListener?.('gamepaddisconnected', onPad);
      clearInterval(poll); clearTimeout(late);
      for (const a of arrows) a.remove();
      shelf = null;
    },
  };
}
