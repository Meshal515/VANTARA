/**
 * صفحات الضبط: أسطر بقيمها، وكل سطر يفتح ضبطه وحده. على الجوال ورقة، وعلى الكمبيوتر عمود بجانب الأسطر مفتوح دائمًا على
 * المختار. ضبط جديد سطر في تعريفه (lib/tune) لا شاشة.
 */
import { glyph } from '../icons.js';
import { rowValue, tuneGroups, withUnit } from '../../lib/tune/index.js';
import { onPref, pref, prefState, resetPref, setPref, workPrefs } from '../../lib/prefs.js';
import { DUR, SHIFT, run } from '../motion-system.js';
import { SCOPES, scopeOf } from './scope.js';
import { sortable } from './sortable.js';
import { createRows } from './rows.js';
import { createPreview, faceOf } from './previews.js';
import { languageList } from './language-picker.js';

const optionsOf = (def) => (typeof def.options === 'function' ? def.options() : def.options ?? []);
/** ما كان مفتوحًا في كل صفحة على الكمبيوتر، وأداة «شكل الترجمة»: يبقى في الجلسة. */
const opened = {}, tools = {};

/** كل ما في الصفحة للبحث: اسمه، وما يُكتب عنه، والسطر الذي يفتحه. */
export const tuneIndex = (page) => tuneGroups(page).flatMap((g) => g.rows.filter((r) => !r.link).flatMap((r) => r.defs.map((d) => ({ cat: page, row: r.id, title: r.defs.length > 1 ? `${r.title}: ${d.title}` : r.title, text: `${r.title} ${d.note ?? ''} ${d.words ?? ''}` }))));

/** كلمة لسطر الصفحة في الرئيسية، حيث تُعرف حالها من هناك. */
export function tuneLine(page) {
  if (page !== 'extras') return null;
  const all = tuneGroups(page).flatMap((g) => g.rows), on = all.filter((r) => pref(r.id) === true).length;
  return on === 0 ? 'مطفأة' : on === all.length ? 'كلها' : `${on} من ${all.length}`;
}
/** سطر بمفتاح واحد يُقلب في مكانه ولا يفتح شيئًا. */
const flips = (r) => !r.link && r.defs.length === 1 && r.defs[0].type === 'toggle';
/** عدد الأعمدة لشرائح متساوية: لا شريحة وحيدة في سطر. */
export function pickColumns(names) {
  const n = names.length, long = Math.max(0, ...names.map((x) => String(x).length)) > 8;
  return n <= 3 ? n : (long ? [2, 3, 4, 5] : [4, 3, 5]).find((c) => n % c !== 1) ?? 4;
}

