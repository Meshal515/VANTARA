/**
 * أجزاء «اكتشف» المشتركة: الصورة، والبطاقة، وسطر المعلومات، والاسم أو الشعار. كل صفحاته تبني منها، فالعمل يبدو
 * نفسه في المشهد والنتائج والتصنيف والاختيار.
 */
import { DUR, EASE, run } from '../motion-system.js';

export const WORLDS = Object.freeze([['all', 'الكل'], ['anime', 'أنمي'], ['manga', 'مانجا'], ['cinema', 'سينما']]);
export const KIND = Object.freeze({ anime: 'أنمي', manga: 'مانجا', cinema: 'سينما' });

/** هل حبر الشعار كله أغمق من أن يُقرأ على أسود؟ يكفي عُشره مضيئًا أو ملوّنًا ليبقى بلونه. */
export function darkInk(img, doc = globalThis.document) {
  try {
    const c = doc.createElement('canvas');
    c.width = 48; c.height = 24;
    const g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(img, 0, 0, 48, 24);
    const d = g.getImageData(0, 0, 48, 24).data;
    let lit = 0, n = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 120) { n += 1; if (Math.max(d[i], d[i + 1], d[i + 2]) > 150) lit += 1; }
    return n > 12 && lit / n < 0.1;
  } catch { return false; }
}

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
  function pic(src, cls = '', { eager = false, fallback = null, at = null } = {}) {
    const i = el('img', `dw-img ${cls}`.trim());
    i.alt = '';
    i.decoding = 'async';
    if (!eager) i.loading = 'lazy';
    i.referrerPolicy = 'no-referrer';
    if (at) i.style.objectPosition = at;
    const list = [src, fallback].filter(Boolean);
    i.onload = () => i.classList.add('in');
    i.onerror = () => { list.shift(); if (list[0]) i.src = list[0]; else i.remove(); };
    if (list[0]) i.src = list[0];
    if (i.complete && i.naturalWidth) i.classList.add('in');
    return i;
  }

  const star = (score) => { const n = el('span', 'dw-score'); n.innerHTML = glyph('star', { size: 13, filled: true }); n.append(el('b', null, Number(score).toFixed(1))); n.setAttribute('aria-label', `التقييم ${Number(score).toFixed(1)}`); return n; };
  const countOf = (x) => (x.count ? (x.kind === 'manga' ? `${x.count} فصل` : `${x.count} حلقة`) : null);
  /** سطر واحد بنقاط: التقييم، النوع، السنة، تصنيفان، العدد. */
  function facts(x, { genres = 2, form = true, count = true } = {}) {
    const n = el('p', 'dw-facts');
    if (x.score) n.append(star(x.score));
    const bits = [form ? x.form : null, x.year ? String(x.year).slice(0, 4) : null, x.genres.slice(0, genres).map(genreAr).join('، ') || null, count ? countOf(x) : null].filter(Boolean);
    for (const b of bits) n.append(el('span', null, b));
    return n;
  }
  /** الشعار إن وُجد، وإلا الاسم. شعار تعذّر تحميله يعود اسمًا في مكانه. */
  function mark(x, logo = x.logo) {
    const box = el('div', 'dw-mark');
    const name = () => { const t = text('h2', `dw-name${x.title.length > 26 ? ' dw-name--long' : ''}`, x.title); box.replaceChildren(t); };
    if (!logo) { name(); return box; }
    const i = el('img', 'dw-logo');
    i.alt = x.title; i.decoding = 'async'; i.referrerPolicy = 'no-referrer';
    // شعار داكن على سواد لا يُقرأ: يُقاس مرة، والداكن يُعرض أبيض. مصدر الشعارات يسمح بالقراءة (CORS)
    i.crossOrigin = 'anonymous';
    i.onload = () => { if (darkInk(i)) i.classList.add('is-dark'); };
    i.onerror = () => { if (i.crossOrigin) { i.removeAttribute('crossorigin'); i.src = logo; } else name(); };
    i.src = logo;
    box.append(i);
    return box;
  }

  /** ملصق الشبكة: غلاف بلا إطار، والاسم سطران على الأكثر، وتحته ما يفرّقه. */
  function poster(x, open, { kind = false } = {}) {
    const b = btn('dw-po', null, () => open(x));
    b.dataset.kind = x.kind;
    b.dataset.ref = x.ref;
    const art = el('span', 'dw-art2');
    art.append(pic(x.cover, '', { fallback: x.small }));
    const sub = el('span', 'dw-sub');
    if (x.score) sub.append(star(x.score));
    // كلمة واحدة بعد التقييم تكفي تحت غلاف ضيق: النوع حين تختلط الأنواع، وإلا السنة
    const tag = kind ? (x.kind === 'cinema' ? x.form : KIND[x.kind]) : x.kind === 'cinema' && x.score ? x.form : x.year ? String(x.year).slice(0, 4) : x.form;
    if (tag) sub.append(el('span', null, tag));
    b.append(art, text('b', 'dw-t', x.title), sub);
    return b;
  }
  /** مشهد عريض داخل الشبكة: يكسر رتابة الأغلفة كل بضعة صفوف. */
  function wide(x, open) {
    const b = btn('dw-wide', null, () => open(x));
    b.dataset.kind = x.kind;
    b.dataset.ref = x.ref;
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
      const t = el('div');
      t.append(el('h2', null, title));
      if (sub) t.append(el('p', null, sub));
      h.append(t);
      if (more) { const b = btn('dw-more', `${title}: ${moreLabel}`, more); b.innerHTML = `<span>${moreLabel}</span>${glyph('chevron', { size: 16 })}`; h.append(b); }
      s.append(h);
    }
    return s;
  }

  return { section, btn, text, pic, star, facts, mark, poster, wide, skeleton, note, crossfade, names };
}
