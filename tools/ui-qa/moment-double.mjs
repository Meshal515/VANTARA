// بديل مشغّل «اللحظة» للتصوير والحركة في Chromium: عنصر <video> مكان الطبقة الأصلية (نافذة mpv على ويندوز، وTextureView على
// أندرويد). كل ما فوقه حقيقي: البطاقة، والآلة، ومحرك ويندوز (desktop/engine.js)، ولوحة مشغّله وطبقة أدواته (overlay.html).
// لا يثبت سلوك mpv ولا Kotlin. القياس بـmpv الحقيقي في moment-time.mjs.
import http from 'node:http';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';

/** ملف فيديو محلي بـRange، بلا تأخير. */
export async function serveVideo(path) {
  const { size } = await stat(path);
  const server = http.createServer((req, res) => {
    const m = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range ?? '');
    const from = m ? Number(m[1]) : 0;
    const to = Math.min(m && m[2] ? Number(m[2]) : size - 1, size - 1);
    res.writeHead(m ? 206 : 200, { 'content-type': 'video/mp4', 'accept-ranges': 'bytes', 'access-control-allow-origin': '*', 'content-length': to - from + 1, ...(m ? { 'content-range': `bytes ${from}-${to}/${size}` } : {}) });
    createReadStream(path, { start: from, end: to }).on('error', () => res.destroy()).pipe(res);
  }).listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  return { url: `http://127.0.0.1:${server.address().port}/episode.mp4`, close: async () => { server.closeAllConnections(); server.close(); } };
}

