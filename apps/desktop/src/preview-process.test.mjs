import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { spawn, spawnSync } from 'node:child_process';
import { createReadStream, mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createPreviewProcess } from './preview-process.mjs';

const has = (bin) => spawnSync(bin, ['--version'], { stdio: 'ignore' }).status === 0 || spawnSync(bin, ['-version'], { stdio: 'ignore' }).status === 0;
const real = { skip: !(has('mpv') && has('ffmpeg')) && 'يحتاج mpv وffmpeg' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const isJpeg = (src) => /^data:image\/jpeg;base64,\/9j\//.test(src ?? '');

/** فيديو دقيقتين كل ثانية بلون مختلف، على خادم يتأخر كالشبكة ويعدّ الاتصالات. */
async function world(t) {
  const dir = mkdtempSync(join(tmpdir(), 'vantara-preview-test-'));
  const file = join(dir, 'v.mp4');
  spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=640x360:rate=12:duration=120', '-c:v', 'mpeg4', '-g', '24', '-movflags', '+faststart', file]);
  const size = statSync(file).size;
  const seen = { requests: 0 };
  const server = createServer((q, s) => {
    seen.requests += 1;
    const m = /bytes=(\d+)-(\d*)/.exec(q.headers.range ?? '');
    const a = m ? Number(m[1]) : 0, b = m?.[2] ? Number(m[2]) : size - 1;
    setTimeout(() => {
      s.writeHead(m ? 206 : 200, { 'content-type': 'video/mp4', 'accept-ranges': 'bytes', 'content-length': b - a + 1, ...(m ? { 'content-range': `bytes ${a}-${b}/${size}` } : {}) });
      const f = createReadStream(file, { start: a, end: b });
      f.pipe(s);
      s.on('close', () => f.destroy());
    }, 40);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  let spawned = 0;
  const count = (...args) => { spawned += 1; return spawn(...args); };
  t.after(() => { server.closeAllConnections(); server.close(); rmSync(dir, { recursive: true, force: true }); });
  return { url: `http://127.0.0.1:${server.address().port}/v.mp4`, count, seen, spawned: () => spawned };
}

test('one silent player gives every preview frame, and they are different pictures', real, async (t) => {
  const w = await world(t);
  const preview = createPreviewProcess({ binary: 'mpv', url: w.url, env: process.env, spawn: w.count });
  t.after(() => preview.close());
  const frames = [];
  for (const at of [10, 60, 100]) frames.push(await preview.frame(at));
  assert.ok(frames.every(isJpeg), 'every frame is a picture');
  assert.equal(new Set(frames).size, 3);
  assert.equal(w.spawned(), 1);
});

test('dragging fast asks for the last place only', real, async (t) => {
  const w = await world(t);
  const preview = createPreviewProcess({ binary: 'mpv', url: w.url, env: process.env, spawn: w.count });
  t.after(() => preview.close());
  await preview.frame(5);
  const all = await Promise.all([20, 30, 40, 50, 90].map((at) => preview.frame(at)));
  assert.ok(isJpeg(all.at(-1)));
  assert.ok(all.slice(0, -1).filter(Boolean).length <= 1, 'places passed over are dropped');
});

test('a player that dies is started again; a link that never opens is given up, not tried forever', real, async (t) => {
  const w = await world(t);
  let child;
  const preview = createPreviewProcess({ binary: 'mpv', url: w.url, env: process.env, spawn: (...a) => (child = w.count(...a)) });
  t.after(() => preview.close());
  assert.ok(isJpeg(await preview.frame(10)));
  child.kill('SIGKILL');
  await sleep(150);
  assert.ok(isJpeg(await preview.frame(30)));
  assert.equal(w.spawned(), 2);
  const dead = createPreviewProcess({ binary: 'mpv', url: 'http://127.0.0.1:9/none.mp4', env: process.env, timeoutMs: 1500 });
  t.after(() => dead.close());
  for (let i = 0; i < 3; i += 1) assert.equal(await dead.frame(1), null);
  assert.equal(dead.usable, false);
});

test('closing leaves no process and answers whoever was waiting', real, async (t) => {
  const w = await world(t);
  let child;
  const preview = createPreviewProcess({ binary: 'mpv', url: w.url, env: process.env, spawn: (...a) => (child = w.count(...a)) });
  await preview.frame(10);
  const late = preview.frame(80);
  await preview.close();
  assert.equal(await late, null);
  assert.equal(await preview.frame(1), null);
  await sleep(100);
  assert.ok(child.exitCode !== null || child.signalCode !== null);
});

test('a missing player never throws into the video', async () => {
  const preview = createPreviewProcess({ binary: '/none/mpv', url: 'http://127.0.0.1:9/x', timeoutMs: 400 });
  assert.equal(await preview.frame(1), null);
  await preview.close();
});
