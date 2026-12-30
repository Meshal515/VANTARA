/** اختيار اللغات: بحث في القائمة كلها، والضغطة تضيف أو تحذف وتبقى القائمة مفتوحة لأكثر من لغة. */
import { searchLanguages } from '../../lib/languages.js';

export function languageList({ el, glyph, special = [], value, change }) {
  const box = el('div', 'tn-find');
  const search = el('label', 'sg-search');
  search.innerHTML = glyph('search', { size: 20 });
  const input = Object.assign(el('input'), { type: 'search', placeholder: 'اسم اللغة', enterKeyHint: 'search' });
  input.setAttribute('aria-label', 'ابحث باسم اللغة');
  search.append(input);
  const list = el('div', 'tn-langs');
  const paint = () => {
    const on = value(), typed = input.value.trim();
    const rows = [...(typed ? [] : special), ...searchLanguages(input.value)];
    list.replaceChildren(...rows.map((l) => {
      const at = on.indexOf(l.id);
      const b = el('button', 'tn-lang');
      b.type = 'button';
      b.dataset.id = l.id;
      b.setAttribute('aria-pressed', String(at >= 0));
      const mark = el('span', 'tn-mark');
      if (at >= 0) mark.textContent = String(at + 1);
      const text = el('span', 'tn-lang-text');
      text.append(el('strong', null, l.name));
      if (special.includes(l)) text.append(el('small', null, l.native));
      b.append(text, mark);
      b.onclick = () => { const now = value(), y = list.scrollTop; change(now.includes(l.id) ? now.filter((x) => x !== l.id) : [...now, l.id]); paint(); list.scrollTop = y; list.querySelector(`[data-id="${l.id}"]`)?.focus?.({ preventScroll: true }); };
      return b;
    }));
    if (!rows.length) list.append(el('p', 'st-note', 'لا لغة بهذا الاسم.'));
  };
  input.oninput = () => { paint(); list.scrollTop = 0; };
  paint();
  box.append(search, list);
  return box;
}
