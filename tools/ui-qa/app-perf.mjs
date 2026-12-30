// خط الأساس المقيس للتطبيق الكامل (app-rig.mjs): الإقلاع، والبحث، وفتح عمل، وفتح القارئ، وتبديل الأقسام، والتمرير، والمهام
// الطويلة، والذاكرة بعد دورات فتح وإغلاق، والطلبات في كل رحلة وفي الخمول. حساب محلي ومصدران بديلان؛ الأرقام للمقارنة
// بين نسختين على الجهاز نفسه، لا زمن جوال حقيقي.
//   RATE=4 (إبطاء المعالج) · N=5 (تكرار كل قياس) · CYCLES=50 · IDLE_MS=60000 · node tools/ui-qa/app-perf.mjs [boot,actions,scroll,memory,idle]
import { launchApp, sleep } from './app-rig.mjs';

const which = new Set((process.argv[2] ?? 'boot,actions,scroll,memory,idle').split(','));
const RATE = Number(process.env.RATE ?? 1), N = Number(process.env.N ?? 5), CYCLES = Number(process.env.CYCLES ?? 50), IDLE_MS = Number(process.env.IDLE_MS ?? 60000);
const median = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : null; };
const out = { rate: RATE, n: N };

/** وقت أول ظهور لكل علامة منذ بدء التنقل، يُقاس في الصفحة إطارًا بإطار (قبل أول سطر من التطبيق). */
const MARKS = () => {
  const seen = (n) => { if (!n) return false; const r = n.getBoundingClientRect(); return r.width > 2 && r.height > 2 && getComputedStyle(n).visibility === 'visible'; };
  window.__marks = {};
  const checks = {
    home: () => seen(document.querySelector('#home.active')),
    cover: () => [...document.querySelectorAll('#home.active img')].some((i) => i.complete && i.naturalWidth > 0 && i.getBoundingClientRect().width > 80 && Number(getComputedStyle(i).opacity) > 0.5),
    latest: () => [...document.querySelectorAll('#home.active .section, #home.active section, #home.active h2')].some((n) => /^آخر التحديثات/.test(n.textContent.trim()) && n.getBoundingClientRect().height > 0),
  };
  const tick = () => { for (const [k, f] of Object.entries(checks)) if (!(k in window.__marks)) { try { if (f()) window.__marks[k] = Math.round(performance.now()); } catch { /* لا جسم بعد */ } } if (Object.keys(window.__marks).length < 3 && performance.now() < 15000) requestAnimationFrame(tick); };
  requestAnimationFrame(tick);
};
const longs = (p, from = 0) => p.evaluate((from) => { const l = window.__long.filter(([s]) => s >= from).map(([, d]) => d); return { count: l.length, total: l.reduce((a, b) => a + b, 0), max: Math.max(0, ...l) }; }, from);

const h = await launchApp({ rate: 1 }); const p = h.page;
await h.context.addInitScript(MARKS);
await p.goto(h.origin);
await p.waitForSelector('.vwel__card--secondary'); await sleep(2600);
await p.click('.vwel__card--secondary');
await p.waitForSelector('.vacct__input'); await sleep(400); await p.locator('.vacct__input:visible').first().fill('مجرّب'); await p.click('.vacct__create'); await p.click('.vchoose.is-live .vchoose__skip', { timeout: 20000 });
await p.waitForFunction(() => Boolean(document.querySelector('#home.active')), null, { timeout: 15000 }); await sleep(8000); // المحرك يحفظ آخر التحديثات محليًا
const setRate = (rate) => h.cdp.send('Emulation.setCPUThrottlingRate', { rate });
const goHome = async () => { for (let i = 0; i < 4 && !(await p.evaluate(() => Boolean(document.querySelector('#home.active')))); i += 1) { await p.evaluate(() => window.__app.emit('backButton', { canGoBack: false })); await sleep(700); } };

