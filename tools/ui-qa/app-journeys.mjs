// رحلات التطبيق الكامل (app-rig.mjs): حساب محلي حقيقي بتخزين يبقى بعد إعادة التشغيل، وجسر أندرويد بديل. كل رحلة تحكم بما
// يصل إليه المستخدم. لا تثبت WebView أندرويد ولا Kotlin.  node tools/ui-qa/app-journeys.mjs [جزء من اسم الرحلة]
import { launchApp, sleep } from './app-rig.mjs';
import { judgeReport, reportFromSettings, reportToServer } from '../apk-journeys/report-stage.mjs';

const only = process.argv[2] ?? '';
let failed = 0;
const back = async (p) => { await p.evaluate(() => window.__app.emit('backButton', { canGoBack: false })); await sleep(700); };
const homeShown = (p) => p.waitForFunction(() => Boolean(document.querySelector('#home.active')), null, { timeout: 15000 });
const text = (p, sel = 'body') => p.evaluate((sel) => document.querySelector(sel)?.innerText ?? '', sel);
async function open(o = {}) {
  const h = await launchApp(o); const p = h.page;
  await p.goto(h.origin); await p.waitForSelector('.vwel__card--secondary'); await sleep(2600);
  await p.click('.vwel__card--secondary'); await p.waitForSelector('.vacct__input'); await sleep(400);
  await p.locator('.vacct__input:visible').first().fill('مجرّب'); await p.click('.vacct__create'); await p.click('.vchoose.is-live .vchoose__skip', { timeout: 20000 }); await homeShown(p); await sleep(2500);
  return h;
}
const section = async (p, id) => { await p.click('#sectionSwitch'); await sleep(500); await p.click(`#secOpt-${id}`); await sleep(2000); };
// صفحة البحث الواحدة (discover/search.js): عمل المصدر المثبت يلحق بنتائج المانجا
const found = async (p, name) => { await p.click('#worldSearch .dw-worlds [data-v=manga]'); await p.waitForFunction((n) => [...document.querySelectorAll('.dw-results button')].some((b) => b.textContent.includes(n)), name, { timeout: 8000 }); await p.locator('.dw-results button', { hasText: name }).first().click(); };
const settings = async (p, name) => { await p.evaluate(() => document.querySelector('#bottomNav [data-arg="settings"]').click()); await sleep(500); await p.evaluate((n) => [...document.querySelectorAll('.sg-row, .settings-cats .setting')].find((b) => b.textContent.trim().startsWith(n)).click(), name); await sleep(700); };
async function journey(name, options, run) {
  if (only && !name.includes(only)) return;
  const h = await open(options);
  try { await run(h.page, h); if (h.log.errors.length) throw new Error(`خطأ JavaScript: ${h.log.errors[0]}`); console.log(`✓ ${name}`); } catch (e) { failed += 1; console.log(`✗ ${name}: ${e.message}`); }
  await h.close();
}
const expect = (ok, why) => { if (!ok) throw new Error(why); };

// جدار الترحيب أغلفة تمشي بلا توقف: إن بقي حيًا تحت الرئيسية أكل المعالج والبطارية طوال الجلسة ولا يراه أحد
await journey('الدخول: لا يبقى من شاشات الترحيب شيء تحت الرئيسية، ولا حركة بلا نهاية والشاشة ساكنة', {}, async (p) => {
  const left = await p.evaluate(() => ({ nodes: document.querySelectorAll('.eworld, .eveil, .gate, .vwel, .vchoose, .page-veil').length,
    endless: document.getAnimations().filter((a) => a.effect?.getComputedTiming?.().iterations === Infinity && !/Scroll|View/.test(a.timeline?.constructor?.name ?? '')).map((a) => String(a.effect.target?.className ?? '').slice(0, 40)) }));
  expect(!left.nodes && !left.endless.length, JSON.stringify(left));
});
await journey('مانجا: بحث وفتح وقراءة، والمكتبة والتقدم باقيان بعد إعادة التشغيل', {}, async (p) => {
  await p.click('#bottomNav [data-arg="search"]'); await sleep(500); await p.fill('.dw-input', 'Work 12'); await sleep(1800);
  await found(p, 'Work 12'); await sleep(2500); await p.click('#libraryBtn');
  await p.click('#readCta'); await sleep(2500);
  for (let i = 0; i < 6; i += 1) { await p.evaluate(() => { document.querySelector('#rdScroll').scrollTop += 683; }); await sleep(700); }
  await sleep(5500); await back(p); await sleep(500);
  await p.reload(); await homeShown(p); await sleep(2500);
  await p.evaluate(() => document.querySelector('#bottomNav [data-arg="library"]').click()); await sleep(1200);
  await p.locator('#library .work-card').first().click(); await sleep(2500);
  expect(/تابع القراءة/.test(await text(p, '#readCta')), `زر القراءة بعد إعادة التشغيل: ${await text(p, '#readCta')}`);
});

