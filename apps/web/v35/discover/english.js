/**
 * «إنجليزي فقط»: أعمال لم تصل للعربية في مصادرك. بطاقتها في «اكتشف»، وصفحتها هنا. القائمة نفسها وحكمها في english-only.js:
 * ما يصل هذا الملف اكتمل فحصه. الصورة معتمدة من المالك (2 يناير 2027): بطل، فأنواع، فالأكثر قراءة.
 */
import { countLabel, wideCards } from '../plural.js';
import { reveal } from '../motion-system.js';
import { KINDS } from '../english-only.js';
import { createParts } from './parts.js';

/** أقل من هذا لا يستحق صفًا في الرئيسية. */
export const ENOUGH = 4;
/** رسم حر برخصة CC BY 4.0، صاحبه مذكور في «المصادر والتراخيص» (lib/credits.js). عمل من مصدر لا يصلح: البطاقة ثابتة للجميع. */
const ART = '/v35/demo/manga2-wide.webp';
const STATUS = { RELEASING: 'مستمر', FINISHED: 'مكتمل', HIATUS: 'متوقف', CANCELLED: 'أُلغي' };
const TABS = [['all', 'الكل'], ['مانهوا', 'مانهوا'], ['مانجا', 'مانجا'], ['مانها', 'مانها']];

/** العمل بشكل بطاقات «اكتشف». */
export function englishCard(w) {
  const cover = w.coverImage?.extraLarge ?? w.coverImage?.large ?? null, kind = KINDS[w.countryOfOrigin] ?? 'مانجا';
  return {
    kind: 'manga', ref: String(w.id), title: w.title?.english ?? w.title?.romaji ?? '', cover, small: w.coverImage?.large ?? cover, wide: w.wideBanner ?? null, color: w.coverImage?.color ?? null,
    genres: w.genres ?? [], score: w.averageScore ? w.averageScore / 10 : null, year: null, form: w.chapters ? countLabel(w.chapters, 'chapter') : kind, origin: kind, status: w.status ?? null, count: w.chapters ?? null, popularity: w.popularity ?? 0, work: w,
  };
}

/**
 * @param ctx أدوات «اكتشف» (shell/discover.js)، ومعها `works()` ما اكتمل حكمه، و`want(n)` اطلب المزيد في الخلفية، و`state()`:
 *   `{ sources, busy, done, checked, unsure }`، و`read(work)`، و`addSource()`.
 */
