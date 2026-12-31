/**
 * «اكتشف» الواحد: عالم للأنمي والمانجا والسينما في صفحة واحدة. مشهد افتتاحي، ثم الجديد الآن، والتصنيفات بمشاهد
 * مختارة، والقمة، وما يشبه ما تتابعه، و«اختر لي»، والكتالوجات (فانتارا وإضافاتك). تبديل العالم في مكانه.
 *
 * كل مقطع بتركيب مختلف عمدًا: لا رف أغلفة يتكرر. والبحث صفحة وحده (search.js).
 */
import { catalogKey, catalogChoices, loadAddonCatalog, readAddonRows } from '../../lib/addon-rows.js';
import { GENRES, catalogsOf, faceOf, fresh, fromCinema, loadFeed, related, savedFeed, unique, worldOf } from '../../lib/discover-feed.js';
import { mountDepth } from '../depth.js';
import { ratioOf, knownRatio, track } from '../shared-element.js';
import { DUR, SHIFT, reduced, reveal } from '../motion-system.js';
import { agoAr } from '../updates-view.js';
import { createBrowse } from './browse.js';
import { KIND, WORLDS, createParts } from './parts.js';
import { createPick } from './pick.js';
import { createRoutes, imageIn, poseOn } from './routes.js';
import { createScene } from './scene.js';
import { createSummit } from './summit.js';

const WORLD_KEY = 'vantara.discover.world.v1';
export const DICE = '<svg class="icon" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 7h3.2c1.6 0 3 .8 3.900 2.100l3.800 5.800A4.600 4.600 0 0 0 17.800 17H21"/><path d="M3 17h3.200c1.600 0 3-.8 3.900-2.100M13.900 9.100A4.600 4.600 0 0 1 17.800 7H21"/><path d="m18.500 4.300 2.700 2.700-2.700 2.700M18.500 14.300l2.700 2.700-2.700 2.700"/></svg>';

/** عمل أنمي من إضافة: صفحته بمعرّف AniList، وقد يُربط حين يُفتح. */
const fromAddonAnime = (m) => ({ kind: 'anime', ref: typeof m.id === 'number' ? `anime:${m.id}` : `addon:${m.id}`, n: m.id, addonWork: typeof m.id === 'number' ? null : m, title: m.title, cover: m.poster, small: m.poster, wide: m.banner, logo: m.logo, color: null, genres: (m.genres ?? []).slice(0, 5), score: m.score ?? null, year: m.year ?? null, form: 'أنمي', count: null, status: null, popularity: 0, text: m.description ?? '' });

