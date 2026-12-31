/**
 * رحلة لغة التصميم (31 ديسمبر 2026): ما يراه الشخص بألوانه المحسوبة في WebView نفسه. كل دالة تُرسل للصفحة كما هي.
 * الصور والأغلفة خارج القياس: لونها من العمل.
 */

/** كل عنصر ظاهر فيه بنفسجي (نص، خلفية، حد، ظل، تدرّج، رسم)، وخلفية كل طبقة تحمل الصفحة. */
export function readLook() {
  const purple = (r, g, b, a) => { const mx = Math.max(r, g, b), d = mx - Math.min(r, g, b); if (a === 0 || d < 4) return false; const h = ((mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4) * 60 + 360) % 360; return h >= 245 && h <= 310 && d / mx > 0.12; };
  const found = []; let seen = 0;
  const PROPS = ['color', 'backgroundColor', 'backgroundImage', 'borderTopColor', 'borderBottomColor', 'boxShadow', 'fill', 'stroke', 'outlineColor'];
  for (const n of document.querySelectorAll('body *')) {
    if (!n.checkVisibility?.({ opacityProperty: true, visibilityProperty: true, contentVisibilityAuto: true })) continue;
    const r = n.getBoundingClientRect(); if (!r.width || !r.height || r.bottom < 0 || r.top > innerHeight) continue;
    seen += 1;
    for (const pseudo of [null, '::before', '::after']) {
      const s = getComputedStyle(n, pseudo); if (pseudo && s.content === 'none') continue;
      for (const p of PROPS) for (const m of String(s[p] ?? '').matchAll(/rgba?\(([\d.]+),? ([\d.]+),? ([\d.]+)(?:[,/ ]+([\d.]+))?\)/g)) if (purple(+m[1], +m[2], +m[3], m[4] === undefined ? 1 : +m[4])) found.push(`${n.tagName.toLowerCase()}.${String(n.className?.baseVal ?? n.className).slice(0, 40)}${pseudo ?? ''} ${p} ${m[0]}`);
    }
  }
  const root = document.querySelector('.v35'), bg = getComputedStyle(root).getPropertyValue('--bg').trim();
  // سطح واحد: كل صفحة وقشرة ظاهرة تقرأ الخلفية نفسها، وما يذوب فيها من القناة نفسها
  const layers = [document.documentElement, root, ...document.querySelectorAll('.app, .page.active, .home-view:not([hidden]), .header, .drawer, #bottomNav, .sheet')].map((n) => { const s = getComputedStyle(n); return `${s.getPropertyValue('--bg').trim()} ${s.getPropertyValue('--ink').trim()}`; });
  // كل رمز ظاهر مرسوم فعلًا في هذا الـWebView: مسار بلا مساحة يعني زرًا فارغًا
  const icons = [...document.querySelectorAll('svg.icon')].filter((n) => { const r = n.getBoundingClientRect(); return r.width && r.top < innerHeight && r.bottom > 0 && n.checkVisibility?.({ opacityProperty: true, visibilityProperty: true, contentVisibilityAuto: true }); });
  const blank = icons.filter((n) => { try { const b = n.getBBox(); return b.width < 4 || b.height < 1; } catch { return true; } }).map((n) => n.parentElement?.getAttribute('aria-label') ?? n.parentElement?.className ?? '؟').slice(0, 5);
  return { icons: icons.length, blank, seen, purple: found.slice(0, 12), black: document.documentElement.dataset.black, bg, page: getComputedStyle(document.documentElement).backgroundColor, surfaces: [...new Set(layers)] };
}
/** يضبط «أسود صافٍ» كما يحفظه الإعداد. `null` يعيد ما كان. */
export async function setBlack(on) {
  const { patchAppearance, shellOLED } = await import('/v35/appearance.js');
  const was = shellOLED(); patchAppearance(() => ({ pureBlack: on })); return was;
}
