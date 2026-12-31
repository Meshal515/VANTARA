// حزام التطبيق الكامل: index.html وapp.js الحقيقيان في Chromium، بجسر أصلي بديل (Capacitor) فيه مصدر مانجا ومصدر أنمي
// ومدير مستودعات. الفرق عن rig.mjs: هناك القشرة وحدها بمزامنة بديلة، وهنا الإقلاع والحساب المحلي والمزامنة والمرآة والتخزين
// كما تعمل على الجهاز، فتبقى الحالة بعد إعادة التشغيل. الجسر البديل لا يثبت سلوك Kotlin ولا WebView أندرويد.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { WEB, anilistFixture, cinemetaFixture } from './rig.mjs';

const { chromium } = await import(process.env.VANTARA_PLAYWRIGHT_MODULE || 'playwright');
const TYPES = { '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.html': 'text/html', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json', '.webp': 'image/webp', '.jpg': 'image/jpeg' };
const art = (w, h, hue, text = '') => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><rect width="${w}" height="${h}" fill="hsl(${hue} 45% 35%)"/><circle cx="${w / 2}" cy="${h * 0.4}" r="${Math.min(w, h) * 0.22}" fill="#fff" fill-opacity=".55"/><text x="50%" y="90%" fill="#fff" font-size="${Math.round(w / 9)}" text-anchor="middle">${text}</text></svg>`;

/** يُحقن قبل أي سكربت: منصة أندرويد بديلة. الحالة (المستودعات والإضافات) تبقى في localStorage كما تبقى على الجهاز. */
const NATIVE = ({ installed, sourceDelay }) => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const o = location.origin;
  const KEY = '__fake.native';
  const st = JSON.parse(localStorage.getItem(KEY) ?? 'null') ?? { repos: [], installed: installed ? ['fx.alpha', 'fx.beta'] : [] };
  const save = () => localStorage.setItem(KEY, JSON.stringify(st));
  save();
  const calls = (window.__native = { calls: [], offline: false, fail: {}, challenge: {}, silent: false, delay: sourceDelay });
  const SOURCES = [{ pkg: 'fx.alpha', id: 'fx.alpha', label: 'مصدر ألف', lang: 'ar', warning: 'SAFE' }, { pkg: 'fx.beta', id: 'fx.beta', label: 'Beta Scans', lang: 'en', warning: 'SAFE' }];
  const manga = (n) => ({ url: `/m/${n}`, title: `Fixture Work ${n}`, thumbnailUrl: `${o}/__art/cover-${n}.svg`, author: 'Writer A', description: 'A fixture synopsis used by the app rig. '.repeat(5), genre: 'Action, Fantasy', status: 1, memo: '' });
  const list = (from, count = 20) => Array.from({ length: count }, (_, i) => manga(from + i));
  const chapters = (n) => { const total = 20 + n; const now = Date.now(); return Array.from({ length: total }, (_, i) => ({ url: `/m/${n}/c/${total - i}`, name: `الفصل ${total - i}`, chapterNumber: total - i, dateUpload: now - (i * 7 + 1) * 86400000, scanlator: 'Fixture' })); };
  const guard = (name, fn) => async (args = {}) => {
    calls.calls.push({ name, at: performance.now(), sourceId: args.sourceId ?? null });
    await wait(calls.delay);
    if (calls.offline) throw Object.assign(new Error('Unable to resolve host "fixture"'), { code: 'NETWORK' });
    // موقع يطلب تحققًا: كما يرميه المحرك الأصلي، ويبقى مسجّلًا حتى تنجح صفحة التحقق
    if (calls.challenge[args.sourceId]) throw Object.assign(new Error('الموقع يطلب تحققًا'), { code: 'VERIFICATION_REQUIRED', data: { verificationHost: calls.challenge[args.sourceId] } });
    if (calls.fail[name]) throw Object.assign(new Error(calls.fail[name]), { code: 'SOURCE' });
    return fn(args);
  };
  const local = (fn) => async (args = {}) => fn(args);
  const ext = (s) => ({ pkg: s.pkg, name: s.label, version: '1.0', versionCode: 1, lang: s.lang, nsfw: false, sources: [s.label] });
  const ExtensionEngine = {
    sources: local(() => ({ sources: SOURCES.filter((s) => st.installed.includes(s.pkg)).map((s) => ({ ...s, user: true, enabled: true, ready: true, version: '1.0', installedVersion: '1.0', artifactPresent: true })) })),
    prepare: guard('prepare', () => ({ ok: true })),
    popular: guard('popular', ({ page }) => ({ mangas: list(1 + (page - 1) * 20), hasNextPage: page < 3, page })),
    catalogue: guard('catalogue', ({ page }) => ({ mangas: list(1 + (page - 1) * 20), hasNextPage: page < 3, page })),
    latest: guard('latest', ({ page }) => ({ mangas: list(1 + (page - 1) * 20), hasNextPage: page < 3, page })),
    genre: guard('genre', () => ({ mangas: list(1), hasNextPage: false, page: 1 })),
    search: guard('search', ({ query }) => { const q = String(query).toLowerCase(); return { mangas: list(1, 40).filter((m) => m.title.toLowerCase().includes(q)), hasNextPage: false, page: 1 }; }),
    series: guard('series', ({ manga: m }) => { const n = Number(String(m.url).split('/').pop()); return { manga: manga(n), chapters: chapters(n) }; }),
    chapters: guard('chapters', ({ manga: m }) => ({ chapters: chapters(Number(String(m.url).split('/').pop())) })),
    pages: guard('pages', ({ chapter }) => ({ pages: Array.from({ length: 8 }, (_, i) => ({ index: i, url: `${chapter.url}/p/${i}` })) })),
    image: guard('image', ({ page }) => ({ path: `${o}/__art/page${page.url.replaceAll('/', '-')}.svg` })),
    cover: guard('cover', ({ url }) => ({ path: url })),
    clearImageCache: local(() => ({ ok: true })),
    setVisibleBuiltins: local(() => ({})),
    migrateBuiltins: local(() => ({ migrated: [], failed: [] })),
    repos: local(() => ({ repos: st.repos, installed: SOURCES.filter((s) => st.installed.includes(s.pkg)).map((s) => ({ ...ext(s), repo: st.repos[0]?.url ?? null, enabled: true })) })),
    addRepo: guard('addRepo', ({ url }) => { const repo = { url, name: 'Fixture Repo', fingerprint: 'ab'.repeat(32) }; if (!st.repos.some((r) => r.url === url)) st.repos.push(repo); save(); return { repo, extensions: SOURCES.length }; }),
    removeRepo: guard('removeRepo', ({ url }) => { st.repos = st.repos.filter((r) => r.url !== url); save(); return { ok: true }; }),
    repoIndex: guard('repoIndex', () => ({ extensions: SOURCES.map((s) => ({ ...ext(s), installed: st.installed.includes(s.pkg) ? '1.0' : null })) })),
    installExtension: guard('installExtension', ({ pkg }) => { if (!st.installed.includes(pkg)) st.installed.push(pkg); save(); return { ok: true, pkg }; }),
    uninstallExtension: guard('uninstallExtension', ({ pkg }) => { st.installed = st.installed.filter((p) => p !== pkg); save(); return { ok: true }; }),
    enableExtension: local(() => ({ ok: true })),
  };
  const events = () => { const by = new Map(); return { addListener: (name, fn) => { if (!by.has(name)) by.set(name, new Set()); by.get(name).add(fn); return Promise.resolve({ remove: async () => { by.get(name).delete(fn); } }); }, emit: (name, e) => { for (const fn of by.get(name) ?? []) fn(e); }, count: () => [...by.values()].reduce((n, s) => n + s.size, 0) }; };
  const app = events();
  const anime = events();
  // المشغّل كما يبلّغ Kotlin: موضع أثناء التشغيل ثم الأخير عند الإغلاق (حدث playback). `silent`: الواجهة ماتت خلفه فلا حدث
  const played = (a) => {
    (window.__opened ??= []).push(a);
    const at = (position, more = {}) => anime.emit('playback', { animeId: a.animeId, episode: a.episode, position, duration: 1440000, watchedRatio: position / 1440000, ...more });
    if (!calls.silent) setTimeout(() => { at(590000); at(600000, { final: true, leaving: true }); }, 50);
    return { ok: true, started: true, reason: 'closed', positionMs: 600000, durationMs: 1440000 };
  };
  const AnimeEngine = {
    addListener: anime.addListener,
    configure: async () => ({ ok: true }),
    sources: async () => ({ sources: [{ id: 'fxanime', name: 'مصدر أنمي', state: 'READY', domain: 'fixture' }] }),
    search: async ({ query }) => ({ works: [{ title: query, copies: [{ sourceId: 'fxanime', url: '/a/1', title: query }] }] }),
    searchStream: async ({ query, searchId }) => { calls.calls.push({ name: 'anime.search', at: performance.now() }); setTimeout(() => { if (calls.offline) return anime.emit('searchDone', { searchId, error: 'NETWORK' }); anime.emit('searchHit', { searchId, sourceId: 'fxanime', items: [{ sourceId: 'fxanime', url: '/a/1', title: query }], ms: 5 }); anime.emit('searchDone', { searchId }); }, calls.delay); return {}; },
    cancelSearch: async () => ({}),
    episodes: async () => ({ episodes: Array.from({ length: 24 }, (_, i) => ({ number: i + 1, copies: [{ sourceId: 'fxanime', url: `/a/1/${i + 1}` }] })) }),
    prepare: async ({ session, episode }) => {
      calls.calls.push({ name: 'anime.prepare', at: performance.now(), episode });
      const route = { id: 'r1', sourceId: 'fxanime', sourceName: 'مصدر أنمي', server: 'Fixture', quality: 1080, code: 'FX', state: 'READY', variant: 'SUB', type: 'MP4', probed: true, candidates: ['c1'] };
      anime.last = { routes: [route], done: true };
      setTimeout(() => { anime.emit('route', { session, route }); anime.emit('prepared', { session, ready: 1 }); }, calls.delay);
      return { session, routes: [route], state: 'READY' };
    },
    extend: async () => ({ added: 0 }),
    routes: async () => anime.last ?? { routes: [], done: false },
    best: async () => ({ candidate: 'c1', code: 'FX' }),
    pick: async () => ({ candidate: 'c1' }),
    open: async (a) => { return played(a); },
    play: async (a) => { return played(a); },
    close: async () => ({}), cancel: async () => ({}), warmArt: async () => ({}), status: async () => ({ sources: [] }),
  };
  window.__app = app; window.__animeEvents = anime;
  window.Capacitor = {
    isNativePlatform: () => true, getPlatform: () => 'android', convertFileSrc: (p) => p,
    Plugins: {
      ExtensionEngine, AnimeEngine,
      App: { addListener: app.addListener, getLaunchUrl: async () => null, exitApp: async () => { window.__exited = true; }, minimizeApp: async () => { window.__exited = true; } },
      SystemUi: { deviceId: async () => ({ id: 'fixture-device-0001' }), immersive: async () => ({}), mainThreadStalls: async () => ({}) },
      // سجل مواضع المشاهدة كما في WatchJournal.kt: يبقى على «القرص» حتى تقرّه الواجهة
      FollowTime: {
        addListener: async () => ({ remove: async () => {} }), pending: async () => ({ items: [] }), acknowledge: async () => ({}), reader: async () => ({}),
        watched: async ({ userId }) => ({ items: JSON.parse(localStorage.getItem('__fake.watched') ?? '[]').filter((x) => x.userId === userId) }),
        watchedDone: async ({ ids }) => { localStorage.setItem('__fake.watched', JSON.stringify(JSON.parse(localStorage.getItem('__fake.watched') ?? '[]').filter((x) => !ids.includes(x.id)))); },
      },
      Verification: {
        addListener: async () => ({ remove: async () => {} }),
        pending: async () => ({ pending: Object.entries(calls.challenge).map(([sourceId, host]) => ({ host, sourceId, state: 'required' })) }),
        begin: async ({ host }) => { calls.calls.push({ name: 'verify', at: performance.now(), host }); for (const [id, h] of Object.entries(calls.challenge)) if (h === host) delete calls.challenge[id]; return { host, state: 'verified' }; },
      },
      Haptics: { impact: async () => ({}), selectionChanged: async () => ({}) },
    },
  };
};

/**
 * عدّاد الموارد: ما يُنشأ على window وdocument والمراقبات والمؤقتات المتكررة وروابط blob ولم يُزل، ومن أين أُنشئ.
 * window.__live() يعيد خريطة «النوع · الملف:السطر» → العدد الحي الآن.
 */
export const LEAKS = () => {
  const live = new Map(); let seq = 0;
  const where = () => { const l = (new Error().stack ?? '').split('\n').slice(3).find((s) => /https?:/.test(s) && !/__leak/.test(s)) ?? ''; return (/https?:\/\/[^/]+(\/[^)\s]+?):\d+\)?$/.exec(l)?.[1] ?? l.trim()); };
  const add = (key, kind) => { live.set(key, `${kind} · ${where()}`); };
  for (const [name, target] of [['window', window], ['document', document], ...(window.visualViewport ? [['visualViewport', window.visualViewport]] : []), ['matchMedia', MediaQueryList.prototype]]) {
    const on = target.addEventListener, off = target.removeEventListener; const ids = new WeakMap();
    const id = (fn) => { if (!ids.has(fn)) ids.set(fn, ++seq); return ids.get(fn); };
    const cap = (o) => (typeof o === 'object' && o ? Boolean(o.capture) : Boolean(o));
    target.addEventListener = function (type, fn, o) {
      if (fn && !(name !== 'matchMedia' && this && this !== target)) {
        const key = `${name}:${type}:${id(fn)}:${cap(o)}`;
        if (!live.has(key)) add(key, `${name} ${type}`);
        if (typeof o === 'object' && o?.signal) o.signal.addEventListener('abort', () => live.delete(key), { once: true });
        if (typeof o === 'object' && o?.once) on.call(target, type, () => live.delete(key), { once: true, capture: cap(o) });
      }
      return on.call(this ?? target, type, fn, o);
    };
    target.removeEventListener = function (type, fn, o) { if (fn) live.delete(`${name}:${type}:${id(fn)}:${cap(o)}`); return off.call(this, type, fn, o); };
  }
  const si = window.setInterval, ci = window.clearInterval;
  window.setInterval = (fn, ...a) => { const t = si(fn, ...a); add(`int:${t}`, 'interval'); return t; };
  window.clearInterval = (t) => { live.delete(`int:${t}`); ci(t); };
  // المؤقت الواحد الذي يعيد جدولة نفسه يُرى هنا: يبقى حيًّا بعد انتظار أطول من مدته
  const st = window.setTimeout, ct = window.clearTimeout;
  window.setTimeout = (fn, ms, ...a) => { const t = st((...x) => { live.delete(`to:${t}`); return typeof fn === 'function' ? fn(...x) : undefined; }, ms, ...a); add(`to:${t}`, `timeout ${ms ?? 0}ms`); return t; };
  window.clearTimeout = (t) => { live.delete(`to:${t}`); ct(t); };
  for (const k of ['IntersectionObserver', 'ResizeObserver', 'MutationObserver']) {
    const Base = window[k];
    window[k] = class extends Base {
      #n = new Map(); #id = ++seq;
      observe(el, ...r) { const key = `${k}:${this.#id}`; if (!live.has(key)) add(key, k); return super.observe(el, ...r); }
      disconnect() { live.delete(`${k}:${this.#id}`); return super.disconnect(); }
    };
  }
  const co = URL.createObjectURL, ro = URL.revokeObjectURL;
  URL.createObjectURL = (b) => { const u = co.call(URL, b); add(`blob:${u}`, 'blob'); return u; };
  URL.revokeObjectURL = (u) => { live.delete(`blob:${u}`); ro.call(URL, u); };
  window.__live = () => { const out = {}; for (const v of live.values()) out[v] = (out[v] ?? 0) + 1; return out; };
};

