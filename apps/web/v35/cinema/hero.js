// Extracted from cinema.js (createCinema) by tools/agent/module-split.mjs factory.
// Closure inputs: stable = destructured once; live = read through ctx getters so reassignments stay visible.
import { glyph } from '../icons.js';
import { pop, progressFill, reduced } from '../motion.js';
import { drag } from '../motion-system.js';
import { createExpandBanner } from '../hero-expand.js';
import { expandingHero, mountHomeDepth, portraitHero } from '../home-look.js';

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
    const play = ctx.button('cn-btn cn-btn--play', `${glyph('play', { size: 18, filled: true })}<span>شاهد</span>`, () => void openWork(m, { autoplay: true }));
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
        label: m.title ?? m.name ?? '',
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
    return expandingHero() ? expanding(items) : cinematic(items);
  }

  function cinematic(items) {
    const box = el('section', 'cn-bill');
    const stage = el('div', 'cn-bill-stage');
    const info = el('div', 'cn-bill-info');
    const ticks = el('div', 'cn-bill-ticks');
    const bars = items.map(() => {
      const t = el('span', 'cn-tick');
      const fill = el('i');
      t.append(fill);
      ticks.append(t);
      return fill;
    });
    const lift = el('div', 'cn-bill-lift');
    lift.append(info);
    box.append(stage, lift, ticks);
    ctx.state.hero = { index: 0, tween: null, items };

    // الانتقال: الصورة الجديدة تدخل من جهة التقليب وتذوب فوق السابقة (التي تنزاح قليلًا
    // للجهة الأخرى)، والكلام تحتها يخرج ويدخل بنفس الاتجاه. CSS لا GSAP: لا شيء يبدأ
    // مخفيًا ويعلق إن تعطّل محرك الحركة.
    const frame = (fn) => requestAnimationFrame(() => requestAnimationFrame(fn));
    const warmed = new Set();
    const warmSlide = (idx) => {
      const item = items[idx];
      const url = portraitHero() && item?.poster ? item.poster.replace(/(metahub\.space\/poster)\/(small|medium)\//, '$1/large/') : item?.background ?? item?.poster;
      if (!url || warmed.has(url)) return;
      warmed.add(url);
      const pre = new Image();
      pre.decoding = 'async';
      pre.src = url;
    };
    let swapTimer = null;
    let paintSeq = 0;
    const paint = (i, first = false, from = -1) => {
      const seq = ++paintSeq;
      const m = items[i];
      ctx.state.hero.index = i;
      const calm = first || reduced();
      const cover = portraitHero() && m.poster ? m.poster.replace(/(metahub\.space\/poster)\/(small|medium)\//, '$1/large/') : null;
      box.classList.toggle('is-cover', Boolean(cover));
      const img = image(cover ?? m.background ?? m.poster, 'cn-img cn-bill-img', { eager: true, hero: true, sharp: HERO_FULL_BLEED, fallback: cover ? [m.poster, m.background] : null });
      img.classList.add('cn-bill-enter');
      if (!calm) img.style.setProperty('--from', String(from));
      const previous = [...stage.querySelectorAll('.cn-bill-img')];
      stage.append(img);
      const settle = () => {
        if (seq !== paintSeq) { img.remove(); return; }
        frame(() => {
          if (seq !== paintSeq) { img.remove(); return; }
          img.classList.add('loaded');
          img.classList.remove('cn-bill-enter');
          for (const old of previous) {
            if (!calm) old.style.setProperty('--to', String(-from));
            old.classList.add('cn-bill-leave');
          }
          // الصورة السابقة تبقى تحت حتى تكتمل الجديدة: لا وميض أسود بينهما
          setTimeout(() => previous.forEach((n) => n.remove()), 1300);
        });
      };
      if (img.complete && img.naturalWidth) settle();
      else {
        img.addEventListener('load', settle, { once: true });
        // الصورة تجرّب بديلها بعد الخطأ (bits.js): السابقة تبقى حتى تصل، أو تنتهي البدائل. كانت تُزال فيظهر سواد
        img.addEventListener('error', () => setTimeout(() => { if (img.classList.contains('failed')) settle(); }, 0));
      }
      if (items.length > 1) {
        warmSlide((i + 1) % items.length);
        if (items.length > 2) warmSlide((i + 2) % items.length);
        warmSlide((i - 1 + items.length) % items.length);
      }

      const { top, genres, actions } = linesFor(m);
      // سطر الأنواع يُحجز دائمًا (ولو فارغًا): لا تقفز الأزرار بين شريحة وأخرى
      const content = [top, el('p', 'cn-bill-genres', genres || '\u00a0'), actions];
      clearTimeout(swapTimer);
      if (calm) {
        info.classList.remove('is-out', 'no-anim');
        info.replaceChildren(...content);
      } else {
        info.style.setProperty('--shift', `${-from * 14}px`);
        info.classList.add('is-out');
        swapTimer = setTimeout(() => {
          info.classList.add('no-anim');
          info.style.setProperty('--shift', `${from * 14}px`);
          info.replaceChildren(...content);
          void info.offsetWidth; // يثبت نقطة البداية قبل الرجوع للمكان
          info.classList.remove('no-anim');
          frame(() => info.classList.remove('is-out'));
        }, 200);
      }

      bars.forEach((b, k) => {
        b.parentElement.classList.toggle('done', k < i);
        b.parentElement.classList.toggle('on', k === i);
        b.style.transform = k < i ? 'scaleX(1)' : 'scaleX(0)';
      });
      ctx.state.hero.tween?.kill?.();
      if (items.length > 1 && !reduced()) ctx.state.hero.tween = progressFill(bars[i], HERO_SECONDS, () => next(1));
      else bars[i].style.transform = 'scaleX(1)';
    };
    const next = (step) => {
      if (!box.isConnected) return;
      // ومن نزل تحت البنر يقرأ ما تحته: لا تتبدل الصورة فوقه وهو يتحرك (قرار المالك، 30 ديسمبر 2026)
      if (document.hidden || globalThis.scrollY > 40 || deps.currentPage() !== 'home' || q('cinemaHome').hidden || q('home')?.classList.contains('layering')) {
        // خارج الشاشة أو أثناء تبديل الأقسام (حركة واحدة على الشاشة): لا تقليب في الخلفية، نعيد المحاولة لاحقًا
        ctx.state.hero.tween = progressFill(bars[ctx.state.hero.index], HERO_SECONDS, () => next(step));
        return;
      }
      // التالي يدخل من اليسار (اتجاه القراءة العربي)، والسابق من اليمين
      paint((ctx.state.hero.index + step + items.length) % items.length, false, step > 0 ? -1 : 1);
    };

    // سحب أفقي على الصورة: تتبع الإصبع قليلًا (تعرف أنك تقلّب)، ثم تقلّب أو ترجع بهدوء
    const follow = (dx) => {
      stage.querySelector('.cn-bill-img:last-child')?.style.setProperty('--drag', `${dx * 0.18}px`);
      info.style.setProperty('--drag', `${dx * 0.12}px`);
    };
    drag(stage, {
      move: (dx) => { box.classList.add('dragging'); follow(dx); },
      end: (step) => { box.classList.remove('dragging'); follow(0); if (step) next(step); },
    });
    stage.addEventListener('click', () => void openWork(items[ctx.state.hero.index]));
    paint(0, true);
    mount(box, items);
    return box;
  }

  return { billboard };
}
