// Extracted from cinema.js (createCinema) by tools/agent/module-split.mjs factory.
// Closure inputs: stable = destructured once; live = read through ctx getters so reassignments stay visible.
import { glyph } from '../icons.js';
import { pop, progressFill, reduced } from '../motion.js';

export function createCinemaHero(ctx) {
  const { HERO_FULL_BLEED, HERO_SECONDS, deps, el, facts, image, inList, openWork, opener, q, titleMark, toast, toggleList } = ctx;
  // live: button, genreAr, state

  // ───────────── الواجهة الكبرى ─────────────
  // الصورة كاملة بلا ما يغطيها؛ العنوان والأزرار تحتها. تتبدّل كل 8 ثوانٍ
  // بتلاشٍ هادئ، والسحب يقلّبها يدويًا.

  function billboard(items) {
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
    box.append(stage, info, ticks);
    ctx.state.hero = { index: 0, tween: null, items };

    // الانتقال: الصورة الجديدة تدخل من جهة التقليب وتذوب فوق السابقة (التي تنزاح قليلًا
    // للجهة الأخرى)، والكلام تحتها يخرج ويدخل بنفس الاتجاه. CSS لا GSAP: لا شيء يبدأ
    // مخفيًا ويعلق إن تعطّل محرك الحركة.
    const frame = (fn) => requestAnimationFrame(() => requestAnimationFrame(fn));
    const warmed = new Set();
    const warmSlide = (idx) => {
      const item = items[idx];
      const url = item?.background ?? item?.poster;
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
      const img = image(m.background ?? m.poster, 'cn-img cn-bill-img', { eager: true, hero: true, sharp: HERO_FULL_BLEED });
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
        img.addEventListener('error', settle, { once: true });
      }
      if (items.length > 1) {
        warmSlide((i + 1) % items.length);
        if (items.length > 2) warmSlide((i + 2) % items.length);
        warmSlide((i - 1 + items.length) % items.length);
      }

      const top = el('div', 'cn-bill-top');
      top.append(titleMark(m, 'cn-bill-mark'), facts(m));
      const genres = (m.genres ?? []).slice(0, 3).map(ctx.genreAr).join(' · ');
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
        b.style.transform = k < i ? 'scaleX(1)' : 'scaleX(0)';
      });
      ctx.state.hero.tween?.kill?.();
      if (items.length > 1 && !reduced()) ctx.state.hero.tween = progressFill(bars[i], HERO_SECONDS, () => next(1));
      else bars[i].style.transform = 'scaleX(1)';
    };
    const next = (step) => {
      if (!box.isConnected) return;
      if (document.hidden || deps.currentPage() !== 'home' || q('cinemaHome').hidden || q('home')?.classList.contains('layering')) {
        // خارج الشاشة أو أثناء تبديل الأقسام (حركة واحدة على الشاشة): لا تقليب في الخلفية، نعيد المحاولة لاحقًا
        ctx.state.hero.tween = progressFill(bars[ctx.state.hero.index], HERO_SECONDS, () => next(step));
        return;
      }
      // التالي يدخل من اليسار (اتجاه القراءة العربي)، والسابق من اليمين
      paint((ctx.state.hero.index + step + items.length) % items.length, false, step > 0 ? -1 : 1);
    };

    // سحب أفقي على الصورة: تتبع الإصبع قليلًا (تعرف أنك تقلّب)، ثم تقلّب أو ترجع بهدوء
    let x0 = null;
    let dragged = 0;
    const current = () => stage.querySelector('.cn-bill-img:last-child');
    const follow = (dx) => {
      const top = current();
      if (top) top.style.setProperty('--drag', `${dx * 0.18}px`);
      info.style.setProperty('--drag', `${dx * 0.12}px`);
    };
    stage.addEventListener('pointerdown', (e) => {
      x0 = e.clientX;
      dragged = 0;
      box.classList.add('dragging');
    }, { passive: true });
    stage.addEventListener('pointermove', (e) => {
      if (x0 === null || reduced()) return;
      dragged = e.clientX - x0;
      follow(dragged);
    }, { passive: true });
    const release = (e) => {
      if (x0 === null) return;
      const dx = (e?.clientX ?? x0) - x0;
      x0 = null;
      box.classList.remove('dragging');
      follow(0);
      if (Math.abs(dx) > 40) next(dx > 0 ? 1 : -1);
      else if (e?.type === 'pointerup' && Math.abs(dragged) < 8) void openWork(items[ctx.state.hero.index]);
    };
    stage.addEventListener('pointerup', release);
    stage.addEventListener('pointercancel', release);
    stage.addEventListener('pointerleave', (e) => x0 !== null && release(e));
    paint(0, true);
    return box;
  }

  return { billboard };
}
