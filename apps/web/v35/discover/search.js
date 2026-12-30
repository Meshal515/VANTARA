/**
 * البحث: صفحة وحده من زر «بحث»، تبحث في الأنمي والمانجا والسينما معًا (قرار المالك: «زر البحث خله للكل»، و«اكتشف
 * غير البحث»). قبل الكتابة: ما بحثت عنه والرائج أسماءً. وبعدها: أقرب نتيجة مشهدًا، ثم كل عالم بشبكته حين يصل.
 */
import { bestMatch, loadFeed, savedFeed, searchAll, unique, worldOf } from '../../lib/discover-feed.js';
import { KIND, WORLDS, createParts } from './parts.js';

export function createSearchPage(ctx) {
  const { el, glyph, q } = ctx;
  const parts = createParts(ctx);
  const { section } = parts;
  const feed = () => savedFeed();
  const open = (x) => { if (query) ctx.recent.remember(query); ctx.openItem(x); };
  // «الكل» في كل دخول جديد: البحث للجميع، وتضييقه اختيار لهذه المرة لا يبقى فيُظن أن العمل غير موجود
  let world = 'all', ui = null, query = '', timer = 0, controller = null, groups = {}, seekSeq = 0;

  function setQuery(raw, { now = false } = {}) {
    const next = raw.trim();
    ui.clear.hidden = !raw;
    clearTimeout(timer);
    if (next === query) return;
    if (!next) { query = ''; controller?.abort(); groups = {}; idle(); return; }
    timer = setTimeout(() => { query = next; void seek(); }, now ? 0 : 300);
  }
  /** قبل الكتابة: ما بحثت عنه، والرائج أسماءً كبيرة. */
  function idle() {
    const out = [];
    const terms = ctx.recent.list().slice(0, 6);
    if (terms.length) {
      const s = section('dw-recent', 'بحثت عنه', { more: () => { ctx.recent.clear(); idle(); }, moreLabel: 'امسح' });
      const box = el('div', 'dw-terms');
      for (const t of terms) { const b = parts.btn('dw-term', null, () => { ui.input.value = t; setQuery(t, { now: true }); }); b.innerHTML = glyph('history', { size: 18 }); b.append(parts.text('span', null, t)); box.append(b); }
      s.append(box);
      out.push(s);
    }
    const hot = trending('رائج الآن');
    if (hot) out.push(hot);
    ui.results.replaceChildren(...out);
  }
  /** الرائج أسماءً كبيرة: قبل الكتابة، وتحت «ما لقينا» فلا تنتهي الصفحة إلى فراغ. */
  function trending(title) {
    const hot = worldOf(feed(), world).hero.slice(0, 8);
    if (!hot.length) return null;
    const s = section('dw-hot', title);
    const box = el('div', 'dw-hot-list');
    for (const x of hot) {
      const b = parts.btn('dw-hot-b', null, () => open(x));
      b.dataset.kind = x.kind;
      const a = el('span', 'dw-hot-art');
      a.append(parts.pic(x.small ?? x.cover));
      b.append(a, parts.text('span', 'dw-hot-t', x.title), el('span', 'dw-hot-k', x.kind === 'cinema' ? x.form : KIND[x.kind]));
      box.append(b);
    }
    s.append(box);
    return s;
  }
  async function seek() {
    controller?.abort();
    controller = new AbortController();
    const mine = ++seekSeq, q0 = query, { signal } = controller;
    groups = { anime: undefined, manga: undefined, cinema: undefined };
    paintResults();
    const put = (w, list) => { if (mine !== seekSeq || signal.aborted) return; groups[w] = list; paintResults(); };
    await searchAll(q0, { onWorld: put, signal, loose: ctx.looseAnime });
    // مصادرك المثبتة تعرف أعمالًا لا يعرفها AniList: تُلحق بنتائج المانجا حين تصل
    if (mine === seekSeq && ctx.sourceManga) void ctx.sourceManga(q0, () => mine === seekSeq).then((extra) => { if (extra?.length) put('manga', unique([...(groups.manga ?? []), ...extra])); }).catch(() => {});
  }
  function paintResults() {
    if (!query) return;
    const shown = WORLDS.slice(1).map(([w]) => w).filter((w) => world === 'all' || w === world);
    const wait = shown.some((w) => groups[w] === undefined);
    const out = [];
    const best = !wait ? bestMatch(query, Object.fromEntries(shown.map((w) => [w, groups[w] ?? []]))) : null;
    if (best) {
      const s = section('dw-best');
      const b = parts.btn('dw-best-b', null, () => open(best));
      b.dataset.kind = best.kind;
      const art = el('span', 'dw-best-art');
      art.append(parts.pic(best.kind === 'manga' ? best.wide ?? best.small : best.wide ?? best.cover, '', { eager: true, fallback: best.cover }));
      const cover = el('span', 'dw-best-cover');
      cover.append(parts.pic(best.cover, '', { eager: true }));
      const copy = el('span', 'dw-best-copy');
      copy.append(el('span', 'dw-why', `أقرب نتيجة · ${best.kind === 'cinema' ? best.form : KIND[best.kind]}`), parts.text('span', 'dw-best-t', best.title), parts.facts(best, { form: false, count: false }));
      b.append(art, el('i', 'dw-veil'), cover, copy);
      s.append(b);
      out.push(s);
    }
    const order = [...shown].sort((a, b) => (best?.kind === b) - (best?.kind === a));
    let total = 0;
    for (const w of order) {
      const list = groups[w];
      if (list === undefined) { const s = section('dw-group', WORLDS.find(([k]) => k === w)[1]); const g = el('div', 'dw-grid'); g.append(...parts.skeleton(6)); s.append(g); out.push(s); continue; }
      const items = (list ?? []).filter((x) => x.ref !== best?.ref);
      total += (list ?? []).length;
      if (list === null) { const s = section('dw-group', WORLDS.find(([k]) => k === w)[1]); const p = el('p', 'dw-soft', 'تعذّر البحث هنا الآن. '); const again = parts.btn('dw-again', null, () => void seek()); again.textContent = 'أعد المحاولة'; p.append(again); s.append(p); out.push(s); continue; }
      if (!items.length) continue;
      const cap = world === 'all' ? (innerWidth >= 1024 ? 7 : innerWidth >= 700 ? 8 : 6) : 60;
      const s = section('dw-group', WORLDS.find(([k]) => k === w)[1], world === 'all' && items.length > cap ? { more: () => setWorld(w), moreLabel: `الكل ${items.length}` } : {});
      const g = el('div', 'dw-grid');
      g.append(...items.slice(0, cap).map((x) => parts.poster(x, open)));
      s.append(g);
      out.push(s);
    }
    if (!wait && !total) {
      // لا نتائج، ولا اتصال: قول واضح وطريق للخروج، ثم ما يُفتح بلمسة. لا عمود ضيق وفراغ تحته
      const down = shown.every((w) => groups[w] === null);
      out.length = 0;
      out.push(down
        ? parts.note('ما وصلنا للبحث', 'تحقّق من الاتصال، وكلمتك باقية كما كتبتها.', { label: 'أعد المحاولة', run: () => void seek() })
        : parts.note(`ما لقينا «${query}»`, world === 'all' ? 'جرّب الاسم الإنجليزي، أو كلمة أقصر.' : `ما فيه بهذا الاسم في ${world === 'cinema' ? 'السينما' : `ال${KIND[world]}`}.`, world === 'all' ? null : { label: 'ابحث في الكل', run: () => setWorld('all') }));
      const hot = trending(down ? 'من آخر زيارة' : 'أو ابدأ من الرائج');
      if (hot) out.push(hot);
    }
    ui.results.replaceChildren(...out);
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
    open({ focus = true } = {}) {
      if (!ui) build();
      ctx.showPage('search');
      if (!query) {
        world = 'all';
        ui.worlds.set(world);
        idle();
        if (!feed()) void loadFeed().then(() => { if (!query) idle(); }, () => {});
      }
      if (focus) setTimeout(() => ui.input.focus(), 60);
    },
    state: () => ({ world, query }),
    destroy() { controller?.abort(); clearTimeout(timer); },
  };
}
