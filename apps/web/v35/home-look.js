/**
 * شكل بنر الرئيسية، وعمقه وأنت تنزل (اعتماد المالك، 30 ديسمبر 2026)، في كل المقاسات.
 *
 * «السينمائي» (الأساس): الصورة تملأ أغلب الشاشة وتغوص. «المتوسّع»: بنر عريض ينفتح ويضيق (hero-expand.js)،
 * والمانجا فيه مسرح أغلفتها نفسه. الاختيار في المظهر.
 * الشكل كله في home-look.css تحت `data-home-<القسم>` على جذر التطبيق. والعمق صفوف في DEPTH_SPECS يركّبها
 * mountDepth، فيجري على خيط الرسم مع الإصبع لا من JavaScript.
 */
import { homeStyleOf } from './appearance.js';
import { mountDepth } from './depth.js';
import { css } from './flow.js';

export const PHONE_QUERY = '(max-width: 699px)';
const HOMES = { manga: '#mangaHome .mg-hero', anime: '#animeHome .ah-hero', cinema: '#cinemaHome .cn-bill' };
const mounted = new Map();

/** البنر السينمائي على الجوال: شاشة طولية، فالغلاف الطولي يملؤها بلا قص (قرار المالك، 30 ديسمبر 2026). */
export const portraitHero = (section) => Boolean(globalThis.matchMedia?.(PHONE_QUERY)?.matches) && homeStyleOf(undefined, section) === 'cinematic';

export const expandingHero = (section) => homeStyleOf(undefined, section) === 'calm';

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
    entry.off = mountDepth('home', `${section}-${section === 'manga' && homeStyleOf(undefined, 'manga') !== 'scene' ? 'cinematic' : homeStyleOf(undefined, section)}${phone ? '' : '-wide'}`, {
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

/** ضع بنر قسم كما يكون عند موضعه الذي سيدخل به: يدخل من أول إطار بحاله هو، لا بحال آخر مرة رُئي فيها. */
export function poseHome(section, y) { mounted.get(section)?.off?.pose?.(y); }

export function releaseHomeLooks() {
  for (const section of [...mounted.keys()]) unmount(section);
}

/**
 * نقاط البنر: أين أنت من مجموعة اليوم. سبع على الأكثر مهما كثرت. تظهر في السينمائي وحده (home-look.css).
 * المختارة أطول، والطول ينتقل من نقطة إلى التي تليها مع الإصبع (flow.js): نافذة على حبة بطولها الكامل، بلا تغيير عرض.
 */
export function heroDots(el, total) {
  const node = el('div', 'hl-dots');
  node.setAttribute('aria-hidden', 'true');
  let dots = [], n = 0, count = 0;
  const size = () => (globalThis.matchMedia?.(PHONE_QUERY)?.matches === false ? { d: 7, gap: 7, long: 24 } : { d: 6, gap: 6, long: 20 });
  const spot = (i) => (count <= 7 ? i : Math.round((i / (count - 1)) * 6));
  const pose = (k, on) => {
    const { d, gap, long } = size(), step = d + gap;
    return { x: -(k * step + (k === on ? 0 : (d - long) / 2 + (k > on ? long - d : 0))), y: 0, s: 1, o: k === on ? 1 : 0.3, w: k === on ? 0 : (long - d) / 2 };
  };
  function resize(total) {
    count = total;
    n = total > 1 ? Math.min(total, 7) : 0;
    dots = Array.from({ length: n }, () => el('i'));
    node.replaceChildren(...dots);
  }
  resize(total ?? 0);
  return {
    node, resize,
    set(index) {
      const { d, gap, long } = size(), on = spot(index);
      node.style.width = n ? `${n * d + (n - 1) * gap + long - d}px` : '';
      dots.forEach((dot, k) => { dot.className = k === on ? 'on' : ''; const s = css(pose(k, on)); Object.assign(dot.style, s, { transform: s.transform.replace(/translate3d\(([^,]+), ([^,]+), 0\)/, 'translate($1, $2)') }); });
    },
    layers(from, to) {
      const a = spot(from), b = spot(to);
      return dots.map((dot, k) => { const p = pose(k, a), q = pose(k, b); return { node: dot, at: (t) => Object.fromEntries(Object.keys(p).map((key) => [key, p[key] + (q[key] - p[key]) * t])) }; });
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
