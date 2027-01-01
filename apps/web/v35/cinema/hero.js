// Extracted from cinema.js (createCinema) by tools/agent/module-split.mjs factory.
// Closure inputs: stable = destructured once; live = read through ctx getters so reassignments stay visible.
import { glyph } from '../icons.js';
import { pop, reduced } from '../motion.js';
import { createWorkFlow } from '../flow.js';
import { DUR } from '../motion-system.js';
import { arriving, dwell } from '../arrival.js';
import { createExpandBanner } from '../hero-expand.js';
import { expandingHero, heroDots, mountHomeDepth, portraitHero } from '../home-look.js';

export function createCinemaHero(ctx) {
  const { HERO_FULL_BLEED, HERO_SECONDS, deps, el, facts, image, inList, openWork, opener, q, titleMark, toast, toggleList } = ctx;
  // live: button, genreAr, state

  // ───────────── الواجهة الكبرى ─────────────
  // الصورة كاملة بلا ما يغطيها؛ العنوان والأزرار تحتها. تتبدّل كل 8 ثوانٍ
  // بتلاشٍ هادئ، والسحب يقلّبها يدويًا.

  /** الشعار والسطر والأزرار لعمل: للبنر السينمائي وللمتوسّع معًا. */
  function linesFor(m) {
    const top = el('div', 'cn-bill-top');
    const line = facts(m);
    const genres = (m.genres ?? []).slice(0, 3).map(ctx.genreAr).join(' · ');
    // الجوال: سطر معلومات واحد فيه التصنيف (home-look.css يخفي السطر الثاني)
    if (genres) line.append(el('span', 'cn-bill-g', (m.genres ?? []).slice(0, 2).map(ctx.genreAr).join('، ')));
    top.append(titleMark(m, 'cn-bill-mark'), line);
    const actions = el('div', 'cn-bill-actions');
    const play = ctx.button('cn-btn cn-btn--play', `${glyph('play', { size: 18, filled: true })}<span>شاهد</span>`, () => void openWork(m)); // بطاقة العمل أولًا كالأنمي، لا السيرفرات (المالك، 31 ديسمبر 2026)
    const later = ctx.button('cn-btn cn-btn--ghost', '', () => {
      const on = toggleList('later', m);
      paintLater();
      pop(later);
      toast(on ? 'أُضيف إلى «شاهد لاحقًا»' : 'أُزيل من «شاهد لاحقًا»');
    });
    const paintLater = () => {
      const on = inList('later', m.id);
      later.innerHTML = `${glyph(on ? 'check' : 'plus', { size: 18 })}<span>قائمتي</span>`;
      later.setAttribute('aria-pressed', String(on));
    };
    paintLater();
    const more = opener(ctx.button('cn-btn cn-btn--icon', `${glyph('info', { size: 20 })}<span>التفاصيل</span>`, null, 'التفاصيل'), m);
    actions.append(play, later, more);
    return { top, genres, actions };
  }

  /** البنر المتوسّع (المظهر): الأعمال نفسها بترتيبها، وصورها العريضة كاملة. */
  function expanding(items) {
    const box = el('section', 'cn-bill cn-bill--expand');
    ctx.state.hero = { index: 0, tween: null, items };
    const banner = createExpandBanner({
      el, label: 'أعمال رائجة',
      items: items.map((m) => ({
        label: m.title ?? m.name ?? '', poster: m.poster,
        load: async () => ({ src: m.background ?? m.poster, poster: m.poster }),
        info: () => { const { top, actions } = linesFor(m); return [top, actions]; },
        open: () => void openWork(m),
      })),
      onSelect: (i) => { ctx.state.hero.index = i; },
    });
    box.append(banner.node);
    mount(box, items);
    return box;
  }
  const mount = (box, items, active = () => deps.currentPage() === 'home' && !q('cinemaHome').hidden) => mountHomeDepth('cinema', box, active, () => {
    ctx.state.hero.tween?.kill?.();
    if (box.isConnected) box.replaceWith(billboard(items));
  });

  function billboard(items) {
    return expandingHero('cinema') ? expanding(items) : cinematic(items);
  }

  function cinematic(items) {
    const box = el('section', 'cn-bill');
    const stage = el('div', 'cn-bill-stage');
    const lines = el('div', 'flow-lines');
    const dots = heroDots(el, items.length);
    const lift = el('div', 'cn-bill-lift');
    lift.append(lines);
    box.append(stage, lift, dots.node);
    // tween: ما يوقفه من يعيد رسم الرئيسية (cinema/home.js)
    ctx.state.hero = { index: 0, tween: { kill: () => count.stop() }, items };

    const coverOf = (m) => (portraitHero('cinema') && m.poster ? m.poster.replace(/(metahub\.space\/poster)\/(small|medium)\//, '$1/large/') : null);
    box.classList.toggle('is-cover', items.some(coverOf));
    const painted = (img) => (img.complete && img.naturalWidth ? null : new Promise((done) => {
      img.addEventListener('load', done, { once: true });
      // الصورة تجرّب بديلها بعد الخطأ (bits.js): السابقة تبقى حتى تصل، أو تنتهي البدائل. كانت تُزال فيظهر سواد
      img.addEventListener('error', () => setTimeout(() => { if (img.classList.contains('failed')) done(); }, 0));
    }));
    const build = (i) => {
      const m = items[i], cover = coverOf(m);
      const art = el('span', 'cn-bill-art');
      const img = image(cover ?? m.background ?? m.poster, 'cn-img cn-bill-img', { eager: true, hero: true, sharp: HERO_FULL_BLEED, fallback: cover ? [m.poster, m.background] : null });
      art.append(img);
      const root = el('div', 'cn-bill-info');
      const { top, genres, actions } = linesFor(m);
      // سطر الأنواع يُحجز دائمًا (ولو فارغًا): لا تقفز الأزرار بين شريحة وأخرى
      const kinds = el('p', 'cn-bill-genres', genres || '\u00a0');
      root.append(top, kinds, actions);
      return { art, root, copy: [top, kinds], steady: [actions], shown: painted(img) };
    };
    const at = (i) => (i + items.length) % items.length;
    const count = dwell(HERO_SECONDS, { seen: () => {
      if (!box.isConnected) return null;
      // ومن نزل تحت البنر يقرأ ما تحته: لا تتبدل الصورة فوقه وهو يتحرك (قرار المالك، 30 ديسمبر 2026)
      // خارج الشاشة أو أثناء تبديل الأقسام (حركة واحدة على الشاشة): لا تقليب في الخلفية، والعدّ من أوله حين يرجع
      return !(document.hidden || globalThis.scrollY > 40 || deps.currentPage() !== 'home' || q('cinemaHome').hidden || q('home')?.classList.contains('layering') || arriving(q('home')));
    }, turn: () => flow.go(at(flow.at + 1), 1, { duration: DUR.expand }) });
    const hold = count.stop;
    const wait = () => { hold(); if (items.length > 1 && !reduced()) count.start(); };
    // التالي يدخل من اليسار (اتجاه القراءة العربي)، والسابق من اليمين
    const flow = createWorkFlow({
      // السحب على البنر كله: على الصورة وعلى الكلام والأزرار
      stage: box, pictures: stage, lines, build,
      next: (i, side) => (items.length > 1 ? at(i + side) : null),
      dots,
      onAim: (i) => { ctx.state.hero.index = i; },
      // الإصبع على البنر يوقف التقليب وحده، والمهلة تبدأ من جديد حين يستقر
      onGrab: hold,
      onRest: () => wait(),
      onRelease: () => wait(),
    });
    stage.addEventListener('click', () => void openWork(items[ctx.state.hero.index]));
    flow.set(0);
    mount(box, items);
    return box;
  }

  return { billboard };
}
