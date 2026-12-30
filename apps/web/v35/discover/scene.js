/**
 * مشهد «اكتشف» الافتتاحي: عمل واحد يملأ الشاشة، وتقلّبه أنت (سحب، أو الشريط المصوّر على الكمبيوتر، أو الأسهم).
 * لا يلف وحده (قرار المالك). الأنمي والسينما مشهد عريض، والمانجا كتاب واقف أمام ضوئه: لكل قسم شخصيته.
 */
import { loadAnimeArt } from '../../lib/anime-art.js';
import { heroDots } from '../home-look.js';
import { DUR, EASE, SHIFT, drag, run } from '../motion-system.js';
import { KIND } from './parts.js';

const WIDE = '(min-width: 700px)';

export function createScene(ctx) {
  const { el, glyph, parts, open, inList, toggleList } = ctx;
  const host = el('section', 'dw-scene');
  host.setAttribute('aria-roledescription', 'carousel');
  host.setAttribute('aria-label', 'أعمال مختارة');
  const art = el('div', 'dw-scene-art');
  const lift = el('div', 'dw-lift');
  const copy = el('div', 'dw-copy');
  const film = el('div', 'dw-film');
  const dots = heroDots(el);
  dots.node.classList.add('dw-dots');
  copy.setAttribute('aria-live', 'polite');
  lift.append(copy, dots.node);
  host.append(art, el('div', 'dw-shade'), lift, film);

  let list = [], at = 0, token = 0;
  const arts = new Map();
  /** فن الأنمي (مشهد وشعار) من المسار نفسه الذي تستعمله الرئيسية وصفحة العمل، ومخبّأ فيه. */
  const enrich = (x) => {
    if (x.kind !== 'anime') return Promise.resolve(null);
    if (!arts.has(x.ref)) arts.set(x.ref, loadAnimeArt(x.n).catch(() => null));
    return arts.get(x.ref);
  };

  function shot(x, extra) {
    const s = el('div', 'dw-shot');
    s.dataset.kind = x.kind;
    if (x.kind === 'manga') {
      s.append(parts.pic(x.small ?? x.cover, 'dw-amb', { eager: true }));
      const book = el('div', 'dw-book');
      book.append(parts.pic(x.cover, '', { eager: true, fallback: x.small }));
      s.append(book);
      return s;
    }
    const wide = globalThis.matchMedia?.(WIDE).matches;
    const scene = extra?.fanart ?? x.wide;
    // الشاشة الطولية يملؤها الغلاف الطولي للسينما (قرار المالك)، والأنمي مشهده العريض مقصوصًا لأن غلافه أصغر
    const src = !wide && x.kind === 'cinema' ? x.cover : scene ?? x.cover;
    s.classList.toggle('is-cover', src === x.cover);
    s.append(parts.pic(src, '', { eager: true, fallback: x.cover }));
    return s;
  }

  function paintCopy(x, extra) {
    const why = x.kind === 'cinema' ? (x.type === 'series' ? 'مسلسل رائج' : 'فيلم رائج') : `رائج في ال${KIND[x.kind]}`;
    const acts = el('div', 'dw-acts');
    const go = parts.btn('dw-btn dw-btn--go', null, () => open(x));
    go.innerHTML = `${glyph(x.kind === 'manga' ? 'book' : 'play', { size: 19, filled: x.kind !== 'manga' })}<span>${x.kind === 'manga' ? 'اقرأ' : 'شاهد'}</span>`;
    const save = parts.btn('dw-side', 'مكتبتي', () => { toggleList(x); paint(); });
    const paint = () => { const on = inList(x); save.innerHTML = glyph(on ? 'check' : 'plus', { size: 22 }); save.setAttribute('aria-pressed', String(on)); };
    paint();
    const dice = parts.btn('dw-side', 'اختر لي عملًا', ctx.openPick);
    dice.innerHTML = ctx.dice;
    acts.append(go, save, dice);
    copy.replaceChildren(el('p', 'dw-why', why), parts.mark(x, x.logo ?? extra?.logo ?? null), parts.facts(x), parts.text('p', 'dw-about', x.text), acts);
    copy.dataset.kind = x.kind;
    copy.classList.remove('is-boot');
  }

  function paintFilm() {
    film.replaceChildren(...list.map((x, i) => {
      const b = parts.btn(`dw-frame${i === at ? ' on' : ''}`, x.title, () => go(i));
      b.dataset.kind = x.kind;
      const box = el('span', 'dw-frame-art');
      box.append(parts.pic(x.wide ?? x.cover, '', { fallback: x.cover, at: x.wide ? null : '50% 20%' }));
      b.append(box, parts.text('span', 'dw-frame-t', x.title));
      return b;
    }));
  }

  /** `dir`: اتجاه القراءة. التالي يدخل من اليسار في واجهة عربية. */
  function show(i, dir = 0) {
    at = (i + list.length) % list.length;
    const x = list[at], mine = ++token;
    host.dataset.kind = x.kind;
    dots.set(at, list.length);
    [...film.children].forEach((b, n) => { b.classList.toggle('on', n === at); b.setAttribute('aria-current', String(n === at)); });
    const paint = (extra, first) => {
      if (mine !== token) return;
      parts.crossfade(art, shot(x, extra));
      paintCopy(x, extra);
      if (first && dir) [...copy.children].forEach((n, k) => run(n, [{ opacity: 0, transform: `translate3d(${-dir * SHIFT.swap * 2}px, 0, 0)` }, { opacity: 1, transform: 'none' }], { duration: DUR.page, easing: EASE.enter, delay: k * SHIFT.stagger, fill: 'backwards' }));
    };
    if (x.kind !== 'anime') paint(null, true);
    else {
      // المشهد والشعار يُنتظران لحظة ليصلا مع الرسم الأول؛ وإن تأخرا رُسم ما عندنا ثم حلّا محله بتلاشٍ
      const ask = enrich(x);
      const patience = new Promise((r) => setTimeout(r, DUR.big * (arts.has(`${x.ref}:late`) ? 0 : 3), 'late'));
      void Promise.race([ask, patience]).then((a) => {
        if (a !== 'late') return paint(a, true);
        arts.set(`${x.ref}:late`, true);
        paint(null, true);
        void ask.then((b) => { if (b?.fanart || b?.logo) paint(b, false); });
      });
    }
    const next = list[(at + 1) % list.length];
    if (next) void enrich(next);
  }
  const go = (i) => { if (i !== at) show(i, i > at ? 1 : -1); };
  const step = (d) => show(at + d, d);
  drag(host, { end: (d) => { if (d && list.length > 1) step(d); } });

  return {
    host, step,
    /** هيكل النص والأزرار في مكانها حتى يصل أول عمل. */
    boot(on) { if (list.length) return; copy.classList.toggle('is-boot', on); copy.replaceChildren(...(on ? ['dw-b1', 'dw-b2', 'dw-b3', 'dw-b4'].map((c) => el('i', c)) : [])); },
    current: () => list[at] ?? null,
    set(items) {
      const now = items.map((x) => x.ref).join();
      if (now === list.map((x) => x.ref).join()) return;
      const swapping = list.length > 0;
      list = items;
      at = 0;
      paintFilm();
      show(0, swapping ? 1 : 0);
    },
    refresh() { if (list[at]) { const x = list[at]; void (arts.get(x.ref) ?? Promise.resolve(null)).then((a) => { if (list[at] === x) paintCopy(x, a); }); } },
  };
}
