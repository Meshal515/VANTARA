// Extracted from downloads.js (createDownloadsUI) by tools/agent/module-split.mjs factory.
// Closure inputs: stable = destructured once; live = read through $ctx getters so reassignments stay visible.
import { STATES, sameWork } from '../../lib/downloads/model.js';
import { formatBytes } from '../../lib/downloads/units.js';

export function createDownloadsManage($ctx) {
  const { SECTION_LABEL, closeSheet, confirmDelete, consumed, el, ltr, openSettings, openSheet, ready, render, sheetButton, storage, storageFree, toast, view, visible } = $ctx;
  // live: ctx

  /** العناصر المقصودة بالتحديد: الطابور عناصر، و«على الجهاز» كل الجاهز من الأعمال المحددة. */
  function selectedItems() {
    if (!view.select || !$ctx.ctx) return [];
    const list = $ctx.ctx.manager.list();
    if (view.select.scope === 'queue') return list.filter((i) => view.select.ids.has(i.id) && i.state !== STATES.ready);
    return list.filter((i) => i.state === STATES.ready && [...view.select.ids].some((ref) => sameWork(i.work.ref, ref)));
  }

  // ‹2› stateful statements in between stay in downloads.js
  function confirmCancelMany(items, after) {
    openSheet((body) => {
      body.classList.add('dl-confirm');
      body.append(el('h3', null, `إلغاء ${items.length === 1 ? 'تنزيل واحد' : `${items.length} تنزيلات`}`));
      const p = el('p', 'dl-confirm-text', 'يُحذف ما نُزّل منها حتى الآن وتخرج من الطابور. للإبقاء عليها استعمل «إيقاف».');
      const row = el('div', 'dl-confirm-actions');
      const keep = el('button', 'btn', 'تراجع');
      keep.type = 'button';
      keep.onclick = () => closeSheet();
      const go = el('button', 'btn btn-danger', 'إلغاء التنزيلات');
      go.type = 'button';
      go.onclick = async () => {
        go.disabled = true;
        const n = await $ctx.ctx.manager.cancelMany(items.map((i) => i.id));
        closeSheet();
        after?.();
        toast(n === 1 ? 'أُلغي التنزيل' : `أُلغيت ${n} تنزيلات`);
      };
      row.append(keep, go);
      body.append(p, row);
    });
  }

  // ‹3› stateful statements in between stay in downloads.js
  /** ⋯ في «على الجهاز»: المساحة حسب القسم، والتحديد، وحذف المقروء/المشاهد كله. */
  async function openDeviceManage() {
    const c = await ready();
    const ready_ = c.manager.list().filter((i) => i.state === STATES.ready && visible(i));
    const done = ready_.filter(consumed);
    const doneBytes = done.reduce((n, i) => n + (Number(i.storage?.bytes ?? i.bytes) || 0), 0);
    const bySection = new Map();
    for (const i of ready_) bySection.set(i.section, (bySection.get(i.section) ?? 0) + (Number(i.storage?.bytes ?? i.bytes) || 0));
    openSheet((body) => {
      body.classList.add('dl-manage');
      body.append(el('h3', null, 'ما على الجهاز'));
      const usage = el('div', 'dl-usage');
      for (const [sec, bytes] of [...bySection].sort((a, b) => b[1] - a[1])) {
        const line = el('p', 'dl-usage-row');
        line.append(el('span', null, SECTION_LABEL[sec] ?? sec), ltr(el, formatBytes(bytes) ?? '0 B'));
        usage.append(line);
      }
      const free = el('p', 'dl-usage-row dl-usage-free');
      usage.append(free);
      void storageFree(c).then((f) => { if (f != null && f >= 0) free.append(el('span', null, 'متاح على الجهاز'), ltr(el, formatBytes(f))); });
      body.append(usage);
      body.append(sheetButton('chart', 'إدارة المساحة (الكاش والبقايا وكل ما يأخذه التطبيق)', () => { closeSheet(); void storage.open(); }));
      body.append(sheetButton('check', 'تحديد…', () => { closeSheet(); view.select = { scope: 'device', ids: new Set() }; render({ keepScroll: true }); }));
      if (done.length) {
        const b = sheetButton('trash', `حذف كل المقروء والمشاهَد (${done.length})`, () => { closeSheet(); confirmDelete(done, { title: 'حذف المقروء والمشاهَد من الجهاز' }); }, true);
        const size = formatBytes(doneBytes);
        if (size) b.append(ltr(el, size, 'trail dl-size'));
        body.append(b);
      }
      body.append(sheetButton('sliders', 'إعدادات التحميل', () => { closeSheet(); void openSettings(); }));
    });
  }

  function sortWorks(works) {
    const list = [...works];
    if (view.sort === 'size') return list.sort((a, b) => b.bytes - a.bytes);
    if (view.sort === 'name') return list.sort((a, b) => String(a.work.title ?? '').localeCompare(String(b.work.title ?? ''), 'ar'));
    return list;
  }

  const storageView = () => storage;

  // ‹4› stateful statements in between stay in downloads.js
  function toggleRow(title, hint, on, change) {
    const row = el('label', 'dl-setting dl-toggle');
    const head = el('div', 'dl-setting-head');
    head.append(el('b', null, title), el('span', null, hint));
    const input = el('input');
    input.type = 'checkbox';
    input.checked = on;
    input.setAttribute('role', 'switch');
    input.onchange = () => change(input.checked);
    const knob = el('span', 'dl-switch');
    row.append(head, input, knob);
    return row;
  }

  async function storageLine(c, native) {
    const used = c.manager.list().filter((i) => i.state === STATES.ready).reduce((s, i) => s + (Number(i.storage?.bytes ?? i.bytes) || 0), 0);
    let free = null;
    let where = c.caps.video ? null : 'مخزن التطبيق على هذا الجهاز';
    try {
      if (native?.capabilities) {
        const cap = await native.capabilities();
        free = cap.freeBytes;
        where = cap.location ?? where;
      } else if (navigator.storage?.estimate) {
        const est = await navigator.storage.estimate();
        free = est.quota && est.usage != null ? est.quota - est.usage : null;
      }
    } catch {
      /* المساحة معلومة إضافية */
    }
    const out = [el('b', null, 'التخزين')];
    const line = el('span');
    line.append(el('span', null, 'التنزيلات '), ltr(el, formatBytes(used) ?? '0 B'));
    if (free != null && free >= 0) line.append(el('span', null, ' · متاح '), ltr(el, formatBytes(free)));
    out.push(line);
    if (where) {
      const w = el('span', 'dl-where', where);
      w.dir = 'auto';
      out.push(w);
    }
    if (c.store.kind === 'indexeddb' && !c.store.persistent && !c.caps.video) out.push(el('span', 'dl-where', 'المتصفح لم يمنح تخزينًا دائمًا؛ قد يُخليه عند ضيق المساحة.'));
    return out;
  }

  return { confirmCancelMany, openDeviceManage, selectedItems, sortWorks, storageLine, storageView, toggleRow };
}
