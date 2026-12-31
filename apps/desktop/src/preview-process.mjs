/**
 * صور معاينة شريط التقدم على ويندوز من مشغّل صامت واحد يبقى مفتوحًا ما دام الفيديو.
 *
 * كان كل صورة تشغّل عملية mpv كاملة: اتصال جديد بالخادم وقراءة فهرس الملف ثم إغلاق. القياس على خادم يتأخر 120ms: 396ms لكل صورة،
 * ومن عملية باقية 144ms (المالك، 30 ديسمبر: «تيجي شاشة مصغرة… بطيئة، أبيها سريعة»). آخر طلب هو المهم: ما سبقه يُترك.
 */
import net from 'node:net';
import { spawn as nodeSpawn } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { randomBytes } from 'node:crypto';

const ARGS = ['--no-config', '--terminal=no', '--really-quiet', '--idle=yes', '--pause', '--no-audio', '--no-sub', '--vo=null', '--hwdec=no', '--hr-seek=no', '--untimed',
  '--vf=scale=320:-2', '--demuxer-max-bytes=8MiB', '--demuxer-max-back-bytes=1MiB', '--demuxer-readahead-secs=0', '--cache=yes', '--cache-on-disk=no',
  '--screenshot-format=jpg', '--screenshot-jpeg-quality=72', '--vd-lavc-skiploopfilter=all', '--vd-lavc-threads=2', '--load-scripts=no', '--ytdl=no'];

/**
 * @param {{ binary: string, url: string, env?: object, platform?: string, spawn?: Function, timeoutMs?: number }} o
 * `frame(seconds)`: صورة data: أو null (لا صورة، أو سبقها طلب أحدث). لا يرمي.
 */
export function createPreviewProcess({ binary, url, env, platform = process.platform, spawn = nodeSpawn, timeoutMs = 6000 }) {
  let child = null, socket = null, starting = null, closed = false, dir = null, broken = 0;
  let nextId = 0, tail = '', latest = 0, busy = Promise.resolve();
  const waiting = new Map(), listeners = new Set();
  const pipe = platform === 'win32' ? `\\\\.\\pipe\\vantara-preview-${randomBytes(12).toString('hex')}` : join(tmpdir(), `vantara-preview-${randomBytes(12).toString('hex')}.sock`);

  function fail() {
    for (const { reject, timer } of waiting.values()) { clearTimeout(timer); reject(new Error('preview_gone')); }
    waiting.clear();
    for (const l of [...listeners]) l(null);
    listeners.clear();
    socket?.destroy(); socket = null;
    const gone = child; child = null; starting = null;
    try { gone?.kill(); } catch { /* خرج */ }
  }
  function read(chunk) {
    tail += chunk;
    const lines = tail.split('\n');
    tail = lines.pop();
    for (const line of lines) {
      let m; try { m = JSON.parse(line); } catch { continue; }
      if (m.event) { for (const l of [...listeners]) l(m); continue; }
      const w = waiting.get(m.request_id);
      if (!w) continue;
      waiting.delete(m.request_id); clearTimeout(w.timer);
      if (m.error === 'success') w.resolve(m.data); else w.reject(new Error(m.error ?? 'mpv'));
    }
  }
  const command = (...args) => new Promise((resolve, reject) => {
    if (!socket) return reject(new Error('preview_gone'));
    const id = ++nextId;
    const timer = setTimeout(() => { waiting.delete(id); reject(new Error('timeout')); }, timeoutMs);
    waiting.set(id, { resolve, reject, timer });
    socket.write(`${JSON.stringify({ command: args, request_id: id })}\n`);
  });
  /** أول إطار بعد القفزة جاهز للقراءة. */
  const settled = () => new Promise((resolve, reject) => {
    const done = (fn, v) => { clearTimeout(timer); listeners.delete(on); fn(v); };
    const on = (m) => {
      if (m === null) done(reject, new Error('preview_gone'));
      else if (m.event === 'playback-restart') done(resolve);
      else if (m.event === 'end-file' && m.reason === 'error') done(reject, new Error('open_failed'));
    };
    const timer = setTimeout(() => done(reject, new Error('timeout')), timeoutMs);
    listeners.add(on);
  });

  async function start() {
    if (socket) return;
    starting ??= (async () => {
      dir ??= await mkdtemp(join(tmpdir(), 'vantara-preview-'));
      const p = spawn(binary, [...ARGS, `--input-ipc-server=${pipe}`], { env, stdio: 'ignore', windowsHide: true, shell: false });
      child = p;
      p.once('error', () => { if (child === p) fail(); });
      p.once('exit', () => { if (child === p) fail(); });
      const until = Date.now() + timeoutMs;
      for (;;) {
        if (closed || child !== p) throw new Error('preview_gone');
        try {
          socket = await new Promise((resolve, reject) => { const s = net.connect(pipe, () => resolve(s)); s.once('error', reject); });
          break;
        } catch (e) { if (Date.now() > until) throw e; await new Promise((r) => setTimeout(r, 25)); }
      }
      tail = '';
      socket.setEncoding('utf8');
      socket.on('data', read);
      socket.on('error', () => {});
      socket.once('close', () => { if (child === p) fail(); });
      const opened = settled();
      opened.catch(() => {});
      await command('loadfile', url);
      await opened;
    })();
    try { await starting; } catch (e) { fail(); throw e; }
  }

  async function shot(seconds, turn) {
    await start();
    if (closed || turn !== latest) return null;
    const ready = settled();
    ready.catch(() => {});
    await command('seek', seconds, 'absolute+keyframes');
    await ready;
    const file = join(dir, `${turn}.jpg`);
    await command('screenshot-to-file', file, 'video');
    const src = `data:image/jpeg;base64,${(await readFile(file)).toString('base64')}`;
    void rm(file, { force: true }).catch(() => {});
    broken = 0;
    return src;
  }

  return {
    /** رابط لا تفتحه هذه العملية ثلاث مرات: يُترك، ومن يسأل يعرف. */
    get usable() { return !closed && broken < 3; },
    frame(seconds) {
      if (closed || broken >= 3) return Promise.resolve(null);
      const turn = ++latest;
      const job = busy.then(() => (turn === latest && !closed ? shot(seconds, turn) : null)).catch(() => { broken += 1; return null; });
      busy = job.then(() => {}, () => {});
      return job;
    },
    async close() {
      if (closed) return;
      closed = true;
      fail();
      await busy;
      if (dir) await rm(dir, { recursive: true, force: true }).catch(() => {});
      if (platform !== 'win32') await rm(pipe, { force: true }).catch(() => {});
    },
  };
}