/** قبل القشرة: `VantaraDesktop` بديل يرسم الفيديو على مستطيل playerViewport، وطبقة الأدوات إطار شفاف فوقه. */
export const doubleInit = (videoUrl, { phone = false } = {}) => `{
  const on = new Set(); let cur = null; const over = new Set();
  const emit = (e) => { for (const f of on) f(e); };
  const px = (n) => n + 'px';
  const box = () => cur?.box;
  const place = (r) => { if (!cur) return; const b = cur.box; b.style.visibility = r.hidden ? 'hidden' : 'visible'; if (!r.width) return; Object.assign(b.style, { left: px(r.x), top: px(r.y), width: px(r.width), height: px(r.height) }); if (cur.over) Object.assign(cur.over.style, { left: px(r.x), top: px(r.y), width: px(r.width), height: px(r.height), visibility: r.hidden ? 'hidden' : 'visible' }); };
  const shot = () => { const c = document.createElement('canvas'); c.width = 960; c.height = 540; c.getContext('2d').drawImage(cur.v, 0, 0, 960, 540); return c.toDataURL('image/jpeg', .86); };
  // يُنشأ عند أول طلب: قبله الشبكة في الحزام لم تُفتح لملف الفيديو
  let thumbs$ = null; const thumbs = () => (thumbs$ ??= Object.assign(document.createElement('video'), { muted: true, preload: 'auto', crossOrigin: 'anonymous', src: ${JSON.stringify(videoUrl)} }));
  let line = Promise.resolve();
  window.__double = { get cur() { return cur; } };
  // القشرة تشترك في أحداث المحرك قبل أن تُحمَّل وحدته: ما اشترك فيه ينتقل إليه حين يصل (installEngine)
  const early = []; window.VantaraDesktopBridges = { AnimeEngine: { addListener(n, f) { const x = { n, f, h: null }; early.push(x); return { remove: async () => { x.gone = true; (await x.h)?.remove?.(); } }; }, sources: async () => ({ sources: [] }), outbox: async () => ({ items: [] }), capabilities: async () => ({}) } }; window.__early = early;
  window.VantaraDesktop = {
    platform: 'windows', version: '0.0.0', channel: 'debug', requestResource: async () => { throw new Error('offline'); },
    async startPlayback({ session, position = 0, pause = false, clipEnd = null }) {
      cur?.box.remove(); cur?.over?.remove();
      const b = document.createElement('div'); b.className = '__native'; b.style.cssText = 'position:fixed;z-index:10001;overflow:hidden;visibility:hidden;background:#000;pointer-events:none';
      const v = document.createElement('video'); Object.assign(v, { muted: true, playsInline: true, preload: 'auto', crossOrigin: 'anonymous', src: ${JSON.stringify(videoUrl)} }); v.style.cssText = 'position:absolute;left:0;top:0;width:100%;height:100%;object-fit:contain';
      // تصوير إطارًا إطارًا: الوقت من ساعة المصوّر لا من المتصفح
      const film = () => window.__film;
      b.append(v); document.body.append(b);
      cur = { session, box: b, v, end: clipEnd > position ? clipEnd : null, margins: null };
      const me = cur;
      emit({ session, type: 'playback/preparing', title: '' });
      v.currentTime = position / 1000;
      await new Promise((r) => v.addEventListener('seeked', r, { once: true }));
      if (window.__hold) await window.__hold('ready');
      const say = (type, extra = {}) => cur === me && emit({ session, type, position: Math.round(v.currentTime * 1000), duration: Math.round(v.duration * 1000), paused: me.paused, buffering: false, aheadMs: 20000, ...extra });
      say('playback/progress'); say('playback/ready');
      me.paused = true; let last = performance.now();
      Object.defineProperty(me, 'run', { value: async (go) => { me.paused = !go; last = performance.now(); if (film()) return; if (go) await v.play(); else v.pause(); } });
      const tick = () => { if (cur !== me) return; const now = performance.now(); if (!me.paused) { if (film()) { film().seeking = new Promise((r) => v.addEventListener('seeked', r, { once: true })); v.currentTime += (now - last) / 1000; } if (me.loop && (v.currentTime * 1000 >= me.loop.end || v.currentTime * 1000 < me.loop.start - 400)) v.currentTime = me.loop.start / 1000; say('playback/progress'); if (me.end != null && v.currentTime * 1000 >= me.end) { void me.run(false); v.currentTime = me.end / 1000; say('playback/pause', { paused: true }); say('playback/ended', { ended: true }); } } last = now; requestAnimationFrame(tick); };
      tick();
      if (!pause) { await me.run(true); say('playback/pause', { paused: false }); }
      return { started: true };
    },
    async stopPlayback({ session }) { if (cur?.session === session) { cur.box.remove(); cur.over?.remove(); cur = null; emit({ session, type: 'playback/closed' }); } },
    async playbackCommand({ session, command, value }) {
      if (cur?.session !== session) return; const v = cur.v;
      if (command === 'pause') { await cur.run(!value); emit({ session, type: 'playback/pause', paused: value }); }
      if (command === 'seek') { v.currentTime = value / 1000; emit({ session, type: 'playback/ended', ended: false }); await new Promise((r) => v.addEventListener('seeked', r, { once: true })); }
      if (command === 'moment') cur.end = value.end;
      if (command === 'loop') cur.loop = value;
      if (command === 'video-frame') Object.assign(v.style, { left: value.left * 100 + '%', top: value.top * 100 + '%', width: (1 - value.left - value.right) * 100 + '%', height: (1 - value.top - value.bottom) * 100 + '%' });
    },
    previewFrame: ({ positionMs, stepMs = 10000 }) => (line = line.then(async () => { const v = thumbs(), ms = Math.round(positionMs / stepMs) * stepMs; v.currentTime = ms / 1000; await new Promise((r) => v.addEventListener('seeked', r, { once: true })); const c = document.createElement('canvas'); c.width = 320; c.height = 180; c.getContext('2d').drawImage(v, 0, 0, 320, 180); return { available: true, positionMs: ms, src: c.toDataURL('image/jpeg', .8) }; })),
    async momentStill({ session }) { return cur?.session === session ? { available: true, src: shot() } : { available: false }; },
    playerViewport: async (r) => { place(r); return true; }, playerFullscreen: async () => true,
    onEvent: (f) => { on.add(f); return () => on.delete(f); },
    async playerOverlay(m) {
      if (${phone} || !cur) return false;
      if (m.open) { const f = document.createElement('iframe'); f.style.cssText = 'position:fixed;z-index:10002;border:0;background:transparent;color-scheme:dark'; f.src = '/desktop/overlay.html?double'; const me = cur; me.over = f; document.body.append(f);
        await new Promise((r) => f.addEventListener('load', r, { once: true })); me.f = f.contentWindow; const b = me.box.style; Object.assign(f.style, { left: b.left, top: b.top, width: b.width, height: b.height }); return true; }
      if (m.close) { cur.over?.remove(); return true; }
      cur.f?.postMessage({ state: m }, '*'); return true;
    },
    onOverlayCommand: (fn) => { const h = (e) => { if (e.data?.command) fn({ ...e.data.command, session: cur?.session }); }; addEventListener('message', h); return () => removeEventListener('message', h); },
  };
  if (location.search === '?double') { delete window.VantaraDesktop; window.VantaraOverlay = { send: (m) => parent.postMessage({ command: m }, '*'), onState: (fn) => addEventListener('message', (e) => e.data?.state && fn(e.data.state)) }; }
}`;

