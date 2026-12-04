/**
 * رحلات APK على محاكي أندرويد (قاعدة المالك، 4 ديسمبر 2026): نسخة Debug الحقيقية داخل Android WebView الحقيقي، وكل
 * رحلة تقيس ما يراه المستخدم: ظاهر على الشاشة (حجم وشفافية ولا شيء فوقه) وفي وقته. كل تغيير في سلوك APK يضيف
 * رحلته هنا في الدفعة نفسها (AGENTS.md).
 *
 *   VANTARA_PLAYWRIGHT_MODULE=…/playwright/index.mjs APK=…/app-debug.apk node tools/apk-journeys/run.mjs
 *
 * يكتب الأدلة (لقطات، أزمنة، أخطاء) في APK_JOURNEYS_OUT ويخرج برمز غير صفري عند أي فشل.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { dockSelectorProof, dockCompactProof } from '../repository-compat/section-motion-proof.mjs';

const PKG = 'com.vantara.app.debug';
const OUT = process.env.APK_JOURNEYS_OUT || 'apk-journeys-evidence';
const { _android: android } = await import(process.env.VANTARA_PLAYWRIGHT_MODULE || 'playwright');
mkdirSync(OUT, { recursive: true });

/** يُحقن في الصفحة: هل العنصر ظاهر فعلًا للمستخدم؟ (حجم، شفافية مركّبة، داخل الشاشة، لا شيء يغطي مركزه) */
const VISIBLE_FN = `(node) => {
  if (!node || !node.isConnected) return false;
  const r = node.getBoundingClientRect();
  if (r.width < 4 || r.height < 4 || r.bottom <= 0 || r.top >= innerHeight || r.right <= 0 || r.left >= innerWidth) return false;
  for (let n = node; n && n.nodeType === 1; n = n.parentElement) {
    const s = getComputedStyle(n);
    if (s.visibility === 'hidden' || s.display === 'none' || Number(s.opacity) < 0.05) return false;
  }
  const x = Math.min(Math.max(r.left + r.width / 2, 0), innerWidth - 1);
  const y = Math.min(Math.max(r.top + r.height / 2, 0), innerHeight - 1);
  const top = document.elementFromPoint(x, y);
  return Boolean(top && (top === node || node.contains(top) || top.contains(node)));
}`;

/**
 * أغلفة البطاقات الظاهرة في الشاشة: لكل صورة متى صارت مرسومة وظاهرة. يرجع الأزمنة (من بدء القياس) لكل غلاف ظهر،
 * وعدد البطاقات التي بقيت بلا غلاف حتى انتهاء المهلة.
 */
export async function measureCovers(page, { selector = 'img', timeoutMs = 20_000 } = {}) {
  return page.evaluate(async ({ selector, timeoutMs, visibleSrc }) => {
    const visible = eval(visibleSrc);
    const start = performance.now();
    const seen = new Map();
    const ready = (img) => img.complete && img.naturalWidth > 0 && visible(img);
    while (performance.now() - start < timeoutMs) {
      for (const img of document.querySelectorAll(selector)) {
        if (!seen.has(img) && ready(img)) seen.set(img, Math.round(performance.now() - start));
      }
      await new Promise((r) => setTimeout(r, 100));
    }
    const slots = [...document.querySelectorAll(selector)].filter((img) => visible(img.parentElement ?? img));
    return { shown: [...seen.values()].sort((a, b) => a - b), pending: slots.filter((img) => !seen.has(img)).length };
  }, { selector, timeoutMs, visibleSrc: VISIBLE_FN });
}

const results = [];
async function journey(name, run) {
  const started = Date.now();
  try {
    const detail = await run();
    results.push({ name, ok: true, ms: Date.now() - started, ...detail });
    console.log(`✓ ${name} (${Date.now() - started}ms)`);
  } catch (error) {
    results.push({ name, ok: false, ms: Date.now() - started, error: String(error?.message ?? error) });
    console.log(`✗ ${name}: ${error?.message ?? error}`);
  }
}

const [device] = await android.devices();
if (!device) throw new Error('لا محاكي متصل');
if (process.env.APK) await device.installApk(process.env.APK);
await device.shell(`pm clear ${PKG}`);

