/**
 * «اكتشف» الواحد: عالم للأنمي والمانجا والسينما في صفحة واحدة. مشهد افتتاحي، ثم الجديد الآن، والتصنيفات بمشاهد
 * مختارة، والقمة، وما يشبه ما تتابعه، و«اختر لي»، والكتالوجات (فانتارا وإضافاتك). تبديل العالم في مكانه.
 *
 * كل مقطع بتركيب مختلف عمدًا: لا رف أغلفة يتكرر. والبحث صفحة وحده (search.js).
 */
import { arriving, whenArrived, whenStill } from '../arrival.js';
import { glyph } from '../icons.js';
import { addonPages } from '../../lib/addon-pages.js';
import { catalogKey, catalogChoices, readAddonRows } from '../../lib/addon-rows.js';
import { GENRES, catalogSpecs, catalogsOf, faceOf, fresh, kindScenes, loadFeed, readyFeed, related, savedFeed, unique, worldOf } from '../../lib/discover-feed.js';
import { MANGA_GROUPS } from '../../lib/manga-kinds.js';
import { mountDepth } from '../depth.js';
import { DUR, EASE, SHIFT, reduced, run } from '../motion-system.js';
import { agoAr } from '../updates-view.js';
import { createBrowse } from './browse.js';
import { KIND, WORLDS, createParts, wearCovers } from './parts.js';
import { createPick } from './pick.js';
import { createScene } from './scene.js';
import { createSummit } from './summit.js';

const WORLD_KEY = 'vantara.discover.world.v1';
export const DICE = glyph('shuffle', { size: 22 });

/** عمل واحد في البنر لكل سلسلة وكل صورة: موسمان متتاليان بالصورة نفسها يبدوان بنرًا لا يتحرك (Black Clover 2017 و2026). */
export function oncePerShow(list) {
  const seen = new Set();
  return list.filter((x) => {
    const base = String(x.title ?? '').toLowerCase().replace(/:\s.*$|\s-\s.*$|\b(?:the\s+)?(?:final\s+)?(?:season|part|cour)\b.*$|\b\d+(?:st|nd|rd|th)\b.*$|\s*\(?(?:19|20)\d\d\)?$|\s+\d+$/g, '').trim();
    const keys = [x.wide && `w:${x.wide}`, base && `${x.kind}:${base}`].filter(Boolean);
    if (keys.some((k) => seen.has(k))) return false;
    for (const k of keys) seen.add(k);
    return true;
  });
}

