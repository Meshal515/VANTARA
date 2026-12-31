/**
 * الترجمة بمفتاح «هذا الجهاز» (العقد 4): النداء من الطبقة الأصلية إلى OpenAI مباشرة، ولا يمر على أي خادم
 * VANTARA. المفتاح لا يدخل هنا أبدًا: `deviceTranslate` تأخذ جسم الطلب وحده وتضيف المفتاح في الطبقة الأصلية.
 *
 * `createDeviceStream` ترجع دالة بشكل `sync.stream` نفسه وترد NDJSON العقد 1، فالطابور والقارئ لا يعرفان الفرق.
 * الترجمة كلها من النواة المشتركة (`luna-core.js`)؛ هنا ما كان يفعله الخادم: ذاكرة العمل، طابعه، والصرف، محليًا.
 */
import { DIALOGUE_FACES } from './lettering-packs.js';
import { BOOK_VERSION, bookDue, buildLunaBook, growBook, harmonizeRegions, LOOKS_IDLE_LIMIT, LUNA_MODEL, lunaTierOf, matchSaved, mergeLooks, markPeak, MOMENTS_PER_CHAPTER, PEAK_WEIGHT, pagesWorthALook, pickFace, placeOf, readLunaLooks, runLunaGroup, sameName, settlePresence } from './luna-core.js';

const CALL_TIMEOUT_MS = 100_000;
const PROFILE_MIN_LINES = 6;
const MAX_PAGES_HELD = 300;
const NAME_KINDS = new Set(['name', 'place', 'organization']);
const SILENT = new Set(['sfx', 'credit', 'sign']);
/** رموز المفتاح نفسه لصاحبه: هو من يصلحها. */
const OWN_KEY_ERRORS = { translation_not_configured: 'key_rejected', no_credit: 'key_no_credit' };
const text = (v, max) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);
const monthOf = (now) => new Date(now).toISOString().slice(0, 7);
export const deviceSpendKey = 'luna:spend';
/** خطوط آخر الأعمال على هذا الجهاز. */
const FACES_KEY = 'luna:faces';
const bookOf = (work) => (work.profile?.book?.v === BOOK_VERSION ? work.profile.book : null);
const profileOf = (work) => (work.profile ??= { genre: null, notes: null, pages: 0, builtAt: null, building: 0 });

/** قطع تصل بأحداث الجسر → تكرار غير متزامن، ينتهي أو ينقطع مع وعد النداء. */
function chunkQueue() {
  const items = [];
  let wake = () => {};
  let ended = false;
  let broken = null;
  const poke = () => { const w = wake; wake = () => {}; w(); };
  return {
    push(item) { items.push(item); poke(); },
    end(error = null) { ended = true; broken = error; poke(); },
    first: () => new Promise((resolve) => { if (items.length || ended) resolve(); else { const before = wake; wake = () => { before(); resolve(); }; } }),
    async *[Symbol.asyncIterator]() {
      for (;;) {
        while (items.length) yield items.shift();
        if (broken) throw broken;
        if (ended) return;
        await new Promise((resolve) => { wake = resolve; if (items.length || ended) resolve(); });
      }
    },
  };
}

/**
 * - `deviceTranslate(body, { onChunk, signal })` → `{ status, error? }` من translation-native.js: ‏SSE خام بترتيبه،
 *   والإلغاء يوقف النداء الأصلي نفسه. status 0 = انقطع.
 * - `storage`: ‏`get(key)` و`set(key, value)` غير متزامنتين (مخزن الجهاز). لا مفتاح يُكتب فيه.
 */
