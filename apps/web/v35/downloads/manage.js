// قسم من downloads.js: ⋮ الصفحة، والتحديد المتعدد، والإلغاء الجماعي.
import { STATES, sameWork } from '../../lib/downloads/model.js';
import { formatBytes } from '../../lib/downloads/units.js';
import { countLabel } from '../plural.js';
import { glyph } from '../icons.js';
import { isFailed, mixedCount, sizeOf } from './words.js';

/** `after`: بعد مضاف («إلغاء تحميلين»). */
const count = (n, after = false) => (n === 1 ? 'تحميل واحد' : n === 2 ? (after ? 'تحميلين' : 'تحميلان') : `${n} ${n <= 10 ? 'تحميلات' : 'تحميلًا'}`);

export function createDownloadsManage($ctx) {
  const { closeSheet, confirmDelete, consumed, deps, el, ltr, openSettings, openSheet, ready, render, sheetButton, storage, trail, view } = $ctx;
  // live: ctx

  /** العناصر المقصودة بالتحديد: الطابور عناصر، و«على الجهاز» كل الجاهز من الأعمال المحددة. */
  function selectedItems() {
    if (!view.select || !$ctx.ctx) return [];
    const list = $ctx.ctx.manager.list();
    if (view.select.scope === 'queue') return list.filter((i) => view.select.ids.has(i.id) && i.state !== STATES.ready);
    return list.filter((i) => i.state === STATES.ready && [...view.select.ids].some((ref) => sameWork(i.work.ref, ref)));
  }

  function select(scope, ids) {
    view.select = { scope, ids: new Set(ids) };
    render();
  }
  const endSelect = () => { view.select = null; render(); };

  function confirmCancelMany(items, after) {
    openSheet((body) => {
      body.classList.add('dl-confirm');
      body.append(el('h3', null, `إلغاء ${count(items.length, true)}`));
      const p = el('p', 'dl-confirm-text', 'يُحذف ما وصل منها وتخرج من الطابور. للإبقاء عليها استعمل «أوقف مؤقتًا».');
      const row = el('div', 'sheet-actions');
      const keep = el('button', 'btn btn-secondary', 'تراجع');
      keep.type = 'button';
      keep.onclick = () => closeSheet();
      const go = el('button', 'btn btn-danger', 'ألغِها');
      go.type = 'button';
      go.onclick = async () => {
        go.disabled = true;
        const n = await $ctx.ctx.manager.cancelMany(items.map((i) => i.id));
        closeSheet();
        after?.();
        deps.toast(n === 1 ? 'أُلغي التحميل' : `أُلغي ${count(n)}`);
      };
      row.append(keep, go);
      body.append(p, row);
    });
  }

  /** ⋮ الصفحة: ما يُفعل بالتبويب المفتوح وحده، ولا بند لا عمل له الآن. */
  async function openManage() {
    const { manager } = await ready();
    const items = manager.list(), queue = view.tab === 'queue', waiting = queue ? items.filter((i) => i.state !== STATES.ready) : [], device = queue ? [] : items.filter((i) => i.state === STATES.ready && (view.filter === 'all' || i.section === view.filter));
    const failed = waiting.filter(isFailed), paused = waiting.filter((i) => i.state === STATES.paused), running = waiting.filter((i) => !isFailed(i) && i.state !== STATES.paused), done = device.filter(consumed);
    openSheet((body) => {
      body.classList.add('dl-sheet');
      body.append(el('h3', null, queue ? 'جاري التحميل' : 'على الجهاز'));
      const add = (when, icon, label, run, danger, size) => {
        if (!when) return;
        const b = sheetButton(icon, label, () => { closeSheet(); void run(); }, danger);
        if (size) b.append(trail(ltr(el, size)));
        body.append(b);
      };
      add(running.length, 'pause', 'أوقف الكل مؤقتًا', () => manager.pauseAll());
      add(paused.length, 'play', 'استأنف الكل', () => manager.resumeAll());
      add(failed.length, 'refresh', `أعد ما فشل (${failed.length})`, () => { const n = manager.retryFailed(); if (n) deps.toast(`عاد ${count(n)} إلى الطابور`); });
      add(waiting.length, 'check', 'حدّد أكثر من عمل', () => select('queue', []));
      add(device.length, 'check', 'حدّد أكثر من عمل', () => select('device', []));
      add(true, 'chart', 'إدارة المساحة', () => storage.open());
      add(true, 'sliders', 'إعدادات التحميل', () => openSettings());
      add(done.length, 'trash', `احذف ما شاهدته وقرأته (${mixedCount(done)})`, () => confirmDelete(done, { title: 'حذف ما شاهدته وقرأته من الجهاز' }), true, formatBytes(done.reduce((n, i) => n + sizeOf(i), 0)));
      add(waiting.length, 'trash', `ألغِ كل ما لم يكتمل (${waiting.length})`, () => confirmCancelMany(waiting), true);
    });
  }

  function sortWorks(works) {
    const list = [...works];
    if (view.sort === 'size') return list.sort((a, b) => b.bytes - a.bytes);
    if (view.sort === 'name') return list.sort((a, b) => String(a.work.title ?? '').localeCompare(String(b.work.title ?? ''), 'ar'));
    return list;
  }

  /** شريط التحديد: العدد، والكل، والأوامر على المحدد. عقدة واحدة تُحدَّث، فلا تقفز تحت الإصبع. */
  function selectBar() {
    const bar = el('div', 'dl-selectbar'), head = el('div', 'dl-selectbar-head'), actions = el('div', 'dl-selectbar-actions');
    bar.setAttribute('role', 'toolbar');
    bar.setAttribute('aria-label', 'أوامر المحدد');
    const close = el('button', 'icon-btn'), label = el('b'), all = el('button', 'text-btn');
    close.type = all.type = 'button';
    close.setAttribute('aria-label', 'أنهِ التحديد');
    close.innerHTML = glyph('close', { size: 20 });
    close.onclick = endSelect;
    label.setAttribute('aria-live', 'polite');
    head.append(close, label, all);
    bar.append(head, actions);
    const buttons = [];
    const act = (icon, text, run, danger = false) => {
      const b = el('button', `btn ${danger ? 'btn-danger' : 'btn-secondary'} dl-select-act`);
      b.type = 'button';
      b.innerHTML = glyph(icon, { size: 16 });
      b.append(el('span', null, text));
      b.onclick = () => run(selectedItems());
      buttons.push(b);
    };
    const { scope } = view.select;
    if (scope === 'queue') {
      act('play', 'استأنف', (list) => { for (const i of list) $ctx.ctx.manager.resume(i.id); endSelect(); });
      act('pause', 'أوقف', (list) => { for (const i of list) $ctx.ctx.manager.pause(i.id); endSelect(); });
      act('upload', 'قدّم', (list) => { $ctx.ctx.manager.prioritize(list.map((i) => i.id)); deps.toast('أصبح أول الطابور'); endSelect(); });
      act('trash', 'ألغِ', (list) => confirmCancelMany(list, endSelect), true);
    } else act('trash', 'احذف من الجهاز', (list) => confirmDelete(list, { title: 'حذف المحدد من الجهاز', after: endSelect }), true);
    actions.append(...buttons);
    return { node: bar, scope, patch(pool) {
      const { ids } = view.select, chosen = selectedItems(), full = pool.length > 0 && ids.size >= pool.length;
      label.textContent = !ids.size ? 'المس ما تريد' : scope === 'queue' ? count(chosen.length) : [countLabel(ids.size, 'work'), mixedCount(chosen)].join(' · ');
      all.textContent = full ? 'ألغِ التحديد' : 'حدّد الكل';
      all.onclick = () => { view.select.ids = full ? new Set() : new Set(pool); render(); };
      for (const b of buttons) b.disabled = !chosen.length;
    } };
  }

  return { confirmCancelMany, openManage, select, selectBar, selectedItems, sortWorks };
}
