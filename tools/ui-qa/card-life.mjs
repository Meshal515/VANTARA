// بوابة البطاقات على الكمبيوتر والآيباد: ما يراه المستخدم إطارًا بإطار، لا ما يقوله الكود.
//   row        صف لا يملأ عرضه أو فيه بطاقة مقصوصة أو عملاقة، على 1024 إلى 3440 وعلى الآيباد
//   grow       النافذة لا تبدأ من غلافها، أو تقفز بين إطارين، أو لا تعود إليه
//   push       جارة تحركت من مكانها والنافذة مفتوحة
//   clip       نافذة خارج الشاشة أو تحت الشريط الجانبي عند أي بطاقة في الصف
//   passing    المؤشر العابر فتح نافذة أو طلب من الشبكة
//   interrupt  الخروج في منتصف الفتح، أو الرجوع في منتصف الخروج: قفزة، أو بقايا بعد السكون
//   idle       إطار مطلوب أو طبقة باقية بعد السكون
//   keys       الأسهم لا تمشي بين البطاقات، أو Esc لا يغلق
//   pad        يد التحكم: الاتجاه يمشي ويتكرر مع الضغط، وA يفتح، وX يعاين، وB يغلق. اليد بديلة (لا يد في المتصفح الآلي)
//   turns      «أسهم الصفوف» مشغّلة: السهم يقلب صفحة كاملة تبدأ ببطاقة كاملة، والعجلة العمودية تبقى للصفحة
//   phone      شيء من هذا وصل الجوال
// node tools/ui-qa/card-life.mjs [rows,window,keys,pad,turns,touch,phone]
import { launch, sleep } from './rig.mjs';

const want = new Set((process.argv[2] ?? 'rows,window,keys,pad,turns,touch,phone').split(','));
const bad = [];
const fail = (kind, text) => { bad.push(`${kind}: ${text}`); console.log(`✗ ${kind}: ${text}`); };
let seen = 0;
/** قسم فيه فشل لا يُكتب ناجحًا. */
const pass = (text) => { if (bad.length === seen) console.log(`✓ ${text}`); seen = bad.length; };
const open = async (o) => { const h = await launch({ section: 'anime', scale: 1, ...o }); await sleep(2200); return h; };
const CARD = '[data-shelf] > .an-card';

const rowsNow = (page) => page.evaluate(() => [...document.querySelectorAll('.page.active [data-shelf]')].filter((s) => s.checkVisibility() && s.offsetWidth).map((s) => {
  const kids = [...s.children].filter((c) => c.offsetWidth).map((c) => c.getBoundingClientRect());
  const r = s.getBoundingClientRect(), style = getComputedStyle(s), pad = parseFloat(style.paddingLeft), y = Math.min(...kids.map((k) => k.top));
  const line = kids.filter((k) => Math.abs(k.top - y) < 4), seen = line.filter((k) => k.left >= r.left - 1 && k.right <= r.right + 1);
  return { cls: s.className, n: line.length, cut: line.length - seen.length, scrolls: /auto|scroll/.test(style.overflowX), card: line[0]?.width ?? 0, left: Math.min(...seen.map((k) => k.left)) - (r.left + pad), right: r.right - pad - Math.max(...seen.map((k) => k.right)), wide: s.dataset.shelf === 'wide', kind: s.dataset.shelf, few: style.getPropertyValue('--thumb').trim() !== '' };
}));
function judgeRows(list, where) {
  for (const r of list) {
    if (r.left > 2 || r.right > 2) fail('row', `${where} «${r.cls}» فراغ ${r.left.toFixed(0)} يسارًا و${r.right.toFixed(0)} يمينًا`);
    if (r.cut && !r.scrolls) fail('row', `${where} «${r.cls}» ${r.cut} بطاقة مقصوصة`);
    if (!r.few && !r.wide && (r.card > (/top|rank/.test(r.kind) ? 340 : 320) || r.card < 100)) fail('row', `${where} «${r.cls}» بطاقة ${r.card.toFixed(0)}px`);
  }
}
if (want.has('rows')) for (const section of ['anime', 'cinema']) {
  const h = await open({ section, viewport: { width: 1440, height: 900 }, mobile: false });
  for (const [width, height] of [[1024, 768], [1280, 800], [1440, 900], [1920, 1080], [2560, 1440], [3440, 1440]]) {
    await h.page.setViewportSize({ width, height }); await sleep(350);
    const list = await rowsNow(h.page);
    if (!list.length) fail('row', `${section} ${width}: لا صف`);
    judgeRows(list, `${section} ${width}`);
  }
  pass(`${section}: الصفوف من 1024 إلى 3440`);
  await h.close();
}

