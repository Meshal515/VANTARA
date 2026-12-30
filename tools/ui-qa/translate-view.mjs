// طبقة العربي كما تُرى (Chromium، بديل جهاز وLuna): تنطبق على الصورة في كل وضع (شريط، صفحات، عرض كامل، بعد تغيّر المقاس،
// والتكبير)، والتبديل للصورة النهائية بلا إطار أسود ولا فقاعة فارغة، وزر الأصل يخفيها، والتمرير لا يقف وهي تصل.
//   VANTARA_PLAYWRIGHT_MODULE=… node tools/ui-qa/translate-view.mjs [--cpu 4] [--shots dir] [--only place|swap|scroll|journey]
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { openRig } from './translate-chapter.mjs';
import { openTranslatedChapter, translateJourney } from '../apk-journeys/translate-stage.mjs';

const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i < 0 ? fallback : process.argv[i + 1]; };
const cpu = Number(arg('cpu', 4));
const shots = arg('shots', null);
const only = arg('only', null);
if (shots) await mkdir(shots, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let bad = 0;
const check = (name, ok, detail = '') => { if (!ok) bad += 1; console.log(`${ok ? '✓' : '✗'} ${name}${detail ? ` — ${detail}` : ''}`); };
const rig = await openRig();
const { page } = rig;
const cdp = await rig.context.newCDPSession(page);
const shot = async (name) => { if (shots) await page.screenshot({ path: path.join(shots, `${name}.png`) }); };
// صفحة جديدة لكل مشهد: الخط واحد للجهاز كله، ونداء طويل من مشهد سابق يبقى يشغل دوره كما يشغل الجهاز
const open = async (options) => { await page.goto(rig.url); await page.evaluate(openTranslatedChapter, { work: `view-${Math.random()}`, ...options }); };
const close = () => page.evaluate(() => globalThis.__tl.close());
const until = (body, ms = 20_000) => page.evaluate(({ body, ms }) => globalThis.__tl.until(new Function('s', `return ${body}`), ms), { body, ms });

/** أبعد انزياح بين مركز كل فقاعة في الطبقة ومركز مساحتها على الصورة نفسها (بكسل شاشة)، وهل خرجت منها. */
const offset = (scope) => page.evaluate((scope) => {
  const root = globalThis.__tl.reader.root;
  const host = scope === 'zoom' ? root.querySelector('.rd-zoom') : globalThis.__tl.frames()[0];
  const img = host.querySelector(':scope > img'), layer = host.querySelector(':scope > .rd-tl-layer');
  if (!layer) return null;
  const spec = globalThis.__tl.pages[0];
  const r = img.getBoundingClientRect();
  const k = Math.min(r.width / spec.width, r.height / spec.height);
  const left = r.left + (r.width - spec.width * k) / 2, top = r.top + (r.height - spec.height * k) / 2;
  let worst = 0, seen = 0, outside = 0;
  for (const g of layer.querySelectorAll('.rd-tl-texts > g')) {
    const region = spec.regions.find((x) => x.id === g.dataset.id), b = g.getBoundingClientRect();
    const [x1, y1, x2, y2] = region.area;
    worst = Math.max(worst, Math.abs((b.left + b.right) / 2 - left - ((x1 + x2) / 2) * k) / k, Math.abs((b.top + b.bottom) / 2 - top - ((y1 + y2) / 2) * k) / k);
    if (b.left < left + x1 * k - 2 || b.right > left + x2 * k + 2) outside += 1;
    seen += 1;
  }
  return { worst: Math.round(worst), seen, outside };
}, scope);
/** إطار كل فقاعة ظاهرة في لقطة الشاشة: نقطة منه فاتحة = غطاء قطعه. */
async function outline() {
  const data = (await page.screenshot()).toString('base64');
  return page.evaluate(async (data) => {
    const bmp = await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob());
    const c = new OffscreenCanvas(bmp.width, bmp.height).getContext('2d', { willReadFrequently: true }); c.drawImage(bmp, 0, 0);
    const s = bmp.width / innerWidth;
    const spec = globalThis.__tl.pages[0], r = globalThis.__tl.frames()[0].querySelector('img').getBoundingClientRect();
    const k = Math.min(r.width / spec.width, r.height / spec.height), left = r.left + (r.width - spec.width * k) / 2, top = r.top + (r.height - spec.height * k) / 2;
    const light = (x, y, by) => { let min = 255; for (let dy = -by; dy <= by; dy++) for (let dx = -by; dx <= by; dx++) { const [a, b, d] = c.getImageData(Math.round((left + x * k) * s) + dx, Math.round((top + y * k) * s) + dy, 1, 1).data; min = Math.min(min, (a + b + d) / 3); } return min; };
    const bar = [...document.querySelectorAll('.rd-top, .rd-bottom, .rd-bar')].map((n) => n.getBoundingClientRect()).filter((b) => b.height && b.bottom > 0 && b.top < innerHeight);
    const clear = (x, y) => { const [px, py] = [left + x * k, top + y * k]; return px > 2 && py > 2 && px < innerWidth - 2 && py < innerHeight - 2 && document.elementsFromPoint(px, py).includes(globalThis.__tl.frames()[0]) && !bar.some((b) => px >= b.left && px <= b.right && py >= b.top - 8 && py <= b.bottom + 8); };
    const out = { points: 0, broken: 0 };
    for (const { oval: [cx, cy, rx, ry], flat } of spec.regions.filter((x) => x.flat !== false)) for (let a = 0; a < 360; a += 6) {
      const [x, y] = [cx + rx * Math.cos(a * Math.PI / 180), cy + ry * Math.sin(a * Math.PI / 180)];
      if (!clear(x, y)) continue;
      out.points += 1;
      if (light(x, y, 1) > 120) out.broken += 1;
    }
    return out;
  }, data);
}
/** بوحدات الصورة (عرضها 800): سطر العربي أعلى أو أخفض قليلًا من مركز صندوقه بطبيعة الحروف. */
const placed = (at) => at?.seen === 7 && at.worst <= 22 && !at.outside;

