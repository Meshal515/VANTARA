// قارئ عنيد (Chromium، بديل جهاز وLuna): قلب سريع لآخر الفصل ورجوع، تكبير والفقاعات تصل، فصلان متتاليان، النت ينقطع في
// منتصف البث، التطبيق يُغلق ويُفتح، رصيد ينفد في منتصف الفصل، جوال ساخن. يُراقَب كل إطار: فقاعة ظهرت ثم اختفت، نص الطبقة فوق
// الصورة النهائية، صورة فارغة، وصفحة أمامك بقيت إنجليزية بلا كلمة تقول لماذا.
//   VANTARA_PLAYWRIGHT_MODULE=… node tools/ui-qa/translate-stubborn.mjs [--only name] [--shots dir]
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { openRig } from './translate-chapter.mjs';
import { openTranslatedChapter, markSeen, reviewedAlone, unseenBubble, watchMark } from '../apk-journeys/translate-stage.mjs';

const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i < 0 ? fallback : process.argv[i + 1]; };
const only = arg('only', null);
const shots = arg('shots', null);
if (shots) await mkdir(shots, { recursive: true });
const rig = await openRig();
const { page } = rig;
const cdp = await rig.context.newCDPSession(page);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let bad = 0;
const check = (name, ok, detail) => { if (!ok) bad += 1; console.log(`${ok ? '✓' : '✗'} ${name} — ${JSON.stringify(detail)}`); };
const TIMING = { quickMs: 220, lunaFirstMs: 500, lunaRegionMs: 40, renderMs: 500, analyzeMs: 500 };
const open = async (options, fresh = true) => { if (fresh) await page.goto(rig.url); await page.evaluate(openTranslatedChapter, { timing: TIMING, ...options }); await page.evaluate(watch); };

/** عين على كل إطار من لحظة الفتح. */
function watch() {
  const s = globalThis.__tl;
  const log = { gone: [], twice: [], blank: [], frames: 0 };
  const known = new WeakMap();
  s.log = log;
  s.all = () => [...s.reader.root.querySelectorAll('.rd-page')];
  s.visible = (f) => { const r = f.getBoundingClientRect(); return r.bottom > 60 && r.top < innerHeight - 60 && r.right > 20 && r.left < innerWidth - 20; };
  s.state = (f) => { const img = f.querySelector(':scope > img'); const final = Boolean(img?.classList.contains('rd-page--translated')); return { img, final, ids: [...f.querySelectorAll(':scope > .rd-tl-layer .rd-tl-texts > g')].map((g) => g.dataset.id), retry: Boolean(f.querySelector('.rd-tl-retry')) }; };
  const tick = () => {
    if (globalThis.__tl !== s) return;
    log.frames += 1;
    s.all().forEach((f, i) => {
      const { img, final, ids } = s.state(f);
      const was = known.get(f) ?? { ids: new Set(), src: null, both: 0 };
      if (img && was.src && img.isConnected && img.complete && !img.naturalWidth) log.blank.push(i);
      // النهائية تحمل كل عربي الصفحة؛ وصورة فُرّغت من الذاكرة وهي بعيدة ليست فقاعة ضاعت
      if (!final && img && s.visible(f)) for (const id of was.ids) if (!ids.includes(id)) log.gone.push(`${i}:${id}`);
      was.both = final && ids.length && img.complete ? was.both + 1 : 0;
      if (was.both === 12) log.twice.push(i);
      known.set(f, { ids: new Set(final ? [] : ids), src: img?.src ?? null, both: was.both });
    });
    requestAnimationFrame(tick);
  };
  tick();
}
const clean = (log) => !log.gone.length && !log.twice.length && !log.blank.length;
const report = () => page.evaluate(() => ({ ...globalThis.__tl.log, gone: globalThis.__tl.log.gone.slice(0, 6), twice: globalThis.__tl.log.twice.slice(0, 6), blank: globalThis.__tl.log.blank.slice(0, 6) }));
const toast = () => page.evaluate(() => [...document.querySelectorAll('.toast, .rd-toast, [role="status"]')].map((n) => n.textContent.trim()).filter(Boolean));
/** ما أمام القارئ الآن يُقرأ كله بالعربي؟ */
const readable = (ms) => page.evaluate((ms) => globalThis.__tl.until((s) => { const v = s.all().filter(s.visible); return v.length > 0 && v.every((f) => { const x = s.state(f); return x.final || x.ids.length >= 3; }); }, ms), ms);
const shot = async (name) => { if (shots) await page.screenshot({ path: path.join(shots, `${name}.png`) }); };
const scene = async (name, run) => { if (only && only !== name) return; try { await run(); } catch (error) { check(name, false, String(error.message ?? error).split('\n')[0]); } await shot(name); await page.evaluate(() => { try { globalThis.__tl.close(); } catch { /* أُغلق */ } globalThis.__tl = null; }).catch(() => {}); };

