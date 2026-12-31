/**
 * ورقة التأكيد: ماذا سيحدث، ولمن، وهل يرجع. مرة للتطبيق كله (المالك، 31 ديسمبر 2026: «حذف العمل» كان يحذفه من الخادم عن كل
 * الأعضاء بضغطة، ومكتوبًا كأنه حذف من قائمته).
 *
 * `instead` ما يقصده المستخدم غالبًا (إزالة من قائمته هو): زر أبيض أول، فلا يصل إلى الأخطر من ظنّه أخف. والخطِر لا يُضغط في أول نصف
 * ثانية: ضغطتان متتاليتان بالغلط لا تحذفان.
 */
import { glyph } from './icons.js';

const GUARD_MS = 500;

/**
 * @param {{ openSheet: Function, closeSheet: Function, el: Function, title: string, about?: string|null, cover?: ((box: HTMLElement) => void)|null, lines: string[],
 *   yes: string, run: () => void, instead?: { label: string, run: () => void }|null, no?: string }} o
 */
export function openSure({ openSheet, closeSheet, el, title, about = null, cover = null, lines, yes, run, instead = null, no = 'رجوع' }) {
  openSheet((body) => {
    const root = el('div', 'st-sheet sure'), h = el('h2', null, title), list = el('ul', 'sure-lines');
    h.dir = 'auto';
    root.append(h);
    if (about) {
      // العمل نفسه بغلافه: لا يُسأل عن شيء لا يراه
      const what = el('div', 'sure-what'), name = el('strong', null, about);
      name.dir = 'auto';
      if (cover) { const box = el('span', 'sure-cover'); what.append(box); void cover(box); }
      what.append(name);
      root.append(what);
    }
    list.append(...lines.map((t) => el('li', null, t)));
    const button = (cls, label, fn) => { const b = el('button', `btn ${cls} btn-block`, label); b.type = 'button'; b.onclick = () => { closeSheet(); fn?.(); }; return b; };
    const go = button('btn-danger', yes, run);
    go.dataset.key = 'sure-yes';
    go.prepend(Object.assign(el('span', 'sure-ic'), { innerHTML: glyph('trash', { size: 18 }) }));
    go.disabled = true;
    const timer = setTimeout(() => { go.disabled = false; }, GUARD_MS);
    root.append(list, ...(instead ? [button('btn-primary', instead.label, instead.run)] : []), go, button('btn-secondary', no, null));
    body.append(root);
    return () => clearTimeout(timer);
  });
}
