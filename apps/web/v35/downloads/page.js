// قسم من downloads.js: الصفحة. تبويبان لا يختلط ما فيهما: «جاري التحميل» بطاقات ما لم يكتمل، و«على الجهاز» شبكة ما اكتمل.
//
// العقد لا يُعاد بناؤها: لكل عمل عقدة واحدة تبقى ما بقي (keyed)، فلا تُطلب صورة مرتين ولا يومض غلاف حين يكتمل جاره. ما يدخل
// ويخرج موصول بـweave، والتقدّم وحده يكتب نص بطاقته وشريطها. والتبويبان يبقيان مبنيين: التبديل بينهما لا يبني ولا يطلب.
import { arriving, weaveSeen } from '../arrival.js';
import { STATES, onDeviceWorks } from '../../lib/downloads/model.js';
import { formatBytes, formatSpeed } from '../../lib/downloads/units.js';
import { countLabel } from '../plural.js';
import { glyph } from '../icons.js';
import { DUR, cancel, run } from '../motion-system.js';
import { isFailed, spaceFacts } from './words.js';

const TABS = [['queue', 'جاري التحميل'], ['device', 'على الجهاز']];
const SECTIONS = ['all', 'anime', 'manga', 'cinema'];
const SORT = { recent: 'الأحدث', size: 'الأكبر', name: 'الاسم' };
/** أغلفة الجهاز تُبنى دفعات قبل أن يصل إليها التمرير: مكتبة من مئات لا تُبنى كلها لتُرى منها شاشة. */
const FIRST = 18, STEP = 6;

