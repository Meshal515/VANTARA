// فصل كامل بساعة وهمية: خط الصفحة (translate-line.js) وطابور Luna (translate-batch.js) حقيقيان، والصور والجهاز وOpenAI بدائل
// بأزمنة مقيسة. يجيب في ثوانٍ عن «ماذا يفعل هذا الحد بفصل من 200 صفحة على جواله؟» بلا متصفح ولا مفتاح ولا كلفة.
//   node tools/ui-qa/translate-sim.mjs [--pages 100] [--window 6] [--asking 24] [--chunk 2500] [--copy 62.7] [--read 1.6] [--limit 12] [--heat 1] [--leave 30] [--job] [--drops 0.2] [--no-review]
// `--drops`: نسبة صفحات النص التي سقطت فيها خمس فقاعات لخمسة أسباب. يعدّ نداءات المراجعة الذاتية وما بقي أجنبيًا، ويقدّر كلفتها.
// الأزمنة: الكشف من تقرير S23 (30 ديسمبر 2026: 1.00 ث لصفحة نص و0.69 بلا نص، اثنتان معًا)، وLuna من 3 فصول حقيقية من حاسوب
// (أول سطر 0.75 ث، ثم 165مث للفقاعة، ثم نظرة المحرّر 5.5-6.8 ث وهي بعد ظهور العربي)، و180مث بين نداء وآخر لأن ممر الكشف كان مشغولًا 87%).
// الرسم (0.8 ث، و3 ث لصفحة فيها نص فوق رسم) وتنزيل الصورة فرضان لم يُقاسا على جوال. `device` = ثواني عمل الممرين.
import { pathToFileURL } from 'node:url';

/** ساعة وهمية: المؤقتات والوقت كلها منها، والوعود تكمل بين كل حدث والذي بعده. */
export function virtualClock() {
  const real = { setTimeout, clearTimeout, now: Date.now, perf: performance.now };
  const flush = () => new Promise((r) => setImmediate(r));
  let t = 1_000_000;
  let seq = 0;
  const timers = new Map();
  globalThis.setTimeout = (fn, ms = 0, ...args) => { const id = ++seq; timers.set(id, { at: t + Math.max(0, Number(ms) || 0), fn, args }); return id; };
  globalThis.clearTimeout = (id) => void timers.delete(id);
  Date.now = () => Math.round(t);
  performance.now = () => t;
  const wait = (ms) => new Promise((r) => globalThis.setTimeout(r, ms));
  return {
    now: () => t, wait,
    async run(check, limitMs = 1_800_000) {
      const end = t + limitMs;
      for (;;) {
        await flush(); await flush();
        if (check()) return true;
        let id = null;
        let at = Infinity;
        for (const [k, x] of timers) if (x.at < at) { at = x.at; id = k; }
        if (id === null || at > end) { t = Math.min(end, at); return false; }
        const { fn, args } = timers.get(id);
        timers.delete(id);
        t = Math.max(t, at);
        fn(...args);
      }
    },
    restore() { Object.assign(globalThis, { setTimeout: real.setTimeout, clearTimeout: real.clearTimeout }); Date.now = real.now; performance.now = real.perf; },
  };
}

export const S23 = Object.freeze({
  image: 900, quickText: 1000, quickBlank: 690, overhead: 180, render: 800, renderArt: 3000, contention: 0.35,
  first: 750, region: 165, tail: 6000,
});

/**
 * `limit`: نداءات في الدقيقة قبل 429 (null = بلا حد). `read`: ثوانٍ لكل صفحة يقرؤها القارئ (null = واقف على الأولى).
 * يرجع زمن كل حدث لكل صفحة من فتح الفصل، بالثواني.
 */
