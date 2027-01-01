/**
 * لغة الإعدادات الواحدة (المالك، 31 ديسمبر 2026: «منطقي وسهل ومب زحمة أبدًا»): الصفحة أسماء بقيمها الآن، سطر لكل واحد، بلا
 * شرح ولا أيقونات. تضغط الاسم فيُفتح ضبطه وحده. ما يحتاج كلمة يقولها حيث يُختار، لا في القائمة.
 */
export function createRows({ el, glyph, body, openSheet = null, closeSheet = null }) {
  const base = (tag, title, { about = '', danger = false, note = null } = {}) => {
    const d = el(tag, `setting${danger ? ' setting--danger' : ''}`);
    const t = el('div');
    t.append(el('strong', null, title));
    if (note) t.append(el('small', null, note));
    d.append(t);
    // يُبحث به ويقوله قارئ الشاشة، ولا يزحم السطر
    if (about) { d.dataset.about = about; d.setAttribute('aria-description', about); }
    return d;
  };
  /** @param {{ value?: string|Node|null, run?: Function|null, tone?: 'ok'|'warn', danger?: boolean, about?: string }} [o] */
  function row(title, { value = null, run = null, tone = null, danger = false, about = '', mark = null } = {}) {
    const d = base(run ? 'button' : 'div', title, { about, danger });
    if (run) { d.type = 'button'; d.onclick = run; d._run = run; }
    if (value != null && value !== '') {
      const v = typeof value === 'string' ? el('span', `value${tone ? ` value--${tone}` : ''}`, value) : value;
      if (typeof value === 'string') v.dir = 'auto';
      d.append(v);
    }
    if (mark) d.append(mark);
    if (run) d.insertAdjacentHTML('beforeend', glyph('chevron', { cls: 'icon chev', size: 16 }));
    return d;
  }
  function toggle(title, checked, change, { about = '', note = null } = {}) {
    const d = base('label', title, { about, note });
    const input = Object.assign(el('input', 'switch-input'), { type: 'checkbox', checked });
    input.setAttribute('role', 'switch');
    input.onchange = () => change(input.checked);
    d.append(input);
    return d;
  }
  function group(title, rows, { scope = null, id = null } = {}) {
    const list = rows.filter(Boolean);
    if (!list.length) return null;
    const box = el('section', 'st-group');
    if (scope) box.dataset.scope = scope;
    if (id) box.dataset.group = id;
    if (title) box.append(el('h2', null, title));
    box.append(...list);
    body.append(box);
    return box;
  }
  /** سطر يفتح اختيارًا واحدًا: قيمته الآن بجانبه، والضغطة على الخيار تختار وتغلق. */
  function choice(title, { options, value, pick, note = null, about = '' }) {
    const now = options.find((o) => o.id === value);
    return row(title, { value: now?.name ?? null, about, run: () => openSheet((sheet) => { sheet.append(chooser({ title, note, options, value, pick: (id) => { closeSheet(); if (id !== value) pick(id); } })); }) });
  }
  function chooser({ title, note = null, options, value, pick, face = null }) {
    const box = el('div', 'st-sheet');
    box.append(el('h2', null, title));
    if (note) box.append(el('p', 'st-note', note));
    box.append(optionList({ title, options, value, pick, face }));
    return box;
  }
  function optionList({ title, options, value, pick, face = null }) {
    const list = el('div', 'st-options');
    list.setAttribute('role', 'radiogroup');
    list.setAttribute('aria-label', title);
    for (const o of options) {
      const on = o.id === value;
      const b = el('button', `st-option${on ? ' is-on' : ''}`);
      b.type = 'button';
      b.dataset.value = String(o.id);
      b.setAttribute('role', 'radio');
      b.setAttribute('aria-checked', String(on));
      const t = el('span', 'st-option-text');
      const name = el('strong', null, o.name);
      t.append(name);
      if (o.note) t.append(el('small', null, o.note));
      face?.(o, name, b);
      b.append(t);
      b.insertAdjacentHTML('beforeend', glyph('check', { cls: 'icon st-check', size: 22 }));
      b.onclick = () => pick(o.id);
      list.append(b);
    }
    return list;
  }
  return { row, toggle, group, choice, chooser, optionList };
}
