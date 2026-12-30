/**
 * شكل بنر الرئيسية، وعمقه وأنت تنزل (اعتماد المالك، 30 ديسمبر 2026)، في كل المقاسات.
 *
 * «السينمائي» (الأساس): الصورة تملأ أغلب الشاشة وتغوص. «المتوسّع»: بنر عريض ينفتح ويضيق (hero-expand.js)،
 * والمانجا فيه مسرح أغلفتها نفسه. الاختيار في المظهر.
 * الشكل كله في home-look.css تحت `data-home-style` على جذر التطبيق. والعمق صفوف في DEPTH_SPECS يركّبها
 * mountDepth، فيجري على خيط الرسم مع الإصبع لا من JavaScript.
 */
import { homeStyleOf } from './appearance.js';
import { mountDepth } from './depth.js';

export const PHONE_QUERY = '(max-width: 699px)';
const HOMES = { manga: '#mangaHome .mg-hero', anime: '#animeHome .ah-hero', cinema: '#cinemaHome .cn-bill' };
const mounted = new Map();

/** البنر السينمائي على الجوال: شاشة طولية، فالغلاف الطولي يملؤها بلا قص (قرار المالك، 30 ديسمبر 2026). */
export const portraitHero = () => Boolean(globalThis.matchMedia?.(PHONE_QUERY)?.matches) && homeStyleOf() === 'cinematic';

export const expandingHero = () => homeStyleOf() === 'calm';

function unmount(section) {
  const m = mounted.get(section);
  if (!m) return;
  mounted.delete(section);
  m.off?.();
}

/**
 * يركّب عمق بنر قسم. البنر يُبنى قبل دخوله الصفحة، والمحرك يقرأ أسلوبه المحسوب، فالتركيب بعد دخوله.
 * @param {string} section
 * @param {HTMLElement} hero
 * @param {() => boolean} active القسم هو الظاهر الآن
 * @param {(() => void)|null} restyle يعيد رسم البنر حين يتغيّر الاختيار (السينما: غلاف أو بانر)
 */
export function mountHomeDepth(section, hero, active, restyle = null) {
  unmount(section);
  const entry = { hero, active, restyle, off: null };
  mounted.set(section, entry);
  const go = (tries) => {
    if (mounted.get(section) !== entry || !globalThis.window) return;
    if (!hero.isConnected) return void (tries > 0 ? requestAnimationFrame(() => go(tries - 1)) : unmount(section));
    const phone = Boolean(globalThis.matchMedia?.(PHONE_QUERY)?.matches);
    entry.off = mountDepth('home', `${section}-${homeStyleOf()}${phone ? '' : '-wide'}`, {
      hero, active,
      scope: `.v35 ${HOMES[section]}`,
      styleId: `home-depth-${section}`,
      spanOf: () => hero.offsetHeight,
      prefix: 'hm',
    });
  };
  globalThis.requestAnimationFrame?.(() => go(30));
}

/** تغيّر الاختيار في المظهر: الأبعاد والصفوف تُركَّب من جديد على البنرات الحالية. */
export function refreshHomeLooks() {
  for (const [section, m] of [...mounted]) {
    // من يبني بنره من جديد يركّب عمقه بنفسه
    if (m.restyle) m.restyle();
    else mountHomeDepth(section, m.hero, m.active);
  }
}

export function releaseHomeLooks() {
  for (const section of [...mounted.keys()]) unmount(section);
}

/** نقاط البنر: أين أنت من مجموعة اليوم. سبع على الأكثر مهما كثرت. تظهر في السينمائي وحده (home-look.css). */
export function heroDots(el) {
  const node = el('div', 'hl-dots');
  node.setAttribute('aria-hidden', 'true');
  return {
    node,
    set(index, total) {
      const n = total > 1 ? Math.min(total, 7) : 0;
      const on = total <= 7 ? index : Math.round((index / (total - 1)) * 6);
      node.replaceChildren(...Array.from({ length: n }, (_, i) => el('i', i === on ? 'on' : '')));
    },
  };
}

/** زرّا البنر الجانبيان: «قائمتي» بحالته، و«التفاصيل». الشكل من home-look.css (دائري، وفي السينما شبه حاد). */
export function heroSideButtons({ el, glyph, name, isOn, toggle, details }) {
  const make = (cls, label, run) => {
    const b = el('button', `hl-side ${cls}`);
    b.type = 'button';
    b.setAttribute('aria-label', label);
    b.onclick = run;
    return b;
  };
  const list = make('hl-side--list', name, () => { toggle(); paint(); });
  const paint = () => {
    const on = Boolean(isOn());
    list.innerHTML = glyph(on ? 'check' : 'plus', { size: 22 });
    list.setAttribute('aria-pressed', String(on));
  };
  paint();
  const more = make('hl-side--more', 'التفاصيل', details);
  more.innerHTML = glyph('info', { size: 22 });
  return [list, more];
}
