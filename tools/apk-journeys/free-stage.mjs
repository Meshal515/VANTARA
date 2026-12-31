/**
 * خيط الواجهة لا يحبسه غيرها (مقطع المالك من جواله، 31 ديسمبر 2026: السهم 14 ثانية بلا رد). سببان ثبتا على هذا المحاكي نفسه بمصادر حقيقية:
 * صفحة تحقق تفتحها إضافة كانت تعمل على خيط الواجهة، وقائمة «كل الأعمال» تُدمج كلها من جديد مع كل مصدر يرد ولو كان المستخدم داخل عمل.
 */

/** أطول وقفة لخيط الواجهة ومجموعها، وصفحة مخفية تشغل المعالج 3 ثوانٍ. */
export async function whileBusy(apart) {
  const gaps = []; let last = performance.now();
  const timer = setInterval(() => { const now = performance.now(); if (now - last > 120) gaps.push(Math.round(now - last)); last = now; }, 20);
  const { profiles } = await globalThis.Capacitor.Plugins.SystemUi.busyPage({ ms: 3000, apart });
  await new Promise((r) => setTimeout(r, 4500));
  clearInterval(timer);
  return { profiles, held: gaps.reduce((a, b) => a + b, 0), longest: Math.max(0, ...gaps) };
}

/** عشرون مصدرًا يردون تباعًا والمستخدم داخل عمل من القائمة: القائمة لا تُمس حتى يرجع، ثم يجد كل ما وصل. */
export async function listAtRest() {
  const { default: engine } = await import('/lib/extension-engine.js'), { noteSourceTiers } = await import('/lib/source-policy.js'), { resetSources } = await import('/v35/works.js');
  const wait = (ms) => new Promise((r) => setTimeout(r, ms)), was = { sources: engine.sources, catalogue: engine.catalogue, isAvailable: engine.isAvailable };
  const cover = document.querySelector('.page.active .work-card img')?.currentSrc || `${location.origin}/icons/icon-192.png`;
  const list = Array.from({ length: 20 }, (_, i) => ({ id: `ar.rest${i}`, label: `مصدر الراحة ${i}`, name: `مصدر الراحة ${i}`, lang: 'ar', warning: 'SAFE', tier: 'SAFE', enabled: true, ready: true, user: true, supportsLatest: true }));
  let answered = 0;
  Object.assign(engine, { sources: async () => list, isAvailable: () => true, catalogue: async (id) => { const n = Number(String(id?.sourceId ?? id).replace('ar.rest', '')) || 0; await wait(300 + n * 260); answered += 1; return { mangas: Array.from({ length: 24 }, (_, k) => ({ url: `/rest/${n}/${k}`, title: `عمل الراحة ${k < 6 ? k : `${n} ${k}`}`, thumbnailUrl: cover, genre: 'أكشن' })), hasNextPage: false }; } });
  noteSourceTiers(list); resetSources();
  const cards = () => [...document.querySelectorAll('#collectionGrid .work-card')].filter((c) => c._work && /عمل الراحة/.test(c.textContent));
  try {
    document.querySelector('[data-act="openCollection"][data-arg="catalogue"]').click();
    for (let i = 0; i < 80 && cards().length < 6; i += 1) await wait(100);
    if (cards().length < 6) throw new Error(`القائمة لم تُرسم مع أول مصدر: ${cards().length} بطاقة، ردّ ${answered}`);
    cards()[2].click();
    for (let i = 0; i < 40 && !document.querySelector('#detail.active:not(.page-in)'); i += 1) await wait(100);
    await wait(500);
    const inside = cards().length, from = answered;
    let changed = 0; const watch = new MutationObserver((all) => { changed += all.length; }); watch.observe(document.querySelector('#collectionGrid'), { childList: true });
    const gaps = []; let last = performance.now(); const timer = setInterval(() => { const now = performance.now(); if (now - last > 150) gaps.push(Math.round(now - last)); last = now; }, 20);
    await wait(3500);
    clearInterval(timer); watch.disconnect();
    const during = { answered: answered - from, changed, held: gaps.reduce((a, b) => a + b, 0) };
    for (let i = 0; i < 40 && answered < 20; i += 1) await wait(100);
    document.querySelector('#detailTop [aria-label="رجوع"]').click();
    for (let i = 0; i < 80 && cards().length <= inside; i += 1) await wait(100);
    const back = { page: document.querySelector('.page.active').id, cards: cards().length };
    for (let i = 0; i < 60 && cards().length < 300; i += 1) await wait(100);
    return { inside, during, back, all: cards().length };
  } finally { Object.assign(engine, was); resetSources(); }
}
