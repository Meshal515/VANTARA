import { cardWork } from './card-life.js';
/** بطاقة الصف «العريض» في الأقسام الثلاثة (رئيسيتي): صورة 16:9 بلا إطار، والاسم وسطر واحد تحتها. الشكل في home-rows.css. */
export function wideCard({ el, title, art, meta = [], open, mount = null, life = null }) {
  const b = cardWork(el('button', 'hr-wide'), life);
  b.type = 'button';
  b.setAttribute('aria-label', title);
  const frame = el('span', 'hr-wide-art');
  if (mount) mount(frame);
  else if (art) frame.append(Object.assign(el('img'), { alt: '', loading: 'lazy', decoding: 'async', src: art }));
  const name = el('strong', null, title);
  name.dir = 'auto';
  b.append(frame, name);
  const facts = meta.filter(Boolean);
  if (facts.length) b.append(el('small', null, facts.join(' · ')));
  b.onclick = open;
  return b;
}
