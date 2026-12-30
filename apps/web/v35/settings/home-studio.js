/**
 * «رئيسيتي»: كل صف في رئيسية كل قسم، المدمج وكتالوجات الإضافات معًا. يُسحب ليترتب، ويُخفى، ويُسمى، ويُختار شكله، ويصير مصدر
 * البنر. المعاينة الحية بجانب القائمة ترسم الرئيسية نفسها بهذا الترتيب، وتنزل إلى الصف الذي تلمسه.
 */
import { SHAPE_NAMES, homeRows, layoutChanged, patchHomeLayout, readHomeLayout, resetHomeLayout, setRowVisible } from '../../lib/home-layout.js';
import { MAX_ADDON_ROWS, catalogChoices, readAddonRows } from '../../lib/addon-rows.js';
import { DUR, EASE, reduced, run } from '../motion-system.js';
import { openSection, previewState, sectionTabs, setOpenSection, stage } from './kit.js';

const KIND = { movie: 'أفلام', series: 'مسلسلات' };

/** @param {{ el, glyph, toast, storage, section, account, getRuntime, onChange, wide }} ctx */
export function renderHomeStudio(body, ctx) {
  const { el, glyph, wide = false, account = null } = ctx;
  const storage = ctx.storage ?? globalThis.localStorage;
  let section = openSection(ctx.section);
  let choices = [];
  let expanded = null;
  // المعاينة هنا للترتيب: عمق التمرير يعتّم البنر وهو يغادر، فيُطفأ فيها وحدها ويبقى النزول إلى الصف ناعمًا
  const state = () => ({ ...previewState({ section, view: 'home', account, choices, storage }), motion: false, glide: !reduced(), works: ctx.works?.() ?? {} });
  /** رئيسية قسم لم يُفتح في هذه الجلسة تُحمَّل كما لو فُتحت، فالمعاينة بأعماله لا بمواضع فارغة. */
  const fill = (id) => { if (!ctx.works?.()[id]?.length) void Promise.resolve(ctx.loadWorks?.(id)).catch(() => {}).then(() => { if (root.isConnected && section === id) view.live?.update(state()); }); };
  const root = el('div', `ls ls--home${wide ? ' ls--wide' : ''}`);
  const view = stage({ el, state: state(), label: 'معاينة حية لرئيسيتك' });
  const list = el('div', 'hs-list');

  const saved = (ok) => { if (!ok) ctx.toast('الجهاز رفض الحفظ، فما تغيّر شيء.'); return ok; };
  function commit(ok, focus = null) {
    if (!saved(ok)) return;
    ctx.onChange(section);
    view.live?.update(state());
    if (focus) view.live?.focus(focus);
    paint();
  }
  const all = () => homeRows(section, account, { choices, storage });
  const patch = (change, focus) => commit(patchHomeLayout(section, account, change, storage), focus);

  function show(row, visible) {
    if (row.addon && visible && readAddonRows(account, storage).length >= MAX_ADDON_ROWS) return ctx.toast(`الحد ${MAX_ADDON_ROWS} صفًا من الإضافات. أخفِ واحدًا لتضيف غيره.`);
    if (!visible) expanded = null;
    commit(setRowVisible(section, account, row.id, visible, storage), visible ? row.id : null);
  }

  // ───── الترتيب: سحب بالمقبض، أو السهمان من لوحة المفاتيح ─────
  const shown = () => all().filter((r) => !r.hidden && !r.quiet);
  function reorder(id, to) {
    const ids = shown().map((r) => r.id);
    const from = ids.indexOf(id);
    if (from < 0 || to === from || to < 0 || to >= ids.length) return;
    ids.splice(to, 0, ...ids.splice(from, 1));
    patch((l) => ({ order: [...ids, ...l.order.filter((x) => !ids.includes(x))] }), id);
  }
  function drag(handle, item, id) {
    handle.addEventListener('pointerdown', (e) => {
      if (e.button) return;
      e.preventDefault();
      expanded = null;
      const items = [...list.querySelectorAll('.hs-item[data-id]')];
      const from = items.indexOf(item);
      const boxes = items.map((n) => n.getBoundingClientRect());
      const step = boxes[from].height + (boxes[from + 1] ? boxes[from + 1].top - boxes[from].bottom : from ? boxes[from].top - boxes[from - 1].bottom : 0);
      const scroller = wide ? list.closest('.ls-side') : null;
      const startY = e.clientY, startScroll = scroller?.scrollTop ?? scrollY;
      let to = from;
      let edge = 0;
      let lastY = startY;
      handle.setPointerCapture?.(e.pointerId);
      item.classList.add('is-drag');
      list.classList.add('is-sorting');
      const moved = () => lastY - startY + ((scroller?.scrollTop ?? scrollY) - startScroll);
      const ceiling = () => (scroller ? scroller.getBoundingClientRect().top + 52 : view.node.getBoundingClientRect().bottom) - 6;
      const place = () => {
        // لا يدخل الصف تحت المعاينة: يقف عند حافتها والقائمة تمر
        const lifted = (scroller?.scrollTop ?? scrollY) - startScroll;
        const dy = Math.max(moved(), ceiling() - boxes[from].top + lifted);
        item.style.transform = `translate3d(0, ${dy}px, 0) scale(1.02)`;
        const mid = boxes[from].top + boxes[from].height / 2 + dy;
        const next = boxes.reduce((n, b, i) => (i < from && mid < b.top + b.height / 2 ? Math.min(n, i) : i > from && mid > b.top + b.height / 2 ? Math.max(n, i) : n), from);
        if (next === to) return;
        to = next;
        items.forEach((n, i) => { if (i !== from) n.style.transform = i > from && i <= to ? `translate3d(0, ${-step}px, 0)` : i < from && i >= to ? `translate3d(0, ${step}px, 0)` : ''; });
      };
      // عند حافة القائمة تتحرك معه، فالصف الطويل لا يُحمل على دفعات
      const tick = () => {
        const box = (scroller ?? list).getBoundingClientRect();
        const top = Math.max(scroller ? box.top : view.node.getBoundingClientRect().bottom, 0), bottom = Math.min(box.bottom, innerHeight);
        const pull = lastY < top + 56 ? -8 : lastY > bottom - 56 ? 8 : 0;
        if (pull) { (scroller ?? window).scrollBy(0, pull); place(); }
        edge = requestAnimationFrame(tick);
      };
      edge = requestAnimationFrame(tick);
      const move = (ev) => { lastY = ev.clientY; place(); };
      const end = () => {
        cancelAnimationFrame(edge);
        handle.removeEventListener('pointermove', move);
        handle.removeEventListener('pointerup', end);
        handle.removeEventListener('pointercancel', end);
        const rest = to === from ? 0 : (to > from ? boxes[to].bottom - boxes[from].bottom : boxes[to].top - boxes[from].top);
        const drop = () => { list.classList.remove('is-sorting'); for (const n of items) { n.style.transform = ''; n.classList.remove('is-drag'); } if (to !== from) reorder(id, to); };
        const at = Math.max(moved(), ceiling() - boxes[from].top + (scroller?.scrollTop ?? scrollY) - startScroll);
        if (reduced()) return drop();
        run(item, [{ transform: `translate3d(0, ${at}px, 0) scale(1.02)` }, { transform: `translate3d(0, ${rest}px, 0)` }], { duration: DUR.small, easing: EASE.move, onDone: drop });
      };
      handle.addEventListener('pointermove', move);
      handle.addEventListener('pointerup', end);
      handle.addEventListener('pointercancel', end);
    });
    handle.addEventListener('keydown', (e) => {
      const by = { ArrowUp: -1, ArrowDown: 1 }[e.key];
      if (!by) return;
      e.preventDefault();
      reorder(id, shown().findIndex((r) => r.id === id) + by);
      list.querySelector(`.hs-item[data-id="${CSS.escape(id)}"] .hs-grip`)?.focus();
    });
  }

  const noteOf = (r) => (r.renamed ? r.title : r.addon ? `${r.note} · ${KIND[r.kind] ?? ''}` : r.note);
  function editor(r) {
    const box = el('div', 'hs-edit');
    const name = el('input', 'hs-name');
    name.value = r.renamed ? r.name : '';
    name.placeholder = r.title;
    name.maxLength = 40;
    name.dir = 'auto';
    name.enterKeyHint = 'done';
    name.setAttribute('aria-label', `اسم الصف: ${r.title}`);
    const keep = () => { const v = name.value.trim(); if (v !== (r.renamed ? r.name : '')) patch((l) => { const names = { ...l.names }; if (v) names[r.id] = v; else delete names[r.id]; return { names }; }, r.id); };
    name.onchange = keep;
    name.onkeydown = (e) => { if (e.key === 'Enter') name.blur(); };
    box.append(name);
    if (r.base) {
      const shapes = el('div', 'hs-shapes');
      shapes.setAttribute('role', 'radiogroup');
      shapes.setAttribute('aria-label', 'شكل الصف');
      for (const [id, label] of Object.entries(SHAPE_NAMES)) {
        const b = el('button', `hs-shape hs-shape--${id}${r.shape === id ? ' is-on' : ''}`);
        b.type = 'button';
        b.setAttribute('role', 'radio');
        b.setAttribute('aria-checked', String(r.shape === id));
        const art = el('span', 'hs-shape-art');
        art.append(...Array.from({ length: id === 'wide' ? 2 : 3 }, () => el('i')));
        b.append(art, el('span', null, label));
        b.onclick = () => { if (r.shape !== id) patch((l) => { const s = { ...l.shapes }; if (id === r.base) delete s[r.id]; else s[r.id] = id; return { shapes: s }; }, r.id); };
        shapes.append(b);
      }
      box.append(shapes);
    }
    const acts = el('div', 'hs-acts');
    if (r.hero) {
      const b = el('button', 'hs-act');
      b.type = 'button';
      b.innerHTML = glyph(r.isHero ? 'check' : 'image', { size: 18 });
      b.append(el('span', null, r.isHero ? 'البنر من هذا الصف' : 'خذ البنر من هذا الصف'));
      b.setAttribute('aria-pressed', String(r.isHero));
      b.onclick = () => patch(() => ({ hero: r.isHero ? null : r.id }), 'hero');
      acts.append(b);
    }
    const hide = el('button', 'hs-act');
    hide.type = 'button';
    hide.innerHTML = glyph('eyeOff', { size: 18 });
    hide.append(el('span', null, 'أخفِ الصف'));
    hide.onclick = () => show(r, false);
    acts.append(hide);
    box.append(acts);
    return box;
  }

  function item(r) {
    const li = el('div', `hs-item${expanded === r.id ? ' is-open' : ''}`);
    li.dataset.id = r.id;
    const line = el('div', 'hs-line');
    const grip = el('button', 'hs-grip');
    grip.type = 'button';
    grip.setAttribute('aria-label', `رتّب ${r.name}: اسحب، أو السهمان`);
    grip.append(el('i'));
    drag(grip, li, r.id);
    const main = el('button', 'hs-main');
    main.type = 'button';
    main.setAttribute('aria-expanded', String(expanded === r.id));
    const text = el('span', 'hs-text');
    const name = el('strong', null, r.name);
    name.dir = 'auto';
    text.append(name, el('small', null, noteOf(r)));
    main.append(text);
    const tags = [r.isHero ? 'البنر' : null, r.shape && r.shape !== r.base ? SHAPE_NAMES[r.shape] : null].filter(Boolean);
    if (tags.length) main.append(el('span', 'hs-tag', tags.join(' · ')));
    main.insertAdjacentHTML('beforeend', glyph('chevronDown', { cls: 'icon hs-chev', size: 18 }));
    main.onclick = () => { expanded = expanded === r.id ? null : r.id; view.live?.focus(r.id); paint(); if (expanded) list.querySelector('.is-open')?.scrollIntoView?.({ block: 'nearest', behavior: reduced() ? 'instant' : 'smooth' }); };
    line.append(grip, main);
    li.append(line);
    if (expanded === r.id) li.append(editor(r));
    return li;
  }

  /** ما ليس في الرئيسية الآن: صف أُخفي، أو كتالوج في إضافة لم يُختر. لمسة واحدة تضيفه. */
  function offer(r) {
    const b = el('button', 'hs-offer');
    b.type = 'button';
    const text = el('span', 'hs-text');
    const name = el('strong', null, r.name);
    name.dir = 'auto';
    text.append(name, el('small', null, noteOf(r)));
    const plus = el('span', 'hs-plus');
    plus.innerHTML = glyph('plus', { size: 20 });
    b.append(text, plus);
    b.setAttribute('aria-label', `أضف إلى الرئيسية: ${r.name}`);
    b.onclick = () => show(r, true);
    return b;
  }

  /** أين يعيش هذا الترتيب: من يريد الجوال غير الكمبيوتر، ومن يريده يتبعه. */
  function scopeChoice() {
    const now = ctx.scope.get();
    const box = el('section', 'hs-scope');
    box.append(el('h3', null, 'أين يسري ترتيبك؟'));
    const row = el('div', 'hs-scope-row');
    row.setAttribute('role', 'radiogroup');
    row.setAttribute('aria-label', 'أين يسري ترتيبك');
    for (const [id, title, note] of [['device', 'هذا الجهاز', 'لكل جهاز رئيسيته'], ['account', 'كل أجهزتي', 'يتبع حسابك']]) {
      const b = el('button', `hs-scope-opt${now === id ? ' is-on' : ''}`);
      b.type = 'button';
      b.setAttribute('role', 'radio');
      b.setAttribute('aria-checked', String(now === id));
      b.append(el('strong', null, title), el('small', null, note));
      b.onclick = () => {
        if (now === id) return;
        const out = ctx.scope.set(id);
        if (!out.ok) return ctx.toast('الجهاز رفض الحفظ، فما تغيّر شيء.');
        if (out.adopted) { ctx.toast('أُخذ ترتيب حسابك'); view.live?.update(state()); }
        paint();
      };
      row.append(b);
    }
    box.append(row);
    return box;
  }

  function paint() {
    const rows = all();
    const on = rows.filter((r) => !r.hidden);
    const off = rows.filter((r) => r.hidden && !r.quiet);
    const head = el('div', 'hs-head');
    head.append(el('h3', null, 'في رئيسيتك'));
    if (layoutChanged(readHomeLayout(section, account, storage))) {
      const b = el('button', 'hs-reset', 'الترتيب الأصلي');
      b.type = 'button';
      b.onclick = () => { expanded = null; commit(resetHomeLayout(section, account, storage), 'hero'); };
      head.append(b);
    }
    const nodes = [head, ...on.filter((r) => !r.quiet).map(item)];
    if (off.length) nodes.push(Object.assign(el('div', 'hs-head'), {}), ...off.map(offer));
    if (off.length) nodes[nodes.length - off.length - 1].append(el('h3', null, section === 'cinema' && off.some((r) => r.addon) ? 'أضف إلى رئيسيتك' : 'مخفي'));
    if (section === 'cinema' && !choices.length) nodes.push(el('p', 'hs-hint', 'ثبّت إضافة Stremio فيها كتالوجات أفلام أو مسلسلات، فتظهر كتالوجاتها هنا لتضيفها صفوفًا.'));
    if (section !== 'cinema') nodes.push(el('p', 'hs-hint', 'كتالوجات الإضافات (أفلام ومسلسلات) تُرتَّب في رئيسية السينما.'));
    if (ctx.scope) nodes.push(scopeChoice());
    list.replaceChildren(...nodes);
  }

  const tabs = sectionTabs({ el, current: section, onPick: (id) => { if (id === section) return; section = id; expanded = null; setOpenSection(id); view.live?.update(state()); setTimeout(() => view.live?.focus('hero'), DUR.page); paint(); fill(id); } });
  paint();
  if (wide) {
    const side = el('div', 'ls-side');
    side.append(tabs, list);
    root.append(side, view.node);
  } else {
    const pin = el('div', 'ls-pin');
    pin.append(tabs, view.node);
    root.append(pin, list);
  }
  body.append(root);
  view.start();
  fill(section);
  void (async () => {
    try {
      const runtime = await ctx.getRuntime();
      await runtime.ready;
      choices = catalogChoices(runtime.registry.list());
    } catch { return; /* بلا محرك إضافات (المتصفح): الصفوف المدمجة وحدها */ }
    if (!choices.length || !root.isConnected) return;
    view.live?.update(state());
    paint();
  })();
  return root;
}