const HOLD = { timing: { quickMs: 60, lunaFirstMs: 80, lunaRegionMs: 5, renderMs: 60_000 }, count: 4 };
if (!only || only === 'place') {
  for (const [name, settings, size] of [['شريط', { mode: 'vertical' }], ['صفحات', { mode: 'paged', fit: 'height' }], ['صفحات بعرض كامل', { mode: 'paged', fit: 'width' }], ['شريط على شاشة عريضة', { mode: 'vertical' }, [1000, 700]], ['صفحات على شاشة عريضة', { mode: 'paged', fit: 'height' }, [1000, 700]]]) {
    if (size) await page.setViewportSize({ width: size[0], height: size[1] });
    await open({ ...HOLD, settings });
    const ready = await until('s.seen[0].text != null');
    await sleep(200);
    const at = await offset();
    const mode = await page.evaluate(() => `${globalThis.__tl.reader.root.dataset.mode}/${globalThis.__tl.reader.root.dataset.fit}`);
    check(`${name} (${mode}): كل فقاعة في مكانها`, ready && placed(at), JSON.stringify(at));
    await shot(`mode-${name}`);
    const ring = await outline();
    check(`${name}: إطار الفقاعات لم يُمس`, ring.points > 100 && ring.broken === 0, JSON.stringify(ring));
    await page.setViewportSize({ width: 412, height: 860 });
    await sleep(250);
    const after = await offset();
    check(`${name}: وتبقى بعد تغيّر المقاس`, placed(after), JSON.stringify(after));
    await page.setViewportSize({ width: 360, height: 740 });
    await close();
  }

  await open({ ...HOLD, settings: { mode: 'vertical', pinchZoom: true } });
  await until('s.seen[0].text != null');
  const visible = () => page.evaluate(() => { const l = globalThis.__tl.frames()[0].querySelector('.rd-tl-layer'); return Boolean(l) && getComputedStyle(l).display !== 'none' && l.getBoundingClientRect().height > 0; });
  const choose = async (label) => {
    await page.evaluate(() => globalThis.__tl.reader.root.querySelector('[data-act="translate"]').click());
    await sleep(400);
    await page.evaluate((label) => [...globalThis.__tl.reader.root.querySelectorAll('.sheet-item')].find((b) => b.textContent.includes(label))?.click(), label);
    await sleep(500);
  };
  const on = await visible();
  await choose('اعرض الأصل');
  const off = await visible();
  await shot('original');
  await choose('ذكية');
  const back = await visible();
  check('زر الأصل يخفي العربي، والترجمة ترجعه', on && !off && back, JSON.stringify({ on, off, back }));
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 150, y: 300, id: 1 }, { x: 210, y: 300, id: 2 }] });
  for (let i = 1; i <= 10; i++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 150 - i * 6, y: 300, id: 1 }, { x: 210 + i * 6, y: 300, id: 2 }] }); await sleep(16); }
  await sleep(200);
  const zoomed = await page.evaluate(() => !globalThis.__tl.reader.root.querySelector('.rd-zoom').hidden);
  const zoomAt = zoomed ? await offset('zoom') : null;
  check('العربي يكبر مع الصفحة في مكانه', zoomed && placed(zoomAt), JSON.stringify({ zoomed, zoomAt }));
  await shot('zoom');
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await close();
}

