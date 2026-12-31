/**
 * صفحة تصنيف أو كتالوج: مشهد باسمه، والعوالم تحته، وثلاثة ترتيبات، ثم شبكة بلا نهاية يكسرها مشهد عريض كل بضعة
 * صفوف. التصنيف نفسه في عالم آخر بلمسة، بلا مغادرة الصفحة.
 */
import { GENRES, browse, faceOf, unique } from '../../lib/discover-feed.js';
import { createJoint, knownRatio, ratioOf } from '../shared-element.js';
import { reveal } from '../motion-system.js';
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
  const filtersOn = () => Boolean(spec.pick && (spec.pick.year || spec.pick.score || spec.pick.status || spec.pick.also?.length));

  /** وصف الطلب من الوصف الأصلي وما اختاره المستخدم فوقه. */
  function request() {
    const p = spec.pick ?? {};
    const genres = [...(spec.genre ? [spec.genre] : []), ...(p.also ?? [])];
    return { ...spec, filters: { ...(spec.filters ?? {}), ...(genres.length ? { genres } : {}), ...yearRange(p.year), ...(p.score ? { minScore: Number(p.score) } : {}), ...(p.status && spec.world !== 'cinema' ? { status: p.status } : {}) } };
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
    if (!spec.addon && !spec.list && !spec.fixedSort) bits.push(parts.names(SORTS, spec.sort ?? 'popular', (v) => { spec.sort = v; paintTools(); void load(); }, { cls: 'dw-names--sm', label: 'الترتيب' }).nav);
    if (!spec.addon && !spec.list) {
      const f = parts.btn(`dw-side dw-filter${filtersOn() ? ' on' : ''}`, filtersOn() ? 'فلترة، مفعّلة' : 'فلترة', openFilters);
      f.innerHTML = glyph('filter', { size: 20 });
      bits.push(f);
    }
    tools.replaceChildren(...bits);
  }

  function paintHead(dir = 1) {
    // صورة اختارها لكتالوجه: هي رأس صفحته. رسم مربع أو شعار (SVG) يظهر كاملًا، لا مقصوصًا
    if (spec.art?.mark) { const m = Object.assign(el('img', 'dw-head-mark'), { src: spec.art.src, alt: '', referrerPolicy: 'no-referrer' }); headSrc = spec.art.src; head.replaceChildren(m); return; }
    const face = spec.art ? { src: spec.art.src, at: '50% 50%' } : spec.genre ? faceOf(feed(), spec.world, spec.genre) : null;
    const first = spec.items?.find((x) => x.wide) ?? null;
    const src = face?.src ?? first?.wide ?? null;
    headSrc = src;
    if (!src) return;
    const [x, y] = (face?.at ?? '50% 30%').split(' ').map((v) => parseFloat(v) / 100);
    const put = (a) => {
      if (headSrc !== src || !win) return;
      const at = { id: src, image: { src, a: a ?? 1.78, x, y }, place: (n) => { n.className = 'jt dw-jt is-full'; }, rest: { r: 0, bleed: 30 } };
      // العالم الآخر: الرأس نفسه ينقلب إلى مشهده الجديد
      if (win.spec) win.go(at, { turn: dir * 26, dip: 0.18, lift: 80 }); else win.show(at);
    };
    const a = knownRatio(src);
    if (a) put(a); else { if (!win.spec) put(null); void ratioOf(src).then((r) => { if (win?.spec?.id === src) win.spec.image.a = r ?? 1.78; else put(r); }); }
  }

  function build() {
    const page = q('discoverList');
    win?.destroy();
    head = el('div', 'dw-head-art');
    win = createJoint(head, { className: 'dw-jt' });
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
    if (spec.genre) {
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

  async function load() {
    const mine = ++token;
    const want = request();
    io?.disconnect();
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
          const r = spec.addon ? await loadCatalog(spec.addon, spec.world).then((list) => ({ items: list, hasNext: false })) : spec.list ? { items: spec.list, hasNext: false } : await browse(want, page);
          if (mine !== token) return;
          items = unique(r.items, seen);
          items.forEach((x) => seen.add(x.ref));
          done = !r.hasNext;
        }
        if (page === hops) {
          // قائمة بلا مشهد معروف سلفًا (كتالوج إضافة): أول عمل له مشهد يحمل رأس الصفحة
          if (!headSrc && items.some((x) => x.wide)) { spec.items = items; paintHead(); }
        }
        const nodes = lay(items);
        const first = page === hops;
        if (first && held) { grid.classList.remove('is-held'); parts.join(grid, () => grid.replaceChildren(...nodes)); } else { if (first) grid.replaceChildren(); grid.append(...nodes); if (first) reveal(nodes.slice(0, 8)); }
        if (!grid.childElementCount) { grid.replaceChildren(); tail.replaceChildren(parts.note(spec.list || spec.addon ? 'لا أعمال فيها الآن' : 'لا أعمال بهذه الشروط', spec.list ? 'تظهر هنا أعمالك حين تضيفها.' : spec.addon ? 'لم ترسل الإضافة أعمالًا لهذا الكتالوج.' : 'خفّف الفلاتر، أو جرّب عالمًا آخر.', filtersOn() ? { label: 'امسح الفلاتر', run: () => { spec.pick = null; paintTools(); void load(); } } : null)); done = true; }
      } catch (error) {
        if (mine !== token) return;
        page -= 1;
        grid.classList.remove('is-held');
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
      if (!done && mine === token && tail.getBoundingClientRect().top < innerHeight + 700) void more();
    };
    io = globalThis.IntersectionObserver ? new IntersectionObserver((e) => { if (e.some((x) => x.isIntersecting)) void more(); }, { rootMargin: '700px 0px' }) : null;
    await more();
    if (mine === token && tail.isConnected) io?.observe(tail);
  }

  return {
    open(next) {
      spec = { sort: 'popular', ...next };
      build();
      ctx.showPage('discoverList');
      void load();
    },
    destroy() { token += 1; io?.disconnect(); win?.destroy(); },
  };
}
