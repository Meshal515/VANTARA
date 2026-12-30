/**
 * «التحميلات»: مكتبة ما احتفظت به على جهازك، وطابور ما يُنزَّل الآن.
 *
 * منطقتان: «جاري التحميل» (صفوف أفقية بالتقدّم والسرعة والتحكم) و«على الجهاز» (شبكة أغلفة
 * الأعمال نفسها من مكتبتي، عمل واحد لكل بطاقة بعدد ما حُفظ منه). لا اسم «المكتملة»: ستة فصول
 * من 150 ليست عملًا مكتملًا.
 *
 * الأداء: تحديث السرعة يلمس نص الصف وشريطه وحدهما (transform: scaleX)، لا يعيد بناء البطاقة
 * ولا القائمة. التحديثات تُجمع في إطار واحد. مغادرة الصفحة تُلغي الاشتراك ولا تمس التنزيلات.
 */

import { downloads } from '../lib/downloads/index.js';
import { ACTIVE_STATES, ERROR_LABEL, STATES, STATE_LABEL, countText, localCinemaSeasons, localWork, numberLabel, onDeviceWorks, queueSummary, setWorkGroup, unitLabel } from '../lib/downloads/model.js';
import { canonicalRefOf } from '../lib/manga-alias-store.js';
// مرجعا العمل الواحد بعد الدمج بطاقة واحدة في «على الجهاز» (DLX1)
setWorkGroup((ref) => (String(ref).startsWith('ext:') ? canonicalRefOf(ref) : ref));
import { PARALLEL_CHOICES } from '../lib/downloads/manager.js';
import { artUrl, withoutLocalUrls } from '../lib/downloads/art.js';
import { createLocalMangaEngine, localRows } from '../lib/downloads/local-reader.js';
import { isFiller } from './works.js';
import { createStorageView } from './storage-view.js';
import { formatBytes, formatSpeed, progressRatio } from '../lib/downloads/units.js';
import { glyph } from './icons.js';
import { parseRelease } from '../addons/release-info.js';
import { isTorrentRoute } from '../lib/route-family.js';
import { createDownloadsPage } from './downloads/page.js';
import { createDownloadsActive } from './downloads/active.js';
import { createDownloadsOnDevice } from './downloads/on-device.js';
import { createDownloadsWorkLink } from './downloads/work-link.js';
import { createDownloadsDelete } from './downloads/delete.js';
import { createDownloadsDetails } from './downloads/details.js';
import { createDownloadsManage } from './downloads/manage.js';

const SECTION_LABEL = { all: 'الكل', anime: 'أنمي', manga: 'مانجا', cinema: 'سينما' };
const SORTS = ['recent', 'size', 'name'];
/** ما يُنزَّل فعلًا الآن (لا المتوقف ولا المنتظر). */
const TRANSFERRING = new Set(['resolving', 'downloading', 'verifying']);
const SORT_LABEL = { recent: 'الأحدث', size: 'الأكبر حجمًا', name: 'الاسم' };

/** نص LTR معزول داخل سطر عربي: الأرقام والوحدات لا تنقلب. */
const ltr = (el, text, cls) => {
  const b = el('bdi', cls ?? null, text);
  b.dir = 'ltr';
  return b;
};

