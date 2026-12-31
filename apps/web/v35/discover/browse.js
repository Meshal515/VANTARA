/**
 * صفحة تصنيف أو كتالوج: مشهد باسمه، والعوالم تحته، وثلاثة ترتيبات، ثم شبكة بلا نهاية يكسرها مشهد عريض كل بضعة
 * صفوف. التصنيف نفسه في عالم آخر بلمسة، بلا مغادرة الصفحة.
 * ومجلد من مجموعة كتالوجات (lib/catalog-sets.js): تبويب لكل كتالوج فيه، و«الكل» كلها صفوفًا أو قائمة واحدة.
 */
import { gather } from '../../lib/catalog-sets.js';
import { GENRES, browse, faceOf, unique, weave } from '../../lib/discover-feed.js';
import { reveal } from '../motion-system.js';
import { afterMotion } from '../page-motion.js';
import { WORLDS } from './parts.js';

const SORTS = [['popular', 'الأشهر'], ['score', 'الأعلى تقييمًا'], ['newest', 'الأحدث']];
const YEARS = [['', 'أي سنة'], ['2020', '2020 وما بعدها'], ['2010', '2010–2019'], ['2000', '2000–2009'], ['old', 'قبل 2000']];
const SCORES = [['', 'أي تقييم'], ['7', '7 فأعلى'], ['8', '8 فأعلى'], ['8.5', '8.5 فأعلى']];
const STATUS = [['', 'الكل'], ['RELEASING', 'مستمر'], ['FINISHED', 'مكتمل'], ['NOT_YET_RELEASED', 'قريبًا']];
const EVERY = 12;

const yearRange = (v) => (v === 'old' ? { yearTo: 1999 } : v ? { yearFrom: Number(v), yearTo: v === '2020' ? undefined : Number(v) + 9 } : {});

