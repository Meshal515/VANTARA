// «من ضغطة الصديق إلى أول صورة»: القشرة الحقيقية، ومحرك ويندوز الحقيقي (desktop/engine.js)، وخدماته (services.mjs)، وmpv حقيقي.
// المصدر محلي ومحدود السرعة (لا مصدر عام ولا خادم). أول صورة = `playback/ready` من mpv لحظة رسم أول إطار.
// ما لا يثبته: نافذة ويندوز نفسها، ولا مشغّل أندرويد (رحلته في tools/apk-journeys/moment-stage.mjs)، ولا التورنت.
//   VANTARA_EPISODE=/path/episode.mp4 RUNS=5 xvfb-run -a node tools/ui-qa/moment-time.mjs [before|after]
import http from 'node:http';
import https from 'node:https';
import dns from 'node:dns/promises';
import { open as openFile, mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { launch, sleep } from './rig.mjs';
import { createDesktopServices } from '../../apps/desktop/src/services.mjs';

const EPISODE = process.env.VANTARA_EPISODE;
const MODE = process.argv[2] ?? 'after';
const RUNS = Number(process.env.RUNS ?? 5);
// شبكة منزلية متوسطة: تأخير 80ms لكل طلب، و24 ميغابت. مصدر عادي: بحث 600ms، حلقات 350ms، روابط 700ms
const NET = { rtt: 80, bytesPerSecond: 3_000_000 };
const SOURCE = { search: 600, episodes: 350, servers: 120, streams: 700 };

const size = (await stat(EPISODE)).size;
const file = await openFile(EPISODE, 'r');
let served = 0;
const video = http.createServer(async (req, res) => {
  await sleep(NET.rtt);
  const m = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range ?? '');
  const from = m ? Number(m[1]) : 0;
  const to = m && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
  res.writeHead(m ? 206 : 200, { 'content-type': 'video/mp4', 'accept-ranges': 'bytes', 'content-length': to - from + 1, ...(m ? { 'content-range': `bytes ${from}-${to}/${size}` } : {}) });
  const step = Math.round(NET.bytesPerSecond / 50);
  for (let at = from; at <= to && !res.destroyed; at += step) {
    const buf = Buffer.alloc(Math.min(step, to - at + 1));
    await file.read(buf, 0, buf.length, at);
    served += buf.length;
    if (!res.write(buf)) await Promise.race([new Promise((r) => res.once('drain', r)), new Promise((r) => res.once('close', r))]);
    await sleep(20);
  }
  res.end();
}).listen(0, '127.0.0.1');
await new Promise((r) => video.once('listening', r));
const port = video.address().port;
dns.lookup = async () => [{ address: '93.184.216.34', family: 4 }];
https.request = (url, options, cb) => http.request(`http://127.0.0.1:${port}${url.pathname}`, { ...options, lookup: undefined }, cb);

const NOW = Date.now();
const rows = {
  accounts: [{ user_id: 'qa', username: 'qa' }, { user_id: 'friend', username: 'friend' }],
  profiles: [{ user_id: 'qa', display_name: 'أنا' }, { user_id: 'friend', display_name: 'صديق' }],
  recommendations: [{ id: 'm1', from_id: 'friend', to_id: 'qa', series_ref: 'anime:21', series_title: 'Fixture Anime 21', cover_url: null, message: 'شف هذي', created_at: NOW - 60_000, chapter_label: 'الحلقة 5 · 4:10–4:28', chapter_number: 5, hidden_json: '[]', deleted: 0, state: 'SENT' }],
  works: [], majlis_messages: [], majlis_meta: [{ id: 'main', name: 'المجلس' }], majlis_reads: [], majlis_reactions: [], majlis_hidden: [], majlis_receipts: [], majlis_message_receipts: [], frames: [], together_invites: [], activity: [],
};

