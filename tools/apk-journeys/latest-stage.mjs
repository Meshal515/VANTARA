/**
 * مسرح «رجوع بعد غياب» (30 ديسمبر 2026): القشرة الحقيقية (mountV35) ومخزن الجهاز الحقيقي (SQLite في أندرويد) داخل
 * WebView، وخادم في الذاكرة بعقد `/v1/latest/*` نفسه وبزمن شبكة. الجهاز يحمل أحداثًا عمرها فوق 5 أيام، والخادم يحمل ما
 * كشفه الأعضاء في غيابه. لا مصادر مثبتة، فكل جديد على الشاشة وصل من الخادم.
 * `offline`: الخادم لا يرد، فما يظهر محفوظ على الجهاز وحده. والتشغيلة بعدها بـ`userId` نفسه هي عودة صاحبه.
 * تُرسل للصفحة كما هي: لا تعتمد على شيء خارجها.
 */
export async function returnAfterAbsence({ visibleSrc, count = 1500, latencyMs = 150, timeoutMs = 15_000, userId = `returning-${Date.now()}`, offline = false }) {
  const visible = eval(visibleSrc);
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const DAY = 86_400_000, now = Date.now();
  const TEAMX = 'eu.kanade.tachiyomi.extension.ar.teamx';
  const event = (title, number, at) => ({ id: `ext:${title.toLowerCase()}|c:${number}`, work: `ext:${title.toLowerCase()}`, section: 'manga', kind: 'chapter', season: null, number, title, at, publishedAt: at, firstSeenAt: at, observedAdvance: true, sources: [{ s: TEAMX }] });
  const shared = Array.from({ length: count }, (_, i) => event(`Journey Work ${i + 1}`, 12, now - 5 * 60_000 - i * Math.floor((5 * DAY) / count)));
  const newest = shared[0].title;
  const server = { requests: 0, latest: 0 };
  const page = (before) => {
    const from = before ? count - before + 1 : 0; // المعرّفات count..1 من الأحدث
    const rows = shared.slice(from, from + 500);
    return { v: 2, events: rows.map(({ sources, publishedAt, firstSeenAt, observedAdvance, ...e }) => ({ ...e, dated: true, sources: sources.map((s) => s.s) })), newest: rows.length ? count - from : null, oldest: rows.length ? count - from - rows.length + 1 : null, more: from + rows.length < count };
  };
  const translation = async (path) => {
    server.requests += 1;
    await wait(latencyMs);
    if (offline) return null;
    const url = new URL(path, 'https://journey.invalid');
    if (url.pathname === '/v1/latest/signals') { server.latest += 1; return { status: 200, body: page(Number(url.searchParams.get('before')) || 0) }; }
    if (url.pathname === '/v1/latest/backup') return { status: 200, body: { order: 'new', payload: { v: 2, events: [] }, next: null, checkpoint: '0|' } };
    if (url.pathname === '/v1/latest/collector-policy') return { status: 200, body: { mode: 'manga-local', updatedAt: 0, active: { anime: true, cinema: true } } };
    if (url.pathname === '/v1/updates') return { status: 200, body: { events: [], next: null } };
    if (url.pathname === '/v1/source-latest') return { status: 200, body: { sources: [] } };
    return { status: 200, body: { rows: [], groups: [] } };
  };
  const serverId = 'journey-latest';
  const { openLatestStore } = await import('/lib/latest-store.js');
  const store = openLatestStore({ account: `${serverId}:${userId}` });
  await store.putEvents(Array.from({ length: 40 }, (_, i) => event(`Old Work ${i + 1}`, 3, now - 5 * DAY - 3_600_000 - i * 60_000)), { origin: 'friend' });
  await store.setMeta('backup.restored.v3', { at: 1, count: 0 });
  localStorage.setItem('vantara.experience.v1', JSON.stringify({ v: 2, unifyContent: false }));
  localStorage.setItem('vantara.section', 'manga');
  const listeners = new Set();
  const sync = {
    user: { userId, displayName: 'Journey' }, serverId, localMode: false, signedIn: true, ready: Promise.resolve(),
    rows: () => [], row: () => null, onChange: (fn) => { listeners.add(fn); return () => listeners.delete(fn); }, enqueue: () => 'op',
    translation, supports: () => false, latestSnapshots: async () => ({ sources: [] }), presence: async () => [], stats: async () => ({}), insights: async () => ({}),
    topWorks: async () => [], privacyCapability: async () => ({}), authorizationHeader: null, refreshSession: async () => {}, attachNativeLinkBridge() {},
  };
  // التطبيق على المحاكي واقف على الترحيب، وهو يغطي كل شيء: لا يُرى في الاستعمال الحقيقي بعد الدخول
  const hidden = [...document.body.children].filter((n) => n.tagName !== 'SCRIPT');
  hidden.forEach((n) => { n.dataset.stageDisplay = n.style.display; n.style.display = 'none'; });
  const host = document.createElement('div');
  document.body.append(host);
  const { mountV35 } = await import('/v35/shell.js');
  // علامات الزمن: كل نداء للمخزن (مدته على الجسر وما كتبه)، وكل طلب، وكل انشغال طويل للخيط، وملف الأسماء، وكل رسم للقسم
  const trace = [];
  let start = performance.now();
  const mark = (what, from) => { if (trace.length < 80) trace.push(`${Math.round((from ?? performance.now()) - start)} ${what}${from == null ? '' : ` ${Math.round(performance.now() - from)}ms`}`); };
  const plugins = globalThis.Capacitor?.Plugins, native = plugins?.LatestStore;
  if (native) {
    const wrapped = { call: async (request) => {
      const from = performance.now(), a = request.args ?? {};
      const size = (a.events ?? a.marks ?? a.works ?? a.rows)?.length;
      try { return await native.call(request); } finally { mark(`${request.method}${a.key ? `(${a.key})` : ''}${a.section ? `(${a.section})` : ''}${size == null ? '' : `×${size}`}`, from); }
    } };
    globalThis.Capacitor.Plugins = new Proxy(plugins, { get: (t, k) => (k === 'LatestStore' ? wrapped : t[k]) });
  }
  sync.translation = async (path) => { const from = performance.now(); try { return await translation(path); } finally { mark(`طلب ${path.split('&')[0]}`, from); } };
  const fetched = globalThis.fetch;
  globalThis.fetch = async (...args) => { const from = performance.now(); try { return await fetched.apply(globalThis, args); } finally { mark(`ملف ${String(args[0]?.url ?? args[0]).split('?')[0].slice(-40)}`, from); } };
  const busy = globalThis.PerformanceObserver?.supportedEntryTypes?.includes('longtask') ? new PerformanceObserver((list) => { for (const e of list.getEntries()) if (e.duration >= 80 && trace.length < 80) trace.push(`${Math.round(e.startTime - start)} الخيط مشغول ${Math.round(e.duration)}ms`); }) : null;
  busy?.observe({ type: 'longtask' });
  start = performance.now();
  const shell = mountV35({ sync, mount: (n) => host.replaceChildren(n), go: async () => {}, friends: () => [], presence: async () => [], version: 'journey', switchAccount() {}, openReader() {} }, { page: 'home' });
  const readyMs = Math.round(performance.now() - start);
  const out = { readyMs, oldMs: null, firstMs: null, newestMs: null, latestRequests: null, when: null };
  const strip = () => host.querySelector('section[data-kind="recent"]');
  let painted = '';
  const text = (n) => n?.textContent.replace(/\s+/g, ' ').trim() ?? '';
  const looking = () => (offline ? out.oldMs == null : out.newestMs == null);
  // رُسمت ولا تُرى: ما الذي يخفيها؟ يُكتب في السجل كلما تغيّر
  let hiddenBy = '';
  const whyHidden = (node) => {
    const name = (n) => `${n.tagName.toLowerCase()}${n.id ? `#${n.id}` : ''}.${String(n.className?.baseVal ?? n.className).split(' ').slice(0, 2).join('.')}`;
    for (let n = node; n && n.nodeType === 1; n = n.parentElement) { const c = getComputedStyle(n); if (c.display === 'none' || c.visibility === 'hidden' || Number(c.opacity) < 0.05) return `${name(n)} ${c.display === 'none' ? 'display' : c.visibility === 'hidden' ? 'visibility' : `opacity ${c.opacity}`} (${n.getAnimations().map((x) => `${x.playState}@${Math.round(x.currentTime ?? -1)}`).join() || 'بلا حركة'})`; }
    const r = node.getBoundingClientRect(); if (r.width < 4 || r.height < 4 || r.bottom <= 0 || r.top >= innerHeight) return `خارج الشاشة ${Math.round(r.top)}..${Math.round(r.bottom)} من ${innerHeight}`;
    const top = document.elementFromPoint(r.left + r.width / 2, Math.min(r.top + r.height / 2, innerHeight - 1)); return top ? `تحت ${name(top)}` : 'لا شيء عند مركزها';
  };
  while (performance.now() - start < timeoutMs && looking()) {
    const card = strip()?.querySelector('.card-strip')?.firstElementChild;
    if (text(card) !== painted) { painted = text(card); mark(`رسم «${painted.slice(0, 24)}»`); }
    if (card) {
      // القسم يُرفع لأعلى الشاشة بإخفاء ما فوقه، لا بالتمرير: التمرير يُحسب يدًا على الشاشة فيؤجل الرسم عمدًا، ومن فتح
      // للتو لم يلمس شيئًا
      if (!visible(card)) for (let n = strip(); n && n !== host; n = n.parentElement) for (let p = n.previousElementSibling; p; p = p.previousElementSibling) if (p.tagName !== 'STYLE') p.style.display = 'none';
      const why = visible(card) ? '' : whyHidden(card);
      if (why !== hiddenBy) { hiddenBy = why; mark(why ? `مخفية: ${why}` : 'ظهرت'); }
      if (visible(card)) {
        const at = Math.round(performance.now() - start) - readyMs;
        out.firstMs ??= at;
        if (out.oldMs == null && /old work/i.test(text(card))) out.oldMs = at;
        if (text(card).toLowerCase().includes(newest.toLowerCase())) { out.newestMs = at; out.when = text(card); }
        out.first = text(card);
      }
    }
    await wait(30);
  }
  busy?.disconnect();
  out.trace = trace.splice(0).sort((a, b) => Number.parseInt(a, 10) - Number.parseInt(b, 10));
  // شاشة «آخر التحديثات» نفسها
  const open = strip()?.querySelector('.section-head button');
  out.page = null;
  if (open) {
    open.click();
    for (let i = 0; i < 60 && !out.page; i += 1) { const card = host.querySelector('.up-card'); if (card && visible(card)) out.page = card.textContent.replace(/\s+/g, ' ').trim(); await wait(50); }
  }
  for (let i = 0; i < 200 && !offline && (await store.stats()).events < count + 40; i += 1) await wait(50);
  out.stored = (await store.stats()).events;
  out.latestRequests = server.latest;
  window.__latestStage = { end() { globalThis.fetch = fetched; if (native) globalThis.Capacitor.Plugins = plugins; shell.destroy?.(); host.remove(); hidden.forEach((n) => { n.style.display = n.dataset.stageDisplay ?? ''; delete n.dataset.stageDisplay; }); } };
  return out;
}
export const endReturn = () => { window.__latestStage?.end(); delete window.__latestStage; };
