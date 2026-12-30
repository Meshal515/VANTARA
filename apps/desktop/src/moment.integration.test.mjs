// «اللحظة» بـmpv حقيقي وخدمات ويندوز الحقيقية: المدى وحده ينزل، والنهاية تقف، والإكمال بلا تحميل ثانٍ، والفيديو يصغر داخل نافذته.
//   VANTARA_MPV_LINUX=/usr/bin/mpv xvfb-run -a node --test apps/desktop/src/moment.integration.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import http from 'node:http';
import net from 'node:net';
import { mkdtemp, readFile, rm, writeFile, chmod } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createDesktopServices } from './services.mjs';

const mpv = process.env.VANTARA_MPV_LINUX;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 15_000) { const end = Date.now() + ms; while (Date.now() < end) { const v = await fn(); if (v) return v; await wait(40); } throw new Error('انتهت المهلة'); }

test('mpv الحقيقي: مدى المقطع ونهايته وإكماله وإطاره', { skip: !mpv, timeout: 60_000 }, async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'vantara-moment-')); t.after(() => rm(dir, { recursive: true, force: true }));
  const video = join(dir, 'owned.mp4');
  const make = spawn('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=640x360:rate=24', '-t', '300', '-c:v', 'libx264', '-preset', 'ultrafast', '-b:v', '3M', '-minrate', '3M', '-maxrate', '3M', '-bufsize', '3M', '-g', '48', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', video], { stdio: 'inherit' });
  assert.equal(await new Promise((r) => make.once('exit', r)), 0);
  const bytes = await readFile(video);
  let served = 0;
  const source = http.createServer((req, res) => {
    const m = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range ?? ''); const from = m ? Number(m[1]) : 0, to = m && m[2] ? Math.min(Number(m[2]), bytes.length - 1) : bytes.length - 1;
    res.writeHead(m ? 206 : 200, { 'content-type': 'video/mp4', 'accept-ranges': 'bytes', 'content-length': to - from + 1, ...(m ? { 'content-range': `bytes ${from}-${to}/${bytes.length}` } : {}) });
    // دفعات صغيرة: ما خرج من هنا هو ما طلبه mpv فعلًا، لا ما ملأ مخزن المقبس
    let at = from; const push = () => { while (at <= to) { const end = Math.min(at + 65_536, to + 1); served += end - at; const ok = res.write(bytes.subarray(at, end)); at = end; if (!ok) return void res.once('drain', push); } res.end(); }; push();
  });
  await new Promise((r) => source.listen(0, '127.0.0.1', r)); t.after(() => { source.closeAllConnections(); source.close(); });
  const { default: https } = await import('node:https'), { default: dns } = await import('node:dns/promises');
  t.mock.method(dns, 'lookup', async () => [{ address: '93.184.216.34', family: 4 }]);
  t.mock.method(https, 'request', (url, options, cb) => http.request(`http://127.0.0.1:${source.address().port}${url.pathname}`, { ...options, lookup: undefined }, cb));
  const wrapper = join(dir, 'mpv');
  await writeFile(wrapper, `#!${process.execPath}\nimport {spawn} from 'node:child_process';import fs from 'node:fs';const a=process.argv.slice(2);fs.writeFileSync(${JSON.stringify(join(dir, 'args'))},JSON.stringify(a));const c=spawn(${JSON.stringify(mpv)},a,{env:process.env,stdio:'ignore'});process.on('SIGTERM',()=>{c.kill();});c.once('exit',()=>process.exit());`);
  await chmod(wrapper, 0o755);
  const events = [];
  const services = createDesktopServices({ userData: dir, binaries: { rqbit: '/not-used', mpv: wrapper }, onEvent: (e) => events.push(e) }); t.after(() => services.close());
  const session = 'moment', send = (command, value) => services.playbackCommand({ session, command, value });
  await assert.rejects(services.startPlayback({ session, candidate: { url: 'https://fixture.example.com/a.mp4' }, position: 9_000, clipEnd: 5_000 }), /مدى المقطع/);

  await services.startPlayback({ session, candidate: { url: 'https://fixture.example.com/owned.mp4' }, title: 'لحظة', position: 60_000, pause: true, clipEnd: 64_000 });
  await until(() => events.some((e) => e.type === 'playback/ready'));
  await wait(2_500);
  // خمس دقائق بنحو 110MB: المدى ومقدمته وحدهما، لا مخزن المشاهدة الكامل
  const forClip = served;
  t.diagnostic(`نزل ${(forClip / 1048576).toFixed(1)}MB من ${(bytes.length / 1048576).toFixed(0)}MB لمقطع أربع ثوان`);
  assert.ok(forClip < 40 * 1024 * 1024, `نزل ${Math.round(forClip / 1048576)}MB لمقطع أربع ثوان`);

  const still = await services.momentStill({ session });
  assert.equal(still.available, true); assert.match(still.src, /^data:image\/jpeg;base64,\/9j/); assert.ok(Math.abs(still.positionMs - 60_000) < 200);

  await send('pause', false);
  const ended = await until(() => events.find((e) => e.type === 'playback/ended' && e.ended === true));
  assert.ok(Math.abs(ended.position - 64_000) < 250, `وقف عند ${ended.position}`);

  // الضغطة على نافذة الفيديو وهي بطاقة: الربط داخل mpv، ورسالته تصل حدثًا
  const raw = net.createConnection(JSON.parse(await readFile(join(dir, 'args'), 'utf8')).find((x) => x.startsWith('--input-ipc-server=')).slice(19));
  await new Promise((r) => raw.once('connect', r));
  raw.write(`${JSON.stringify({ command: ['script-message', 'vantara-tap'] })}\n`);
  await until(() => events.some((e) => e.type === 'playback/action' && e.action === 'tap'));
  raw.destroy();

  // «أكمل الحلقة»: من حيث وقف، بالعملية نفسها
  const args = await readFile(join(dir, 'args'), 'utf8');
  await send('moment', { end: null, full: true }); await send('pause', false);
  await until(() => events.at(-1)?.position > 65_000 || events.some((e) => e.type === 'playback/progress' && e.position > 65_000));
  assert.equal(await readFile(join(dir, 'args'), 'utf8'), args);
  assert.equal(events.filter((e) => e.type === 'playback/preparing').length, 1);

  // استوديو اللحظة: يدور داخل المقطع، ويصغر داخل نافذته
  const socket = net.createConnection(JSON.parse(args).find((x) => x.startsWith('--input-ipc-server=')).slice(19)); t.after(() => socket.destroy());
  await new Promise((r) => socket.once('connect', r));
  let buffer = '', id = 900; const waiting = new Map();
  socket.on('data', (d) => { buffer += d; let i; while ((i = buffer.indexOf('\n')) >= 0) { const m = JSON.parse(buffer.slice(0, i)); buffer = buffer.slice(i + 1); waiting.get(m.request_id)?.(m.data); } });
  const get = (name) => new Promise((r) => { waiting.set(++id, r); socket.write(`${JSON.stringify({ command: ['get_property', name], request_id: id })}\n`); });
  const bound = async (cmd) => (await get('input-bindings')).some((b) => b.key === 'MBTN_LEFT' && b.cmd.includes(cmd));
  assert.ok(await bound('ignore'), 'ربط الضغطة لم يُرفع حين كبرت');
  await send('loop', { start: 80_000, end: 82_000 }); await send('seek', 80_000); await send('pause', false);
  await wait(5_000);
  const inside = await get('time-pos'); assert.ok(inside >= 79.9 && inside <= 82.2, `خرج من المقطع: ${inside}`);
  const whole = await get('osd-dimensions');
  await send('video-frame', { left: 0.05, top: 0.1, right: 0.35, bottom: 0.3 });
  const small = await until(async () => { const d = await get('osd-dimensions'); return d.ml !== whole.ml ? d : null; });
  assert.ok(small.w - small.ml - small.mr < whole.w * 0.62, JSON.stringify(small));
  await assert.rejects(send('video-frame', { left: 0.6, top: 0, right: 0.6, bottom: 0 }), /غير مسموح/);
  await send('video-frame', { left: 0, top: 0, right: 0, bottom: 0 }); await send('loop', null);
  await until(async () => (await get('osd-dimensions')).ml === whole.ml);
  assert.equal(await get('ab-loop-a'), 'no');
});