/** @param {{ el, glyph, toast, openSheet, closeSheet, wide: boolean, localMode: boolean, section: string, art: Function, page: string, openRow?: string|null }} ctx */
export function renderTune(body, ctx) {
  const { el, glyph, page } = ctx;
  // صفحة كلها مفاتيح لا عمود بجانبها
  const wide = ctx.wide === true && tuneGroups(page).some((g) => g.rows.some((r) => !flips(r)));
  const root = el('div', `tn${wide ? ' tn--wide' : ''}`);
  const list = el('div', 'tn-list');
  const panel = wide ? el('div', 'tn-panel') : null;
  const save = (id, value) => { if (!setPref(id, value)) ctx.toast('الجهاز رفض الحفظ. التغيير لهذه المرة فقط.'); };
  const rowsOf = () => tuneGroups(page).flatMap((g) => g.rows);
  /** الضبط المفتوح الآن: ورقة أو عمود. */
  let live = null;

  // ───── ضبط واحد مفتوح ─────
  const controls = {
    toggle(def, value) {
      const { toggle } = createRows({ el, glyph });
      return toggle(def.title, value, (on) => save(def.id, on), { about: def.note });
    },
    choice(def, value, { alone, shut }) {
      const kit = createRows({ el, glyph });
      const options = optionsOf(def), face = (o, name, b) => faceOf(def, o, name, b);
      if (alone && def.look !== 'color') return kit.optionList({ title: def.title, options, value, face, pick: (id) => { if (id !== value) save(def.id, id); shut?.(); } });
      const bar = el('div', def.look === 'color' ? 'tn-colors' : 'tn-picks');
      bar.setAttribute('role', 'radiogroup');
      bar.setAttribute('aria-label', def.title);
      bar.style.setProperty('--cols', String(pickColumns(options.map((o) => o.name))));
      for (const o of options) {
        const b = el('button', `${def.look === 'color' ? 'tn-color' : 'tn-pick'}${o.id === value ? ' is-on' : ''}`);
        b.type = 'button';
        b.dataset.value = String(o.id);
        b.setAttribute('role', 'radio');
        b.setAttribute('aria-checked', String(o.id === value));
        if (def.look === 'color') { b.setAttribute('aria-label', o.name); b.title = o.name; b.style.setProperty('--sw', o.hex ?? `#${o.id}`); } else { const n = el('span', null, o.name); face(o, n, b); b.append(n); }
        b.onclick = () => { if (o.id !== value) save(def.id, o.id); };
        bar.append(b);
      }
      return bar;
    },
    range(def, value) {
      const box = el('div', 'tn-range');
      const out = el('output', null, withUnit(def, value));
      const input = Object.assign(el('input'), { type: 'range', min: def.min, max: def.max, step: def.step, value });
      input.setAttribute('aria-label', def.title);
      input.dataset.value = 'range';
      const fill = () => box.style.setProperty('--at', String((input.value - def.min) / (def.max - def.min)));
      input.oninput = () => { out.textContent = withUnit(def, Number(input.value)); fill(); quiet = true; save(def.id, Number(input.value)); };
      const step = (by, label, icon) => {
        const b = el('button', 'tn-step');
        b.type = 'button';
        b.setAttribute('aria-label', `${def.title}: ${label}`);
        b.innerHTML = icon;
        b.onclick = () => { input.value = String(Number(input.value) + by * def.step); input.oninput(); };
        return b;
      };
      const line = el('div', 'tn-range-line');
      line.append(step(-1, 'أقل', glyph('minus', { size: 22 })), input, step(1, 'أكثر', glyph('plus', { size: 22 })));
      box.append(out, line);
      fill();
      return box;
    },
    order(def, value) {
      const box = el('div', 'tn-order');
      const rows = el('div', 'tn-langs-on');
      const all = new Map(optionsOf(def).map((o) => [o.id, o]));
      value.forEach((id) => {
        const o = all.get(id);
        const item = el('div', 'tn-item');
        item.dataset.id = id;
        const grip = el('button', 'hs-grip');
        grip.type = 'button';
        grip.setAttribute('aria-label', `رتّب ${o.name}: اسحب، أو السهمان`);
        grip.append(el('i'));
        const off = el('button', 'tn-off');
        off.type = 'button';
        off.setAttribute('aria-label', `احذف ${o.name}`);
        off.innerHTML = glyph('close', { size: 18 });
        off.onclick = () => save(def.id, value.filter((x) => x !== id));
        item.append(grip, el('strong', null, o.name), off);
        rows.append(item);
        sortable(rows, { handle: grip, item, items: () => [...rows.querySelectorAll('.tn-item')], drop: (from, to) => { const next = [...value]; next.splice(to, 0, ...next.splice(from, 1)); save(def.id, next); } });
      });
      if (!value.length) rows.append(el('p', 'st-note', def.empty));
      const add = el('button', 'tn-add');
      add.type = 'button';
      add.innerHTML = glyph('plus', { size: 20 });
      add.append(el('span', null, def.add));
      add.onclick = () => { live.adding = def; live.paint(); live.node.querySelector('input[type="search"]')?.focus?.({ preventScroll: true }); };
      box.append(rows, add);
      return box;
    },
  };

  /** سحب الشريط لا يعيد رسم ما تحت الإصبع: المعاينة والقيمة تتبعان، والبقية كما هي. */
  let quiet = false;

  function editor(row, { shut = null } = {}) {
    const node = el('div', 'st-sheet tn-editor');
    const view = row.view ? createPreview(row.view, { ...ctx, row }) : null;
    const top = el('div', 'tn-top'), work = el('div', 'tn-work-area');
    node.append(top, work);
    const self = {
      row, node, adding: null,
      paint() {
        const defs = rowsOf().find((r) => r.id === row.id)?.defs ?? row.defs;
        const alone = defs.length === 1;
        const head = el('div', 'tn-title');
        if (self.adding) {
          const back = el('button', 'tn-back');
          back.type = 'button';
          back.setAttribute('aria-label', 'رجوع');
          back.innerHTML = glyph('back', { size: 22 });
          back.onclick = () => { self.adding = null; self.paint(); };
          head.append(back, el('h2', null, self.adding.add));
          top.replaceChildren(head);
          work.replaceChildren(languageList({ el, glyph, special: self.adding.special ?? [], value: () => prefState(self.adding.id).value, change: (next) => save(self.adding.id, next) }));
          return;
        }
        head.append(el('h2', null, row.title));
        if (defs.some((d) => ['device', 'account'].includes(prefState(d.id).from))) {
          const b = el('button', 'tn-reset', 'الافتراضي');
          b.type = 'button';
          b.setAttribute('aria-label', `أرجع «${row.title}» إلى الافتراضي`);
          b.onclick = () => { for (const d of defs) resetPref(d.id); };
          head.append(b);
        }
        top.replaceChildren(head, ...(view ? [view.node] : []));
        const block = (def) => {
          const box = el('section', 'tn-block');
          box.dataset.pref = def.id;
          if (!alone && !row.tools && def.type !== 'toggle') box.append(el('h3', null, def.title));
          if (def.note && def.type !== 'toggle') box.append(el('p', 'st-note', def.note));
          box.append(controls[def.type](def, prefState(def.id).value, { alone, shut }));
          return box;
        };
        const parts = [];
        if (row.tools) {
          const at = defs.find((d) => d.id === tools[row.id]) ?? defs[0];
          const bar = el('div', 'tn-tools');
          bar.setAttribute('role', 'tablist');
          bar.dataset.tabMotion = 'self';
          for (const d of defs) {
            const b = el('button', `tn-tool${d === at ? ' active' : ''}`, d.title);
            b.type = 'button';
            b.dataset.value = d.id;
            b.setAttribute('role', 'tab');
            b.setAttribute('aria-selected', String(d === at));
            b.onclick = () => { tools[row.id] = d.id; self.paint(); };
            bar.append(b);
          }
          parts.push(bar, block(at));
          queueMicrotask(() => bar.querySelector('.active')?.scrollIntoView?.({ block: 'nearest', inline: 'center', behavior: 'instant' }));
        } else parts.push(...defs.map(block));
        const own = works(defs);
        if (own) parts.push(own);
        parts.push(el('p', 'tn-scope', SCOPES[scopeOf(defs[0].scope, { localMode: ctx.localMode })].note));
        work.replaceChildren(...parts);
      },
      update() { view?.update(); },
    };
    self.paint();
    return self;
  }

  /** أعمال لها اختيارها من داخل المشغّل («لهذا العمل»): تُعرف وتُرجع من ضبطها. */
  function works(defs) {
    const own = workPrefs(defs.map((d) => d.id));
    if (!own.length) return null;
    const box = el('section', 'tn-block tn-own');
    box.append(el('h3', null, 'أعمال لها اختيارها'));
    for (const w of own.slice(0, 30)) {
      const line = el('div', 'tn-item');
      const text = el('span', 'tn-own-text');
      const title = el('strong', null, w.title ?? 'عمل');
      title.dir = 'auto';
      const says = Object.entries(w.values).map(([id, v]) => { const def = defs.find((d) => d.id === id); return Array.isArray(v) ? optionsOf(def).find((o) => o.id === v[0])?.name : id === 'subs.when' && v === 'never' ? 'بلا ترجمة' : null; });
      text.append(title, el('small', null, says.filter(Boolean).join('، ')));
      const off = el('button', 'tn-off');
      off.type = 'button';
      off.setAttribute('aria-label', `أرجع ${w.title ?? 'العمل'} إلى ترتيبك`);
      off.innerHTML = glyph('close', { size: 18 });
      off.onclick = () => { for (const id of Object.keys(w.values)) resetPref(id, { work: w.work }); };
      line.append(text, off);
      box.append(line);
    }
    return box;
  }

  function open(row) {
    if (wide) {
      if (live?.row.id === row.id) return;
      opened[page] = row.id;
      live = editor(row);
      panel.replaceChildren(live.node);
      run(live.node, [{ opacity: 0, transform: `translate3d(0, ${SHIFT.reveal}px, 0)` }, { opacity: 1, transform: 'none' }], { duration: DUR.enter, fill: 'backwards' });
      return paint();
    }
    ctx.openSheet((sheet) => { live = editor(row, { shut: ctx.closeSheet }); sheet.append(live.node); return () => { live = null; }; });
  }

  // ───── الأسطر ─────
  function paint() {
    const parts = el('div', 'tn-groups');
    const kit = createRows({ el, glyph, body: parts });
    for (const g of tuneGroups(page)) {
      kit.group(g.title, g.rows.map((r) => {
        const def = r.defs[0];
        if (flips(r)) { const t = kit.toggle(r.title, prefState(def.id).value, (on) => save(def.id, on), g.explain ? { note: def.note } : { about: def.note }); t.dataset.row = r.id; return t; }
        const node = kit.row(r.title, { value: r.view === 'subtitle' ? faceOf.sample(el) : rowValue(r), run: () => (r.link ? ctx.openPage?.(r.link) : open(r)), about: r.defs.map((d) => `${d.title} ${d.words ?? ''}`).join(' ') });
        node.dataset.row = r.id;
        if (wide && live?.row.id === r.id) { node.classList.add('is-open'); node.setAttribute('aria-current', 'true'); }
        return node;
      }));
    }
    list.replaceChildren(parts);
  }

  let queued = false;
  const off = onPref('*', () => {
    live?.update();
    if (queued) return;
    queued = true;
    // تغييرات معًا (رجوع صفحة، ومزامنة) رسمٌ واحد، والتركيز يبقى حيث كان
    queueMicrotask(() => {
      queued = false;
      const hush = quiet;
      quiet = false;
      // صفحة أُعيد رسمها والورقة فوقها مفتوحة (حفظ يتبع الحساب يفعلها): الورقة تبقى تتابع. كانت المعاينة تقف بعد أول تغيير
      if (!root.isConnected && !live?.node.isConnected) return off();
      const at = globalThis.document?.activeElement;
      const host = at && (root.contains(at) || live?.node.contains(at)) ? at.closest?.('[data-pref], [data-row], .tn-tools') : null;
      const where = host && [host.matches('.tn-tools') ? '.tn-tools' : host.dataset.pref ? `[data-pref="${host.dataset.pref}"]` : `[data-row="${host.dataset.row}"]`, at.dataset.value ? `[data-value="${at.dataset.value}"]` : at.closest('[data-id]') ? `[data-id="${at.closest('[data-id]').dataset.id}"] ${at.matches('.hs-grip') ? '.hs-grip' : '.tn-off'}` : ''].join(' ').trim();
      paint();
      if (live && !live.adding && !hush) live.paint();
      if (where && !hush) (live?.node.querySelector(where) ?? root.querySelector(where))?.focus?.({ preventScroll: true });
    });
  });

  root.append(list, ...(panel ? [panel] : []));
  body.append(root);
  paint();
  const rows = rowsOf().filter((r) => !(r.defs.length === 1 && r.defs[0].type === 'toggle'));
  const start = rows.find((r) => r.id === ctx.openRow) ?? (wide ? rows.find((r) => r.id === opened[page]) ?? rows[0] : null);
  if (start) open(start);
  return root;
}
