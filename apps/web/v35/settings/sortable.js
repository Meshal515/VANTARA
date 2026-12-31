/** ترتيب صفوف أو بلاطات بالسحب من المقبض، أو بالأسهم من لوحة المفاتيح. القائمة تنزل وحدها عند الحافة. */
import { DUR, EASE, reduced, run } from '../motion-system.js';

const KEYS = { ArrowUp: -1, ArrowDown: 1 };
/** في الشبكة اليمين هو السابق: القراءة من اليمين. */
const GRID_KEYS = { ...KEYS, ArrowRight: -1, ArrowLeft: 1 };

/**
 * @param {HTMLElement} list
 * @param {{ handle: HTMLElement, item: HTMLElement, items: () => HTMLElement[], drop: (from: number, to: number) => void, scroller?: HTMLElement|null, grid?: boolean }} o
 *   `scroller` ما يُمرَّر حين لا تكون الصفحة نفسها (ورقة). `grid` بلاطات في أسطر: تُسحب في الاتجاهين.
 */
export function sortable(list, { handle, item, items, drop, scroller = null, grid = false }) {
  const scrolled = () => (scroller ? scroller.scrollTop : scrollY);
  handle.addEventListener('pointerdown', (e) => {
    if (e.button) return;
    e.preventDefault();
    const all = items(), from = all.indexOf(item), box = all.map((n) => n.getBoundingClientRect());
    if (from < 0 || all.length < 2) return;
    const startX = e.clientX, startY = e.clientY, startScroll = scrolled();
    let to = from, x = startX, y = startY, edge = 0;
    handle.setPointerCapture?.(e.pointerId);
    item.classList.add('is-drag');
    list.classList.add('is-sorting');
    const side = (r) => r.left + r.width / 2, mid = (r) => r.top + r.height / 2;
    const span = (get, low, high, d) => Math.min(Math.max(...box.map((b) => b[high])) - get[high] + 14, Math.max(Math.min(...box.map((b) => b[low])) - get[low] - 14, d));
    const moved = () => ({ x: grid ? span(box[from], 'left', 'right', x - startX) : 0, y: span(box[from], 'top', 'bottom', y - startY + scrolled() - startScroll) });
    const at = ({ x: dx, y: dy }) => `translate3d(${dx}px, ${dy}px, 0)`;
    /** مكان البلاطة أقرب مكان إلى مركزها، والصف أبعد ما عبر منتصفه. */
    const target = (d) => {
      if (grid) return box.reduce((n, b, i) => (Math.hypot(side(b) - side(box[from]) - d.x, mid(b) - mid(box[from]) - d.y) < Math.hypot(side(box[n]) - side(box[from]) - d.x, mid(box[n]) - mid(box[from]) - d.y) ? i : n), from);
      const m = mid(box[from]) + d.y;
      return box.reduce((n, b, i) => (i < from && m < mid(b) ? Math.min(n, i) : i > from && m > mid(b) ? Math.max(n, i) : n), from);
    };
    const place = () => {
      const d = moved();
      item.style.transform = `${at(d)} scale(1.02)`;
      const next = target(d);
      if (next === to) return;
      to = next;
      const step = box[from].height;
      all.forEach((n, i) => {
        if (i === from) return;
        const by = i > from && i <= to ? -1 : i < from && i >= to ? 1 : 0;
        n.style.transform = !by ? '' : grid ? at({ x: box[i + by].left - box[i].left, y: box[i + by].top - box[i].top }) : at({ x: 0, y: by * step });
      });
    };
    const tick = () => {
      // في الورقة زر ثابت أسفلها: الحافة فوقه
      const r = scroller?.getBoundingClientRect(), top = Math.max(r?.top ?? 0, 0) + 80, bottom = r ? Math.min(r.bottom, innerHeight) - 130 : innerHeight - 80;
      const pull = y < top ? -8 : y > bottom ? 8 : 0;
      if (pull) { const was = scrolled(); (scroller ?? globalThis).scrollBy(0, pull); if (scrolled() !== was) place(); }
      edge = requestAnimationFrame(tick);
    };
    edge = requestAnimationFrame(tick);
    const move = (ev) => { x = ev.clientX; y = ev.clientY; place(); };
    const end = () => {
      cancelAnimationFrame(edge);
      for (const t of ['pointermove', 'pointerup', 'pointercancel']) handle.removeEventListener(t, t === 'pointermove' ? move : end);
      const b = box[to], a = box[from];
      const rest = to === from ? { x: 0, y: 0 } : { x: grid ? b.left - a.left : 0, y: grid || to < from ? b.top - a.top : b.bottom - a.bottom };
      const done = () => { list.classList.remove('is-sorting'); for (const n of all) { n.style.transform = ''; n.classList.remove('is-drag'); } if (to !== from) drop(from, to); };
      if (reduced()) return done();
      run(item, [{ transform: `${at(moved())} scale(1.02)` }, { transform: at(rest) }], { duration: DUR.small, easing: EASE.move, onDone: done });
    };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', end);
    handle.addEventListener('pointercancel', end);
  });
  handle.addEventListener('keydown', (e) => {
    const by = (grid ? GRID_KEYS : KEYS)[e.key], all = items(), from = all.indexOf(item);
    if (!by || from < 0 || from + by < 0 || from + by >= all.length) return;
    e.preventDefault();
    drop(from, from + by);
  });
}
