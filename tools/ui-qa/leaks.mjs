// ما يبقى بعد الخروج: مستمعو النافذة والمستند، والمراقبات، والمؤقتات المتكررة، وروابط blob، وذاكرة JS وعدد العقد.
// التطبيق الكامل (app-rig.mjs): التسخين دورتان ثم N دورة، وما زاد بعدها تسريب. الفرق يُنسب إلى الملف والسطر الذي أنشأه.
//   N=6 · node tools/ui-qa/leaks.mjs [account,work,pages,anime,cinema]
import { launchApp, sleep } from './app-rig.mjs';

const which = (process.argv[2] ?? 'account,work,pages,anime,cinema').split(',');
const N = Number(process.env.N ?? 6);
let failed = 0;
// waitForSelector يعيد مقبضًا يمسك العنصر في الذاكرة، فتظهر القشرة القديمة «مسرّبة» بسبب الأداة نفسها: الانتظار بدالة
const back = (p) => p.evaluate(() => window.__app.emit('backButton', { canGoBack: false }));
const goHome = async (p) => { for (let i = 0; i < 6 && !(await p.evaluate(() => Boolean(document.querySelector('#home.active')))); i += 1) { await back(p); await sleep(500); } };

async function open() {
  const h = await launchApp({ leaks: true }); const p = h.page;
  await p.goto(h.origin); await p.waitForSelector('.vwel__card--secondary'); await sleep(2600);
  await p.click('.vwel__card--secondary'); await p.waitForSelector('.vacct__input'); await sleep(400);
  await p.locator('.vacct__input:visible').first().fill('مجرّب'); await p.click('.vacct__create'); await p.click('.vchoose.is-live .vchoose__skip', { timeout: 20000 }); await p.waitForFunction(() => Boolean(document.querySelector('#home.active')), null, { timeout: 15000 }); await sleep(6000);
  return h;
}
const click = (p, s) => p.evaluate((s) => document.querySelector(s)?.click(), s);
const cycles = {
  // تبديل الحساب: القشرة القديمة تُدمَّر وتُركَّب جديدة. ما يبقى منها يمسك صفحاتها كلها في الذاكرة
  account: async (p) => {
    const tap = async (label, scope = 'button') => { if (!await p.evaluate(([label, scope]) => { const b = [...document.querySelectorAll(scope)].find((x) => (x.getAttribute('aria-label') ?? x.textContent).includes(label) && x.getBoundingClientRect().width); b?.click(); return Boolean(b); }, [label, scope])) throw new Error(`no «${label}»`); await sleep(800); };
    await click(p, '#bottomNav [data-arg="settings"]'); await sleep(500);
    await tap('الحساب والأمان', '.setting'); await tap('الخروج من الحساب', '.setting'); await sleep(600);
    await p.evaluate(() => { const card = document.querySelector('.gate__enter, .gate__account, .gate [data-user]') ?? [...document.querySelectorAll('#root button')].find((b) => /مجرّب/.test(b.textContent)); card?.click(); });
    await p.waitForFunction(() => Boolean(document.querySelector('#home.active')), null, { timeout: 10000 }); await sleep(1500);
  },
  work: async (p, i) => {
    await click(p, '#bottomNav [data-arg="search"]'); await sleep(300); await click(p, '#worldSearch .dw-worlds [data-v=manga]'); await p.fill('.dw-input', `Work ${11 + (i % 2)}`); await sleep(1100);
    await p.evaluate(() => [...document.querySelectorAll('.dw-results button')].find((b) => /Work \d/.test(b.textContent))?.click()); await sleep(1200); await click(p, '#readCta'); await sleep(900); await goHome(p);
  },
  pages: async (p) => {
    for (const arg of ['library', 'settings', 'notifications', 'search']) { await click(p, `[data-act="navTo"][data-arg="${arg}"]`); await sleep(450); }
    for (const act of ['openDrawer', 'openCategories', 'openCollection']) { await goHome(p); await click(p, `#home [data-act="${act}"]`); await sleep(500); }
    await goHome(p);
  },
  anime: async (p, i) => { await p.evaluate((i) => { document.getElementById('sectionSwitch').click(); }, i); await sleep(450); await click(p, '#secOpt-anime'); await sleep(900); await click(p, '#animeHome .an-card'); await sleep(1400); await goHome(p); await click(p, '#sectionSwitch'); await sleep(450); await click(p, '#secOpt-manga'); await sleep(700); },
  cinema: async (p) => { await click(p, '#sectionSwitch'); await sleep(450); await click(p, '#secOpt-cinema'); await sleep(900); await click(p, '#cinemaHome .cn-poster'); await sleep(1400); await goHome(p); await click(p, '#sectionSwitch'); await sleep(450); await click(p, '#secOpt-manga'); await sleep(700); },
};
for (const name of which) {
  const h = await open(); const p = h.page;
  try {
    for (let i = 0; i < 2; i += 1) await cycles[name](p, i);
    await sleep(1500);
    const snap = async () => ({ live: await p.evaluate(() => window.__live()), heap: await h.heap(), ...(await h.counters()) });
    const a = await snap();
    for (let i = 0; i < N; i += 1) await cycles[name](p, i);
    await sleep(1500); const b = await snap();
    const grew = Object.entries(b.live).map(([k, n]) => [k, n - (a.live[k] ?? 0)]).filter(([, d]) => d >= Math.max(2, N / 2)).sort((x, y) => y[1] - x[1]);
    console.log(`${name} ×${N}: heap ${a.heap.toFixed(1)} → ${b.heap.toFixed(1)}MB · nodes ${a.nodes} → ${b.nodes} · listeners ${a.jsEventListeners} → ${b.jsEventListeners} · leaked kinds ${grew.length}`);
    for (const [k, d] of grew) console.log(`   +${d}  ${k}`);
    if (grew.length) failed += 1;
  } catch (e) { failed += 1; console.log(`${name}: ${e.message.slice(0, 300)}`); }
  if (h.log.errors.length) console.log('   errors:', h.log.errors.slice(0, 3));
  await h.close();
}
process.exit(failed ? 1 : 0);