/** إضافة جديدة فيها كتالوجات: تُعرض للاختيار فور تثبيتها، بلا أن يبحث عنها أحد. */
export function offerCatalogs({ el, glyph, openSheet, closeSheet, toast, account, choices, onChange, openStudio, storage = globalThis.localStorage }) {
  openSheet((body) => {
    const name = choices[0].addonName;
    body.append(el('h3', null, `${name} فيها ${choices.length === 1 ? 'كتالوج' : 'كتالوجات'}`), el('p', null, 'اختر ما تريده صفًا في رئيسية السينما. تغيّره متى شئت من «رئيسيتي».'));
    const picked = new Set();
    const box = el('div', 'hs-picks');
    for (const c of choices) {
      const b = el('button', 'hs-pick');
      b.type = 'button';
      b.setAttribute('aria-pressed', 'false');
      const text = el('span', 'hs-text');
      const t = el('strong', null, c.title);
      t.dir = 'auto';
      text.append(t, el('small', null, KIND[c.type]));
      const mark = el('span', 'hs-plus');
      mark.innerHTML = glyph('plus', { size: 20 });
      b.append(text, mark);
      b.onclick = () => {
        const on = !picked.has(c.key);
        if (on && readAddonRows(account, storage).length + picked.size >= MAX_ADDON_ROWS) return toast(`الحد ${MAX_ADDON_ROWS} صفًا من الإضافات.`);
        picked[on ? 'add' : 'delete'](c.key);
        b.setAttribute('aria-pressed', String(on));
        mark.innerHTML = glyph(on ? 'check' : 'plus', { size: 20 });
        go.disabled = !picked.size;
      };
      box.append(b);
    }
    const acts = el('div', 'sheet-actions');
    const later = el('button', 'btn btn-secondary', 'لاحقًا');
    later.type = 'button';
    later.onclick = closeSheet;
    const go = el('button', 'btn btn-primary', 'أضف إلى الرئيسية');
    go.type = 'button';
    go.disabled = true;
    go.onclick = () => {
      let ok = true;
      for (const key of picked) ok = setRowVisible('cinema', account, key, true, storage) && ok;
      closeSheet();
      if (!ok) return toast('الجهاز رفض الحفظ، فما تغيّر شيء.');
      onChange('cinema');
      setOpenSection('cinema');
      openStudio();
    };
    acts.append(later, go);
    body.append(box, acts);
  });
}
