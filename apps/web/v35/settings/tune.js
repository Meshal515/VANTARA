/**
 * صفحات الضبط كلها بإطار واحد: تُرسم من تعريفات `prefs`، فضبط جديد سطر في تعريفه لا شاشة. فوقها معاينة حية حيث يوجد ما
 * يُرى، ثم أقسام قصيرة، والأقل استعمالًا تحت «المزيد»، و«أرجع الافتراضي» في آخرها. كل ضغطة تُحفظ في مكانها.
 */
import { TUNE_PAGES } from '../../lib/tune/index.js';
import { onPref, prefDefs, prefState, resetPref, setPref, workPrefs } from '../../lib/prefs.js';
import { DUR, SHIFT, run } from '../motion-system.js';
import { scopeTag } from './scope.js';
import { sortable } from './sortable.js';
import { sectionTabs } from './kit.js';
import { languagesView } from './languages-view.js';
import { openLanguagePicker } from './language-picker.js';

const VIEWS = { languages: languagesView };
const optionsOf = (def) => (typeof def.options === 'function' ? def.options() : def.options ?? []);
/** القسم المفتوح في كل صفحة: يبقى في الجلسة. */
const opened = {};

/** كل ما في الصفحة للبحث: اسمه وما يُكتب عنه، بلا رسمها. */
export const tuneIndex = (page) => prefDefs(page).map((d) => ({ cat: page, title: d.title, text: `${d.note ?? ''} ${d.words ?? ''}` }));
/** ما ضُبط الآن بسطر، لقائمة الإعدادات. */
export function tuneLine(page) {
  if (page === 'extras') { const all = prefDefs(page), on = all.filter((d) => prefState(d.id).value).map((d) => d.title); return on.length ? on.join('، ') : 'كلها مطفأة'; }
  if (page !== 'languages') return null;
  const first = (id) => { const def = prefDefs(page).find((d) => d.id === id); return optionsOf(def).find((o) => o.id === prefState(id).value[0])?.name ?? 'كما في الملف'; };
  return `الأنمي ${first('audio.anime')}، والسينما ${first('audio.cinema')}`;
}

/**
 * @param {HTMLElement} body
 * @param {{ el, glyph, toast, openSheet, closeSheet, wide: boolean, localMode: boolean, section: string, art: Function, page: string }} ctx
 */