export async function simulate({ pages = 100, window = undefined, asking = undefined, chunk = undefined, copy = null, read = null, limit = null, bubbles = 5.5, blank = 0.31, art = 0.1, heat = 0, via = 'reader', leave = null, drops = 0, review = true, times = {}, clock = virtualClock() } = {}) {
  const T = { ...S23, ...times };
  const [{ createPageLine }, { createTextBatcher }, translate] = await Promise.all(['translate-line.js', 'translate-batch.js', 'translate.js'].map((f) => import(new URL(`../../apps/web/lib/${f}`, import.meta.url))));
  const began = clock.now();
  const at = () => (clock.now() - began) / 1000;
  const roll = (i, k) => { const x = Math.sin(i * 127.1 + k * 311.7) * 43758.5453; return x - Math.floor(x); };
  const book = Array.from({ length: pages }, (_, i) => {
    const n = roll(i, 1) < blank ? 0 : Math.max(1, Math.round((bubbles / (1 - 0.31)) * (0.4 + 1.2 * roll(i, 2)) * 0.69));
    return Array.from({ length: n }, (_x, r) => ({ id: `r${r}`, source: `LINE NUMBER ${r} OF PAGE ${i} SAID ALOUD.`, status: 'pending', kind: 'speech', box: [0, r * 20, 90, r * 20 + 15], confidence: 0.95, flat: !(r === n - 1 && roll(i, 3) < art) }));
  });
  const WHY = ['none', 'blank', 'latin', 'late', 'rule'];
  if (drops) book.forEach((regions, i) => { if (regions.length && roll(i, 5) < drops) WHY.forEach((drop, k) => regions.push({ id: `d${k}`, source: `DROPPED LINE ${k} OF PAGE ${i}.`, status: 'pending', kind: 'speech', box: [0, 500 + k * 20, 90, 515 + k * 20], confidence: 0.95, flat: true, drop, ...(drop === 'late' ? { needsEyes: true, source: '' } : drop === 'rule' ? { status: 'skipped:no_text', source: '!', confidence: 0.84 } : {}) })); });
  const seen = book.map(() => ({ first: null, text: null, ready: null, final: null, fail: null }));
  const reviews = [];
  /** كل نداء جهاز أو Luna ببدايته: [النوع، الصفحات، الثانية]. */
  const events = [];
  /** ما ضاع من رد مرة: يصل إن سُئل عنه ثانية. */
  const lost = new Set();
  const stats = { calls: 0, throttled: 0, most: 0, renders: 0, quick: 0 };
  // الجهاز: الكشف (اثنتان معًا) والرسم ممران، ويبطئ كل منهما الآخر حين يعملان معًا
  const device = { quick: 0, render: 0 };
  const spent = { quick: 0, render: 0 };
  const work = async (lane, ms) => { device[lane] += 1; const other = lane === 'quick' ? 'render' : 'quick'; const took = ms * (device[other] ? 1 + T.contention : 1); spent[lane] += took / 1000; await clock.wait(took); device[lane] -= 1; };
  const records = [];
  const engine = {
    get eyes() { return drops > 0; },
    quickEyes: async ({ path, ids }) => { await clock.wait(120); return { regions: book[Number(path.slice(1))].filter((r) => ids.includes(r.id)).map((r, k) => ({ ...r, source: '', needsEyes: true, crop: k + 1 })), sheet: { mediaType: 'image/jpeg', data: '', width: 1024, height: 600 } }; },
    quickPage: async ({ path, pageHash }) => { stats.quick += 1; events.push(['quick', Number(path.slice(1)), at()]); const regions = book[Number(path.slice(1))]; await work('quick', regions.length ? T.quickText : T.quickBlank); await clock.wait(T.overhead); return { pageHash, width: 100, height: 1000, textless: !regions.length, regions, perf: { quickParallel: 2, thermal: 2, stages: {}, counts: {} } }; },
    analyzePage: async ({ path }) => { events.push(['analyze', Number(path.slice(1)), at()]); await work('render', 900); return { width: 100, height: 1000, regions: book[Number(path.slice(1))], perf: {} }; },
    renderPage: async ({ path, regions }) => { stats.renders += 1; events.push(['render', Number(path.slice(1)), at()]); await work('render', book[Number(path.slice(1))].some((r) => !r.flat) ? T.renderArt : T.render); return { path: '/x.webp', translated: regions.length, failed: [], perf: { stages: {}, counts: {} } }; },
  };
  const dropOf = (p, r) => book[p.pageIndex ?? Number(String(p.pageHash).split('/').pop())]?.find((x) => x.id === r.id)?.drop;
  let active = 0;
  const minute = [];
  const streamRequest = async (_path, body) => {
    stats.calls += 1;
    const again = body.pages.some((p) => p.regions.some((r) => r.reread));
    if (again) reviews.push(body.pages);
    events.push([again ? 'review' : 'luna', body.pages.map((p) => p.pageIndex).join(), at()]);
    while (minute.length && minute[0] < clock.now() - 60_000) minute.shift();
    if (limit && minute.length >= limit) { stats.throttled += 1; await clock.wait(200); return { status: 429, error: 'busy' }; }
    minute.push(clock.now());
    active += 1; stats.most = Math.max(stats.most, active);
    const text = new TextEncoder();
    const out = new ReadableStream({ async start(c) {
      const send = (e) => c.enqueue(text.encode(`${JSON.stringify(e)}\n`));
      await clock.wait(T.first);
      for (const p of body.pages) for (const r of p.regions) { if (!r.reread && dropOf(p, r)) continue; await clock.wait(T.region); send({ t: 'region', pageHash: p.pageHash, id: r.id, arabic: 'عربي', kind: 'speech' }); }
      send({ t: 'lines' });
      await clock.wait(body.pages.every((p) => p.regions.every((r) => r.reread)) ? 0 : T.tail); // قراءة ثانية لا تمر على المحرّر
      for (const p of body.pages) send({ t: 'page', pageHash: p.pageHash, status: 200, body: { engine: 'sim:t4', regions: p.regions.flatMap((r) => { const drop = r.reread ? null : dropOf(p, r); return drop === 'none' && !lost.has(`${p.pageHash}${r.id}`) ? (lost.add(`${p.pageHash}${r.id}`), []) : [{ id: r.id, kind: 'speech', arabic: drop === 'blank' ? null : drop === 'latin' ? 'YUTA' : 'عربي' }]; }) } });
      send({ t: 'done' }); active -= 1; c.close();
    } });
    return { status: 200, response: new Response(out, { headers: { 'content-type': 'application/x-ndjson' } }) };
  };
  const options = { ...(translate.TEXT_BATCHING ?? { waitMs: 40, maxInFlight: 6, adaptive: true, limits: { maxPages: 6, maxRegions: 48, maxSourceChars: 7000, maxSourceTokens: 2600 }, chunkWaitMs: 2500 }), ...(window ? { maxInFlight: window, startInFlight: window } : {}), ...(chunk != null ? { chunkWaitMs: chunk } : {}) };
  const batcher = createTextBatcher(async () => ({ status: 404 }), { ...options, expectMore: (page) => translate.expectedLunaPages(page), streamRequest });
  const line = createPageLine({ engine, ask: (_s, page, o) => batcher.enqueueTextPage(page, o), reviewing: () => review, capacity: { heat: () => heat }, hashOf: async (src) => `h${src}`, record: (e) => records.push(e), ...(asking ? { asking } : {}) });
  const name = `sim-${Math.random().toString(36).slice(2)}`;
  line.focus(name, 0, { [name]: 0 });
  const stops = [];
  book.forEach((regions, i) => line.add({ key: `${name}${i}`, chapterKey: name, index: i, sync: {}, via,
    meta: { chapterKey: name, pageIndex: i, pageCount: pages, sourceLang: 'en' },
    load: async () => { await clock.wait(T.image * (0.6 + 0.8 * roll(i, 4))); return `http://localhost/_capacitor_file_/${i}`.replace('/_capacitor_file_//', '/_capacitor_file_/'); },
    on: { bubbles: (s) => { if (s.touched) seen[i].added ??= at(); if (Object.values(s.arabic).some((h) => h.arabic)) seen[i].first ??= at(); if (s.answered) seen[i].text ??= at(); if (s.ready) seen[i].ready ??= at(); }, final: (r) => { seen[i].final ??= at(); seen[i].text ??= at(); seen[i].ready ??= at(); seen[i].image = Boolean(r.image); seen[i].foreign = (r.regions ?? []).filter((x) => x.drop && x.arabic !== 'عربي').length; }, text: () => { seen[i].ready ??= at(); }, fail: (code) => { seen[i].fail = code; } } }));
  let reading = 0;
  let left = false;
  // `leave`: يخرج من الفصل بعد هذه الصفحة
  if (read) void (async () => { for (; reading < (leave ?? pages); reading++) { line.focus(name, reading, { [name]: 0 }); const came = at(); while (seen[reading].ready == null && !seen[reading].fail) await clock.wait(50); stops.push(at() - came); await clock.wait(read * 1000); seen[reading].leftAt = at(); } if (leave) { line.drop(() => true); left = true; } })();
  let copied = null;
  if (copy) void clock.wait(copy * 1000).then(() => { copied = { page: reading, text: seen.filter((s, i) => book[i].length && s.ready != null).length, blank: seen.filter((s, i) => !book[i].length && s.final != null).length, finals: seen.filter((s, i) => book[i].length && s.final != null).length }; });
  await clock.run(() => left || seen.every((s) => s.text != null || s.fail) && (!copy || copied));
  const chapter = Math.max(...seen.map((s) => s.text ?? 0));
  const deviceAtText = Math.round(spent.quick + spent.render);
  const early = seen.filter((s, i) => book[i].length && s.final != null).length;
  // ثم إلى أن ينتهي القارئ ويسكن الجهاز
  await clock.run(() => left || (!read || reading >= pages) && seen.every((s) => s.final != null || s.fail), read ? 1_800_000 : 200_000);
  if (drops && review) await clock.run(() => left || !line.size().debts, 120_000);
  const quick = records.filter((r) => r.from === 'quick');
  const mid = (xs) => { const s = xs.filter(Number.isFinite).sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : null; };
  const round = (x) => (x == null ? null : Math.round(x * 100) / 100);
  return { chapter: round(chapter), firstPage: round(seen.find((s) => s.first != null)?.first), firstBubble: round(mid(seen.map((s) => s.first))), luna: round(mid(quick.map((r) => r.stages.luna)) / 1000), queue: round(mid(quick.map((r) => r.native?.luna?.clientBatchWaitMs)) / 1000), finalsBeforeText: early, allFinal: round(Math.max(...seen.map((s) => s.final ?? 0))),
    stalls: stops.map((s, i) => [i, round(s)]).filter(([, s]) => s > 0.06), stallTotal: round(stops.reduce((a, b) => a + b, 0)), stallMax: round(Math.max(0, ...stops)), copied, ...stats, device: { quick: Math.round(spent.quick), render: Math.round(spent.render) }, deviceAtText, ...(drops ? { dropped: book.flat().filter((r) => r.drop).length, stillForeign: seen.reduce((n, s) => n + (s.foreign ?? 0), 0), reviewCalls: reviews.length, addedWhileThere: seen.filter((s) => s.added != null && s.added <= (s.leftAt ?? Infinity)).length, reviewed: reviews.flat().reduce((n, p) => n + p.regions.length, 0) } : {}), reviews, seen, stops, records, events };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const arg = (name) => { const i = process.argv.indexOf(`--${name}`); return i < 0 ? undefined : Number(process.argv[i + 1]); };
  const { records, reviews, seen: _seen, stops: _stops, events: _events, ...out } = await simulate({ pages: arg('pages'), window: arg('window'), asking: arg('asking'), chunk: arg('chunk'), copy: arg('copy') ?? null, read: arg('read') ?? null, limit: arg('limit') ?? null, heat: arg('heat') ?? 0, leave: arg('leave') ?? null, drops: arg('drops') ?? 0, review: !process.argv.includes('--no-review'), via: process.argv.includes('--job') ? 'job' : 'reader', times: Object.fromEntries(['image', 'quickText', 'renderArt', 'quickBlank', 'render', 'tail', 'region'].filter((k) => arg(k) !== undefined).map((k) => [k, arg(k)])) });
  console.log(JSON.stringify(out));
}
