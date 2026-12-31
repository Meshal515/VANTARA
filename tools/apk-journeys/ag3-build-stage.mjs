/**
 * «أضغط وبعد أجزاء من الثانية يدخلني» (المالك، 31 ديسمبر 2026)، على WebView الحقيقي: عمل بـ391 فصلًا محفوظة على الجهاز يُفتح من بطاقته
 * كما تفتحه اليد (الإصبع ينزل ثم يُرفع بعد 80ms). يُقاس ما يراه: متى بدأت الصفحة تدخل، وهل كُتب فيها شيء وهي تتحرك، وهل فصولها كاملة
 * بعد أن تصل، وهل الفتحة الثانية تجد الفصول لا هيكلًا. كان الدخول ينتظر 280ms لا يحتاجها، ثم تُرسم الفصول في منتصفه، ثم يبقى منها عشرة
 * من ستين، والفتحة الثانية هيكل لا يمتلئ.
 */
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/** تعمل داخل الصفحة: لا تعتمد على شيء خارجها. */
export function watchOpen() {
  if (globalThis.__openWatch) return;
  const say = (n) => { const e = n?.nodeType === 3 ? n.parentElement : n; return e ? `${e.id ? `#${e.id}` : ''}.${String(e.className?.baseVal ?? e.className).trim().split(/\s+/).slice(0, 2).join('.')}` : '?'; };
  // ما يكتبه المحرك نفسه على الصفحتين والستار والشريط ليس محتوى
  const engine = (r) => r.target === document.body || r.target.classList?.contains('page') || r.target.classList?.contains('app') || r.target.closest?.('#bottomNav, .page-veil') || (r.target.parentElement?.classList.contains('page') && r.attributeName === 'style');
  globalThis.__openWatch = (sel, nth, pageId) => new Promise((done, fail) => {
    const cards = [...document.querySelectorAll(sel)].filter((x) => { const r = x.getBoundingClientRect(); return x.checkVisibility() && r.width > 60 && r.bottom > 80 && r.top < innerHeight - 140; }), card = cards[nth];
    if (!card) return fail(new Error(`لا بطاقة ${sel} رقم ${nth}`));
    const page = document.getElementById(pageId), writes = []; let start = null, tap = null, first = null;
    // ما يُكتب مع آخر إطار من الحركة أو بعده هو المقصود (arrival.js): كان يُعدّ عليه لأن العدّاد يقف في الإطار التالي
    const watch = new MutationObserver((list) => { if (start !== null && page.classList.contains('page-in')) for (const r of list) if (page.contains(r.target) && !engine(r)) writes.push(`${r.type === 'attributes' ? '@' + r.attributeName : r.type} ${say(r.target)}`); });
    watch.observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
    const rows = () => page.querySelectorAll('.mw-ch:not(.mw-ch--skel)').length;
    const finger = { bubbles: true, cancelable: true, composed: true, pointerType: 'touch', pointerId: 9, isPrimary: true };
    card.dispatchEvent(new PointerEvent('pointerdown', finger));
    setTimeout(() => {
      card.dispatchEvent(new PointerEvent('pointerup', finger));
      tap = performance.now(); card.click();
      const tick = () => {
        const now = performance.now(), moving = page.getAnimations().some((a) => a.playState === 'running') && page.classList.contains('page-in');
        if (start === null && moving) { start = now; first = rows(); }
        else if (start !== null && !page.classList.contains('page-in')) { watch.disconnect(); return done({ start: Math.round(start - tap), first, writes: writes.length, what: [...new Set(writes)].slice(0, 6) }); }
        if (now - tap > 6000) { watch.disconnect(); return fail(new Error('لم تدخل صفحة العمل خلال 6 ثوانٍ')); }
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    }, 80);
  });
}

/** عمل البطاقة تُحفظ فصوله على الجهاز كما يحفظها فتحٌ سابق. */
async function saveChapters([sel, nth, count]) {
  const card = [...document.querySelectorAll(sel)].filter((x) => { const r = x.getBoundingClientRect(); return x.checkVisibility() && r.width > 60 && r.bottom > 80 && r.top < innerHeight - 140; })[nth];
  const w = card._work, title = w.title?.english ?? w.title?.romaji ?? w._work?.title, manga = { title, url: '/journey/saved' };
  card._work = { ...w, _work: { ...(w._work ?? {}), key: w._work?.key ?? String(w.id).replace(/^ext:/, ''), title, editions: [{ sourceId: 'journey.source', label: 'مصدر الرحلة', manga }] } };
  const chapters = Array.from({ length: count }, (_, i) => ({ url: `/journey/saved/${count - i}`, name: `الفصل ${count - i}`, chapterNumber: count - i, dateUpload: Date.now() - i * 7 * 86_400_000 }));
  const { writeWork } = await import('/lib/chapter-store.js');
  await writeWork(String(w.id), { editions: [{ sourceId: 'journey.source', label: 'مصدر الرحلة', manga, chapters }], detail: { title, description: 'قصة محفوظة.' }, discoveredAt: Date.now(), discoveryVersion: 1, discoveredSources: ['journey.source'], discoveryRetryAt: {} });
  return title;
}

/** `limit`: أقصى ما بين رفع الإصبع وأول حركة على هذا الجهاز (المحاكي أبطأ من الجوال). */
export async function openFast({ page, pressBack, sel = '.page.active .work-card', nth = 0, limit = 700 }) {
  await page.evaluate(watchOpen);
  // حساب جديد على شاشة قصيرة: لا بطاقة في الشاشة، وما تحتها أقسام نائمة لا تُرسم حتى يُنزل إليها. ينزل كما تنزل الإصبع
  const inView = (s) => [...document.querySelectorAll(s)].some((x) => { const r = x.getBoundingClientRect(); return x.checkVisibility() && r.width > 60 && r.bottom > 80 && r.top < innerHeight - 140; });
  for (let i = 0; i < 16 && !(await page.evaluate(inView, sel)); i += 1) { await page.evaluate((k) => (k ? scrollBy({ top: innerHeight * 0.45, behavior: 'instant' }) : scrollTo({ top: 0, behavior: 'instant' })), i); await wait(500); }
  const title = await page.evaluate(saveChapters, [sel, nth, 391]), bad = [], seen = [];
  for (const name of ['الفتحة الأولى', 'الفتحة الثانية']) {
    const r = await page.evaluate(([s, n]) => globalThis.__openWatch(s, n, 'detail'), [sel, nth]);
    await wait(1500);
    const rows = await page.evaluate(() => ({ rows: document.querySelectorAll('#detail .mw-ch:not(.mw-ch--skel)').length, bones: document.querySelectorAll('#detail .mw-ch--skel').length }));
    seen.push(`${name}: بدأت بعد ${r.start}ms ومعها ${r.first} فصول، وكتابات الحركة ${r.writes}، ثم ${rows.rows} فصلًا`);
    if (r.start > limit) bad.push(`${name}: بين الضغطة والحركة ${r.start}ms (الحد ${limit})`);
    if (!r.first) bad.push(`${name}: دخلت بلا فصولها وهي محفوظة على الجهاز`);
    if (r.writes) bad.push(`${name}: كُتب في الصفحة وهي تتحرك: ${r.what.join(' ؛ ')}`);
    if (rows.rows < 60 || rows.bones) bad.push(`${name}: ${rows.rows} فصلًا و${rows.bones} هيكلًا بعد أن وصلت`);
    await pressBack(); await wait(1200);
  }
  if (bad.length) throw new Error(`فتح «${title}»:\n${bad.join('\n')}`);
  return seen;
}