if (which.has('boot')) {
  await setRate(RATE);
  for (const kind of ['cold', 'warm']) {
    const rows = [];
    for (let i = 0; i < N; i += 1) {
      if (kind === 'cold') await h.cdp.send('Network.clearBrowserCache');
      const r0 = h.log.requests.length;
      await p.goto(h.origin + '/'); await p.waitForFunction(() => Object.keys(window.__marks).length >= 3, null, { timeout: 20000 }).catch(() => {});
      await sleep(2500);
      const m = await p.evaluate(() => ({ ...window.__marks, fcp: Math.round(performance.getEntriesByName('first-contentful-paint')[0]?.startTime ?? 0), files: performance.getEntriesByType('resource').filter((e) => e.name.startsWith(location.origin)).length, latestAsk: Math.round(window.__native.calls.find((c) => c.name === 'latest')?.at ?? -1) }));
      rows.push({ ...m, long: await longs(p), external: h.log.requests.length - r0 });
    }
    const pick = (k) => median(rows.map((r) => r[k] ?? 99999));
    out[`boot_${kind}`] = { fcp: pick('fcp'), home: pick('home'), cover: pick('cover'), latest: pick('latest'), latestAsk: pick('latestAsk'), files: pick('files'), external: pick('external'), longTotal: median(rows.map((r) => r.long.total)), longMax: median(rows.map((r) => r.long.max)) };
    console.log(kind, JSON.stringify(out[`boot_${kind}`]));
  }
}
await setRate(RATE);

/** زمن من الفعل حتى يصدق الشرط، يُقاس داخل الصفحة، مع المهام الطويلة بعده. */
const timed = async (act, done, settle = 900) => {
  const t0 = await p.evaluate(() => performance.now()); const r0 = h.log.requests.length; const n0 = await p.evaluate(() => window.__native.calls.length);
  const t = p.evaluate(([src, t0]) => new Promise((res) => { const f = eval(src); const tick = () => { let ok = false; try { ok = f(); } catch { /* */ } if (ok) return res(Math.round(performance.now() - t0)); if (performance.now() - t0 > 15000) return res(null); requestAnimationFrame(tick); }; tick(); }), [`(${done})`, t0]);
  await act(); const ms = await t; await sleep(settle);
  return { ms, long: await longs(p, t0), external: h.log.requests.length - r0, native: (await p.evaluate(() => window.__native.calls.length)) - n0 };
};
const sum = (rows) => ({ ms: median(rows.map((r) => r.ms ?? 99999)), longMax: median(rows.map((r) => r.long.max)), longTotal: median(rows.map((r) => r.long.total)), external: median(rows.map((r) => r.external)), native: median(rows.map((r) => r.native)) });
const showSearch = async () => { await p.evaluate(() => document.querySelector('#bottomNav [data-arg="search"]').click()); await sleep(700); await p.evaluate(() => document.querySelector('#worldSearch .dw-worlds [data-v=manga]').click()); };
const openSearch = async (q) => { await showSearch(); await p.fill('.dw-input', q); };
const openWork = () => p.evaluate(() => [...document.querySelectorAll('.dw-results button')].find((b) => /Work \d/.test(b.textContent)).click());
const DETAIL = `() => document.querySelector('#detail.active') && (document.querySelector('#chapterPanel')?.textContent.match(/الفصل/g)?.length ?? 0) > 5`;
const READER = `() => [...document.querySelectorAll('#rdScroll img')].some((i) => i.complete && i.naturalWidth > 0 && i.getBoundingClientRect().height > 100)`;

if (which.has('actions')) {
  const search = [], work = [], reader = [], sections = [];
  for (let i = 0; i < N; i += 1) {
    await goHome();
    await showSearch();
    search.push(await timed(() => p.fill('.dw-input', `Work ${11 + i}`), `() => /Work ${11 + i}/.test(document.querySelector('#search.active .dw-results')?.textContent ?? '')`));
    work.push(await timed(openWork, DETAIL, 1500));
    reader.push(await timed(() => p.evaluate(() => document.querySelector('#readCta').click()), READER, 1500));
    await goHome();
    for (const s of ['anime', 'cinema', 'manga']) {
      await p.evaluate(() => document.getElementById('sectionSwitch').click()); await sleep(500);
      sections.push(await timed(() => p.evaluate((s) => document.querySelector(`#secOpt-${s}`).click(), s), `() => document.querySelector('.v35').dataset.section === '${s}' && [...document.querySelectorAll('#${s}Home img')].some((i) => i.complete && i.naturalWidth && i.getBoundingClientRect().top < innerHeight && i.getBoundingClientRect().width > 60)`, 900));
    }
  }
  Object.assign(out, { search: sum(search), openWork: sum(work), openReader: sum(reader), section: sum(sections) });
  for (const k of ['search', 'openWork', 'openReader', 'section']) console.log(k, JSON.stringify(out[k]));
}