export function createDownloadsUI(deps) {
  const { q, el, toast, openSheet, closeSheet, showPage } = deps;
  const view = {
    tab: 'queue',
    filter: 'all',
    scroll: { queue: 0, device: 0 },
    rows: new Map(),
    off: null,
    frame: 0,
    dirty: new Set(),
    listDirty: false,
    work: null,
    /** وضع التحديد: { scope: 'queue'|'device', ids: Set } (الجهاز: مراجع أعمال) أو null. */
    select: null,
    /** ترتيب «على الجهاز»: recent | size | name. */
    sort: 'recent',
  };
  let ctx = null; // { manager, store, caps }

  const ready = () => (ctx ? Promise.resolve(ctx) : downloads().then((c) => (ctx = c)));

  // إدارة المساحة: كل ما يأخذه VANTARA بفئاته، وحذف انتقائي بعد أن ترى الاسم والحجم والأثر
  const storage = createStorageView({
    el, openSheet, closeSheet, toast,
    mangaBytes: async () => (await ready()).manager.list().filter((i) => i.kind === 'manga' && i.state === STATES.ready).reduce((n, i) => n + (Number(i.storage?.bytes ?? i.bytes) || 0), 0),
    openDownloads: () => { view.tab = 'device'; void open('device'); },
  });

  // ───────────── المدخل: زر «التحميلات» في مكتبتي ─────────────

  /**
   * أيقونة المدخل تنبض بالأحمر حين يُنزَّل شيء فعلًا الآن، وحده. المتوقف والمنتظر (Wi‑Fi، الاتصال، خانة) والفاشل
   * لا يُحسب: كانت تنبض و«كله متوقف مؤقتًا» (بلاغ المالك). يُقرأ من العناصر لا من ملخص يجمع المنتظر مع النشط.
   */
  function paintEntry() {
    const busy = Boolean(ctx?.manager.list().some((i) => TRANSFERRING.has(i.state)));
    for (const b of deps.root.querySelectorAll('[data-act="openDownloads"]')) b.classList.toggle('is-busy', busy);
  }

  // ───────────── الصفحة ─────────────

  async function open(tab) {
    const c = await ready();
    if (tab) view.tab = tab;
    else if (!c.manager.list().some((i) => i.state !== STATES.ready)) view.tab = 'device';
    showPage('downloads');
    subscribe();
    render();
  }

  // Moved to downloads/page.js (7 declarations; 3 stateful statements stay here in order). Created lazily.
  var downloadsPageSection$;
  function downloadsPageSection() {
    return (downloadsPageSection$ ??= createDownloadsPage({
      get view() { return view; },
      get ctx() { return ctx; },
      get paintEntry() { return paintEntry; },
      get deps() { return deps; },
      get updateRow() { return updateRow; },
      get paintSummary() { return paintSummary; },
      get q() { return q; },
      get selectBar() { return selectBar; },
      get queueView() { return queueView; },
      get deviceView() { return deviceView; },
      get el() { return el; },
      get SECTION_LABEL() { return SECTION_LABEL; },
    }));
  }
  function render() { return downloadsPageSection().render.apply(this, arguments); }
  function subscribe() { return downloadsPageSection().subscribe.apply(this, arguments); }

  /** تُنادى عند مغادرة الصفحة: الاشتراك يُلغى، والتنزيلات تكمل في الخلفية. */
  function leave() {
    view.off?.();
    view.off = null;
    if (view.frame) cancelAnimationFrame(view.frame);
    view.frame = 0;
  }
  // ‹2› downloads/page.js: declarations that were here moved with the section above

  const visible = (i) => view.filter === 'all' || i.section === view.filter;

  // ───────────── جاري التحميل ─────────────

  function queueView(pending) {
    const wrap = el('div', 'dl-queue');
    const list = pending.filter(visible);
    view.rows.clear();
    if (!list.length) {
      wrap.append(empty('downloads', 'لا شيء يُنزَّل الآن', 'افتح أي عمل، ثم ⋮ ← «تحميل».'));
      return wrap;
    }
    wrap.append(summaryBar());
    const rows = el('div', 'dl-rows');
    for (const item of list) rows.append(row(item));
    wrap.append(rows);
    paintSummary();
    return wrap;
  }

  // Moved to downloads/active.js (6 declarations; 3 stateful statements stay here in order). Created lazily.
  var downloadsActiveSection$;
  function downloadsActiveSection() {
    return (downloadsActiveSection$ ??= createDownloadsActive({
      get el() { return el; },
      get ctx() { return ctx; },
      get openSettings() { return openSettings; },
      get openQueueManage() { return openQueueManage; },
      get openInfo() { return openInfo; },
      get selectable() { return selectable; },
      get view() { return view; },
      get updateRow() { return updateRow; },
      get ltr() { return ltr; },
    }));
  }
  function metaLine() { return downloadsActiveSection().metaLine.apply(this, arguments); }
  function row() { return downloadsActiveSection().row.apply(this, arguments); }
  function summaryBar() { return downloadsActiveSection().summaryBar.apply(this, arguments); }
  function trackList() { return downloadsActiveSection().trackList.apply(this, arguments); }

  function paintSummary() {
    const bar = q('dlSummary');
    if (!bar || !ctx) return;
    const s = queueSummary(ctx.manager.list());
    const parts = [];
    if (s.active) parts.push(`${s.active} نشط`);
    if (s.waiting) parts.push(`${s.waiting} في الانتظار`);
    if (s.paused) parts.push(`${s.paused} متوقف`);
    if (s.failed) parts.push(`${s.failed} فشل`);
    const text = bar.querySelector('.dl-summary-text');
    text.replaceChildren(el('span', null, parts.join(' · ') || 'لا شيء يعمل'));
    const speed = formatSpeed(s.speed);
    if (speed) text.append(el('span', 'dl-dot', '·'), ltr(el, speed, 'dl-speed'));
    const btn = bar.querySelector('.dl-summary-btn');
    const running = s.active + s.waiting > 0;
    btn.innerHTML = `${glyph(running ? 'pause' : 'play', { size: 16 })}<span>${running ? 'إيقاف الكل' : 'استئناف الكل'}</span>`;
    btn.hidden = !running && !s.paused;
  }
  // ‹2› downloads/active.js: declarations that were here moved with the section above

  function updateRow(id) {
    const refs = view.rows.get(id);
    const item = ctx?.manager.get(id);
    if (!refs || !item) return;
    const ratio = item.kind === 'manga' ? progressRatio(item.pages, item.pagesTotal) : progressRatio(item.bytes, item.total);
    const active = item.state === STATES.downloading;
    refs.r.dataset.state = item.state;
    // سطر الوحدة: «الحلقة 8 · 1080p · MKV»
    const unitText = [unitLabel(item), item.source?.quality ? `${item.source.quality}p` : null, item.media?.container && item.media.container !== 'HLS' ? item.media.container : null].filter(Boolean).join(' · ');
    if (refs.unit.textContent !== unitText) refs.unit.textContent = unitText;
    // الشريط: نسبة حقيقية أو غير محدد؛ متوقف بلا حركة
    const indeterminate = ratio == null && (active || item.state === STATES.resolving || item.state === STATES.verifying);
    refs.bar.classList.toggle('is-indeterminate', indeterminate);
    refs.bar.classList.toggle('is-idle', !active && !indeterminate);
    refs.fill.style.transform = `scaleX(${ratio ?? 0})`;
    if (ratio != null) refs.bar.setAttribute('aria-valuenow', String(Math.round(ratio * 100)));
    else refs.bar.removeAttribute('aria-valuenow');
    // سطر الحالة: الحجم والنسبة، ثم السرعة والوقت المتبقي (مستقر فقط)
    const key = `${item.state}|${item.bytes}|${item.total}|${item.pages}|${Math.round(item.speed / 1024)}|${item.error?.code ?? ''}|${item.error?.message ?? ''}|${item.stage ?? ''}`;
    if (refs.last !== key) {
      refs.last = key;
      refs.meta.replaceChildren(...metaLine(item, ratio));
    }
    const resumeLike = item.state === STATES.paused || item.state === STATES.failed || item.state === STATES.noSpace;
    const icon = item.state === STATES.failed || item.state === STATES.noSpace ? 'refresh' : resumeLike ? 'play' : 'pause';
    const label = item.state === STATES.failed || item.state === STATES.noSpace ? 'إعادة المحاولة' : resumeLike ? 'استئناف' : 'إيقاف مؤقت';
    if (refs.ctl.dataset.icon !== icon) {
      refs.ctl.dataset.icon = icon;
      refs.ctl.innerHTML = glyph(icon, { size: 18, filled: icon !== 'refresh' });
      refs.ctl.setAttribute('aria-label', label);
    }
  }
  // ‹3› downloads/active.js: declarations that were here moved with the section above

  // ───────────── على الجهاز ─────────────

  function deviceView(items) {
    const works = onDeviceWorks(items, { section: view.filter });
    const wrap = el('div', 'dl-device');
    if (!works.length) {
      wrap.append(empty('downloaded', 'لا شيء على الجهاز بعد', ctx.caps.video ? 'ما تنزّله من الحلقات والفصول والأفلام يظهر هنا، ويعمل بلا إنترنت.' : 'الفصول التي تنزّلها تظهر هنا وتُقرأ بلا إنترنت.'));
      return wrap;
    }
    const total = works.reduce((s, w) => s + w.bytes, 0);
    const head = el('div', 'dl-device-head');
    const facts = el('p', 'dl-device-facts');
    facts.append(el('span', null, `${works.length} ${works.length === 1 ? 'عمل' : works.length === 2 ? 'عملان' : works.length <= 10 ? 'أعمال' : 'عملًا'}`));
    if (total > 0) facts.append(el('span', 'dl-dot', '·'), ltr(el, formatBytes(total)));
    const sortBtn = el('button', 'dl-chip dl-sort', SORT_LABEL[view.sort]);
    sortBtn.type = 'button';
    sortBtn.setAttribute('aria-label', `الترتيب: ${SORT_LABEL[view.sort]}`);
    sortBtn.onclick = () => {
      view.sort = SORTS[(SORTS.indexOf(view.sort) + 1) % SORTS.length];
      render({ keepScroll: true });
    };
    const more = el('button', 'icon-btn dl-device-more');
    more.type = 'button';
    more.setAttribute('aria-label', 'إدارة ما على الجهاز');
    more.innerHTML = glyph('more', { size: 20 });
    more.onclick = () => openDeviceManage();
    head.append(facts, sortBtn, more);
    const grid = el('div', 'grid dl-grid');
    for (const w of sortWorks(works)) grid.append(workCard(w));
    wrap.append(head, grid);
    return wrap;
  }

  // Moved to downloads/on-device.js (6 declarations; 1 stateful statements stay here in order). Created lazily.
  var downloadsOnDeviceSection$;
  function downloadsOnDeviceSection() {
    return (downloadsOnDeviceSection$ ??= createDownloadsOnDevice({
      get el() { return el; },
      get ctx() { return ctx; },
      get selectable() { return selectable; },
      get openWork() { return openWork; },
      get storage() { return storage; },
    }));
  }
  function empty() { return downloadsOnDeviceSection().empty.apply(this, arguments); }
  function saveDownloadArt() { return downloadsOnDeviceSection().saveDownloadArt.apply(this, arguments); }
  function workCard() { return downloadsOnDeviceSection().workCard.apply(this, arguments); }

  // ───────────── «على الجهاز» ← صفحة العمل الأصلية ─────────────

  /**
   * العمل المحمّل يُفتح في صفحته الأصلية نفسها (الأنمي/السينما/المانجا) بنمطها وشعارها وغلافها وبنرها،
   * ببياناته المحفوظة عند التنزيل وصوره المحفوظة على الجهاز. الفرق الوحيد: الحلقات/الفصول المعروضة
   * هي المحمّلة وحدها بأرقامها الأصلية، والتشغيل/القراءة من الملف بلا شبكة.
   */
  async function openWork(ref) {
    const c = await ready();
    const data = localWork(c.manager.list(), ref);
    if (!data.ready.length) return toast('لا شيء من هذا العمل على الجهاز');
    const [saved, cover, banner, logo] = await Promise.all([
      c.store.getArt(`${ref}|detail`).catch(() => null),
      artUrl(c.store, ref, 'cover'), artUrl(c.store, ref, 'banner'), artUrl(c.store, ref, 'logo'),
    ]);
    let base = null;
    // تفاصيل حُفظت قبل الإصلاح قد تحمل روابط مؤقتة ميتة: تُتجاهل فيظهر البديل الحقيقي (الإنترنت أو صورة محفوظة)
    try { base = saved?.json ? withoutLocalUrls(JSON.parse(saved.json)) : null; } catch { base = null; }
    const w = data.work;
    if (navigator.onLine !== false) {
      saveDownloadArt(c.store, w, data.section, base, data.ready);
    }
    const online = navigator.onLine !== false;
    const art = { cover: cover ?? (online ? w.cover : null), banner: banner ?? (online ? w.banner : null), logo: logo ?? (online ? w.logo : null) };
    const id = String(ref).slice(String(ref).indexOf(':') + 1);
    const itemOf = new Map(data.ready.map((i) => [String(i.unit.key), i]));
    let snapshot;
    let local;
    if (data.section === 'anime') {
      const numbers = new Set(data.ready.map((i) => i.unit.number ?? 1));
      const max = Math.max(...numbers);
      snapshot = { ...(base ?? { id: /^\d+$/.test(id) ? Number(id) : id, title: w.title, format: w.format, color: w.color }),
        poster: art.cover, posterSmall: art.cover, banner: art.banner ?? null };
      if (!(snapshot.aired >= max)) snapshot.aired = Math.max(Number(snapshot.aired) || 0, max);
      // صور الحلقات المحفوظة مع التنزيل: أولًا في السلسلة (بلا إنترنت لا تُجرَّب روابط الشبكة قبلها)
      const stills = {};
      await Promise.all([...numbers].map(async (n) => { const u = await artUrl(c.store, ref, `still-e${n}`); if (u) stills[String(n)] = u; }));
      if (Object.keys(stills).length) snapshot.thumbs = { ...(snapshot.thumbs ?? {}), ...Object.fromEntries(Object.entries(stills).map(([n, u]) => [n, { ...(snapshot.thumbs?.[n] ?? {}), thumbnail: u }])) };
      local = {
        ref, numbers,
        art: { ...(art.logo ? { logo: art.logo } : {}), ...(art.banner ? { fanart: art.banner } : {}), ...(Object.keys(stills).length ? { episodes: Object.fromEntries(Object.entries(stills).map(([n, u]) => [n, { image: u }])) } : {}) },
        play: (n, options) => playItem(data.ready.find((i) => (i.unit.number ?? 1) === n), options),
      };
    } else if (data.section === 'cinema') {
      const keys = new Set(itemOf.keys());
      const movie = data.kind === 'movie';
      const seasons = movie ? [] : localCinemaSeasons(data.ready, base?.seasons ?? []);
      await Promise.all(seasons.map(async (s) => {
        s.poster = await artUrl(c.store, ref, `season-s${s.n}`) ?? (online ? s.poster : null);
        await Promise.all(s.episodes.map(async (e) => {
          const thumb = await artUrl(c.store, ref, `still-s${s.n}e${e.n}`);
          e.thumb = thumb ?? (online ? e.thumb : null);
          e.thumbHd = thumb ?? (online ? e.thumbHd : null);
        }));
      }));
      snapshot = { ...(base ?? { id, type: movie ? 'movie' : 'series', title: w.title, name: w.title, year: w.year }),
        poster: art.cover, background: art.banner ?? art.cover, logo: art.logo, ...(movie ? {} : { seasons }) };
      local = { ref, keys, play: (key, options) => playItem(itemOf.get(String(key)), options) };
    } else {
      const items = data.ready.filter((i) => i.kind === 'manga');
      snapshot = { ...(base ?? { id: ref, title: { english: w.title }, genres: [], staff: { edges: [] } }), id: ref,
        coverImage: { ...(base?.coverImage ?? {}), large: art.cover, extraLarge: art.cover, medium: art.cover },
        bannerImage: art.banner ?? art.cover, wideBanner: art.banner ?? null };
      snapshot._work = { ...(snapshot._work ?? {}), key: snapshot._work?.key ?? ref.replace(/^ext:/, ''), title: w.title, thumbnailUrl: art.cover, editions: [] };
      local = { ref, rows: localRows(items, { isFiller }), engine: createLocalMangaEngine(ctx.store, items) };
    }
    view.localRef = ref;
    deps.openLocalWork?.({ ref, section: data.section, snapshot, local });
  }

  /** ⋮ ← «تحميل» على صفحة عمل مفتوحة من الجهاز: ما عليه، وحذف ما تريد منه بتأكيد. */
  async function manage(ref) {
    const c = await ready();
    const data = localWork(c.manager.list(), ref);
    openSheet((body) => {
      body.classList.add('dl-manage');
      const h = el('h3', null, data.work.title ?? '');
      h.dir = 'auto';
      const facts = el('p', 'dl-hint');
      facts.append(el('span', null, `${countText(data.kind, data.ready.length)} على الجهاز`));
      const artStatus = el('p', 'dl-hint');
      body.append(artStatus);
      const expected = ['cover', 'banner', 'logo'].filter((kind) => data.work[kind]);
      void Promise.all(expected.map(async (kind) => [kind, await c.store.getArt(`${ref}|${kind}`).catch(() => null)]))
        .then((entries) => {
          const labels = { cover: 'الغلاف', banner: 'البنر', logo: 'الشعار' };
          const missing = entries.filter(([, value]) => !value?.data).map(([kind]) => labels[kind]);
          if (missing.length) artStatus.textContent = `الوسائط محفوظة. صور لم تُحفظ بعد: ${missing.join('، ')}.`;
        });
      if (data.bytes > 0) facts.append(el('span', 'dl-dot', '·'), ltr(el, formatBytes(data.bytes)));
      body.append(h, facts);
      for (const item of data.ready) {
        const row = sheetButton('trash', `حذف ${unitLabel(item)}`, () => { closeSheet(); confirmDelete([item], { title: `حذف ${unitLabel(item)}` }); }, true);
        const size = formatBytes(item.storage?.bytes ?? item.bytes);
        if (size) row.append(ltr(el, size, 'trail dl-size'));
        body.append(row);
      }
      const done = data.ready.filter(consumed);
      if (done.length) body.append(sheetButton('check', `حذف ${data.kind === 'manga' ? 'المقروء' : 'المشاهَد'} (${countText(data.kind, done.length)})`, () => { closeSheet(); confirmDelete(done, { title: `حذف ${data.kind === 'manga' ? 'المقروء' : 'المشاهَد'} من ${data.work.title}` }); }, true));
      if (data.ready.length > 1) body.append(sheetButton('trash', 'حذف كل ما على الجهاز من هذا العمل', () => { closeSheet(); confirmDelete(data.ready, { title: `حذف ${data.work.title} من الجهاز`, all: true, ref }); }, true));
    }, { tone: data.section });
  }

  // Moved to downloads/work-link.js (2 declarations; 2 stateful statements stay here in order). Created lazily.
  var downloadsWorkLinkSection$;
  function downloadsWorkLinkSection() {
    return (downloadsWorkLinkSection$ ??= createDownloadsWorkLink({
      get el() { return el; },
      get toast() { return toast; },
      get ctx() { return ctx; },
    }));
  }
  function playItem() { return downloadsWorkLinkSection().playItem.apply(this, arguments); }
  function sheetButton() { return downloadsWorkLinkSection().sheetButton.apply(this, arguments); }

  // Moved to downloads/delete.js (2 declarations; 0 stateful statements stay here in order). Created lazily.
  var downloadsDeleteSection$;
  function downloadsDeleteSection() {
    return (downloadsDeleteSection$ ??= createDownloadsDelete({
      get openSheet() { return openSheet; },
      get el() { return el; },
      get ltr() { return ltr; },
      get closeSheet() { return closeSheet; },
      get ctx() { return ctx; },
      get view() { return view; },
      get deps() { return deps; },
      get openWork() { return openWork; },
      get toast() { return toast; },
    }));
  }
  function confirmCancel() { return downloadsDeleteSection().confirmCancel.apply(this, arguments); }
  function confirmDelete() { return downloadsDeleteSection().confirmDelete.apply(this, arguments); }

  // ───────────── ⓘ التفاصيل ─────────────

  function openInfo(id) {
    const item = ctx.manager.get(id);
    if (!item) return;
    openSheet((body) => {
      body.classList.add('dl-info-sheet');
      const h = el('h3', null, item.work.title);
      h.dir = 'auto';
      const state = el('p', 'dl-info-state', `${unitLabel(item)} · ${STATE_LABEL[item.state] ?? item.state}`);
      body.append(h, state);
      const yes = (v) => (v === true ? 'نعم' : v === false ? 'لا' : null);
      const media = item.media ?? {};
      const groups = [
        ['المحتوى', [
          ['العمل', item.work.title],
          [item.kind === 'manga' ? 'الفصل' : item.kind === 'movie' ? null : 'الحلقة', item.kind === 'movie' ? null : numberLabel(item.unit.number)],
          ['الموسم', item.unit.season > 0 && item.section === 'cinema' ? String(item.unit.season) : null],
          ['الجودة', item.source?.quality ? `${item.source.quality}p` : null],
          ['الصيغة', media.container ?? (item.kind === 'manga' ? 'صور' : null)],
          ['الحجم الإجمالي', item.total > 0 ? formatBytes(item.total) : null, true],
          [item.kind === 'manga' ? 'الصفحات' : 'المُنزَّل', item.kind === 'manga' ? (item.pagesTotal ? `${item.pages ?? 0}/${item.pagesTotal}` : null) : formatBytes(item.bytes), true],
        ]],
        ['المصدر', [
          ['المصدر', item.source?.sourceName ?? item.source?.sourceId ?? null],
          ['الاختيار', item.source?.mode === 'manual' ? 'يدوي' : 'ذكي'],
          ['السيرفر', item.source?.routeCode ?? item.source?.server ?? null],
          ['نوع الاتصال', { http: 'HTTP', hls: 'HLS', dash: 'DASH', torrent: 'Torrent', pages: 'صفحات' }[item.transport] ?? null],
          ['يدعم الاستئناف', yes(item.resumable)],
          ['السرعة الحالية', item.state === STATES.downloading ? formatSpeed(item.speed) : null, true],
        ]],
        ['الوسائط', item.kind === 'manga' ? [] : [
          ['الترميز', media.codec ?? null, true],
          ['مسارات الصوت', trackList(media.audio, 'لم يُحفظ')],
          ['الترجمات', trackList(media.subtitles, 'لم تُحفظ')],
          ['الموارد المساعدة', item.state === STATES.ready && [...(media.subtitles ?? []), ...(media.audio ?? [])].some((t) => t?.saved === false) ? 'بعض المسارات غير محفوظة' : null],
        ]],
        ['التورنت', item.transport !== 'torrent' ? [] : [
          ['المشاركون المتصلون', item.torrent ? String(item.torrent.peers) : null, true],
          ['القطع المكتملة', item.torrent?.piecesTotal ? `${item.torrent.pieces} / ${item.torrent.piecesTotal}` : null, true],
          ['فحص القطع', 'كل قطعة تُطابَق ببصمتها قبل عدّها'],
          ['الحالة', STATE_LABEL[item.state] ?? item.state],
        ]],
        ['التخزين', [
          ['المكان', item.storage?.location ?? (item.kind === 'manga' ? 'مخزن التطبيق على هذا الجهاز' : null)],
          ['الحجم على الجهاز', item.storage?.bytes ? formatBytes(item.storage.bytes) : null, true],
          ['التحقق من السلامة', item.state === STATES.ready ? (item.storage?.verified ? 'تم فحص الملف الأساسي' : 'لم يُتحقق') : item.state === STATES.verifying ? 'جارٍ' : null],
          ['بدأ', item.startedAt ? dateText(item.startedAt) : null],
          ['اكتمل', item.finishedAt && item.state === STATES.ready ? dateText(item.finishedAt) : null],
        ]],
      ];
      for (const [name, rows] of groups) {
        const shown = rows.filter(([k, v]) => k && v != null && v !== '');
        if (!shown.length) continue;
        const sec = el('section', 'dl-info-group');
        sec.append(el('h4', null, name));
        const dl = el('dl');
        for (const [k, v, isLtr] of shown) {
          const dd = el('dd');
          if (isLtr) dd.append(ltr(el, v));
          else {
            dd.textContent = v;
            dd.dir = 'auto';
          }
          dl.append(el('dt', null, k), dd);
        }
        sec.append(dl);
        body.append(sec);
      }
      if (item.error?.message && item.state !== STATES.ready) {
        const why = el('p', 'dl-info-error');
        why.append(el('b', null, ERROR_LABEL[item.error.code] ?? ERROR_LABEL.UNKNOWN), el('span', null, item.error.message));
        body.append(why);
      }
      const acts = el('div', 'dl-confirm-actions');
      if (item.state !== STATES.ready) {
        const cancel = el('button', 'btn btn-danger-ghost', 'إلغاء التنزيل');
        cancel.type = 'button';
        cancel.onclick = () => { closeSheet(); confirmCancel(item); };
        acts.append(cancel);
        if (item.state === STATES.failed || item.state === STATES.noSpace) {
          const retry = el('button', 'btn btn-primary', 'إعادة المحاولة');
          retry.type = 'button';
          retry.onclick = () => { ctx.manager.retry(item.id); closeSheet(); };
          acts.append(retry);
        }
      } else {
        const del = el('button', 'btn btn-danger-ghost', 'حذف من الجهاز');
        del.type = 'button';
        del.onclick = () => { closeSheet(); confirmDelete([item], { title: `حذف ${unitLabel(item)}` }); };
        acts.append(del);
      }
      body.append(acts);
    }, { tone: item.section });
  }

  // Moved to downloads/details.js (1 declarations; 1 stateful statements stay here in order). Created lazily.
  var downloadsDetailsSection$;
  function downloadsDetailsSection() {
    return (downloadsDetailsSection$ ??= createDownloadsDetails({
    }));
  }
  function dateText() { return downloadsDetailsSection().dateText.apply(this, arguments); }

  // ───────────── الإعدادات ─────────────

  // ───────────── الإدارة: تحديد متعدد، أوامر جماعية، ترتيب، مساحة ─────────────

  /** مقروء/مشاهَد في حسابك؟ (المانجا بعلامات الفصول، الأنمي بالحلقات المشاهدة؛ ما لا يُعرف = لا) */
  const consumed = (item) => {
    try {
      return Boolean(deps.consumed?.(item));
    } catch {
      return false;
    }
  };

  /** عقدة تُحدَّد: لمسة في وضع التحديد تبدّلها، ولمسة مطوّلة تبدأ التحديد بها. خارجه تنفّذ فعلها العادي. */
  function selectable(node, scope, id, open) {
    const on = () => view.select?.scope === scope && view.select.ids.has(id);
    node.classList.toggle('is-selected', on());
    node.setAttribute('aria-selected', String(on()));
    let timer = 0;
    let long = false;
    const clear = () => { clearTimeout(timer); timer = 0; };
    node.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || view.select) return;
      long = false;
      timer = setTimeout(() => {
        long = true;
        view.select = { scope, ids: new Set([id]) };
        try { navigator.vibrate?.(12); } catch { /* اهتزاز اختياري */ }
        render({ keepScroll: true });
      }, 480);
    });
    for (const ev of ['pointerup', 'pointercancel', 'pointerleave', 'pointermove']) node.addEventListener(ev, (e) => { if (ev !== 'pointermove' || Math.abs(e.movementY) > 4) clear(); });
    node.addEventListener('contextmenu', (e) => { if (view.select || long) e.preventDefault(); });
    node.addEventListener('click', (e) => {
      if (long) { long = false; e.preventDefault(); return; }
      if (view.select?.scope === scope) {
        e.preventDefault();
        const ids = view.select.ids;
        if (ids.has(id)) ids.delete(id); else ids.add(id);
        if (!ids.size) view.select = null;
        render({ keepScroll: true });
        return;
      }
      if (e.target.closest('button') && e.target.closest('button') !== node) return;
      open();
    });
  }

  // Moved to downloads/manage.js (7 declarations; 5 stateful statements stay here in order). Created lazily.
  var downloadsManageSection$;
  function downloadsManageSection() {
    return (downloadsManageSection$ ??= createDownloadsManage({
      get view() { return view; },
      get ctx() { return ctx; },
      get openSheet() { return openSheet; },
      get el() { return el; },
      get closeSheet() { return closeSheet; },
      get toast() { return toast; },
      get ready() { return ready; },
      get visible() { return visible; },
      get consumed() { return consumed; },
      get SECTION_LABEL() { return SECTION_LABEL; },
      get ltr() { return ltr; },
      get storageFree() { return storageFree; },
      get sheetButton() { return sheetButton; },
      get storage() { return storage; },
      get render() { return render; },
      get confirmDelete() { return confirmDelete; },
      get openSettings() { return openSettings; },
    }));
  }
  function confirmCancelMany() { return downloadsManageSection().confirmCancelMany.apply(this, arguments); }
  function openDeviceManage() { return downloadsManageSection().openDeviceManage.apply(this, arguments); }
  function selectedItems() { return downloadsManageSection().selectedItems.apply(this, arguments); }
  function sortWorks() { return downloadsManageSection().sortWorks.apply(this, arguments); }
  function storageLine() { return downloadsManageSection().storageLine.apply(this, arguments); }
  function storageView() { return downloadsManageSection().storageView.apply(this, arguments); }
  function toggleRow() { return downloadsManageSection().toggleRow.apply(this, arguments); }

  /** شريط التحديد: العدد، الكل/لا شيء، والأوامر على المحدد. */
  function selectBar(items) {
    const bar = el('div', 'dl-selectbar');
    bar.setAttribute('role', 'toolbar');
    bar.setAttribute('aria-label', 'أوامر المحدد');
    const scope = view.select.scope;
    const pool = scope === 'queue'
      ? items.filter((i) => i.state !== STATES.ready && visible(i)).map((i) => i.id)
      : onDeviceWorks(items, { section: view.filter }).map((w) => w.ref);
    const chosen = selectedItems();
    const head = el('div', 'dl-selectbar-head');
    const close = el('button', 'icon-btn');
    close.type = 'button';
    close.setAttribute('aria-label', 'إنهاء التحديد');
    close.innerHTML = glyph('close', { size: 20 });
    close.onclick = () => { view.select = null; render({ keepScroll: true }); };
    const count = el('b', null, scope === 'queue' ? `${view.select.ids.size} محدد` : `${view.select.ids.size} ${view.select.ids.size === 1 ? 'عمل' : 'أعمال'} · ${countText(chosen[0]?.kind ?? 'manga', chosen.length)}`);
    const all = el('button', 'dl-chip', view.select.ids.size >= pool.length ? 'لا شيء' : 'تحديد الكل');
    all.type = 'button';
    all.onclick = () => {
      view.select.ids = view.select.ids.size >= pool.length ? new Set() : new Set(pool);
      if (!view.select.ids.size) view.select = null;
      render({ keepScroll: true });
    };
    head.append(close, count, all);
    const actions = el('div', 'dl-selectbar-actions');
    const act = (icon, label, run, danger = false) => {
      const b = el('button', `btn${danger ? ' btn-danger' : ''} dl-select-act`);
      b.type = 'button';
      b.innerHTML = glyph(icon, { size: 16 });
      b.append(el('span', null, label));
      b.disabled = !chosen.length;
      b.onclick = run;
      actions.append(b);
    };
    const done = () => { view.select = null; render({ keepScroll: true }); };
    if (scope === 'queue') {
      act('pause', 'إيقاف', () => { for (const i of chosen) ctx.manager.pause(i.id); done(); });
      act('play', 'استئناف', () => { for (const i of chosen) ctx.manager.resume(i.id); done(); });
      act('upload', 'قدّمه', () => { ctx.manager.prioritize(chosen.map((i) => i.id)); toast('صار في أول الطابور'); done(); });
      act('trash', 'إلغاء', () => confirmCancelMany(chosen, done), true);
    } else {
      act('trash', 'حذف', () => confirmDelete(chosen, { title: `حذف ${countText(chosen[0]?.kind ?? 'manga', chosen.length)} من الجهاز`, after: done }), true);
    }
    bar.append(head, actions);
    return bar;
  }
  // ‹2› downloads/manage.js: declarations that were here moved with the section above

  /** ⋯ في «جاري التحميل»: أوامر الطابور كله. */
  async function openQueueManage() {
    const c = await ready();
    const items = c.manager.list();
    const pending = items.filter((i) => i.state !== STATES.ready && visible(i));
    const failed = pending.filter((i) => i.state === STATES.failed || i.state === STATES.noSpace);
    const s = queueSummary(pending);
    openSheet((body) => {
      body.classList.add('dl-manage');
      body.append(el('h3', null, 'إدارة التحميلات'));
      body.append(sheetButton('check', 'تحديد…', () => { closeSheet(); view.select = { scope: 'queue', ids: new Set() }; render({ keepScroll: true }); }));
      if (failed.length) body.append(sheetButton('refresh', `أعد كل الفاشل (${failed.length})`, () => { closeSheet(); const n = c.manager.retryFailed(); toast(n ? `عاد ${n} للطابور` : 'لا فاشل'); }));
      if (s.active + s.waiting > 0) body.append(sheetButton('pause', 'إيقاف الكل', () => { closeSheet(); c.manager.pauseAll(); }));
      if (s.paused) body.append(sheetButton('play', 'استئناف الكل', () => { closeSheet(); c.manager.resumeAll(); }));
      if (pending.length) body.append(sheetButton('trash', `إلغاء كل ما في الطابور (${pending.length})`, () => { closeSheet(); confirmCancelMany(pending); }, true));
      body.append(sheetButton('chart', 'إدارة المساحة', () => { closeSheet(); void storage.open(); }));
      body.append(sheetButton('sliders', 'إعدادات التحميل', () => { closeSheet(); void openSettings(); }));
    });
  }
  // ‹3› downloads/manage.js: declarations that were here moved with the section above

  async function openSettings() {
    const c = await ready();
    const s = c.manager.settings();
    const native = c.caps.video ? (await import('../lib/downloads/index.js')).nativeDownloads() : null;
    openSheet((body) => {
      body.classList.add('dl-settings');
      body.append(el('h3', null, 'إعدادات التحميل'));
      const par = el('div', 'dl-setting');
      const parHead = el('div', 'dl-setting-head');
      parHead.append(el('b', null, 'التحميل المتوازي'), el('span', null, 'كم عنصرًا يُنزَّل في الوقت نفسه. البقية تنتظر وتبدأ تلقائيًا.'));
      const seg = el('div', 'dl-seg');
      seg.setAttribute('role', 'radiogroup');
      seg.setAttribute('aria-label', 'التحميل المتوازي');
      for (const n of PARALLEL_CHOICES) {
        const b = el('button', `dl-seg-btn${s.parallel === n ? ' is-on' : ''}`, String(n));
        b.type = 'button';
        b.setAttribute('role', 'radio');
        b.setAttribute('aria-checked', String(s.parallel === n));
        b.onclick = () => {
          c.manager.setParallel(n);
          for (const x of seg.children) {
            const on = x === b;
            x.classList.toggle('is-on', on);
            x.setAttribute('aria-checked', String(on));
          }
        };
        seg.append(b);
      }
      par.append(parHead, seg);
      const wifi = toggleRow('Wi-Fi فقط', 'لا يُنزَّل شيء على بيانات الجوال. ما في الطابور ينتظر الشبكة.', s.wifiOnly, (on) => c.manager.setWifiOnly(on));
      const storage = el('div', 'dl-setting dl-storage');
      storage.append(el('div', 'dl-setting-head'));
      const manageSpace = sheetButton('chart', 'إدارة المساحة', () => { closeSheet(); void storageView().open(); });
      body.append(par, wifi, storage, manageSpace);
      void storageLine(c, native).then((nodes) => storage.firstChild.append(...nodes));
    });
  }
  // ‹4› downloads/manage.js: declarations that were here moved with the section above

  // ───────────── ورقة بدء التنزيل ─────────────

  /**
   * @param {{
   *   section: 'anime'|'manga'|'cinema', kind: 'episode'|'movie'|'manga',
   *   work: { ref: string, title: string, cover?: string, banner?: string, logo?: string, color?: string },
   *   units: { key: string, number: number, season?: number, title?: string }[],
   *   seasons?: { n: number, label: string }[], season?: number,
   *   current?: string,
   *   sources?: () => Promise<{ id: string, name: string, note?: string }[]>,
   *   build: (units: object[], choice: { mode: 'smart'|'manual', sourceId: string|null, sourceName?: string|null, quality: number|null }) => Promise<object[]>,
   * }} spec
   */
  async function openDownloadSheet(spec) {
    const c = await ready();
    const video = spec.kind !== 'manga';
    if (video && !c.caps.video) return toast('تنزيل الحلقات والأفلام متاح في تطبيق Android وويندوز');
    if (!video && !c.caps.manga) return toast('التنزيل غير متاح في هذا المتصفح');
    // الموسم المفتوح وحده: لا «كل المواسم» (للموسم التالي افتح موسمه ونزّله)
    const all = spec.units ?? [];
    const units = spec.season != null && spec.kind !== 'manga' ? all.filter((u) => u.season == null || Number(u.season) === Number(spec.season)) : all;
    const mine = c.manager.list().filter((i) => i.work.ref === spec.work.ref);
    const onDevice = new Set(mine.filter((i) => i.state === STATES.ready).map((i) => String(i.unit.key)));
    const queued = new Set(mine.filter((i) => ![STATES.ready, STATES.failed, STATES.noSpace].includes(i.state)).map((i) => String(i.unit.key)));
    const taken = (u) => onDevice.has(String(u.key)) || queued.has(String(u.key));
    const currentUnit = units.find((u) => String(u.key) === String(spec.current)) ?? units.find((u) => !taken(u)) ?? units[0];
    const pick = { scope: spec.kind === 'movie' ? 'season' : 'one', keys: new Set(currentUnit && !taken(currentUnit) ? [String(currentUnit.key)] : []), mode: 'smart', route: null, sourceId: null, sourceName: null };
    const unitWord = spec.kind === 'manga' ? 'الفصل' : 'الحلقة';
    const chosen = () => {
      if (spec.kind === 'movie') return units.slice(0, 1);
      if (pick.scope === 'one') return currentUnit ? [currentUnit] : [];
      if (pick.scope === 'season') return units.slice();
      return units.filter((u) => pick.keys.has(String(u.key)));
    };

    openSheet((body) => {
      body.classList.add('dl-start');
      const head = el('div', 'dl-start-head');
      const cover = el('span', 'dl-start-cover');
      if (spec.work.cover) { const img = el('img'); img.alt = ''; img.src = spec.work.cover; cover.append(img); }
      const ht = el('div');
      const t = el('h3', null, spec.work.title);
      t.dir = 'auto';
      const seasonName = spec.seasons?.find((x) => Number(x.n) === Number(spec.season))?.label;
      ht.append(t, el('span', 'dl-start-kicker', seasonName ? `تحميل · ${seasonName}` : 'تحميل إلى الجهاز'));
      head.append(cover, ht);
      body.append(head);

      // النطاق: تبويبات بسيطة فوق، والمحتوى تحتها
      const scopeBox = el('div', 'dl-scope');
      if (spec.kind !== 'movie' && units.length) {
        const tabsRow = el('div', 'segmented library-tabs dl-start-tabs');
        const opts = [
          ['one', currentUnit ? `${unitWord} ${numberLabel(currentUnit.number) ?? ''}`.trim() : null],
          ['pick', spec.kind === 'manga' ? 'فصول' : 'حلقات'],
          ['season', spec.kind === 'manga' ? 'كل الفصول' : 'الموسم كامل'],
        ].filter(([, l]) => l);
        for (const [k, label] of opts) {
          const b = el('button', `library-tab${pick.scope === k ? ' active' : ''}`, label);
          b.type = 'button';
          b.onclick = () => {
            pick.scope = k;
            for (const x of tabsRow.children) x.classList.toggle('active', x === b);
            paintScope();
            refresh();
          };
          tabsRow.append(b);
        }
        body.append(tabsRow, scopeBox);
      }
      function paintScope() {
        if (pick.scope !== 'pick') {
          const n = chosen().filter((u) => !taken(u)).length;
          const done = chosen().length - n;
          scopeBox.replaceChildren(el('p', 'dl-hint', pick.scope === 'one'
            ? (currentUnit?.title ? `${currentUnit.title}` : 'التي تتابعها الآن')
            : `${countText(spec.kind === 'manga' ? 'manga' : 'episode', chosen().length)}${done ? ` · ${done} على الجهاز` : ''}`));
          return;
        }
        // شبكة الأرقام: لمسة تختار أو تلغي (الحلقة 10 بلمسة واحدة)، والمحمّل معلّم ولا يُختار
        const grid = el('div', 'dl-grid-nums');
        for (const u of units) {
          const on = pick.keys.has(String(u.key));
          const b = el('button', `dl-num${on ? ' is-on' : ''}${taken(u) ? ' is-saved' : ''}`, numberLabel(u.number) ?? '•');
          b.type = 'button';
          b.dir = 'ltr';
          b.disabled = taken(u);
          b.setAttribute('aria-pressed', String(on));
          b.setAttribute('aria-label', `${unitWord} ${numberLabel(u.number)}${taken(u) ? ' — على الجهاز' : ''}`);
          b.onclick = () => {
            const k = String(u.key);
            if (pick.keys.has(k)) pick.keys.delete(k); else pick.keys.add(k);
            b.classList.toggle('is-on', pick.keys.has(k));
            b.setAttribute('aria-pressed', String(pick.keys.has(k)));
            refresh();
          };
          grid.append(b);
        }
        scopeBox.replaceChildren(grid);
      }
      paintScope();

      // المصدر: ذكي، أو سيرفر تختاره بنفسك (الجودة والمصدر والسرب كما في ورقة السيرفرات)
      body.append(el('h4', 'dl-section', 'المصدر'));
      const modeRow = el('div', 'segmented library-tabs dl-start-tabs');
      const sourceBox = el('div', 'dl-sources');
      const modeHint = el('p', 'dl-hint', 'يختار الأوضح والأكمل والأثبت من الجاهز فعلًا.');
      for (const [k, label] of [['smart', 'تحميل ذكي'], ['manual', video ? 'اختر السيرفر' : 'اختر المصدر']]) {
        const b = el('button', `library-tab${pick.mode === k ? ' active' : ''}`, label);
        b.type = 'button';
        b.onclick = () => {
          pick.mode = k;
          for (const x of modeRow.children) x.classList.toggle('active', x === b);
          modeHint.hidden = k !== 'smart';
          sourceBox.hidden = k !== 'manual';
          if (k === 'manual' && !sourceBox.childElementCount) void loadSources();
          refresh();
        };
        modeRow.append(b);
      }
      sourceBox.hidden = true;
      body.append(modeRow, modeHint, sourceBox);
      const manualHint = el('p', 'dl-hint');
      manualHint.hidden = true;
      body.append(manualHint);

      const selectRow = (b, data) => {
        pick.route = data.route ?? null;
        pick.routeUnit = data.unitKey ?? null;
        pick.sourceId = data.sourceId;
        pick.sourceName = data.name;
        for (const x of sourceBox.querySelectorAll('.dl-source')) x.classList.toggle('is-on', x === b);
        refresh();
      };
      const sourceRow = (data) => {
        const b = el('button', 'dl-source');
        b.type = 'button';
        b.append(el('span', 'dl-radio'));
        const main = el('span', 'dl-source-main');
        const name = el('b', null, data.name);
        name.dir = 'auto';
        main.append(name);
        if (data.sub) main.append(el('small', null, data.sub));
        b.append(main);
        if (data.size) b.append(ltr(el, data.size, 'dl-source-size'));
        if (data.quality) b.append(ltr(el, data.quality, 'dl-source-q'));
        if (data.seeds != null) { const sw = el('span', 'dl-seeds'); sw.innerHTML = glyph('users', { size: 14 }); sw.append(ltr(el, String(data.seeds))); b.append(sw); }
        b.onclick = () => selectRow(b, data);
        return b;
      };
      /** صف سيرفر من مسار محرك التشغيل: التورنت باسم إصداره وحجمه وسربه. */
      const routeRow = (r) => {
        const torrent = isTorrentRoute(r);
        // وصف التورنت بمحلّل ورقة التشغيل نفسه (الحجم والسرب واسم الإصدار) بأي صيغة تكتبها الإضافة
        const info = torrent && r.label ? parseRelease(r.sourceName ?? r.server ?? '', r.label) : null;
        return {
          route: r, sourceId: r.sourceId, name: r.sourceName ?? r.server ?? r.sourceId,
          sub: torrent
            ? (info?.filename ?? 'تورنت')
            : (r.server && r.server !== r.sourceName ? r.server : null),
          quality: r.quality ? (r.quality >= 2000 ? '4K' : `${r.quality}p`) : null,
          seeds: torrent ? Number(info?.seeders) || 0 : null,
          size: torrent ? info?.sizeLabel ?? null : null,
        };
      };
      async function loadSources() {
        const waiting = el('p', 'dl-hint', video ? 'نجهّز سيرفرات الحلقة…' : 'نقرأ المصادر…');
        sourceBox.replaceChildren(waiting);
        let rows = [];
        try {
          if (video && spec.build) {
            // سيرفرات الحلقة الحقيقية من محرك التشغيل نفسه. كل سيرفر يظهر لحظة جاهزيته في آخر القائمة
            // (ما ظهر لا يتحرك)، وسطر «نبحث عن المزيد» تحتها حتى تستقر المصادر.
            const unit = chosen().find((u) => !taken(u)) ?? currentUnit;
            const [first] = await spec.build([unit], { mode: 'smart', sourceId: null, quality: null });
            const { resolveRoutes } = await import('../lib/downloads/video-driver.js');
            const eng = globalThis.__VANTARA_QA_DOWNLOADS__?.engine ?? (await import('../lib/anime-engine.js'));
            const shown = new Map();
            const list = el('div', 'dl-source-list');
            // فلاتر كورقة السيرفرات: الجودة، والنوع (تورنت/مباشر)، والمصدر، والترتيب. تُبنى مما وصل فعلًا
            const filt = { q: 'all', kind: 'all', src: 'all', sort: 'quality' };
            const meta = new Map();
            const bar = el('div', 'dl-server-filters');
            const SORTS_SRV = { quality: 'الأعلى جودة', seeds: 'الأكثر مشاركين', small: 'الأصغر حجمًا' };
            const sizeOf = (label) => {
              const m = /([\d.]+)\s*(KB|MB|GB|TB)/i.exec(String(label ?? ''));
              return m ? Number(m[1]) * 1024 ** ({ KB: 1, MB: 2, GB: 3, TB: 4 })[m[2].toUpperCase()] : Infinity;
            };
            const applyFilters = () => {
              const entries = [...meta.entries()];
              for (const [b, m] of entries) b.hidden = !((filt.q === 'all' || m.q === filt.q) && (filt.kind === 'all' || m.kind === filt.kind) && (filt.src === 'all' || m.src === filt.src));
              const order = [...entries].sort(([, x], [, y]) => filt.sort === 'seeds' ? (y.seeds - x.seeds) || (y.qn - x.qn)
                : filt.sort === 'small' ? (x.bytes - y.bytes) || (y.seeds - x.seeds)
                : (y.qn - x.qn) || (y.seeds - x.seeds));
              for (const [b] of order) list.append(b);
              paintChips();
            };
            const chip = (label, on, run) => {
              const c0 = el('button', `dl-chip dl-chip--small${on ? ' is-on' : ''}`, label);
              c0.type = 'button';
              c0.setAttribute('aria-pressed', String(on));
              c0.onclick = run;
              return c0;
            };
            const paintChips = () => {
              const all = [...meta.values()];
              const qs = [...new Set(all.map((m) => m.q).filter(Boolean))].sort((a, b) => (parseInt(b, 10) || 9999) - (parseInt(a, 10) || 9999));
              const kinds = [...new Set(all.map((m) => m.kind))];
              const srcs = [...new Set(all.map((m) => m.src).filter(Boolean))];
              const row1 = el('div', 'dl-filters');
              const row2 = el('div', 'dl-filters');
              if (qs.length > 1) {
                row1.append(chip('كل الجودات', filt.q === 'all', () => { filt.q = 'all'; applyFilters(); }));
                for (const q of qs) row1.append(chip(q, filt.q === q, () => { filt.q = filt.q === q ? 'all' : q; applyFilters(); }));
              }
              const sortChip = chip(`↕ ${SORTS_SRV[filt.sort]}`, false, () => {
                const keys = Object.keys(SORTS_SRV);
                filt.sort = keys[(keys.indexOf(filt.sort) + 1) % keys.length];
                applyFilters();
              });
              sortChip.setAttribute('aria-label', `الترتيب: ${SORTS_SRV[filt.sort]}`);
              row1.append(sortChip);
              if (kinds.length > 1) for (const [k, label] of [['torrent', 'تورنت'], ['direct', 'مباشر']]) row2.append(chip(label, filt.kind === k, () => { filt.kind = filt.kind === k ? 'all' : k; applyFilters(); }));
              if (srcs.length > 1) for (const n of srcs) row2.append(chip(n, filt.src === n, () => { filt.src = filt.src === n ? 'all' : n; applyFilters(); }));
              const visibleCount = [...meta.keys()].filter((b) => !b.hidden).length;
              const count = el('p', 'dl-hint dl-server-count', filt.q === 'all' && filt.kind === 'all' && filt.src === 'all' ? `${meta.size} سيرفر` : `${visibleCount} من ${meta.size}`);
              bar.replaceChildren(row1, ...(row2.childElementCount ? [row2] : []), count);
            };
            // جلسة الورقة تُغلق حين تُغلق الورقة: كانت تبقى مفتوحة بتذاكر تورنتاتها ومسح سيرفراتها حتى 25 ث
            const stop = new AbortController();
            const onRoutes = (routes) => {
              if (!body.isConnected) return void stop.abort('closed');
              // الجودة أولًا، ثم السرب: المشاركون يصنعون سرعة التورنت (إصدار بمشاركَين بطيء مهما كانت جودته)
              const fresh = routes.filter((r) => r.state === 'READY' && !shown.has(r.id)).map((r) => ({ r, row: routeRow(r) }))
                .sort((x, y) => (y.r.quality ?? 0) - (x.r.quality ?? 0) || (y.row.seeds ?? 0) - (x.row.seeds ?? 0));
              for (const { r, row } of fresh) {
                const b = sourceRow({ ...row, unitKey: unit.key });
                shown.set(r.id, b);
                meta.set(b, { q: row.quality, qn: Number(r.quality) || 0, kind: isTorrentRoute(r) ? 'torrent' : 'direct', src: row.name, seeds: row.seeds ?? 0, bytes: sizeOf(row.size) });
                list.append(b);
              }
              if (fresh.length) applyFilters();
              const pending = routes.filter((r) => r.state === 'RESOLVING' || r.state === 'CHECKING').length;
              waiting.textContent = shown.size ? `نبحث عن المزيد…${pending ? ` (${pending})` : ''}` : (video ? 'نجهّز سيرفرات الحلقة…' : 'نقرأ المصادر…');
              if (shown.size && !list.isConnected) sourceBox.replaceChildren(bar, list, waiting);
            };
            const out = await resolveRoutes(eng, first.request, { settleMs: 25_000, onRoutes, signal: stop.signal }).catch(() => null);
            if (out?.session) void Promise.resolve(eng.closeSession?.(out.session)).catch(() => {});
            if (!body.isConnected) return;
            if (shown.size) { waiting.remove(); return; }
          } else {
            rows = ((await spec.sources?.()) ?? []).map((x) => ({ sourceId: x.id, name: x.name, sub: x.note ? `${x.note} فصلًا` : null }));
          }
        } catch { rows = []; }
        if (!body.isConnected) return;
        if (sourceBox.querySelector('.dl-source')) { waiting.remove(); return; }
        sourceBox.replaceChildren(...(rows.length ? rows.map(sourceRow) : [el('p', 'dl-hint', 'ما جهز سيرفر الآن. التحميل الذكي يحاول وقت التنزيل.')]));
      }

      const foot = el('div', 'dl-start-foot');
      const status = el('p', 'dl-start-status');
      const go = el('button', 'btn btn-primary dl-start-go');
      go.type = 'button';
      foot.append(status, go);
      body.append(foot);
      void storageFree(c).then((free) => { if (free != null && body.isConnected) status.dataset.free = formatBytes(free); refresh(); });

      function refresh() {
        const list = chosen().filter((u) => !taken(u));
        const noun = spec.kind === 'movie' ? 'الفيلم' : countText(spec.kind === 'manga' ? 'manga' : 'episode', list.length);
        go.innerHTML = `${glyph('downloads', { size: 18 })}<span>${list.length ? `نزّل ${noun}` : 'كله على الجهاز'}</span>`;
        go.disabled = !list.length || (pick.mode === 'manual' && !pick.sourceId);
        const need = pick.mode === 'manual' && !pick.sourceId ? (video ? 'اختر سيرفرًا' : 'اختر مصدرًا') : null;
        // الحجم معزول الاتجاه: كان يظهر «GB 43.8 المتاح على الجهاز» داخل سطر عربي
        const anchor = units.find((u) => String(u.key) === String(pick.routeUnit));
        manualHint.hidden = pick.mode !== 'manual' || !pick.route || !anchor || (list.length === 1 && list[0] === anchor);
        if (!manualHint.hidden) {
          manualHint.textContent = list.includes(anchor)
            ? `السيرفر المختار للحلقة ${anchor.number}. بقية الحلقات تُجهَّز من المصدر نفسه.`
            : 'تُجهَّز الحلقات المحددة من المصدر نفسه.';
        }
        status.textContent = need ?? (status.dataset.free ? `المتاح على الجهاز \u2066${status.dataset.free}\u2069` : '');
      }
      go.onclick = async () => {
        const list = chosen().filter((u) => !taken(u));
        if (!list.length) return;
        go.disabled = true;
        go.classList.add('is-busy');
        try {
          const specs = await spec.build(list, { mode: pick.mode, sourceId: pick.sourceId, sourceName: pick.sourceName, quality: pick.route?.quality ?? null });
          if (pick.mode === 'manual' && pick.route) {
            const { batchVideoSource } = await import('../lib/downloads/video-driver.js');
            for (const sp of specs) sp.source = batchVideoSource(pick.route, {
              unitKey: sp.unit.key, anchorKey: pick.routeUnit, sourceName: pick.sourceName,
            });
          }
          const { added, skipped } = await c.manager.enqueue(specs);
          saveDownloadArt(c.store, spec.work, spec.section, spec.snapshot, added);
          if (spec.snapshot) {
            // بلا روابط مؤقتة: تنزيل إضافي من صفحة فُتحت من «على الجهاز» كان يحفظ روابط blob: تموت بعد الإغلاق
            try { await c.store.putArt(`${spec.work.ref}|detail`, { json: JSON.stringify(withoutLocalUrls(spec.snapshot), (k, v) => (k === '_chapters' || k === '_editions' || k === '_sources' || k === '_failedSources' ? undefined : v)), at: Date.now() }); } catch { /* الصفحة تُبنى من الأساسيات */ }
          }
          closeSheet();
          paintEntry();
          toast(added.length ? (added.length === 1 ? 'بدأ التنزيل — تابعه في «التحميلات»' : `${added.length} في طابور التحميل`) : (skipped.find((entry) => !entry.item)?.reason ?? 'موجود مسبقًا'));
        } catch (e) {
          go.disabled = false;
          go.classList.remove('is-busy');
          status.textContent = `تعذّر البدء: ${e?.message ?? e}`;
        }
      };
      refresh();
    }, { tone: spec.section });
  }

  async function storageFree(c) {
    try {
      const native = c.caps.video ? (await import('../lib/downloads/index.js')).nativeDownloads() : null;
      if (native?.capabilities) return (await native.capabilities()).freeBytes ?? null;
      const est = await navigator.storage?.estimate?.();
      return est?.quota && est.usage != null ? est.quota - est.usage : null;
    } catch {
      return null;
    }
  }

  // حالة المدخل عند الإقلاع (بلا فتح الصفحة)
  let destroyed = false;
  let offEntry = null;
  void ready().then((c) => {
    if (destroyed) return;
    paintEntry();
    offEntry = c.manager.subscribe((e) => {
      if (e.type === 'change' || e.type === 'list' || e.type === 'removed') paintEntry();
      if (e.type === 'completed' && deps.currentPage?.() !== 'downloads') toast(`على الجهاز: ${e.item.work.title} — ${unitLabel(e.item)}`);
    });
  }).catch(() => {});

  /** رجوع إلى الصفحة بلا open (زر الرجوع): الاشتراك والرسم من الحالة الحالية. */
  function resume() {
    if (!ctx || destroyed) return;
    subscribe();
    render({ keepScroll: true });
  }

  return {
    open,
    leave,
    resume,
    openWork,
    manage,
    openDownloadSheet,
    openSettings,
    openStorage: () => storage.open(),
    mountStorage: (host, manage) => storage.mount(host, { manage }),
    isActive: (id) => ACTIVE_STATES.has(ctx?.manager.get(id)?.state),
    /** كم عنصرًا من هذا العمل على الجهاز (0 قبل أن يُقرأ البيان). */
    count: (ref) => (ctx ? ctx.manager.list().filter((i) => i.work.ref === ref && i.state === STATES.ready).length : 0),
    supports: (kind) => (ctx ? (kind === 'manga' ? ctx.caps.manga : ctx.caps.video) : null),
    /** المدير واحد لكل التطبيق ويبقى: اشتراك قشرة ذهبت كان يكرر رسالة «على الجهاز» بعدد تبديلات الحساب. */
    destroy() {
      destroyed = true;
      offEntry?.();
      view.off?.();
      offEntry = view.off = null;
      if (view.frame) cancelAnimationFrame(view.frame);
      view.frame = 0;
    },
  };
}