export function renderTune(body, ctx) {
  const { el, glyph, page, wide = false } = ctx;
  const spec = TUNE_PAGES[page];
  const root = el('div', `tn tn--${page}${wide ? ' tn--wide' : ''}`);
  const side = el('div', 'tn-side');
  const tabs = spec.sections.filter((s) => s.tab);
  let tab = opened[page] ?? (tabs.some((s) => s.id === ctx.section) ? ctx.section : tabs[0]?.id ?? null);
  const view = VIEWS[page]?.({ ...ctx, tab: () => tab }) ?? null;
  const save = (id, value) => { if (!setPref(id, value)) ctx.toast('الجهاز رفض الحفظ. التغيير لهذه المرة فقط.'); };

  const name = (def, o) => (o?.name ?? o?.id ?? '');
  const head = (def, small = def.note) => {
    const t = el('div', 'tn-head');
    t.append(el('h3', null, def.title));
    if (small) t.append(el('p', null, small));
    return t;
  };

  const controls = {
    toggle(def, value) {
      const row = el('label', 'tn-toggle');
      const text = el('span', 'tn-text');
      text.append(el('strong', null, def.title));
      if (def.note) text.append(el('small', null, def.note));
      const input = Object.assign(el('input', 'switch-input'), { type: 'checkbox', checked: value });
      input.setAttribute('role', 'switch');
      input.onchange = () => save(def.id, input.checked);
      row.append(text, input);
      return row;
    },
    choice(def, value) {
      const box = el('div', 'tn-choice');
      const bar = el('div', 'tn-picks');
      bar.setAttribute('role', 'radiogroup');
      bar.setAttribute('aria-label', def.title);
      for (const o of optionsOf(def)) {
        const b = el('button', `tn-pick${o.id === value ? ' is-on' : ''}`, name(def, o));
        b.type = 'button';
        b.dataset.value = String(o.id);
        b.setAttribute('role', 'radio');
        b.setAttribute('aria-checked', String(o.id === value));
        b.onclick = () => save(def.id, o.id);
        bar.append(b);
      }
      box.append(head(def), bar);
      return box;
    },
    order(def, value) {
      const box = el('div', 'tn-order');
      const list = el('div', 'tn-list');
      const all = new Map(optionsOf(def).map((o) => [o.id, o]));
      const nodes = () => [...list.querySelectorAll('.tn-item')];
      value.forEach((id) => {
        const o = all.get(id);
        const item = el('div', 'tn-item');
        item.dataset.id = id;
        const grip = el('button', 'hs-grip');
        grip.type = 'button';
        grip.setAttribute('aria-label', `رتّب ${o.name}: اسحب، أو السهمان`);
        grip.append(el('i'));
        const text = el('span', 'tn-text');
        const small = el('small', null, o.native && o.native !== o.name ? o.native : '');
        small.dir = 'auto';
        text.append(el('strong', null, o.name), ...(small.textContent ? [small] : []));
        const off = el('button', 'tn-off');
        off.type = 'button';
        off.setAttribute('aria-label', `احذف ${o.name}`);
        off.innerHTML = glyph('close', { size: 18 });
        off.onclick = () => save(def.id, value.filter((x) => x !== id));
        item.append(grip, text, off);
        list.append(item);
        sortable(list, { handle: grip, item, items: nodes, drop: (from, to) => { const next = [...value]; next.splice(to, 0, ...next.splice(from, 1)); save(def.id, next); } });
      });
      if (!value.length) list.append(el('p', 'tn-empty', def.empty));
      const add = el('button', 'tn-add');
      add.type = 'button';
      add.innerHTML = glyph('plus', { size: 20 });
      add.append(el('span', null, def.add));
      add.onclick = () => openLanguagePicker({ ...ctx, title: def.title, special: def.special ?? [], value: () => prefState(def.id).value, change: (next) => save(def.id, next) });
      box.append(head(def), list, add);
      return box;
    },
  };

  const draw = (def) => {
    const node = controls[def.type](def, prefState(def.id).value);
    node.dataset.pref = def.id;
    return node;
  };

  /** أعمال لها لغتها: ما اخترته من المشغّل «لهذا العمل»، ويُرجع من هنا. */
  function works() {
    const ids = prefDefs(page).map((d) => d.id), list = workPrefs(ids);
    if (!list.length) return null;
    const box = el('section', 'tn-works');
    box.append(el('h3', null, 'أعمال لها اختيارها'));
    for (const w of list.slice(0, 40)) {
      const row = el('div', 'tn-item tn-work');
      const text = el('span', 'tn-text');
      const title = el('strong', null, w.title ?? 'عمل');
      title.dir = 'auto';
      const says = Object.entries(w.values).map(([id, v]) => { const def = prefDefs(page).find((d) => d.id === id); return Array.isArray(v) ? `${id === 'subs.langs' ? 'الترجمة' : 'الصوت'}: ${optionsOf(def).find((o) => o.id === v[0])?.name ?? ''}` : id === 'subs.when' && v === 'never' ? 'بلا ترجمة' : null; });
      text.append(title, el('small', null, says.filter(Boolean).join('، ')));
      const off = el('button', 'tn-off');
      off.type = 'button';
      off.setAttribute('aria-label', `أرجع ${w.title ?? 'العمل'} إلى ترتيبك`);
      off.innerHTML = glyph('close', { size: 18 });
      off.onclick = () => { for (const id of Object.keys(w.values)) resetPref(id, { work: w.work }); };
      row.append(text, off);
      box.append(row);
    }
    return box;
  }

  let more = false;
  function paint() {
    const parts = [];
    if (tabs.length) {
      const bar = el('div', 'ls-bar');
      bar.append(sectionTabs({ el, current: tab, sections: tabs.map((s) => [s.id, s.tab]), onPick: (id) => { opened[page] = tab = id; paint(); view?.update(true); } }), scopeTag({ el, glyph }, prefDefs(page)[0].scope, { localMode: ctx.localMode }));
      parts.push(bar);
    }
    const hidden = [];
    for (const s of spec.sections) {
      if (s.tab && s.id !== tab) continue;
      const defs = prefDefs(`${page}.${s.id}`);
      hidden.push(...defs.filter((d) => d.more));
      const shown = defs.filter((d) => !d.more);
      if (!shown.length) continue;
      const box = el('section', 'tn-section');
      if (s.title) box.append(el('h2', null, s.title));
      box.append(...shown.map(draw));
      parts.push(box);
    }
    if (hidden.length) {
      const box = el('section', 'tn-section');
      const b = el('button', 'tn-more');
      b.type = 'button';
      b.setAttribute('aria-expanded', String(more));
      b.append(el('span', null, 'المزيد'));
      b.insertAdjacentHTML('beforeend', glyph('chevronDown', { size: 18 }));
      b.onclick = () => { more = !more; paint(); };
      box.append(b, ...(more ? hidden.map(draw) : []));
      parts.push(box);
    }
    const own = works();
    if (own) parts.push(own);
    if (prefDefs(page).some((d) => ['device', 'account'].includes(prefState(d.id).from))) {
      const b = el('button', 'tn-reset', 'أرجع الافتراضي');
      b.type = 'button';
      b.onclick = () => { for (const d of prefDefs(page)) resetPref(d.id); ctx.toast('رجع كل شيء في هذه الصفحة إلى الافتراضي'); };
      parts.push(b);
    }
    side.replaceChildren(...parts);
  }

  let queued = false;
  const off = onPref('*', () => {
    if (queued) return;
    queued = true;
    // تغييرات معًا (رجوع صفحة كاملة، ومزامنة) رسمٌ واحد، والتركيز يبقى حيث كان
    queueMicrotask(() => {
      queued = false;
      if (!root.isConnected) return off();
      const at = globalThis.document?.activeElement, host = root.contains(at) ? at.closest?.('[data-pref]') : null;
      const where = host && [`[data-pref="${host.dataset.pref}"]`, at.dataset.value ? `[data-value="${at.dataset.value}"]` : at.closest('[data-id]') ? `[data-id="${at.closest('[data-id]').dataset.id}"] ${at.matches('.hs-grip') ? '.hs-grip' : '.tn-off'}` : 'input, button'].join(' ');
      paint();
      if (where) root.querySelector(where)?.focus({ preventScroll: true });
      view?.update();
    });
  });

  paint();
  if (view) root.append(view.node);
  root.append(side);
  body.append(root);
  run(side, [{ opacity: 0, transform: `translate3d(0, ${SHIFT.reveal}px, 0)` }, { opacity: 1, transform: 'none' }], { duration: DUR.enter, fill: 'backwards' });
  return root;
}