export function createDiscoverWorld(ctx) {
  const { el, glyph, q, genreAr, sync } = ctx;
  const parts = createParts({ el, glyph, genreAr });
  let world = 'all';
  try { const v = localStorage.getItem(WORLD_KEY); if (WORLDS.some(([w]) => w === v)) world = v; } catch { /* */ }
  let feed = null, ui = null, bodySig = '', offDepth = null, watcher = null, loading = false, failed = false;
  const routes = createRoutes({ root: ctx.root, page: q });
  /** يفتح العمل من حيث لمسته: الغلاف أو المشهد نفسه يعبر إلى صفحته، ويرجع إلى مكانه. */
  const open = (x, node = null) => { routes.toWork(() => sourceOf(x, node)); ctx.openItem(x); };
  /** ما فوق المشهد (تظليله ونصه): يخرج معه ويخفت، فلا يختفي الشعار فجأة ولا يسطع المشهد دفعة. */
  function coverOf(node) {
    const over = node.closest('.dw-scene, .dw-stage, .dw-best-b');
    if (!over) return null;
    const copy = () => {
      const wrap = el('div', 'dw'), box = el('div', `jt-over ${over.className}`);
      box.dataset.kind = over.dataset.kind ?? '';
      wrap.append(box);
      for (const n of over.querySelectorAll(':scope > .dw-shade, :scope > .dw-lift, :scope > .dw-veil, :scope > .dw-best-side, :scope > .dw-stage-info')) box.append(n.cloneNode(true));
      return wrap;
    };
    // النص الحقيقي يختفي ما دام المشهد الطائر يحمل نسخته: الشعار والزر لا يُريان مرتين
    copy.real = [...over.querySelectorAll(':scope > .dw-lift, :scope > .dw-best-side, :scope > .dw-stage-info')];
    return copy;
  }
  function sourceOf(x, node) {
    if (!node?.isConnected) return null;
    const wide = x.wide && knownRatio(x.wide) ? { src: x.wide, a: knownRatio(x.wide), x: 0.5, y: 0.3 } : null;
    if (node.joint) { const s = node.joint.source(); return s && { ...s, wide, veil: coverOf(node) }; }
    const art = node.querySelector('[data-join-art]') ?? node, image = imageIn(art);
    return image && { node: art, image, wide, pose: poseOn(art) };
  }
  const shared = {
    ...ctx, parts, open, routes, dice: DICE, random: ctx.random ?? Math.random, feed: () => (feed ??= savedFeed()),
    back: () => ctx.goBack(), openPick: () => pick.open(world, { now: true, fan: ui?.body.querySelector('.dw-fan') ?? null }),
    loadCatalog: (choice, world) => loadAddonCatalog(choice, ctx.addonRuntime, { section: world }).then((l) => unique(l.map((m) => (world === 'anime' && !/^tt\d+$/.test(m.id) ? fromAddonAnime(m) : fromCinema(m))).filter(Boolean))),
  };
  const browse = createBrowse(shared);
  const pick = createPick(shared);
  const scene = createScene(shared);
  const { section } = parts;
  const summit = createSummit({ el, parts, open, onMore: () => browse.open({ world, title: 'الأعلى تقييمًا', sort: 'score', fixedSort: true, items: summit.items() }) });

  // ───── المقاطع ─────
  /** الجديد الآن: لقطات عريضة، والغلاف يطل من الزاوية (لغة «آخر المشاهدات» في مكتبتي). الأولى أكبر على الكمبيوتر. */
  function latest(items) {
    const s = section('dw-latest', 'آخر التحديثات', { more: () => ctx.openUpdates(world === 'all' ? 'anime' : world) });
    // المانجا غلاف كتاب لا لقطة شاشة: لا صورة عريضة لها، فكان مكانها أسود (المالك، 31 ديسمبر 2026)
    if (world === 'manga') {
      const rail = el('div', 'dw-rail');
      for (const x of items) {
        const b = parts.btn('dw-po', null, () => open(x, b)), art = el('span', 'dw-art2'), line = el('span', 'dw-sub');
        b.dataset.kind = x.kind;
        b.dataset.ref = x.ref;
        ctx.mangaCover(art, x);
        line.append(el('b', null, `الفصل ${x.unit}`), el('span', null, agoAr(x.at)));
        b.append(art, parts.text('span', 'dw-t', x.title), line);
        rail.append(b);
      }
      s.append(rail);
      return s;
    }
    const row = el('div', 'dw-stills');
    for (const x of items) {
      const b = parts.btn('dw-still', null, () => open(x, b));
      b.dataset.kind = x.kind;
      b.dataset.join = `still:${x.ref}`;
      const art = el('span', 'dw-still-art');
      art.dataset.joinArt = '';
      void ratioOf(x.wide);
      const cover = el('span', 'dw-still-cover');
      if (x.kind === 'manga') { ctx.mangaCover(cover, x); art.append(parts.light(x.small ?? x.cover)); }
      else { art.append(parts.pic(x.wide ?? x.cover, '', { fallback: x.cover, at: x.wide ? null : '50% 22%' })); cover.append(parts.pic(x.small ?? x.cover)); }
      const info = el('span', 'dw-still-info');
      const line = el('span', 'dw-sub');
      line.append(el('b', null, x.kind === 'manga' ? `الفصل ${x.unit}` : x.unit ? `الحلقة ${x.unit}` : 'جديد'), el('span', null, agoAr(x.at)));
      info.append(parts.text('b', 'dw-t', x.title), line);
      b.append(art, cover, info);
      row.append(b);
    }
    s.append(row);
    return s;
  }

  /** التصنيفات: فسيفساء غير متساوية، والاسم كبير على مشهده. الباقي أسماء تحتها. */
  function genres() {
    const list = GENRES[world];
    const s = section('dw-genres', 'التصنيفات');
    const box = el('div', 'dw-mosaic');
    list.slice(0, 10).forEach((g) => {
      const face = faceOf(feed, world, g);
      const art = el('span', 'dw-door-art'), name = el('span', 'dw-door-t', genreAr(g));
      const b = parts.btn('dw-door', null, () => { routes.toHead(b, { art, label: name }); browse.open({ world, genre: g, title: genreAr(g) }); });
      b.dataset.join = `genre:${g}`;
      art.dataset.joinArt = '';
      name.dataset.joinText = '';
      b.append(art, name);
      if (face) { art.append(parts.pic(face.src, '', { at: face.at })); void ratioOf(face.src); }
      box.append(b);
    });
    s.append(box);
    if (list.length > 10) {
      const rest = el('div', 'dw-rest');
      for (const g of list.slice(10)) { const b = parts.btn('dw-rest-b', null, () => browse.open({ world, genre: g, title: genreAr(g) })); b.textContent = genreAr(g); rest.append(b); }
      s.append(rest);
    }
    return s;
  }

  function because(r) {
    const s = section('dw-because');
    const x = r.seed;
    const back = el('div', 'dw-because-art');
    back.append(parts.pic(x.kind === 'manga' ? x.wide ?? x.small : x.wide ?? x.cover, '', { fallback: x.small }));
    const head = parts.btn('dw-because-head', null, () => open(x, back));
    head.append(el('span', 'dw-why', x.kind === 'manga' ? 'لأنك تقرأ' : 'لأنك تتابع'), parts.text('span', 'dw-because-t', x.title));
    const row = el('div', 'dw-rail');
    row.dataset.shelf = 'cover';
    row.append(...r.items.map((i) => parts.poster(i, open, { key: 'like' })));
    s.append(back, head, row);
    return s;
  }

  /** «اختر لي»: مروحة أغلفة على سواد، وزر واحد. */
  function chance(pool) {
    const s = section('dw-chance');
    const fan = el('div', 'dw-fan');
    fan.setAttribute('aria-hidden', 'true');
    const step = Math.max(1, Math.floor(pool.length / 7));
    fan.items = Array.from({ length: 7 }, (_, i) => pool[(i * step + 3) % pool.length]);
    fan.items.forEach((x, i) => { const c = el('span'); c.dataset.kind = x.kind; c.dataset.join = `fan:${i}`; c.dataset.joinArt = ''; c.style.setProperty('--i', String(i - 3)); c.append(parts.pic(x.cover, '', { fallback: x.small })); fan.append(c); });
    const copy = el('div', 'dw-chance-copy');
    copy.dataset.join = 'chance';
    const go = parts.btn('dw-btn dw-btn--go', null, () => pick.open(world, { now: true, fan }));
    go.innerHTML = `${DICE}<span>اختر لي</span>`;
    copy.append(el('h2', null, 'محتار؟'), el('p', null, `عمل واحد من ${countWorld()}، ما هو في مكتبتك.`), go);
    s.append(fan, copy);
    return s;
  }
  const countWorld = () => (world === 'all' ? 'العوالم الثلاثة' : world === 'cinema' ? 'السينما' : `ال${KIND[world]}`);

  /** باب كتالوج: ثلاثة أغلفة واقفة، والاسم كبير. */
  function catalogDoor(c, run) {
    const b = parts.btn('dw-cat', null, () => { routes.toHead(b, { art: covers.firstChild, label: name }); run(); });
    b.dataset.join = `cat:${c.title}`;
    const covers = el('span', 'dw-cat-covers');
    for (const x of c.items.slice(0, 3)) { const p = el('span'); p.dataset.kind = x.kind; p.append(parts.pic(x.small ?? x.cover, '', { fallback: x.cover })); covers.append(p); }
    const t = el('span', 'dw-cat-t');
    const name = parts.text('b', null, c.title);
    t.append(name, el('span', null, c.note ?? ''));
    b.append(t, covers);
    return b;
  }
  function catalogs() {
    const list = catalogsOf(feed, world);
    if (!list.length) return null;
    const s = section('dw-cats', 'الكتالوجات');
    const box = el('div', `dw-cat-grid${list.length === 4 ? ' is-four' : ''}`);
    box.append(...list.map((c) => catalogDoor(c, () => browse.open({ ...c, fixedSort: Boolean(c.sort) }))));
    s.append(box);
    return s;
  }
  /**
   * كتالوجات الإضافات: ما اخترته في الإعدادات أولًا، ثم بقية ما تعلنه إضافاتك. أسماء بلا طلب: الكتالوج يُجلب من
   * الإضافة حين تفتحه وحده، فصفحة اكتشف لا تتأخر بإضافة بطيئة.
   */
  async function addonCatalogs(slot) {
    if (world === 'anime' || world === 'manga') return;
    try {
      const runtime = await ctx.addonRuntime();
      await runtime.ready;
      const chosen = readAddonRows(ctx.account());
      const rank = (c) => { const i = chosen.indexOf(c.key ?? catalogKey(c.addonKey, c.type, c.id)); return i < 0 ? 99 : i; };
      const list = catalogChoices(runtime.registry.list()).sort((a, b) => rank(a) - rank(b));
      if (!list.length || !slot.isConnected) return;
      const s = section('dw-addons', 'من إضافاتك');
      const box = el('div', 'dw-addon-list');
      for (const c of list.slice(0, 12)) {
        const b = parts.btn('dw-addon', null, () => browse.open({ world: 'cinema', title: c.title, note: c.addonName, addon: c }));
        b.append(parts.text('b', null, c.title), el('span', null, [c.type === 'series' ? 'مسلسلات' : 'أفلام', c.addonName !== c.title ? c.addonName : null].filter(Boolean).join(' · ')));
        b.insertAdjacentHTML('beforeend', glyph('chevron', { size: 18 }));
        box.append(b);
      }
      s.append(box);
      slot.replaceWith(s);
    } catch { /* محرك الإضافات غير متاح هنا: لا مقطع */ }
  }

  /** بذور «لأنك تتابع»: آخر ما فتحته أو أضفته من هذا العالم، من بيانات الجهاز وحدها. */
  async function becauseYou(slots) {
    const seeds = ctx.seeds().filter((x) => world === 'all' || x.kind === world);
    const picks = world === 'all' ? ['anime', 'cinema', 'manga'].map((k) => seeds.find((x) => x.kind === k)).filter(Boolean).slice(0, 2) : seeds.slice(0, 2);
    const mine = world;
    let i = 0;
    for (const seed of picks) {
      const r = await related(seed).catch(() => null);
      if (!r || mine !== world || !slots[i]?.isConnected) continue;
      slots[i].replaceWith(because(r));
      i += 1;
    }
  }

  // ───── الرسم ─────
  function paintBody({ turning = false, dir = 1 } = {}) {
    const w = worldOf(feed, world);
    const hero = w.hero.filter((x) => x.kind === 'manga' || x.wide).slice(0, 7);
    if (hero.length) scene.set(hero, dir);
    // تحديثات الجهاز تدخل في التوقيع: وصلت بعد الرسم الأول فتُرسم في مكانها (refreshNews)، لا تغيب حتى فتح آخر
    const own = ctx.updates(world);
    const sig = `${world}|${feed?.at ?? 0}|${own.map((x) => `${x.ref}#${x.unit}`).join()}`;
    if (sig === bodySig && ui.body.childElementCount) return;
    bodySig = sig;
    const slotFor = [el('i', 'dw-slot'), el('i', 'dw-slot')], slotAdd = el('i', 'dw-slot');
    const news = unique([...own, ...w.latest].sort((a, b) => (b.at ?? 0) - (a.at ?? 0))).slice(0, 10);
    // الصدارة لأشهر ما له مشهد عريض: غلاف طولي ممدود في لقطة كبيرة يبدو خطأً
    const lead = news.indexOf(news.filter((x) => x.wide).sort((a, b) => (b.popularity ?? 0) - (a.popularity ?? 0))[0]);
    if (lead > 0) news.unshift(...news.splice(lead, 1));
    const top = w.top.filter((x) => x.score).slice(0, 7);
    const blocks = [
      news.length >= 3 ? latest(news) : null, genres(), top.length ? summit.node : null, slotFor[0],
      w.pool.length > 6 ? chance(unique([...w.top, ...w.pool]).slice(0, 14)) : null, slotFor[1], catalogs(), slotAdd,
    ].filter(Boolean);
    if (turning) crossBody(blocks); else ui.body.replaceChildren(...blocks);
    if (top.length) summit.set(top);
    watchSections(blocks);
    void becauseYou(slotFor);
    void addonCatalogs(slotAdd);
  }
  /** المقطع يظهر مرة حين تصل إليه (M07)، لا كلها دفعة واحدة وهي تحت الشاشة. */
  function watchSections(blocks) {
    watcher?.disconnect();
    if (!globalThis.IntersectionObserver) return;
    watcher = new IntersectionObserver((entries) => {
      const seen = entries.filter((e) => e.isIntersecting).map((e) => e.target);
      for (const n of seen) watcher.unobserve(n);
      reveal(seen);
    }, { rootMargin: '0px 0px -8% 0px' });
    // ما أمامك الآن دخل بالوصل: لا يدخل مرة ثانية
    for (const b of blocks) if (b.matches('.dw-sec') && !(crossed && b.getBoundingClientRect().top < innerHeight)) watcher.observe(b);
    crossed = false;
  }
  let crossed = false;
  /**
   * من عالم إلى عالم والصفحة واحدة: ما يبقى (التصنيف نفسه، العمل نفسه) يمشي إلى مكانه الجديد، والقديم يغوص مقطعًا
   * مقطعًا، والجديد يدخل بعده بترتيبه. والمقطع الذي أمامك يبقى أمامك.
   */
  function crossBody(blocks) {
    const body = ui.body, old = [...body.children].filter((n) => !blocks.includes(n) && !n.classList.contains('dw-was'));
    for (const n of body.querySelectorAll(':scope > .dw-was')) n.remove();
    const line = 130;
    const anchor = [...body.children].find((n) => n.matches('.dw-sec') && n.getBoundingClientRect().bottom > line);
    const inBody = anchor && anchor.getBoundingClientRect().top < line + 40;
    const cls = anchor && [...anchor.classList].find((c) => c !== 'dw-sec'), headTop = (n) => (n?.querySelector('.dw-sh') ?? n)?.getBoundingClientRect().top, was = headTop(anchor);
    const bodyTop = body.getBoundingClientRect().top;
    const layer = el('div', 'dw-was');
    layer.setAttribute('aria-hidden', 'true');
    layer.inert = true;
    parts.join(body, () => {
      const tops = old.map((n) => n.offsetTop);
      if (!reduced()) {
        const keys = new Set(blocks.flatMap((b) => [...b.querySelectorAll('[data-join]')].map((n) => n.dataset.join)));
        old.forEach((n, i) => {
          for (const k of n.querySelectorAll('[data-join]')) { if (keys.has(k.dataset.join)) k.classList.add('jt-wait'); k.removeAttribute('data-join'); }
          Object.assign(n.style, { position: 'absolute', insetInline: '0', top: `${tops[i]}px` });
        });
        layer.append(...old);
      }
      body.replaceChildren(...blocks);
      if (inBody && cls) {
        const now = body.querySelector(`:scope > .${cls}`);
        if (now) scrollBy({ top: headTop(now) - was, behavior: 'instant' });
      }
      if (layer.childElementCount) { layer.style.top = `${bodyTop - body.getBoundingClientRect().top}px`; body.append(layer); }
    }, { leave: false });
    crossed = true;
    const seen = [...layer.children].filter((n) => { const b = n.getBoundingClientRect(); return b.bottom > 0 && b.top < innerHeight && b.height > 0; });
    if (!seen.length) return void layer.remove();
    track(seen.map((n, i) => { const d = Math.min(0.5, i * 0.14); return [n, [{ opacity: 1, transform: 'perspective(1400px) translate3d(0px, 0px, 0px)', offset: 0 }, { opacity: 1, transform: 'perspective(1400px) translate3d(0px, 0px, 0px)', offset: d }, { opacity: 0, transform: 'perspective(1400px) translate3d(0px, -18px, -160px)', offset: d + 0.5 }, { opacity: 0, transform: 'perspective(1400px) translate3d(0px, -18px, -160px)', offset: 1 }]]; }), { ms: DUR.big + SHIFT.stagger * seen.length, onEnd: () => layer.remove() });
  }
  function paintEmpty() {
    if (feed) return;
    ui.root.dataset.state = failed ? 'failed' : 'loading';
    ui.body.replaceChildren(failed
      ? parts.note('تعذّر فتح العالم', 'تحقّق من الاتصال ثم أعد المحاولة.', { label: 'أعد المحاولة', run: () => { failed = false; void refresh(); } })
      : bootShelf());
    scene.boot(!failed);
  }
  /** أول فتح في العمر: هيكل بشكل الصفحة نفسها ومقاساتها، فلا يقفز شيء حين تصل. */
  function bootShelf() {
    const s = section('dw-latest', 'آخر التحديثات');
    const row = el('div', 'dw-stills');
    for (let i = 0; i < 5; i++) { const c = el('div', 'dw-still'); c.append(el('span', 'dw-still-art'), el('span', 'dw-still-cover')); row.append(c); }
    s.append(row);
    s.setAttribute('aria-busy', 'true');
    return s;
  }

  async function refresh() {
    if (loading) return;
    loading = true;
    paintEmpty();
    try {
      const had = Boolean(feed);
      const next = await loadFeed();
      failed = false;
      // والصفحة مرسومة بالمحفوظ: الجديد يدخل في الزيارة القادمة، ولا يتبدّل شيء تحت الإصبع
      feed = next;
      if (!had) { delete ui.root.dataset.state; scene.boot(false); paintBody(); }
    } catch { failed = !feed; paintEmpty(); } finally { loading = false; }
  }

  function setWorld(w) {
    if (w === world) return;
    const place = (k) => WORLDS.findIndex(([v]) => v === k), dir = place(w) > place(world) ? 1 : -1;
    world = w;
    try { localStorage.setItem(WORLD_KEY, w); } catch { /* */ }
    ui.worlds.set(w);
    ui.root.dataset.world = w;
    if (!feed) return;
    paintBody({ turning: true, dir });
  }

  function build() {
    const root = q('worldDiscover');
    root.classList.add('dw');
    root.dataset.world = world;
    const bar = el('header', 'dw-bar');
    const worlds = parts.names(WORLDS, world, setWorld, { cls: 'dw-worlds', label: 'العالم' });
    // البحث صفحة وحده (قرار المالك: «اكتشف غير البحث»): هنا بابه فقط
    const find = parts.btn('dw-side dw-find-open', 'بحث', () => { routes.toSearch(find); ctx.openSearch(); });
    find.innerHTML = glyph('search', { size: 22 });
    bar.append(el('i', 'dw-bar-bg'), el('h1', null, 'اكتشف'), worlds.nav, find);
    const body = el('div', 'dw-body');
    root.replaceChildren(bar, scene.host, body);
    ui = { root, bar, worlds, body };
  }

  function show() {
    if (!ui) build();
    feed ??= savedFeed();
    if (feed) paintBody();
    scene.refresh();
    if (!fresh(feed)) void refresh();
    offDepth ??= mountDepth('discover', 'scene', { hero: scene.host, scope: '.v35 #worldDiscover', styleId: 'discover-depth', spanOf: () => scene.host.offsetHeight, active: () => ctx.currentPage() === 'discover', hostOf: () => ui.root, prefix: 'dw' });
  }
  return {
    show,
    /** وصل جديد من محرك الجهاز: يُرسم ما دام أول الصفحة أمامك، وإلا في الدخول التالي. لا شيء يقفز تحت الإصبع. */
    refreshNews() { if (ui && feed && ctx.currentPage() === 'discover' && scrollY < innerHeight * 0.4) paintBody(); },
    enter(w) { if (WORLDS.some(([k]) => k === w)) { world = w; try { localStorage.setItem(WORLD_KEY, w); } catch { /* */ } if (ui) { ui.worlds.set(w); ui.root.dataset.world = w; } } ctx.showPage('discover'); },
    browse: (spec) => { browse.open({ title: spec.genre ? genreAr(spec.genre) : 'الكل', ...spec }); },
    /** كتالوج من الرئيسية: صورة بلاطته تكبر إلى رأس صفحته، وترجع إلى مكانها. */
    catalog: (spec, from = null) => { if (from && imageIn(from.art)) routes.toHead(from.node, from); browse.open(spec); },
    pick: (w) => pick.open(w ?? world, { now: true }),
    /** القشرة تعلن تبديل الصفحة قبله وبعده: الوصل بين الصفحات (routes.js). */
    leaving: (from, to, push) => routes.leaving(from, to, push), arrived: () => routes.arrived(),
    open,
    state: () => ({ world }),
    destroy() { watcher?.disconnect(); offDepth?.(); browse.destroy(); routes.destroy(); summit.destroy(); },
  };
}