if (!only || only === 'cut') {
  await open({ count: 3, bubbles: 3, cut: true, settings: { mode: 'vertical' }, timing: { quickMs: 60, lunaFirstMs: 80, lunaRegionMs: 5, renderMs: 60_000 } });
  const ready = await until('s.seen[0].text != null && s.seen[1].text != null');
  await page.evaluate(() => { const f = globalThis.__tl.frames()[1]; f.scrollIntoView({ block: 'center' }); });
  await sleep(600);
  const cut = await page.evaluate(() => {
    const [up, down] = globalThis.__tl.frames();
    const text = (f) => f.querySelector('.rd-tl-texts > g[data-id="cut-0"]')?.getBoundingClientRect();
    const [a, b] = [text(up), text(down)];
    return { both: Boolean(a && b), apart: a && b ? Math.round(Math.max(Math.abs(a.top - b.top), Math.abs(a.left - b.left)) * 10) / 10 : null, halves: document.querySelectorAll('[data-id^="half-"]').length, asked: globalThis.__tl.calls.lunaPages.length };
  });
  await shot('cut');
  check('فقاعة على حد صورتين: جملة واحدة تلتقي على الحد، ولا نصف منها', ready && cut.both && cut.apart <= 1.5 && !cut.halves && cut.asked === 3, JSON.stringify(cut));
  await close();
}

if (!only || only === 'journey') {
  await page.goto(rig.url);
  try { check('رحلة المحاكي نفسها هنا', true, JSON.stringify(await translateJourney(page, { shot }))); } catch (error) { check('رحلة المحاكي نفسها هنا', false, String(error.message ?? error)); }
}