if (which.has('scroll')) {
  for (const s of ['manga', 'anime', 'cinema']) {
    await goHome(); await p.evaluate(() => document.getElementById('sectionSwitch').click()); await sleep(500); await p.evaluate((s) => document.querySelector(`#secOpt-${s}`).click(), s); await sleep(2500);
    const t0 = await p.evaluate(() => performance.now());
    await p.evaluate(() => { window.__f = []; let l = performance.now(); window.__fon = true; const t = (n) => { window.__f.push(n - l); l = n; if (window.__fon) requestAnimationFrame(t); }; requestAnimationFrame(t); });
    for (const dir of [-1, 1]) for (let k = 0; k < 4; k += 1) await h.cdp.send('Input.synthesizeScrollGesture', { x: 195, y: 500, yDistance: dir * 700, speed: 2400, gestureSourceType: 'touch' }).catch(() => {});
    const f = await p.evaluate(() => { window.__fon = false; const s = window.__f.slice(1).sort((a, b) => a - b); return { frames: s.length, p95: Math.round(s[Math.floor(s.length * 0.95)]), max: Math.round(s.at(-1)), over50: s.filter((x) => x > 50).length }; });
    out[`scroll_${s}`] = { ...f, long: (await longs(p, t0)).total }; console.log('scroll', s, JSON.stringify(out[`scroll_${s}`]));
  }
}

if (which.has('memory')) {
  await setRate(1); await goHome();
  const point = async () => ({ heap: +(await h.heap()).toFixed(1), ...(await h.counters()) });
  const cycle = async (n) => { await openSearch(`Work ${1 + (n % 8)}`); await sleep(650); await openWork(); await p.waitForFunction(`(${DETAIL})()`, null, { timeout: 8000 }).catch(() => {}); await p.evaluate(() => document.querySelector('#readCta')?.click()); await p.waitForFunction(`(${READER})()`, null, { timeout: 8000 }).catch(() => {}); await sleep(120); await goHome(); };
  for (let i = 0; i < 8; i += 1) await cycle(i); // تسخين: كل عمل من الثمانية فُتح مرة، فالمخازن المقصودة امتلأت
  await sleep(1500); const a = await point();
  for (let i = 0; i < CYCLES; i += 1) await cycle(i);
  await sleep(1500); const b = await point();
  out.memory = { cycles: CYCLES, before: a, after: b }; console.log('memory', JSON.stringify(out.memory));
}

if (which.has('idle')) {
  await goHome(); await sleep(3000);
  const r0 = h.log.requests.length; const n0 = await p.evaluate(() => window.__native.calls.length); const t0 = await p.evaluate(() => performance.now());
  const m = async () => Object.fromEntries((await h.cdp.send('Performance.getMetrics')).metrics.map((x) => [x.name, x.value])); await h.cdp.send('Performance.enable');
  const a = await m(); await sleep(IDLE_MS); const b = await m();
  out.idle = { ms: IDLE_MS, external: h.log.requests.length - r0, native: (await p.evaluate(() => window.__native.calls.length)) - n0, scriptMs: Math.round((b.ScriptDuration - a.ScriptDuration) * 1000), taskMs: Math.round((b.TaskDuration - a.TaskDuration) * 1000), layouts: b.LayoutCount - a.LayoutCount, long: (await longs(p, t0)).count }; console.log('idle', JSON.stringify(out.idle));
}
out.errors = h.log.errors;
console.log(JSON.stringify(out));
await h.close();
