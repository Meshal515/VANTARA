/**
 * حركة واحدة في اللحظة (المالك، 31 ديسمبر 2026: «أحس في أنظمة كثير متلابشة مع بعض»). على كل تنقل: ما دام انتقال الصفحة جاريًا لا
 * يعمل معه على الشاشة شيء آخر: لا الشريط يتوسّع وهو يغيب، ولا زر يتلوّن، ولا محتوى يظهر مرة ثانية تحت حركة صفحته. كان فتح عمل من
 * رئيسية نازلة يشغّل 40 حركة من 21 مصدرًا معًا. وصول صورة، ورسالة عابرة، وزر تحت الإصبع: ليست انتقالًا.
 */
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/** يسجّل من يشغّل كل حركة، ثم يراقب إطارًا إطارًا. يعيد ما عمل مع الانتقال وليس منه. */
export function watchOne() {
  if (globalThis.__one) return;
  const from = new WeakMap(), real = Element.prototype.animate;
  Element.prototype.animate = function (...a) { const x = real.apply(this, a); from.set(x, /page-motion\.js|dock\.js/.test((new Error().stack ?? '').split('\n').slice(2, 3).join(''))); return x; }; // من شغّلها مباشرة: ما يناديه المحرك بعد أن ينتهي (وصول المحتوى) ليس من الانتقال
  const say = (n) => `${n.id ? `#${n.id}` : ''}.${String(n.className?.baseVal ?? n.className).trim().split(/\s+/).slice(0, 2).join('.')}`;
  globalThis.__one = (ms) => new Promise((done) => {
    const extra = new Map(), t0 = performance.now(); let moved = 0, most = 0;
    const tick = () => {
      const mine = [], other = [];
      for (const a of document.getAnimations()) {
        const e = a.effect, n = e?.target, t = e?.getComputedTiming();
        if (a.playState !== 'running' || !n?.isConnected || t.progress === null || t.iterations === Infinity || (a.timeline && a.timeline !== document.timeline) || (t.localTime ?? 0) < (t.delay ?? 0)) continue;
        if (from.get(a)) { mine.push(a); continue; }
        const r = n.getBoundingClientRect();
        if (!r.width || !r.height || r.bottom <= 0 || r.top >= innerHeight || !n.checkVisibility?.({ contentVisibilityAuto: true })) continue;
        // والشريط الباقي يتوسّع لإصبعك عليه: جواب اللمسة. أما وهو يغادر (inert) فلا يتبدّل فيه شيء
        if (n.localName === 'img' || n.closest('.toast, [class*="toast"], #bottomNav:not([inert])') || n.matches(':active, :active *')) continue;
        other.push(`${say(n)}${e.pseudoElement ?? ''} ${a.transitionProperty ?? a.animationName ?? 'run'}`);
      }
      // المؤشر المنزلق على الشريط جواب اللمسة: وحده ليس انتقالًا
      const page = mine.filter((a) => !a.effect.target.matches('.dock-ind'));
      if (page.length) { moved += 1; most = Math.max(most, new Set(other).size); for (const x of other) extra.set(x, (extra.get(x) ?? 0) + 1); }
      if (performance.now() - t0 < ms) requestAnimationFrame(tick); else done({ moved, most, extra: [...extra.keys()].slice(0, 12) });
    };
    tick();
  });
}

const tap = (page, sel, text = null) => page.evaluate(([s, t]) => {
  const n = [...document.querySelectorAll(s)].find((x) => { const r = x.getBoundingClientRect(); return r.width && r.height && x.checkVisibility?.() !== false && r.bottom > 0 && r.top < innerHeight && (!t || x.textContent.includes(t)); });
  if (!n) throw new Error(`لا يوجد ${s} ${t ?? ''}`);
  n.click();
}, [sel, text]);

