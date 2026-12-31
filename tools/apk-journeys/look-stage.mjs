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

/** القصة المطوية بأساليب الصفحات الثلاث في هذا الـWebView: أسطر كاملة داخل حدودها، و«المزيد» حين يفيض النص فقط، ويفتحها كاملة. */
export async function foldStories() {
  const { foldStory, toggleStory } = await import('/v35/story.js');
  const en = 'It is the dawn of a new era. After the party of heroes defeated the Demon King, they restored peace to the land and returned to lives of solitude. Generations pass, and the elven mage comes face to face with mortality. She takes on a new apprentice and promises to fulfil old wishes.\n\nCan an elven mind make peace with the nature of a mortal world?';
  const ar = 'بعد أن هزمت فرقة الأبطال ملك الشياطين عاد السلام إلى الأرض وعاد كل منهم إلى حياته وحيدًا. تمر الأجيال وتقف الساحرة وجهًا لوجه أمام فناء البشر، فتأخذ تلميذة جديدة وتعد بأن تحقق آخر أمنيات أصدقائها القدامى. هل يتصالح عقل لا يشيخ مع عالم يموت فيه كل من يحب؟ هذا سؤال تطول إجابته.';
  document.getElementById('designStage')?.remove();
  const stage = document.createElement('div'); stage.id = 'designStage'; stage.className = 'v35';
  stage.style.cssText = 'position:fixed;inset:0;z-index:2147483000;overflow:auto;background:#000;padding:16px';
  stage.innerHTML = '<div id="detail"><p class="mw-desc"></p><button class="mw-more"></button></div><div class="aw"><div class="aw-about"><p class="an-synopsis"></p><button class="aw-link"></button></div></div><div class="cn-detail"><p class="cn-synopsis"></p><button class="cn-link"></button></div>';
  document.body.append(stage);
  const out = [];
  for (const p of stage.querySelectorAll('p')) for (const [kind, text] of [['en', en], ['ar', ar], ['short', 'قصة من سطر واحد.']]) {
    const more = p.nextElementSibling; p.textContent = text; p.dir = 'auto'; p.classList.add('clamped'); more.textContent = 'المزيد'; foldStory(p, more);
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const s = getComputedStyle(p), box = p.getBoundingClientRect(), lh = parseFloat(s.lineHeight), lines = box.height / lh;
    const range = document.createRange(); range.selectNodeContents(p);
    const wide = [...range.getClientRects()].filter((r) => r.right > box.right + 1 || r.left < box.left - 1).length;
    const row = { page: p.className.split(' ')[0], kind, lines: +lines.toFixed(2), wide, faded: (s.maskImage ?? s.webkitMaskImage ?? 'none') !== 'none', clamp: s.webkitLineClamp, more: more.getClientRects().length > 0, end: s.direction };
    if (kind !== 'short') { toggleStory(p, more); row.open = p.scrollHeight <= p.clientHeight + 2 && p.clientHeight > box.height && (getComputedStyle(p).maskImage ?? getComputedStyle(p).webkitMaskImage) === 'none' && more.textContent === 'أقل' && more.getClientRects().length > 0; toggleStory(p, more); }
    out.push(row);
  }
  stage.remove();
  return out;
}

/**
 * صورة قُطعت شبكتها ثم عادت: تظهر وحدها (كانت مربعًا أسود حتى يُقفل التطبيق)، وصف الفصل وهو يُنتظر بشكل الصف الحقيقي.
 * الفشل من المحوّل نفسه: أول طلبين لا يصلان، ثم حدث عودة الشبكة كما يطلقه النظام.
 */