export function createBrowse(ctx) {
  const { el, glyph, parts, q, genreAr, open, feed, loadCatalog } = ctx;
  let spec = null, token = 0, io = null;
  let set = null, tab = 'all', setNav = null, shelves = null; // المجلد المفتوح، وتبويبه، وصفوفه المبنية
  const filtersOn = () => Boolean(spec.pick && (spec.pick.year || spec.pick.score || spec.pick.status || spec.pick.also?.length));

  /** وصف الطلب من الوصف الأصلي وما اختاره المستخدم فوقه. */
  function request(spec) {
    const p = spec.pick ?? {};
    const genres = [...(spec.genre ? [spec.genre] : []), ...(p.also ?? [])];
    return { ...spec, filters: { ...(spec.filters ?? {}), ...(genres.length ? { genres } : {}), ...yearRange(p.year), ...(p.score ? { minScore: Number(p.score) } : {}), ...(p.status && spec.world !== 'cinema' ? { status: p.status } : {}) } };
  }

  /** صفحة من مصدر الوصف أيًا كان: كتالوج إضافة، أو قائمة جاهزة، أو تصنيف، أو كل ما في المجلد. */
  function puller(s) {
    if (s.every) return gather(s.every, (part, page) => pull(part, page), weave);
    let page = 0;
    // ما تعذّر يُطلب ثانية بصفحته نفسها، لا التي بعدها
    return async () => { const out = await pull(s, page + 1); page += 1; return out; };
  }
  const pull = (s, page) => (s.addon || s.addonKey ? loadCatalog(s, page) : s.list ? Promise.resolve({ items: page === 1 ? s.list : [], hasNext: false }) : browse(request(s), page));

  /** ما يعرضه تبويب المجلد الآن. الاسم والصورة للمجلد كله، والبقية من كتالوج التبويب. */
  const partOf = (id) => (id === 'all' ? { every: set.parts, rows: set.view === 'rows' } : set.parts[Number(id)]);
  function pickTab(id) {
    if (id === tab) return;
    tab = id;
    setNav?.set(id);
    setNav?.nav.querySelector('.on')?.scrollIntoView?.({ block: 'nearest', inline: 'center', behavior: 'smooth' });
    const { title, art, note, items } = spec;
    spec = { sort: 'popular', ...partOf(id), title, art, note, items };
    paintTools();
    // نزل في الصفوف ثم فتح أحدها: قائمته تبدأ من أولها، تحت التبويبات
    const top = tools.getBoundingClientRect().top + scrollY - (setNav?.nav.offsetHeight ?? 0) - 24;
    if (scrollY > top) scrollTo({ top: Math.max(0, top), behavior: 'instant' });
    void load();
  }

  function openFilters() {
    const draft = { year: '', score: '', status: '', also: [], ...(spec.pick ?? {}) };
    ctx.openSheet((body) => {
      body.classList.add('dw-sheet');
      const group = (title, list, get, set, many = false) => {
        const s = el('section', 'dw-fgroup');
        const row = el('div', 'dw-fopts');
        const paint = () => { for (const b of row.children) b.setAttribute('aria-pressed', String(many ? get().includes(b.dataset.v) : get() === b.dataset.v)); };
        for (const [v, l] of list) { const b = parts.btn('dw-fopt', null, () => { set(v); paint(); }); b.dataset.v = v; b.textContent = l; row.append(b); }
        paint();
        s.append(el('h4', null, title), row);
        return s;
      };
      const apply = parts.btn('dw-btn dw-btn--go', null, () => { spec.pick = draft; ctx.closeSheet(); paintTools(); void load(); });
      apply.append(el('span', null, 'اعرض النتائج'));
      const clear = parts.btn('dw-btn dw-btn--quiet', null, () => { spec.pick = null; ctx.closeSheet(); paintTools(); void load(); });
      clear.append(el('span', null, 'امسح الفلاتر'));
      const acts = el('div', 'dw-acts');
      acts.append(apply, clear);
      const others = GENRES[spec.world].filter((g) => g !== spec.genre).map((g) => [g, genreAr(g)]);
      body.append(el('h3', null, 'فلترة'),
        group('السنة', YEARS, () => draft.year, (v) => { draft.year = v; }),
        group('التقييم', SCORES, () => draft.score, (v) => { draft.score = v; }));
      if (spec.world === 'anime' || spec.world === 'manga') body.append(group('الحالة', STATUS, () => draft.status, (v) => { draft.status = v; }));
      body.append(group(spec.genre ? 'ومعه أيضًا' : 'التصنيف', others, () => draft.also, (v) => { draft.also = draft.also.includes(v) ? draft.also.filter((x) => x !== v) : [...draft.also, v]; }, true), acts);
    });
  }

  let win = null, headSrc = null, tools = null, grid = null, tail = null, head = null;
  function paintTools() {
    if (!tools) return;
    const bits = [];
    const listed = spec.addon || spec.addonKey || spec.list || spec.every;
    if (!listed && !spec.fixedSort) bits.push(parts.names(SORTS, spec.sort ?? 'popular', (v) => { spec.sort = v; paintTools(); void load(); }, { cls: 'dw-names--sm', label: 'الترتيب' }).nav);
    if (!listed) {
      const f = parts.btn(`dw-side dw-filter${filtersOn() ? ' on' : ''}`, filtersOn() ? 'فلترة، مفعّلة' : 'فلترة', openFilters);
      f.innerHTML = glyph('filter', { size: 20 });
      bits.push(f);
    }
    tools.replaceChildren(...bits);
  }

  function paintHead() {
    // صورة اختارها لكتالوجه: هي رأس صفحته. رسم مربع أو شعار (SVG) يظهر كاملًا، لا مقصوصًا
    if (spec.art?.mark) { const m = Object.assign(el('img', 'dw-head-mark'), { src: spec.art.src, alt: '', referrerPolicy: 'no-referrer' }); headSrc = spec.art.src; head.replaceChildren(m); return; }
    const face = spec.art ? { src: spec.art.src, at: '50% 50%' } : spec.genre ? faceOf(feed(), spec.world, spec.genre) : null;
    const first = spec.items?.find((x) => x.wide) ?? null;
    const src = face?.src ?? first?.wide ?? null;
    headSrc = src;
    if (!src) return;
    win.set(src, face?.at ?? '50% 30%');
  }

  function build() {
    const page = q('discoverList');
    head = el('div', 'dw-head-art');
    win = parts.still(head);
    headSrc = null;
    const top = el('header', 'dw-head');
    const back = parts.btn('dw-back', 'رجوع', ctx.back);
    back.innerHTML = glyph('back', { size: 24 });
    const copy = el('div', 'dw-head-copy');
    if (spec.note) copy.append(el('p', 'dw-why', spec.note));
    const h = el('h1', 'dw-title', spec.title);
    h.dir = 'auto';
    copy.append(h);
    // الكتالوج من عالم واحد بطبيعته؛ التصنيف وحده يعبر العوالم
    if (set) {
      const names = [...(set.view === 'rows' || (set.all && set.parts.length > 1) ? [['all', 'الكل']] : []), ...set.parts.map((p, i) => [String(i), p.title])];
      setNav = parts.names(names, tab, pickTab, { cls: 'dw-set-names', label: 'كتالوجات المجلد' });
      for (const b of setNav.nav.children) b.dir = 'auto';
      if (names.length > 1) copy.append(setNav.nav);
    } else if (spec.genre) {
      const has = WORLDS.filter(([w]) => GENRES[w].includes(spec.genre));
      const nav = parts.names(has, spec.world, (w) => { if (w === spec.world) return; const dir = has.findIndex(([k]) => k === w) > has.findIndex(([k]) => k === spec.world) ? 1 : -1; spec.world = w; if (spec.pick) spec.pick.also = []; nav.set(w); page.dataset.world = w; paintHead(dir); void load(); }, { label: 'العالم' });
      if (has.length > 1) copy.append(nav.nav);
    }
    top.append(head, el('div', 'dw-shade'), back, copy);
    tools = el('div', 'dw-tools');
    grid = el('div', 'dw-grid');
    tail = el('div', 'dw-tail');
    page.dataset.world = spec.world;
    page.replaceChildren(top, tools, grid, tail);
    paintHead();
    paintTools();
  }

  /** صفوف المجلد: عنوان كل كتالوج وأعماله، ويُطلب حين يقترب من الشاشة. تُبنى مرة، والرجوع إليها من تبويب يجدها كما تركها. */
  function buildShelves() {
    const box = el('div', 'dw-shelves');
    set.parts.forEach((part, i) => {
      const s = parts.section('dw-shelf', part.title, { more: () => pickTab(String(i)) });
      s.querySelector('h2').dir = 'auto';
      s.dataset.part = String(i);
      const rail = el('div', 'dw-rail');
      rail.dataset.shelf = 'cover';
      rail.append(...parts.skeleton(5, 'dw-po'));
      s.append(rail);
      const fill = async () => {
        try {
          const items = unique((await pull(part, 1)).items).slice(0, 24);
          await new Promise((r) => afterMotion(q('discoverList'), r));
          if (!s.isConnected && shelves !== box) return;
          if (!items.length) return void rail.replaceWith(parts.note('لا أعمال فيها الآن', ''));
          if (!headSrc && items.some((x) => x.wide)) { spec.items = items; paintHead(); }
          const nodes = items.map((x) => parts.poster(x, open, { key: `shelf${i}` }));
          rail.replaceChildren(...nodes);
          reveal(nodes.slice(0, 4));
        } catch (error) {
          rail.replaceWith(parts.note(error?.code === 'gone' ? 'إضافته غير مثبّتة أو موقوفة' : 'تعذّر جلبه', '', error?.code === 'gone' ? undefined : { label: 'أعد المحاولة', run: () => { s.replaceChildren(s.firstChild, rail); void fill(); } }));
        }
      };
      s.fill = fill;
      box.append(s);
    });
    const near = globalThis.IntersectionObserver ? new IntersectionObserver((list) => { for (const e of list) if (e.isIntersecting) { near.unobserve(e.target); void e.target.fill(); } }, { rootMargin: '600px 0px' }) : null;
    for (const s of box.children) if (near) near.observe(s); else void s.fill();
    return box;
  }

  async function load() {
    const mine = ++token;
    const next = puller(spec), want = spec;
    io?.disconnect();
    if (spec.rows) {
      shelves ??= buildShelves();
      grid.classList.remove('is-held');
      tail.replaceChildren();
      const show = () => { grid.replaceChildren(shelves); grid.classList.add('dw-grid--rows'); };
      if (grid.childElementCount) parts.join(grid, show); else show();
      return;
    }
    if (grid.classList.contains('dw-grid--rows')) { grid.classList.remove('dw-grid--rows'); grid.replaceChildren(); }
    // تبديل عالم أو ترتيب: الشبكة تخفت وتبقى حتى يصل بديلها، فيمشي المشترك إلى مكانه. الهيكل لأول فتح وحده
    const held = Boolean(grid.querySelector('[data-ref]'));
    grid.classList.toggle('is-held', held);
    if (!held) grid.replaceChildren(...parts.skeleton(12));
    tail.replaceChildren();
    const seen = new Set();
    let page = 0, busy = false, done = false, tries = 0, retry = 0;
    /** مشهد عريض ثم اثنا عشر غلافًا، من أعمال الصفحة نفسها: لا عمل يتكرر، والصف لا يبقى ناقصًا. */
    const lay = (items) => {
      const rest = [...items], out = [];
      while (rest.length) {
        // عمل مشهد الصفحة لا يتكرر مشهدًا تحته مباشرة
        const i = rest.slice(0, EVERY).findIndex((x) => x.wide && !(rest.length === items.length && x.wide === headSrc));
        if (i >= 0 && rest.length > 3) out.push(parts.wide(rest.splice(i, 1)[0], open, { key: 'grid' }));
        out.push(...rest.splice(0, EVERY).map((x) => parts.poster(x, open, { kind: want.world === 'all', key: 'grid' })));
      }
      return out;
    };
    const more = async () => {
      if (busy || done || mine !== token) return;
      busy = true;
      try {
        let items = [], hops = 0;
        // الفلاتر قد تُسقط صفحة كاملة: نتابع قليلًا قبل أن نقول لا نتائج
        while (!items.length && !done && hops < 4) {
          page += 1; hops += 1;
          const r = await next();
          if (mine !== token) return;
          items = unique(r.items, seen);
          items.forEach((x) => seen.add(x.ref));
          done = !r.hasNext;
        }
        if (page === hops) {
          // قائمة بلا مشهد معروف سلفًا (كتالوج إضافة): أول عمل له مشهد يحمل رأس الصفحة
          if (!headSrc && items.some((x) => x.wide)) { spec.items = items; paintHead(); }
        }
        // النتائج تُبنى بعد أن تصل الصفحة: بناؤها في منتصف الحركة كان يقطع إطاراتها
        await new Promise((r) => afterMotion(q('discoverList'), r));
        if (mine !== token) return;
        const nodes = lay(items);
        const first = page === hops;
        if (first && held) { grid.classList.remove('is-held'); parts.join(grid, () => grid.replaceChildren(...nodes)); } else { if (first) grid.replaceChildren(); grid.append(...nodes); if (first) reveal(nodes.slice(0, 8)); }
        if (!grid.childElementCount) { grid.replaceChildren(); tail.replaceChildren(parts.note(spec.list || spec.addon || spec.addonKey || spec.every ? 'لا أعمال فيها الآن' : 'لا أعمال بهذه الشروط', spec.list ? 'تظهر هنا أعمالك حين تضيفها.' : spec.addon ? 'لم ترسل الإضافة أعمالًا لهذا الكتالوج.' : 'خفّف الفلاتر، أو جرّب عالمًا آخر.', filtersOn() ? { label: 'امسح الفلاتر', run: () => { spec.pick = null; paintTools(); void load(); } } : null)); done = true; }
      } catch (error) {
        if (mine !== token) return;
        page -= 1;
        grid.classList.remove('is-held');
        // إضافة حُذفت أو أُوقفت: لا تنفع الإعادة، والبقية في تبويباتها
        if (error?.code === 'gone') { if (!seen.size) grid.replaceChildren(); tail.replaceChildren(parts.note('إضافته غير مثبّتة أو موقوفة', 'ثبّتها من «الإضافات»، فترجع أعماله هنا.')); done = true; return; }
        if (!seen.size) grid.replaceChildren();
        const again = () => { clearTimeout(retry); if (mine !== token) return; tail.replaceChildren(); busy = false; void more(); };
        // المصدر مزدحم لحظات (حد الطلبات لعنوان الجوال المشترك): نعيد وحدنا، ومن أراد لا ينتظر
        const wait = Math.min(60_000, Math.max(4000, (error?.retryAt ?? 0) - Date.now()));
        tail.replaceChildren(tries < 4
          ? parts.note('المصدر مزدحم الآن', 'نعيد المحاولة وحدنا بعد لحظات.', { label: 'أعد الآن', run: again })
          : parts.note('تعذّر الجلب', 'تحقّق من الاتصال ثم أعد المحاولة.', { label: 'أعد المحاولة', run: () => { tries = 0; again(); } }));
        if (tries < 4) { tries += 1; retry = setTimeout(again, wait); globalThis.addEventListener?.('online', again, { once: true }); }
        return;
      } finally { busy = false; }
      // صفحة غادرها إلى عمل: لا تكمل خلفه. كان موضعها المخفي يُقرأ صفرًا فتُجلب كل صفحات التصنيف دفعة، مئة طلب
      if (!done && mine === token && ctx.currentPage() === 'discoverList' && tail.getBoundingClientRect().top < innerHeight + 700) void more();
    };
    io = globalThis.IntersectionObserver ? new IntersectionObserver((e) => { if (e.some((x) => x.isIntersecting)) void more(); }, { rootMargin: '700px 0px' }) : null;
    await more();
    if (mine === token && tail.isConnected) io?.observe(tail);
  }

  return {
    open(next) {
      set = next.set ?? null;
      shelves = null;
      setNav = null;
      tab = set && !(set.view === 'rows' || (set.all && set.parts.length > 1)) ? '0' : 'all';
      spec = { sort: 'popular', ...next, ...(set ? { ...partOf(tab), title: next.title, art: next.art, note: next.note } : {}) };
      build();
      ctx.showPage('discoverList');
      void load();
    },
    destroy() { token += 1; io?.disconnect(); },
  };
}
