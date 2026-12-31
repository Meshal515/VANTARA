/**
 * «التحميلات» بلغة «مكتبتي»: عنوان كبير، والغلاف هو اللون، وتبويبان لا يختلط ما فيهما (قرار المالك، 31 ديسمبر 2026):
 * «جاري التحميل» بطاقة لكل عمل بغلافه الطولي ونسبته، و«على الجهاز» شبكة أغلفة ما اكتمل. الأنمي والمانجا والسينما بالمكوّن نفسه.
 * لا اسم «المكتملة»: ستة فصول من 150 ليست عملًا مكتملًا.
 *
 * هذا الملف جذر: يملك الحال (`view`) والمدير (`ctx`) ويوصل الأقسام. الصفحة في downloads/page.js، والبطاقات في active.js
 * وon-device.js، والأوراق في details.js وwork-sheet.js، و⋮ والتحديد في manage.js، والكلام والتجميع في words.js (بلا DOM).
 */

import { downloads } from '../lib/downloads/index.js';
import { ACTIVE_STATES, STATES, countText, localCinemaSeasons, localWork, numberLabel, setWorkGroup } from '../lib/downloads/model.js';
import { canonicalRefOf } from '../lib/manga-alias-store.js';
// مرجعا العمل الواحد بعد الدمج بطاقة واحدة في «على الجهاز» (DLX1)
const sameRef = (ref) => (String(ref).startsWith('ext:') ? canonicalRefOf(ref) : ref);
setWorkGroup(sameRef);
import { downloadQuality } from '../lib/tune/downloads.js';
import { artUrl, withoutLocalUrls } from '../lib/downloads/art.js';
import { createLocalMangaEngine, localRows } from '../lib/downloads/local-reader.js';
import { isFiller } from './works.js';
import { createStorageView } from './storage-view.js';
import { formatBytes } from '../lib/downloads/units.js';
import { glyph } from './icons.js';
import { takesPress } from './card-life.js';
import { parseRelease } from '../addons/release-info.js';
import { isTorrentRoute } from '../lib/route-family.js';
import { createDownloadsPage } from './downloads/page.js';
import { createDownloadsActive } from './downloads/active.js';
import { createDownloadsOnDevice } from './downloads/on-device.js';
import { createDownloadsWorkLink } from './downloads/work-link.js';
import { createDownloadsWorkSheet } from './downloads/work-sheet.js';
import { createDownloadsDelete } from './downloads/delete.js';
import { createDownloadsDetails } from './downloads/details.js';
import { createDownloadsManage } from './downloads/manage.js';
import { trackList } from './downloads/tracks.js';
import { arrange, mixedCount, unitText } from './downloads/words.js';

const SECTION_LABEL = { all: 'الكل', anime: 'أنمي', manga: 'مانجا', cinema: 'سينما' };
/** ما يُحمَّل فعلًا الآن (لا المتوقف ولا المنتظر). */
const TRANSFERRING = new Set(['resolving', 'downloading', 'verifying']);
const TABS = new Set(['queue', 'device']);

/** نص LTR معزول داخل سطر عربي: الأرقام والوحدات لا تنقلب. */
const ltr = (el, text, cls) => {
  const b = el('bdi', cls ?? null, text);
  b.dir = 'ltr';
  return b;
};