await journey('مشاهدة ماتت الواجهة خلفها: الأنمي يكمل من موضع التوقف بعد قيامها', {}, async (p) => {
  await p.evaluate(() => { window.__native.silent = true; });
  await section(p, 'anime'); await p.click('#animeHome .an-card >> nth=2'); await sleep(2500);
  await p.click('.aw-still-play'); await sleep(2500); await p.click('.an-pick-best'); await sleep(1500);
  // المشغّل فوق الواجهة، والواجهة تموت: لا حدث تشغيل يصلها، والسجل الأصلي وحده يعرف الموضع
  const id = await p.evaluate(() => { const o = window.__opened.at(-1); const x = { userId: o.usageUserId, section: 'anime', animeId: o.animeId, title: o.title, poster: o.poster, episode: 1, position: 610_000, duration: 1_440_000, watchedRatio: 0.42, at: Date.now() }; localStorage.setItem('__fake.watched', JSON.stringify([{ ...x, id: 'w1' }])); return o.animeId; });
  await p.reload(); await homeShown(p); await sleep(2500);
  await p.evaluate((n) => [...document.querySelectorAll('#animeHome .an-card')].find((c) => c.textContent.includes(n))?.click(), id); await sleep(2500);
  await p.click('.aw-still-play'); await sleep(2500); await p.evaluate(() => { window.__opened = []; }); await p.click('.an-pick-best'); await sleep(1500);
  const at = await p.evaluate(() => window.__opened.at(-1)?.position ?? null);
  expect(at >= 600_000, `فُتح المشغّل من ${at}ms لا من موضع التوقف 610000ms`);
  expect(await p.evaluate(() => localStorage.getItem('__fake.watched')) === '[]', 'السجل الأصلي لم يُقرّ');
});

await journey('سينما: فيلم من الرئيسية إلى المشغّل، ثم «تابع» من موضعه بعد إعادة التشغيل', {}, async (p) => {
  await section(p, 'cinema'); await p.evaluate(() => document.querySelector('#cinemaHome .cn-poster').click()); await sleep(2500);
  await p.click('.page.active .cn-btn--play'); await sleep(2500);
  expect(/جاهز/.test(await text(p, '#sheetBody')), `ورقة السيرفرات: ${await text(p, '#sheetBody')}`);
  await p.click('.an-pick-best'); await sleep(2000);
  expect(await p.evaluate(() => window.__opened?.length === 1), 'المشغّل لم يُفتح');
  const title = await p.evaluate(() => window.__opened[0].title);
  await p.reload(); await homeShown(p); await sleep(2500);
  const seen = await text(p, '#cinemaHome');
  expect(/تابع|آخر المشاهدات|تكمل/.test(seen) && seen.includes(title), `رئيسية السينما بعد إعادة التشغيل: ${seen.slice(0, 200)}`);
  await p.evaluate((t) => [...document.querySelectorAll('#cinemaHome button')].find((b) => b.textContent.includes(t)).click(), title); await sleep(2500);
  if (!(await p.evaluate(() => Boolean(document.querySelector('.an-pick-best'))))) { await p.click('.page.active .cn-btn--play'); await sleep(2500); }
  await p.click('.an-pick-best'); await sleep(2000);
  expect(await p.evaluate(() => window.__opened?.at(-1)?.position > 500_000), `المشغّل فُتح من البداية: ${await p.evaluate(() => JSON.stringify(window.__opened?.at(-1) ?? null))}`);
});

