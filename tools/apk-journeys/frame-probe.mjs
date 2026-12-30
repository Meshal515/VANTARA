/**
 * مجسّ أول الإطارات بعد الإقلاع (تشخيص، ليس بوابة): مسرح «رجوع بعد غياب» نفسه مرات، وفي كل مرة نوع رسم واحد معطّل. الفرق في زمن
 * ظهور البطاقة وأطول إطار يقول ما الذي يثقل الإطار، ومكدّس خيط أندرويد الرئيسي (MainThreadWatch) يقول ما الذي كان ينتظره.
 * التشغيل: workflow «APK journeys» يدويًا مع `probe`.
 */
import { appPage } from './webview.mjs';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { VISIBLE_FN } from './visible.mjs';
import { endReturn, returnAfterAbsence } from './latest-stage.mjs';

const { _android: android } = await import(process.env.VANTARA_PLAYWRIGHT_MODULE || 'playwright');
const PKG = 'com.vantara.app.debug';
const OUT = process.env.APK_JOURNEYS_OUT || 'apk-journeys-evidence';
mkdirSync(OUT, { recursive: true });
const off = (rule) => `*, *::before, *::after { ${rule} }`;
const VARIANTS = [
  ['كما هو', ''],
  ['كما هو (ثانية)', ''],
  ['بلا backdrop-filter', off('backdrop-filter: none !important; -webkit-backdrop-filter: none !important;')],
  ['بلا filter', off('filter: none !important;')],
  ['بلا ظلال', off('box-shadow: none !important; text-shadow: none !important;')],
  ['بلا قناع ومزج', off('mask: none !important; -webkit-mask: none !important; mix-blend-mode: normal !important;')],
  ['بلا حركة', off('animation: none !important; transition: none !important; will-change: auto !important;')],
  ['بلا شيء منها', off('backdrop-filter: none !important; filter: none !important; box-shadow: none !important; mask: none !important; mix-blend-mode: normal !important; animation: none !important; transition: none !important; will-change: auto !important;')],
  ['كما هو (أخيرة)', ''],
];

const [device] = await android.devices();
if (process.env.APK) await device.installApk(process.env.APK);
await device.shell(`pm clear ${PKG}`);
const launch = async () => {
  await device.shell(`am force-stop ${PKG}`);
  await device.shell(`am start -W -n ${PKG}/com.vantara.app.MainActivity`);
  const page = await appPage(device, PKG, 60_000);
  await page.waitForFunction(() => document.readyState === 'complete' && Boolean(globalThis.Capacitor?.Plugins?.SystemUi), null, { timeout: 45_000 });
  return page;
};
await (await launch()).evaluate(() => globalThis.Capacitor.Plugins.SystemUi.diagnostics({ visible: true }));

const report = [];
for (const [name, css] of VARIANTS) {
  try {
    const page = await launch();
    await device.shell(`dumpsys gfxinfo ${PKG} reset`);
    const out = await page.evaluate(async ({ css, visibleSrc, stage }) => {
      const style = document.head.appendChild(document.createElement('style'));
      style.textContent = css;
      const began = performance.now(), gaps = [];
      let last = began, on = true;
      const frame = (t) => { if (t - last > 100) gaps.push(`${Math.round(last - began)}+${Math.round(t - last)}`); last = t; if (on) requestAnimationFrame(frame); };
      requestAnimationFrame(frame);
      const result = await (0, eval)(`(${stage})`)({ visibleSrc });
      on = false;
      const { blocks } = await globalThis.Capacitor.Plugins.SystemUi.mainThreadStalls();
      return { ...result, gaps, blocks: blocks.filter((b) => b.agoMs < performance.now() - began && b.ms >= 100) };
    }, { css, visibleSrc: VISIBLE_FN, stage: returnAfterAbsence.toString() });
    await page.evaluate(endReturn);
    const gfx = String(await device.shell(`dumpsys gfxinfo ${PKG}`)).split('\n').filter((l) => /Total frames|Janky frames:|50th|90th|99th|gpu percentile|Pipeline|Number (Missed|Slow|High)/i.test(l)).map((l) => l.trim());
    report.push({ name, ...out, gfx });
    console.log(`■ ${name}: القديم ${out.oldMs} الجديد ${out.newestMs} | فجوات الإطارات ${out.gaps.slice(0, 12).join(' ')}`);
    for (const b of out.blocks.slice(0, 8)) console.log(`    خيط أندرويد ${b.ms}ms ${b.what.slice(0, 90)} | ${b.stack.slice(0, 6).join(' < ')}`);
    console.log(`    ${gfx.join(' | ')}`);
    if (name === 'كما هو') console.log(`    ${out.trace.join('\n    ')}`);
  } catch (error) { console.log(`■ ${name}: ${error?.message ?? error}`); }
}
writeFileSync(join(OUT, 'frame-probe.json'), JSON.stringify(report, null, 1));
await device.close();
process.exit(0);
