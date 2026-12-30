#!/usr/bin/env node
/**
 * مقياس «لكل عمل مترجمه» وما معه (`luna-books.mjs`): يشغّل نواة Luna نفسها بلا خادم.
 *   LUNA_FETCH=<وحدة تصدّر paidFetch> node --use-env-proxy tools/translation/luna-book-bench.mjs works,cries,scenes,korean,held [--core <نسخة أخرى من النواة>] [--out x.json]
 *   … pens a.json b.json         حكم أعمى: المقطع نفسه من ثلاثة أعمال، أثلاثة أقلام؟ وأيها لأي عمل؟
 *   … judge a.json b.json        حكم أعمى بين نسختين جملة جملة
 *   … transcript <en.md> <ko.md>  الحلقة نفسها من لغتين (ملفات Pepper&Carrot، خارج المستودع)
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { CRIES, HELD, KOREAN, PASSAGE, PASSAGE_HELD, SCENES, WORKS } from './luna-books.mjs';
import { NEEDED } from './luna-needed.mjs';
import { lintArabic } from './luna-exam.mjs';
import { DIALOGUE_FACES } from '../../apps/web/lib/lettering-packs.js';

const { values: opt, positionals: [modes = 'works', ...rest] } = parseArgs({ allowPositionals: true, options: { core: { type: 'string' }, out: { type: 'string' }, reps: { type: 'string', default: '1' }, review: { type: 'string', default: 'on' }, passage: { type: 'string', default: 'passage' }, polish: { type: 'boolean' }, show: { type: 'boolean' }, only: { type: 'string', default: 'murim,film,comedy' }, untitled: { type: 'boolean' } } });
const core = await import(opt.core ? pathToFileURL(opt.core).href : '../../apps/web/lib/luna-core.js');
const send = (await import(process.env.LUNA_FETCH)).paidFetch({ who: 'المترجم', why: `book ${modes}` });
const decode = async function* (body) { const d = new TextDecoder(); for await (const c of body) yield d.decode(c, { stream: true }); };
const call = async (body) => { const res = await send('https://api.openai.com/v1/responses', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }); return res.ok ? { status: 200, chunks: decode(res.body) } : { status: res.status, error: await res.json().catch(() => null) }; };
const empty = (characters = []) => ({ terms: [], summaries: [], recent: [], style: null, profile: null, book: null, looks: [], quiet: false, characters: characters.map(([name, arabic, gender]) => ({ name, arabic, gender, voice: null, presence: null })) });
let usd = 0;
const firsts = [];
async function translate(pages, { title, memory, lang = 'en', chapter = 1, first = 0 }) {
  const asked = pages.map((lines, n) => ({ key: `p${n}`, number: first + n + 1, regions: lines.map((l, i) => ({ id: `l${i}`, source: l.source, kind: l.kind, box: l.size ? [100, 100 + i * 180, 100 + l.size[0], 100 + i * 180 + l.size[1]] : [i % 2 ? 600 : 100, 100 + i * 180, i % 2 ? 1000 : 500, 240 + i * 180], ...(l.room ? { room: l.room } : {}) })) }));
  const result = await core.runLunaGroup({ pages: asked, context: { seriesTitle: title, chapterNumber: chapter, sourceLang: lang }, memory, effort: 'none', review: opt.review !== 'off', polish: opt.polish, call });
  usd += result.usd; firsts.push(result.perf.firstRegionMs);
  return pages.map((lines, n) => lines.map((l, i) => ({ ...l, ...(result.pages.get(`p${n}`)?.regions ?? []).find((r) => r.id === `l${i}`) , source: l.source, wantKind: l.kind })));
}
async function profileOf(work, memory, lines) {
  const at = Date.now();
  const characters = memory.characters;
  const built = core.buildLunaBook ? await core.buildLunaBook({ title: work.title, lines, characters, faces: DIALOGUE_FACES, call }) : await core.buildLunaProfile({ title: work.title, lines, characters, call });
  usd += built.usd;
  if (built.book) Object.assign(memory, { book: core.growBook(null, built.book), quiet: built.book.quiet });
  else Object.assign(memory, { profile: built.notes ?? null, quiet: built.quiet === true });
  for (const v of built.book?.voices ?? built.voices ?? []) { const c = characters.find((x) => core.sameName(x.name, v.name)); if (c) { c.voice ??= v.voice; c.presence = v.presence ?? null; } }
  return { ms: Date.now() - at, usd: built.usd, built: built.book ?? built };
}
const json = async (prompt, input, schema) => {
  const res = await call({ model: core.LUNA_MODEL, store: false, stream: true, stream_options: { include_obfuscation: false }, reasoning: { effort: 'medium' }, max_output_tokens: 8000, input: [{ role: 'developer', content: [{ type: 'input_text', text: prompt }] }, { role: 'user', content: [{ type: 'input_text', text: input }] }], text: { format: { type: 'json_schema', name: 'verdict', schema, strict: true } } });
  let text = ''; const sse = core.createSseReader({ onText: (t) => { text += t; }, onEnd: (_n, d) => { if (d.response?.usage) usd += core.lunaCostOf(d.response.usage, null); } });
  for await (const c of res.chunks) sse.push(c); sse.end(); return JSON.parse(text);
};
const KINDS = { murim: 'a grim wuxia revenge epic', film: 'a quiet, realistic family drama about a boy with a camera', comedy: 'a loud absurd comedy about a demon-king landlord', action: 'a fast modern action webtoon about a cocky bodyguard', crime: 'a dark crime story about a corrupt police commissioner', fourth: 'an ironic palace story about a villainess living her second life' };
const obj = (properties) => ({ type: 'object', additionalProperties: false, required: Object.keys(properties), properties });
const shuffled = (list) => list.map((x) => [Math.random(), x]).sort((a, b) => a[0] - b[0]).map(([, x]) => x);
const out = {};
const show = (l) => { const faults = l.arabic || !l.sfx ? lintArabic(l.arabic, /\p{sc=Hang}/u.test(l.source) ? { ...l, source: '' } : l) : []; if (l.sfx && l.arabic) faults.push('مؤثر تُرجم'); if (l.voice && ((l.kind !== l.voice) || !['calm', 'angry', 'shout'].includes(l.mood))) faults.push(`صوت ${l.kind}/${l.mood}`); if (l.wantCut && !l.cut) faults.push('لم يُشر إلى البتر'); console.log(`  ${faults.length ? '✗' : ' '} ${l.source}\n      ${l.arabic ?? '—'}  (${l.kind}/${l.mood})${l.cut ? ' [مبتور]' : ''}${l.reference ? `   ◂ ${l.reference}` : ''}${faults.length ? `   ⟵ ${faults.join('، ')}` : ''}`); return faults.length; };

for (const mode of modes.split(',')) {
  if (mode === 'works') {
    out.works = [];
    // `--untitled`: العمل يُعرف من كلامه وحده، بلا عنوان
    for (const work of WORKS.filter((w) => opt.only.split(',').includes(w.id)).map((w) => (opt.untitled ? { ...w, title: null } : w))) {
      const memory = empty(work.characters);
      const [first] = await translate([work.pages[0]], { title: work.title, memory });
      const book = await profileOf(work, memory, first.filter((r) => r.arabic).map((r) => ({ source: r.source, arabic: r.arabic })));
      const [two, three, passage, second] = await Promise.all([translate([work.pages[1]], { title: work.title, memory, first: 1 }), translate([work.pages[2]], { title: work.title, memory, first: 2 }), translate([PASSAGE], { title: work.title, memory, chapter: 2 }), translate([PASSAGE_HELD], { title: work.title, memory, chapter: 3 })]);
      console.log(`\n═══ ${work.title}  (الدفتر ${(book.ms / 1000).toFixed(1)}ث $${book.usd.toFixed(5)}، هادئ؟ ${memory.quiet}${memory.quiet === work.quiet ? '' : ' ✗'})`);
      console.log(JSON.stringify(book.built, null, 1));
      for (const page of [first, ...two, ...three, ...passage, ...second]) { console.log('  ──'); for (const l of page) show(l); }
      out.works.push({ id: work.id, title: work.title ?? work.id, school: book.built.school ?? null, pages: [first, two[0], three[0]].map((p) => p.map((l) => ({ source: l.source, arabic: l.arabic }))), passage: passage[0].map((l) => l.arabic), second: second[0].map((l) => l.arabic) });
    }
  } else if (mode === 'cries') {
    // في فقاعات، مع كلام حولها كما تأتي في الصفحة
    const lines = CRIES.flatMap(([source, ok, long], i) => [L(source, ok, long), ...(i % 5 === 4 ? [{ source: ['GET UP!', "DON'T MOVE.", 'ARE YOU ALL RIGHT?', 'RUN!'][Math.floor(i / 5) % 4], kind: 'speech' }] : [])]);
    function L(source, must, long) { return { source, must, long, kind: 'speech' }; }
    const [got] = await translate([lines], { title: 'Concrete Tigers', memory: empty() });
    out.cries = got; console.log(`\n═══ صرخات: عيوب ${got.map(show).reduce((a, b) => a + b, 0)}`);
  } else if (mode === 'scenes' || mode === 'held') {
    out[mode] = [];
    for (const s of mode === 'held' ? HELD : SCENES) {
      const [got] = await translate([s.lines], { title: s.title, memory: { ...empty(s.characters), quiet: false }, chapter: 12 });
      console.log(`\n═══ ${s.name}`); got.map(show); out[mode].push({ name: s.name, lines: got });
    }
  } else if (mode === 'needed') {
    // القاعدة الأولى: ما فاته من كلام، وما ترجمه من زينة، وهل سمّى سبب الترك كما هو. `--reps` يعيد كل مشهد
    const tally = { said: [0, 0], left: [0, 0], why: [0, 0], silent: 0 };
    out.needed = [];
    const scenes = Array.from({ length: Number(opt.reps) }, () => NEEDED).flat();
    const results = await Promise.all(scenes.map((s, n) => translate([s.lines], { title: s.title, memory: empty(), first: n })));
    results.forEach(([got], n) => {
      console.log(`\n── ${scenes[n].name}`);
      for (const l of got) {
        if (l.want === 'talk') continue;
        const say = l.want === 'say';
        const ok = say ? Boolean(l.arabic) : !l.arabic;
        tally[say ? 'said' : 'left'][ok ? 0 : 1]++;
        if (!say && ok) { if (l.left) tally.why[[l.want, ...(l.also ?? [])].includes(l.left) ? 0 : 1]++; else tally.silent++; }
        console.log(`  ${ok ? ' ' : '✗'} ${l.hard ? '؟' : ' '} [${l.want}] ${l.source} ← ${l.arabic ?? `تُرك: ${l.left ?? 'بلا سبب'}`}`);
        out.needed.push({ scene: scenes[n].name, source: l.source, want: l.want, arabic: l.arabic ?? null, left: l.left ?? null, ok });
      }
    });
    console.log(`\nتُرجم مما يجب ${tally.said[0]}/${tally.said[0] + tally.said[1]}، تُرك مما يجب ${tally.left[0]}/${tally.left[0] + tally.left[1]}، والسبب صحيح ${tally.why[0]}/${tally.why[0] + tally.why[1]}، بلا سبب مكتوب ${tally.silent}`);
  } else if (mode === 'korean') {
    const pages = [0, 1, 2, 3].map((n) => KOREAN.slice(n * 10, n * 10 + 10));
    const got = (await Promise.all(pages.map((p, n) => translate([p], { title: '검은 새벽', memory: empty(), lang: n % 2 ? 'auto' : 'ko', first: n })))).flat(2);
    out.korean = got; console.log(`\n═══ كوري: عيوب آلية ${got.map(show).filter(Boolean).length}/40`);
  } else if (mode === 'pens') {
    const verdicts = [];
    for (const file of rest) {
      const works = JSON.parse(readFileSync(file, 'utf8')).works;
      let [right, pens] = [0, 0];
      for (let rep = 0; rep < Number(opt.reps); rep++) {
        const order = shuffled(works.map((_w, i) => i));
        const v = await json('You are a senior Arabic literary editor. Several Arabic versions of the same short scene were each made for a different comic. First judge how many clearly distinct translator hands you hear among them (pens: from 1 to the number of versions; tiny synonyms do not make a new pen). Then decide which version was made for which comic. evidence: at most two sentences.', `Comics:\n${works.map((w, i) => `${'ABCDEF'[i]}: ${KINDS[w.id]}`).join('\n')}\n\n${order.map((w, i) => `Version ${i + 1}:\n${works[w][opt.passage].join('\n')}`).join('\n\n')}`, obj({ pens: { type: 'integer' }, evidence: { type: 'string' }, ...Object.fromEntries(works.map((_w, i) => [`version${i + 1}`, { type: 'string', enum: works.map((_x, n) => 'ABCDEF'[n]) }])) }));
        right += order.filter((w, i) => v[`version${i + 1}`] === 'ABCDEF'[w]).length; pens += v.pens;
        if (!rep) console.log(`  ${v.evidence}`);
      }
      verdicts.push(`${file}: نُسب إلى عمله ${right}/${works.length * Number(opt.reps)}، وأقلام مميزة ${(pens / Number(opt.reps)).toFixed(1)} من ${works.length}`);
    }
    console.log(verdicts.join('\n'));
  } else if (mode === 'judge') {
    const [a, b] = rest.map((f) => JSON.parse(readFileSync(f, 'utf8')));
    const score = { a: 0, b: 0, same: 0 };
    const sets = [...a.works.map((w, i) => [`${w.title}`, w.pages.flat(), b.works[i].pages.flat()]), ...(a.held ?? []).map((s, i) => [`${s.name}`, s.lines, b.held[i].lines])];
    for (const [title, x, y] of sets) {
      const swap = Math.random() < 0.5;
      const v = await json('You are the harshest reviewer of Arabic scanlation teams. Two Arabic versions of the same comic lines, in order. For each line choose the one an Arab reader would believe a gifted human translator wrote for this very comic: natural spoken فصحى, right gender and number, the character\'s own voice, no trace of the English, nothing added. same when neither is clearly better.', `Comic: ${title}\n${x.map((l, i) => `${i + 1}. ${l.source}\n   1) ${(swap ? y : x)[i].arabic}\n   2) ${(swap ? x : y)[i].arabic}`).join('\n')}`, obj({ lines: { type: 'array', items: obj({ i: { type: 'integer' }, better: { type: 'string', enum: ['1', '2', 'same'] }, why: { type: 'string' } }) } }));
      const row = { a: 0, b: 0, same: 0 };
      for (const l of v.lines) { const who = l.better === 'same' ? 'same' : (l.better === '1') !== swap ? 'a' : 'b'; row[who]++; score[who]++; if (who === 'a') console.log(`   القديم أفضل: ${x[l.i - 1]?.arabic} ◂ ${y[l.i - 1]?.arabic}: ${l.why}`); }
      console.log(`${title}: ${JSON.stringify(row)}`);
    }
    console.log(`المجموع ${JSON.stringify(score)} (a=${rest[0]})`);
  } else if (mode === 'transcript') {
    const read = (f) => { const pages = []; for (const row of readFileSync(f, 'utf8').split('\n')) { if (/^### P/.test(row)) pages.push([]); const c = row.split('|'); if (c.length >= 4 && /^\d+$/.test(c[1]) && pages.length) pages.at(-1).push({ who: c[0], at: Number(c[1]), more: c[2] === 'True', source: c[3].replace(/<[^>]*>/g, ' ').trim() }); } return pages.map((p) => p.sort((x, y) => x.at - y.at).filter((l) => l.source && !/^(Credits|<hidden>)$/i.test(l.who)).map((l) => ({ ...l, kind: l.who === 'Sound' ? 'free' : l.who === 'Narrator' ? 'narration' : 'speech' }))); };
    out.transcript = {};
    for (const [lang, file] of [['en', rest[0]], ['ko', rest[1]]]) {
      const pages = read(file).filter((p) => p.length).slice(1, 9);
      const memory = empty();
      const got = [];
      for (let i = 0; i < pages.length; i += 4) got.push(...(await translate(pages.slice(i, i + 4), { title: 'Pepper&Carrot', memory, lang, first: i })));
      out.transcript[lang] = got;
      console.log(`\n═══ ${lang}`); for (const p of got) { console.log('  ──'); for (const l of p) console.log(`  [${l.who}] ${l.source}\n      ${l.arabic ?? '—'} (${l.kind}/${l.mood})`); }
    }
  }
}
for (const mode of modes.split(',').filter((m) => m === 'crops')) {
  // ورق مقصوصات من صفحات حرة: `crops <sheets.json> <مجلد النصوص> [لغات]`. القراءة تُقاس بنص الحلقة نفسه
  const [sheets, texts, langs = 'kr,ja,cn,fr,en'] = [JSON.parse(readFileSync(rest[0], 'utf8')), rest[1], rest[2]];
  const norm = (s) => String(s ?? '').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
  const pagesOf = (f) => {
    const map = new Map();
    let n = null;
    for (const row of readFileSync(f, 'utf8').split('\n')) {
      const h = /^### P(\d+)/.exec(row);
      if (h) n = Number(h[1]);
      const c = row.split('|');
      if (n !== null && c.length >= 4 && /^\d+$/.test(c[1])) map.set(n, [...(map.get(n) ?? []), { at: Number(c[1]), text: c[3].replace(/<[^>]*>/g, ' ') }]);
    }
    return map;
  };
  /** أقل تصحيح ليصير المقروء جزءًا متصلًا من نص الصفحة. */
  const inside = (got, truth) => {
    let line = new Array(truth.length + 1).fill(0);
    for (let i = 1; i <= got.length; i++) {
      const next = [i];
      for (let j = 1; j <= truth.length; j++) next[j] = Math.min(line[j] + 1, next[j - 1] + 1, line[j - 1] + (got[i - 1] === truth[j - 1] ? 0 : 1));
      line = next;
    }
    return Math.min(...line);
  };
  out.crops = {};
  for (const lang of langs.split(',')) {
    const truth = pagesOf(`${texts}/ep06.${lang}.md`);
    const before = usd;
    const began = Date.now();
    const first = [];
    let edits = 0;
    let chars = 0;
    const groups = [sheets[lang].slice(0, 3), sheets[lang].slice(3, 6), sheets[lang].slice(6, 9)];
    const done = (await Promise.all(groups.map(async (group) => {
      const pages = group.map((p) => ({ key: String(p.page), number: p.page, sheet: `data:image/jpeg;base64,${p.sheet}`, regions: p.boxes.map(([x, y, w, h], i) => ({ id: `c${i}`, source: '', crop: i + 1, kind: 'speech', box: [x, y, x + w, y + h] })) }));
      const r = await core.runLunaGroup({ pages, context: { seriesTitle: 'Pepper&Carrot', chapterNumber: 6, sourceLang: 'auto' }, memory: empty(), effort: 'none', review: opt.review !== 'off', call });
      usd += r.usd;
      first.push(r.perf.firstRegionMs);
      return group.map((p) => ({ page: p.page, ms: r.perf.linesMs, regions: r.pages.get(String(p.page)).regions ?? [], error: r.pages.get(String(p.page)).error }));
    }))).flat();
    for (const p of done) {
      const want = norm((truth.get(p.page) ?? []).sort((a, b) => a.at - b.at).map((t) => t.text).join(''));
      for (const r of p.regions) { const got = norm(r.source); r.edits = got ? inside(got, want) : 0; edits += r.edits; chars += got.length; }
    }
    out.crops[lang] = done;
    console.log(`\n═══ ${lang}: خطأ القراءة ${((edits / chars) * 100).toFixed(1)}% من ${chars} حرفًا، $${(usd - before).toFixed(5)}، أول فقاعة ${first.join('/')}ms، آخر سطر ${Math.max(...done.map((d) => d.ms))}ms، الكل ${Date.now() - began}ms`);
    if (opt.show) for (const p of done) {
      console.log(`  ── ${p.page} ${p.error ?? ''}`);
      for (const r of p.regions) console.log(`  ${r.edits ? `(${r.edits}) ` : ''}[${r.lang}] ${r.source}\n      ${r.arabic ?? '—'} (${r.kind}/${r.mood})`);
    }
  }
}
console.log(`\n$${usd.toFixed(4)}، أول فقاعة (وسيط) ${[...firsts].sort((a, b) => a - b)[firsts.length >> 1] ?? '—'}ms`);
if (opt.out) writeFileSync(opt.out, JSON.stringify(out, null, 1));