await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpu });
if (!only || only === 'swap') {
  await open({ count: 2, settings: { mode: 'vertical' }, timing: { quickMs: 60, lunaFirstMs: 80, lunaRegionMs: 5, renderMs: 1500 } });
  await until('s.seen[0].text != null');
  await sleep(400);
  const casts = [];
  cdp.on('Page.screencastFrame', (f) => { casts.push(f.data); void cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => {}); });
  await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 80, everyNthFrame: 1 });
  const swapped = await until('s.seen[0].final != null');
  await sleep(500);
  await cdp.send('Page.stopScreencast');
  if (shots) await Promise.all(casts.map((d, i) => writeFile(path.join(shots, `swap-${String(i).padStart(3, '0')}.jpg`), Buffer.from(d, 'base64'))));
  const frames = await page.evaluate(async (list) => {
    const spec = globalThis.__tl.pages[0], img = globalThis.__tl.frames()[0].querySelector('img').getBoundingClientRect(), k = img.width / spec.width;
    const out = [];
    for (const data of list) {
      const bmp = await createImageBitmap(await (await fetch(`data:image/jpeg;base64,${data}`)).blob());
      const c = new OffscreenCanvas(bmp.width, bmp.height).getContext('2d', { willReadFrequently: true }); c.drawImage(bmp, 0, 0);
      const s = bmp.width / innerWidth;
      const bubbles = spec.regions.filter((r) => r.flat !== false && img.top + r.box[3] * k < innerHeight - 10).map((r) => { const [x1, y1, x2, y2] = r.box.map((v) => v * k); const d = c.getImageData((img.left + x1) * s, (img.top + y1) * s, (x2 - x1) * s, (y2 - y1) * s).data; let dark = 0, light = 0; for (let i = 0; i < d.length; i += 4) { const l = (d[i] + d[i + 1] + d[i + 2]) / 3; if (l < 110) dark += 1; else if (l > 215) light += 1; } const n = d.length / 4; return { dark: dark / n, light: light / n }; });
      out.push({ blank: bubbles.filter((b) => b.dark < 0.01).length, gone: bubbles.filter((b) => b.light < 0.3).length, n: bubbles.length });
    }
    return out;
  }, casts);
  check('التبديل للنهائية: لا إطار أسود ولا فقاعة فارغة', swapped && frames.length > 0 && frames.every((f) => !f.blank && !f.gone), `${frames.length} إطار، ${frames[0]?.n} فقاعات، ${JSON.stringify(frames.filter((f) => f.blank || f.gone))}`);
  check('الطبقة رُفعت بعد التبديل', await page.evaluate(() => !globalThis.__tl.frames()[0].querySelector('.rd-tl-layer')));
  await shot('final');
  await close();
}

if (!only || only === 'scroll') {
  // الرسم النهائي هنا معطّل: البديل يرسمه بلوحة على خيط الصفحة، والجهاز يرسمه في Kotlin
  const scrollGaps = async (timing) => {
    await open({ count: 30, settings: { mode: 'vertical' }, timing: { quickMs: 120, lunaFirstMs: 400, lunaRegionMs: 12, renderMs: 600_000, ...timing } });
    await until('s.frames().slice(0, 12).every((f) => f.querySelector(":scope > img"))');
    return page.evaluate(async () => {
      const { scroll } = globalThis.__tl; const gaps = []; let last = performance.now();
      const long = []; const watch = new PerformanceObserver((l) => { for (const e of l.getEntries()) long.push(Math.round(e.duration)); }); watch.observe({ type: 'longtask' });
      const end = last + 9000;
      await new Promise((done) => { const step = () => { const now = performance.now(); gaps.push(now - last); last = now; scroll.scrollTop += 14; if (now < end) requestAnimationFrame(step); else done(); }; requestAnimationFrame(step); });
      watch.disconnect(); gaps.sort((a, b) => a - b);
      const at = (q) => Math.round(gaps[Math.min(gaps.length - 1, Math.floor(gaps.length * q))]);
      const out = { frames: gaps.length, p50: at(0.5), p95: at(0.95), p99: at(0.99), max: at(1), over100: gaps.filter((g) => g > 100).length, long: long.sort((a, b) => b - a).slice(0, 5), arabic: globalThis.__tl.seen.filter((s) => s.first != null).length };
      globalThis.__tl.close(); return out;
    });
  };
  const plain = await scrollGaps({ quickMs: 600_000 });
  const live = await scrollGaps({});
  check(`التمرير لا يقف والعربي يصل (معالج أبطأ ×${cpu})`, live.arabic > 8 && live.p95 <= Math.max(34, plain.p95 + 8) && live.over100 <= plain.over100 + 1, `بلا ترجمة ${JSON.stringify(plain)} | معها ${JSON.stringify(live)}`);
}

if (rig.errors.length) check('بلا أخطاء في الصفحة', false, rig.errors.slice(0, 5).join(' | '));
await rig.close();
process.exitCode = bad ? 1 : 0;
