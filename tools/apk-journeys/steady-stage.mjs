/**
 * ما ظهر لا يغيب ثم يعود (المالك، 31 ديسمبر 2026: «وميض لما أدخل عملًا… وليش للآن موجود؟»). من لحظة لمس البطاقة حتى تهدأ صفحة
 * العمل: كل كلام وكل صورة رآها المستخدم كاملة ثم غابت (أو خفتت، أو خرجت من الشاشة) ثم عادت، رمشة. كانت أربعًا: الرئيسية تخفت
 * للنصف وتعود كاملة بلا شريطها قبل أن تذهب، و«الفصول» تُرمى خارج الشاشة إطارًا، والقصة تُبنى بالكلام نفسه، وصورة «شاهد» تقفز.
 */
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/** يراقب إطارًا إطارًا. يعيد ما غاب بعد أن رُئي ثم عاد. */
export function watchSteady() {
  globalThis.__steady = (ms) => new Promise((done) => {
    const life = new Map(), t0 = performance.now(); let frames = 0;
    const look = () => {
      const now = new Map(), memo = new Map();
      const seen = (n) => { if (!n || n === document.documentElement) return 1; if (!memo.has(n)) { const s = getComputedStyle(n); memo.set(n, s.visibility === 'hidden' || s.display === 'none' ? 0 : Number(s.opacity) * seen(n.parentElement)); } return memo.get(n); };
      const add = (what, n) => { const key = `${n.closest('.page')?.id ?? 'الشريط'}: ${what}`; const r = n.getBoundingClientRect(); if (r.width < 4 || r.height < 4 || r.bottom < 4 || r.top > innerHeight - 4 || r.right < 4 || r.left > innerWidth - 4) return; now.set(key, Math.max(now.get(key) ?? 0, seen(n) * (veil && !n.closest('.page-in, .page-veil') ? 1 - veil : 1))); };
      const root = document.querySelector('.v35');
      // ستار الانتقال فوق الصفحة القديمة يعتمها كما تعتمها شفافيتها. والشريط تحته أو معها
      const veil = [...document.querySelectorAll('.page-veil')].reduce((m, v) => Math.max(m, v.checkVisibility() ? Number(getComputedStyle(v).opacity) : 0), 0);
      const walk = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT, (n) => (n.matches('.toast, [class*="toast"], [hidden]') || n.checkVisibility?.({ contentVisibilityAuto: true }) === false ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT));
      for (let n = walk.nextNode(); n; n = walk.nextNode()) {
        if (n.localName === 'img') { if (n.complete && n.naturalWidth) add(`صورة ${(n.currentSrc || n.src).split('/').at(-1).slice(-36)}`, n); continue; }
        if (n.childElementCount) continue;
        const text = n.textContent.trim().replace(/\s+/g, ' '); if (text.length >= 3) add(`«${text.slice(0, 40)}»`, n);
      }
      return now;
    };
    const tick = () => {
      const t = Math.round(performance.now() - t0), now = look(); frames += 1;
      for (const [k, v] of now) { const x = life.get(k) ?? { full: false, gone: 0, back: false }; if (v >= 0.9) { if (x.gone) x.back = true; x.full = true; } life.set(k, x); }
      for (const [k, x] of life) if (x.full && !x.back && (now.get(k) ?? 0) < 0.6 && !x.gone) x.gone = t;
      if (t < ms) requestAnimationFrame(tick); else done({ frames, blinks: [...life].filter(([, x]) => x.back).map(([k, x]) => `${k} عند ${x.gone}ms`) });
    };
    tick();
  });
}

export async function staysSeen({ page, sections, openSection }) {
  await page.evaluate(watchSteady);
  const bad = [], said = [];
  for (const [id, sel] of sections) {
    await openSection(id);
    // بطاقة في وسط الشاشة، والرئيسية نازلة إليها
    const ready = await page.evaluate((s) => { const n = [...document.querySelectorAll(s)].find((x) => x.checkVisibility() && x.getBoundingClientRect().width > 60); n?.scrollIntoView({ block: 'center', behavior: 'instant' }); return Boolean(n); }, sel);
    if (!ready) { bad.push(`${id}: لا بطاقة`); continue; }
    await wait(1200);
    const watched = page.evaluate(() => globalThis.__steady(3000));
    await page.evaluate((s) => [...document.querySelectorAll(s)].find((x) => { const r = x.getBoundingClientRect(); return x.checkVisibility() && r.width > 60 && r.top > 40 && r.bottom < innerHeight - 40 && r.left >= -4 && r.right <= innerWidth + 4; })?.click(), sel);
    const r = await watched;
    const opened = await page.evaluate(() => document.querySelector('.page.active')?.id);
    said.push(`${id}: ${r.frames} إطار، ${r.blinks.length} رمشة`);
    if (!['detail', 'anime', 'cinema'].includes(opened)) bad.push(`${id}: لم يُفتح عمل (${opened})`);
    if (r.frames < 20) bad.push(`${id}: ${r.frames} إطارًا فقط، لا تكفي للحكم`);
    if (r.blinks.length) bad.push(`${id}: غاب ثم عاد: ${r.blinks.slice(0, 6).join('، ')}`);
    await page.evaluate(() => history.length); await wait(300);
  }
  if (bad.length) throw new Error(bad.join('\n'));
  return said;
}