export function createDownloadsPage($ctx) {
  const { SECTION_LABEL, deps, el, empty, jobCard, line, ltr, openManage, paintEntry, q, selectBar, sortWorks, storage, storageFree, view, workCard, sameRef } = $ctx;
  // live: ctx, board

  let ui = null; // هيكل الصفحة، يُبنى مرة
  let free = null; // بايتات متاحة، كما قالها الجهاز آخر مرة
  let bar = null; // شريط التحديد القائم
  let shown = FIRST, eye = null; // ما بُني من أغلفة الجهاز، ومن يطلب المزيد

  function subscribe() {
    if (view.off || !$ctx.ctx) return;
    view.off = $ctx.ctx.manager.subscribe((e) => {
      // خطوة داخل بطاقته (بدأ، يتأكد من الملف، توقف) تكتب بطاقتها وحدها. القراءة كلها لما يدخل أو يخرج أو يفشل
      if (e.id) view.dirty.add(e.id);
      if (e.type !== 'progress' && !(e.type === 'change' && inside(e.item))) view.listDirty = true;
      schedule();
    });
    askSpace();
  }
  const inside = (item) => Boolean(item) && item.state !== STATES.ready && !isFailed(item) && Boolean(ui?.data.cards.some((c) => c.state === 'now' && c.items.includes(item) && c.items.some((i) => i.state !== STATES.paused)));

  function schedule() {
    if (view.frame) return;
    view.frame = requestAnimationFrame(() => {
      view.frame = 0;
      if (view.listDirty) paintEntry();
      if (deps.currentPage?.() !== 'downloads') return;
      if (view.listDirty) return render();
      // العناصر هي نفسها التي يحدّثها المدير: بطاقتها وحدها تُكتب، بلا قراءة الطابور من جديد
      for (const card of ui?.data.cards ?? []) if (card.items.some((i) => view.dirty.has(i.id))) ui.queue.nodes.get(card.key)?.patch(card);
      view.dirty.clear();
      paintSum();
    });
  }

  let asked = 0;
  function askSpace() {
    if (Date.now() - asked < 5000) return;
    asked = Date.now();
    void $ctx.ready().then(storageFree).then((n) => { if (n == null || n === free) return; free = n; if (ui && deps.currentPage?.() === 'downloads') paintSpace(); });
  }

  // ───── قائمة بمفاتيح ─────
  /** `make(item)` ترجع { node, patch }. الباقي يبقى بعقدته، والخارج يُحذف، والترتيب يُصحَّح بأقل نقل. */
  const keyed = (host, make) => ({ host, make, nodes: new Map() });
  function fill(list, items, keyOf) {
    const keep = new Set(items.map(keyOf));
    for (const [k, entry] of list.nodes) if (!keep.has(k)) { entry.node.remove(); list.nodes.delete(k); }
    items.forEach((item, i) => {
      const k = keyOf(item);
      let entry = list.nodes.get(k);
      if (!entry) list.nodes.set(k, entry = list.make(item));
      entry.patch(item);
      if (list.host.children[i] !== entry.node) list.host.insertBefore(entry.node, list.host.children[i] ?? null);
    });
  }
  /** يبني الدفعة التالية من أغلفة الجهاز. يُعاد رصد الذيل: بقي قريبًا بعدها على شاشة عريضة فيطلب غيرها. */
  function grow() {
    fill(ui.grid, ui.works.slice(0, shown), (w) => sameRef(w.ref));
    const { tail } = ui;
    tail.hidden = shown >= ui.works.length;
    eye.unobserve(tail);
    if (!tail.hidden) eye.observe(tail);
    if (view.select) markPicks();
  }

  // ───── الهيكل ─────
  function build(host) {
    const box = (cls, tag = 'div') => el(tag, cls);
    const push = (cls) => { const b = el('button', cls); b.type = 'button'; return b; };
    const tabs = box('segmented library-tabs dl-tabs');
    tabs.setAttribute('role', 'tablist');
    tabs.setAttribute('aria-label', 'التحميلات');
    tabs.dataset.tabMotion = 'self';

    // المساحة بنظرة. في «على الجهاز» دائمًا، وفي «جاري التحميل» حين تضيق وحدها
    const space = push('dl-space'), spaceText = el('span', 'dl-space-text'), spaceBar = el('span', 'dl-bar'), spaceFill = el('i'), spaceGo = el('span', 'dl-space-go');
    spaceBar.append(spaceFill);
    space.append(spaceText, spaceBar, spaceGo);
    space.onclick = () => void storage.open();

    const queuePane = box('dl-pane', 'section'), sumRow = box('dl-sum-row'), sum = el('p', 'dl-sum'), all = push('text-btn'), list = box('dl-list');
    sumRow.append(sum, all);
    queuePane.append(sumRow, list);

    const devicePane = box('dl-pane', 'section'), tools = box('dl-tools'), chips = box('dl-filters'), sort = el('select', 'select dl-sort'), grid = box('grid dl-grid'), tail = box('dl-tail');
    sort.setAttribute('aria-label', 'الترتيب');
    for (const [k, l] of Object.entries(SORT)) { const o = el('option', null, l); o.value = k; o.selected = view.sort === k; sort.append(o); }
    sort.onchange = () => { view.sort = sort.value; render(); };
    tail.setAttribute('aria-hidden', 'true');
    tools.append(chips, sort);
    devicePane.append(tools, grid, tail);
    eye?.disconnect();
    eye = new IntersectionObserver((seen) => { if (seen.some((x) => x.isIntersecting) && ui && shown < ui.works.length) { shown += STEP; grow(); } }, { rootMargin: '1200px 0px' });

    const none = { queue: box('dl-none'), device: box('dl-none') }, note = el('p', 'dl-note', 'هنا تُحمَّل فصول المانجا وحدها. الحلقات والأفلام في تطبيق Android وويندوز.');
    queuePane.append(none.queue);
    devicePane.append(none.device);
    devicePane.hidden = true;
    host.replaceChildren(tabs, space, queuePane, devicePane, note);
    return { host, tabs, space, spaceText, spaceFill, spaceGo, queuePane, devicePane, sumRow, sum, all, tools, sort, tail, none, note, works: [],
      tab: keyed(tabs, tabOf), queue: keyed(list, jobCard), chip: keyed(chips, chipOf), grid: keyed(grid, workCard) };
  }

  function tabOf({ id, label }) {
    const b = el('button', 'library-tab', label), n = el('b');
    b.type = 'button';
    b.setAttribute('role', 'tab');
    b.append(n);
    b.onclick = () => go(id);
    return { node: b, patch({ count }) { b.classList.toggle('active', view.tab === id); b.setAttribute('aria-selected', String(view.tab === id)); const c = count ? String(count) : ''; if (n.textContent !== c) n.textContent = c; } };
  }
  function chipOf(id) {
    const b = el('button', 'dl-chip', SECTION_LABEL[id]);
    b.type = 'button';
    b.onclick = () => { if (view.filter === id) return; view.filter = id; shown = FIRST; view.select = null; render(); };
    return { node: b, patch() { b.classList.toggle('is-on', view.filter === id); b.setAttribute('aria-pressed', String(view.filter === id)); } };
  }

  /** تبويب آخر: كل واحد يحفظ موضع تمريره، ومحتواه مبني فيُعرض كما تُرك. */
  function go(id) {
    if (view.tab === id) return;
    view.scroll[view.tab] = globalThis.scrollY ?? 0;
    view.tab = id;
    view.select = null;
    render();
    globalThis.scrollTo?.({ top: view.scroll[id] ?? 0, behavior: 'instant' });
  }

  /** ⋮ في ترويسة الصفحة، مكان أفعال كل الصفحات الفرعية. */
  function installMenu() {
    const end = q('downloads')?.querySelector('.page-top-left');
    if (!end || end.childElementCount) return;
    const more = el('button', 'icon-btn dl-page-more');
    more.type = 'button';
    more.setAttribute('aria-label', 'إدارة التحميلات');
    more.innerHTML = glyph('more', { size: 22 });
    more.onclick = () => void openManage();
    end.append(more);
  }

  // ───── ما تقوله الصفحة ─────
  function read() {
    const all = $ctx.ctx.manager.list(), ready = all.filter((i) => i.state === STATES.ready), sections = SECTIONS.filter((s) => s === 'all' || ready.some((i) => i.section === s));
    if (!sections.includes(view.filter)) view.filter = 'all';
    // ما بدأ أمامك يبقى في مكانه حين توقفه: كان يقفز من تحت إصبعك إلى آخر القائمة
    let cards = $ctx.board(all);
    const fresh = cards.filter((c) => c.state === 'now' && !view.held.has(c.key));
    if (fresh.length) { for (const c of fresh) view.held.add(c.key); cards = $ctx.board(all); }
    return { all, cards, sections: sections.length > 2 ? sections : [], works: onDeviceWorks(ready, { section: view.filter }), count: view.filter === 'all' ? null : onDeviceWorks(ready).length };
  }

  function paintSum() {
    const { cards } = ui.data, rate = cards.reduce((n, c) => n + c.items.reduce((m, i) => m + (i.state === STATES.downloading ? Number(i.speed) || 0 : 0), 0), 0);
    const moving = cards.some((c) => c.state !== 'failed' && c.items.some((i) => i.state !== STATES.paused)), still = cards.some((c) => c.items.some((i) => i.state === STATES.paused));
    ui.sumRow.hidden = cards.length < 2;
    const says = rate > 0 ? `السرعة ${formatSpeed(rate)}` : moving ? 'في الانتظار' : 'كلها متوقفة';
    if (ui.sum.textContent !== says) ui.sum.replaceChildren(...(rate > 0 ? ['السرعة ', ltr(el, formatSpeed(rate))] : [says]));
    const label = moving ? 'أوقف الكل' : 'استأنف الكل';
    ui.all.hidden = !moving && !still;
    if (ui.all.textContent !== label) ui.all.textContent = label;
    ui.all.onclick = () => (moving ? $ctx.ctx.manager.pauseAll() : $ctx.ctx.manager.resumeAll());
  }

  function paintSpace() {
    const s = spaceFacts(ui.data.all, free);
    ui.space.hidden = view.tab === 'device' ? !ui.data.all.some((i) => i.state === STATES.ready) && !s.low : !s.low;
    ui.space.classList.toggle('is-low', s.low);
    ui.spaceGo.textContent = s.low ? 'حرّر مساحة' : 'إدارة المساحة';
    ui.spaceFill.style.transform = `scaleX(${s.ratio ?? 0})`;
    ui.spaceFill.parentElement.hidden = s.ratio == null;
    const fact = (word, bytes) => { const f = el('span', null, `${word} `); f.append(ltr(el, formatBytes(bytes))); return f; };
    ui.spaceText.replaceChildren(line(null,
      s.low ? el('b', null, s.need > s.free ? 'المساحة لا تكفي ما تحمّله' : 'المساحة تكاد تمتلئ') : s.used > 0 ? fact('التحميلات', s.used) : null,
      s.free == null ? null : fact('متاح', s.free)));
  }

  function render() {
    const host = q('downloadsBody');
    if (!host || !$ctx.ctx) return;
    installMenu();
    const first = !ui || ui.host !== host || !host.contains(ui.tabs);
    if (first) ui = build(host);
    view.listDirty = false;
    view.dirty.clear();
    const data = ui.data = read(), { cards } = data, onQueue = view.tab === 'queue';
    ui.works = sortWorks(data.works);
    if (view.select && !(view.select.scope === 'queue' ? cards.length : ui.works.length)) view.select = null;
    const change = () => {
      fill(ui.tab, TABS.map(([id, label]) => ({ id, label, count: id === 'queue' ? cards.length : data.count ?? data.works.length })), (t) => t.id);
      fill(ui.queue, cards, (c) => c.key);
      ui.queue.host.dataset.n = String(Math.min(3, cards.length));
      fill(ui.chip, data.sections, (s) => s);
      grow();
      put(onQueue ? ui.queuePane : ui.devicePane, onQueue ? ui.devicePane : ui.queuePane);
      ui.sort.hidden = ui.works.length < 3;
      ui.tools.hidden = !data.sections.length && ui.sort.hidden;
      ui.note.hidden = Boolean($ctx.ctx.caps.video);
      const bare = { queue: !cards.length, device: !data.works.length };
      for (const id of ['queue', 'device']) {
        ui.none[id].hidden = !bare[id];
        // يُبنى حين يُرى أول مرة، ويُرمى حين يمتلئ التبويب
        if (!bare[id]) ui.none[id].replaceChildren(); else if (view.tab === id && !ui.none[id].childElementCount) ui.none[id].append(empty(id, (deps.suggest?.() ?? []).slice(0, 12)));
      }
      paintSum();
      paintSpace();
      paintSelect(data);
    };
    // أول رسم يدخل مع صفحته. وما بعده موصول إن دخل شيء أو خرج، وبلا قياس إن لم يتبدّل إلا نص
    const says = JSON.stringify([view.tab, onQueue ? cards.map((c) => c.key) : ui.works.slice(0, shown).map((w) => w.ref), data.sections.length, view.select?.scope, view.filter]);
    const moved = !first && says !== ui.says && ui.pane === view.tab;
    ui.pane = view.tab;
    ui.says = says;
    if (moved) weaveSeen(host, change); else change();
  }

  /**
   * تبويب مكان الآخر: القديم يخفت من موضعه والجديد يظهر معه، فلا إطار أسود بينهما. التبويبان مبنيان ويبقيان: التبديل لا يبني بطاقة
   * ولا يطلب صورة. (الوصل المشترك يفكّ ما خرج ليرسمه وهو يخفت، وهو لما لا يعود.)
   */
  function put(pane, other) {
    if (!pane.hidden && other.hidden) return;
    // صفحة تدخل: التبويب الصحيح معها من أول إطار. كان تبديله يتحرك داخلها وهي تتحرك (رحلة المحاكي «حركة واحدة»، 31 ديسمبر 2026)
    const sheet = pane.closest?.('.page'), coming = Boolean(sheet) && (!sheet.classList.contains('active') || arriving(sheet));
    const top = other.offsetTop, seen = !coming && !other.hidden && other.offsetHeight > 0;
    pane.hidden = false;
    pane.classList.remove('is-leaving');
    cancel(pane);
    if (!seen) { other.hidden = true; return; }
    other.style.top = `${top}px`;
    other.classList.add('is-leaving');
    const done = () => { if (!other.classList.contains('is-leaving')) return; other.classList.remove('is-leaving'); other.style.top = ''; other.hidden = true; };
    if (!run(other, [{ opacity: 1 }, { opacity: 0 }], { duration: DUR.small, fill: 'none', onDone: done })) done();
    run(pane, [{ opacity: 0 }, { opacity: 1 }], { duration: DUR.small, fill: 'none' });
  }

  function paintSelect({ cards }) {
    const now = view.select;
    if (bar && (!now || bar.scope !== now.scope || !ui.host.contains(bar.node))) { bar.node.remove(); bar = null; }
    ui.host.dataset.select = now?.scope ?? '';
    if (now) {
      if (!bar) { bar = selectBar(); ui.host.append(bar.node); }
      bar.patch(now.scope === 'queue' ? cards.flatMap((c) => c.items.map((i) => i.id)) : ui.works.map((w) => w.ref));
    }
    markPicks();
  }
  function markPicks() {
    const now = view.select;
    for (const list of [ui.queue, ui.grid]) for (const { node } of list.nodes.values()) {
      const pick = view.picks.get(node), mine = now && pick.scope === now.scope, on = Boolean(mine) && pick.ids().every((id) => now.ids.has(id));
      if (node.classList.contains('is-selected') !== on) node.classList.toggle('is-selected', on);
      if (mine) node.setAttribute('aria-pressed', String(on)); else if (node.hasAttribute('aria-pressed')) node.removeAttribute('aria-pressed');
    }
  }

  const forget = () => { eye?.disconnect(); ui = bar = eye = null; };
  return { forget, render, subscribe };
}
