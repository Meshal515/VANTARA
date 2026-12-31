/** ترتيب صفوف بالسحب من المقبض، أو بالسهمين من لوحة المفاتيح. القائمة تنزل وحدها عند حافة الشاشة. */
import { DUR, EASE, reduced, run } from '../motion-system.js';

/**
 * @param {HTMLElement} list
 * @param {{ handle: HTMLElement, item: HTMLElement, items: () => HTMLElement[], drop: (from: number, to: number) => void }} o
 */
export function sortable(list, { handle, item, items, drop }) {
  handle.addEventListener('pointerdown', (e) => {
    if (e.button) return;
    e.preventDefault();
    const all = items(), from = all.indexOf(item), box = all.map((n) => n.getBoundingClientRect());
    if (from < 0 || all.length < 2) return;
    const startY = e.clientY, scrolled = scrollY;
    let to = from, y = startY, edge = 0;
    handle.setPointerCapture?.(e.pointerId);
    item.classList.add('is-drag');
    list.classList.add('is-sorting');
    const limit = (d) => Math.min(box.at(-1).bottom - box[from].bottom + 14, Math.max(box[0].top - box[from].top - 14, d));
    const moved = () => limit(y - startY + scrollY - scrolled);
    const place = () => {
      const d = moved(), mid = box[from].top + box[from].height / 2 + d;
      item.style.transform = `translate3d(0, ${d}px, 0) scale(1.02)`;
      const next = box.reduce((n, b, i) => (i < from && mid < b.top + b.height / 2 ? Math.min(n, i) : i > from && mid > b.top + b.height / 2 ? Math.max(n, i) : n), from);
      if (next === to) return;
      to = next;
      const step = box[from].height;
      all.forEach((n, i) => { if (i !== from) n.style.transform = i > from && i <= to ? `translate3d(0, ${-step}px, 0)` : i < from && i >= to ? `translate3d(0, ${step}px, 0)` : ''; });
    };
    const tick = () => { const pull = y < 80 ? -8 : y > innerHeight - 80 ? 8 : 0; if (pull) { scrollBy(0, pull); place(); } edge = requestAnimationFrame(tick); };
    edge = requestAnimationFrame(tick);
    const move = (ev) => { y = ev.clientY; place(); };
    const end = () => {
      cancelAnimationFrame(edge);
      for (const t of ['pointermove', 'pointerup', 'pointercancel']) handle.removeEventListener(t, t === 'pointermove' ? move : end);
      const rest = to === from ? 0 : to > from ? box[to].bottom - box[from].bottom : box[to].top - box[from].top;
      const done = () => { list.classList.remove('is-sorting'); for (const n of all) { n.style.transform = ''; n.classList.remove('is-drag'); } if (to !== from) drop(from, to); };
      if (reduced()) return done();
      run(item, [{ transform: `translate3d(0, ${moved()}px, 0) scale(1.02)` }, { transform: `translate3d(0, ${rest}px, 0)` }], { duration: DUR.small, easing: EASE.move, onDone: done });
    };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', end);
    handle.addEventListener('pointercancel', end);
  });
  handle.addEventListener('keydown', (e) => {
    const by = { ArrowUp: -1, ArrowDown: 1 }[e.key], all = items(), from = all.indexOf(item);
    if (!by || from < 0 || from + by < 0 || from + by >= all.length) return;
    e.preventDefault();
    drop(from, from + by);
  });
}