/** داخل الصفحة بعد القشرة: محرك ويندوز الحقيقي على مصدر محلي، ولوحة مشغّله (إلا الجوال: هناك مشغّل أندرويد). */
export async function installEngine(page, { phone = false, sources = 1, has = true, delay = 60 } = {}) {
  await page.evaluate(async ({ phone, sources, has, delay }) => {
    const wait = (ms) => new Promise((f) => setTimeout(f, ms));
    const def = { id: 'fixture', content: 'anime', label: 'مصدر محلي', code: 'FIX' };
    const source = {
      search: async (q) => { await wait(delay); return has ? [{ title: q, url: 'https://source.example.com/1' }] : []; },
      episodes: async () => { await wait(delay); return Array.from({ length: 60 }, (_, i) => ({ number: i + 1, name: `Episode ${i + 1}`, url: `https://source.example.com/1/${i + 1}` })); },
      servers: async () => [{ name: 'Local', code: 'LCL', quality: 1080 }],
      streams: async () => { await wait(delay); if (window.__hold) await window.__hold('streams'); return [{ url: 'https://media.example.com/episode.mp4', type: 'mp4', quality: 1080 }]; },
    };
    const runtime = { ready: Promise.resolve(), addons: { ready: Promise.resolve(), sources: { list: () => (sources ? [def] : []), source: (id) => (id === 'fixture' ? source : null), def: () => def, call: (id, fn) => fn(source) }, registry: { snapshot: () => ({ release() {}, list: () => [] }) } } };
    const { createDesktopEngine } = await import('/desktop/engine.js');
    const raw = createDesktopEngine({ getRuntime: async () => runtime });
    const seen = (r) => (r.state === 'READY' ? { ...r, probed: true } : r);
    const engine = Object.create(raw, Object.getOwnPropertyDescriptors({ momentSupported: true, prepare: async (a) => { const o = await raw.prepare(a); return { ...o, routes: o.routes.map(seen) }; }, routes: async (a) => { const o = await raw.routes(a); return { ...o, routes: o.routes.map(seen) }; }, addListener: (n, f) => raw.addListener(n, n === 'route' ? (e) => f({ ...e, route: seen(e.route) }) : f) }));
    window.__engine = engine;
    if (phone) {
      // TextureView يقص زواياه (MomentPlayer.place)؛ نافذة mpv على ويندوز لا تقصها
      const place = raw.momentPlace;
      engine.momentPlace = (rect) => { const b = window.__double.cur?.box; if (b) b.style.borderRadius = `${rect.radius ?? 0}px`; return place(rect); };
      // الجوال: الطبقة نفسها تكبر وتلف إلى العرض، ثم يتسلمها مشغّل أندرويد على الإطار نفسه (MomentPlayer.kt)
      const play = raw.play;
      engine.play = async (args) => {
        const b = window.__double.cur?.box;
        if (!args.fromMoment || !b) return play(args);
        const r = b.getBoundingClientRect(); const W = innerWidth, H = innerHeight;
        const { run, DUR, EASE } = await import('/v35/motion-system.js');
        const dim = document.createElement('div'); dim.className = '__dim'; dim.style.cssText = 'position:fixed;inset:0;z-index:10000;background:#000'; document.body.append(dim);
        run(dim, [{ opacity: 0 }, { opacity: 1 }], { duration: DUR.big, easing: EASE.move, fill: 'both' });
        Object.assign(b.style, { left: `${(W - H) / 2}px`, top: `${(H - W) / 2}px`, width: `${H}px`, height: `${W}px`, borderRadius: '0' });
        const s = r.width / H;
        run(b, [{ transform: `translate(${r.left + r.width / 2 - W / 2}px, ${r.top + r.height / 2 - H / 2}px) scale(${s}, ${r.height / W})`, borderRadius: `${18 / s}px` }, { transform: 'rotate(90deg)', borderRadius: '0px' }], { duration: DUR.expand, easing: EASE.move, fill: 'both' });
        b.style.transform = 'rotate(90deg)';
        await window.VantaraDesktop.playbackCommand({ session: args.session, command: 'pause', value: false });
        return true;
      };
    } else { const { installDesktopPlayer } = await import('/desktop/player.js'); installDesktopPlayer({ engine }); }
    for (const x of window.__early ?? []) if (!x.gone) x.h = engine.addListener(x.n, x.f);
    window.VantaraDesktopBridges = { AnimeEngine: engine };
  }, { phone, sources, has, delay });
}