await scene('flick', async () => {
  await open({ count: 40, bubbles: 4 });
  const jump = (i) => page.evaluate((i) => globalThis.__tl.show(i), i);
  for (let i = 0; i < 40; i += 3) { await jump(i); await sleep(90); }
  await jump(39);
  const end = await readable(8_000);
  for (let i = 39; i > 0; i -= 4) { await jump(i); await sleep(90); }
  await jump(0);
  const start = await readable(4_000);
  const log = await report();
  check('قلب سريع لآخر الفصل ورجوع: الصفحة التي تقف عليها تُقرأ', end && start && clean(log), { end, start, ...log });
});

await scene('zoom', async () => {
  await open({ count: 3, bubbles: 7, settings: { mode: 'vertical', pinchZoom: true }, timing: { ...TIMING, lunaRegionMs: 260, renderMs: 2500 } });
  await page.evaluate(() => globalThis.__tl.until((s) => s.state(s.all()[0]).ids.length >= 2, 10_000));
  const before = await page.evaluate(() => globalThis.__tl.state(globalThis.__tl.all()[0]).ids.length);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 150, y: 300, id: 1 }, { x: 210, y: 300, id: 2 }] });
  for (let i = 1; i <= 10; i++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 150 - i * 6, y: 300, id: 1 }, { x: 210 + i * 6, y: 300, id: 2 }] }); await sleep(16); }
  await sleep(200);
  const zoomed = await page.evaluate(() => { const z = globalThis.__tl.reader.root.querySelector('.rd-zoom'); return { open: Boolean(z) && !z.hidden, bubbles: z?.querySelectorAll('.rd-tl-texts > g').length ?? 0 }; });
  const grows = await page.evaluate((n) => globalThis.__tl.until((s) => { const z = s.reader.root.querySelector('.rd-zoom'); return Boolean(z) && (z.querySelectorAll('.rd-tl-texts > g').length > n || z.querySelector('img')?.classList.contains('rd-page--translated') || /blob:|stage-final/.test(z.querySelector('img')?.src ?? '') && !z.querySelector('.rd-tl-layer') && s.state(s.all()[0]).final); }, 6_000), zoomed.bubbles);
  await shot('zoom-held');
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await sleep(500);
  const after = await readable(6_000);
  const log = await report();
  check('تكبير والفقاعات تصل: ما كُبّر فيه عربيه، ويكمل وأنت مكبّر', before >= 2 && zoomed.open && zoomed.bubbles >= before && grows && after && clean(log), { before, zoomed, grows, after, ...log });
});

