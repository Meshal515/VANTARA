// فصل كامل يُترجم أمام القارئ في Chromium: القارئ وخط الترجمة حقيقيان، والجهاز وLuna بديلان بتوقيت يُضبط (المسرح نفسه
// الذي تشغّله رحلة المحاكي: tools/apk-journeys/translate-stage.mjs). يطبع متى ظهر أول عربي ومتى اكتمل النص والفصل،
// وكم وقف قارئ بسرعة طبيعية على صفحة لم تجهز، وفواصل الإطارات أثناء التمرير. أرقام الجهاز وLuna هنا فرضيات لا قياس جوال.
//   VANTARA_PLAYWRIGHT_MODULE=… node tools/ui-qa/translate-chapter.mjs [--count 100] [--stream 0|1] [--cpu 4]
//     [--timing '{"quickMs":600}'] [--read 6000] [--pages dir --regions file.json] [--mode paged] [--shots dir] [--max ms] [--only text|read|scroll]
import { createServer } from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { openTranslatedChapter } from '../apk-journeys/translate-stage.mjs';

const { chromium } = await import(process.env.VANTARA_PLAYWRIGHT_MODULE || 'playwright');
const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i < 0 ? fallback : process.argv[i + 1]; };
const WEB = path.resolve(import.meta.dirname, '../../apps/web');
const TYPES = { '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.woff2': 'font/woff2', '.jpg': 'image/jpeg', '.png': 'image/png', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.ttf': 'font/ttf' };
const PAGES = arg('pages', null);
const index = await readFile(path.join(WEB, 'index.html'), 'utf8');
const head = `${(index.match(/<link rel="stylesheet"[^>]*>/g) ?? []).join('')}<style>${[...index.matchAll(/@font-face\s*\{[^}]*\}/g)].map((m) => m[0]).join('')}</style>`;

export async function openRig({ width = 360, height = 740, cpu = 1, scale = 2 } = {}) {
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x').pathname;
    if (url === '/') return res.writeHead(200, { 'content-type': 'text/html' }).end(`<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">${head}</head><body></body></html>`);
    try {
      const file = url.startsWith('/__pages/') ? path.join(PAGES, path.basename(url)) : path.join(WEB, path.normalize(url));
      let body = await readFile(file);
      // الترجمة في قناة Debug وحدها (capabilities.js)، والقناة تُخبز وقت البناء
      if (url === '/lib/config.js') body = String(body).replace('__VANTARA_CHANNEL__', 'debug');
      res.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream' }).end(body);
    } catch { res.writeHead(404).end(); }
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const browser = await chromium.launch({ args: ['--no-sandbox', '--force-color-profile=srgb'] });
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: scale, isMobile: true, hasTouch: true, locale: 'ar' });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('404')) errors.push(m.text()); });
  const url = `http://127.0.0.1:${server.address().port}/`;
  await page.goto(url);
  if (cpu > 1) await (await context.newCDPSession(page)).send('Emulation.setCPUThrottlingRate', { rate: cpu });
  return { page, context, errors, url, close: async () => { await browser.close(); server.close(); } };
}

/** صفحات حقيقية من مجلد خارج المستودع، ومناطقها وعربيها من ملف JSON (ناتج `quickPage` أو مكتوبة باليد). */
export async function referenceChapter(file) {
  const book = JSON.parse(await readFile(file, 'utf8'));
  return Object.entries(book).map(([name, p]) => ({ src: `/__pages/${name}`, width: p.width ?? 1080, height: p.height ?? 2316, quickMs: p.quickMs, regions: p.regions.map((r) => ({ status: 'pending', kind: 'speech', ...r })), arabic: p.arabic ?? {} }));
}

const med = (xs) => { const s = xs.filter(Number.isFinite).sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : null; };
const sec = (ms) => (ms == null ? '—' : `${(ms / 1000).toFixed(1)}s`);

if (process.argv[1] === import.meta.filename) {
  const count = Number(arg('count', 100));
  const only = arg('only', null);
  const rig = await openRig({ cpu: Number(arg('cpu', 1)) });
  const chapter = arg('regions', null) ? await referenceChapter(arg('regions')) : null;
  const options = { count, stream: arg('stream', '1') !== '0', chapter, mode: arg('mode', null), timing: JSON.parse(arg('timing', '{}')) };
  const line = { device: 'chromium', ...options, chapter: undefined };
  if (!only || only === 'text') {
    await rig.page.evaluate(openTranslatedChapter, options);
    const started = Date.now();
    const shots = arg('shots', null);
    if (shots) await mkdir(shots, { recursive: true });
    const whole = await rig.page.evaluate((ms) => globalThis.__tl.until((s) => s.seen.every((x) => x.text != null), ms), Number(arg('max', 900_000)));
    const out = await rig.page.evaluate(() => ({ seen: globalThis.__tl.seen, calls: { ...globalThis.__tl.calls, lunaPages: globalThis.__tl.calls.lunaPages.length } }));
    Object.assign(line, { firstPageFirst: sec(out.seen[0].first), firstPageText: sec(out.seen[0].text), chapterText: whole ? sec(Math.max(...out.seen.map((s) => s.text))) : `لم يكتمل (${out.seen.filter((s) => s.text != null).length}/${count})`, medianText: sec(med(out.seen.map((s) => s.text))), calls: out.calls, wall: sec(Date.now() - started) });
    if (shots) for (let i = 0; i < Math.min(count, chapter?.length ?? 3); i++) { await rig.page.evaluate((n) => globalThis.__tl.show(n), i); await new Promise((r) => setTimeout(r, 500)); await rig.page.screenshot({ path: path.join(shots, `page-${i}.png`) }); }
    await rig.page.evaluate(() => globalThis.__tl.close());
  }
  if (!only || only === 'read') {
    await rig.page.goto(rig.url); // خط جديد: نداءات المشهد السابق لا تشغل دوره
    await rig.page.evaluate(openTranslatedChapter, { ...options, work: `read-${Date.now()}` });
    const stops = await rig.page.evaluate(({ ms, n }) => globalThis.__tl.readThrough(ms, 0, n), { ms: Number(arg('read', 6000)), n: Math.min(count, 25) });
    const waited = stops.filter((s) => s.stallMs > 0);
    Object.assign(line, { readPages: stops.length, stalled: waited.length, stallTotal: sec(waited.reduce((a, s) => a + s.stallMs, 0)), stallMax: sec(Math.max(0, ...waited.map((s) => s.stallMs))), stallPages: waited.map((s) => s.page), artStalled: stops.filter((s) => s.artMs > 0).length, artStallTotal: sec(stops.reduce((a, s) => a + s.artMs, 0)) });
    await rig.page.evaluate(() => globalThis.__tl.close());
  }
  console.log(JSON.stringify(line, null, 1));
  if (rig.errors.length) console.log('errors:', rig.errors.slice(0, 8));
  await rig.close();
}