export function createEnglishPage(ctx) {
  const { el, glyph, q, genreAr, works, want, state } = ctx;
  const parts = createParts({ el, glyph, genreAr });
  let ui = null, kind = 'all', order = [], near = null;

  /** بطاقة «اكتشف»: صفحة واحدة بلغتين، يسارها كما نُشر ويمينها بعد أن يُترجم. */
  function card() {
    const s = el('section', 'dw-sec dw-eng-sec'), b = parts.btn('dw-eng', null, () => open());
    const art = el('span', 'dw-eng-art'), copy = el('span', 'dw-eng-copy');
    art.setAttribute('aria-hidden', 'true');
    const said = (cls, lines) => { const n = el('span', `dw-eng-say ${cls}`), t = el('span'); lines.forEach((l, i) => { if (i) t.append(el('br')); t.append(l); }); n.append(t); return n; };
    art.append(parts.pic(ART, '', { at: '62% 12%' }), parts.pic(ART, 'dw-eng-before', { at: '62% 12%' }), el('i', 'dw-eng-seam'), said('is-ar', ['لم ينتهِ', 'الأمر بعد']), said('is-en', ['This isn’t', 'over yet']));
    copy.append(el('b', null, 'إنجليزي فقط'), el('span', null, 'أعمال لم تصل للعربية بعد'));
    b.append(art, copy);
    s.append(b);
    return s;
  }

  const shown = () => {
    const now = new Map(works().map((w) => [String(w.id), w]));
    // ترتيب الزيارة ثابت: الأكثر قراءة أولًا، وما يكتمل حكمه وأنت هنا يدخل في آخرها، فلا يتحرك شيء تحت الإصبع
    order = order.filter((id) => now.has(id));
    const held = new Set(order);
    order.push(...[...now.values()].filter((w) => !held.has(String(w.id))).sort((a, b) => (b.popularity ?? 0) - (a.popularity ?? 0)).map((w) => String(w.id)));
    return order.map((id) => englishCard(now.get(id))).filter((x) => x.title && x.cover);
  };

  function hero(x) {
    const box = el('article', 'dw-eng-hero'), copy = el('div', 'dw-eng-hero-copy'), acts = el('div', 'dw-acts');
    box.dataset.ref = x.ref;
    const facts = [x.genres.slice(0, 2).map(genreAr).join('، '), [x.count ? countLabel(x.count, 'chapter') : null, STATUS[x.status]].filter(Boolean).join('، ')].filter(Boolean).join('. ');
    const go = parts.btn('dw-btn dw-btn--go', null, () => ctx.read(x.work));
    go.append(el('span', null, 'اقرأ'));
    const save = parts.btn('dw-btn dw-btn--quiet', null, () => { ctx.toggleList(x); paintSave(); });
    const paintSave = () => { const on = ctx.inList(x); save.setAttribute('aria-pressed', String(on)); save.innerHTML = on ? glyph('check', { size: 18 }) : ''; save.append(el('span', null, 'مكتبتي')); };
    paintSave();
    acts.append(go, save);
    copy.append(parts.text('h2', 'dw-eng-hero-t', x.title), el('p', 'dw-facts', facts), acts);
    // على العريض بلا بنر رسمي: الغلاف كتاب واقف على ضوئه، لا وجه مكبّر يملأ 1900 بكسل
    const wide = wideCards() && x.wide, book = wideCards() && !x.wide, face = parts.btn('dw-eng-face', `افتح ${x.title}`, () => ctx.openItem(x));
    if (book) { box.classList.add('is-book'); face.append(parts.light(x.small ?? x.cover)); }
    face.append(parts.pic(wide ? x.wide : x.cover, '', { eager: true, fallback: x.small, at: wide ? '50% 30%' : '50% 18%' }), el('i', 'dw-veil'));
    box.append(face, copy);
    return box;
  }

  function paint() {
    if (!ui || ctx.currentPage() !== 'discoverEnglish') return;
    const all = shown(), list = kind === 'all' ? all : all.filter((x) => x.origin === kind), { sources, busy, done, checked = 0, unsure = 0 } = state();
    ui.tabs.hidden = all.length < ENOUGH;
    for (const b of ui.tabs.children) { b.hidden = b.dataset.kind !== 'all' && !all.some((x) => x.origin === b.dataset.kind); const on = b.dataset.kind === kind; b.setAttribute('aria-selected', String(on)); b.tabIndex = on ? 0 : -1; }
    const first = list.find((x) => x.wide) ?? list[0] ?? null;
    if ((ui.hero.firstElementChild?.dataset.ref ?? '') !== (first?.ref ?? '')) ui.hero.replaceChildren(...(first ? [hero(first)] : []));
    const rest = list.filter((x) => x !== first), held = new Map([...ui.grid.children].map((n) => [n.dataset.ref, n]));
    ui.shelf.hidden = !rest.length;
    const nodes = rest.map((x) => held.get(x.ref) ?? parts.poster(x, () => ctx.openItem(x)));
    nodes.forEach((n, i) => { if (ui.grid.children[i] !== n) ui.grid.insertBefore(n, ui.grid.children[i] ?? null); });
    if (held.size) reveal(nodes.filter((n) => !held.has(n.dataset.ref)));
    while (ui.grid.children.length > nodes.length) ui.grid.lastElementChild.remove();
    // مصادرك العربية صامتة: لا يُعرف ما ليس فيها، فلا يظهر عمل. يُقال بدل انتظار بلا نهاية
    const deaf = !all.length && unsure >= 3 && unsure * 2 >= checked;
    const say = sources === false ? 'none' : deaf ? 'deaf' : !all.length ? (busy || !done ? 'first' : 'empty') : busy && !done ? 'more' : '';
    if (ui.foot.dataset.say === `${say}${say === 'first' ? checked : ''}`) return;
    ui.foot.dataset.say = `${say}${say === 'first' ? checked : ''}`;
    ui.foot.replaceChildren(...(say === 'none' ? [parts.note('لا مصدر إنجليزي عندك', 'أضف مصدرًا إنجليزيًا آمنًا، فتظهر هنا أعماله التي لم تصل للعربية.', { label: 'أضف مصدرًا', run: ctx.addSource })]
      : say === 'first' ? [parts.note('نراجع الأعمال الآن', 'كل عمل يُفحص محتواه قبل أن يظهر هنا، ثم نتأكد أنه ليس في مصادرك العربية. يظهر الأول خلال دقيقة أو اثنتين.')].concat(checked ? [el('p', 'dw-eng-more', `فُحص ${countLabel(checked, 'work')} حتى الآن`)] : [])
        : say === 'deaf' ? [parts.note('مصادرك العربية لا ترد الآن', 'لا نعرض عملًا قبل أن نتأكد أنه ليس فيها. افتح هذه الصفحة بعد قليل.')]
        : say === 'empty' ? [parts.note('لا عمل يناسب هذا القسم الآن', 'كل ما في مصادرك الإنجليزية وصل للعربية، أو لم يجتز فحص المحتوى.')]
        : say === 'more' ? [el('p', 'dw-eng-more', 'نراجع أعمالًا أخرى، وتظهر هنا حين تكتمل')] : []));
  }

  function build() {
    const page = q('discoverEnglish'), back = parts.btn('dw-back', 'رجوع', () => ctx.goBack());
    back.innerHTML = glyph('back', { size: 24 });
    const head = el('header', 'dw-news-head');
    head.append(back, el('h1', null, 'إنجليزي فقط'), el('p', 'dw-news-sub', 'أعمال لم تصل للعربية في مصادرك.'));
    const tabs = el('div', 'dw-eng-kinds');
    tabs.setAttribute('role', 'tablist');
    tabs.setAttribute('aria-label', 'النوع');
    for (const [id, label] of TABS) { const b = parts.btn('dw-eng-kind', null, () => { if (kind === id) return; kind = id; paint(); }); b.dataset.kind = id; b.setAttribute('role', 'tab'); b.textContent = label; tabs.append(b); }
    const heroHost = el('div', 'dw-eng-stage'), shelf = el('section', 'dw-sec dw-eng-shelf'), grid = el('div', 'dw-grid'), foot = el('div', 'dw-eng-foot'), title = el('div', 'dw-sh');
    title.append(el('h2', null, 'الأكثر قراءة'));
    shelf.append(title, grid);
    page.replaceChildren(head, heroHost, tabs, shelf, foot);
    ui = { page, tabs, hero: heroHost, shelf, grid, foot };
    near = globalThis.IntersectionObserver ? new IntersectionObserver((e) => { if (e.some((x) => x.isIntersecting)) want(works().length + 24); }, { rootMargin: '600px' }) : null;
    near?.observe(foot);
  }

  function open() {
    if (!ui) build();
    kind = 'all';
    order = [];
    ctx.showPage('discoverEnglish');
    paint();
    want(Math.max(24, works().length + 12));
  }
  return { open, card, paint, isOpen: () => Boolean(ui) && ctx.currentPage() === 'discoverEnglish', destroy() { near?.disconnect(); near = null; ui = null; } };
}
