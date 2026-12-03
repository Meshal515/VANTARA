// Extracted from downloads.js (createDownloadsUI) by tools/agent/module-split.mjs factory.
// Closure inputs: stable = destructured once; live = read through $ctx getters so reassignments stay visible.
import { STATES } from '../../lib/downloads/model.js';

export function createDownloadsPage($ctx) {
  const { SECTION_LABEL, deps, deviceView, el, paintEntry, paintSummary, q, queueView, selectBar, updateRow, view } = $ctx;
  // live: ctx

  function subscribe() {
    if (view.off || !$ctx.ctx) return;
    view.off = $ctx.ctx.manager.subscribe((e) => {
      if (e.type === 'progress' || e.type === 'change') {
        view.dirty.add(e.id);
        if (e.type === 'change') view.listDirty = view.listDirty || e.item?.state === STATES.ready || !view.rows.has(e.id);
      } else view.listDirty = true;
      schedule();
    });
  }

  // ‹2› stateful statements in between stay in downloads.js
  function schedule() {
    if (view.frame) return;
    view.frame = requestAnimationFrame(() => {
      view.frame = 0;
      paintEntry();
      if (deps.currentPage?.() !== 'downloads') return;
      if (view.listDirty) {
        view.listDirty = false;
        view.dirty.clear();
        return render({ keepScroll: true });
      }
      for (const id of view.dirty) updateRow(id);
      view.dirty.clear();
      paintSummary();
    });
  }

  function host() {
    return q('downloadsBody');
  }

  function render({ keepScroll = false } = {}) {
    const box = host();
    if (!box || !$ctx.ctx) return;
    const page = q('downloads');
    if (!keepScroll && page) view.scroll[view.tab === 'queue' ? 'device' : 'queue'] = page.scrollTop;
    const items = $ctx.ctx.manager.list();
    const pending = items.filter((i) => i.state !== STATES.ready);
    const nodes = [tabs(pending.length), filters(items)];
    if (!$ctx.ctx.caps.video) nodes.push(note('على هذا الجهاز تُنزَّل فصول المانجا فقط. تنزيل الحلقات والأفلام في تطبيق Android وويندوز.'));
    if (view.select && view.select.scope !== view.tab) view.select = null;
    if (view.select) nodes.push(selectBar(items));
    if (view.tab === 'queue') nodes.push(queueView(pending));
    else nodes.push(deviceView(items));
    box.replaceChildren(...nodes);
    // الشريط يُبنى فارغًا: يُملأ الآن لا عند أول تقدّم (كان زر «إيقاف الكل» يظهر بيضويًا فارغًا)
    paintSummary();
    if (page && !keepScroll) page.scrollTop = view.scroll[view.tab] ?? 0;
  }

  function note(text) {
    const p = el('p', 'dl-note', text);
    return p;
  }

  function tabs(pendingCount) {
    const bar = el('div', 'segmented library-tabs dl-tabs');
    bar.setAttribute('role', 'tablist');
    for (const [k, label, n] of [['queue', 'جاري التحميل', pendingCount], ['device', 'على الجهاز', 0]]) {
      const b = el('button', `library-tab${view.tab === k ? ' active' : ''}`, label);
      b.type = 'button';
      b.setAttribute('role', 'tab');
      b.setAttribute('aria-selected', String(view.tab === k));
      if (n) b.append(el('b', null, String(n)));
      b.onclick = () => {
        if (view.tab === k) return;
        const page = q('downloads');
        if (page) view.scroll[view.tab] = page.scrollTop;
        view.tab = k;
        view.select = null;
        render({ keepScroll: true });
        if (page) page.scrollTop = view.scroll[k] ?? 0;
      };
      bar.append(b);
    }
    return bar;
  }

  /** فلاتر الأقسام: الموجود فعلًا في التنزيلات وما يدعمه الجهاز، لا خيارات وهمية. */
  function filters(items) {
    const present = new Set(items.map((i) => i.section));
    const supported = $ctx.ctx.caps.video ? ['anime', 'manga', 'cinema'] : ['manga'];
    const list = ['all', ...supported.filter((s) => present.has(s))];
    const wrap = el('div', 'dl-filters');
    if (list.length <= 2) return wrap;
    for (const k of list) {
      const b = el('button', `dl-chip${view.filter === k ? ' is-on' : ''}`, SECTION_LABEL[k]);
      b.type = 'button';
      b.setAttribute('aria-pressed', String(view.filter === k));
      b.onclick = () => {
        view.filter = k;
        render({ keepScroll: true });
      };
      wrap.append(b);
    }
    return wrap;
  }

  return { render, subscribe };
}
