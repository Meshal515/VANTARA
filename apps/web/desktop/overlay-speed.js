// عجلة السرعة (docs/brand/player، وSpeedWheel في أندرويد): تُسحب أو تُدار بعجلة الفأرة أو بالأسهم أو بضغطة على الرقم. القيم
// تدور: بعد الأخيرة الأولى. التحويل والشفافية وحدهما يتحركان، بانتقال واحد في overlay.css.
const ROW = 50, SEEN = 3;

export function createSpeedWheel(el, { values, value, disabled = false, onPick, view = globalThis }) {
  const count = values.length, at = (k) => ((k % count) + count) % count;
  let pos = Math.max(0, values.reduce((best, v, i) => (Math.abs(v - value) < Math.abs(values[best] - value) ? i : best), 0)), said = at(pos);
  const wheel = el('div', 'pp-wheel'), rows = new Map();
  wheel.append(el('i', 'pp-wheel__lens'));
  wheel.tabIndex = disabled ? -1 : 0;
  wheel.setAttribute('role', 'slider'); wheel.setAttribute('aria-label', 'السرعة'); wheel.setAttribute('aria-disabled', String(disabled));
  const paint = () => {
    const base = Math.round(pos);
    for (const k of rows.keys()) if (Math.abs(k - base) > SEEN) { rows.get(k).remove(); rows.delete(k); }
    for (let k = base - SEEN; k <= base + SEEN; k += 1) {
      let row = rows.get(k);
      const d = k - pos, far = Math.abs(d);
      if (!row) {
        row = el('span', 'pp-wheel__row'); row.dir = 'ltr';
        const number = el('b', null, String(values[at(k)])); number.append(el('i', null, '×'));
        if (values[at(k)] === 1) row.append(el('small', null, 'عادية'));
        row.append(number);
        row.onclick = (e) => { e.stopPropagation(); if (!moved) go(k); };
        rows.set(k, row); wheel.append(row);
      }
      row.classList.toggle('is-on', far < 0.5);
      row.style.transform = `translateY(${d * ROW}px) rotateX(${d * -24}deg) scale(${Math.max(0.4, 1 - d * d * 0.07)})`;
      row.style.opacity = String(Math.max(0, Math.min(1, (2.6 - far) / 1.4)));
    }
    wheel.setAttribute('aria-valuetext', `${values[at(base)]}×`);
  };
  const go = (k) => { if (disabled) return; pos = k; paint(); if (at(k) !== said) { said = at(k); onPick(values[said]); } };
  let from = null, moved = false;
  wheel.addEventListener('pointerdown', (e) => { if (disabled || e.button) return; from = { y: e.clientY, pos }; moved = false; });
  const move = (e) => {
    if (!from) return;
    const dy = e.clientY - from.y;
    if (!moved && Math.abs(dy) < 6) return;
    if (!moved) { moved = true; wheel.classList.add('is-held'); wheel.setPointerCapture?.(e.pointerId); }
    pos = from.pos - dy / ROW; paint();
  };
  const drop = () => { if (!from) return; from = null; wheel.classList.remove('is-held'); if (moved) go(Math.round(pos)); view.setTimeout?.(() => { moved = false; }, 0); };
  wheel.addEventListener('pointermove', move); wheel.addEventListener('pointerup', drop); wheel.addEventListener('pointercancel', drop);
  // لفّة الفأرة خطوة واحدة، ولوحة اللمس ترسل عشرات الأحداث الصغيرة للحركة نفسها: تُجمع حتى تبلغ خطوة
  let roll = 0;
  wheel.addEventListener('wheel', (e) => { e.preventDefault(); roll += e.deltaMode === 1 ? e.deltaY * 33 : e.deltaY; if (Math.abs(roll) < 40) return; go(Math.round(pos) + Math.sign(roll)); roll = 0; }, { passive: false });
  wheel.addEventListener('keydown', (e) => { const by = { ArrowDown: 1, ArrowUp: -1 }[e.key]; if (by) { e.preventDefault(); e.stopPropagation(); go(Math.round(pos) + by); } });
  paint();
  return wheel;
}