await scene('chapters', async () => {
  await open({ count: 6, chapters: 2, bubbles: 4 });
  await readable(8_000);
  await page.evaluate(() => globalThis.__tl.until((s) => s.all().length >= 12, 8_000));
  for (let i = 0; i < 8; i++) { await page.evaluate((i) => globalThis.__tl.all()[i]?.scrollIntoView({ block: 'start', behavior: 'instant' }), i); await sleep(700); }
  const second = await readable(6_000);
  const log = await report();
  const asked = await page.evaluate(() => globalThis.__tl.calls.lunaPages.length);
  check('فصلان متتاليان: أول الثاني عربي حين تصله، ولا صفحة طُلبت مرتين', second && asked <= 12 && clean(log), { second, asked, ...log });
});

await scene('offline', async () => {
  await open({ count: 8, bubbles: 6, timing: { ...TIMING, lunaRegionMs: 200 } });
  await page.evaluate(() => globalThis.__tl.until((s) => s.state(s.all()[0]).ids.length >= 2, 10_000));
  await rig.context.setOffline(true);
  await page.evaluate(() => { globalThis.__tl.net.online = false; });
  await sleep(1500);
  const kept = await page.evaluate(() => globalThis.__tl.state(globalThis.__tl.all()[0]).ids.length);
  await rig.context.setOffline(false);
  await page.evaluate(() => { globalThis.__tl.net.online = true; });
  const back = await readable(12_000);
  const log = await report();
  check('النت ينقطع في منتصف البث: ما ظهر يبقى، والباقي يكمل حين يعود', kept >= 2 && back && clean(log), { kept, back, ...log });
});

await scene('reopen', async () => {
  const work = `reopen-${Date.now()}`;
  await open({ count: 8, bubbles: 5, work });
  await page.evaluate(() => globalThis.__tl.until((s) => s.seen.filter((x) => x.text != null).length >= 4, 15_000));
  const paid = await page.evaluate(() => globalThis.__tl.calls.lunaPages.slice());
  await sleep(300);
  await open({ count: 8, bubbles: 5, work });
  const at = await page.evaluate(async () => { const s = globalThis.__tl; await s.until((x) => x.seen[0].text != null, 5_000); return s.seen[0].text; });
  await page.evaluate(() => globalThis.__tl.until((s) => s.seen.every((x) => x.text != null), 15_000));
  const again = await page.evaluate(() => globalThis.__tl.calls.lunaPages.slice());
  const log = await report();
  check('التطبيق يُغلق ويُفتح: ما تُرجم يظهر فورًا ولا يُدفع ثانية', at < 1500 && new Set([...paid, ...again]).size === 8 && paid.length + again.length <= 8 + 2 && clean(log), { at, paid, again, ...log });
});

await scene('credit', async () => {
  await open({ count: 30, bubbles: 4 });
  await page.evaluate(() => globalThis.__tl.until((s) => s.seen.filter((x) => x.text != null).length >= 3, 10_000));
  await page.evaluate(() => { globalThis.__tl.net.refuse = 'key_no_credit'; });
  await sleep(2500);
  const said = await toast();
  const before = await page.evaluate(() => globalThis.__tl.calls.luna);
  await page.evaluate(() => globalThis.__tl.show(0));
  await sleep(400);
  const first = await readable(1_000);
  await page.evaluate(() => globalThis.__tl.show(25));
  await sleep(2500);
  const far = await page.evaluate(() => { const s = globalThis.__tl; const f = s.all()[25]; return { ...s.state(f), img: undefined, calls: s.calls.luna }; });
  const log = await report();
  check('الرصيد ينفد في منتصف الفصل: ما وصل يبقى، والسبب يُقال، ولا نداء بعده', first && said.some((t) => t.includes('رصيد')) && far.retry && far.calls === before && clean(log), { said, first, far, ...log });
});

await scene('hot', async () => {
  await open({ count: 30, bubbles: 4 });
  await page.evaluate(() => { globalThis.__tl.net.thermal = 3; });
  const stops = await page.evaluate(() => globalThis.__tl.readThrough(1500, 0, 10));
  const quick = await page.evaluate(() => globalThis.__tl.calls.quick);
  const log = await report();
  check('جوال ساخن: قراءتك لا تتوقف، والبعيد لا يُعمل', stops.slice(1).every((s) => !s.stallMs) && quick <= 31 && clean(log), { stalls: stops.filter((s) => s.stallMs), quick, ...log });
});