export function createDownloadsUI(deps) {
  const { q, el, toast, openSheet, closeSheet, showPage } = deps;
  const view = {
    /** ‏queue: جاري التحميل. device: على الجهاز. */
    tab: 'queue',
    scroll: { queue: 0, device: 0 },
    /** قسم «على الجهاز» المعروض. */
    filter: 'all',
    /** ترتيب «على الجهاز»: recent | size | name. */
    sort: 'recent',
    /** أعمال بدأ تحميلها أمام المستخدم في هذه الزيارة: تبقى بطاقتها في مكانها وإن أوقفها. */
    held: new Set(),
    /** وضع التحديد: { scope: 'queue'|'device', ids: Set } (الجهاز: مراجع أعمال) أو null. */
    select: null,
    /** عقدة ← ما تحدده ({ scope, ids }). */
    picks: new WeakMap(),
    off: null,
    frame: 0,
    dirty: new Set(),
    listDirty: false,
  };
  let ctx = null; // { manager, store, caps }

  const ready = () => (ctx ? Promise.resolve(ctx) : downloads().then((c) => (ctx = c)));

  // إدارة المساحة: كل ما يأخذه VANTARA بفئاته، وحذف انتقائي بعد أن ترى الاسم والحجم والأثر
  const storage = createStorageView({
    el, openSheet, closeSheet, toast,
    mangaBytes: async () => (await ready()).manager.list().filter((i) => i.kind === 'manga' && i.state === STATES.ready).reduce((n, i) => n + (Number(i.storage?.bytes ?? i.bytes) || 0), 0),
    openDownloads: () => void open('device'),
  });

  // ───────────── المدخل: زر «التحميلات» في مكتبتي ─────────────

  /**
   * أيقونة المدخل تنبض بالأحمر حين يُحمَّل شيء فعلًا الآن، وحده. المتوقف والمنتظر (Wi‑Fi، الاتصال، خانة) والفاشل
   * لا يُحسب: كانت تنبض و«كله متوقف مؤقتًا» (بلاغ المالك). يُقرأ من العناصر لا من ملخص يجمع المنتظر مع النشط.
   */
  function paintEntry() {
    const busy = Boolean(ctx?.manager.list().some((i) => TRANSFERRING.has(i.state)));
    for (const b of deps.root.querySelectorAll('[data-act="openDownloads"]')) b.classList.toggle('is-busy', busy);
  }

  // ───────────── الصفحة ─────────────

  /** يفتح على ما يُنتظر منه: ما يُحمَّل إن كان فيه شيء، وإلا ما على الجهاز. `tab` يختار بعينه (من «إدارة المساحة»). */
  async function open(tab) {
    const c = await ready();
    view.held.clear();
    view.scroll = { queue: 0, device: 0 };
    view.tab = TABS.has(tab) ? tab : c.manager.list().some((i) => i.state !== STATES.ready) ? 'queue' : 'device';
    showPage('downloads');
    page.subscribe();
    page.render();
  }

  /** تُنادى عند مغادرة الصفحة: الاشتراك يُلغى، والتحميلات تكمل في الخلفية. */
  function leave() {
    view.off?.();
    view.off = null;
    view.select = null;
    if (view.frame) cancelAnimationFrame(view.frame);
    view.frame = 0;
  }

  /**
   * ما يُضغط في الصفحة كلها بالطرق نفسها: لمسة تفتح، وضغطة مطوّلة أو زر أيمن تفتح خياراته، وفي وضع التحديد كل ضغطة تحدّد.
   * بطاقة ترفعها card-life.js في نافذة تأخذ الضغطة المطوّلة والزر الأيمن، والخيارات زر فيها.
   */
  function pressable(node, { scope, ids, open: go, menu }) {
    let timer = 0, held = false, x = 0, y = 0;
    const cancel = () => { clearTimeout(timer); timer = 0; };
    // رفع الإصبع بعد الضغطة المطوّلة ليس لمسة: كان يقع على ستارة الورقة التي فتحتها فيغلقها. ويُنسى بعده، فلا يبتلع Enter لاحقًا
    const swallow = (e) => { e.preventDefault(); e.stopPropagation(); };
    const hold = () => {
      held = true;
      node.ownerDocument.addEventListener('click', swallow, true);
      const lift = () => { node.ownerDocument.removeEventListener('pointerup', lift, true); node.ownerDocument.removeEventListener('pointercancel', lift, true); setTimeout(() => { held = false; node.ownerDocument.removeEventListener('click', swallow, true); }, 350); };
      node.ownerDocument.addEventListener('pointerup', lift, true);
      node.ownerDocument.addEventListener('pointercancel', lift, true);
      try { navigator.vibrate?.(12); } catch { /* اهتزاز اختياري */ }
      menu();
    };
    view.picks.set(node, { scope, ids });
    node.addEventListener('pointerdown', (e) => {
      x = e.clientX; y = e.clientY; cancel();
      if (e.button || view.select || e.pointerType === 'mouse') return;
      timer = setTimeout(() => { timer = 0; if (!takesPress(node)) hold(); }, 480);
    });
    node.addEventListener('pointermove', (e) => { if (timer && Math.hypot(e.clientX - x, e.clientY - y) > 8) cancel(); });
    for (const type of ['pointerup', 'pointercancel', 'pointerleave']) node.addEventListener(type, cancel);
    // ضغطة اللمس المطوّلة تطلق contextmenu أيضًا: لها مؤقتها أعلاه
    node.addEventListener('contextmenu', (e) => { e.preventDefault(); if (held || timer || view.select || e.pointerType === 'touch') return; menu(); });
    node.addEventListener('click', (e) => {
      if (held) return e.preventDefault();
      if (!view.select) return go();
      e.preventDefault();
      if (view.select.scope !== scope) return;
      const mine = ids(), on = mine.every((id) => view.select.ids.has(id));
      for (const id of mine) if (on) view.select.ids.delete(id); else view.select.ids.add(id);
      page.render();
    });
    return node;
  }

  // ───────────── «على الجهاز» ← صفحة العمل الأصلية ─────────────

  /**
   * العمل المحمّل يُفتح في صفحته الأصلية نفسها (الأنمي/السينما/المانجا) بنمطها وشعارها وغلافها وبنرها،
   * ببياناته المحفوظة عند التنزيل وصوره المحفوظة على الجهاز. الفرق الوحيد: الحلقات/الفصول المعروضة
   * هي المحمّلة وحدها بأرقامها الأصلية، والتشغيل/القراءة من الملف بلا شبكة. `read`: رقم فصل يُفتح في القارئ فوقها.
   */
  async function openWork(ref, { read = null } = {}) {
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
    deps.openLocalWork?.({ ref, section: data.section, snapshot, local, read });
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


  /** يشغّل ما على الجهاز أو يقرؤه من حيث وقف فيه، من أي ورقة: الفيديو بالمشغّل نفسه، والفصل في القارئ بفصول الجهاز. */
  function startItem(item) {
    if (item.kind === 'manga') return openWork(item.work.ref, { read: item.unit.number });
    return playItem(item, { position: deps.resumeAt?.(item) ?? 0 });
  }

  // ───────────── وصل الأقسام ─────────────
  /** كل قسم يفكّ منها ما يُنشأ قبله، ويقرأ الباقي منها حيًّا (`// live:`). */
  const parts = {
    deps, q, el, toast, openSheet, closeSheet, view, ready, storage, pressable, sameRef, SECTION_LABEL,
    ltr, trackList, paintEntry, storageFree, consumed, openWork, startItem, sheetButton, confirmCancel, confirmDelete, openSettings,
    render: (options) => page.render(options),
    /** بطاقات «جاري التحميل» كما تعرضها الصفحة. */
    board: (items = ctx.manager.list()) => arrange(items, { same: sameRef, held: view.held }),
    get ctx() { return ctx; },
  };
  Object.assign(parts, createDownloadsActive(parts));
  const device = createDownloadsOnDevice(parts);
  Object.assign(parts, device, createDownloadsManage(parts));
  Object.assign(parts, createDownloadsDetails(parts));
  Object.assign(parts, createDownloadsWorkSheet(parts));
  const page = createDownloadsPage(parts);
  const { manage } = parts, { saveDownloadArt } = device;

  /** مقروء/مشاهَد في حسابك أو على هذا الجهاز؟ (ما لا يُعرف = لا) */
  function consumed(item) {
    try {
      return Boolean(deps.consumed?.(item));
    } catch {
      return false;
    }
  }

  /** ضبط التحميل في الإعدادات › المحتوى وحده. */
  function openSettings() { deps.openDownloadSettings?.(); }

  // ───────────── ورقة بدء التحميل ─────────────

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
    if (c.caps.closed) return toast('تعذّر فتح مخزن التحميلات الآن. أعد فتح التطبيق ثم حاول');
    if (video && !c.caps.video) return toast('تحميل الحلقات والأفلام في تطبيق Android وويندوز');
    if (!video && !c.caps.manga) return toast('التحميل غير متاح في هذا المتصفح');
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
              const count = el('p', 'dl-hint dl-server-count', filt.q === 'all' && filt.kind === 'all' && filt.src === 'all' ? `${meta.size} ${meta.size > 2 && meta.size < 11 ? 'سيرفرات' : 'سيرفر'}` : `${visibleCount} من ${meta.size}`);
              bar.hidden = meta.size < 2; // سيرفر واحد لا يُرتَّب ولا يُصفّى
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
        sourceBox.replaceChildren(...(rows.length ? rows.map(sourceRow) : [el('p', 'dl-hint', 'لم يجهز سيرفر الآن. «تحميل ذكي» يحاول حين يأتي دوره.')]));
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
        // مفعول به: «حمّل فصلين»، والواحد باسمه («حمّل الحلقة 7»)
        const noun = spec.kind === 'movie' ? 'الفيلم' : list.length === 1 ? `${unitWord} ${numberLabel(list[0].number) ?? ''}`.trim() : countText(spec.kind === 'manga' ? 'manga' : 'episode', list.length).replace(/ان$/, 'ين');
        // ما ينقص يُقال في الزر نفسه: زر باهت مكتوب عليه الفعل وفوقه سطر يشرح لماذا لا يعمل قولان لشيء واحد
        const need = !list.length ? (pick.scope === 'pick' && !chosen().length ? `اختر ${spec.kind === 'manga' ? 'فصلًا' : 'حلقة'}` : 'كله على الجهاز') : pick.mode === 'manual' && !pick.sourceId ? (video ? 'اختر سيرفرًا' : 'اختر مصدرًا') : null;
        go.innerHTML = need ? `<span>${need}</span>` : `${glyph('downloads', { size: 18 })}<span>حمّل ${noun}</span>`;
        go.disabled = Boolean(need);
        // الحجم معزول الاتجاه: كان يظهر «GB 43.8 المتاح على الجهاز» داخل سطر عربي
        const anchor = units.find((u) => String(u.key) === String(pick.routeUnit));
        manualHint.hidden = pick.mode !== 'manual' || !pick.route || !anchor || (list.length === 1 && list[0] === anchor);
        if (!manualHint.hidden) {
          manualHint.textContent = list.includes(anchor)
            ? `السيرفر المختار للحلقة ${anchor.number}. بقية الحلقات تُجهَّز من المصدر نفسه.`
            : 'تُجهَّز الحلقات المحددة من المصدر نفسه.';
        }
        status.textContent = status.dataset.free ? `المتاح على الجهاز \u2066${status.dataset.free}\u2069` : '';
      }
      go.onclick = async () => {
        const list = chosen().filter((u) => !taken(u));
        if (!list.length) return;
        go.disabled = true;
        go.classList.add('is-busy');
        try {
          const specs = await spec.build(list, { mode: pick.mode, sourceId: pick.sourceId, sourceName: pick.sourceName, quality: pick.route?.quality ?? (pick.mode === 'smart' ? downloadQuality() : null) });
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
          toast(added.length ? (added.length === 1 ? 'بدأ التحميل. تابعه في «التحميلات»' : `${mixedCount(added)} في طابور التحميل`) : (skipped.find((entry) => !entry.item)?.reason ?? 'موجود مسبقًا'));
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

  /**
   * عمل ← كم على الجهاز منه. كل بطاقة عمل في التطبيق تسأل عنه لترسم رمزها، وكان كل سؤال يرتّب التحميلات كلها ويمر بها: 300 بطاقة
   * و1200 فصل ثوانٍ على جوال ضعيف. يُحسب مرة، ويُنسى حين يتغيّر ما على الجهاز وحده.
   */
  let onDevice = null;
  function kept() {
    if (onDevice || !ctx) return onDevice ?? new Map();
    onDevice = new Map();
    for (const i of ctx.manager.list()) if (i.state === STATES.ready) onDevice.set(i.work.ref, (onDevice.get(i.work.ref) ?? 0) + 1);
    return onDevice;
  }

  // حالة المدخل عند الإقلاع (بلا فتح الصفحة)
  let destroyed = false;
  let offEntry = null;
  void ready().then((c) => {
    if (destroyed) return;
    paintEntry();
    offEntry = c.manager.subscribe((e) => {
      if (e.type === 'list' || e.type === 'removed' || e.item?.state === STATES.ready) onDevice = null;
      if (e.type === 'change' || e.type === 'list' || e.type === 'removed') paintEntry();
      if (e.type === 'completed' && deps.currentPage?.() !== 'downloads') toast(`على الجهاز: ${e.item.work.title} — ${unitText(e.item)}`);
    });
  }).catch(() => {});

  /** رجوع إلى الصفحة بلا open (زر الرجوع): الاشتراك والرسم من الحالة الحالية. */
  function resume() {
    if (!ctx || destroyed) return;
    page.subscribe();
    page.render();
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
    count: (ref) => kept().get(ref) ?? 0,
    supports: (kind) => (ctx ? (kind === 'manga' ? ctx.caps.manga : ctx.caps.video) : null),
    /** المدير واحد لكل التطبيق ويبقى: اشتراك قشرة ذهبت كان يكرر رسالة «على الجهاز» بعدد تبديلات الحساب. */
    destroy() {
      destroyed = true;
      page.forget();
      offEntry?.();
      view.off?.();
      offEntry = view.off = null;
      if (view.frame) cancelAnimationFrame(view.frame);
      view.frame = 0;
    },
  };
}