async function once({ warm }) {
  const userData = await mkdtemp(path.join(tmpdir(), 'vantara-moment-'));
  let page = null;
  const services = createDesktopServices({ userData, binaries: { rqbit: '/not-used', mpv: process.env.VANTARA_MPV ?? '/usr/bin/mpv' }, onEvent: (e) => { void page?.evaluate((x) => window.__desk?.(x), e).catch(() => {}); } });
  const calls = {
    startPlayback: (a) => services.startPlayback(a), stopPlayback: (a) => services.stopPlayback(a), playbackCommand: (a) => services.playbackCommand(a), previewFrame: async () => null, momentStill: (a) => services.momentStill(a),
  };
  const init = `{
    const on = new Set(); window.__desk = (e) => { (window.__last ??= []).push(e.type + (e.message ?? '')); if (e.type === 'playback/ready') window.__firstFrame ??= performance.now(); for (const f of on) f(e); };
    const call = (n) => (a) => window.__native(n, a ?? {});
    window.VantaraDesktop = { platform: 'windows', version: '0.0.0', channel: 'debug', requestResource: async () => { throw new Error('offline'); }, startPlayback: call('startPlayback'), stopPlayback: call('stopPlayback'), playbackCommand: call('playbackCommand'), previewFrame: call('previewFrame'),
      momentStill: call('momentStill'),
      // «يُرى»: الطبقة ظهرت على البطاقة وأول إطار مرسوم فيها (بعد ready وحده)
      playerViewport: async (v) => { if (!v.hidden && window.__firstFrame) window.__momentFirstFrame ??= performance.now(); return true; }, playerFullscreen: async () => true, playerOverlay: async () => false, onOverlayCommand: () => () => {}, onEvent: (f) => { on.add(f); return () => on.delete(f); } };
  }`;
  const r = await launch({ viewport: { width: 1280, height: 800 }, mobile: false, rows, init, syncExtra: {} });
  page = r.page;
  page.on('console', (m) => { if (/^moment /.test(m.text())) console.log(m.text()); });
  await page.exposeFunction('__native', (n, a) => calls[n](a));
  await page.evaluate(async (SOURCE) => {
    const wait = (ms) => new Promise((f) => setTimeout(f, ms));
    const def = { id: 'fixture', content: 'anime', label: 'مصدر محلي', code: 'FIX' };
    const source = {
      search: async (q) => { await wait(SOURCE.search); return [{ title: 'Fixture Anime 21', url: 'https://source.example.com/21' }]; },
      episodes: async () => { await wait(SOURCE.episodes); return Array.from({ length: 24 }, (_, i) => ({ number: i + 1, name: `Episode ${i + 1}`, url: `https://source.example.com/21/${i + 1}` })); },
      servers: async () => { await wait(SOURCE.servers); return [{ name: 'Local', code: 'LCL', quality: 720 }]; },
      streams: async () => { await wait(SOURCE.streams); return [{ url: 'https://media.example.com/episode.mp4', type: 'mp4', quality: 720 }]; },
    };
    const runtime = { ready: Promise.resolve(), addons: { ready: Promise.resolve(), sources: { list: () => [def], source: (id) => (id === 'fixture' ? source : null), def: () => def, call: (id, fn) => fn(source) }, registry: { snapshot: () => ({ release() {}, list: () => [] }) } } };
    const { createDesktopEngine } = await import('/desktop/engine.js');
    const { installDesktopPlayer } = await import('/desktop/player.js');
    const raw = createDesktopEngine({ getRuntime: async () => runtime });
    // أندرويد يفحص الرابط المباشر فيصير «صالحًا» ويُقترح؛ ويندوز لا يفحصه. هنا كالأول، فلا تُحسب ضغطة زائدة على «قبل»
    const seen = (r) => (r.state === 'READY' ? { ...r, probed: true } : r);
    const engine = { ...raw, momentSupported: true, prepare: async (a) => { const o = await raw.prepare(a); return { ...o, routes: o.routes.map(seen) }; }, routes: async (a) => { const o = await raw.routes(a); return { ...o, routes: o.routes.map(seen) }; }, addListener: (n, f) => raw.addListener(n, n === 'route' ? (e) => f({ ...e, route: seen(e.route) }) : f) };
    window.VantaraDesktopBridges = { AnimeEngine: engine };
    installDesktopPlayer({ engine });
    window.__shell.showPage('majlis');
  }, SOURCE);
  const card = page.locator('.mt-item [data-moment-play], .mt-item .mt-stage').first();
  await card.waitFor({ timeout: 10_000 });
  // «مسخّن» قبل: فُتح العمل مرة من قبل، فمصادره محفوظة. «مسخّن» بعد: البطاقة ظهرت وتجهزت وحدها
  if (warm && MODE === 'before') { await card.click(); await page.locator('.ss-row--ready, .an-srv--ready').first().waitFor({ timeout: 30_000 }); await page.locator('.an-pick-back').click(); await sleep(700); await page.evaluate(() => { window.__shell.showPage('majlis'); }); await sleep(900); }
  if (warm && MODE === 'after') await page.locator('[data-moment-state="ready"]').first().waitFor({ timeout: 30_000 });
  const t0 = await page.evaluate(() => { if (!window.__firstFrame) window.__firstFrame = undefined; return performance.now(); });
  const bytes = served;
  await card.click();
  let taps = 1;
  if (MODE === 'before') {
    const row = page.locator('.ss-row--ready, .an-srv--ready').first();
    await row.waitFor({ timeout: 30_000 });
    // الورقة تتجاهل اللمس نصف ثانية بعد حركة صفوفها: نضغط حتى يبدأ، كما يفعل إنسان سريع
    for (let i = 0; i < 20 && !(await page.evaluate(() => Boolean(document.querySelector('.desktop-player')))); i++) { await row.click({ timeout: 800 }).catch(() => {}); await sleep(120); }
    taps = 2;
  }
  await page.waitForFunction(() => (document.querySelector('.mo') ? window.__momentFirstFrame : window.__firstFrame), null, { timeout: 40_000 }).catch(async (e) => { console.log('توقف عند:', await page.evaluate(() => [document.querySelector('.mo')?.dataset.momentState, document.querySelector('.mo')?.textContent, window.__firstFrame, document.visibilityState, window.__last]), r.log.errors, r.log.console.slice(-4)); throw e; });
  const ms = await page.evaluate((t) => Math.round((window.__momentFirstFrame ?? window.__firstFrame) - t), t0);
  const errors = r.log.errors;
  await services.close(); await r.close(); await rm(userData, { recursive: true, force: true });
  return { ms, taps, kb: Math.round((served - bytes) / 1024), errors };
}
const median = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
for (const warm of [false, true]) {
  const all = [];
  for (let i = 0; i < RUNS; i++) all.push(await once({ warm }));
  console.log(`${MODE} ${warm ? 'مسخّن' : 'بارد'}: وسيط ${median(all.map((x) => x.ms))}ms | كل الجولات ${all.map((x) => x.ms).join('، ')} | ضغطات ${all[0].taps} | ${all.flatMap((x) => x.errors).slice(0, 2).join(' ')}`);
}
video.closeAllConnections(); video.close(); await file.close();
process.exit(0);
