/**
 * مسرح «ترجمة فصل» (30 ديسمبر 2026): القارئ الحقيقي وخط الترجمة الحقيقي ومخزن الجهاز الحقيقي، وبديلان بتوقيت يُضبط:
 * إضافة الترجمة الأصلية (كشف، تحليل، رسم، بقفل حساب واحد وأولوية كالجهاز)، وخادم الترجمة (بث سطرًا سطرًا، أو رد واحد).
 * يُستعمل في الحاسوب (tools/ui-qa/translate-chapter.mjs) وفي محاكي أندرويد (run.mjs): الصفحات والقياس نفسهما.
 * يقيس ما يراه القارئ: متى ظهر أول عربي على كل صفحة، ومتى اكتمل، وكم وقف على صفحة لم تجهز.
 * تُرسل للصفحة كما هي: لا تعتمد على شيء خارجها.
 */
export async function openTranslatedChapter({ count = 12, bubbles = 7, chapter = null, cut = false, drops = false, chapters = 1, stream = true, work = `journey-tl-${Date.now()}`, mode = null, settings = null, offline = false,
  timing = {} }) {
  const T = { quickMs: 600, analyzeMs: 2200, renderMs: 1300, slice: 250, lunaFirstMs: 2500, lunaRegionMs: 180, imageMs: 60, ...timing };
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const W = 800, H = 1200;
  const LINES = [['WAIT, IS THAT', 'REALLY HIM?', 'مهلًا، أهذا هو حقًا؟'], ['WE NEED TO LEAVE', 'BEFORE SUNRISE.', 'علينا أن نرحل قبل شروق الشمس.'], ['NO WAY.', '', 'مستحيل.'], ['I TOLD YOU NOT', 'TO OPEN THAT DOOR!', 'قلت لك ألا تفتح ذلك الباب!'], ['THE KING IS', 'WATCHING US.', 'الملك يراقبنا.'], ['THEN WE FIGHT', 'TOGETHER.', 'إذن نقاتل معًا.'], ['HAVE YOU EVER SEEN', 'A SWORD LIKE THIS?', 'هل رأيت سيفًا كهذا من قبل؟']];
  /** صفحة مرسومة هنا: لا صفحات محمية في المستودع. منطقة واحدة من كل ثلاث صفحات فوق رسم (flat:false). */
  const drawPage = async (index) => {
    const canvas = document.createElement('canvas'); canvas.width = W; canvas.height = H;
    const c = canvas.getContext('2d');
    c.fillStyle = `hsl(${(index * 47) % 360} 30% 62%)`; c.fillRect(0, 0, W, H);
    for (let i = 0; i < 26; i++) { c.fillStyle = `hsl(${(index * 47 + i * 13) % 360} 35% ${30 + (i % 5) * 9}% / .7)`; c.beginPath(); c.arc((i * 137) % W, (i * 211) % H, 40 + (i * 17) % 90, 0, 7); c.fill(); }
    const regions = [], arabic = {}, onArt = {};
    for (let b = 0; b < bubbles; b++) {
      const [one, two, ar] = LINES[(index * 3 + b) % LINES.length];
      const cx = b % 2 ? 560 : 240, cy = 110 + b * ((H - 220) / Math.max(1, bubbles - 1)), rx = 190, ry = 74;
      const flat = !(index % 3 === 2 && b === bubbles - 1);
      if (flat) { c.fillStyle = '#fff'; c.strokeStyle = '#111'; c.lineWidth = 4; c.beginPath(); c.ellipse(cx, cy, rx, ry, 0, 0, 7); c.fill(); c.stroke(); }
      c.fillStyle = flat ? '#111' : '#fff'; c.font = '700 26px sans-serif'; c.textAlign = 'center';
      c.fillText(one, cx, two ? cy - 6 : cy + 9); if (two) c.fillText(two, cx, cy + 28);
      const half = Math.max(c.measureText(one).width, c.measureText(two).width) / 2;
      const id = `r${b + 1}`;
      regions.push({ id, source: `${one} ${two}`.trim(), kind: 'speech', status: 'pending', box: [cx - half, cy - (two ? 28 : 13), cx + half, cy + (two ? 32 : 13)].map(Math.round), area: [cx - rx * 0.86, cy - ry * 0.86, cx + rx * 0.86, cy + ry * 0.86].map(Math.round), // أعرض من الكلام حتى إطار الفقاعة: الغطاء يُحسب من البكسلات ولا يصدّقها
        lines: [[cx - rx, cy - 34, cx + rx, cy + 34]].map((l) => l.map(Math.round)), words: [one, two].map((w, i) => { const x = c.measureText(w).width / 2; const y = two ? cy - 28 + i * 34 : cy - 13; return w && [cx - x, y, cx + x, y + 26].map(Math.round); }).filter(Boolean), oval: [cx, cy, rx, ry], shape: 'ellipse', flat, fill: '#ffffff', ink: '#111111', glyphHeight: 19 });
      arabic[id] = ar; onArt[id] = !flat;
    }
    // `cut`: فقاعة يقطعها الحد بين كل صفحتين، ووسط سطرها الأول عليه. القراءة المنفردة ترى نصفي جملة، والموصولة ترى الجملة
    const edges = { top: cut && index > 0, bottom: cut && index < count - 1 };
    for (const [side, cy] of [['top', 0], ['bottom', H]]) if (edges[side]) {
      c.fillStyle = '#fff'; c.strokeStyle = '#111'; c.lineWidth = 4; c.beginPath(); c.ellipse(400, cy, 210, 90, 0, 0, 7); c.fill(); c.stroke();
      c.fillStyle = '#111'; c.font = '700 26px sans-serif'; c.textAlign = 'center'; c.fillText('THIS OPERATION WAS', 400, cy + 9); c.fillText('NEVER ABOUT JUSTICE.', 400, cy + 42);
      const base = { kind: 'speech', status: 'pending', shape: 'ellipse', flat: true, fill: '#ffffff', ink: '#111111', glyphHeight: 19 };
      regions.push({ ...base, id: `half-${side}`, edge: side, source: side === 'top' ? 'NEVER ABOUT JUSTICE.' : 'THIS OPERATION WAS', box: [235, Math.max(0, cy - 14), 565, Math.min(H, cy + 46)], lines: [[235, Math.max(0, cy - 14), 565, Math.min(H, cy + 46)]], area: [230, Math.max(0, cy - 60), 570, Math.min(H, cy + 60)],
        whole: { ...base, id: `cut-${side === 'top' ? index - 1 : index}`, shared: true, source: 'THIS OPERATION WAS NEVER ABOUT JUSTICE.', box: [235, Math.max(0, cy - 14), 565, Math.min(H, cy + 46)], lines: [[235, cy - 12, 565, cy + 12], [235, cy + 20, 565, cy + 46]].map(([a, b, d, e]) => [a, Math.max(0, b), d, Math.min(H, e)]).filter((l) => l[3] > l[1]), area: [230, cy - 70, 570, cy + 70] } });
      arabic[`half-${side}`] = 'نصف جملة'; arabic[`cut-${side === 'top' ? index - 1 : index}`] = 'لم تكن هذه العملية من أجل العدالة قط.';
    }
    // `drops`: خمس فقاعات تسقط كلٌّ بسبب (بلا جواب، فارغة، أجنبية، زادت على الورقة، قاعدة قالت لا كلام)، وسادسة لم يكشفها الجهاز
    let unseen = null;
    if (drops) {
      Object.assign(regions[0], { drop: 'none' }); Object.assign(regions[1], { drop: 'blank' }); Object.assign(regions[2], { drop: 'latin' });
      Object.assign(regions[3], { drop: 'late', needsEyes: true, source: '' }); Object.assign(regions[4], { drop: 'rule', status: 'skipped:no_text', source: '!', confidence: 0.84 });
      unseen = regions.splice(6, 1)[0];
    }
    const blob = await new Promise((r) => canvas.toBlob(r, 'image/jpeg', 0.85));
    return { unseen, src: URL.createObjectURL(blob), width: W, height: H, regions, arabic, ...(cut ? { edges } : {}) };
  };
  const book = chapter ?? await Promise.all(Array.from({ length: count }, (_, i) => drawPage(i)));
  // بايتات كل صفحة فريدة (ذيل بعد نهاية JPEG): صفحة مكررة لا تأخذ ترجمة أختها من بصمتها
  const bytes = new Map();
  const pages = await Promise.all(Array.from({ length: count * chapters }, async (_, i) => {
    const page = book[i % book.length];
    if (!bytes.has(page.src)) bytes.set(page.src, fetch(page.src).then((r) => r.arrayBuffer()));
    return { ...page, src: URL.createObjectURL(new Blob([await bytes.get(page.src), `#${work}#${String(i).padStart(6, '0')}`], { type: 'image/jpeg' })) };
  }));

  // ── الجهاز البديل: قفل حساب واحد، السريع يسبق الثقيل عند حدود النداء ──
  const calls = { quick: 0, analyze: 0, render: 0, luna: 0, lunaPages: [], touches: 0, images: 0 };
  const queue = []; let computing = false;
  const pump = async () => {
    if (computing) return; computing = true;
    while (queue.length) { queue.sort((a, b) => a.rank - b.rank); const job = queue[0]; const step = Math.min(T.slice, job.left); await wait(step); job.left -= step; if (job.left <= 0) { queue.splice(queue.indexOf(job), 1); job.done(); } }
    computing = false;
  };
  const compute = (rank, ms) => new Promise((done) => { queue.push({ rank, left: ms, done }); void pump(); });
  const byPath = new Map(), files = new Map();
  let staged = 0;
  const pageOf = (path) => { const page = byPath.get(path); if (!page) throw new Error(`no page ${path}`); return page; };
  /** الصورة النهائية: الفقاعات مبيّضة والعربي عليها، بمقاس الأصل. */
  const drawFinal = async (page, plan) => {
    const img = new Image(); img.src = page.src; await img.decode();
    const canvas = document.createElement('canvas'); canvas.width = page.width; canvas.height = page.height;
    const c = canvas.getContext('2d'); c.drawImage(img, 0, 0, page.width, page.height);
    for (const r of page.regions) { const hit = plan.find((p) => p.id === r.id); if (!hit) continue; const [x1, y1, x2, y2] = r.box; c.fillStyle = r.fill ?? '#fff'; c.fillRect(x1 - 4, y1 - 4, x2 - x1 + 8, y2 - y1 + 8); c.fillStyle = r.ink ?? '#111'; c.font = `700 ${Math.round((r.glyphHeight ?? 20) * 1.35)}px 'Vantara Sans', sans-serif`; c.textAlign = 'center'; c.direction = 'rtl'; c.fillText(hit.arabic, (x1 + x2) / 2, (y1 + y2) / 2 + 9, x2 - x1 + 60); }
    return URL.createObjectURL(await new Promise((r) => canvas.toBlob(r, 'image/webp', 0.9)));
  };
  const Translation = {
    addListener: async () => ({ remove() {} }), focusPage: async () => ({}), jobProgress: async () => ({}), jobStop: async () => ({}), jobFinished: async () => ({}),
    models: async () => ({ installed: true, version: 'stage', bytes: 0, expectedBytes: 0, files: [] }),
    quickPage: async ({ path, pageHash }) => { calls.quick += 1; const page = pageOf(path); await compute(0, page.quickMs ?? T.quickMs); return { pageHash, width: page.width, height: page.height, textless: !page.regions.length, regions: page.regions.map(({ whole, ...r }) => r), ...(page.edges ? { edges: page.edges } : {}), thumbnail: 'AAAA', perf: { quickParallel: 1, thermal: state.thermal, stages: { detect: T.quickMs }, counts: {} } }; },
    ...(drops ? { quickEyes: async ({ path, ids, at }) => {
      calls.eyes = (calls.eyes ?? 0) + 1;
      const page = pageOf(path);
      await wait(120);
      const under = ({ area: [x1, y1, x2, y2] }) => at[0] >= x1 && at[0] <= x2 && at[1] >= y1 && at[1] <= y2;
      const found = ids ? page.regions.filter((r) => ids.includes(r.id)) : [...page.regions, ...(page.unseen ? [page.unseen] : [])].filter(under);
      if (at && page.unseen && found.includes(page.unseen)) { page.regions = [...page.regions, page.unseen]; page.unseen = null; }
      return { regions: found.map((r, i) => ({ ...r, lines: r.words, needsEyes: true, crop: i + 1, source: '' })), sheet: { mediaType: 'image/jpeg', data: 'AAAA', width: 10, height: 10 } };
    } } : {}),
    quickSeam: async ({ above, below }) => {
      const [up, down] = [pageOf(above.path), pageOf(below.path)];
      await compute(0, 300);
      const join = (page, side) => { const at = page.regions.findIndex((r) => r.edge === side); page.regions = page.regions.map((r, i) => (i === at ? r.whole : r)); return { width: page.width, height: page.height, regions: page.regions.map(({ whole, ...r }) => r) }; };
      return { changed: true, above: join(up, 'bottom'), below: join(down, 'top'), shared: [down.regions.find((r) => r.shared && up.regions.some((x) => x.id === r.id)).id] };
    },
    analyzePage: async ({ path }) => { calls.analyze += 1; const page = pageOf(path); await compute(3, T.analyzeMs); return { width: page.width, height: page.height, thumbnail: 'AAAA', regions: page.regions, perf: { stages: { detect: T.analyzeMs }, counts: {} } }; },
    renderPage: async ({ path, regions }) => { calls.render += 1; const page = pageOf(path); (calls.drawn ??= {})[pages.indexOf(page)] = regions.length; await compute(2, T.renderMs); const out = `/stage-final/${calls.render}`; files.set(out, await drawFinal(page, regions)); return { path: out, translated: regions.length, perf: { stages: { inpaint: T.renderMs }, counts: {} } }; },
  };
  const cap = globalThis.Capacitor;
  const realPlugins = cap?.Plugins ?? {}, realConvert = cap?.convertFileSrc;
  const fake = cap ?? (globalThis.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android' });
  fake.Plugins = new Proxy(realPlugins, { get: (t, k) => (k === 'Translation' ? Translation : t[k]) });
  fake.convertFileSrc = (p) => files.get(p) ?? realConvert?.call(fake, p) ?? p;
  // ملف الصفحة على الجهاز: يُعرف من ذيل بايتاته
  Translation.stagePage = async ({ data }) => { const path = `/stage/${++staged}`; byPath.set(path, pages[Number(atob(data.slice(-12)).slice(-6))]); return { path }; };

  // ── الخادم البديل: عقد /v1/translate/text-batch، بالبث أو بلا بث ──
  const store = new Map();
  const touches = (list) => list.filter((p) => p.regions.some((r) => r.reread === 'touch')).length;
  const pageAsked = (p) => pages[(Math.max(1, Number(p.chapterNumber) || 1) - 1) * count + p.pageIndex];
  const answer = (p) => ({ pageHash: p.pageHash, pageIndex: p.pageIndex, status: 200, body: { engine: 'stage:t9', cached: store.has(p.pageHash), summary: null, regions: p.regions.flatMap((r) => { const page = pageAsked(p); const drop = r.reread ? null : page?.regions.find((x) => x.id === r.id)?.drop; if (drop === 'none') return []; const hit = drop === 'blank' ? null : drop === 'latin' ? 'YUTA' : page?.arabic[r.id] ?? null; return { id: r.id, source: r.source, kind: 'speech', speaker: null, ...(hit && typeof hit === 'object' ? hit : { arabic: hit }) }; }) } });
  const slow = (list) => T.lunaFirstMs + list.reduce((n, p) => n + p.regions.length, 0) * T.lunaRegionMs;
  const state = { online: !offline, refuse: null, thermal: 0 };
  const translation = async (path, options = {}) => {
    const body = options.body ?? {};
    if (path === '/v1/translate/usage') return { status: 200, body: { used: 0, limit: 5000, chapters: 0, chapterLimit: 100, allowed: true, configured: true } };
    if (!path.startsWith('/v1/translate/text')) return { status: 200, body: {} };
    if (!state.online) return { status: 0, body: { error: 'offline' } };
    if (state.refuse) return { status: 503, body: { error: state.refuse } };
    const list = body.pages ?? [body];
    if (!list[0].image?.data && !body.stream) return { status: 409, body: { error: 'need_image' } };
    calls.luna += 1; calls.lunaPages.push(...list.map((p) => p.pageIndex)); calls.touches += touches(list);
    await wait(slow(list));
    if (!state.online) return { status: 0, body: { error: 'offline' } };
    const out = list.map(answer);
    list.forEach((p) => store.set(p.pageHash, true));
    return { status: 200, body: body.pages ? { pages: out } : out[0].body };
  };
  const streamCall = async (path, body, { signal } = {}) => {
    if (!state.online) return { status: 0, error: 'offline' };
    if (state.refuse) return { status: 503, error: state.refuse };
    calls.luna += 1; calls.lunaPages.push(...body.pages.map((p) => p.pageIndex)); calls.touches += touches(body.pages);
    const text = new TextEncoder();
    const out = new ReadableStream({ async start(c) {
      const send = (e) => { try { c.enqueue(text.encode(`${JSON.stringify(e)}\n`)); } catch { /* أغلقه العميل */ } };
      try {
        await wait(T.lunaFirstMs);
        for (const p of body.pages) { const a = answer(p); for (const r of a.body.regions) { if (!state.online) return c.error(new TypeError('network')); await wait(T.lunaRegionMs); const { source, speaker, ...hit } = r; send({ t: 'region', pageHash: p.pageHash, ...hit }); } store.set(p.pageHash, true); send({ t: 'page', ...a }); }
        send({ t: 'done' }); c.close();
      } catch { /* أُغلق */ }
    } });
    signal?.addEventListener?.('abort', () => {});
    return { status: 200, response: new Response(out, { headers: { 'content-type': 'application/x-ndjson' } }) };
  };

  // الترجمة ميزة خادم بمفتاح (capabilities.js): المسرح يقف على خادم فيه المفتاح
  const kept = ['vantara.residency.v1', 'vantara.translate.settings', 'vantara.reader.settings'].map((k) => [k, localStorage.getItem(k)]);
  localStorage.setItem('vantara.residency.v1', JSON.stringify({ mode: 'SERVER_ACCOUNT', serverId: 'ngm-main', accountId: 'journey', updatedAt: Date.now() }));
  localStorage.setItem('vantara.translate.settings', JSON.stringify({ enabled: true, mode: 'auto', speed: 'smart' }));
  localStorage.removeItem('vantara.translate.locked');
  if (mode || settings) localStorage.setItem('vantara.reader.settings', JSON.stringify({ ...(settings ?? {}), ...(mode ? { mode } : {}) }));
  const { openSmartReader } = await import('/v35/reader.js');
  const covers = [...document.body.children].filter((n) => n.tagName !== 'SCRIPT');
  covers.forEach((n) => { n.dataset.stageDisplay = n.style.display; n.style.display = 'none'; });
  const engine = { pages: async (_s, chapter) => { const n = Number(String(chapter?.url ?? '').split('#')[1] ?? 1); return Array.from({ length: count }, (_, i) => ({ url: `${work}/${(n - 1) * count + i}` })); }, pageImage: async (_s, page) => { calls.images += 1; const p = pages[Number(page.url.split('/').pop())]; await wait(T.imageMs); return { src: p.src }; } };
  const rows = Array.from({ length: chapters }, (_, i) => ({ number: i + 1, sourceId: 'journey', label: 'J', lang: 'en', chapter: { url: `/${work}#${i + 1}`, name: `Chapter ${i + 1}`, chapter_number: i + 1 } }));
  const sync = { user: { userId: 'journey' }, serverId: 'journey', rows: () => [], enqueue: () => 'op', translation, ...(stream ? { stream: streamCall } : {}) };

  const opened = performance.now();
  const t = () => Math.round(performance.now() - opened);
  const reader = openSmartReader({ sync, engine, mount: (n) => document.body.append(n), exit() {} }, { title: 'رحلة الترجمة', seriesRef: `ext:${work}`, rows, row: rows[0], work: { id: work, _editions: [] } });
  const scroll = reader.root.querySelector('.rd-scroll');
  /** ما على الصفحة الآن: عدد الفقاعات العربية المرسومة، وهل حلت الصورة النهائية. */
  const frames = () => [...reader.root.querySelectorAll('.rd-page')].slice(0, count);
  const read = (i) => {
    const frame = frames()[i];
    const img = frame?.querySelector(':scope > img');
    const final = Boolean(img?.classList.contains('rd-page--translated') && img.complete && img.naturalWidth);
    const shown = frame ? [...frame.querySelectorAll(':scope > .rd-tl-layer .rd-tl-texts > g')].filter((g) => g.querySelector('text')?.textContent.trim()).length : 0;
    return { final, shown, need: wanted[i].filter((r) => r.flat !== false).length, all: wanted[i].length };
  };
  /** ما له عربي فعلًا: المؤثرات والحقوق وما لم يُقرأ لا ينتظره أحد. */
  const wanted = pages.map((p) => p.regions.filter((r) => { const hit = p.arabic[r.id]; return hit && (typeof hit === 'string' || (hit.arabic && !['sfx', 'credit'].includes(hit.kind))); }));
  const seen = pages.map(() => ({ first: null, text: null, all: null, final: null }));
  let watching = true;
  const watch = () => {
    seen.forEach((s, i) => { if (s.final != null) return; const r = read(i); if (r.final) { s.final = t(); s.first ??= s.final; s.text ??= s.final; s.all ??= s.final; return; } if (r.shown || !r.need) s.first ??= t(); if (r.shown >= r.need) { s.text ??= t(); if (r.shown >= r.all) s.all ??= t(); } });
    if (watching) requestAnimationFrame(watch);
  };
  watch();
  const show = (i) => { const f = frames()[i]; if (reader.root.dataset.mode === 'paged') f.scrollIntoView({ inline: 'start', block: 'nearest', behavior: 'instant' }); else scroll.scrollTop += f.getBoundingClientRect().top - scroll.getBoundingClientRect().top; };
  const stageApi = {
    reader, scroll, pages, calls, net: state, seen, t, read, show, frames,
    /** قراءة بسرعة طبيعية: على كل صفحة `perPageMs`. `stallMs` = كم بقيت فقاعاتها إنجليزية بعد الوصول إليها، و`artMs` = كم بقي نصها الذي فوق الرسم. */
    async readThrough(perPageMs = 6000, from = 0, to = count) {
      const stops = [];
      for (let i = from; i < to; i++) { show(i); const arrived = t(); await wait(perPageMs); const late = (at) => (at != null && at <= arrived ? 0 : Math.min(perPageMs, (at ?? Infinity) - arrived)); stops.push({ page: i, stallMs: late(seen[i].text), artMs: late(seen[i].all) }); }
      return stops;
    },
    async until(check, ms = 60_000) { const end = performance.now() + ms; while (!check(stageApi) && performance.now() < end) await wait(50); return Boolean(check(stageApi)); },
    close() { watching = false; reader.destroy?.(); reader.root.remove(); covers.forEach((n) => { n.style.display = n.dataset.stageDisplay ?? ''; }); for (const [k, v] of kept) { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } if (cap) { cap.Plugins = realPlugins; cap.convertFileSrc = realConvert; } },
  };
  globalThis.__tl = stageApi;
  return { count };
}

/** فقاعة يقطعها الحد بين أول صفحتين: عربيها في الصورتين، ونصفاه يلتقيان على الحد، ولم تُسأل صفحة مرتين. */
export async function cutBubble() {
  const s = globalThis.__tl;
  const ready = await s.until((x) => x.seen[0].text != null && x.seen[1].text != null, 30_000);
  s.frames()[1].scrollIntoView({ block: 'center' });
  await new Promise((r) => setTimeout(r, 600));
  const [a, b] = s.frames().slice(0, 2).map((f) => f.querySelector('.rd-tl-texts > g[data-id="cut-0"]')?.getBoundingClientRect());
  return { ready, both: Boolean(a && b), apart: a && b ? Math.round(Math.max(Math.abs(a.top - b.top), Math.abs(a.left - b.left)) * 10) / 10 : null, halves: s.reader.root.querySelectorAll('[data-id^="half-"]').length, asked: s.calls.lunaPages.length };
}

/**
 * الرحلة نفسها على المحاكي وعلى Chromium: فصل إنجليزي يُفتح، فيُقرأ بالعربي قبل أن تجهز صورته، ثم تحل الصورة محل الفقاعات،
 * والصفحات التالية تسبق القارئ، والعودة للفصل بلا شبكة ولا محرك تعرض ما حُفظ في مخزن الجهاز الحقيقي.
 */
export async function translateJourney(page, { shot = async () => {}, press = null } = {}) {
  const work = `journey-tl-${Date.now()}`;
  const timing = { quickMs: 250, lunaFirstMs: 700, lunaRegionMs: 60, renderMs: 3500, analyzeMs: 1500 };
  await page.evaluate(openTranslatedChapter, { count: 10, work, timing });
  const first = await page.evaluate(async () => {
    const s = globalThis.__tl;
    const shown = await s.until((x) => x.seen[0].text != null, 30_000);
    // العربي على الشاشة فعلًا: حروف لها مقاس، داخل الشاشة، وليست مخفية
    const texts = [...(s.frames()[0]?.querySelectorAll('.rd-tl-texts text') ?? [])].map((t) => ({ r: t.getBoundingClientRect(), text: t.textContent, seen: t.checkVisibility?.({ opacityProperty: true, visibilityProperty: true }) ?? true }));
    const onScreen = texts.filter((t) => t.seen && t.r.width > 10 && t.r.height > 5 && t.r.bottom > 0 && t.r.top < innerHeight && t.r.left >= -1 && t.r.right <= innerWidth + 1 && /[\u0600-\u06ff]/.test(t.text));
    return { shown, at: { ...s.seen[0] }, onScreen: onScreen.length, height: Math.round(Math.min(...onScreen.map((t) => t.r.height))), final: s.read(0).final };
  });
  await shot('translate-bubbles');
  if (!first.shown || first.onScreen < 4 || first.final) throw new Error('العربي لم يظهر فوق الصفحة قبل صورتها: ' + JSON.stringify(first));
  const chapter = await page.evaluate(async () => { const s = globalThis.__tl; const done = await s.until((x) => x.seen.every((p) => p.text != null), 90_000); return { done, last: Math.max(...s.seen.map((p) => p.text ?? Infinity)), calls: { ...s.calls, lunaPages: s.calls.lunaPages.length } }; });
  if (!chapter.done || chapter.calls.lunaPages !== 10) throw new Error('نص الفصل لم يكتمل، أو طُلبت صفحة أكثر من مرة: ' + JSON.stringify(chapter));
  const swap = await page.evaluate(async () => { const s = globalThis.__tl; const done = await s.until((x) => x.seen[0].final != null, 60_000); await new Promise((r) => setTimeout(r, 500)); const img = s.frames()[0].querySelector('img'); return { done, layer: Boolean(s.frames()[0].querySelector('.rd-tl-layer')), decoded: img.naturalWidth > 0, tall: Math.round(img.getBoundingClientRect().height) }; });
  await shot('translate-final');
  if (!swap.done || swap.layer || !swap.decoded || swap.tall < 200) throw new Error('الصورة النهائية لم تحل محل الفقاعات: ' + JSON.stringify(swap));
  const next = await page.evaluate(async () => { const s = globalThis.__tl; const stops = await s.readThrough(1500, 1, 6); s.close(); return stops; });
  if (next.some((x) => x.stallMs > 0)) throw new Error('وصل القارئ لصفحة لم تجهز: ' + JSON.stringify(next));
  // العودة: الخادم مقطوع والمحرك لا يُسأل
  await page.evaluate(openTranslatedChapter, { count: 10, work, timing, offline: true });
  const back = await page.evaluate(async () => { const s = globalThis.__tl; const done = await s.until((x) => x.seen.every((p) => p.text != null), 20_000); const out = { done, ready: s.seen.filter((p) => p.text != null).length, at: Math.max(...s.seen.map((p) => p.text ?? Infinity)), luna: s.calls.luna, quick: s.calls.quick }; s.close(); return out; });
  if (!back.done || back.luna || back.quick) throw new Error('العودة للفصل لم تعرض المحفوظ وحده: ' + JSON.stringify(back));
  // ما سقط يُراجع وحده، وما لم يره الجهاز بضغطة مطوّلة. `press(x, y)`: إصبع حقيقي على الشاشة، بوحدات CSS
  await page.evaluate(openTranslatedChapter, { count: 6, bubbles: 7, drops: true, work: `${work}-left`, settings: { mode: 'vertical' }, timing: { ...timing, renderMs: 800 } });
  const left = await page.evaluate(reviewedAlone);
  if (!left.final || !left.arabic || left.analyze || !(left.drawnFirst < 6)) throw new Error('الصورة انتظرت المراجعة، أو كلام بقي أجنبيًا: ' + JSON.stringify(left));
  let touch = null;
  if (press) {
    const at = await page.evaluate(unseenBubble);
    const held = async (ms) => { await page.evaluate(watchMark); await press(at.x, at.y, ms); return page.evaluate(markSeen); };
    // رُفع الإصبع قبل ثانية ونصف: ظهر التحديد ثم اختفى، ولا شيء غيره
    const short = await held(1200);
    touch = { short, long: null, tries: 0 };
    await shot('translate-press-short');
    if (!short.seen || !short.tight || short.left || short.asked || short.arabic) throw new Error('ضغطة 1.2 ث يجب أن تحدد النص ولا تفعل غير ذلك: ' + JSON.stringify(short));
    // المحاكي قد يؤخر بداية اللمسة عن نهايتها مئة مللي ثانية: تُعاد، ولا يُقبل أقل من ثانية ونصف
    while (touch.tries < 3 && !touch.long?.arabic) { touch.tries += 1; touch.long = await held(1600); }
    await shot('translate-press');
    if (!touch.long.seen || !touch.long.arabic || touch.long.left || touch.long.asked !== 1) throw new Error('ضغطة 1.6 ث لم تترجم ما تحتها: ' + JSON.stringify(touch));
  }
  await page.evaluate(() => globalThis.__tl.close());
  // حد صورتين يقطع فقاعة: جملة واحدة على الصورتين
  await page.evaluate(openTranslatedChapter, { count: 3, bubbles: 3, cut: true, work: `${work}-cut`, settings: { mode: 'vertical' }, timing: { ...timing, renderMs: 60_000 } });
  const cut = await page.evaluate(cutBubble);
  await shot('translate-cut');
  await page.evaluate(() => globalThis.__tl.close());
  if (!cut.ready || !cut.both || cut.apart > 1.5 || cut.halves || cut.asked !== 3) throw new Error('فقاعة على حد صورتين لم تُكتب جملة واحدة عليهما: ' + JSON.stringify(cut));
  return { first: first.at, chapterTextMs: chapter.last, finalMs: swap.done, back, cut, left, touch };
}

/** بلا أي لمسة: الصورة تُرسم بما وصل ولا تنتظر، ثم يُضاف ما فات فوقها: كل ما كشفه الجهاز صار عربيًا. */
export async function reviewedAlone() {
  const s = globalThis.__tl;
  const from = performance.now();
  const final = await s.until((x) => x.read(0).final, 30_000);
  const finalMs = Math.round(performance.now() - from);
  const drawnFirst = s.calls.drawn?.[0];
  const arabic = await s.until((x) => x.read(0).final && (x.read(0).shown === 6 - drawnFirst || x.read(0).shown === 5 || x.calls.drawn[0] === 6), 30_000);
  return { arabic, final, finalMs, addedMs: Math.round(performance.now() - from), drawnFirst, asked: s.calls.lunaPages.length, analyze: s.calls.analyze };
}
/** يراقب كل إطار: هل ظهر التحديد فعلًا، وهل هو على النص لا على فقاعته كلها؟ */
export function watchMark() {
  const s = globalThis.__tl;
  const log = (s.mark = { on: true, seen: false, tight: false, asked: s.calls.touches });
  const bubble = s.frames()[0].querySelector(':scope > img').getBoundingClientRect().width * (370 / 800);
  const tick = () => {
    const node = s.frames()[0]?.querySelector(':scope > .rd-tl-mark');
    if (node && Number(getComputedStyle(node).opacity) > 0.9) {
      const r = node.querySelector('.rd-tl-mark-fill').getBoundingClientRect();
      log.seen = r.width > 20 && r.height > 8 && r.bottom > 0 && r.top < innerHeight;
      log.tight = r.width < bubble;
    }
    if (log.on) requestAnimationFrame(tick);
  };
  tick();
}
/** بعد رفع الإصبع: ما ظهر، وما بقي، وكم سؤالًا زاد. */
export async function markSeen() {
  const s = globalThis.__tl;
  const arabic = () => s.calls.drawn?.[0] === 7 || Boolean(s.frames()[0].querySelector(':scope > .rd-tl-layer [data-id="r7"] text')?.textContent.trim());
  await s.until(() => s.mark.asked < s.calls.touches, 1500);
  if (s.mark.asked < s.calls.touches) await s.until(arabic, 15_000);
  await new Promise((r) => setTimeout(r, 500));
  s.mark.on = false;
  return { seen: s.mark.seen, tight: s.mark.tight, left: Boolean(document.querySelector('.rd-tl-mark')), asked: s.calls.touches - s.mark.asked, arabic: arabic() };
}
/** موضع الفقاعة السابعة على الشاشة، التي لم يكشفها الجهاز. */
export async function unseenBubble() {
  const s = globalThis.__tl;
  const img = s.frames()[0].querySelector(':scope > img');
  s.scroll.scrollTop = 0;
  const k = img.getBoundingClientRect().width / 800;
  s.scroll.scrollTop = Math.max(0, img.getBoundingClientRect().top + 1090 * k - innerHeight / 2);
  await new Promise((r) => setTimeout(r, 700));
  const r = img.getBoundingClientRect();
  return { x: r.left + 240 * k, y: r.top + 1090 * k };
}

/** شاشة المفتاح الحقيقية فوق الإضافة الأصلية الحقيقية: مفتاح بشكل صحيح لا وجود له. الشبكة قد ترفضه أو لا تصل، ولا يُحفظ في الحالين. */
export async function pasteWrongKey({ key, visibleSrc }) {
  const visible = eval(visibleSrc);
  const { createTranslationKey } = await import('/v35/shell/translation-key.js');
  const host = document.createElement('div');
  host.id = 'journeyKey';
  host.className = 'v35 sheet';
  host.style.cssText = 'position:fixed;inset:0;z-index:2000;overflow:auto;background:#0b0b0b;padding:16px';
  document.body.append(host);
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; };
  createTranslationKey({ el, toast() {}, sync: { localMode: true, user: null, rows: () => [] }, openSheet: (build) => build(host) }).open();
  const until = async (check, ms) => { const end = Date.now() + ms; while (!check() && Date.now() < end) await new Promise((r) => setTimeout(r, 100)); return Boolean(check()); };
  await until(() => host.querySelector('input[type="password"]'), 10_000);
  const input = host.querySelector('input[type="password"]');
  const field = Boolean(input) && visible(input);
  if (input) input.value = key;
  [...host.querySelectorAll('button')].find((b) => b.textContent.includes('احفظ المفتاح'))?.click();
  const said = await until(() => { const p = host.querySelector('[role="alert"]'); return p && !p.hidden && p.textContent.length > 10; }, 45_000);
  const left = document.documentElement.outerHTML.includes(key) || [...document.querySelectorAll('input')].some((i) => i.value.includes(key));
  return { field, said, message: host.querySelector('[role="alert"]')?.textContent ?? null, left, set: Boolean((await globalThis.Capacitor.Plugins.Translation.translationKey()).set) };
}
