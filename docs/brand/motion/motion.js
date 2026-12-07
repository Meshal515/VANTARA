// نظام الحركة الموحّد (قيد المراجعة): ثلاثة منحنيات وخمس مدد، وكل مشهد يستعملها وحدها.
const M = {
  enter: 'cubic-bezier(0.16, 1, 0.3, 1)', exit: 'cubic-bezier(0.4, 0, 1, 1)', move: 'cubic-bezier(0.65, 0, 0.35, 1)', spring: 'cubic-bezier(0.3, 1.5, 0.5, 1)',
  t: { press: 120, small: 200, out: 260, in: 360, big: 420 },
};
const run = (el, keys, o) => el && el.animate(keys, { fill: 'both', ...o });
const SCENES = {
  controls(s) {
    const top = s.querySelector('.top'), bot = s.querySelector('.bot'), mid = s.querySelector('.mid'), sc = s.querySelector('.scrim');
    run(sc, [{ opacity: 0 }, { opacity: 1 }], { duration: M.t.small, easing: M.enter });
    run(top, [{ opacity: 0, transform: 'translateY(-8px)' }, { opacity: 1, transform: 'none' }], { duration: M.t.small, easing: M.enter });
    run(bot, [{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], { duration: M.t.small, easing: M.enter });
    run(mid, [{ opacity: 0, transform: 'scale(.94)' }, { opacity: 1, transform: 'none' }], { duration: M.t.in, easing: M.enter });
    run(s.querySelector('.skip'), [{ opacity: 0, transform: 'translateX(24px)' }, { opacity: 1, transform: 'none' }], { duration: M.t.in, delay: 80, easing: M.enter });
  },
  hover(s) {
    const bar = s.querySelector('.bar');
    // أثناء المرور والسحب تختفي أزرار الوسط فلا تغطيها المعاينة
    run(s.querySelector('.mid'), [{ opacity: 1 }, { opacity: 0 }], { duration: M.t.small, easing: M.exit });
    run(bar, [{ transform: 'scaleY(.5)' }, { transform: 'none' }], { duration: M.t.small, easing: M.enter });
    run(s.querySelector('.kn'), [{ transform: 'translate(-50%,-50%) scale(.4)' }, { transform: 'translate(-50%,-50%) scale(1)' }], { duration: M.t.small, easing: M.spring });
    run(s.querySelector('.tip'), [{ opacity: 0, transform: 'translate(-50%, 8px) scale(.94)' }, { opacity: 1, transform: 'translate(-50%,0) scale(1)' }], { duration: M.t.out, easing: M.enter });
  },
  panel(s) {
    const p = s.querySelector('.pn');
    run(s.querySelector('.scrim'), [{ background: 'rgba(0,0,0,0)' }, { background: 'rgba(0,0,0,.45)' }], { duration: M.t.in, easing: M.enter });
    run(p, [{ opacity: 0, transform: 'translateX(32px)' }, { opacity: 1, transform: 'none' }], { duration: M.t.in, easing: M.enter });
    [...p.querySelectorAll('h2, .seg2, .lg, .rw')].slice(0, 12).forEach((r, i) => run(r, [{ opacity: 0, transform: 'translateX(12px)' }, { opacity: 1, transform: 'none' }], { duration: M.t.in, delay: 60 + i * 30, easing: M.enter }));
  },
  seek(s) {
    const b = s.querySelector('[data-k="fwd"]'), svg = b.querySelector('svg'), plus = s.querySelector('.plus');
    run(b, [{ transform: 'scale(1)' }, { transform: 'scale(.9)', offset: .25 }, { transform: 'scale(1)' }], { duration: M.t.out, easing: M.spring });
    run(svg, [{ transform: 'rotate(0)' }, { transform: 'rotate(90deg)', offset: .55 }, { transform: 'rotate(0)' }], { duration: M.t.big, easing: M.move });
    run(plus, [{ opacity: 0, transform: 'translate(-50%, 0)' }, { opacity: 1, transform: 'translate(-50%, -18px)', offset: .25 }, { opacity: 1, transform: 'translate(-50%, -26px)', offset: .7 }, { opacity: 0, transform: 'translate(-50%, -34px)' }], { duration: 480, easing: M.enter });
  },
  section(s) {
    // الجديد يدخل من جهة ترتيبه، والقديم يخرج 24% ويُعتم تمامًا، ولا يبقى منه شيء
    run(s.querySelector('.old'), [{ transform: 'none', opacity: 1 }, { transform: 'translateX(24%)', opacity: 0 }], { duration: M.t.big, easing: M.move });
    run(s.querySelector('.new'), [{ transform: 'translateX(-100%)' }, { transform: 'none' }], { duration: M.t.big, easing: M.move });
    // الرأس والشريط ثابتان: اسم القسم يتبدّل بتلاشٍ متقاطع في منتصف الحركة
    run(s.querySelector('.old-top'), [{ opacity: 1 }, { opacity: 1, offset: .3 }, { opacity: 0, offset: .6 }, { opacity: 0 }], { duration: M.t.big, easing: 'linear' });

  },
};
window.playScene = (id) => { const s = document.getElementById(id); const k = s.querySelector('[data-anim]').dataset.anim; SCENES[k](s); };
window.MOTION = M;
