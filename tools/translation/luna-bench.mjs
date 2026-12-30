#!/usr/bin/env node
/**
 * مقياس Luna: يشغّل كود الخادم نفسه (translation-batch.ts على SQLite) ويقيس ما يصل العميل ومتى.
 *
 *   node tools/translation/luna-bench.mjs pages   [--config text:none,small:none,full:none,old:low] [--reps 2]
 *   node tools/translation/luna-bench.mjs exam    [--config text:none,old:low]
 *   node tools/translation/luna-bench.mjs chapter [--config text:none] [--pages 100] [--parallel 8] [--batch 6] [--device-ms 0]
 *   node tools/translation/luna-bench.mjs direct  [--reps 3]        المخرج الفني: متى يصمت، وبأي لون
 *   node tools/translation/luna-bench.mjs voices  [--reps 2]        ثبات صوت الشخصية عبر الفصل
 *   node tools/translation/luna-bench.mjs looks   --images <مجلد>   ألوان الشخصيات من الرسم
 *   node tools/translation/luna-bench.mjs blind   a.json b.json      ورقة مقارنة بلا أسماء، والمفتاح في ملف جانبي
 *
 * بلا `--live`: مزوّد بديل بتوقيت مفترض (`--ttft` و`--tps`). أرقامه تثبت المسار والتوازي، لا سرعة Luna ولا جودتها.
 * مع `--live`: `OPENAI_API_KEY`، أو `LUNA_FETCH=<وحدة تصدّر paidFetch>` لسقف صرف. خلف بروكسي: `node --use-env-proxy`.
 * الإعداد: `<الصورة>:<التفكير>[:default|fast|flex][:off]` (off = بلا نظرة المحرّر)، والصورة old (المسار القديم) أو text أو small (540) أو full (1080).
 * صور الصفحات ليست في المستودع: `--images <مجلد>` فيه `<الاسم>.<540|1080>.jpg`.
 */
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { sqliteEnv } from '../../services/sync-worker/src/test-d1.ts';
import { handleTranslateTextBatch } from '../../services/sync-worker/src/translation-batch.ts';
import { EXAM, lintArabic } from './luna-exam.mjs';

const { values: opt, positionals: [mode = 'pages', ...rest] } = parseArgs({ allowPositionals: true, options: {
  live: { type: 'boolean' }, config: { type: 'string' }, reps: { type: 'string', default: '1' }, images: { type: 'string' }, out: { type: 'string' },
  pages: { type: 'string', default: '100' }, parallel: { type: 'string', default: '8' }, batch: { type: 'string', default: '6' }, 'device-ms': { type: 'string', default: '0' },
  ttft: { type: 'string', default: '700' }, tps: { type: 'string', default: '150' }, only: { type: 'string' }, truth: { type: 'boolean' },
} });
const USER = '00000000-0000-4000-8000-000000000001';
const PAGES = JSON.parse(readFileSync(new URL('./luna-pages.json', import.meta.url), 'utf8'));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const quantile = (list, q) => { const s = [...list].filter((v) => v != null).sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.ceil(q * s.length) - 1)] : null; };
const sec = (ms) => (ms == null ? '—' : (ms / 1000).toFixed(2));

// ───────────── المزوّد ─────────────
let usage = [];
async function provider(why) {
  let send;
  if (!opt.live) send = mockLuna;
  else if (process.env.LUNA_FETCH) send = (await import(process.env.LUNA_FETCH)).paidFetch({ who: 'المترجم', why });
  else if (process.env.OPENAI_API_KEY) send = fetch;
  else throw new Error('--live يحتاج OPENAI_API_KEY أو LUNA_FETCH');
  return async (url, init) => {
    const row = { at: performance.now(), status: 0 };
    usage.push(row);
    const res = await send(url, opt.live && !process.env.LUNA_FETCH ? { ...init, headers: { ...init.headers, authorization: `Bearer ${process.env.OPENAI_API_KEY}` } } : init);
    row.status = res.status;
    row.headerMs = performance.now() - row.at;
    return res;
  };
}