export async function launchApp({ viewport = { width: 390, height: 844 }, installed = true, sourceDelay = 60, rate = 1, leaks = false, webgl = !process.env.NO_WEBGL, native = true, touch = true } = {}) {
  const server = createServer(async (req, res) => {
    try {
      const p = new URL(req.url, 'http://local').pathname;
      const m = /^\/__art\/(cover|banner|wide|still|logo|page)(.*)\.svg$/.exec(p);
      if (m) {
        const [w, h] = { cover: [460, 690], banner: [1900, 600], wide: [1920, 1080], still: [640, 360], logo: [600, 200], page: [800, 1400] }[m[1]];
        res.setHeader('Content-Type', 'image/svg+xml'); res.setHeader('Cache-Control', 'max-age=3600'); res.setHeader('Access-Control-Allow-Origin', '*');
        return res.end(art(w, h, [...p].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 360, 7), m[2].replaceAll('-', ' ')));
      }
      // خادم Capacitor المحلي (WebViewLocalServer، html5mode) يعيد index.html بـ200 لأي مسار بلا امتداد، وبأي طريقة: نداء نسبي
      // لخادم غير موجود يبدو ناجحًا داخل الـAPK، فيُقاس هنا كما هو هناك
      const file = p.split('/').at(-1).includes('.') ? p : '/index.html';
      const body = await readFile(path.join(WEB, file));
      res.setHeader('Content-Type', TYPES[path.extname(file)] ?? 'application/octet-stream');
      res.end(body);
    } catch { res.statusCode = 404; res.end(); }
  }).listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch({ args: ['--no-sandbox', '--enable-precise-memory-info'] });
  const context = await browser.newContext({ viewport, hasTouch: touch, isMobile: touch, deviceScaleFactor: 1, locale: 'ar-SA', serviceWorkers: 'block' });
  if (!webgl) await context.addInitScript(() => { const g = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (t, ...a) { return /webgl/.test(t) ? null : g.call(this, t, ...a); }; });
  await context.addInitScript(() => { window.__long = []; try { new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__long.push([Math.round(e.startTime), Math.round(e.duration)]); }).observe({ type: 'longtask', buffered: true }); } catch { /* */ } });
  if (leaks) await context.addInitScript(LEAKS);
  if (native) await context.addInitScript(NATIVE, { installed, sourceDelay });
  const page = await context.newPage();
  const log = { errors: [], console: [], requests: [] };
  page.on('pageerror', (e) => log.errors.push(String(e.stack || e).slice(0, 700)));
  page.on('console', (m) => { if (m.type() === 'error' && !/ERR_FAILED|ERR_INTERNET/.test(m.text())) log.console.push(m.text().slice(0, 300)); });
  const net = { offline: false };
  await page.route((u) => !String(u).startsWith(origin) && !/^(blob|data):/.test(String(u)), async (route) => {
    const req = route.request(); const u = req.url();
    log.requests.push({ at: Date.now(), url: u, method: req.method() });
    if (net.offline) return route.abort('internetdisconnected');
    if (u.includes('graphql.anilist.co')) return route.fulfill({ json: anilistFixture(req.postData(), origin) });
    if (u.includes('cinemeta') && u.includes('strem.io')) return route.fulfill({ json: cinemetaFixture(u, origin) });
    return route.abort();
  });
  const cdp = await context.newCDPSession(page);
  if (rate > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate });
  const heap = async () => { await cdp.send('HeapProfiler.collectGarbage'); return (await cdp.send('Runtime.getHeapUsage')).usedSize / 1048576; };
  const counters = async () => { await cdp.send('HeapProfiler.collectGarbage'); return cdp.send('Memory.getDOMCounters'); };
  const setOffline = async (on) => { net.offline = on; await context.setOffline(false); await page.evaluate((v) => { if (window.__native) window.__native.offline = v; Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => !v }); window.dispatchEvent(new Event(v ? 'offline' : 'online')); }, on); };
  const close = async () => { await context.close(); await browser.close(); server.close(); };
  return { page, context, browser, origin, log, cdp, heap, counters, setOffline, net, close };
}
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
