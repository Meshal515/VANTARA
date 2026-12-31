// Extracted from anime.js (createAnime) by tools/agent/module-split.mjs factory.
// Closure inputs: stable = destructured once; live = read through $ctx getters so reassignments stay visible.
import { glyph } from '../icons.js';
import { swapImage } from '../motion-system.js';
import { whenSeen } from '../arrival.js';

export function createAnimeBits($ctx) {
  const { button, el, image } = $ctx;

  /**
   * صورة ظاهرة تُستبدل بأخرى بلا وميض: الجديدة تُحمَّل وتُفك خارج الصفحة ثم تحل محلها في إطار
   * واحد. تبديل src مباشرة كان يُفرغ الإطار لحظة (تختفي الصورة جزءًا من الثانية ثم ترجع).
   */
  function swapWhenReady(cur, src, opts = {}, onSwap = null) {
    if (!cur || !src || cur.dataset.want === src) return;
    cur.dataset.want = src;
    const next = image(src, cur.className.replace(/\s*\bloaded\b/, '') || 'an-img', { ...opts, eager: true });
    next.dataset.want = src;
    const done = () => {
      if (!cur.isConnected || cur.dataset.want !== src) return;
      // اللقطة الأوضح فشلت فرجعت إلى الصورة المعروضة نفسها: لا تبديل، وإلا قفزت قصّتها في إطار (31 ديسمبر 2026)
      if ((next.currentSrc || next.src) === (cur.currentSrc || cur.src)) return;
      next.classList.add('loaded');
      swapImage(cur, next);
      onSwap?.(next);
    };
    next.addEventListener('load', () => void (next.decode?.() ?? Promise.resolve()).then(() => whenSeen(cur, done), () => whenSeen(cur, done)), { once: true });
  }

  // ‹2› stateful statements in between stay in anime.js
  const tint = (node, color) => {
    if (color) node.style.setProperty('--art', color);
  };

  const progress = (ratio) => {
    const b = el('span', 'an-bar');
    const fill = el('i');
    fill.style.width = `${(ratio * 100).toFixed(1)}%`;
    b.append(fill);
    return b;
  };

  // ‹3› stateful statements in between stay in anime.js
  /** رقم الموسم من العنوان: «Season 4» · «4th Season» · «第4期» · «S2». */
  const seasonNumber = (r) => {
    const t = [r?.title, r?.romaji, r?.native].filter(Boolean).join(' | ');
    const hit = /\bseason\s*(\d{1,2})\b/i.exec(t) ?? /\b(\d{1,2})(?:st|nd|rd|th)\s+season\b/i.exec(t) ?? /第(\d{1,2})期/.exec(t) ?? /\bS(\d{1,2})\b/.exec(t);
    return hit ? Number(hit[1]) : null;
  };

  // ‹4› stateful statements in between stay in anime.js
  function rail(title, { sub, cls = '', items = [], card, more, shelf = /ah-cw-rail|--wide/.test(cls) ? 'wide' : /--top/.test(cls) ? 'rank' : 'cover' } = {}) {
    const s = el('section', `an-rail ${cls}`);
    s.dataset.reveal = '';
    const head = el('div', 'an-rail-head');
    const titles = el('div', 'an-rail-titles');
    titles.append(el('h2', null, title));
    if (sub) titles.append(el('span', 'an-rail-sub', sub));
    head.append(titles);
    if (more) head.append(button('an-more', `<span>الكل</span>${glyph('chevron', { size: 16 })}`, more));
    const strip = el('div', 'an-strip');
    // صف البطاقات (card-life.css). بلا «الكل»: صفوفه المكتملة كلها. shelf: null لصفحة العمل، ولها شبكتها
    if (shelf) { strip.dataset.shelf = shelf; if (!more) strip.dataset.shelfAll = ''; }
    strip.append(...items.map(card));
    s.append(head, strip);
    return s;
  }

  return { progress, rail, seasonNumber, swapWhenReady, tint };
}