export function createDiscoverWorld(ctx) {
  const { el, glyph, q, genreAr, sync } = ctx;
  const parts = createParts({ el, glyph, genreAr });
  let world = 'all';
  try { const v = localStorage.getItem(WORLD_KEY); if (WORLDS.some(([w]) => w === v)) world = v; } catch { /* */ }
  let feed = null, ui = null, bodySig = '', offDepth = null, loading = false, failed = false;
  /** فتح العمل صفحة كأي صفحة: انتقالها في page-motion.js وحده. */
  const open = (x) => ctx.openItem(x);
  const shared = {
    ...ctx, parts, open, dice: DICE, random: ctx.random ?? Math.random, feed: () => (feed ??= savedFeed()),
    back: () => ctx.goBack(), openPick: () => pick.open(world, { now: true, fan: ui?.body.querySelector('.dw-fan') ?? null }),
    loadCatalog: addonPages(() => ctx.addonRuntime()),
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
      rail.dataset.shelf = '';
      for (const x of items) {
        const b = parts.btn('dw-po', null, () => open(x, b)), art = el('span', 'dw-art2'), line = el('span', 'dw-sub dw-sub--two');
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
      const b = parts.btn('dw-door', null, () => browse.open({ world, genre: g, title: genreAr(g) }));
      b.dataset.join = `genre:${g}`;
      art.dataset.joinArt = '';
      name.dataset.joinText = '';
      b.append(art, name);
      if (face) { art.append(parts.pic(face.src, '', { at: face.at })); }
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

  /** أنواعنا للمانجا وسنواتها: أبواب متساوية بمشاهد أعمالها، والباقي أسماء. مشاهدها تصل بطلب واحد في الشهر. */
  function mangaKinds() {
    const all = catalogSpecs(), show = globalThis.matchMedia?.('(min-width: 1100px)')?.matches ? 10 : 8;
    return MANGA_GROUPS.slice(0, 2).map(([group, title]) => {
      const list = all.filter((c) => c.group === group), s = section(`dw-genres dw-${group}`, title), box = el('div', 'dw-mosaic dw-even');
      const go = (c) => browse.open({ ...c, fixedSort: false });
      const doors = list.slice(0, show).map((c) => {
        const b = parts.btn('dw-door', null, () => go(c)), art = el('span', 'dw-door-art');
        b.append(art, el('span', 'dw-door-t', c.title));
        return { b, art, face: c.face };
      });
      box.append(...doors.map((d) => d.b));
      s.append(box);
      const rest = [...list.slice(show), ...(group === 'kinds' ? all.filter((c) => c.group === 'audience') : [])];
      if (rest.length) { const names = el('div', 'dw-rest'); for (const c of rest) { const b = parts.btn('dw-rest-b', null, () => go(c)); b.textContent = c.title; names.append(b); } s.append(names); }
      void kindScenes().then((faces) => { for (const d of doors) if (faces[d.face] && !d.art.childElementCount) d.art.append(parts.pic(faces[d.face], '', { at: '50% 30%' })); });
      return s;
    });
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
    const b = parts.btn('dw-cat', null, run);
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
  /** قسم لم تصل قائمته: بنره من بقية أعماله، ولا يبقى فيه عمل القسم الذي قبله (المالك: فيلم في بنر «مانجا»). */
  function heroOf(w) {
    const shows = (list) => oncePerShow(list.filter((x) => x.kind === 'manga' || x.wide)).slice(0, 7), top = shows(w.hero);
    return top.length ? top : shows(w.pool);
  }
  function paintBody({ turning = false, dir = 1 } = {}) {
    for (const list of Object.values(feed ?? {})) if (Array.isArray(list)) wearCovers(list, ctx.decidedCover);
    const w = worldOf(feed, world), hero = heroOf(w);
    scene.host.hidden = !hero.length;
    if (hero.length) scene.set(hero, dir);
    // أول عمل في كل عالم آخر: صورته تُطلب الآن، فلا يدخل اسمه قبلها على شبكة بطيئة (كان شريط الكمبيوتر يحمّلها على الجوال كذلك)
    whenStill(q('discover'), () => { for (const [k] of WORLDS) if (k !== world) scene.warm(heroOf(worldOf(feed, k))[0]); });
    // تحديثات الجهاز تدخل في التوقيع: وصلت بعد الرسم الأول فتُرسم في مكانها (refreshNews)، لا تغيب حتى فتح آخر
    const own = ctx.updates(world);
    const english = world === 'manga' || world === 'all' ? ctx.englishCard?.() ?? null : null;
    const sig = `${world}|${feed?.at ?? 0}|${Boolean(english)}|${own.map((x) => `${x.ref}#${x.unit}`).join()}`;
    if (sig === bodySig && ui.body.childElementCount) return;
    bodySig = sig;
    const slotFor = [el('i', 'dw-slot'), el('i', 'dw-slot')], slotAdd = el('i', 'dw-slot');
    const news = unique([...own, ...w.latest].sort((a, b) => (b.at ?? 0) - (a.at ?? 0))).slice(0, 10);
    // الصدارة لأشهر ما له مشهد عريض: غلاف طولي ممدود في لقطة كبيرة يبدو خطأً
    const lead = news.indexOf(news.filter((x) => x.wide).sort((a, b) => (b.popularity ?? 0) - (a.popularity ?? 0))[0]);
    if (lead > 0) news.unshift(...news.splice(lead, 1));
    const top = w.top.filter((x) => x.score).slice(0, 7);
    const first = () => [news.length >= 3 ? latest(news) : null, english, genres()], below = () => [
      ...(world === 'manga' ? mangaKinds() : []), top.length ? summit.node : null, slotFor[0],
      w.pool.length > 6 ? chance(unique([...w.top, ...w.pool]).slice(0, 14)) : null, slotFor[1], catalogs(), slotAdd,
    ];
    const fill = () => { if (top.length) summit.set(top); void becauseYou(slotFor); void addonCatalogs(slotAdd); };
    const page = q('discover');
    if (!turning && arriving(page)) {
      // الصفحة في طريقها: المشهد وأول مقطعين (ما يملأ الشاشة)، والبقية تحتها بعد أن تصل
      ui.body.replaceChildren(...first().filter(Boolean));
      return whenArrived(page, () => { if (sig !== bodySig) return; ui.body.append(...below().filter(Boolean)); fill(); }, { calm: true });
    }
    const blocks = [...first(), ...below()].filter(Boolean);
    if (turning) crossBody(blocks, dir); else ui.body.replaceChildren(...blocks);
    fill();
  }
  /**
   * من عالم إلى عالم والصفحة واحدة: القديم يتلاشى في مكانه والجديد يظهر من جهته، بقاعدة التبويبات في التطبيق كله. والمقطع الذي
   * أمامك يبقى أمامك. كانت المقاطع تغوص وتميل والبطاقات تطير بين القائمتين، ومهمة 209ms على جهاز ضعيف (31 ديسمبر 2026).
   */
  function crossBody(blocks, dir = 1) {
    const body = ui.body, line = 130;
    for (const n of body.querySelectorAll(':scope > .dw-was')) n.remove();
    const headTop = (n) => (n?.querySelector('.dw-sh') ?? n)?.getBoundingClientRect().top;
    // القياس كله قبل أي كتابة
    const at = new Map([...body.children].map((n) => [n, n.getBoundingClientRect()])), base = body.getBoundingClientRect().top, first = body.firstElementChild; // أول مقطع حشوته أقل بأسلوبه، وخارج الصفحة تضيع
    const anchor = [...at].find(([n, r]) => n.matches('.dw-sec') && r.bottom > line)?.[0], was = headTop(anchor);
    const inBody = anchor && at.get(anchor).top < line + 40, cls = anchor && [...anchor.classList].find((c) => c !== 'dw-sec');
    const seen = [...at.keys()].filter((n) => !blocks.includes(n) && at.get(n).height > 0 && at.get(n).bottom > 0 && at.get(n).top < innerHeight);
    body.replaceChildren(...blocks);
    if (inBody) { const now = body.querySelector(`:scope > .${cls}`); if (now) scrollBy({ top: headTop(now) - was, behavior: 'instant' }); }
    if (reduced()) return;
    if (seen.length) {
      const layer = el('div', 'dw-was');
      layer.setAttribute('aria-hidden', 'true');
      layer.inert = true;
      layer.style.top = '0'; // بلا موضع يقع بعد المحتوى الجديد: صفحة سوداء حتى يظهر
      const shift = inBody ? body.getBoundingClientRect().top : base;
      for (const n of seen) Object.assign(n.style, { position: 'absolute', insetInline: '0', top: `${at.get(n).top - shift}px`, ...(n === first ? { paddingTop: 'var(--sp-32)' } : null) });
      layer.append(...seen);
      body.append(layer);
      run(layer, [{ opacity: 1 }, { opacity: 0 }], { duration: DUR.tap, easing: EASE.move, fill: 'forwards', onDone: () => layer.remove() });
    }
    for (const n of blocks.filter((b) => b.matches('.dw-sec')).slice(0, 4)) run(n, [{ opacity: 0, transform: `translate3d(${-SHIFT.swap * dir}px, 0px, 0px)` }, { opacity: 1, transform: 'translate3d(0px, 0px, 0px)' }], { duration: DUR.enter, delay: seen.length ? DUR.tap * 0.7 : 0, easing: EASE.enter, fill: 'backwards' });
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
      const next = had ? await loadFeed() : await readyFeed();
      failed = false;
      // والصفحة مرسومة بالمحفوظ: الجديد يدخل في الزيارة القادمة، ولا يتبدّل شيء تحت الإصبع
      feed = next;
      if (!had) whenStill(q('discover'), () => { delete ui.root.dataset.state; scene.boot(false); paintBody(); });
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
    const find = parts.btn('dw-side dw-find-open', 'بحث', () => ctx.openSearch());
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
    if (!fresh(feed)) {
      paintEmpty();
      // الطلب ومعالجة ردوده (مئات الأعمال) بعد أن تصل الصفحة: هيكلها حاضر من أول إطار
      whenArrived(q('discover'), () => void refresh(), { calm: true });
    }
    offDepth ??= mountDepth('discover', 'scene', { hero: scene.host, scope: '.v35 #worldDiscover', styleId: 'discover-depth', spanOf: () => scene.host.offsetHeight, active: () => ctx.currentPage() === 'discover', hostOf: () => ui.root, prefix: 'dw' });
  }
  return {
    show,
    /** وصل جديد من محرك الجهاز: يُرسم ما دام أول الصفحة أمامك، وإلا في الدخول التالي. لا شيء يقفز تحت الإصبع. */
    refreshNews() { if (ui && feed && ctx.currentPage() === 'discover' && scrollY < innerHeight * 0.4) paintBody(); },
    enter(w) { if (WORLDS.some(([k]) => k === w)) { world = w; try { localStorage.setItem(WORLD_KEY, w); } catch { /* */ } if (ui) { ui.worlds.set(w); ui.root.dataset.world = w; } } ctx.showPage('discover'); },
    browse: (spec) => { browse.open({ title: spec.genre ? genreAr(spec.genre) : 'الكل', ...spec }); },
    /** كتالوج من الرئيسية. */
    catalog: (spec) => browse.open(spec),
    pick: (w) => pick.open(w ?? world, { now: true }),
    open,
    state: () => ({ world }),
    destroy() { offDepth?.(); scene.destroy(); browse.destroy(); summit.destroy(); },
  };
}
