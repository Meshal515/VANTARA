/**
 * البحث: صفحة وحده من زر «بحث»، تبحث في الأنمي والمانجا والسينما معًا (قرار المالك: «زر البحث خله للكل»، و«اكتشف
 * غير البحث»). قبل الكتابة: ما بحثت عنه والرائج أسماءً. وبعدها: أقرب نتيجة مشهدًا، ثم كل عالم بشبكته حين يصل.
 */
import { weaveSeen, whenArrived, whenStill } from '../arrival.js';
import { GENRES, almostSame, bestMatch, rankResults, readyFeed, unique, savedFeed, searchAll, withSources, worldOf } from '../../lib/discover-feed.js';
import { nearNames } from '../../lib/near-names.js';
import { KIND, WORLDS, createParts, wearCovers } from './parts.js';

export function createSearchPage(ctx) {
  const { el, glyph, genreAr, q } = ctx;
  const parts = createParts(ctx);
  const { section } = parts;
  let starting = null; // ما رُسم به أول فتح قبل أن يُحفظ شيء
  const feed = () => savedFeed() ?? starting;
  const open = (x, node) => { if (query) ctx.recent.remember(query); ctx.openItem(x, node); };
  // يفتح على القسم الذي جئت منه (المالك، 31 ديسمبر 2026: «لو كنت فالمانجا وضغطت البحث أكون في قسم المانجا»). وما وُجد في
  // غيره يُذكر تحت النتائج، فلا يُظن أن العمل غير موجود
  let world = 'all', ui = null, query = '', timer = 0, controller = null, groups = {}, seekSeq = 0;

  function setQuery(raw, { now = false } = {}) {
    const next = raw.trim();
    ui.clear.hidden = !raw;
    clearTimeout(timer);
    if (next === query) return;
    if (!next) { query = ''; controller?.abort(); groups = {}; idle(); return; }
    timer = setTimeout(() => { query = next; void seek(); }, now ? 0 : 300);
  }
  /** قبل الكتابة: ما بحثت عنه، والرائج أسماءً كبيرة. `entering`: الصفحة تدخل الآن، فتدخل به كما هو لا بوصل ثانٍ تحت حركتها. */
  function idle({ entering = false } = {}) {
    const out = [];
    const terms = ctx.recent.list().slice(0, 6);
    if (terms.length) {
      const s = section('dw-recent', 'بحثت عنه', { more: () => { ctx.recent.clear(); idle(); }, moreLabel: 'امسح' });
      const box = el('div', 'dw-terms');
      for (const t of terms) { const b = parts.btn('dw-term', null, () => { ui.input.value = t; setQuery(t, { now: true }); }); b.innerHTML = glyph('history', { size: 18 }); b.append(parts.text('span', null, t)); box.append(b); }
      s.append(box);
      out.push(s);
    }
    // لا صفحة فارغة: عشرة الآن، وأبواب التصنيف، والأعلى تقييمًا، من القسم المختار
    const w = worldOf(feed(), world);
    wearCovers([...w.hero, ...w.pool, ...w.top], ctx.decidedCover);
    const ten = unique([...w.hero, ...w.pool]).slice(0, 10), seen = new Set(ten.map((x) => x.ref));
    if (ten.length >= 5) out.push(topTen(ten));
    out.push(doors());
    const best10 = w.top.filter((x) => !seen.has(x.ref)).slice(0, 12);
    if (best10.length >= 4) out.push(rail('الأعلى تقييمًا', best10));
    if (!ten.length) {
      const s = section('dw-ten', 'توب 10'), row = el('div', 'dw-ten-row');
      row.append(...parts.skeleton(5, 'dw-ten-b'));
      s.append(row);
      out.unshift(s);
    }
    if (ui.results.childElementCount && !entering) weaveSeen(ui.results, () => ui.results.replaceChildren(...out)); else ui.results.replaceChildren(...out);
  }
  /** عشرة أعمال بترتيبها: الرقم كبير خلف غلافه، تسحبها بإصبعك. */
  function topTen(items) {
    const s = section('dw-ten', world === 'all' ? 'توب 10 الآن' : `توب 10 في ${world === 'cinema' ? 'السينما' : `ال${KIND[world]}`}`);
    const row = el('div', 'dw-ten-row');
    items.forEach((x, i) => {
      const b = parts.btn('dw-ten-b', `${i + 1}. ${x.title}`, () => open(x, b));
      b.dataset.kind = x.kind;
      b.dataset.ref = x.ref;
      const a = el('span', 'dw-art2');
      a.append(parts.pic(x.cover ?? x.small, '', { eager: i < 4, official: x.official }));
      b.append(el('span', 'dw-ten-n', String(i + 1)), a);
      row.append(b);
    });
    s.append(row);
    return s;
  }
  const rail = (title, items) => { const s = section('', title), row = el('div', 'dw-rail'); row.append(...items.map((x) => parts.poster(x, open))); s.append(row); return s; };
  /** أبواب التصنيف أسماءً: لمن يعرف مزاجه ولا يعرف الاسم. */
  function doors() {
    const s = section('dw-ask', 'أو تصفّح'), box = el('div', 'dw-ask-list');
    for (const g of GENRES[world].slice(0, 10)) box.append(Object.assign(parts.btn('dw-ask-b', null, () => ctx.browse({ world, genre: g })), { textContent: genreAr(g) }));
    s.append(box);
    return s;
  }
  /** الرائج أسماءً كبيرة: قبل الكتابة، وتحت «ما لقينا» فلا تنتهي الصفحة إلى فراغ. */
  function trending(title) {
    const hot = worldOf(feed(), world).hero.slice(0, 8);
    if (!hot.length) return null;
    const s = section('dw-hot', title);
    const box = el('div', 'dw-hot-list');
    for (const x of hot) {
      const b = parts.btn('dw-hot-b', null, () => open(x, b));
      b.dataset.kind = x.kind;
      b.dataset.join = `res:${x.ref}`;
      const a = el('span', 'dw-hot-art');
      a.dataset.joinArt = '';
      a.append(parts.pic(x.small ?? x.cover, '', { official: x.official }));
      b.append(a, parts.text('span', 'dw-hot-t', x.title), el('span', 'dw-hot-k', x.kind === 'cinema' ? x.form : KIND[x.kind]));
      box.append(b);
    }
    s.append(box);
    return s;
  }
  /**
   * AniList ومصادرك المثبتة يُسألان معًا: كانت مصادرك تنتظر AniList حتى يرد، وهو قد يرفض دقيقة (عنوان الجوال مشترك)، فيبقى الهيكل
   * فارغًا والعمل موجود في مصدرك. وبعد 8 ثوانٍ يُقال «تعذّر هنا الآن» بزره والطلب يكمل خلفه: إن وصل ظهر وحده. وما رُفض يُطلب من
   * جديد مرتين (`quiet`: بلا مسح ما ظهر).
   */
  const SAY_MS = 8000;
  let later = 0, saying = 0;
  async function seek({ quiet = 0 } = {}) {
    controller?.abort();
    clearTimeout(later);
    clearTimeout(saying);
    controller = new AbortController();
    const mine = ++seekSeq, q0 = query, { signal } = controller, live = () => mine === seekSeq && !signal.aborted;
    if (!quiet) groups = { anime: undefined, manga: undefined, cinema: undefined };
    paintResults();
    let own = null, listed = quiet ? groups.manga : undefined;
    if (!quiet) langs = new Map();
    // مصادرك تعرف أعمالًا لا يعرفها AniList: تنضم إلى نتائج المانجا بترتيبها، والعمل الواحد بطاقة واحدة
    // بطاقة AniList التي لم تجدها مصادرك لا تظهر، ولا يظهر شيء قبل أن يرد مصدر (المالك، 2 يناير 2027: «أعمال مصادرك وحدها»). كانت تُفتح على «لا
    // فصول». وبلا مصادر مركّبة: كما كان
    let alone = Boolean(ctx.sourceManga);
    const joined = () => (own?.length ? rankResults(q0, withSources(listed ?? [], own)) : own && listed === null ? [] : listed);
    const manga = () => (!alone ? joined() : own ? (joined() ?? own).filter((x) => x.work) : undefined);
    const put = (w, list) => {
      if (!live() || (list === null && groups[w]?.length && quiet)) return;
      if (w === 'manga') listed = list;
      groups[w] = w === 'manga' ? manga() : list;
      paintResults();
    };
    // مصادرك أولًا: ما يرد به أسرعها يظهر فورًا، ولو لم يرد AniList بعد أو رفض. وفارغة: سُئلت ولم تجد، وهذا جواب لا «تعذّر»
    const asked = new Set();
    /** اسم قريب من عمل رسمي في القائمة: يُتأكد من صفحة المصدر، فإن كانا واحدًا بقيت بطاقة واحدة. */
    const join = () => { for (const [x, s] of almostSame(groups.manga)) if (!asked.has(s.ref)) { asked.add(s.ref); void ctx.confirmSame?.(x, s).then((yes) => { if (yes && live()) { groups.manga = manga(); paintResults(); } }, () => {}); } };
    const fromSources = (list, all = false) => { if (!live() || !list) return; own = list; groups.manga = manga(); if (all) langs = new Map(groups.manga.map((x) => [x.ref, x.work?.foreignLang])); paintResults(); };
    if (ctx.sourceManga) void ctx.sourceManga(q0, () => mine === seekSeq, fromSources).then((list) => { if (!list && live()) { alone = false; groups.manga = manga(); paintResults(); } fromSources(list, true); }).then(() => live() && join()).catch(() => {});
    if (!quiet) saying = setTimeout(() => { if (!live()) return; for (const w of Object.keys(groups)) groups[w] ??= null; paintResults(); }, SAY_MS);
    await searchAll(q0, { onWorld: put, signal, loose: ctx.looseAnime });
    if (live()) { clearTimeout(saying); join(); }
    if (live() && quiet < 2 && Object.values(groups).includes(null)) later = setTimeout(() => { if (live() && ctx.currentPage() === 'search') void seek({ quiet: quiet + 1 }); }, 7000);
  }
  /**
   * أقرب نتيجة عنصر واحد يبقى بين بحث والذي يليه: مشهدها يذوب في مشهد النتيجة الجديدة. والغلاف نفسه يأتي من بطاقته في
   * الشبكة تحته (المفتاح نفسه).
   */
  let best = null;
  function paintBest(x) {
    if (!best) {
      const node = section('dw-best'), b = parts.btn('dw-best-b', null, () => open(best.x));
      const art = el('span', 'dw-best-art');
      best = { node, b, art, win: parts.still(art), side: el('span', 'dw-best-side') };
      b.append(art, el('i', 'dw-veil'), best.side);
      node.append(b);
    }
    const lang = langOf(x);
    if (best.x?.ref === x.ref && best.lang === lang && best.node.isConnected) return best.node;
    Object.assign(best, { x, lang });
    best.b.dataset.kind = x.kind;
    const cover = el('span', 'dw-best-cover'), copy = el('span', 'dw-best-copy');
    cover.dataset.join = `res:${x.ref}`;
    cover.dataset.joinArt = '';
    cover.append(parts.pic(x.cover, '', { eager: true, official: x.official }));
    copy.dataset.join = 'best-copy';
    copy.append(el('span', 'dw-why', `أقرب نتيجة · ${x.kind === 'cinema' ? x.form : KIND[x.kind]}`), parts.text('span', 'dw-best-t', x.title), parts.facts(x, { form: false, count: false, lang }));
    best.side.replaceChildren(cover, copy);
    best.win.set(x.kind === 'manga' ? x.wide ?? x.small : x.wide ?? x.cover);
    return best.node;
  }
  /** «هل تقصد»: لمسة تبحث بالاسم الصحيح. */
  function guesses(names) {
    const s = section('dw-ask', 'هل تقصد'), box = el('div', 'dw-ask-list');
    for (const n of names) box.append(Object.assign(parts.btn('dw-ask-b', null, () => { ui.input.value = n; setQuery(n, { now: true }); }), { textContent: n }));
    s.append(box);
    return s;
  }
  /** «إنجليزي» تحت عمل لا نسخة عربية له في مصادرك. لا تُقال قبل أن ترد مصادرك كلها: أسرعها قد يكون الإنجليزي، فتظهر ثم تُسحب. */
  let langs = new Map();
  const langOf = (x) => langs.get(x.ref) ?? null;
  let told = null; // «تعذّر» المعروضة الآن: إعادة صامتة فشلت مثلها لا تعيد رسمها، فزرها لا يُستبدل تحت الإصبع
  function paintResults() {
    if (!query) return;
    const shown = WORLDS.slice(1).map(([w]) => w).filter((w) => world === 'all' || w === world);
    const wait = shown.some((w) => groups[w] === undefined);
    const out = [];
    wearCovers(groups.manga, ctx.decidedCover);
    const top = !wait ? bestMatch(query, Object.fromEntries(shown.map((w) => [w, groups[w] ?? []]))) : null;
    if (top) {
      out.push(paintBest(top));
    }
    const order = [...shown].sort((a, b) => (top?.kind === b) - (top?.kind === a));
    let total = 0;
    for (const w of order) {
      const list = groups[w];
      if (list === undefined) { const s = section('dw-group', WORLDS.find(([k]) => k === w)[1]); const g = el('div', 'dw-grid'); g.append(...parts.skeleton(6)); s.append(g); out.push(s); continue; }
      const items = (list ?? []).filter((x) => x.ref !== top?.ref);
      total += (list ?? []).length;
      if (list === null) { const s = section('dw-group', WORLDS.find(([k]) => k === w)[1]); const p = el('p', 'dw-soft', 'تعذّر البحث هنا الآن. '); const again = parts.btn('dw-again', null, () => void seek()); again.textContent = 'أعد المحاولة'; p.append(again); s.append(p); out.push(s); continue; }
      if (!items.length) continue;
      const cap = world === 'all' ? (innerWidth >= 1024 ? 7 : innerWidth >= 700 ? 8 : 6) : 60;
      const s = section('dw-group', WORLDS.find(([k]) => k === w)[1], world === 'all' && items.length > cap ? { more: () => setWorld(w), moreLabel: `الكل ${items.length}` } : {});
      const g = el('div', 'dw-grid');
      g.append(...items.slice(0, cap).map((x) => parts.poster(x, open, { key: 'res', lang: langOf(x) })));
      s.append(g);
      out.push(s);
    }
    // العمل في قسم غير الذي تبحث فيه: يُقال أين هو، ولمسة تنقلك إليه
    const elsewhere = world === 'all' ? [] : WORLDS.slice(1).filter(([w]) => w !== world && groups[w]?.length);
    if (elsewhere.length) {
      const s = section('dw-ask', 'وفي الأقسام الأخرى'), box = el('div', 'dw-ask-list');
      for (const [w, name] of elsewhere) { const b = parts.btn('dw-ask-b', null, () => setWorld(w)); b.append(el('span', null, name), el('i', null, String(groups[w].length))); box.append(b); }
      s.append(box);
      out.push(s);
    }
    if (!wait && !total) {
      // لا نتائج، ولا اتصال: قول واضح وطريق للخروج، ثم ما يُفتح بلمسة. لا عمود ضيق وفراغ تحته
      const near = nearNames(query, ctx.knownNames?.() ?? []), down = shown.every((w) => groups[w] === null) && !near.length, says = down ? `${world}|${query}` : null;
      if (says && says === told && ui.results.querySelector('.dw-note')) return;
      told = says;
      out.splice(0, out.length, ...(elsewhere.length ? [out.at(-1)] : []));
      out.unshift(down
        ? parts.note('تعذّر البحث', 'تحقّق من الاتصال، وكلمتك باقية كما كتبتها.', { label: 'أعد المحاولة', run: () => void seek() })
        : near.length ? parts.note(`لم نجد «${query}»`, 'أقرب ما نعرفه إلى ما كتبت:')
        : parts.note(`لم نجد «${query}»`, world === 'all' ? 'جرّب الاسم الإنجليزي، أو كلمة أقصر.' : `لا شيء بهذا الاسم في ${world === 'cinema' ? 'السينما' : `ال${KIND[world]}`}.`, world === 'all' ? null : { label: 'ابحث في الكل', run: () => setWorld('all') }));
      if (near.length && !down) out.splice(1, 0, guesses(near));
      const hot = trending(down ? 'من آخر زيارة' : 'أو ابدأ من الرائج');
      if (hot) out.push(hot);
    }
    parts.join(ui.results, () => ui.results.replaceChildren(...out));
  }

  function setWorld(w) {
    if (w === world) return;
    world = w;
    ui.worlds.set(w);
    if (query) paintResults(); else idle();
  }
  function build() {
    const root = q('worldSearch');
    root.classList.add('dw');
    const bar = el('header', 'dw-sbar');
    const form = el('form', 'dw-find');
    form.setAttribute('role', 'search');
    form.innerHTML = glyph('search', { size: 20 });
    const input = el('input', 'dw-input');
    Object.assign(input, { type: 'search', enterKeyHint: 'search', autocomplete: 'off', placeholder: 'أنمي، مانجا، فيلم أو مسلسل' });
    input.setAttribute('aria-label', 'ابحث في الأنمي والمانجا والسينما');
    const clear = parts.btn('dw-clear', 'امسح البحث', () => { input.value = ''; setQuery(''); input.focus(); });
    clear.innerHTML = glyph('close', { size: 18 });
    clear.hidden = true;
    input.oninput = () => setQuery(input.value);
    form.onsubmit = (e) => { e.preventDefault(); setQuery(input.value, { now: true }); if (input.value.trim()) ctx.recent.remember(input.value.trim()); input.blur(); };
    form.append(input, clear);
    const worlds = parts.names(WORLDS, world, setWorld, { cls: 'dw-worlds', label: 'أين تبحث' });
    bar.append(el('h1', null, 'البحث'), form, worlds.nav);
    const results = el('div', 'dw-results');
    results.setAttribute('aria-live', 'polite');
    root.replaceChildren(bar, results);
    ui = { root, input, clear, worlds, results };
  }

  return {
    /** `focus: false` من الشريط السفلي: لا تفتح لوحة المفاتيح حتى يلمس الحقل (قرار المالك). */
    /** `query`: بحث باسم معروف («اقرأ المانجا» من صفحة أنمي): يُكتب في الحقل ويُطلب فورًا. */
    open({ focus = true, world: from = 'all', query: asked = null } = {}) {
      if (!ui) build();
      const page = q('search');
      // ما تُفتح عليه يُبنى قبل أن تُظهر، ولوحة المفاتيح تفتح حين تصل: كانت تفتح في منتصف دخولها فتقص الشاشة وهي تتحرك
      if (!asked && !query) {
        world = WORLDS.some(([k]) => k === from) ? from : 'all';
        ui.worlds.set(world);
        idle({ entering: true });
      }
      ctx.showPage('search');
      if (asked) {
        world = WORLDS.some(([k]) => k === from) ? from : 'all';
        ui.worlds.set(world);
        ui.input.value = asked;
        return void setQuery(asked, { now: true });
      }
      if (!query && !feed()) whenArrived(page, () => void readyFeed().then((got) => { starting = got; if (!query) whenStill(page, idle); }, () => {}), { calm: true });
      if (focus) whenArrived(page, () => ui.input.focus());
    },
    state: () => ({ world, query }),
    destroy() { controller?.abort(); clearTimeout(timer); clearTimeout(later); clearTimeout(saying); },
  };
}