/** يختار قسمًا آخر بالضغط، ويقرأ ما سُلّم للمؤلِّف: طبقة تقطع عرض الشاشة ولا تتلاشى (المالك، 1 يناير 2027: رجع الانزلاق). */
export async function pickSection() {
  [...document.querySelectorAll('.dock-opt')].find((x) => !x.classList.contains('current')).click();
  await new Promise((r) => requestAnimationFrame(r));
  const views = [...document.querySelectorAll('#home > .home-view')].flatMap((n) => n.getAnimations().filter((a) => a.effect?.target === n && !a.transitionProperty));
  if (!views.length) return { still: matchMedia('(prefers-reduced-motion: reduce)').matches, from: 0, fades: false };
  const keys = views.map((a) => a.effect.getKeyframes()), x = (k) => Number(/translate3d\((-?[\d.]+)%/.exec(k.transform)?.[1] ?? 0);
  return { still: false, from: Math.round(Math.max(...keys.map((k) => Math.abs(x(k.at(-1)) - x(k[0]))))), fades: keys.some((k) => k.some((f) => Number(f.opacity) < 0.99)) };
}

export async function oneMotion({ page, pressBack }) {
  await page.evaluate(watchOne);
  const bad = [], seen = [];
  const moment = async (name, act) => {
    const watched = page.evaluate(() => globalThis.__one(1800));
    await act(); const r = await watched; await wait(500);
    seen.push(`${name}: ${r.moved} إطار، معه ${r.most}`);
    if (!r.moved) bad.push(`${name}: لم ينتقل شيء`);
    if (r.extra.length) bad.push(`${name}: ${r.extra.join(' ؛ ')}`);
  };
  await tap(page, '#bottomNav [data-arg="home"]'); await wait(1500);
  // نازل في الرئيسية: الشريط مصغّر، وفتح العمل يعيد الصفحة لأعلاها
  await page.evaluate(() => scrollTo({ top: 600, behavior: 'instant' })); await wait(900);
  await moment('فتح عمل', () => tap(page, '.page.active .work-card, .page.active .an-card, .page.active .cn-poster'));
  await moment('الرجوع منه', pressBack);
  // بيد كما يصعد المستخدم: بلا يد تُكمل استعادة موضع الرجوع ثلاث ثوانٍ فتعيدها نازلة
  await page.evaluate(() => { dispatchEvent(new WheelEvent('wheel')); scrollTo({ top: 0, behavior: 'instant' }); }); await wait(900);
  await moment('مكتبتي من الشريط', () => tap(page, '#bottomNav [data-arg="library"]'));
  await moment('الرئيسية من الشريط', () => tap(page, '#bottomNav [data-arg="home"]'));
  await tap(page, '#sectionSwitch'); await wait(900);
  let slide = null;
  await moment('تبديل القسم', async () => { slide = await page.evaluate(pickSection); });
  if (!slide.still && (slide.from < 90 || slide.fades)) bad.push(`تبديل القسم: لا ينزلق بعرض الشاشة كما يسحبه الإصبع: ${JSON.stringify(slide)}`);
  // و«تلاشٍ» خيار في المظهر: يتبادلان الظهور في مكانهما، ولا شيء آخر يتحرك معهما
  const choose = (v) => page.evaluate(async (x) => { const { setPref } = await import('/lib/prefs.js'); setPref('look.sections', x); }, v);
  await choose('fade');
  try {
    await tap(page, '#sectionSwitch'); await wait(900);
    let fade = null;
    await moment('تبديل القسم بالتلاشي', async () => { fade = await page.evaluate(pickSection); });
    if (!fade.still && (fade.from > 1 || !fade.fades)) bad.push(`تبديل القسم بالتلاشي: ${JSON.stringify(fade)}`);
  } finally { await choose('slide'); }
  await tap(page, '.page.active [data-act="openDrawer"]'); await wait(900);
  await moment('التحميلات من القائمة الجانبية', () => tap(page, '.drawer-item', 'التحميلات'));
  await moment('الرجوع منها', pressBack);
  if (bad.length) throw new Error(`أكثر من حركة في اللحظة:\n${bad.join('\n')}`);
  return seen;
}
