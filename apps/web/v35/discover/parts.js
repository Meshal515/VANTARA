/**
 * أجزاء «اكتشف» المشتركة: الصورة، والبطاقة، وسطر المعلومات، والاسم أو الشعار. كل صفحاته تبني منها، فالعمل يبدو
 * نفسه في المشهد والنتائج والتصنيف والاختيار.
 */
import { whenSeen } from '../arrival.js';
import { track } from '../shared-element.js';
import { DUR, EASE, SHIFT, reduced, run } from '../motion-system.js';
import { cardWork } from '../card-life.js';
import { liveMark } from '../logo-mark.js';
import { askAnimeLogo } from '../../lib/anime-art.js';
import { healImage } from '../../lib/image-heal.js';
import { cachedCover } from '../covers.js';

export const WORLDS = Object.freeze([['all', 'الكل'], ['anime', 'أنمي'], ['manga', 'مانجا'], ['cinema', 'سينما']]);
export const KIND = Object.freeze({ anime: 'أنمي', manga: 'مانجا', cinema: 'سينما' });

const BRIGHT = (r, g, b) => Math.max(r, g, b) > 150;
/** هل حبر الشعار كله أغمق من أن يُقرأ على أسود؟ يكفي عُشره مضيئًا أو ملوّنًا ليبقى بلونه. فوق مشهد يلزم أكثر: `share` و`bright`. */
export function darkInk(img, { share = 0.1, bright = BRIGHT } = {}) {
  try {
    const c = document.createElement('canvas');
    c.width = 48; c.height = 24;
    const g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(img, 0, 0, 48, 24);
    const d = g.getImageData(0, 0, 48, 24).data;
    let lit = 0, n = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 120) { n += 1; if (bright(d[i], d[i + 1], d[i + 2])) lit += 1; }
    return n > 12 && lit / n < share;
  } catch { return false; }
}

/**
 * غلاف العمل واحد في التطبيق كله («الغلاف من برا شي ومن داخل شي»، المالك، 2 يناير 2027). «اكتشف» كان يعرض غلاف AniList مباشرة، وصفحة
 * العمل تعرض ما حُسم للعمل (غلاف مصدرك). بطاقة عمل حُسم غلافه تأخذه، والرسمي يبقى بديلها (`official`). وما لم يُحسم يُفتح بغلاف بطاقته فيصير هو
 * المحسوم. `decided(x)`: رابط الغلاف المحسوم أو null.
 */
export function wearCovers(items, decided) {
  if (decided) for (const x of items ?? []) {
    if (x?.kind !== 'manga') continue;
    const mine = decided(x);
    if (!mine || mine === x.cover) continue;
    x.official ??= x.cover ?? x.small ?? null;
    x.cover = x.small = mine;
  }
  return items;
}
/** ما يُعطى لعنصر الصورة: الملف المحفوظ على الجهاز إن وُجد (غلاف مصدر يرفض الطلب بلا ترويسته). */
export const shownCover = (url) => cachedCover(url) ?? url;