/** بديل يبث بشكل OpenAI وتوقيت مفترض. عربيّه حشو بطول الأصل: لا يُحكم به على جودة. */
async function mockLuna(_url, init) {
  const body = JSON.parse(init.body);
  const user = body.input.at(-1).content.map((c) => c.text ?? '').join('\n');
  const asked = [...user.matchAll(/^(\d+) \[([^\]]*)\] @\d+,\d+: ("(?:[^"\\]|\\.)*")$/gm)].map((m) => ({ i: Number(m[1]), source: JSON.parse(m[3]) }));
  const numbers = [...user.matchAll(/^PAGE (\d+)$/gm)].map((m) => Number(m[1]));
  const text = JSON.stringify({ lines: asked.map((a) => `${a.i}|${a.source.split(/\s+/).at(-1).replace('|', '')}|xx|speech|calm|${'نص '.repeat(Math.max(1, Math.round(a.source.length / 4))).trim()}`), details: [], new_terms: [], characters: [], summaries: numbers.map((page) => ({ page, text: 'ملخص الصفحة.' })) });
  const encoder = new TextEncoder();
  const event = (type, data) => encoder.encode(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
  await wait(Number(opt.ttft) * (0.7 + Math.random() * 0.9));
  return new Response(new ReadableStream({ async start(c) {
    const step = 26;
    const began = performance.now();
    for (let at = 0; at < text.length; at += step) {
      c.enqueue(event('response.output_text.delta', { delta: text.slice(at, at + step) }));
      const due = (at / 2.6 / Number(opt.tps)) * 1000 - (performance.now() - began);
      if (due > 4) await wait(due);
    }
    c.enqueue(event('response.completed', { response: { status: 'completed', model: 'mock', usage: { input_tokens: Math.round((user.length + 6500) / 3.6), output_tokens: Math.round(text.length / 2.6), input_tokens_details: { cached_tokens: 1600 } } } }));
    c.close();
  } }), { status: 200 });
}

// ───────────── نداء الخادم وقياسه ─────────────
function setup(config) {
  const [image, effort = 'none', tier, review] = config.split(':');
  const { env, db } = sqliteEnv({ OPENAI_API_KEY: 'bench', TRANSLATE_EFFORT: effort, TRANSLATE_MONTHLY_BUDGET_USD: '50', TRANSLATE_REVIEW: review ?? 'on' });
  return { env, db, image, tier: { fast: { urgent: true }, flex: { background: true } }[tier] ?? {}, spent: () => db.prepare('SELECT COALESCE(SUM(usd), 0) AS usd FROM translation_spend').get().usd };
}

/** ورقة بيضاء 64×96: المسار القديم يرفض طلبًا بلا صورة. */
const BLANK = '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAA0JCgsKCA0LCgsODg0PEyAVExISEyccHhcgLikxMC4pLSwzOko+MzZGNywtQFdBRkxOUlNSMj5aYVpQYEpRUk//wAALCABgAEABAREA/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/9oACAEBAAA/APTqKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKK//9k=';
function wire(page, image) {
  const width = { small: 540, full: 1080, old: 1080 }[image];
  const real = width && opt.images && mode === 'pages';
  const data = real ? readFileSync(`${opt.images}/${page.name}.${width}.jpg`).toString('base64') : image === 'old' ? BLANK : '';
  return {
    pageHash: createHash('sha256').update(`${page.work}/${page.name}`).digest('hex'), seriesRef: `bench:${page.work}`, seriesTitle: page.title, chapterKey: `bench:${page.work}#${page.chapter ?? 1}`, chapterNumber: page.chapter ?? 1,
    pageIndex: page.index, sourceLang: 'en', image: { mediaType: 'image/jpeg', data, width: page.width ?? 1080, height: page.height ?? 2316 },
    regions: page.regions.map((r) => ({ id: r.id, source: opt.truth ? (r.truth ?? r.source) : r.source, kind: r.kind, box: r.box, ...(r.conf !== undefined && !opt.truth ? { confidence: r.conf } : {}) })),
  };
}

async function ask(ctx, pages, fetcher) {
  const stream = ctx.image !== 'old';
  const bodies = pages.map((p) => wire(p, ctx.image));
  const began = performance.now();
  const now = () => performance.now() - began;
  const response = await handleTranslateTextBatch(new Request('https://bench/', { method: 'POST', body: JSON.stringify({ pages: bodies, ...(stream ? { stream, ...ctx.tier } : {}) }) }), ctx.env, USER, Date.now(), { fetch: fetcher });
  const byHash = new Map(pages.map((p, i) => [bodies[i].pageHash, { name: p.name, sentAt: 0, first: null, lines: null, done: null, status: 0, regions: [] }]));
  if (!stream) {
    const json = await response.json();
    for (const p of json.pages ?? []) Object.assign(byHash.get(p.pageHash), { first: now(), lines: now(), done: now(), status: p.status, regions: p.body.regions ?? [], error: p.body.error });
    return [...byHash.values()];
  }
  let buffer = '';
  const decoder = new TextDecoder();
  for await (const chunk of response.body) {
    buffer += decoder.decode(chunk, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop();
    for (const text of lines) {
      const e = JSON.parse(text);
      const page = byHash.get(e.pageHash);
      if (e.t === 'region') { page.first ??= now(); page.lines = now(); }
      if (e.t === 'page') Object.assign(page, { done: now(), status: e.status, regions: e.body.regions ?? [], error: e.body.error, perf: e.body.perf, summary: e.body.summary });
    }
  }
  return [...byHash.values()];
}

const row = (cells) => console.log(`| ${cells.join(' | ')} |`);
const report = [];
const saveOut = (data) => { if (opt.out) { writeFileSync(opt.out, `${JSON.stringify(data, null, 1)}\n`); console.log(`← ${opt.out}`); } };
const note = opt.live ? 'Luna حقيقية' : `مزوّد بديل (أول حرف ${opt.ttft}ms، ${opt.tps} توكن/ث: مفترضة)`;
const header = () => { console.log(`\n${note}، على ${process.platform} ${process.arch}`); row(['الإعداد', 'صفحات', 'نداءات', 'أول فقاعة p50/p95 ث', 'كل عربي الصفحة p50/p95', 'الصفحة محفوظة p50/p95', 'الصرف', 'لكل 100 صفحة', 'فشل']); row(Array(9).fill('---')); };
function summarise(config, pages, spent, wall) {
  const own = (k) => pages.map((p) => (p[k] == null ? null : p[k] - p.sentAt));
  const both = (k) => `${sec(quantile(own(k), 0.5))} / ${sec(quantile(own(k), 0.95))}`;
  row([config, pages.length, usage.length, both('first'), both('lines'), both('done'), `$${spent.toFixed(5)}`, `$${((spent / pages.length) * 100).toFixed(4)}`, pages.filter((p) => p.status !== 200).map((p) => `${p.name}:${p.error}`).join(' ') || '0']);
  report.push({ config, pages, spent, wall, statuses: usage.map((u) => u.status) });
}

if (mode === 'pages') {
  header();
  const works = [...new Set(PAGES.map((p) => p.work))].filter((w) => !opt.only || opt.only.split(',').includes(w));
  for (const config of (opt.config ?? 'text:none,old:low').split(',')) {
    const all = [];
    let spent = 0;
    usage = [];
    for (let rep = 0; rep < Number(opt.reps); rep++) for (const work of works) {
      const ctx = setup(config);
      all.push(...(await ask(ctx, PAGES.filter((p) => p.work === work), await provider(`pages ${config}`))));
      spent += ctx.spent();
    }
    summarise(config, all, spent);
  }
  const source = new Map(PAGES.flatMap((p) => p.regions.map((x) => [`${p.name}/${x.id}`, x])));
  for (const r of report) {
    r.lint = r.pages.flatMap((p) => p.regions.filter((x) => x.arabic).flatMap((x) => lintArabic(x.arabic, { source: source.get(`${p.name}/${x.id}`)?.truth ?? x.source }).map((l) => `${l}: ${x.arabic}`)));
    console.log(`\n${r.config}: عيوب آلية ${r.lint.length}`);
    for (const l of r.lint) console.log(`  - ${l}`);
  }
  saveOut(report);
} else if (mode === 'exam') {
  header();
  // `--only held`: المشاهد التي لم يُضبط عليها البرومبت
  const scenes = EXAM.filter((s) => (opt.only === 'held' ? s.held : opt.only === 'all' || !s.held));
  const pages = scenes.map((scene, s) => ({ name: scene.scene, work: scene.title, title: scene.title, chapter: s + 1, index: 0, scene, regions: scene.lines.map((l, i) => ({ id: `l${i}`, source: l.source.toUpperCase(), kind: l.kind === 'narration' ? 'narration' : 'speech', box: [100, 100 + i * 200, 500, 240 + i * 200] })) }));
  for (const config of (opt.config ?? 'text:none,old:low').split(',')) {
    usage = [];
    const ctx = setup(config);
    const fetcher = await provider(`exam ${config}`);
    for (const p of pages) for (const c of p.scene.characters) ctx.db.prepare('INSERT OR IGNORE INTO translation_characters (series_ref, name, arabic, gender, voice, updated_at) VALUES (?, ?, ?, ?, ?, 0)').run(`bench:${p.work}`, c.name, c.arabic, c.gender, c.voice);
    const results = [];
    for (let i = 0; i < pages.length; i += 4) results.push(...(await Promise.all(pages.slice(i, i + 4).map((p) => ask(ctx, [p], fetcher)))).flat());
    summarise(config, results, ctx.spent());
    const lines = results.flatMap((r, p) => scenes[p].lines.map((item, i) => { const arabic = r.regions.find((x) => x.id === `l${i}`)?.arabic ?? null; return { scene: r.name, type: item.type, source: item.source, arabic, faults: lintArabic(arabic, item), mood: r.regions.find((x) => x.id === `l${i}`)?.mood, emphasis: r.regions.find((x) => x.id === `l${i}`)?.emphasis }; }));
    report.at(-1).lines = lines;
    const bad = lines.filter((l) => l.faults.length);
    console.log(`\n${config}: ${lines.length - bad.length}/${lines.length} بلا عيب آلي`);
    for (const l of bad) console.log(`  - [${l.faults.join('، ')}] ${l.source} ← ${l.arabic}`);
  }
  saveOut(report.map(({ pages: _pages, ...r }) => r));
} else if (mode === 'chapter') {
  header();
  // فصل صناعي: كثافات متفاوتة (0 إلى 13 فقاعة) من نصوص المقياس، وأسماء تتكرر عبر الفصل كله
  const real = PAGES.flatMap((p) => p.regions.map((r) => r.truth ?? r.source)).filter((s) => s.length > 3);
  const exam = EXAM.flatMap((s) => s.lines.map((l) => l.source.toUpperCase()));
  const total = Number(opt.pages);
  const names = ['GOOMOONRYONG', 'KANGSUNG', 'ELDER KWON', 'THE SUNWOO CLAN', 'SEOL HA-RIN', 'THE MURIM ALLIANCE'];
  const tails = ['WILL COME FOR YOU TONIGHT.', 'KNEW THE TRUTH ALL ALONG!', 'HAS NEVER LOST A DUEL.', 'IS WAITING AT THE NORTH GATE.', 'WANTS THE BOY ALIVE.'];
  const density = [6, 9, 3, 7, 12, 5, 0, 8, 4, 10, 6, 7, 2, 13, 5];
  let at = 0;
  const chapter = Array.from({ length: total }, (_, index) => ({ name: `s${index}`, work: 'synthetic', title: 'Synthetic Murim', index, regions: Array.from({ length: density[index % density.length] }, (_r, i) => {
    at += 1;
    const source = i === 0 ? `${names[index % names.length]} ${tails[index % tails.length]}` : at % 2 ? exam[at % exam.length] : real[at % real.length];
    return { id: `r${i}`, source, kind: 'speech', box: [100 + (i % 2) * 400, 100 + i * 160, 480 + (i % 2) * 400, 220 + i * 160] };
  }) }));
  const { createTextBatcher } = await import('../../apps/web/lib/translate-batch.js');
  for (const config of (opt.config ?? 'text:none').split(',')) {
    usage = [];
    const ctx = setup(config);
    const fetcher = await provider(`chapter ${config}`);
    const began = performance.now();
    const now = () => performance.now() - began;
    const results = [];
    let analysed = 0;
    // الطابور الحقيقي للعميل: يجمع ويوازي كما على الجهاز. `--device-ms`: زمن كشف وقراءة مفترض لكل صفحة
    const batcher = createTextBatcher(async () => ({ status: 503, body: { error: 'stream_only' } }), {
      maxInFlight: Number(opt.parallel), adaptive: true, chunkWaitMs: 1500, expectMore: () => total - analysed, limits: { maxPages: Number(opt.batch) },
      streamRequest: async (_path, body) => ({ status: 200, response: await handleTranslateTextBatch(new Request('https://bench/', { method: 'POST', body: JSON.stringify(body) }), ctx.env, USER, Date.now(), { fetch: fetcher }) }),
    });
    const sending = [];
    for (const page of chapter) {
      if (Number(opt['device-ms'])) await wait(Number(opt['device-ms']));
      analysed++;
      if (!page.regions.length) { batcher.poke(); continue; }
      const mine = { name: page.name, sentAt: now(), first: null, lines: null, done: null, regions: [] };
      results.push(mine);
      sending.push((async () => {
        for (let tries = 0; tries < 6; tries++) {
          const res = await batcher.enqueueTextPage(wire(page, ctx.image), { background: Boolean(ctx.tier.background), onRegion: () => { mine.first ??= now(); mine.lines = now(); } });
          Object.assign(mine, { status: res.status, error: res.body?.error, regions: res.body?.regions ?? [], done: now(), tries, lunaPerf: res.lunaPerf });
          if (res.status === 200) return;
          await wait(500 * 2 ** tries);
        }
      })());
    }
    batcher.poke();
    await Promise.all(sending);
    const wall = now();
    summarise(config, results, ctx.spent(), wall);
    const bubbles = chapter.reduce((n, p) => n + p.regions.length, 0);
    const got = results.reduce((n, p) => n + p.regions.filter((r) => r.arabic !== null || r.kind !== 'speech').length, 0);
    console.log(`\nالفصل: ${total} صفحة و${bubbles} فقاعة. آخر عربي بعد ${sec(Math.max(...results.map((r) => r.lines ?? 0)))} ث، وكل شيء محفوظ بعد ${sec(wall)} ث. وصل ${got}/${bubbles}. ردود المزوّد غير 200: ${usage.filter((u) => u.status !== 200).length}`);
    const kept = ctx.db.prepare('SELECT term AS name, arabic FROM translation_terms UNION SELECT name, arabic FROM translation_characters').all();
    const bare = (s) => s.toUpperCase().replace(/^THE /, '').replace(/\W/g, '');
    for (const n of names) {
      const texts = results.flatMap((p) => p.regions.filter((r) => r.source.startsWith(n)).map((r) => r.arabic ?? ''));
      const known = kept.filter((k) => bare(n).includes(bare(k.name)));
      const odd = texts.filter((t) => known.length && !known.some((k) => t.includes(k.arabic.replace(/^ال/, ''))));
      console.log(`  ${n}: ${texts.length} ظهور، الثابت ${known.map((k) => k.arabic).join(' / ') || '—'}، غير مطابق ${odd.length}${odd.map((t) => ` «${t}»`).join('')}`);
    }
  }
  saveOut(report);
} else if (mode === 'voices') {
  // ثبات الصوت: الشخصية نفسها في الحال نفسها بالصوت نفسه عبر دفعات مختلفة من الفصل
  const { VOICE_EXAM } = await import('./luna-voices.mjs');
  const { runLunaGroup, buildLunaBook, growBook, sameName, settlePresence } = await import('../../apps/web/lib/luna-core.js');
  const send = await provider('voices');
  const call = async (body) => { const res = await send('https://api.openai.com/v1/responses', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }); return res.ok ? { status: 200, chunks: (async function* read() { const d = new TextDecoder(); for await (const c of res.body) yield d.decode(c, { stream: true }); })() } : { status: res.status, error: null }; };
  const SPECIAL = new Set(['lord', 'memory', 'whisper', 'shout', 'scream', 'inhuman', 'system']);
  const voiceOf = (r) => (SPECIAL.has(r.mood) ? r.mood : r.kind);
  let [usd, right, all] = [0, 0, 0];
  const faces = new Map();
  for (let rep = 0; rep < Number(opt.reps); rep++) for (const work of VOICE_EXAM) {
    const memory = { terms: [], summaries: [], recent: [], style: null, profile: null, looks: [], quiet: false, characters: work.characters.map(([name, arabic, gender]) => ({ name, arabic, gender, voice: null, presence: null })) };
    const run = async (n) => {
      const regions = work.pages[n].map((x, i) => ({ id: `l${i}`, source: x.source, kind: 'speech', box: [i % 2 ? 600 : 100, 100 + i * 180, 500, 240 + i * 180] }));
      const result = await runLunaGroup({ pages: [{ key: 'p', number: n + 1, regions }], context: { seriesTitle: work.title, chapterNumber: 7, sourceLang: 'en' }, memory, effort: 'none', review: true, call });
      usd += result.usd;
      return { n, regions: result.pages.get('p').regions ?? [], presences: result.presences };
    };
    const first = await run(0);
    for (const p of first.presences) { const c = memory.characters.find((x) => sameName(x.name, p.name)); if (c) c.presence = settlePresence(c.presence, p.presence); }
    const built = await buildLunaBook({ title: work.title, lines: first.regions.filter((r) => r.arabic), characters: memory.characters, call });
    usd += built.usd;
    if (built.book) Object.assign(memory, { book: growBook(null, built.book), quiet: built.book.quiet });
    for (const v of built.book?.voices ?? []) { const c = memory.characters.find((x) => sameName(x.name, v.name)); if (c) c.presence = settlePresence(c.presence, v.presence); }
    if (process.env.SHOW) console.log(JSON.stringify(built));
    const wrong = [];
    if (memory.quiet !== work.quiet) wrong.push(`عمل هادئ؟ ${memory.quiet}`);
    for (const page of [first, ...(await Promise.all([run(1), run(2)]))]) for (const r of page.regions) {
      const want = work.pages[page.n][Number(r.id.slice(1))];
      // العمل الهادئ: يكفي ألا يتغير وسمه، ويُحكم عليه بعد أن يُعرف (الصفحة الأولى قبله)
      const ok = work.quiet ? page.n === 0 || r.mood === 'calm' : voiceOf(r) === want.voice || (want.voice === 'shout' && ['scream', 'angry', 'rage'].includes(r.mood));
      all += 1; right += ok ? 1 : 0;
      if (!ok) wrong.push(`ص${page.n + 1} «${want.source.slice(0, 40)}» ${want.voice} ← ${voiceOf(r)}`);
      if (!work.quiet && ['thought', 'lord', 'inhuman', 'speech'].includes(want.voice)) { const key = `${work.title}|${want.by}|${want.voice}`; faces.set(key, [...(faces.get(key) ?? []), voiceOf(r)]); }
      if (rep === 0 && ['thought', 'memory', 'lord'].includes(want.voice)) console.log(`   ${want.voice}: ${r.arabic}`);
    }
    console.log(`${wrong.length ? '✗' : '✓'} ${work.title} [${memory.characters.map((c) => `${c.name}:${c.presence ?? 'عادي'}`).join(' ')}] ${wrong.join(' | ')}`);
  }
  console.log('\nثبات كل شخصية في حالها (عبر الصفحات والتشغيلات):');
  for (const [key, list] of faces) { const own = key.split('|')[2]; console.log(`  ${key.split('|').slice(1).join(' / ')}: ${list.filter((x) => x === own).length}/${list.length}`); }
  console.log(`${note}: ${right}/${all} صوت كما يُنتظر، $${usd.toFixed(4)}`);
} else if (mode === 'looks') {
  // الهوية من الرسم: الصفحات المرجعية كما هي (لا يجب أن يخترع)، ثم بأسماء زُرعت في كلامها، ولون كل مسمّى مقيس من بكسلاته
  const { readLunaLooks } = await import('../../apps/web/lib/luna-core.js');
  const send = await provider('looks');
  const call = async (body) => { const res = await send('https://api.openai.com/v1/responses', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }); return res.ok ? { status: 200, chunks: (async function* read() { const d = new TextDecoder(); for await (const c of res.body) yield d.decode(c, { stream: true }); })() } : { status: res.status, error: null }; };
  const page = (name, lines) => ({ image: `data:image/jpeg;base64,${readFileSync(`${opt.images}/${name}.540.jpg`).toString('base64')}`, lines: lines ?? PAGES.find((p) => p.name === name).regions.map((r) => r.truth ?? r.source) });
  const cases = [
    ['tower كما هي', 'Wizardly Tower', ['p1_magician', 'p2_skeleton', 'p3_village', 'p4_stamina'].map((n) => page(n))],
    ['war كما هي', 'The World After the War', ['p5_rain', 'p6_smoke', 'p7_captions', 'p8_darklord'].map((n) => page(n))],
    ['breaker أبيض وأسود', 'The Breaker', ['p10_breaker1', 'p11_breaker2'].map((n) => page(n))],
    ['tower بأسماء مزروعة', 'Wizardly Tower', [page('p1_magician', ['LUCIEN, OUR MAGICIAN, KNOWS THE TRUTH.']), page('p2_skeleton', ['I AM LUCIEN! IF YOU ENJOYED THE SHOW...', 'EVEN THE SMALLEST COIN WILL BE A BIG HELP, HAHA!', 'RIN! COME BACK WITH MY HAT!']), page('p4_stamina', ['I SWEAR, LUCIEN, WHY IS YOUR STAMINA SO BAD?', 'YOU REALLY NEED TO WORK ON THAT.', 'CURSE YOU, SERA, FOR HAVING BETTER STAMINA THAN ME'])]],
  ];
  for (let rep = 0; rep < Number(opt.reps); rep++) for (const [name, title, pages] of cases) {
    const at = performance.now();
    const out = await readLunaLooks({ title, pages, call });
    console.log(`${name}: ${sec(performance.now() - at)}ث $${out.usd.toFixed(5)} ${out.looks.map((l) => `${l.name}[${l.kind}] ${l.color}${l.accent ? `/${l.accent}` : ''} «${l.look}» (${l.basis})`).join(' | ') || 'لا شيء'}`);
  }
} else if (mode === 'direct') {
  // المخرج الفني على مشاهده: هل يعرف متى يصمت، وبأي لون يتكلم كل واحد؟
  const { DIRECTION_EXAM } = await import('./luna-direction.mjs');
  const { runLunaGroup } = await import('../../apps/web/lib/luna-core.js');
  const send = await provider('direct');
  const call = async (body) => { const res = await send('https://api.openai.com/v1/responses', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }); return res.ok ? { status: 200, chunks: (async function* read() { const d = new TextDecoder(); for await (const c of res.body) yield d.decode(c, { stream: true }); })() } : { status: res.status, error: null }; };
  let usd = 0;
  const reps = Number(opt.reps);
  const jobs = DIRECTION_EXAM.filter((x) => !opt.only || x.name.includes(opt.only)).flatMap((scene) => Array.from({ length: reps }, () => scene));
  const runs = [];
  for (let i = 0; i < jobs.length; i += 6) runs.push(...(await Promise.all(jobs.slice(i, i + 6).map(async (scene) => {
    const regions = scene.lines.map((l, n) => ({ id: `l${n}`, source: l.source, kind: l.kind, box: [n % 2 ? 600 : 100, 100 + n * 180, 500, 240 + n * 180] }));
    const result = await runLunaGroup({ pages: [{ key: 'p', number: 1, regions }], context: { seriesTitle: scene.title, chapterNumber: 41, sourceLang: 'en' }, effort: 'none', review: true, call,
      memory: { terms: [], characters: scene.characters.map(([name, arabic, gender, voice]) => ({ name, arabic, gender, voice })), summaries: [], recent: [], style: null, profile: scene.profile, looks: scene.looks } });
    usd += result.usd;
    const got = result.pages.get('p').regions ?? [];
    return { scene, moment: result.moment, weighed: result.weighed, regions: got };
  }))));
  const hue = (hex) => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)); return r > b + 30 ? 'أحمر' : b > r + 30 ? 'أزرق' : 'محايد'; };
  const scenes = new Map();
  for (const run of runs) {
    const made = run.regions.filter((r) => r.recipe);
    const kind = !made.length ? 'none' : run.moment.fx || made.some((r) => r.recipe.grow || r.recipe.hit || r.recipe.lean || r.recipe.rise || r.recipe.edge !== 'clean') ? 'moment' : 'colour';
    const wrong = made.filter((r) => { const by = run.scene.lines[Number(r.id.slice(1))].by ?? ''; const own = /^Baek/.test(by) ? 'أحمر' : /^Namgung/.test(by) ? 'أزرق' : null; return kind === 'colour' && own && r.recipe.ink[0] && hue(r.recipe.ink[0]) !== own; }).length;
    const good = run.scene.expect === kind || (run.scene.expect === 'any') || (run.scene.expect === 'colour' && kind === 'moment' && !wrong);
    const row = scenes.get(run.scene.name) ?? { expect: run.scene.expect, kinds: [], good: 0, wrong: 0, sample: null };
    row.kinds.push(`${kind}:${run.weighed?.weight ?? '؟'}`); row.good += good ? 1 : 0; row.wrong += wrong; if (made.length) row.sample = { why: run.moment.why, weight: run.moment.weight, lines: made.map((r) => ({ source: r.source, arabic: r.arabic, recipe: r.recipe })) };
    scenes.set(run.scene.name, row);
  }
  for (const [name, r] of scenes) {
    console.log(`${r.good === r.kinds.length ? '✓' : '✗'} ${name} [${r.expect}] ← ${r.kinds.join('، ')}${r.wrong ? ` (لون لغير صاحبه ${r.wrong})` : ''}`);
    if (r.sample) { console.log(`    ${r.sample.weight}: ${r.sample.why}`); for (const l of r.sample.lines) { const { why: _w, weight: _n, ...rest } = l.recipe; console.log(`    ${l.arabic} ${JSON.stringify(rest)}`); } }
  }
  console.log(`\n${note}: ${runs.length} مشهد، $${usd.toFixed(4)}، ${[...scenes.values()].reduce((n, r) => n + r.good, 0)}/${runs.length} كما يُنتظر`);
  saveOut(runs.map((r) => ({ name: r.scene.name, moment: r.moment, regions: r.regions })));
} else if (mode === 'blind') {
  const [a, b] = rest.map((f) => JSON.parse(readFileSync(f, 'utf8'))[0]);
  const key = [];
  a.lines.forEach((l, i) => {
    const swap = Math.random() < 0.5;
    key.push(swap ? 'BA' : 'AB');
    const [x, y] = swap ? [b.lines[i], l] : [l, b.lines[i]];
    console.log(x.arabic === y.arabic ? `${i + 1}. [${l.type}] ${l.source}\n   = ${x.arabic}` : `${i + 1}. [${l.type}] ${l.source}\n   1) ${x.arabic}\n   2) ${y.arabic}`);
  });
  writeFileSync(opt.out ?? 'blind-key.json', JSON.stringify({ A: rest[0], B: rest[1], key }));
} else throw new Error(`لا أعرف «${mode}»`);
