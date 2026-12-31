/** النجوم: تُقرأ على البطاقة، وتُختار في ورقة «رشّح» وفي «اللحظة» داخل المشغّل. نجمة واحدة مختارة تُلغى بضغطها ثانية. */
import { press } from '../motion-system.js';

const PATH = 'M12 2.6l2.86 5.95 6.54.87-4.78 4.54 1.18 6.49L12 17.3l-5.8 3.15 1.18-6.49L2.6 9.42l6.54-.87L12 2.6Z';
const svg = (size) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="${PATH}" fill="currentColor" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/></svg>`;
const words = (n) => `${n} من 5`;

export function starRow(n, size = 15) {
  const box = document.createElement('span');
  box.className = 'mo-stars';
  box.setAttribute('role', 'img');
  box.setAttribute('aria-label', `التقييم ${words(n)}`);
  for (let i = 1; i <= 5; i++) { const s = document.createElement('i'); s.className = i <= n ? 'on' : ''; s.innerHTML = svg(size); box.append(s); }
  return box;
}

export function starPicker({ value = 0, size = 26, label = 'قيّمه', onChange = () => {}, doc = document } = {}) {
  const box = doc.createElement('div');
  box.className = 'mo-rate';
  box.setAttribute('role', 'radiogroup');
  box.setAttribute('aria-label', label);
  let now = value;
  const paint = () => [...box.children].forEach((b, i) => { b.classList.toggle('on', i < now); b.setAttribute('aria-checked', String(i + 1 === now)); b.tabIndex = i + 1 === (now || 1) ? 0 : -1; });
  const set = (n, node) => { now = n === now ? 0 : n; paint(); if (node) press(node); onChange(now); };
  for (let i = 1; i <= 5; i++) {
    const b = doc.createElement('button');
    b.type = 'button';
    b.className = 'mo-rate-star';
    b.setAttribute('role', 'radio');
    b.setAttribute('aria-label', words(i));
    b.innerHTML = svg(size);
    b.onclick = () => set(i, b);
    box.append(b);
  }
  box.onkeydown = (e) => {
    const step = { ArrowLeft: 1, ArrowUp: 1, ArrowRight: -1, ArrowDown: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    now = Math.max(1, Math.min(5, now + step));
    paint();
    box.children[now - 1].focus();
    onChange(now);
  };
  paint();
  return { node: box, value: () => now };
}
