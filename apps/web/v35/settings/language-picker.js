/** اختيار اللغات: بحث في القائمة كلها، والضغطة تضيف أو تحذف وتبقى الورقة مفتوحة لأكثر من لغة. */
import { searchLanguages } from '../../lib/languages.js';

export function openLanguagePicker({ el, glyph, openSheet, title, special = [], value, change }) {
  openSheet((body) => {
    const box = el('div', 'tn-sheet');
    const search = el('label', 'sg-search');
    search.innerHTML = glyph('search', { size: 20 });
    const input = Object.assign(el('input'), { type: 'search', placeholder: 'ابحث باسم اللغة', enterKeyHint: 'search' });
    input.setAttribute('aria-label', 'ابحث باسم اللغة');
    search.append(input);
    const list = el('div', 'tn-langs');
    const paint = () => {
      const on = value(), found = searchLanguages(input.value);
      const rows = [...(input.value.trim() ? [] : special), ...found];
      list.replaceChildren(...rows.map((l) => {
        const at = on.indexOf(l.id);
        const b = el('button', 'tn-lang');
        b.type = 'button';
        b.dataset.id = l.id;
        b.setAttribute('aria-pressed', String(at >= 0));
        const text = el('span', 'tn-text');
        const small = el('small', null, l.native !== l.name ? l.native : '');
        small.dir = 'auto';
        text.append(el('strong', null, l.name), ...(small.textContent ? [small] : []));
        const mark = el('span', 'tn-mark');
        if (at >= 0) mark.textContent = String(at + 1); else mark.innerHTML = glyph('plus', { size: 20 });
        b.append(text, mark);
        b.onclick = () => { const now = value(), y = list.scrollTop; change(now.includes(l.id) ? now.filter((x) => x !== l.id) : [...now, l.id]); paint(); list.scrollTop = y; list.querySelector(`[data-id="${l.id}"]`)?.focus({ preventScroll: true }); };
        return b;
      }));
      if (!rows.length) list.append(el('p', 'tn-empty', 'لا لغة بهذا الاسم.'));
    };
    input.oninput = () => { paint(); list.scrollTop = 0; };
    paint();
    box.append(el('h2', null, title), search, list);
    body.append(box);
  });
}