export function createDeviceStream({ deviceTranslate, storage, promptVersion = 4, now = () => Date.now(), sleep, clock }) {
  const held = new Map();
  let chain = Promise.resolve();
  /** ذاكرة العمل تُقرأ وتُكتب بالدور: دفعتان متوازيتان لا تمحو إحداهما اسمًا ثبّتته الأخرى. */
  const inTurn = (job) => { const run = chain.then(job, job); chain = run.catch(() => {}); return run; };

  async function call(body) {
    const queue = chunkQueue();
    const line = new AbortController();
    const timer = setTimeout(() => line.abort(), CALL_TIMEOUT_MS);
    const done = Promise.resolve(deviceTranslate(body, { onChunk: (piece) => queue.push(piece), signal: line.signal })).catch(() => ({ status: 0 })).then((result) => {
      clearTimeout(timer);
      queue.end(result?.status === 200 ? null : new Error('cut'));
      return result ?? { status: 0 };
    });
    // رفض صريح يصل قبل أي قطعة؛ وأول قطعة تعني أن البث بدأ
    const early = await Promise.race([queue.first().then(() => null), done]);
    if (early && early.status !== 200) {
      let error = early.error ?? null;
      if (typeof error === 'string') { try { error = JSON.parse(error); } catch { error = null; } }
      return { status: early.status || 502, error };
    }
    return { status: 200, chunks: queue };
  }

  const workKey = (seriesRef) => `luna:work:${seriesRef}`;
  const readWork = async (seriesRef) => ({ terms: [], characters: [], chapters: {}, profile: null, looks: [], lookChapter: null, lookIdle: 0, moments: {}, ...((await storage.get(workKey(seriesRef)).catch(() => null)) ?? {}) });

  function memoryOf(work, chapterKey, firstPage) {
    const chapter = Object.entries(work.chapters[chapterKey] ?? {}).map(([i, p]) => [Number(i), p]).filter(([i]) => i < firstPage).sort((a, b) => a[0] - b[0]).slice(-3).map(([, p]) => p);
    return {
      terms: work.terms, profile: work.profile?.notes ?? null, book: bookOf(work), looks: work.looks, quiet: work.profile?.quiet === true, style: null,
      characters: work.characters.map((c) => ({ voice: null, ...c, late: c.chapter === chapterKey && c.page >= firstPage })),
      summaries: chapter.map((p) => p.summary).filter(Boolean), recent: chapter.at(-1)?.lines ?? [],
    };
  }

  /** أول صيغة حُفظت للاسم تثبت، وما خالفها في هذه الصفحات يُبدَّل قبل تسليمها. */
  function keepNames(work, result, chapter, page) {
    const pairs = [];
    const settle = (list, key, item) => {
      const name = text(item[key], 120);
      const arabic = text(item.arabic, 120);
      if (!name || !arabic) return;
      const same = (x, k) => String(x[k] ?? '').toLowerCase() === name.toLowerCase();
      const known = list.find((x) => same(x, key));
      // الاسم نفسه قد يكون محفوظًا في القائمة الأخرى: صيغته الأولى تثبت
      const elsewhere = key === 'name' ? work.terms.find((x) => same(x, 'term')) : work.characters.find((x) => same(x, 'name'));
      if (!known) {
        list.push({ ...item, [key]: name, arabic: elsewhere?.arabic ?? arabic, chapter, page });
        if (elsewhere) pairs.push({ from: arabic, to: elsewhere.arabic });
      } else {
        if (key === 'name' && item.gender && item.gender !== 'unknown' && (!known.gender || known.gender === 'unknown')) known.gender = item.gender;
        if (key === 'name' || NAME_KINDS.has(item.kind)) pairs.push({ from: arabic, to: known.arabic });
      }
    };
    for (const t of result.terms) settle(work.terms, 'term', { term: t.term, arabic: t.arabic, kind: t.kind ?? null, note: text(t.note, 200) });
    for (const c of result.characters) settle(work.characters, 'name', { name: c.name, arabic: c.arabic, gender: c.gender ?? null });
    work.terms = work.terms.slice(-400);
    work.characters = work.characters.slice(-120);
    return pairs;
  }

  async function charge(usd, pages) {
    const month = monthOf(now());
    const was = (await storage.get(deviceSpendKey).catch(() => null)) ?? {};
    await storage.set(deviceSpendKey, was.month === month ? { month, usd: was.usd + usd, pages: was.pages + pages } : { month, usd, pages });
  }

  async function translate(body, send) {
    const pages = body.pages ?? [];
    const first = pages[0];
    const fast = first.speed === 'fast';
    const engine = `${LUNA_MODEL}:s1:t${promptVersion}${fast ? ':fast' : ''}`;
    const work = await inTurn(() => readWork(first.seriesRef));
    const memory = memoryOf(work, first.chapterKey, Math.min(...pages.map((p) => p.pageIndex)));
    const finish = (page, status, reply) => send({ t: 'page', pageHash: page.pageHash, pageIndex: page.pageIndex, status, body: status === 200 ? { ...reply, work: { genre: memory.book?.genre ?? work.profile?.genre ?? null, looks: work.looks, quiet: memory.quiet === true, face: memory.book?.face ?? null } } : reply });
    const asked = [];
    for (const page of pages) {
      const regions = (page.regions ?? []).filter((r) => r.source?.trim() || (r.crop && page.sheet?.data)).map((r) => ({ ...r, at: placeOf(r.box, page.image?.width, page.image?.height) }));
      const { regions: saved, rest } = matchSaved(regions, held.get(`${engine}|${page.pageHash}`));
      for (const r of saved) send({ t: 'region', pageHash: page.pageHash, id: r.id, arabic: r.arabic, kind: r.kind, mood: r.mood ?? 'calm', emphasis: r.emphasis ?? [], ...(r.left ? { left: r.left } : {}), ...(r.lang ? { source: r.source, lang: r.lang } : {}) });
      const answered = new Set(saved.filter((r) => r.arabic !== null || SILENT.has(r.kind)).map((r) => r.id));
      if (regions.every((r) => answered.has(r.id))) finish(page, 200, { engine, cached: Boolean(saved.length), regions: saved, summary: null });
      else asked.push({ page, regions: regions.map((r) => ({ ...r, conf: r.confidence })), saved, rest });
    }
    if (!asked.length) return;
    asked.sort((a, b) => a.page.pageIndex - b.page.pageIndex);
    const tier = lunaTierOf({ urgent: body.urgent === true, background: body.background === true });
    const lead = asked[0].page;
    const sources = asked.flatMap(({ regions }) => regions.filter((r) => /\p{L}{2}/u.test(r.source ?? '')).map((r) => ({ source: r.source })));
    const book = memory.book ? null : writeBook(first, sources, memory, body.background === true ? tier : null).catch(() => {});
    const result = await runLunaGroup({
      pages: asked.map(({ page, regions, saved }) => ({
        key: page.pageHash, number: page.pageIndex + 1, regions, ...(saved.length ? { saved } : {}),
        ...(page.image?.data ? { image: `data:${page.image.mediaType};base64,${page.image.data}` } : {}),
        ...(page.sheet?.data ? { sheet: `data:${page.sheet.mediaType};base64,${page.sheet.data}` } : {}),
        ...(page.beside?.length ? { beside: page.beside.slice(0, 40).map((r) => String(r?.source ?? '').trim().slice(0, 300)).filter(Boolean) } : {}),
      })),
      context: { seriesTitle: first.seriesTitle ?? null, chapterNumber: first.chapterNumber ?? null, sourceLang: first.sourceLang ?? 'auto', before: lead.before ?? [] },
      memory, effort: 'none', review: !fast, polish: body.urgent !== true, ready: book, tier, call, ...(sleep ? { sleep } : {}), ...(clock ? { clock } : {}),
      onRegion: (pageHash, region) => send({ t: 'region', pageHash, ...region }),
    });

    const done = [];
    await inTurn(async () => {
      const fresh = await readWork(first.seriesRef);
      const pairs = keepNames(fresh, result, first.chapterKey, lead.pageIndex);
      for (const p of result.presences) { const c = fresh.characters.find((x) => sameName(x.name, p.name)); if (c) c.presence = settlePresence(c.presence, p.presence); }
      const chapter = (fresh.chapters[first.chapterKey] ??= {});
      const spent = (fresh.moments[first.chapterKey] ??= { fx: 0, colour: 0 });
      const slot = result.moment?.fx ? 'fx' : 'colour';
      const allowed = Boolean(result.moment) && spent[slot] < MOMENTS_PER_CHAPTER;
      if (allowed) spent[slot] += 1;
      const peak = allowed && result.moment.weight >= PEAK_WEIGHT && !spent.peak;
      if (peak) spent.peak = 1;
      for (const { page, regions: seen, rest } of asked) {
        const out = result.pages.get(page.pageHash);
        if (out.error) continue;
        const regions = markPeak(harmonizeRegions(out.regions, pairs).map(({ recipe, ...plain }) => (recipe && allowed ? { ...plain, recipe } : plain)), peak);
        done.push({ page, regions, summary: out.summary });
        held.set(`${engine}|${page.pageHash}`, [...rest, ...regions.map((r) => ({ ...r, at: seen.find((x) => x.id === r.id)?.at ?? null }))]);
        chapter[page.pageIndex] = { summary: out.summary, lines: regions.filter((r) => r.arabic).slice(-8).map((r) => ({ speaker: r.speaker, arabic: r.arabic })) };
      }
      while (held.size > MAX_PAGES_HELD) held.delete(held.keys().next().value);
      // آخر أربعة فصول تكفي للسياق
      const chapters = Object.keys(fresh.chapters);
      for (const key of chapters.slice(0, Math.max(0, chapters.length - 4))) if (key !== first.chapterKey) { delete fresh.chapters[key]; delete fresh.moments[key]; }
      const faces = fresh.lookChapter !== first.chapterKey && fresh.lookIdle < LOOKS_IDLE_LIMIT ? pagesWorthALook(done.map((d) => ({ key: d.page.pageHash, regions: d.regions })), fresh.characters) : [];
      if (faces.length) { fresh.lookChapter = first.chapterKey; send({ t: 'want', look: faces }); }
      profileOf(fresh).pages += done.length;
      await storage.set(workKey(first.seriesRef), fresh);
      await charge(result.usd, done.length);
    });
    for (const d of done) finish(d.page, 200, { engine, cached: false, regions: d.regions, summary: d.summary, model: result.model ?? LUNA_MODEL, perf: { ...result.perf, batchWaitMs: 0 } });
    for (const { page } of asked) {
      const out = result.pages.get(page.pageHash);
      if (out.error) finish(page, out.status, { error: OWN_KEY_ERRORS[out.error] ?? out.error });
    }
    // دفتر لم يُبنَ مع الدفعة (كلامها كان في مقصوصات) أو حان أن يكبر: بعد أن اكتمل الرد
    const lines = done.flatMap((d) => d.regions.filter((r) => r.arabic && r.kind !== 'sign').map((r) => ({ source: r.source, arabic: r.arabic })));
    return async () => { await book; await writeBook(first, lines, memory, body.background === true ? tier : null); };
  }

  /**
   * دفتر العمل، كما في الخادم: مع أول دفعة فيها كلام كافٍ، ثم يكبر. `memory` تتغير في مكانها فيقرأ بها محرّر الدفعة. والجيران
   * أعمال هذا الجهاز الأخيرة: لا يأخذ عملان متجاوران الخط نفسه.
   */
  async function writeBook(first, lines, memory, tier) {
    if (lines.length < PROFILE_MIN_LINES) return;
    const old = await inTurn(async () => {
      const work = await readWork(first.seriesRef);
      const profile = profileOf(work);
      if (now() - profile.building < 180_000 || !bookDue({ book: bookOf(work), pages: profile.pages, builtAt: profile.builtAt })) return undefined;
      profile.building = now();
      await storage.set(workKey(first.seriesRef), work);
      return bookOf(work);
    });
    if (old === undefined) return;
    const { usd, book: found } = await buildLunaBook({ title: first.seriesTitle ?? null, lines, earlier: old, characters: memory.characters.slice(0, 24), faces: DIALOGUE_FACES, tier: tier ?? (old ? null : 'fast'), call }).catch(() => ({ usd: 0 }));
    await inTurn(async () => {
      const work = await readWork(first.seriesRef);
      const profile = profileOf(work);
      profile.building = 0;
      if (found) {
        const book = growBook(old, found);
        const faces = (await storage.get(FACES_KEY).catch(() => null)) ?? [];
        book.face ??= pickFace(book.faces, faces.filter((f) => f.ref !== first.seriesRef).map((f) => f.face));
        Object.assign(profile, { genre: book.genre, notes: book.hand, quiet: book.quiet, book, builtAt: profile.pages });
        Object.assign(memory, { book, quiet: book.quiet });
        if (book.face) await storage.set(FACES_KEY, [...faces.filter((f) => f.ref !== first.seriesRef), { ref: first.seriesRef, face: book.face }].slice(-8));
      }
      await storage.set(workKey(first.seriesRef), work);
      await charge(usd, 0);
    });
  }

  /** جواب `want`: ألوان الشخصيات من مصغّرات قليلة، من الجهاز إلى OpenAI كغيرها. */
  async function look(body) {
    const pages = (body.pages ?? []).flatMap((p) => {
      const regions = [...held].find(([key]) => key.endsWith(`|${p.pageHash}`))?.[1];
      return regions && p.image?.data ? [{ image: `data:${p.image.mediaType};base64,${p.image.data}`, lines: regions.filter((r) => r.arabic).map((r) => r.source) }] : [];
    });
    if (!pages.length) return;
    const work = await inTurn(() => readWork(body.seriesRef));
    const read = await readLunaLooks({ title: body.seriesTitle ?? null, pages, characters: work.characters.slice(0, 40), known: work.looks, call });
    await inTurn(async () => {
      const fresh = await readWork(body.seriesRef);
      const looks = mergeLooks(fresh.looks, read.looks);
      fresh.lookIdle = JSON.stringify(looks) !== JSON.stringify(fresh.looks) ? 0 : fresh.lookIdle + (read.usd > 0 ? 1 : 0);
      fresh.looks = looks;
      await storage.set(workKey(body.seriesRef), fresh);
      await charge(read.usd, 0);
    });
  }

  return async function deviceStream(path, body) {
    if (path === '/v1/translate/look') { await look(body ?? {}); return { status: 200, response: Response.json({}) }; }
    if (path !== '/v1/translate/text-batch' || !body?.pages?.length) return { status: 404, error: 'not_found' };
    const encoder = new TextEncoder();
    let open = true;
    const stream = new ReadableStream({
      start(control) {
        const send = (event) => { if (open) control.enqueue(encoder.encode(`${JSON.stringify(event)}\n`)); };
        void (async () => {
          let after = null;
          try { after = await translate(body, send); } catch { /* ما لم تصل نهايته يعيده الطابور */ }
          send({ t: 'done' });
          if (open) { open = false; control.close(); }
          await after?.().catch(() => {});
        })();
      },
      // خرج القارئ: ما أُرسل مدفوع، فيكمل ويُحفظ في ذاكرة العمل
      cancel() { open = false; },
    });
    return { status: 200, response: new Response(stream, { status: 200, headers: { 'content-type': 'application/x-ndjson; charset=utf-8' } }) };
  };
}
