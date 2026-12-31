/**
 * من يحبس خيط الواجهة؟ (تشخيص، ليس بوابة). مقطع المالك من جواله (31 ديسمبر 2026): فتح عملًا من «كل الأعمال» والمصادر ما زالت ترد، فمات
 * كود التطبيق 14 ثانية: السهم 20 ضغطة ورجوع الحافة بلا رد، والتمرير وحده يعمل. هنا الخطوات نفسها على WebView الحقيقي وبالإضافات الحقيقية من
 * مستودعها: كل وقفة بزمنها، والدوال التي أخذت الوقت (Profiler)، وصفحات المتصفح المخفية المفتوحة لحظتها.
 *
 * التشغيل: workflow «APK journeys» يدويًا مع `only` = ‏@live، أو ‏@live:<حزم مفصولة بفاصلة>.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { boot as mountShell } from '../ui-qa/rig.mjs';
import { appPage } from './webview.mjs';

const { _android: android } = await import(process.env.VANTARA_PLAYWRIGHT_MODULE || 'playwright');
const PKG = 'com.vantara.app.debug', OUT = process.env.APK_JOURNEYS_OUT || 'apk-journeys-evidence';
mkdirSync(OUT, { recursive: true });
const K = 'eu.kanade.tachiyomi.extension.';
const asked = (process.env.JOURNEYS ?? '').split(':')[1];
const PKGS = asked ? asked.split(',').map((p) => (p.startsWith(K) ? p : K + p)) : ['ar.mangaswat', 'ar.mangacloud', 'ar.teamx', 'ar.azora', 'ar.dilar', 'ar.mangalek', 'ar.manga3asq', 'ar.mangatime', 'ar.hijala', 'ar.ariatoon', 'ar.mangatales', 'ar.procomic', 'ar.areamanga', 'ar.hizomanga', 'all.mangadex', 'all.mangafire', 'en.comix', 'en.asurascans'].map((p) => K + p);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const [device] = await android.devices();
if (process.env.APK) await device.installApk(process.env.APK);
await device.shell(`pm clear ${PKG}`);
const launch = async () => {
  await device.shell(`am force-stop ${PKG}`);
  await device.shell(`am start -W -n ${PKG}/com.vantara.app.MainActivity`);
  const page = await appPage(device, PKG, 60_000);
  await page.waitForFunction(() => document.readyState === 'complete' && Boolean(globalThis.Capacitor?.Plugins?.ExtensionEngine), null, { timeout: 45_000 });
  return page;
};

let page = await launch();
// نطاق الحساب يثبت بعد أول شاشة: طلب قبلها يُلغى («Account scope changed»)
const settled = async () => { await page.waitForFunction(() => document.querySelector('#root')?.firstElementChild && !document.querySelector('#root > .gate--boot'), null, { timeout: 60_000 }); await wait(4_000); };
await settled();
// جهاز استُعمل أسابيع: أربعة آلاف عمل تعلّم الجهاز أسماءها
await page.evaluate(() => {
  const A = ['eternal', 'regressing', 'knight', 'villain', 'family', 'alone', 'captain', 'battlefield', 'lord', 'money', 'legacy', 'pain'], B = ['sword', 'tower', 'mage', 'academy', 'hunter', 'emperor', 'healer', 'duke', 'reader', 'blade'], C = ['returns', 'rises', 'awakens', 'falls', 'regression', 'chronicle', 'saga', 'story'];
  const name = (i) => `${A[i % 12]} ${B[(i * 7 + 3) % 10]} ${C[(i * 5 + 1) % 8]} ${i % 7 ? `of ${A[(i * 11 + 5) % 12]} ` : ''}${i.toString(36)}`, N = 4000;
  const put = (k, make) => localStorage.setItem(k, JSON.stringify(Object.fromEntries(Array.from({ length: N }, (_, i) => make(i)))));
  put('vantara.manga.aliases.v1', (i) => [name(i), [`${name(i)} romaji`, `اسم العمل ${i}`]]);
  put('vantara.manga.officialIds.v1', (i) => [name(i), 300000 + i]);
  localStorage.setItem('vantara.manga.refAliases.v1', JSON.stringify(Object.fromEntries(Array.from({ length: 1200 }, (_, i) => [`ext:${name(i)}`, [`ext:${name(i)} alt`]]))));
});
page = await launch();
await settled();
const added = await page.evaluate(async (pkgs) => {
  const { KEIYOUSHI } = await import('/lib/extension-engine.js'), plugin = globalThis.Capacitor.Plugins.ExtensionEngine, out = {};
  for (let i = 0; ; i += 1) { try { await plugin.addRepo({ url: KEIYOUSHI.url, fingerprint: KEIYOUSHI.fingerprint }); break; } catch (e) { if (i === 4) throw e; await new Promise((r) => setTimeout(r, 3000)); } }
  for (const pkg of pkgs) { const t = performance.now(); out[pkg.replace('eu.kanade.tachiyomi.extension.', '')] = await Promise.race([plugin.installExtension({ repo: KEIYOUSHI.url, pkg }).then(() => `${Math.round(performance.now() - t)}ms`, (e) => String(e?.message ?? e).slice(0, 80)), new Promise((r) => setTimeout(r, 40_000, 'مهلة'))]); }
  return out;
}, PKGS);
console.log('الإضافات:', JSON.stringify(added));

const sh = async (c) => (await device.shell(c)).toString().trim();
console.log('المتصفح:', await sh('dumpsys webviewupdate | grep -m1 "Current WebView"'), '| عزل الملفات:', await page.evaluate(() => navigator.userAgent.match(/Chrome\/[\d.]+/)?.[0]));
/** عمليات الرسم التابعة للتطبيق: أكثر من واحدة = الصفحات المخفية على خيط غير خيط الواجهة. */
const renderers = async () => (await sh(`ps -A -o PID,NAME | grep -iE 'sandboxed_process|webview_zygote:|:sandboxed' | grep -v grep`)).split('\n').filter(Boolean);
/** يفتح القائمة ثم عملًا منها بعد ثلاث ثوانٍ، ويسجل. */
async function round(name) {
  page = await launch();
  await mountShell(page, { section: 'manga' });
  await wait(6_000);
  const pid = (await device.shell(`pidof ${PKG}`)).toString().trim().split(/\s+/)[0];
  execFileSync('adb', ['forward', 'tcp:9444', `localabstract:webview_devtools_remote_${pid}`]);
  const hidden = new Map(), t0 = Date.now(); let polling = true, most = [];
  const poll = (async () => { while (polling) { try { for (const t of await (await fetch('http://127.0.0.1:9444/json', { signal: AbortSignal.timeout(2_000) })).json()) if (!/^https:\/\/localhost/.test(t.url)) { const k = `${t.type} ${t.url.slice(0, 90)}`, s = hidden.get(k) ?? [Date.now() - t0, 0]; s[1] = Date.now() - t0; hidden.set(k, s); } } catch { /* خيط مشغول */ } const now = await renderers().catch(() => []); if (now.length > most.length) most = now; await wait(400); } })();
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 4000 });
  await page.evaluate(() => {
    const w = (globalThis.__freeze = { t0: performance.now(), gaps: [], frames: [] }); let last = performance.now();
    w.timer = setInterval(() => { const now = performance.now(); if (now - last > 160) w.gaps.push([Math.round(last - w.t0), Math.round(now - last - 40)]); last = now; }, 40);
    try { new PerformanceObserver((l) => { for (const e of l.getEntries()) if (e.duration > 120) w.frames.push({ at: Math.round(e.startTime - w.t0), ms: Math.round(e.duration), scripts: (e.scripts ?? []).map((s) => `${Math.round(s.duration)}ms ${s.invoker} ${s.sourceFunctionName}@${String(s.sourceURL).split('/').slice(-2).join('/')}:${s.sourceCharPosition}${s.forcedStyleAndLayoutDuration > 20 ? ` تخطيط ${Math.round(s.forcedStyleAndLayoutDuration)}` : ''}`).slice(0, 4) }); }).observe({ type: 'long-animation-frame', buffered: false }); } catch { w.noLoaf = true; }
  });
  await cdp.send('Profiler.start');
  await page.evaluate(() => { const b = document.querySelector('[data-act="openCollection"][data-arg="catalogue"]'); if (!b) throw new Error('لا زر لكل الأعمال'); b.click(); });
  const until = Date.now() + 25_000;
  while (Date.now() < until && !(await page.evaluate(() => [...document.querySelectorAll('#collectionGrid .work-card')].filter((c) => c._work).length))) await wait(300);
  await wait(2_500);
  const opened = await page.evaluate(() => { const c = [...document.querySelectorAll('#collectionGrid .work-card')].filter((x) => x._work); const at = Math.round(performance.now() - globalThis.__freeze.t0); (c[4] ?? c[0])?.click(); return { at, cards: c.length, title: c[4]?.textContent.trim().slice(0, 40) }; });
  await wait(3_500);
  const tap = Date.now(); await page.evaluate(() => 1); const answered = Date.now() - tap;
  await wait(18_000);
  const seen = await page.evaluate(() => { clearInterval(globalThis.__freeze.timer); const w = globalThis.__freeze; return { gaps: w.gaps, frames: w.frames, cards: document.querySelectorAll('#collectionGrid .work-card').length, page: document.querySelector('.page.active')?.id }; });
  const { profile } = await cdp.send('Profiler.stop'); polling = false; await poll;
  writeFileSync(join(OUT, `${name}.cpuprofile`), JSON.stringify(profile));
  await device.screenshot({ path: join(OUT, `${name}.png`) }).catch(() => {});
  console.log(`\n══ ${name} ══ فُتح العمل عند ${opened.at}ms (${opened.cards} بطاقة، «${opened.title}»)، والسهم رُدّ عليه بعد ${answered}ms، والقائمة صارت ${seen.cards}`);
  console.log(`وقفات: ${seen.gaps.length}، مجموعها ${seen.gaps.reduce((s, g) => s + g[1], 0)}ms، أطولها ${Math.max(0, ...seen.gaps.map((g) => g[1]))}ms`);
  console.log(seen.gaps.map(([a, d]) => `${(a / 1000).toFixed(1)}s:${d}`).join(' '));
  for (const f of [...seen.frames].sort((a, b) => b.ms - a.ms).slice(0, 14)) console.log(`  إطار ${(f.at / 1000).toFixed(1)}s ${f.ms}ms ← ${f.scripts.join(' | ') || 'بلا كود من صفحتنا'}`);
  console.log(`عمليات الرسم: ${most.length} ← ${most.join(' ؛ ')}`);
  console.log('الدوال (المجموع):'); for (const line of heaviest(profile)) console.log(`  ${line}`);
  console.log('صفحات مخفية:'); for (const [k, [a, b]] of hidden) console.log(`  ${(a / 1000).toFixed(1)}–${(b / 1000).toFixed(1)}s ${k}`);
}
function heaviest(p, n = 26) {
  const by = new Map(p.nodes.map((x) => [x.id, x])), up = new Map(); for (const x of p.nodes) for (const c of x.children ?? []) up.set(c, x.id);
  const all = new Map(), nm = (x) => `${x.callFrame.functionName || '(بلا اسم)'} ${x.callFrame.url.split('/').slice(-2).join('/')}:${x.callFrame.lineNumber + 1}`;
  p.samples.forEach((id, i) => { const ms = (p.timeDeltas[i] ?? 0) / 1000; if (/^\((idle|program|root)\)/.test(by.get(id).callFrame.functionName)) return; const seen = new Set(); for (let c = id; c != null; c = up.get(c)) { const k = nm(by.get(c)).slice(0, 90); if (!seen.has(k)) { seen.add(k); all.set(k, (all.get(k) ?? 0) + ms); } } });
  return [...all].sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, ms]) => `${Math.round(ms)}ms ${k}`);
}
await round('live-1');
await round('live-2');
await device.close();