await scene('left', async () => {
  await open({ count: 8, bubbles: 7, drops: true });
  // بلا أي لمسة: كل كلام كشفه الجهاز عربي على الصفحة التي تقف عليها
  const alone = await page.evaluate(reviewedAlone);
  await shot('left-before');
  // السابعة لم يرها الجهاز: ضغطة مطوّلة عليها
  const at = await page.evaluate(unseenBubble);
  const quickBefore = await page.evaluate(() => globalThis.__tl.calls.quick);
  const finger = (type) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ ...at, id: 1 }] });
  const held = async (ms, name) => { await page.evaluate(watchMark); await finger('touchStart'); await sleep(ms - 250); if (name) await shot(name); await sleep(name ? 50 : 250); await finger('touchEnd'); return page.evaluate(markSeen); };
  const passing = await held(600);
  const short = await held(1200);
  // لا نص تحت الإصبع: لا تحديد ولا نداء
  const spot = at.x; at.x = spot + 160 * 0.45; at.y -= 60;
  const empty = await held(1600);
  at.x = spot; at.y += 60;
  const long = await held(1700, 'left-mark');
  await shot('left-after');
  const chrome = await page.evaluate(() => Boolean(globalThis.__tl.reader.root.querySelector('.rd-top')?.getBoundingClientRect().bottom > 20));
  const toast = await page.evaluate(() => document.querySelector('#rdToast')?.classList.contains('show') ?? false);
  const redrawn = await page.evaluate(() => globalThis.__tl.until((s) => { const x = s.state(s.all()[0]); return x.final && !x.ids.length && s.calls.drawn[0] === 7; }, 12_000));
  const end = await page.evaluate(() => ({ quick: globalThis.__tl.calls.quick, analyze: globalThis.__tl.calls.analyze }));
  // فوق الصورة النهائية: الجديد وحده بين رسمين، ولا إطار ضاع فيه عربي
  const log = { ...await report(), twice: [] };
  // السجل الصامت: لكل ما أُصلح سبب ومقصوصة، ونصه للتقرير
  const kept = await page.evaluate(async () => { const { readLeft, leftReport } = await import('/lib/translate-review.js'); const list = (await readLeft()).filter((e) => e.pageIndex === 0); return { review: list.filter((e) => e.outcome === 'review').length, touch: list.filter((e) => e.outcome === 'touch').length, left: list.filter((e) => e.outcome === 'left').length, crops: list.filter((e) => /^data:image/.test(e.crop ?? '')).length, bytes: JSON.stringify(list).length, text: leftReport(list) }; });
  const nothing = (x) => !x.asked && !x.left;
  check('الصورة لا تنتظر المراجعة، وما سقط لخمسة أسباب يصير عربيًا بلا لمسة', alone.arabic && alone.drawnFirst < 6 && kept.review === 5 && !kept.left && kept.crops === 6, { alone, kept });
  check('الضغطة: 0.6 ث لا شيء، 1.2 ث تحديد يختفي، 1.7 ث ترجمة، وعلى الرسم لا شيء', !passing.seen && nothing(passing) && short.seen && short.tight && nothing(short) && !empty.seen && nothing(empty) && long.seen && long.arabic && !long.left && long.asked === 1 && !toast && !chrome && kept.touch === 1, { passing, short, empty, long, toast, chrome });
  check('وتُرسم الصورة كاملة بعدها بلا كشف ثانٍ ولا وميض', redrawn && end.quick === quickBefore && !end.analyze && clean(log), { redrawn, ...end, ...log });
});

if (rig.errors.length) check('بلا أخطاء في الصفحة', false, rig.errors.slice(0, 5));
await rig.close();
process.exit(bad ? 1 : 0);
