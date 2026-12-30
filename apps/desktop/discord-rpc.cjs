'use strict';
/**
 * حضور Discord على ويندوز: يكتب النشاط في تطبيق Discord المفتوح على الجهاز نفسه عبر قناته المحلية (named pipe)، كما في وثيقة
 * RPC الرسمية: إطار فيه رقم العملية وطولها ثم JSON، ومصافحة برقم التطبيق، ثم SET_ACTIVITY. لا دخول، ولا رمز، ولا شبكة منّا.
 *
 * Discord مغلق حالة عادية: لا خطأ، ومحاولة هادئة كل نصف دقيقة ما دام هناك نشاط. ومسح النشاط أو إغلاق القناة يخفيه فورًا.
 */
const net = require('node:net');
const path = require('node:path');

const OP = Object.freeze({ HANDSHAKE: 0, FRAME: 1, CLOSE: 2, PING: 3, PONG: 4 });
const RETRY_MS = 30_000;
/** أقل فاصل بين تحديثين: فصول تُقلب بسرعة لا تصير سيلًا. الأخير وحده يُرسل. */
const GAP_MS = 5_000;
const MAX_FRAME = 64 * 1024;

const encode = (op, data) => {
  const body = Buffer.from(JSON.stringify(data));
  const head = Buffer.alloc(8);
  head.writeInt32LE(op, 0);
  head.writeInt32LE(body.length, 4);
  return Buffer.concat([head, body]);
};
function pipePaths(platform = process.platform, env = process.env) {
  const base = platform === 'win32' ? '\\\\?\\pipe\\' : `${env.XDG_RUNTIME_DIR || env.TMPDIR || env.TMP || env.TEMP || '/tmp'}${path.posix.sep}`;
  return Array.from({ length: 10 }, (_, i) => `${base}discord-ipc-${i}`);
}

const text = (v, max = 128) => { const s = typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : ''; return s.length < 2 ? null : [...s].slice(0, max).join(''); };
const time = (v) => (Number.isSafeInteger(v) && v > 0 ? v : null);
/** الواجهة تطلب، والعملية الرئيسية تبني: حقول معروفة وحدها تعبر، ولا زر ولا رابط انضمام. */
function buildActivity(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const details = text(raw.details);
  if (!details) return null;
  const start = time(raw.startedAt);
  let image = null;
  try { const u = new URL(raw.image); if (u.protocol === 'https:' && !u.username && !u.search && u.href.length <= 256) image = u.href; } catch { /* بلا صورة */ }
  const state = text(raw.state);
  const imageText = text(raw.imageText);
  return {
    type: raw.watching ? 3 : 0, details, ...(state ? { state } : {}), ...(start ? { timestamps: { start } } : {}),
    ...(image ? { assets: { large_image: image, ...(imageText ? { large_text: imageText } : {}) } } : {}), instance: false,
  };
}

function createDiscordRpc({ paths = pipePaths(), connect = (p) => net.connect(p), pid = process.pid, retryMs = RETRY_MS, gapMs = GAP_MS, now = Date.now } = {}) {
  let clientId = null;
  let wanted = null;
  let socket = null;
  let state = 'idle'; // idle | connecting | ready
  let retry = null;
  let flush = null;
  let sentAt = -Infinity;
  let last = null;
  let nonce = 0;
  let closed = false;

  const clearTimers = () => { clearTimeout(retry); clearTimeout(flush); retry = flush = null; };
  function drop() {
    const s = socket;
    socket = null;
    state = 'idle';
    last = null;
    sentAt = -Infinity;
    s?.destroy();
  }
  function later() {
    if (closed || !wanted || retry) return;
    retry = setTimeout(() => { retry = null; void open(); }, retryMs);
    retry.unref?.();
  }
  function send() {
    if (state !== 'ready') return;
    const body = JSON.stringify(wanted);
    if (body === last) return;
    const wait = sentAt + gapMs - now();
    // المسح لا ينتظر: ما طُلب إخفاؤه يختفي الآن
    if (wait > 0 && wanted) {
      if (!flush) { flush = setTimeout(() => { flush = null; send(); }, wait); flush.unref?.(); }
      return;
    }
    last = body;
    sentAt = now();
    socket.write(encode(OP.FRAME, { cmd: 'SET_ACTIVITY', args: { pid, activity: wanted }, nonce: String(++nonce) }));
  }
  function attempt(p) {
    return new Promise((resolve) => {
      const s = connect(p);
      let buffer = Buffer.alloc(0);
      let settled = false;
      const done = (ok) => { if (!settled) { settled = true; clearTimeout(timer); if (!ok) s.destroy(); resolve(ok); } };
      const timer = setTimeout(() => done(false), 5000);
      timer.unref?.();
      s.on('error', () => done(false));
      s.on('connect', () => s.write(encode(OP.HANDSHAKE, { v: 1, client_id: clientId })));
      s.on('close', () => { done(false); if (socket === s) { drop(); later(); } });
      s.on('data', (chunk) => {
        buffer = Buffer.concat([buffer, chunk]);
        while (buffer.length >= 8) {
          const op = buffer.readInt32LE(0);
          const size = buffer.readInt32LE(4);
          if (size < 0 || size > MAX_FRAME) return void s.destroy();
          if (buffer.length < 8 + size) return;
          const payload = buffer.subarray(8, 8 + size);
          buffer = buffer.subarray(8 + size);
          if (op === OP.PING) s.write(Buffer.concat([(() => { const h = Buffer.alloc(8); h.writeInt32LE(OP.PONG, 0); h.writeInt32LE(payload.length, 4); return h; })(), payload]));
          else if (op === OP.CLOSE) return void s.destroy();
          else if (op === OP.FRAME && !settled) {
            let ready = false;
            try { ready = JSON.parse(payload.toString('utf8')).evt === 'READY'; } catch { /* إطار غير مفهوم */ }
            if (ready) { socket = s; done(true); }
          }
        }
      });
    });
  }
  async function open() {
    if (closed || state !== 'idle' || !wanted || !clientId) return;
    state = 'connecting';
    const id = clientId;
    for (const p of paths) {
      if (closed || !wanted || id !== clientId) break;
      if (await attempt(p)) {
        if (closed || !wanted || id !== clientId) { drop(); break; }
        state = 'ready';
        send();
        return;
      }
    }
    if (state === 'connecting') state = 'idle';
    if (wanted && id !== clientId) void open(); else later();
  }

  return {
    /** نشاط جديد، أو null ليختفي. يعيد حال القناة لتقولها الشاشة صادقة. */
    set(id, raw) {
      if (closed) return { connected: false };
      const app = typeof id === 'string' && /^\d{17,20}$/.test(id) ? id : null;
      if (app !== clientId) { clientId = app; drop(); clearTimers(); }
      wanted = app ? buildActivity(raw) : null;
      if (!wanted) {
        clearTimers();
        // المسح يصل Discord ثم تُغلق القناة: لا اتصال يبقى بلا نشاط
        if (state === 'ready') { const s = socket; send(); socket = null; state = 'idle'; last = null; sentAt = -Infinity; s.end(); }
        return { connected: false };
      }
      if (state === 'ready') send(); else void open();
      return { connected: state === 'ready' };
    },
    close() { closed = true; wanted = null; clearTimers(); drop(); },
  };
}

module.exports = { buildActivity, createDiscordRpc, encode, pipePaths };