await journey('حساب محلي بلا مصادر: صفحة العمل تقول «أضف مصدرًا»', { installed: false }, async (p) => {
  await p.evaluate(() => document.querySelector('.mg-read').click()); await sleep(3500);
  expect(/أضف مصدرًا/.test(await text(p, '#chapterPanel')), `لوحة الفصول: ${await text(p, '#chapterPanel')}`);
});

await journey('مصدر يطلب تحققًا: لا يُفتح شيء بلا ضغطة، وبعد التحقق تنضم فصوله وحده', {}, async (p) => {
  await p.evaluate(() => { window.__native.challenge = { 'fx.beta': 'beta.example' }; });
  await p.click('#bottomNav [data-arg="search"]'); await sleep(500); await p.fill('.dw-input', 'Work 15'); await sleep(1800);
  await found(p, 'Work 15'); await sleep(3500);
  expect(await p.evaluate(() => !window.__native.calls.some((c) => c.name === 'verify')), 'فُتح التحقق بلا ضغطة');
  await p.evaluate(() => document.querySelector('.source-chip--all').click()); await sleep(700);
  const n = await p.evaluate(() => { window.__native.calls.length = 0; const b = [...document.querySelectorAll('#sheetBody button')].find((x) => /تحقّق/.test(x.textContent)); b?.click(); return Boolean(b); });
  expect(n, `لا زر تحقق في ورقة المصادر: ${await text(p, '#sheetBody')}`); await sleep(2500);
  const asked = await p.evaluate(() => window.__native.calls.filter((c) => c.sourceId).map((c) => c.sourceId));
  expect(asked.length > 0 && asked.every((id) => id === 'fx.beta'), `سُئلت: ${asked.join(',')}`);
  expect(/Beta Scans/.test(await text(p, '#sourceRow')), `المصادر بعد التحقق: ${await text(p, '#sourceRow')}`);
});

await journey('أبلغ عن مشكلة: من الإعدادات، والمسودة تبقى، و«أُرسل» بعد الإقرار', {}, async (p) => {
  const local = await p.evaluate(reportFromSettings);
  if (process.env.SHOT) { await p.evaluate(() => [...document.querySelectorAll('.setting')].find((b) => b.querySelector('strong')?.textContent === 'أبلغ عن مشكلة').click()); await sleep(600); await p.screenshot({ path: process.env.SHOT }); }
  judgeReport(local, await p.evaluate(reportToServer));
});

await journey('زر الرجوع يغلق لوحة الرمز والصفحة تحتها كما هي', {}, async (p) => {
  await settings(p, 'الحساب والأمان'); await p.locator('.page.active .setting', { hasText: 'رمز PIN' }).click(); await sleep(900);
  expect(await p.evaluate(() => document.querySelectorAll('.vpin').length) === 1, 'لم تفتح لوحة الرمز');
  await back(p);
  const s = await p.evaluate(() => [document.querySelectorAll('.vpin').length, document.querySelector('.page.active')?.id].join());
  expect(s === '0,settingsPane', `بعد الرجوع: ${s}`);
});

await journey('بلا إنترنت: الرئيسية والمكتبة تفتحان، والبحث يقول السبب ويعرض الإعادة', {}, async (p, h) => {
  await h.setOffline(true); await p.reload(); await homeShown(p); await h.setOffline(true); await sleep(3000);
  expect(await p.evaluate(() => [...document.querySelectorAll('#home img')].filter((i) => i.complete && i.naturalWidth && i.getBoundingClientRect().width > 60).length) > 0, 'الرئيسية بلا أغلفة');
  await p.evaluate(() => document.querySelector('#bottomNav [data-arg="search"]').click()); await sleep(500); await p.fill('.dw-input', 'Work 12'); await sleep(3000);
  expect(/أعد المحاولة/.test(await text(p, '.dw-results')), `البحث: ${await text(p, '.dw-results')}`);
});
console.log(failed ? `\n${failed} رحلة فشلت` : '\napp-journeys: كلها نجحت');
process.exit(failed ? 1 : 0);