await journey('تثبيت جديد: شاشة الترحيب تظهر للمستخدم بلا أخطاء، والتطبيق بلا خادم مدمج', async () => {
  const launchedAt = Date.now();
  await device.shell(`am start -W -n ${PKG}/com.vantara.app.MainActivity`);
  const webView = await device.webView({ pkg: PKG }, { timeout: 60_000 });
  const page = await webView.page();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e?.message ?? e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.waitForFunction(`(${VISIBLE_FN})(document.querySelector('.vwel__eyebrow'))`, null, { timeout: 45_000 });
  const visibleMs = Date.now() - launchedAt;
  const endpoint = await page.evaluate(() => JSON.parse(localStorage.getItem('vantara.endpoints') ?? '{}').sync ?? '');
  await page.screenshot({ path: join(OUT, 'welcome.png') });
  if (endpoint) throw new Error(`تثبيت جديد يحمل عنوان خادم: ${endpoint}`);
  // أخطاء الشبكة الخارجية (مصادر) ليست عطل التطبيق؛ أخطاء JavaScript هي
  const jsErrors = errors.filter((e) => !/net::|Failed to load resource|ERR_/.test(e));
  if (jsErrors.length) throw new Error(`أخطاء JavaScript: ${jsErrors.slice(0, 3).join(' | ')}`);
  return { visibleMs };
});

await journey('مفتاح التشغيل الموحّد: كل مفتاح بشكل «تفعيل الإضافة» داخل WebView الحقيقي', async () => {
  const webView = await device.webView({ pkg: PKG }, { timeout: 30_000 });
  const page = await webView.page();
  const look = await page.evaluate(() => {
    const host = document.createElement('div'); host.className = 'v35'; document.body.append(host);
    const make = (checked) => { const i = document.createElement('input'); i.type = 'checkbox'; i.className = 'switch-input'; i.checked = checked; host.append(i); return i; };
    const on = make(true), off = make(false);
    const read = (i) => { const s = getComputedStyle(i), k = getComputedStyle(i, '::after'); return { w: i.offsetWidth, h: i.offsetHeight, bg: s.backgroundColor, knob: k.left }; };
    const out = { on: read(on), off: read(off) };
    host.remove();
    return out;
  });
  if (look.on.w !== 52 || look.on.h !== 32) throw new Error(`مقاس المفتاح ${look.on.w}×${look.on.h} لا 52×32`);
  if (look.on.knob !== '3px' || look.off.knob !== '23px') throw new Error(`موضع المقبض: مفعّل ${look.on.knob}، متوقف ${look.off.knob}`);
  if (look.on.bg === look.off.bg) throw new Error('المفعّل والمتوقف بلون واحد');
  return look;
});

await journey('محدد الأقسام: أنمي إلى مانجا بلا اختفاء خاطف أو رجوع لموضع خاطئ', async () => {
  const webView = await device.webView({ pkg: PKG }, { timeout: 30_000 });
  const page = await webView.page();
  await page.evaluate(async () => {
    const local = { user:null, rows:()=>[], row:()=>null, onChange:()=>()=>{}, enqueue:()=>{},
      translation:async()=>({status:200,body:{rows:[]}}), latestSnapshots:async()=>({sources:[]}),
      presence:async()=>[], stats:async()=>({}), insights:async()=>({}), topWorks:async()=>[],
      pendingDevices:async()=>[], privacyCapability:async()=>({}), authorizationHeader:null };
    const { mountV35 } = await import('/v35/shell.js');
    mountV35({ sync: local, mount: (node) => document.body.replaceChildren(node), go: async()=>{},
      friends:()=>[], presence:async()=>[], version:'journey-local', switchAccount:()=>{}, openReader:()=>{} }, { page:'home' });
  });
  await page.waitForSelector('#home.active');
  // Runner disables system transitions for boot; this journey must exercise app animations.
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  const proof = await dockSelectorProof(expr => page.evaluate(expr));
  await page.screenshot({ path: join(OUT, 'dock-after-section-switch.png') });
  const compact = await dockCompactProof(expr => page.evaluate(expr));
  return { ...proof, compact };
});

writeFileSync(join(OUT, 'results.json'), JSON.stringify(results, null, 2));
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} رحلة نجحت`);
process.exit(failed.length ? 1 : 0);