/** يسجّل مستطيل النافذة (بعد كل تحويل) في كل إطار. */
const watch = (page) => page.evaluate(() => { window.__w = []; const tick = () => { const n = document.querySelector('.cl-air > .jt'); const r = n?.getBoundingClientRect(); window.__w.push(r ? [performance.now(), r.x, r.y, r.width, r.height] : [performance.now()]); if (!window.__stop) requestAnimationFrame(tick); }; window.__stop = false; requestAnimationFrame(tick); });
const taken = (page) => page.evaluate(() => { window.__stop = true; return window.__w; });
/** أكبر قفزة: ما قطعه إطار نسبةً إلى زمنه. الحركة الناعمة لا تقطع ثلث طريقها في 16ms. */
function jump(rows, travel) {
  let worst = 0;
  for (let i = 1; i < rows.length; i += 1) {
    if (rows[i].length < 5 || rows[i - 1].length < 5) continue;
    const dt = Math.max(8, rows[i][0] - rows[i - 1][0]), d = Math.max(...[1, 2, 3, 4].map((k) => Math.abs(rows[i][k] - rows[i - 1][k])));
    worst = Math.max(worst, d / travel / (dt / 16.7));
  }
  return worst;
}
if (want.has('window')) {
  const h = await open({ viewport: { width: 1440, height: 900 }, mobile: false }), { page } = h;
  const asked = []; page.on('request', (r) => asked.push(r.url()));
  const cards = await page.evaluate((sel) => { const s = document.querySelector(sel).parentElement; s.scrollIntoView({ block: 'center' }); return [...s.children].filter((c) => c.offsetWidth).length; }, CARD);
  await sleep(700);
  const boxes = () => page.evaluate((sel) => { const s = document.querySelector(sel).parentElement; return [...s.children].filter((c) => c.offsetWidth).map((c) => { const r = c.querySelector('.an-poster').getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; }); }, CARD);
  const home = await boxes(), at = (i, fx = 0.6, fy = 0.4) => page.mouse.move(home[i].x + home[i].w * fx, home[i].y + home[i].h * fy);
  // عابر
  asked.length = 0;
  for (let i = 0; i < cards; i += 1) { await at(i); await sleep(60); }
  await page.mouse.move(700, 4); await sleep(900);
  if (await page.locator('.cl-air').count()) fail('passing', 'انفتحت نافذة والمؤشر يعبر');
  if (asked.length) fail('passing', `${asked.length} طلب: ${asked[0]}`);
  pass('العبور على الصف: لا نافذة ولا طلب');
  for (let i = 0; i < cards; i += 1) {
    await watch(page); await at(i); await page.waitForSelector('.cl-air.is-open', { state: 'attached', timeout: 4000 }).catch(() => fail('grow', `البطاقة ${i} لم تنفتح`)); await sleep(700);
    const rows = (await taken(page)).filter((r) => r.length > 1);
    if (!rows.length) continue;
    const [, x, y, w, hh] = rows[0], start = home[i];
    if (Math.abs(x + w / 2 - start.x - start.w / 2) > 26 || Math.abs(w - start.w) > start.w * 0.34) fail('grow', `البطاقة ${i} بدأت من ${[x, y, w, hh].map(Math.round)} وغلافها ${[start.x, start.y, start.w, start.h].map(Math.round)}`);
    const worst = jump(rows, 560);
    if (worst > 0.34) fail('grow', `البطاقة ${i} قفزت ${(worst * 100).toFixed(0)}% في إطار`);
    const now = await boxes();
    now.forEach((b, k) => { if (k !== i && (Math.abs(b.x - home[k].x) > 0.6 || Math.abs(b.y - home[k].y) > 0.6)) fail('push', `الجارة ${k} تحركت والمفتوحة ${i}`); });
    const box = await page.evaluate(() => { const a = document.querySelector('.cl-air'), rs = [...a.children].map((c) => c.getBoundingClientRect()), rail = document.querySelector('.drawer')?.getBoundingClientRect(); return { l: Math.min(...rs.map((r) => r.left)), r: Math.max(...rs.map((r) => r.right)), t: Math.min(...rs.map((r) => r.top)), b: Math.max(...rs.map((r) => r.bottom)), rail: rail?.width ? rail.left : innerWidth, H: innerHeight }; });
    if (box.l < 0 || box.t < 0 || box.r > box.rail + 1 || box.b > box.H) fail('clip', `البطاقة ${i}: ${JSON.stringify(box)}`);
    // خروج: يعود إلى غلافه
    await watch(page); await page.mouse.move(700, 4); await sleep(700);
    const back = (await taken(page)).filter((r) => r.length > 1), last = back.at(-1);
    if (last && Math.abs(last[3] - start.w) > start.w * 0.12) fail('grow', `البطاقة ${i} اختفت وعرضها ${Math.round(last[3])} لا ${Math.round(start.w)}`);
    if (await page.locator('.cl-air').count()) fail('interrupt', `البطاقة ${i} بقيت بعد الخروج`);
  }
  pass(`${cards} بطاقات: تنمو من غلافها، داخل الشاشة، ولا تدفع جارة، وتعود`);
  // مقاطعات: خروج في منتصف الفتح، وانتقال بين بطاقتين، ورجوع أثناء الخروج
  for (const [name, cut] of [['خروج مبكر', 90], ['خروج في المنتصف', 200]]) {
    await watch(page); await at(1); await page.waitForSelector('.cl-air', { state: 'attached', timeout: 4000 }); await sleep(cut); await page.mouse.move(700, 4); await sleep(900);
    const rows = await taken(page), worst = jump(rows.filter((r) => r.length > 1), 560);
    if (worst > 0.4) fail('interrupt', `${name}: قفزة ${(worst * 100).toFixed(0)}%`);
    if (await page.locator('.cl-air').count()) fail('interrupt', `${name}: بقايا`);
  }
  for (let i = 0; i < 14; i += 1) { await at(i % cards, 0.3 + (i % 3) * 0.2, 0.5); await sleep([40, 380, 520, 120][i % 4]); }
  await page.mouse.move(700, 4); await sleep(1200);
  const left = await page.evaluate(() => ({ air: document.querySelectorAll('.cl-air').length, on: document.querySelectorAll('.cl-on, .cl-light, .cl-glow').length, styled: [...document.querySelectorAll('.an-poster')].filter((n) => n.style.transform).length }));
  if (left.air || left.on || left.styled) fail('interrupt', `بعد دخول وخروج عشوائي: ${JSON.stringify(left)}`);
  pass('المقاطعة في أي لحظة: لا قفزة ولا بقايا');
  const idle = await page.evaluate(() => new Promise((done) => { const real = window.requestAnimationFrame; let n = 0; window.requestAnimationFrame = (f) => { n += 1; return real.call(window, f); }; setTimeout(() => { window.requestAnimationFrame = real; done(n); }, 1500); }));
  if (idle) fail('idle', `${idle} إطار في الخمول`);
  pass('الخمول: صفر إطارات');
  await h.close();
}
if (want.has('keys')) {
  const h = await open({ viewport: { width: 1440, height: 900 }, mobile: false }), { page } = h;
  await page.evaluate((sel) => { const c = document.querySelector(sel); c.scrollIntoView({ block: 'center' }); c.focus(); }, CARD);
  const where = () => page.evaluate(() => { const n = document.activeElement, s = n?.parentElement; return { card: n?.matches?.('.an-card') ?? false, i: s ? [...s.children].indexOf(n) : -1, row: s ? [...document.querySelectorAll('[data-shelf]')].indexOf(s) : -1, seen: (() => { const r = n?.getBoundingClientRect(); return r ? r.top > -40 && r.bottom < innerHeight + 60 : false; })() }; });
  const a = await where();
  await page.keyboard.press('ArrowLeft'); const b = await where();
  if (!b.card || b.i !== a.i + 1 || b.row !== a.row) fail('keys', `يسار: ${JSON.stringify([a, b])}`);
  const ring = await page.evaluate(() => getComputedStyle(document.activeElement.querySelector('.an-poster')).outlineWidth);
  if (parseFloat(ring) < 2) fail('keys', 'لا إطار تركيز على الغلاف');
  await page.keyboard.press('ArrowDown'); await sleep(500); const c = await where();
  if (c.row === b.row || !c.seen) fail('keys', `نزول: ${JSON.stringify(c)}`);
  await page.keyboard.press('ArrowUp'); await sleep(500);
  const d = await where();
  if (d.row !== b.row || d.i !== b.i) fail('keys', `صعود لا يعود إلى مكانه: ${JSON.stringify([b, d])}`);
  await page.waitForSelector('.cl-air.is-open', { state: 'attached', timeout: 5000 }).catch(() => fail('keys', 'الوقوف بالتركيز لا يفتح النافذة'));
  await page.keyboard.press('Tab');
  if (!(await page.evaluate(() => Boolean(document.activeElement.closest('.cl-air'))))) fail('keys', 'Tab لا يدخل النافذة');
  await page.keyboard.press('Escape'); await sleep(600);
  const e = await where();
  if (await page.locator('.cl-air').count()) fail('keys', 'Esc لا يغلق');
  if (!e.card || e.i !== d.i) fail('keys', 'Esc لا يعيد التركيز إلى البطاقة');
  if (!(await page.evaluate(() => Boolean(document.querySelector('#home.active'))))) fail('keys', 'Esc رجع من الصفحة ولم يغلق النافذة وحدها');
  await page.keyboard.press('Enter'); await sleep(900);
  if (!(await page.evaluate(() => Boolean(document.querySelector('#anime.active'))))) fail('keys', 'Enter لا يفتح العمل');
  pass('لوحة المفاتيح: يمين ويسار ونزول وصعود، وTab وEsc وEnter');
  await h.close();
}
if (want.has('pad')) {
  const h = await open({ viewport: { width: 1440, height: 900 }, mobile: false }), { page } = h;
  await page.evaluate((sel) => {
    window.__pad = { connected: true, index: 0, axes: [0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false })) };
    navigator.getGamepads = () => [window.__pad];
    window.dispatchEvent(new Event('gamepadconnected'));
    document.querySelector(sel).scrollIntoView({ block: 'center' });
  }, CARD);
  const push = async (k, ms = 90) => { await page.evaluate((k) => { window.__pad.buttons[k].pressed = true; }, k); await sleep(ms); await page.evaluate((k) => { window.__pad.buttons[k].pressed = false; }, k); await sleep(120); };
  const at = () => page.evaluate(() => { const n = document.activeElement; return { card: n?.matches?.('.an-card') ?? false, i: n?.parentElement ? [...n.parentElement.children].indexOf(n) : -1 }; });
  await sleep(400); await push(13); const a = await at();
  if (!a.card) fail('pad', `أول ضغطة لا تختار بطاقة: ${JSON.stringify(a)}`);
  await push(14); const b = await at();
  if (b.i !== a.i + 1) fail('pad', `يسار: ${JSON.stringify([a, b])}`);
  await push(14, 700); const c = await at();
  if (c.i < b.i + 2) fail('pad', `الضغط المستمر لا يمشي: ${JSON.stringify([b, c])}`);
  await push(2); await page.waitForSelector('.cl-air.is-open', { state: 'attached', timeout: 4000 }).catch(() => fail('pad', 'X لا يعاين')); await sleep(400);
  if (!(await page.evaluate(() => Boolean(document.activeElement.closest('.cl-air'))))) fail('pad', 'التركيز لا يدخل النافذة');
  await push(1); await sleep(600);
  if (await page.locator('.cl-air').count()) fail('pad', 'B لا يغلق النافذة');
  if (!(await at()).card) fail('pad', 'B لا يعيد التركيز إلى البطاقة');
  await push(0); await sleep(900);
  if (!(await page.evaluate(() => Boolean(document.querySelector('#anime.active'))))) fail('pad', 'A لا يفتح العمل');
  await push(1); await sleep(900);
  if (!(await page.evaluate(() => Boolean(document.querySelector('#home.active'))))) fail('pad', 'B لا يرجع من العمل');
  const idle = await page.evaluate(() => new Promise((done) => { const real = window.requestAnimationFrame; let n = 0; window.requestAnimationFrame = (f) => { n += 1; return real.call(window, f); }; setTimeout(() => { window.requestAnimationFrame = real; done(n); }, 1200); }));
  if (idle) fail('pad', `${idle} إطار واليد ساكنة`);
  pass('يد التحكم (بديلة): اتجاه وتكرار، وX معاينة، وB إغلاق ورجوع، وA فتح');
  await h.close();
}
if (want.has('turns')) {
  const h = await open({ viewport: { width: 1440, height: 900 }, mobile: false }), { page } = h;
  const state = () => page.evaluate((sel) => { const s = document.querySelector(sel).parentElement, r = s.getBoundingClientRect(), pad = parseFloat(getComputedStyle(s).paddingLeft), k = [...s.children].filter((c) => c.offsetWidth).map((c) => c.getBoundingClientRect()), seen = k.map((c, i) => [c, i]).filter(([c]) => c.right > r.left + pad + 1 && c.left < r.right - pad - 1); return { first: seen[0]?.[1], n: seen.length, cut: seen.filter(([c]) => c.left < r.left + pad - 2 || c.right > r.right - pad + 2).length, on: [...document.querySelectorAll('.cl-turn.is-on')].map((b) => b.className.includes('next') ? 'next' : 'prev'), all: s.children.length }; }, CARD);
  await page.evaluate((sel) => document.querySelector(sel).scrollIntoView({ block: 'center' }), CARD);
  const spot = await page.evaluate((sel) => { const r = document.querySelector(sel).getBoundingClientRect(); return [r.x + r.width / 2, r.y + 60]; }, CARD);
  await page.mouse.move(...spot); await sleep(300);
  if ((await state()).on.length) fail('turns', 'الأسهم ظهرت وهي مطفأة');
  await page.evaluate(async () => { const m = await import('/lib/prefs.js'); m.setPref('look.shelfTurns', true); });
  await page.mouse.move(700, 4); await sleep(200); await page.mouse.move(...spot); await sleep(300);
  const a = await state();
  if (a.on.join() !== 'next' || a.cut) fail('turns', `البداية: ${JSON.stringify(a)}`);
  await page.click('.cl-turn--next'); await sleep(1100);
  const b = await state();
  if (b.first !== a.first + a.n && b.first + b.n !== b.all) fail('turns', `لم يقلب صفحة كاملة: ${JSON.stringify([a, b])}`);
  if (b.cut) fail('turns', `بطاقة مقصوصة بعد القلب: ${JSON.stringify(b)}`);
  const y = await page.evaluate(() => scrollY); await page.mouse.move(...spot); await page.mouse.wheel(0, 240); await sleep(500);
  if ((await page.evaluate(() => scrollY)) === y) fail('turns', 'العجلة العمودية فوق الصف لا تحرّك الصفحة');
  pass(`الأسهم: ${a.n} بطاقات ثم ${b.n}، بلا قص، والعجلة للصفحة`);
  await h.close();
}
const press = async (page, sel, ms) => { const cdp = await page.context().newCDPSession(page); const r = await page.evaluate((sel) => { const c = document.querySelector(sel); c.scrollIntoView({ block: 'center' }); const r = (c.querySelector('.an-poster') ?? c).getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }, sel); await sleep(400); await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [r] }); await sleep(ms); await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); };
if (want.has('touch')) for (const [name, width, height] of [['طولًا', 820, 1180], ['عرضًا', 1180, 820]]) {
  const h = await open({ viewport: { width, height } }), { page } = h;
  const list = await rowsNow(page); judgeRows(list, `آيباد ${name}`);
  await press(page, CARD, 900); await sleep(500);
  if (!(await page.locator('.cl-air.is-open').count())) fail('touch', `آيباد ${name}: الضغطة المطولة لا تفتح النافذة`);
  if (await page.evaluate(() => !document.querySelector('#home.active'))) fail('touch', `آيباد ${name}: رفع الإصبع فتح العمل`);
  await page.evaluate(() => window.__shell.handleBack()); await sleep(700);
  if (await page.locator('.cl-air').count() || await page.evaluate(() => !document.querySelector('#home.active'))) fail('touch', `آيباد ${name}: زر الرجوع لا يغلق النافذة وحدها`);
  await press(page, CARD, 900); await sleep(500);
  await page.touchscreen.tap(width / 2, 12); await sleep(700);
  if (await page.locator('.cl-air').count()) fail('touch', `آيباد ${name}: اللمس خارجها لا يغلقها`);
  await press(page, CARD, 60); await sleep(900);
  if (!(await page.evaluate(() => Boolean(document.querySelector('#anime.active'))))) fail('touch', `آيباد ${name}: اللمسة لا تفتح العمل`);
  pass(`الآيباد ${name}: لمسة تفتح، وضغطة مطولة تعاين، ولمسة خارجها تغلق`);
  await h.close();
}
if (want.has('phone')) for (const [width, height] of [[390, 844], [844, 390]]) {
  const h = await open({ viewport: { width, height } }), { page } = h;
  await press(page, '.an-card', 900); await sleep(500);
  const got = await page.evaluate(() => ({ air: document.querySelectorAll('.cl-air, .cl-on').length, marks: [...document.querySelectorAll('.cl-mark')].filter((n) => n.checkVisibility()).length }));
  if (got.air || (width < 700 && got.marks)) fail('phone', `${width}×${height}: ${JSON.stringify(got)}`);
  pass(`الجوال ${width}×${height}: كما كان`);
  await h.close();
}
console.log(bad.length ? `\n${bad.length} مخالفة` : '\nالبطاقات سليمة');
process.exit(bad.length ? 1 : 0);
