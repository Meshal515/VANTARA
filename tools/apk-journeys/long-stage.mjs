/**
 * «في شيء يضغط على الدخول السلس» و«القوائم مثل كل الأعمال تقعد 20 ثانية» و«احذفها من الكتالوج نفسه» (المالك، 31 ديسمبر 2026)، على
 * WebView الحقيقي. في تسجيله من جواله: فتح عمل من «كل الأعمال» بعد نزول طويل تجمّد 542ms، والرجوع إليها 458ms، وهي قصيرة 33 و26.
 */
import { quietPage } from './design-stage.mjs';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/** تُفتح «كل الأعمال» وفيها ما حُفظ من آخر مرة، ولا مصدر يرد هنا: ما يُرى من الجهاز وحده، وكم انتظره. */
export async function keptList() {
  const base = [...document.querySelectorAll('.page.active .work-card')].map((c) => c._work).filter(Boolean).slice(0, 6), { noteSourceTiers } = await import('/lib/source-policy.js'), { keepListing } = await import('/v35/live-listing.js');
  noteSourceTiers([{ id: 'journey.source', name: 'مصدر الرحلة', lang: 'ar', tier: 'SAFE', enabled: true }]);
  const works = Array.from({ length: 30 }, (_, i) => { const b = base[i % base.length], title = `عمل الرحلة ${i + 1}`; return { ...b, id: `ext:journey ${i + 1}`, title: { english: title }, _work: { key: `journey ${i + 1}`, title, thumbnailUrl: b.coverImage?.large ?? null, editions: [{ sourceId: 'journey.source', label: 'مصدر الرحلة', manga: { title, url: `/j/${i}` } }] } }; });
  keepListing('catalogue', works);
  document.querySelector('[data-act="openCollection"][data-arg="catalogue"]').click();
  const t0 = performance.now(), names = () => [...document.querySelectorAll('#collectionGrid .work-card')].filter((c) => /عمل الرحلة/.test(c.textContent)).length;
  while (!names() && performance.now() - t0 < 6000) await new Promise((r) => requestAnimationFrame(r));
  return { ms: Math.round(performance.now() - t0), cards: names(), page: document.querySelector('.page.active').id };
}
/** القائمة كما تصير بعد نزول طويل: بطاقاتها الحقيقية مكررة إلى `n`، والشاشة في آخرها. */
export async function lengthen(n) {
  const g = document.querySelector('#collectionGrid'), base = [...g.querySelectorAll('.work-card')];
  while (g.children.length < n) for (const b of base) { if (g.children.length >= n) break; const k = b.cloneNode(true); k._work = b._work; k.onclick = b.onclick; g.append(k); }
  scrollTo({ top: document.scrollingElement.scrollHeight, behavior: 'instant' });
  await new Promise((r) => setTimeout(r, 1500));
  return { cards: g.children.length, top: Math.round(scrollY) };
}
/** يفتح عملًا ظاهرًا كما يفتحه الإصبع: متى بدأ الستار يغطي، ومتى دخلت الصفحة، وأطول إطار. */
export function openFromLong() {
  return new Promise((done, fail) => {
    const card = [...document.querySelectorAll('#collectionGrid .work-card')].filter((x) => { const r = x.getBoundingClientRect(); return r.top > 70 && r.bottom < innerHeight - 20; }).at(-1);
    if (!card) return fail(new Error('لا بطاقة ظاهرة في آخر القائمة'));
    const t0 = performance.now(); let veil = null, enter = null, last = t0, longest = 0;
    card.click();
    const tick = () => {
      const now = performance.now(), v = document.querySelector('.page-veil');
      longest = Math.max(longest, now - last); last = now;
      if (veil === null && v && Number(getComputedStyle(v).opacity) > 0.01) veil = now - t0;
      if (enter === null && document.querySelector('#detail.page-in') && Number(getComputedStyle(document.querySelector('#detail')).opacity) > 0.02) enter = now - t0;
      if (now - t0 < 2600) return requestAnimationFrame(tick);
      const list = getComputedStyle(document.querySelector('#collection')), arrow = document.querySelector('#detailTop [aria-label="رجوع"]'), box = arrow.getBoundingClientRect();
      // أين تصل اللمسة إلى السهم: حافة الشاشة، وزاويته، وتحته بقليل
      const reach = [[innerWidth - 2, box.top + box.height / 2], [box.right - 2, box.top + 3], [box.left + box.width / 2, box.bottom + 8]].map(([x, y]) => document.elementFromPoint(x, y)?.closest('button') === arrow);
      done({ veil: veil && Math.round(veil), enter: enter && Math.round(enter), longest: Math.round(longest), page: document.querySelector('.page.active').id, veilLeft: Boolean(document.querySelector('.page-veil')), list: `${list.display}/${list.contentVisibility}`, reach });
    };
    requestAnimationFrame(tick);
  });
}
/** يراقب الرجوع: من الضغطة إلى ظهور القائمة كاملة، وأطول إطار، وهل عاد إلى موضعه. */
export function watchReturn() {
  globalThis.__longReturn = new Promise((done) => {
    const t0 = performance.now(); let left = null, last = t0, longest = 0, shown = null;
    const tick = () => {
      const now = performance.now(), page = document.querySelector('.page.active').id;
      if (left === null && page === 'collection') { left = now; last = now; }
      if (left !== null) { longest = Math.max(longest, now - last); if (shown === null && !document.querySelector('#detail.page-out')) shown = now; }
      last = now;
      if (now - t0 < 5000 && !(shown && now - shown > 500)) return requestAnimationFrame(tick);
      done({ back: left !== null, longest: Math.round(longest), took: shown && Math.round(shown - left), top: Math.round(scrollY) });
    };
    requestAnimationFrame(tick);
  });
}
/** عمل في سجل العري لا يُرى ببطاقة في أي قسم، وعمل بجانبه يُرى. */
export async function hiddenEverywhere() {
  const root = document.querySelector('.v35'), out = {};
  for (const [name, keys] of [['أنمي', 'anime:11617'], ['سينما', 'cinema:tt2230051 tt2230051'], ['كتالوج', 'kitsu:6550'], ['بريء', 'cinema:tt0903747 tt0903747']]) {
    const c = document.createElement('button'); c.dataset.work = keys; c.textContent = 'x'; c.style.cssText = 'position:fixed;inset:120px auto auto 20px;width:90px;height:130px;z-index:99'; root.append(c);
    await new Promise((r) => setTimeout(r, 350));
    out[name] = c.isConnected && c.checkVisibility({ opacityProperty: true, visibilityProperty: true });
    c.remove();
  }
  return out;
}
/** `limit`: أقصى إطار على هذا الجهاز (المحاكي أبطأ من الجوال)، و`answer`: أقصى ما بين اللمسة وأول تغيّر على الشاشة. */
export async function longList({ page, pressBack, limit = 420, answer = 260 }) {
  const bad = [], kept = await page.evaluate(keptList);
  if (!kept.cards || kept.ms > 1500 || kept.page !== 'collection') bad.push(`«كل الأعمال» لم تظهر من الجهاز: ${JSON.stringify(kept)}`);
  await wait(900);
  // ما يُقاس كلفة القائمة الطويلة وحدها: إضافات الرحلات السابقة تعمل في الخلفية، فيُنتظر الهدوء كما في رحلات البنر
  const long = await page.evaluate(lengthen, 300), quiet = await page.evaluate(quietPage), open = await page.evaluate(openFromLong);
  if (!(open.veil <= answer)) bad.push(`بين اللمسة وأول تغيّر على الشاشة ${open.veil}ms (الحد ${answer})، وأطول إطار ${open.longest}ms، بعد هدوء ${quiet}ms`);
  if (open.page !== 'detail' || !open.enter || open.veilLeft) bad.push(`العمل لم يدخل كما يجب: ${JSON.stringify(open)}`);
  if (!/hidden/.test(open.list)) bad.push(`القائمة رُميت بدل أن تنام خلف العمل: ${open.list}`);
  if (open.reach.includes(false)) bad.push(`سهم الرجوع لا يُلمس من (الحافة، الزاوية، تحته): ${open.reach}`);
  await page.evaluate(watchReturn); await pressBack();
  const back = await page.evaluate(() => globalThis.__longReturn);
  if (!back.back || back.longest > limit) bad.push(`الرجوع إلى قائمة من ${long.cards} بطاقة: أطول إطار ${back.longest}ms (الحد ${limit})`);
  if (Math.abs(back.top - long.top) > 4) bad.push(`الرجوع إلى غير موضعه: ${back.top} بدل ${long.top}`);
  await pressBack(); await wait(900);
  const seen = await page.evaluate(hiddenEverywhere);
  if (seen['أنمي'] || seen['سينما'] || seen['كتالوج'] || !seen['بريء']) bad.push(`سجل العري: ${JSON.stringify(seen)}`);
  if (bad.length) throw new Error(bad.join('\n'));
  return { kept, open, back, seen };
}