export async function healPictures() {
  const { createParts } = await import('/v35/discover/parts.js');
  const el = (t, c, v) => { const n = document.createElement(t); if (c) n.className = c; if (v != null) n.textContent = v; return n; };
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  document.getElementById('designStage')?.remove();
  const stage = el('div', 'v35'); stage.id = 'designStage'; stage.style.cssText = 'position:fixed;inset:0;z-index:2147483000;background:#000';
  stage.innerHTML = '<div class="dw"><span id="healBox" style="position:absolute;left:20px;top:60px;width:120px;height:180px"></span></div><div id="detail" style="display:block;position:absolute;top:280px;left:0;right:0"><div class="mw-chs"><div class="mw-ch mw-ch--skel"><span class="mw-ch-open"><span class="n"></span><span class="t"><span class="skeleton-line"></span></span></span></div></div></div>';
  document.body.append(stage);
  const real = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src'), svg = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="200" height="300"><rect width="200" height="300" fill="#2a8"/></svg>');
  let up = false, asked = 0;
  // رابط الاختبار وحده: قبل عودة الشبكة إلى منفذ مغلق، وبعدها صورة
  Object.defineProperty(HTMLImageElement.prototype, 'src', { ...real, set(v) { if (String(v).includes('heal.journey.invalid')) { asked += 1; real.set.call(this, up ? svg : 'https://127.0.0.1:9/none.jpg'); } else real.set.call(this, v); } });
  try {
    const parts = createParts({ el, glyph: () => '', genreAr: (g) => g }), img = parts.pic('https://heal.journey.invalid/a.jpg', '', { eager: true });
    document.getElementById('healBox').append(img);
    await wait(1500);
    const during = { there: img.isConnected, seen: Number(getComputedStyle(img).opacity) > 0.5 };
    up = true;
    dispatchEvent(new Event('online'));
    // تظهر وحدها خلال 4 ثوانٍ (المحاكي يتوقف أحيانًا)، ويُكتب زمنها
    const seenNow = () => Number(getComputedStyle(img).opacity) > 0.9 && img.naturalWidth > 0, back = performance.now();
    while (!seenNow() && performance.now() - back < 4000) await wait(100);
    const ms = Math.round(performance.now() - back);
    const line = stage.querySelector('.mw-ch--skel .skeleton-line').getBoundingClientRect(), row = stage.querySelector('.mw-ch--skel').getBoundingClientRect();
    return { during, asked, ms, seen: seenNow(), line: Math.round(line.width), row: Math.round(row.height) };
  } finally { Object.defineProperty(HTMLImageElement.prototype, 'src', real); stage.remove(); }
}

/**
 * الصفوف البعيدة في الرئيسية نائمة (core.css، ذاكرة رسم WebView): الأخير لا يُرسم وأنت فوق، ويظهر بأغلفته حين تصله، وينام حين
 * تتركه، وحين ترجع إلى موضعك تجد الصف نفسه في مكانه نفسه.
 */
export async function farRows({ section, visibleSrc }) {
  const visible = new Function(`return (${visibleSrc})`)(), wait = (ms) => new Promise((r) => setTimeout(r, ms)), slept = new Map();
  const root = document.querySelector(`#${section}Home`), rows = () => [...root.querySelectorAll('section:not(.ah-hero):not(.cn-bill)')].filter((n) => n.getBoundingClientRect().height > 40);
  document.addEventListener('contentvisibilityautostatechange', (e) => slept.set(e.target, e.skipped), true);
  const to = async (y) => { scrollTo({ top: y, behavior: 'instant' }); await wait(900); };
  const last = rows().filter((n) => n.querySelector('img')).at(-1), name = last.querySelector('h2, h3')?.textContent.trim() ?? last.className;
  const mode = getComputedStyle(last).contentVisibility;
  await to(scrollY + last.getBoundingClientRect().top - 160);
  // الصف يأخذ مقاسه الحقيقي حين يُرسم، فيُقصد مرة ثانية من مكانه الجديد
  await to(scrollY + last.getBoundingClientRect().top - 160);
  const here = scrollY, top = Math.round(last.getBoundingClientRect().top), woke = slept.get(last) !== true;
  let seen = 0; for (let i = 0; i < 30 && !seen; i++) { seen = [...last.querySelectorAll('img')].filter(visible).length; if (!seen) await wait(100); }
  await to(0);
  // يُنتظر الحدث نفسه لا مهلة ثابتة: محاكٍ مزدحم سلّمه بعد 900ms فسقطت الرحلة والصف نائم (31 ديسمبر 2026). ومن لا ينام أبدًا يسقط كما كان
  for (let i = 0; i < 40 && slept.get(last) !== true; i++) await wait(100);
  const asleep = slept.get(last) === true;
  await to(here);
  return { rows: rows().length, name, mode, woke, seen, asleep, y: Math.round(scrollY - here), moved: Math.round(last.getBoundingClientRect().top) - top };
}