export function createParts({ el, glyph, genreAr }) {
  const btn = (cls, label, fn) => {
    const b = el('button', cls);
    b.type = 'button';
    if (label) b.setAttribute('aria-label', label);
    b.onclick = fn;
    return b;
  };
  const text = (tag, cls, s) => { const n = el(tag, cls, s ?? ''); n.dir = 'auto'; return n; };

  /** صورة تظهر حين تكتمل، ولها بديل. الفاشلة تختفي ويبقى سطحها، فلا إطار مكسور. */
  function pic(src, cls = '', { eager = false, fallback = null, official = null, at = null } = {}) {
    const i = el('img', `dw-img ${cls}`.trim());
    i.alt = '';
    i.decoding = 'async';
    if (!eager) i.loading = 'lazy';
    i.referrerPolicy = 'no-referrer';
    if (at) i.style.objectPosition = at;
    const list = [...new Set([shownCover(src), src, fallback, official])].filter(Boolean);
    i.onload = () => whenSeen(i, () => i.classList.add('in'));
    i.onerror = () => { list.shift(); if (list[0]) i.src = list[0]; else if (!healImage(i, [src, fallback, official])) i.remove(); };
    if (list[0]) i.src = list[0];
    if (i.complete && i.naturalWidth) i.classList.add('in');
    return i;
  }

  const star = (score) => { const n = el('span', 'dw-score'); n.innerHTML = glyph('star', { size: 13, filled: true }); n.append(el('b', null, Number(score).toFixed(1))); n.setAttribute('aria-label', `التقييم ${Number(score).toFixed(1)}`); return n; };
  const countOf = (x) => (x.count ? (x.kind === 'manga' ? `${x.count} فصل` : `${x.count} حلقة`) : null);
  /** سطر واحد بنقاط: التقييم، النوع، السنة، تصنيفان، العدد. */
  function facts(x, { genres = 2, form = true, count = true, lang = null } = {}) {
    const n = el('p', 'dw-facts');
    if (x.score) n.append(star(x.score));
    if (lang) n.append(el('span', 'dw-lang', lang));
    const bits = [form ? x.form : null, x.year ? String(x.year).slice(0, 4) : null, x.genres.slice(0, genres).map(genreAr).join('، ') || null, count ? countOf(x) : null].filter(Boolean);
    for (const b of bits) n.append(el('span', null, b));
    return n;
  }
  /** الشعار إن وُجد، وإلا الاسم. المكان حيّ (logo-mark.js): شعار تأخر يحل محل الاسم حين يصل. */
  function mark(x, logo = x.logo) {
    return liveMark(el('div', 'dw-mark'), {
      ref: x.ref, logo, ask: x.kind === 'anime' ? () => askAnimeLogo(x.n) : null,
      name: () => text('h2', `dw-name${x.title.length > 26 ? ' dw-name--long' : ''}`, x.title),
      picture: (src) => {
        const i = Object.assign(el('img', 'dw-logo'), { alt: x.title, decoding: 'async', referrerPolicy: 'no-referrer' });
        // شعار داكن على سواد لا يُقرأ: يُقاس مرة، والداكن يُعرض أبيض. مصدر الشعارات يسمح بالقراءة (CORS)
        i.crossOrigin = 'anonymous';
        i.onload = () => { if (darkInk(i)) i.classList.add('is-dark'); };
        i.onerror = () => { if (i.crossOrigin) { i.removeAttribute('crossorigin'); i.src = src; } };
        i.src = src;
        return i;
      },
    });
  }

  /** ما تعرفه البطاقة عن عملها، لنافذتها (card-life.js). */
  const life = (b, x) => cardWork(b, { ref: x.ref, work: { title: x.title, poster: x.cover, banner: x.wide, background: x.wide, wideBanner: x.wide, logo: x.logo, color: x.color, genres: x.genres, score: x.score, rating: x.score, year: x.year ? Number(String(x.year).slice(0, 4)) : null, type: x.type, form: x.form, chapters: x.kind === 'manga' ? x.count : null, episodes: x.kind === 'anime' ? x.count : null } });
  /** ملصق الشبكة: غلاف بلا إطار، والاسم سطران على الأكثر، وتحته ما يفرّقه. */
  function poster(x, open, { kind = false, key = '', lang = null } = {}) {
    const b = btn('dw-po', null, () => open(x, b));
    b.dataset.kind = x.kind;
    b.dataset.ref = x.ref;
    life(b, x);
    if (key) b.dataset.join = `${key}:${x.ref}`;
    const art = el('span', 'dw-art2');
    art.dataset.joinArt = '';
    art.append(pic(x.cover, '', { fallback: x.small, official: x.official }));
    const sub = el('span', 'dw-sub');
    if (x.score) sub.append(star(x.score));
    // كلمة واحدة بعد التقييم تكفي تحت غلاف ضيق: النوع حين تختلط الأنواع، وإلا السنة
    const tag = lang ? null : kind ? (x.kind === 'cinema' ? x.form : KIND[x.kind]) : x.kind === 'cinema' && x.score ? x.form : x.year ? String(x.year).slice(0, 4) : x.form;
    if (lang) sub.append(el('span', 'dw-lang', lang));
    if (tag) sub.append(el('span', null, tag));
    b.append(art, text('b', 'dw-t', x.title), sub);
    return b;
  }
  /** مشهد عريض داخل الشبكة: يكسر رتابة الأغلفة كل بضعة صفوف. */
  function wide(x, open, { key = '' } = {}) {
    const b = btn('dw-wide', null, () => open(x, b));
    if (key) b.dataset.join = `${key}:${x.ref}`;
    b.dataset.kind = x.kind;
    b.dataset.ref = x.ref;
    life(b, x);
    const copy = el('span', 'dw-wide-copy');
    copy.append(text('b', 'dw-wide-t', x.title), facts(x, { genres: 2, count: false }));
    b.append(pic(x.wide, '', { fallback: x.cover }), el('i', 'dw-veil'), copy);
    return b;
  }
  const skeleton = (n, cls = 'dw-po') => Array.from({ length: n }, () => { const p = el('div', `${cls} dw-sk`); p.append(el('span', 'dw-art2')); return p; });
  const note = (title, body, action = null) => {
    const n = el('div', 'dw-note');
    n.append(el('strong', null, title), el('p', null, body));
    if (action) { const b = btn('dw-btn dw-btn--quiet', null, action.run); b.append(el('span', null, action.label)); n.append(b); }
    return n;
  };
  /** تبديل طبقة بأخرى فوقها: الجديدة تظهر فوق القديمة ثم تُزال، فلا لحظة سوداء بينهما. */
  function crossfade(host, next) {
    const old = [...host.children];
    host.append(next);
    if (!old.length) return;
    run(next, [{ opacity: 0 }, { opacity: 1 }], { duration: DUR.big, easing: EASE.move, onDone: () => old.forEach((n) => n.remove()) });
  }
  /** مشهد واحد يملأ مكانه: صورته تظهر بتلاشيها حين تصل، والتالية تذوب فوقها. لا تتحرك ولا تكبر. */
  function still(host) {
    let now = null;
    host.classList.add('dw-still-host');
    const fade = (n, from, to, onDone) => run(n, [{ opacity: from }, { opacity: to }], { duration: DUR.big, easing: EASE.move, onDone });
    return {
      set(src, at = '50% 30%') {
        if (src === now) return;
        now = src;
        if (!src) { for (const n of [...host.children]) fade(n, 1, 0, () => n.remove()); return; }
        const n = pic(src, '', { eager: true, at }), had = host.childElementCount > 0;
        const put = () => { if (now !== src) return; const quick = !had && !n.dataset.late; if (quick) host.append(n); else if (had) crossfade(host, n); else { host.append(n); fade(n, 0, 1); } };
        if (n.complete && n.naturalWidth) return put();
        n.dataset.late = '1';
        n.addEventListener('load', put, { once: true });
      },
    };
  }
  // ───── الوصل داخل الصفحة: ما تتشاركه صفحات «اكتشف» فوق shared-element.js ─────
  /** ضوء من ألوان الغلاف: يُموّه مرة في لوحة صغيرة وتُمدّ، فلا مرشّح حي بعرض الشاشة يُحسب مع كل إطار. */
  function light(src) {
    const c = el('canvas', 'dw-amb in'), from = el('img');
    c.width = 48; c.height = 72;
    from.referrerPolicy = 'no-referrer';
    from.decoding = 'async';
    from.onload = () => {
      const g = c.getContext?.('2d', { willReadFrequently: true }); // بلا كرت الرسوم: تُرسم داخل طبقة عملها لا طبقة وحدها
      if (!g) return;
      const k = Math.max(60 / from.naturalWidth, 84 / from.naturalHeight), w = from.naturalWidth * k, h = from.naturalHeight * k;
      g.filter = 'blur(5px) saturate(1.25)';
      g.drawImage(from, (48 - w) / 2, (72 - h) / 2, w, h);
    };
    if (src) from.src = src;
    return c;
  }
  /** ضوء الغلاف خلف كل شيء: لا ينقطع بين عمل والذي يليه. */
  function glow() {
    const node = el('div', 'dw-glow');
    let next = null;
    return {
      node,
      set(src) { node.replaceChildren(light(src)); next = null; },
      turn(src) { if (next) { for (const n of [...node.children]) if (n !== next) n.remove(); } next = light(src); node.append(next); return [[next, [{ opacity: 0 }, { opacity: 0.6 }]]]; },
      settle(on) { if (!next) return; if (on) for (const n of [...node.children]) { if (n !== next) n.remove(); } else next.remove(); next = null; },
    };
  }
  /** نصوص متراكبة في مكان واحد: القديم يخرج والجديد يدخل على زمن النافذة نفسه، كل سطر بعمقه. */
  const stackStates = (box) => new Map([...box.children].map((n) => [n, [...n.children].map((c) => { const s = globalThis.getComputedStyle?.(c); return { opacity: s?.opacity ?? '1', transform: s?.transform === 'none' || !s ? 'translate3d(0px, 0px, 0px)' : s.transform }; })]));
  function stackSwap(box, fresh, states, { dir = 1, axis = 'x', far = SHIFT.swap } = {}) {
    // إزاحة خفيفة وتلاشٍ، بلا ميل ولا عمق (المالك، 31 ديسمبر 2026: «كرهت الانتقالات المبهرجة»)
    const to = (_k, d) => (axis === 'x' ? `translate3d(${far * d}px, 0px, 0px)` : `translate3d(0px, ${far * d}px, 0px)`);
    const out = [];
    for (const [n, kids] of states) { n.classList.add('is-old'); [...n.children].forEach((c, k) => { if (kids[k]) out.push([c, [{ ...kids[k], offset: 0 }, { opacity: 0, transform: to(k, dir), offset: 0.4 + k * 0.02 }, { opacity: 0, transform: to(k, dir), offset: 1 }]]); }); }
    box.append(fresh);
    [...fresh.children].forEach((c, k) => out.push([c, [{ opacity: 0, transform: to(k, -dir), offset: 0 }, { opacity: 0, transform: to(k, -dir), offset: 0.4 + k * 0.05 }, { opacity: 1, transform: 'translate3d(0px, 0px, 0px)', offset: 1 }]]));
    return out;
  }
  /** بعد الحركة طبقة واحدة: الجديدة، أو السابقة إن رجع الإصبع. */
  function stackKeep(box, fresh) { const keep = fresh ?? box.firstElementChild; for (const n of [...box.children]) if (n !== keep) n.remove(); keep?.classList.remove('is-old'); }
  /** تبديل نص وحده بلا نافذة (رقم القمة، سطر معلوماتها). */
  function stackTurn(box, fresh, o) { if (reduced() || !box.childElementCount) { box.replaceChildren(fresh); return; } const states = stackStates(box); box.turn?.drop(); box.turn = track(stackSwap(box, fresh, states, o), { onEnd: () => stackKeep(box, fresh) }); }
  /**
   * قائمة تتبدل: ما بقي في مكانه لا يُمس، وما دخل أو تغيّر مكانه يظهر بتلاشٍ قصير حيث هو. لا شيء يمشي بين القائمتين: كان عنوان
   * القسم ينزل فوق صورة «أقرب نتيجة» نصف ثانية وأكثر مع كل نتيجة تصل (31 ديسمبر 2026).
   */
  function join(root, mutate) {
    if (reduced()) return void mutate();
    const places = () => new Map([...root.querySelectorAll('[data-join]')].map((n) => [n.dataset.join, [n, n.getBoundingClientRect()]]));
    const was = places();
    mutate();
    const entered = [];
    for (const [key, [n, r]] of places()) {
      if (!r.width || r.bottom < 0 || r.top > innerHeight) continue;
      const old = was.get(key)?.[1];
      if (old && Math.abs(old.top - r.top) < 2 && Math.abs(old.left - r.left) < 2) continue;
      if (!entered.some((p) => p.contains(n))) entered.push(n);
    }
    for (const n of entered) run(n, [{ opacity: 0 }, { opacity: 1 }], { duration: DUR.exit, easing: EASE.move, fill: 'backwards' });
  }
  /** أسماء بلا حاويات، والمختار أكبر وأوضح (لغة «مكتبتي»). */
  function names(list, current, pick, { cls = '', label = '' } = {}) {
    const nav = el('nav', `dw-names ${cls}`.trim());
    nav.setAttribute('role', 'tablist');
    nav.dataset.tabMotion = 'self';
    if (label) nav.setAttribute('aria-label', label);
    const set = (v) => { for (const b of nav.children) { const on = b.dataset.v === v; b.classList.toggle('on', on); b.setAttribute('aria-selected', String(on)); } };
    for (const [v, l] of list) {
      const b = btn('dw-n', null, () => pick(v));
      b.dataset.v = v;
      b.setAttribute('role', 'tab');
      b.textContent = l;
      nav.append(b);
    }
    set(current);
    return { nav, set };
  }
  function section(cls, title, { more = null, moreLabel = 'الكل', sub = null } = {}) {
    const s = el('section', `dw-sec ${cls}`);
    if (title) {
      const h = el('header', 'dw-sh');
      h.dataset.join = `head:${cls}`;
      const t = el('div');
      t.append(el('h2', null, title));
      if (sub) t.append(el('p', null, sub));
      h.append(t);
      if (more) { const b = btn('dw-more', `${title}: ${moreLabel}`, more); b.innerHTML = `<span>${moreLabel}</span>${glyph('chevron', { size: 16 })}`; h.append(b); }
      s.append(h);
    }
    return s;
  }

  return { glow, light, stackStates, stackSwap, stackKeep, stackTurn, join, section, btn, text, pic, star, facts, mark, poster, wide, skeleton, note, crossfade, still, names };
}
