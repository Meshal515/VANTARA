import { beforeEach, describe, expect, it } from 'vitest';
import { sqliteEnv } from './test-d1.ts';
import { handleTranslateText, streamEngineOf, textEngineOf } from './translate.ts';
import { handleTranslateTextBatch } from './translation-batch.ts';
import { handleTranslateLook } from './translation-stream.ts';

/** البث من طرف لطرف على قاعدة حقيقية (SQLite) ومزوّد بديل يبث كبث OpenAI، قطعة قطعة. */
const user = '9e4b51d9-4ca0-4da2-9b1f-2205e67134ed';
const other = 'bedcf897-a6f0-4730-b757-402b14891ca5';
const now = Date.UTC(2026, 11, 30);
// نظرة المحرّر نداء ثانٍ لكل دفعة: لها اختبارها، وبقية الاختبارات تعدّ النداءات بدونها
const setup = (extra = {}) => sqliteEnv({ OPENAI_API_KEY: 'test-key', TRANSLATE_REVIEW: 'off', ...extra });

const page = (index: number, sources: string[] = [`Line ${index}A`, `Line ${index}B`], over = {}) => ({
  pageHash: String(index + 1).repeat(64).slice(0, 64), seriesRef: 'ext:work', chapterKey: 'work#1', pageIndex: index, sourceLang: 'en',
  image: { mediaType: 'image/jpeg', data: '', width: 800, height: 1200 },
  regions: sources.map((source, i) => ({ id: `r${i}`, source, kind: 'speech', box: [10, 10 + i * 100, 100, 90 + i * 100] })),
  ...over,
});
const req = (pages: unknown[], over = {}) => new Request('https://sync.test/v1/translate/text-batch', { method: 'POST', body: JSON.stringify({ pages, stream: true, ...over }) });

interface Asked { i: number; source: string }
interface Answer { cast?: unknown[]; direction?: unknown[]; lines?: unknown[]; details?: unknown[]; new_terms?: unknown[]; characters?: unknown[]; summaries?: unknown[] }
type Body = { input: Array<{ content: Array<{ type: string; text?: string }> }>; reasoning: { effort: string }; text: unknown; service_tier?: string };
const promptOf = (body: Body) => body.input[1]!.content.map((c) => c.text ?? '').join('\n');
const askedOf = (body: Body): Asked[] => [...promptOf(body).matchAll(/^(\d+) \[[^\]]*\] @\d+,\d+: (".*?")(?: ⇒ .*)?$/gm)].map((m) => ({ i: Number(m[1]), source: JSON.parse(m[2]!) as string }));
const row = (i: number, arabic: string, last = '', kind = 'speech', mood = 'calm') => `${i}|${last}|xx|${kind}|${mood}|${arabic}`;
const last = (source: string) => source.split(/\s+/).at(-1)!;
const plain = (asked: Asked[]): Answer => ({ lines: asked.map((a) => row(a.i, `ترجمة ${a.source}`, last(a.source))) });
const USAGE = { input_tokens: 1000, output_tokens: 200, input_tokens_details: { cached_tokens: 500, cache_write_tokens: 100 } };
const USD = (400 * 0.1 + 100 * 0.125 + 500 * 0.01 + 200 * 0.5) / 1e6;

const PROFILE = { genre: 'murim', quiet: false, school: 'old', hand: 'يدٌ جزلة قليلة الكلام.', narrator: 'سرد ملحمي مقتضب.', manners: 'خطاب رسمي بين الطوائف.', names: 'تُترجم أسماء الطوائف.', avoid: ['يا صاح'], daily: ['أجل', 'كلا'], salt: ['هيهات', 'ما توقعتك تجي'], voices: [{ name: 'Min', voice: 'وقور يزن كلامه', habit: 'اسمع يا بني', presence: 'plain' }], phrases: [{ source: 'Heaven Gate', arabic: 'بوابة السماء' }], samples: [{ source: 'Who goes there?', arabic: 'من القادم؟' }], faces: ['legend', 'royal', 'no-such-face'] };
const LOOKS = { looks: [{ name: 'Baek', kind: 'family', color: '#b3202a', accent: null, look: 'أردية قرمزية', basis: 'art', sure: 9 }, { name: 'Ghost', kind: 'person', color: '#ffffff', accent: null, look: 'شبح', basis: 'art', sure: 3 }] };
interface Options { cut?: (call: number) => number | null; gate?: Promise<void>; status?: (call: number) => Response | null; book?: (n: number) => object; bookGate?: Promise<void> }
/** `cut`: نسبة ما يُبث من النص قبل أن ينقطع المزوّد. `gate`: يوقف البث بعد أول فقاعة حتى يُفتح. */
function luna(answer: (asked: Asked[], call: number) => Answer, options: Options = {}) {
  const calls: Body[] = [];
  const profiles: Body[] = [];
  const fetcher = (async (_url: unknown, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body)) as Body;
    // دفتر العمل نداء خلفي مستقل عن نداءات الترجمة
    const side = { work_book: options.book?.(profiles.length + 1) ?? PROFILE, work_looks: LOOKS }[(body.text as { format: { name: string } }).format.name];
    const character = Boolean(side);
    (character ? profiles : calls).push(body);
    const call = calls.length;
    const failed = character ? null : options.status?.(call);
    if (failed) return failed;
    const full = side ? JSON.stringify(side) : JSON.stringify({ lines: [], details: [], new_terms: [], characters: [], summaries: [], ...answer(askedOf(body), call) });
    const cut = character ? null : options.cut?.(call) ?? null;
    const text = cut === null ? full : full.slice(0, Math.floor(full.length * cut));
    const encoder = new TextEncoder();
    return new Response(new ReadableStream<Uint8Array>({
      async start(c) {
        const event = (type: string, data: object) => {
          // حدود الشبكة لا تحترم الأسطر: كل حدث يُقسم قطعتين
          const bytes = encoder.encode(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
          c.enqueue(bytes.slice(0, 33));
          c.enqueue(bytes.slice(33));
        };
        event('response.created', { response: { status: 'in_progress' } });
        if (character && options.bookGate) await options.bookGate;
        for (let i = 0; i < text.length; i += 7) {
          event('response.output_text.delta', { delta: text.slice(i, i + 7) });
          if (i > full.indexOf('","') && options.gate) await options.gate;
        }
        if (cut !== null) { await new Promise((r) => setTimeout(r, 1)); c.error(new Error('socket closed')); return; }
        event('response.completed', { response: { status: 'completed', model: 'gpt-6-luna', service_tier: 'default', usage: USAGE } });
        c.close();
      },
    }), { status: 200 });
  }) as unknown as typeof fetch;
  return { fetch: fetcher, calls, profiles };
}

interface Region { recipe?: Record<string, unknown>; id: string; arabic: string | null; kind: string; source?: string; speaker?: string | null }
interface Event { mood?: string; look?: string[]; t: string; pageHash?: string; id?: string; arabic?: string | null; kind?: string; status?: number; body?: { cached?: boolean; engine?: string; error?: string; regions?: Region[]; summary?: string | null } }
const read = async (response: Response) => (await response.text()).trim().split('\n').map((line) => JSON.parse(line) as Event);
const pagesOf = (events: Event[]) => events.filter((e) => e.t === 'page');
const regionsOf = (events: Event[]) => events.filter((e) => e.t === 'region');
type Env = Parameters<typeof handleTranslateTextBatch>[1];
const run = async (env: Env, pages: unknown[], fetcher: typeof fetch, over = {}, who = user) => {
  const kept: Array<Promise<unknown>> = [];
  const events = await read(await handleTranslateTextBatch(req(pages, over), env, who, now, { fetch: fetcher, sleep: () => new Promise((r) => setTimeout(r, 5)), waitUntil: (p) => kept.push(p) }));
  await Promise.all(kept);
  return events;
};
type Db = ReturnType<typeof setup>['db'];
const one = (db: Db, sql: string) => db.prepare(sql).get() as Record<string, number> | undefined;
const clean = (db: Db) => {
  expect(one(db, 'SELECT COUNT(*) AS n FROM translation_inflight')?.n).toBe(0);
  expect(one(db, 'SELECT COALESCE(SUM(reserved), 0) AS n FROM translation_spend')?.n).toBeCloseTo(0, 12);
};

describe('streamed page batches', () => {
  it('delivers each bubble while the model is still writing, then the saved page', async () => {
    const { env, db } = setup();
    let open!: () => void;
    const gate = new Promise<void>((r) => (open = r));
    const gpt = luna(plain, { gate });
    const response = await handleTranslateTextBatch(req([page(0), page(1)]), env, user, now, { fetch: gpt.fetch });
    expect(response.headers.get('content-type')).toContain('application/x-ndjson');
    const reader = response.body!.getReader();
    const early = JSON.parse(new TextDecoder().decode((await reader.read()).value)) as Event;
    // المزوّد ما زال واقفًا: الفقاعة الأولى وصلت ولم يُحفظ شيء بعد
    expect(early).toEqual({ t: 'region', pageHash: page(0).pageHash, id: 'r0', arabic: 'ترجمة Line 0A', kind: 'speech', mood: 'calm', emphasis: [] });
    expect(one(db, 'SELECT COUNT(*) AS n FROM translation_pages')?.n).toBe(0);
    open();
    let rest = '';
    for (;;) { const { value, done } = await reader.read(); if (done) break; rest += new TextDecoder().decode(value); }
    const events = rest.trim().split('\n').map((l) => JSON.parse(l) as Event);
    expect(events.map((e) => e.t)).toEqual(['region', 'region', 'region', 'page', 'page', 'done']);
    expect(pagesOf(events).map((e) => [e.status, e.body?.cached, e.body?.regions?.map((r) => r.arabic)])).toEqual([
      [200, false, ['ترجمة Line 0A', 'ترجمة Line 0B']], [200, false, ['ترجمة Line 1A', 'ترجمة Line 1B']],
    ]);
    expect(gpt.calls).toHaveLength(1);
    expect(one(db, 'SELECT usd FROM translation_spend')?.usd).toBeCloseTo(USD, 12);
    expect(one(db, 'SELECT pages FROM translation_usage')?.pages).toBe(2);
    clean(db);
  });

  it('works without an image, sends one when given, and keeps the cached prefix identical', async () => {
    const { env } = setup();
    const gpt = luna(plain);
    await run(env, [page(0)], gpt.fetch);
    await run(env, [page(1, ['Hi'], { image: { mediaType: 'image/jpeg', data: 'AAAA', width: 800, height: 1200 } }), page(2)], gpt.fetch);
    expect(gpt.calls.map((c) => c.input[1]!.content.filter((x) => x.type === 'input_image').length)).toEqual([0, 1]);
    const prefix = (c: Body) => JSON.stringify([c.input[0], c.text]);
    expect(prefix(gpt.calls[0]!)).toBe(prefix(gpt.calls[1]!));
  });

  it('a saved page comes back with its bubbles and no call; the old endpoint reads it too', async () => {
    const { env } = setup();
    const gpt = luna(plain);
    await run(env, [page(0)], gpt.fetch);
    const events = await run(env, [page(0)], gpt.fetch, {}, other);
    expect(events.map((e) => e.t)).toEqual(['region', 'region', 'page', 'done']);
    expect(pagesOf(events)[0]?.body).toMatchObject({ cached: true, engine: streamEngineOf(env) });
    const old = await handleTranslateText(new Request('https://x/', { method: 'POST', body: JSON.stringify(page(0)) }), env, user, now, { fetch: gpt.fetch });
    expect(await old.json()).toMatchObject({ cached: true, engine: streamEngineOf(env) });
    expect(gpt.calls).toHaveLength(1);
  });

  it('prefers the old quality translation when both are saved', async () => {
    const { env } = setup();
    await run(env, [page(0)], luna(plain).fetch);
    await env.DB.prepare("INSERT INTO translation_pages SELECT page_hash, ?, series_ref, chapter_key, page_index, source_lang, width, height, REPLACE(regions_json, 'ترجمة', 'جودة'), summary, created_by, created_at FROM translation_pages").bind(textEngineOf(env)).run();
    expect((await run(env, [page(0)], luna(plain).fetch))[0]?.arabic).toBe('جودة Line 0A');
  });

  it('details never delay the Arabic: speaker, corrected source and summary land in the final page', async () => {
    const { env } = setup();
    const gpt = luna(() => ({
      lines: [row(1, 'توقف *الآن!*', 'now', 'speech', 'shout'), row(2, 'بوم', 'boom', 'sfx'), row(9, 'مختلق')],
      details: [{ i: 1, speaker: 'Jin', source: 'STOP NOW!' }],
      summaries: [{ page: 1, text: 'جين يوقفهم.' }],
    }));
    // المؤثر على الرسم نفسه (free): يبقى كما رُسم
    const mixed = page(0, ['ST0P NOW!', 'BOOM']);
    mixed.regions[1]!.kind = 'free';
    const events = await run(env, [mixed], gpt.fetch);
    expect(regionsOf(events).map((e) => [e.id, e.arabic, e.kind])).toEqual([['r0', 'توقف الآن!', 'speech'], ['r1', null, 'sfx']]);
    const body = pagesOf(events)[0]!.body!;
    expect(body.summary).toBe('جين يوقفهم.');
    // بلا lettering: الأسلوب من الجهاز ولا ينتظر الرد
    expect(body.regions).toEqual([
      { id: 'r0', source: 'STOP NOW!', kind: 'speech', arabic: 'توقف الآن!', lang: 'en', speaker: 'Jin', mood: 'shout', emphasis: ['الآن'] },
      { id: 'r1', source: 'BOOM', kind: 'sfx', arabic: null, left: 'effect', lang: 'en', speaker: null, mood: 'calm', emphasis: [] },
    ]);
  });
});

describe('a stream that breaks', () => {
  it('provider dies mid-way: only the missing bubbles are asked again, nothing is lost or shown twice', async () => {
    const { env, db } = setup();
    const gpt = luna(plain, { cut: (call) => (call === 1 ? 0.6 : null) });
    const events = await run(env, [page(0), page(1), page(2)], gpt.fetch);
    expect(gpt.calls).toHaveLength(2);
    const again = askedOf(gpt.calls[1]!);
    expect(again.length).toBeGreaterThan(0);
    expect(again.length).toBeLessThan(6);
    const seen = regionsOf(events).map((e) => `${e.pageHash?.[0]}${e.id}`);
    expect([seen.length, new Set(seen).size]).toEqual([6, 6]);
    expect(pagesOf(events).map((e) => e.body?.regions?.length)).toEqual([2, 2, 2]);
    // المنقطع بلا عدّاد يُقدَّر ولا يمر مجانًا
    expect(one(db, 'SELECT usd FROM translation_spend')?.usd).toBeGreaterThan(USD);
    expect(one(db, 'SELECT pages FROM translation_usage')?.pages).toBe(3);
    clean(db);
  });

  it('provider dies twice: what arrived is saved, untouched pages are given back, and a retry asks for the rest alone', async () => {
    const { env, db } = setup();
    const gpt = luna(plain, { cut: (call) => (call === 1 ? 0.45 : 0) });
    const events = await run(env, [page(0), page(1), page(2)], gpt.fetch);
    const status = pagesOf(events).map((e) => e.status);
    expect(status).toContain(200);
    expect(status).toContain(502);
    expect(one(db, 'SELECT pages FROM translation_usage')?.pages).toBe(status.filter((s) => s === 200).length);
    clean(db);
    const later = luna(plain);
    const retry = await run(env, [page(0), page(1), page(2)], later.fetch);
    expect(askedOf(later.calls[0]!)).toHaveLength(6 - regionsOf(events).length);
    expect(pagesOf(retry).every((e) => e.status === 200 && e.body?.regions?.length === 2)).toBe(true);
    expect(one(db, 'SELECT pages FROM translation_usage')?.pages).toBe(3);
    clean(db);
  });

  it('the reader leaves mid-stream: work finishes under waitUntil, and coming back is free', async () => {
    const { env, db } = setup();
    let open!: () => void;
    const gate = new Promise<void>((r) => (open = r));
    const gpt = luna(plain, { gate });
    const kept: Array<Promise<unknown>> = [];
    const response = await handleTranslateTextBatch(req([page(0)]), env, user, now, { fetch: gpt.fetch, waitUntil: (p) => kept.push(p) });
    const reader = response.body!.getReader();
    await reader.read();
    await reader.cancel();
    open();
    await Promise.all(kept);
    clean(db);
    expect(pagesOf(await run(env, [page(0)], gpt.fetch))[0]?.body?.cached).toBe(true);
    expect(gpt.calls).toHaveLength(1);
    expect(one(db, 'SELECT pages FROM translation_usage')?.pages).toBe(1);
  });

  it('a passing 504 (seen for real, with an HTML body) is retried inside the call', async () => {
    const { env, db } = setup();
    const gpt = luna(plain, { status: (call) => (call === 1 ? new Response('<html>504 Gateway Time-out</html>', { status: 504 }) : null) });
    expect(pagesOf(await run(env, [page(0)], gpt.fetch))[0]?.status).toBe(200);
    expect(gpt.calls).toHaveLength(2);
    clean(db);
  });

  it.each([
    [429, { error: { code: 'rate_limit_exceeded' } }, 429, 'busy', 1], [429, { error: { code: 'insufficient_quota' } }, 402, 'no_credit', 1],
    [401, {}, 503, 'translation_not_configured', 1], [500, {}, 502, 'upstream', 2],
  ])('provider %s costs nothing and leaves nothing behind', async (status, body, expected, error, calls) => {
    const { env, db } = setup();
    const gpt = luna(plain, { status: () => Response.json(body, { status }) });
    const events = await run(env, [page(0), page(1)], gpt.fetch);
    expect(pagesOf(events).map((e) => [e.status, e.body?.error])).toEqual([[expected, error], [expected, error]]);
    expect(gpt.calls).toHaveLength(calls);
    expect(one(db, 'SELECT usd FROM translation_spend')?.usd).toBe(0);
    expect(one(db, 'SELECT pages FROM translation_usage')?.pages).toBe(0);
    expect(one(db, 'SELECT COUNT(*) AS n FROM translation_usage_chapters')?.n).toBe(0);
    clean(db);
  });
});

it('numbering that drifts (seen for real on a sentence split across captions) never puts Arabic on the wrong bubble', async () => {
  const { env } = setup();
  const captions = ['THE WARRIORS', 'OF COUNTLESS', 'BATTLES,', 'WITHOUT REACHING THE DARK LORD EVEN ONCE,', 'HAD JUST FADED AWAY.'];
  const gpt = luna((asked, call) => (call > 1 ? plain(asked) : { lines: [
    row(1, 'المحاربون', 'warriors'), row(2, 'في معارك لا تُحصى،', 'countless'),
    row(3, 'دون أن يبلغوا سيد الظلام،', 'once'), row(4, 'تلاشوا.', 'away'),
  ] }));
  const events = await run(env, [page(0, captions)], gpt.fetch);
  expect(askedOf(gpt.calls[1]!).map((a) => a.source)).toEqual(['Of countless', 'Battles,', 'Without reaching the dark lord even once,', 'Had just faded away.']);
  const texts = pagesOf(events)[0]!.body!.regions!.map((r) => r.arabic);
  expect(texts[2]).toBe('ترجمة Battles،');
  expect(texts[3]).toContain('reaching');
  expect(new Set(regionsOf(events).map((e) => e.id)).size).toBe(5);
});

it('half a sentence swallowed by its neighbour: both halves are asked again together, and the reader sees the new split', async () => {
  const { env } = setup();
  const gpt = luna((asked, call) => ({ lines: call === 1
    ? [row(1, 'في معارك لا تُحصى،', 'countless'), row(2, '،', 'battles'), row(3, 'نعم.', 'yes')]
    : asked.map((a) => row(a.i, a.i === 1 ? 'في معارك' : 'لا تُحصى،', last(a.source))) }));
  const events = await run(env, [page(0, ['OF COUNTLESS', 'BATTLES,', 'YES.'])], gpt.fetch);
  expect(askedOf(gpt.calls[1]!).map((a) => a.i)).toEqual([1, 2]);
  expect(pagesOf(events)[0]!.body!.regions!.map((r) => r.arabic)).toEqual(['في معارك', 'لا تُحصى،', 'نعم.']);
  expect(regionsOf(events).at(-2)).toMatchObject({ id: 'r0', arabic: 'في معارك' });
});

it('a doubtful reading is marked, and an honest blank is left as drawn after one more try', async () => {
  const { env } = setup();
  const gpt = luna((asked) => ({ lines: asked.map((a) => row(a.i, a.source === 'Nt' ? '' : 'نعم', last(a.source))) }));
  const doubtful = page(0, ['NT', 'YES']);
  Object.assign(doubtful.regions[0]!, { confidence: 0.71 });
  const events = await run(env, [doubtful], gpt.fetch);
  expect(promptOf(gpt.calls[0]!)).toContain('1 [bubble?]');
  expect(promptOf(gpt.calls[0]!)).toContain('2 [bubble]');
  expect(gpt.calls).toHaveLength(2);
  expect(pagesOf(events)[0]).toMatchObject({ status: 200, body: { regions: [{ id: 'r1', arabic: 'نعم' }] } });
});

it('a bubble with no words is answered here, without paying to ask', async () => {
  const { env } = setup();
  const gpt = luna(plain);
  const events = await run(env, [page(0, ['...', 'HI THERE', '?!'])], gpt.fetch);
  expect(gpt.calls).toHaveLength(1);
  expect(askedOf(gpt.calls[0]!)).toHaveLength(1);
  expect(pagesOf(events)[0]!.body!.regions!.map((r) => [r.kind, r.arabic === null])).toEqual([['sign', true], ['speech', false], ['sign', true]]);
});

describe('the old rules still hold', () => {
  it('the same page from two streams, and from the old endpoint, is paid once', async () => {
    const { env, db } = setup();
    const gpt = luna(plain);
    const slow = (async (...a: Parameters<typeof fetch>) => { await new Promise((r) => setTimeout(r, 40)); return gpt.fetch(...a); }) as typeof fetch;
    const old = async () => {
      await new Promise((r) => setTimeout(r, 10));
      const body = page(0, undefined, { image: { mediaType: 'image/jpeg', data: 'AAAA', width: 800, height: 1200 } });
      const res = await handleTranslateText(new Request('https://x/', { method: 'POST', body: JSON.stringify(body) }), env, other, now, { fetch: slow, sleep: () => new Promise((r) => setTimeout(r, 10)) });
      return (await res.json()) as { cached: boolean };
    };
    const [a, b, c] = await Promise.all([run(env, [page(0)], slow), run(env, [page(0), page(1)], slow, {}, other), old()]);
    expect(pagesOf(a)[0]?.status).toBe(200);
    expect(pagesOf(b).map((e) => e.status)).toEqual([200, 200]);
    expect(c.cached).toBe(true);
    expect(gpt.calls.flatMap(askedOf).map((x) => x.source).sort()).toEqual(['Line 0A', 'Line 0B', 'Line 1A', 'Line 1B']);
    clean(db);
  });

  it('monthly cap and weekly limit stop the call; finishing a holed page is not blocked by the week', async () => {
    const capped = setup({ TRANSLATE_MONTHLY_BUDGET_USD: '0.01' });
    capped.db.prepare('INSERT INTO translation_spend (month, usd, reserved, updated_at) VALUES (?, 0.01, 0, 0)').run('m:2026-12');
    const gpt = luna(plain);
    expect(pagesOf(await run(capped.env, [page(0)], gpt.fetch))[0]).toMatchObject({ status: 429, body: { error: 'monthly_budget' } });
    const weekly = setup({ TRANSLATE_WEEKLY_PAGES: '1', TRANSLATE_WEEKLY_CHAPTERS: '1' });
    const half = luna((asked) => ({ lines: plain(asked).lines!.slice(0, 1) }), { status: (call) => (call === 2 ? Response.json({}, { status: 400 }) : null) });
    await run(weekly.env, [page(0)], half.fetch);
    const next = { chapterKey: 'work#2' };
    const events = await run(weekly.env, [page(0, undefined, next), page(1, undefined, next)], gpt.fetch);
    expect(pagesOf(events).map((e) => [e.pageHash?.[0], e.status, e.body?.regions?.length ?? e.body?.error]).sort()).toEqual([['1', 200, 2], ['2', 429, 'weekly_limit']]);
    expect(gpt.calls).toHaveLength(1);
    clean(weekly.db);
  });

  it('forbidden God wording is never shown: it waits for its correction', async () => {
    const { env } = setup();
    const gpt = luna((asked, call) => ({ lines: asked.map((a) => row(a.i, /god/i.test(a.source) ? (call === 1 ? 'يا إلهي العظيم' : 'أيها الحاكم العظيم') : 'نعم')) }));
    const events = await run(env, [page(0, ['OH GREAT GOD', 'YES'])], gpt.fetch);
    expect(regionsOf(events).map((e) => e.arabic)).toEqual(['نعم', 'أيها الحاكم العظيم']);
    expect(askedOf(gpt.calls[1]!)).toHaveLength(1);
    const stubborn = luna((asked) => ({ lines: asked.map((a) => row(a.i, 'الآلهة عادوا')) }));
    const worst = await run(env, [page(1, ['THE GODS ARE BACK'])], stubborn.fetch);
    expect(regionsOf(worst)[0]?.arabic).toBe('الملوك عادوا');
    expect(JSON.stringify(worst)).not.toContain('الآلهة');
  });

  it('two halves of a chapter translated at once end with one spelling of the same name', async () => {
    const { env } = setup();
    const gpt = luna((asked) => {
      const name = asked[0]!.source.endsWith('0') ? 'غومون ريونغ' : 'جومونريونج';
      return { lines: asked.map((a) => row(a.i, `ذهب ${name} وب${name} ثأر، وجومونريونجي شيء`)), ...(asked[0]!.source.endsWith('0') ? { characters: [{ name: 'Goomoonryong', arabic: name, gender: 'male' }] } : { new_terms: [{ term: 'GOOMOONRYONG', arabic: name, kind: 'name', note: null }] }) };
    });
    const [a, b] = await Promise.all([run(env, [page(0, ['GOOMOONRYONG 0'])], gpt.fetch), run(env, [page(7, ['GOOMOONRYONG 7'])], gpt.fetch)]);
    const kept = pagesOf(a)[0]!.body!.regions![0]!.arabic!.includes('غومون ريونغ') ? 'غومون ريونغ' : 'جومونريونج';
    // جزء من كلمة أخرى لا يُمس، والسوابق تبقى
    for (const events of [a, b]) expect(pagesOf(events)[0]!.body!.regions![0]!.arabic).toBe(`ذهب ${kept} وب${kept} ثأر، وجومونريونجي شيء`);
    const next = luna(plain);
    await run(env, [page(8, ['WHERE IS GOOMOON- RYONG?'])], next.fetch);
    expect(promptOf(next.calls[0]!).toLowerCase()).toContain(`goomoonryong → ${kept}`);
  });

  it('stays within the free plan: a cold batch of six pages with 45 new names stays under 36 statements, building the work character included', async () => {
    const { env } = setup();
    let statements = 0;
    const prepare = env.DB.prepare.bind(env.DB);
    env.DB.prepare = (sql: string) => { statements++; return prepare(sql); };
    const gpt = luna((asked) => ({ ...plain(asked), new_terms: Array.from({ length: 30 }, (_, i) => ({ term: `T${i}`, arabic: `م${i}`, kind: 'name', note: null })), characters: Array.from({ length: 15 }, (_, i) => ({ name: `C${i}`, arabic: `ش${i}`, gender: 'male' })) }));
    expect(pagesOf(await run(env, Array.from({ length: 6 }, (_, i) => page(i)), gpt.fetch)).every((e) => e.status === 200)).toBe(true);
    expect(statements).toBeLessThanOrEqual(36);
    expect((await env.DB.prepare('SELECT COUNT(*) AS n FROM translation_terms').first<{ n: number }>())?.n).toBe(30);
  });
});

it('the editor looks again after the Arabic is on screen, and changes only what must change', async () => {
  const { env } = setup({ TRANSLATE_REVIEW: 'on' });
  const gpt = luna((asked, call) => (call === 1 ? plain(asked) : { lines: [row(2, 'أنتِ الوحيدة التي آمنت بي.', '0B')] }));
  const events = await run(env, [page(0)], gpt.fetch);
  expect(regionsOf(events).map((e) => e.arabic)).toEqual(['ترجمة Line 0A', 'ترجمة Line 0B']);
  expect(pagesOf(events)[0]!.body!.regions!.map((r) => r.arabic)).toEqual(['ترجمة Line 0A', 'أنتِ الوحيدة التي آمنت بي.']);
  expect(gpt.calls.map((c) => c.reasoning.effort)).toEqual(['none', 'low']);
  expect(promptOf(gpt.calls[1]!)).toContain('⇒ (speech, calm) "ترجمة Line 0B"');
  const quick = luna(plain);
  await run(env, [page(1, undefined, { speed: 'fast' })], quick.fetch);
  expect(quick.calls.map((c) => c.reasoning.effort)).toEqual(['none']);
});

it('the page being read pays for speed, pre-translation takes the half-price lane, the rest is standard', async () => {
  const { env } = setup();
  const gpt = luna(plain);
  await run(env, [page(0)], gpt.fetch, { urgent: true });
  await run(env, [page(1)], gpt.fetch, { background: true });
  await run(env, [page(2)], gpt.fetch);
  expect(gpt.calls.map((c) => c.service_tier ?? null)).toEqual(['fast', 'flex', null]);
});

describe('each work has its own character', () => {
  const eight = (n: number) => page(n, Array.from({ length: 4 }, (_, i) => `ELDER MIN SPEAKS ${n} ${i}.`));
  it('gets its own translator\'s book with its very first batch, once, and every later prompt is written in that hand', async () => {
    const { env, db } = setup();
    const gpt = luna((asked) => ({ ...plain(asked), characters: [{ name: 'Min', arabic: 'مين', gender: 'male' }] }));
    const first = await run(env, [eight(0), eight(1)], gpt.fetch);
    expect(first.at(-1)?.t).toBe('done');
    // من أول رد: عالمه وخط حواره، لا من الفصل الثاني
    expect(pagesOf(first)[0]?.body).toMatchObject({ work: { genre: 'murim', quiet: false, face: 'legend' } });
    expect(gpt.profiles).toHaveLength(1);
    const second = await run(env, [eight(2), eight(3)], gpt.fetch);
    expect(gpt.profiles).toHaveLength(1);
    expect(promptOf(gpt.calls[0]!)).not.toContain('The book you work from');
    for (const part of ['يدٌ جزلة قليلة الكلام', 'سرد ملحمي مقتضب', 'Min → مين, male', 'Min: وقور يزن كلامه، ولازمته «اسمع يا بني»', '"Who goes there?" → من القادم؟', 'هيهات']) expect(promptOf(gpt.calls[1]!)).toContain(part);
    // عبارة العمل حين تظهر وحدها، والعامية لا تدخل الدفتر
    for (const part of ['بوابة السماء', 'توقعتك']) expect(promptOf(gpt.calls[1]!)).not.toContain(part);
    expect(pagesOf(second)[0]?.body).toMatchObject({ work: { genre: 'murim', face: 'legend' } });
    // كلفته مسجّلة كغيره، ولا تُحسب صفحة
    expect(one(db, 'SELECT usd FROM translation_spend')?.usd).toBeCloseTo(USD * 3, 12); // ترجمتان ودفتر واحد
    expect(one(db, 'SELECT pages FROM translation_usage')?.pages).toBe(4);
    clean(db);
  });
  it('parallel first batches build it once; a failed build is tried again later; too few lines wait', async () => {
    const { env, db } = setup();
    const gpt = luna(plain);
    await run(env, [page(8, ['HI.'])], gpt.fetch);
    expect(gpt.profiles).toHaveLength(0);
    const broken = (async (url: Parameters<typeof fetch>[0], init?: RequestInit) => (String(init?.body).includes('work_book') ? new Response('{}', { status: 500 }) : gpt.fetch(url, init))) as typeof fetch;
    await run(env, [eight(0), eight(1)], broken);
    expect(one(db, 'SELECT COUNT(notes) AS n FROM translation_profiles')?.n).toBe(0);
    await Promise.all([run(env, [eight(2), eight(3)], gpt.fetch), run(env, [eight(4), eight(5)], gpt.fetch)]);
    expect(gpt.profiles).toHaveLength(1);
    clean(db);
  });
  it('no bubble waits for the book, and a book that never comes does not hold the page', async () => {
    const { env } = setup();
    let open = () => {};
    const gpt = luna(plain, { bookGate: new Promise((r) => { open = r; }) });
    const kept: Array<Promise<unknown>> = [];
    const response = await handleTranslateTextBatch(req([eight(0), eight(1)]), env, user, now, { fetch: gpt.fetch, sleep: async () => {}, waitUntil: (p) => kept.push(p) });
    // الدفتر معلّق: كل الفقاعات والصفحتان و`done` تصل قبله
    const events = await read(response);
    expect([regionsOf(events).length, pagesOf(events).map((e) => e.status), events.at(-1)?.t]).toEqual([8, [200, 200], 'done']);
    open();
    await Promise.all(kept);
    // ويُحفظ للصفحات بعدها
    expect(pagesOf(await run(env, [eight(2)], gpt.fetch))[0]!.body).toMatchObject({ work: { genre: 'murim', face: 'legend' } });
  });
  it('grows after about a chapter and never changes what the reader already knows', async () => {
    const { env, db } = setup();
    const gpt = luna(plain, { book: (n) => (n === 1 ? PROFILE : { ...PROFILE, genre: 'royal', hand: 'يدٌ أخرى.', voices: [{ name: 'Min', voice: 'صوت مختلف', habit: null, presence: 'plain' }, { name: 'Sua', voice: 'سريعة ساخرة', habit: null, presence: 'plain' }], phrases: [{ source: 'heaven gate', arabic: 'باب الجنة' }, { source: 'Iron Oath', arabic: 'قسم الحديد' }], faces: ['novel'] }) });
    const own = (n: number) => ({ ...eight(n), pageHash: (n + 16).toString(16).padStart(64, 'a') });
    for (let n = 0; n < 24; n += 2) await run(env, [own(n), own(n + 1)], gpt.fetch);
    await run(env, [own(24)], gpt.fetch);
    expect(gpt.profiles).toHaveLength(2);
    // الثاني يرى صفحات الفصل لا دفعته، والدفتر الأول أمامه
    expect(promptOf(gpt.profiles[1]!)).toContain('يدٌ جزلة قليلة الكلام');
    expect((promptOf(gpt.profiles[1]!).match(/⇒/g) ?? []).length).toBeGreaterThan(20);
    const book = JSON.parse(String(one(db, 'SELECT book FROM translation_profiles')?.book)) as { voices: Array<{ name: string; voice: string }>; phrases: Array<{ arabic: string }>; face: string; school: string };
    expect(book.voices.map((v) => [v.name, v.voice])).toEqual([['Min', 'وقور يزن كلامه'], ['Sua', 'سريعة ساخرة']]);
    expect(book.phrases.map((p) => p.arabic)).toEqual(['بوابة السماء', 'قسم الحديد']);
    expect([book.face, book.school]).toEqual(['legend', 'old']);
  });
  it('two works side by side do not wear the same dialogue face while another suits', async () => {
    const { env } = setup();
    const gpt = luna(plain);
    const faces = [];
    for (const n of [0, 1, 2]) faces.push((pagesOf(await run(env, [page(n, Array.from({ length: 6 }, (_, i) => `LINE NUMBER ${i} HERE.`), { seriesRef: `ext:work${n}`, chapterKey: `work${n}#1` })], gpt.fetch))[0]!.body as { work: { face: string } }).work.face);
    expect(faces.slice(0, 2)).toEqual(['legend', 'royal']);
    expect(['legend', 'royal']).toContain(faces[2]);
  });
});

describe('nothing foreign stays in a bubble', () => {
  it('a scream the model calls an effect is still said in Arabic, and a page saved before that is healed without a call', async () => {
    const { env } = setup();
    const gpt = luna((asked) => ({ lines: asked.map((a) => row(a.i, '', last(a.source), 'sfx', 'scream')) }));
    const cries = page(0, ['GAHHH!!', 'HIC... UHN...']);
    const events = await run(env, [cries], gpt.fetch);
    expect(regionsOf(events).map((e) => [e.kind, e.arabic])).toEqual([['speech', 'آآآه!!'], ['speech', 'هِئ… آه…']]);
    expect(gpt.calls).toHaveLength(1);
    const { env: older } = setup();
    await older.DB.prepare("INSERT INTO translation_pages (page_hash, engine, series_ref, chapter_key, page_index, source_lang, width, height, regions_json, summary, created_by, created_at) VALUES (?, ?, 'ext:work', 'work#1', 0, 'en', 800, 1200, ?, NULL, ?, 0)")
      .bind(cries.pageHash, textEngineOf(older), JSON.stringify([{ id: 'r0', source: 'GAHHH!!', kind: 'sfx', arabic: null, speaker: null }, { id: 'r1', source: 'HIC... UHN...', kind: 'sfx', arabic: null, speaker: null }]), user).run();
    const silent = luna(plain);
    expect(pagesOf(await run(older, [cries], silent.fetch))[0]!.body!.regions!.map((r) => r.arabic)).toEqual(['آآآه!!', 'هِئ… آه…']);
    expect(silent.calls).toHaveLength(0);
  });
  it('a word that is no cry is asked again, and an answer in the original language is not an answer', async () => {
    const { env } = setup();
    const gpt = luna((asked, call) => ({ lines: asked.map((a) => row(a.i, call === 1 ? (a.source === '쳇, 가자.' ? '快逃！' : '') : `عربي ${a.i}`, last(a.source), a.source === 'Yuta.' && call === 1 ? 'sign' : 'speech')) }));
    const events = await run(env, [page(0, ['YUTA.', '쳇, 가자.'])], gpt.fetch);
    expect(pagesOf(events)[0]!.body!.regions!.map((r) => [r.kind, r.arabic])).toEqual([['speech', 'عربي 1'], ['speech', 'عربي 2']]);
    expect(gpt.calls).toHaveLength(2);
  });
  it('a name called out alone is said, even when the model keeps taking it for a label', async () => {
    const { env } = setup();
    let silent = false;
    const gpt = luna((asked) => (silent ? { lines: asked.map((a) => row(a.i, '', last(a.source), 'sign')) } : { ...plain(asked), characters: [{ name: 'Yuta', arabic: 'يوتا', gender: 'male' }] }));
    await run(env, [page(0, ['YUTA, COME HERE.'])], gpt.fetch);
    silent = true;
    expect(regionsOf(await run(env, [page(1, ['YUTA...!'])], gpt.fetch)).map((e) => [e.kind, e.arabic])).toEqual([['speech', 'يوتا…!']]);
  });
  it('what is left is left on purpose and says why: no second question, now or on another device', async () => {
    const { env } = setup();
    const left: Record<string, string> = { 'Krakoom': 'sfx', 'Nikos': 'logo', 'Coffee': 'decor', 'MangaHive.to': 'watermark', 'Translator: Rin': 'credit' };
    const gpt = luna((asked) => ({ lines: asked.map((a) => row(a.i, left[a.source] ? '' : `ترجمة ${a.source}`, last(a.source), left[a.source] ?? 'speech')) }));
    const art = page(0, Object.keys(left));
    art.regions.forEach((r) => { r.kind = 'free'; });
    const events = await run(env, [art], gpt.fetch);
    const seen = (list: Event[]) => pagesOf(list)[0]!.body!.regions!.map((r) => [r.kind, r.arabic, (r as { left?: string }).left]);
    const want = [['sfx', null, 'effect'], ['sign', null, 'logo'], ['sign', null, 'decor'], ['credit', null, 'watermark'], ['credit', null, 'credit']];
    expect(seen(events)).toEqual(want);
    expect(regionsOf(events).map((e) => (e as { left?: string }).left)).toEqual(['effect', 'logo', 'decor', 'watermark', 'credit']);
    expect(seen(await run(env, [art], gpt.fetch, {}, other))).toEqual(want);
    expect(gpt.calls).toHaveLength(1);
  });
  it('words over the art that look like talk get a second look before they are left; the second answer stands', async () => {
    const { env } = setup();
    const gpt = luna((asked, call) => ({ lines: asked.map((a) => (call === 1 || a.source === 'Summer sale, everything must go!' ? row(a.i, '', last(a.source), 'decor') : row(a.i, `ترجمة ${a.source}`, last(a.source)))) }));
    const art = page(0, ["DON'T GO.", 'SUMMER SALE, EVERYTHING MUST GO!', 'COFFEE']);
    art.regions.forEach((r) => { r.kind = 'free'; });
    expect(pagesOf(await run(env, [art], gpt.fetch))[0]!.body!.regions!.map((r) => [r.arabic, (r as { left?: string }).left ?? null])).toEqual([["ترجمة Don't go.", null], [null, 'decor'], [null, 'decor']]);
    expect(gpt.calls.map((c) => askedOf(c).map((a) => a.source))).toEqual([["Don't go.", 'Summer sale, everything must go!', 'Coffee'], ["Don't go.", 'Summer sale, everything must go!']]);
    expect(pagesOf(await run(env, [art], gpt.fetch))[0]!.body!.cached).toBe(true);
    expect(gpt.calls).toHaveLength(2);
  });
  it('a page saved before reasons existed: talk over the art that was silently dropped is asked once, real effects are not', async () => {
    const { env } = setup();
    const art = page(0, ['HE NEVER CAME BACK.', 'KRAKOOM']);
    art.regions.forEach((r) => { r.kind = 'free'; });
    await env.DB.prepare("INSERT INTO translation_pages (page_hash, engine, series_ref, chapter_key, page_index, source_lang, width, height, regions_json, summary, created_by, created_at) VALUES (?, ?, 'ext:work', 'work#1', 0, 'en', 800, 1200, ?, NULL, ?, 0)")
      .bind(art.pageHash, textEngineOf(env), JSON.stringify(art.regions.map((r) => ({ id: r.id, source: r.source, kind: 'sfx', arabic: null, speaker: null }))), user).run();
    const gpt = luna(plain);
    expect(pagesOf(await run(env, [art], gpt.fetch))[0]!.body!.regions!.map((r) => r.arabic)).toEqual(['ترجمة He never came back.', null]);
    await run(env, [art], gpt.fetch);
    expect(gpt.calls.map((c) => askedOf(c).length)).toEqual([1]);
  });
  it('a father telling a guest about the past is talking: remembrance keeps its face for whoever is alone', async () => {
    const { env } = setup();
    const gpt = luna((asked) => ({ lines: asked.map((a) => row(a.i, 'نص', last(a.source), a.i === 2 ? 'narration' : 'speech', a.i === 3 ? 'epic' : 'memory')) }));
    expect(regionsOf(await run(env, [page(0, ['I SAW HIM SUFFER.', 'SHE WAS KIND.', 'I REMEMBER IT.'])], gpt.fetch)).map((e) => e.mood)).toEqual(['calm', 'memory', 'calm']);
  });
  it('tells the model how much room a bubble has, only when the original threatens to overflow it', async () => {
    const { env } = setup();
    const gpt = luna(plain);
    const tight = page(0, ['THIS SENTENCE IS FAR TOO LONG FOR ITS LITTLE BUBBLE.', 'FINE.']);
    tight.regions.forEach((r) => Object.assign(r, { room: 30 }));
    await run(env, [tight], gpt.fetch);
    expect(promptOf(gpt.calls[0]!)).toMatch(/^1 \[bubble ≤30\]/m);
    expect(promptOf(gpt.calls[0]!)).toMatch(/^2 \[bubble\]/m);
  });
});

it('a sentence whose rest was never read is marked, and half of a sentence that goes on next door is not', async () => {
  const { env } = setup();
  const gpt = luna((asked) => ({ ...plain(asked), details: asked.map((a) => ({ i: a.i, speaker: null, source: null, cut: true })) }));
  const events = await run(env, [page(0, ['YOU NEVER GAVE UP ALL THROUGH THOSE', "I DIDN'T COME HERE", 'TO BE FORGIVEN.', 'IF THE KING HAD LISTENED'])], gpt.fetch);
  expect(pagesOf(events)[0]!.body!.regions!.map((r) => (r as { cut?: boolean }).cut ?? false)).toEqual([true, false, false, true]);
});

describe('any language: what the device cannot read, Luna reads', () => {
  const SHEET = { mediaType: 'image/jpeg', data: 'U0hFRVQ=', width: 300, height: 400 };
  const crop = (id: string, n: number, y: number) => ({ id, source: '', crop: n, kind: 'speech', box: [10, y, 210, y + 100] });
  /** يقرأ المقصوصات بأرقامها المطبوعة: 1 كوري، و2 بلا كتابة. */
  const reader = () => luna(plain);
  const eyes = (gpt: ReturnType<typeof luna>, read: Record<number, string>) => (async (url: Parameters<typeof fetch>[0], init?: RequestInit) => {
    const body = JSON.parse(String(init?.body)) as Body;
    if (!promptOf(body).includes('picture on the sheet') || (body.text as { format: { name: string } }).format.name !== 'chapter_stream') return gpt.fetch(url, init);
    const numbers = [...promptOf(body).matchAll(/^(\d+) \[[^\]]*\] @\d+,\d+: picture on the sheet/gm)].map((m) => Number(m[1]));
    const inner = luna(() => ({ lines: numbers.map((n) => (read[n] ? row(n, `عربي ${read[n]!.length}`, read[n]) : row(n, '', '', 'sign'))), summaries: [{ page: 1, text: 'م', lang: 'ko' }] }));
    const res = await inner.fetch(url, init);
    seen.push(body);
    return res;
  }) as typeof fetch;
  let seen: Body[] = [];
  beforeEach(() => { seen = []; });

  it('read lines and unread crops go in one request; the read ones do not wait for the picture, and every answer lands in its own bubble', async () => {
    const { env, db } = setup();
    const gpt = reader();
    const mixed = page(0, ['HELLO THERE.'], { sheet: SHEET });
    mixed.regions.push(...([crop('k2', 2, 400), crop('k1', 1, 600)] as unknown as typeof mixed.regions));
    const events = await run(env, [mixed], eyes(gpt, { 1: '야! 그냥 도망가!' }));
    const body = pagesOf(events)[0]!.body!;
    expect(body.regions!.map((r) => [r.id, r.arabic, r.source, (r as { lang?: string }).lang])).toEqual([['r0', 'ترجمة Hello there.', 'HELLO THERE.', 'en'], ['k2', null, '', 'en'], ['k1', 'عربي 10', '야! 그냥 도망가!', 'ko']]);
    expect(regionsOf(events).find((e) => e.id === 'k1')).toMatchObject({ source: '야! 그냥 도망가!', lang: 'ko' });
    // طلب النص بلا صورة، وطلب المقصوصات فيه الورقة وحدها
    expect(JSON.stringify(gpt.calls)).not.toContain('input_image');
    expect(seen).toHaveLength(1);
    expect(JSON.stringify(seen[0]).match(/input_image/g)).toHaveLength(1);
    // والورقة لا تُحفظ
    expect(JSON.stringify(db.prepare('SELECT * FROM translation_pages').all())).not.toContain(SHEET.data);
  });

  // لقطة المالك (1 يناير 2027): فقاعة فارغة، وكلامها صغير رمادي على رأس المؤثر الكوري تحتها. المقصوصة رأس حرف لا يُقرأ، فكتب
  // النموذج لها كلام الفقاعة التي فوقها
  it("a crop answered with its neighbour's words is not a bubble: nothing is drawn on the effect, and the neighbour keeps its Arabic", async () => {
    const { env } = setup();
    const mixed = page(0, ["BECAUSE WE'RE THE GREEN FANG CORPS...", 'RUN!'], { sheet: SHEET });
    mixed.regions.push(...([crop('tip', 1, 400), crop('cry', 2, 600)] as unknown as typeof mixed.regions));
    const events = await run(env, [mixed], eyes(reader(), { 1: "Because we're the Green Fang Corps…", 2: 'RUN!' }));
    const got = Object.fromEntries(pagesOf(events)[0]!.body!.regions!.map((r) => [r.id, r.arabic]));
    expect(got.tip).toBeNull();
    expect(got.r0).toMatch(/Green Fang/i);
    expect(regionsOf(events).some((e) => e.id === 'tip' && e.arabic)).toBe(false);
    // صيحة قصيرة تتكرر في الصفحة كلام حقيقي
    expect(got.cry).toBe('عربي 4');
  });

  it('another device that names the crop differently finds it by its place; the same words elsewhere on the page do not', async () => {
    const { env } = setup();
    const gpt = reader();
    const read = eyes(gpt, { 1: '가자.' });
    await run(env, [page(0, [], { sheet: SHEET, regions: [crop('old1', 1, 600)] })], read);
    const again = await run(env, [page(0, [], { sheet: SHEET, regions: [crop('new1', 1, 604)] })], read, {}, other);
    expect(pagesOf(again)[0]!.body).toMatchObject({ cached: true, regions: [{ id: 'new1', arabic: 'عربي 3', source: '가자.' }] });
    expect(seen).toHaveLength(1);
    await run(env, [page(0, [], { sheet: SHEET, regions: [crop('new2', 1, 100)] })], read);
    expect(seen).toHaveLength(2);
  });

  it('two requests for one page with different bubbles at once: neither erases the other, and nothing is paid for twice', async () => {
    const { env } = setup();
    const gpt = reader();
    const read = eyes(gpt, { 1: '가자.' });
    const lines = page(0, ['HELLO THERE.', 'GOOD NIGHT.']);
    const eyesOnly = page(0, [], { sheet: SHEET, regions: [crop('k1', 1, 900)] });
    const [, second] = await Promise.all([run(env, [lines], read), run(env, [eyesOnly], read)]);
    if (pagesOf(second)[0]!.status !== 200) await run(env, [eyesOnly], read);
    const whole = page(0, ['HELLO THERE.', 'GOOD NIGHT.'], { sheet: SHEET });
    whole.regions.push(crop('k1', 1, 900) as unknown as (typeof whole.regions)[number]);
    expect(pagesOf(await run(env, [whole], read))[0]!.body).toMatchObject({ cached: true, regions: [{ id: 'r0' }, { id: 'r1' }, { id: 'k1', arabic: 'عربي 3' }] });
    expect([gpt.calls.length, seen.length]).toEqual([1, 1]);
  });

  it('a second reading replaces the first answer instead of hearing it again, and the next member does not pay for it', async () => {
    const { env, db } = setup();
    const gpt = reader();
    await run(env, [page(0, [], { sheet: SHEET, regions: [crop('k1', 1, 600), crop('k2', 2, 100)] })], eyes(gpt, {}));
    const [pages, usage] = ['SELECT pages AS n FROM translation_usage', "SELECT regions_json AS n FROM translation_pages"];
    expect(one(db, pages)?.n).toBe(1);
    const again = (id: string, reread: string, y = 602) => page(0, [], { sheet: SHEET, beside: [{ id: 'r0', source: 'WHERE IS HE?' }], regions: [{ ...crop(id, 1, y), reread }] });
    const touched = eyes(gpt, { 1: '가자.' });
    const first = await run(env, [again('new', 'touch')], touched);
    expect(pagesOf(first)[0]!.body!.regions).toMatchObject([{ id: 'new', arabic: 'عربي 3', kind: 'speech' }]);
    // السياق يصل ولا يُسأل عنه، والقارئ يُقال له إن هذا مطلوب
    expect(promptOf(seen.at(-1)!)).toContain('WHERE IS HE?'.charAt(0) + 'here is he?');
    expect(promptOf(seen.at(-1)!)).toMatch(/^1 \[bubble, the reader asks for this one\]/m);
    // ليست صفحة جديدة، والقديم خرج من المحفوظ، وجاره بقي
    expect(one(db, pages)?.n).toBe(1);
    expect((JSON.parse(String(one(db, usage)?.n)) as Array<{ id: string }>).map((r) => r.id)).toEqual(['k2', 'new']);
    const calls = seen.length;
    expect(pagesOf(await run(env, [again('other', 'touch')], touched, {}, other))[0]!.body!.regions).toMatchObject([{ id: 'other', arabic: 'عربي 3' }]);
    expect(seen).toHaveLength(calls);
  });
  it('a review may leave it again and that settles it; a touch then still gets its meaning', async () => {
    const { env } = setup();
    const gpt = reader();
    const ask = (reread: string, read: Record<number, string>) => run(env, [page(0, [], { sheet: SHEET, regions: [{ ...crop('k1', 1, 600), reread }] })], eyes(gpt, read));
    await ask('review', {});
    await ask('review', {});
    expect(seen).toHaveLength(1);
    expect(pagesOf(await ask('touch', { 1: 'COLA' }))[0]!.body!.regions).toMatchObject([{ arabic: 'عربي 4', kind: 'speech' }]);
    expect(seen).toHaveLength(2);
  });

  it('a crop without its sheet, or an oversized sheet, is left out and never sent as an empty question', async () => {
    const { env } = setup();
    const gpt = reader();
    for (const [n, sheet] of [undefined, { ...SHEET, data: 'A'.repeat(1_700_000) }, { ...SHEET, mediaType: 'text/html' }].entries()) {
      const events = await run(env, [page(n, [], { ...(sheet ? { sheet } : {}), regions: [crop('k1', 1, 600)] })], eyes(gpt, { 1: 'x' }));
      expect(pagesOf(events)[0]).toMatchObject({ status: 200, body: { regions: [] } });
    }
    expect([gpt.calls.length, seen.length]).toEqual([0, 0]);
  });
});

describe('the art director', () => {
  const recipeLine = (i: number, over = {}) => ({ i, wears: null, ink: [], flow: 'across', edge: 'clean', fx: [], grow: null, hit: null, lean: 0, rise: 0, ...over });
  const directed = (line: object, weight = 8) => luna((asked) => ({ ...plain(asked), direction: [{ why: 'قسم الوريث', weight, lines: [line] }] }));
  const review = { TRANSLATE_REVIEW: 'on' };

  it('a rare moment arrives with the saved page, after the plain Arabic, and every value is inside its bounds', async () => {
    const { env } = setup(review);
    const gpt = directed(recipeLine(1, { ink: ['#B00', 'not-a-colour', '#120000'], edge: 'worn', fx: [{ k: 'drip', amt: 9, color: null }, { k: 'confetti', amt: 1, color: null }, { k: 'smoke', amt: 0.2, color: '#333333' }, { k: 'glow', amt: 0.4, color: '#330000' }], grow: [0.1, 9], hit: 'ترجمة', lean: 90 }));
    const events = await run(env, [page(0)], gpt.fetch);
    expect(regionsOf(events).some((e) => 'recipe' in e)).toBe(false);
    const [first, second] = pagesOf(events)[0]!.body!.regions!;
    expect(first!.recipe).toEqual({ why: 'قسم الوريث', weight: 8, ink: ['#bb0000', '#120000'], flow: 'across', edge: 'clean', fx: [{ k: 'drip', amt: 1 }, { k: 'glow', amt: 0.4, color: '#330000' }], grow: [0.8, 1.5], hit: 'ترجمة', lean: 12, rise: 0, peak: true });
    expect(second).not.toHaveProperty('recipe');
    // والمحفوظ يحمله لكل من يفتح الصفحة بعدها
    expect(pagesOf(await run(env, [page(0)], gpt.fetch))[0]!.body!.regions![0]).toHaveProperty('recipe');
  });

  it('a light candidate, a word that is not in the Arabic, or an empty choice leave the page plain', async () => {
    for (const [line, weight] of [[recipeLine(1, { ink: ['#bb0000'] }), 4], [recipeLine(1, { hit: 'غائبة' }), 9], [recipeLine(99, { ink: ['#bb0000'] }), 9]] as const) {
      const { env, db } = setup(review);
      const events = await run(env, [page(0)], directed(line, weight).fetch);
      expect(JSON.stringify(events)).not.toContain('"recipe"');
      expect(one(db, 'SELECT COUNT(*) AS n FROM translation_moments')?.n).toBe(0);
    }
  });

  it('a chapter has three moments with effects however many batches ask at once; the next chapter starts over', async () => {
    const { env } = setup(review);
    const gpt = directed(recipeLine(1, { fx: [{ k: 'drip', amt: 0.3, color: null }] }));
    const made = await Promise.all(Array.from({ length: 7 }, (_, i) => run(env, [page(i)], gpt.fetch)));
    expect(made.filter((events) => JSON.stringify(events).includes('"recipe"'))).toHaveLength(3);
    expect(JSON.stringify(await run(env, [page(8, undefined, { chapterKey: 'work#2' })], gpt.fetch))).toContain('"recipe"');
  });

  // خط الذروة الممزّق (المالك، 31 ديسمبر 2026: «أهم شيء توزيع ذكي»): لمشهد وزنه 8 فأكثر، ومرة في الفصل، ولو جاء بعده أثقل
  it('the torn lettering belongs to one turning point a chapter; a lighter moment keeps its colour and its clean face', async () => {
    const { env } = setup(review);
    const at = async (i: number, weight: number, chapterKey = 'work#1') => pagesOf(await run(env, [page(i, undefined, { chapterKey })], directed(recipeLine(1, { ink: ['#bb0000'] }), weight).fetch))[0]!.body!.regions![0]!.recipe?.['peak'];
    expect([await at(0, 6), await at(1, 8), await at(2, 10)]).toEqual([false, true, false]);
    expect(await at(3, 9, 'work#2')).toBe(true);
  });

  it('learns colours from a few faces it asked for, once a chapter, then each line wears its own speaker\'s', async () => {
    const { env, db } = setup(review);
    const talk = (n: number) => page(n, Array.from({ length: 6 }, (_, i) => `BAEK SPEAKS ${n} ${i}.`));
    const gpt = luna((asked) => ({ ...plain(asked), characters: [{ name: 'Baek', arabic: 'بايك', gender: 'male' }], direction: [{ why: 'وريث بايك', weight: 6, lines: [recipeLine(1, { wears: 'baek' })] }] }));
    const look = (hash: string, fetcher = gpt.fetch) => handleTranslateLook(new Request('https://x/', { method: 'POST', body: JSON.stringify({ seriesRef: 'ext:work', chapterKey: 'work#1', pages: [{ pageHash: hash, image: { mediaType: 'image/jpeg', data: 'AAAA' } }] }) }), env, user, now, { fetch: fetcher });
    const wants = (events: Event[]) => events.filter((e) => e.t === 'want').map((e) => e.look);
    expect(wants(await run(env, [talk(0)], gpt.fetch))).toEqual([]);
    expect(await (await look(talk(0).pageHash)).json()).toEqual({ skipped: true });
    expect(wants(await run(env, [talk(1)], gpt.fetch))).toEqual([[talk(1).pageHash]]);
    expect(wants(await run(env, [talk(2)], gpt.fetch))).toEqual([]);
    const before = gpt.profiles.length;
    expect(await (await look(talk(1).pageHash)).json()).toEqual({ looks: [expect.objectContaining({ name: 'Baek', color: '#b3202a', basis: 'art' })] });
    expect(await (await look(talk(1).pageHash)).json()).toEqual({ skipped: true });
    expect(gpt.profiles).toHaveLength(before + 1);
    const after = pagesOf(await run(env, [talk(3)], gpt.fetch))[0]!.body!;
    expect(after.regions![0]!.recipe).toMatchObject({ ink: ['#b3202a'], fx: [] });
    expect(after).toMatchObject({ work: { looks: [{ name: 'Baek', color: '#b3202a' }] } });
    expect(promptOf(gpt.calls.at(-1)!)).toContain('Baek [family]: #b3202a');
    clean(db);
  });

  it('a villain heard once keeps his voice in every later batch, and one who proves inhuman stays so', async () => {
    const { env } = setup(review);
    const people = [{ name: 'Gwak Cheon', arabic: 'غواك تشيون', gender: 'male' }];
    const heard = (presence: string | null) => luna((asked) => ({ ...plain(asked), characters: people, details: asked.map((a) => ({ i: a.i, speaker: 'Gwak', source: null })), ...(presence ? { cast: [{ name: 'Gwak', presence, lines: [1] }] } : {}) }));
    const moods = async (n: number, gpt: ReturnType<typeof luna>) => pagesOf(await run(env, [page(n)], gpt.fetch))[0]!.body!.regions!.map((r) => (r as { mood?: string }).mood);
    expect(await moods(0, heard('lord'))).toEqual(['lord', 'lord']);
    const later = heard(null);
    expect(await moods(1, later)).toEqual(['lord', 'lord']);
    expect(promptOf(later.calls[0]!)).toContain('always lettered lord');
    await moods(2, heard('inhuman'));
    expect(await moods(3, heard('lord'))).toEqual(['inhuman', 'inhuman']);
  });
});

describe('a page paid for once stays paid for, whatever the reader calls its bubbles', () => {
  /** صفحة قديمة: مصدر كل فقاعة كما قرأه المحرك القديم ومعرّفاته، كما هي في D1 اليوم. */
  const TEXTS = ['THE HOUSE OF BAEK NEVER FORGETS A DEBT.', 'NO!', 'WHERE DID YOU HIDE THE KEY, OLD MAN?', 'CLANG', 'I WILL KILL YOU TONIGHT.'];
  const old = (over = {}) => TEXTS.map((source, i) => ({ id: `old${i}`, source, kind: source === 'CLANG' ? 'sfx' : 'speech', arabic: source === 'CLANG' ? null : `قديم ${i}`, speaker: null, ...over }));
  const store = (env: Env, regions: unknown[], engine = textEngineOf(env)) => env.DB.prepare(
    `INSERT INTO translation_pages (page_hash, engine, series_ref, chapter_key, page_index, source_lang, width, height, regions_json, summary, created_by, created_at) VALUES (?, ?, 'ext:work', 'work#1', 0, 'en', 800, 1200, ?, 'ملخص', ?, 0)`,
  ).bind(page(0).pageHash, engine, JSON.stringify(regions), user).run();
  const oldEndpoint = async (env: Env, body: unknown, fetcher: typeof fetch) => {
    const res = await handleTranslateText(new Request('https://x/', { method: 'POST', body: JSON.stringify(body) }), env, other, now, { fetch: fetcher });
    return { status: res.status, body: (await res.json()) as { cached?: boolean; regions?: Region[] } };
  };

  it('new ids and a slightly different reading: no call at all, on both endpoints, for any member', async () => {
    const { env, db } = setup();
    await store(env, old());
    const gpt = luna(plain);
    // القراءة الجديدة أصلحت كلمة، وقدّمت فقاعة على أخرى
    const now1 = ['WHERE DID YOU HIDE THE KEY, 0LD MAN?', 'THE HOUSE OF BAEK NEVER FORGETS A DEBT.', 'NO!', 'I WILL KILL YOU TONIGHT.', 'CLANG'];
    const events = await run(env, [page(0, now1)], gpt.fetch, {}, other);
    expect(gpt.calls).toHaveLength(0);
    expect(pagesOf(events)[0]).toMatchObject({ status: 200, body: { cached: true } });
    expect(pagesOf(events)[0]!.body!.regions!.map((r) => [r.id, r.arabic])).toEqual([['r0', 'قديم 2'], ['r1', 'قديم 0'], ['r2', 'قديم 1'], ['r3', 'قديم 4'], ['r4', null]]);
    expect(regionsOf(events)).toHaveLength(5);
    const direct = await oldEndpoint(env, page(0, now1), gpt.fetch);
    expect(direct.body.regions!.map((r) => r.arabic)).toEqual(['قديم 2', 'قديم 0', 'قديم 1', 'قديم 4', null]);
    expect(gpt.calls).toHaveLength(0);
    expect(one(db, 'SELECT COUNT(*) AS n FROM translation_usage')?.n).toBe(0);
  });

  it('only the bubble nobody paid for is asked, and what was paid for before is kept for the next device', async () => {
    const { env, db } = setup();
    await store(env, old());
    const gpt = luna(plain);
    const events = await run(env, [page(0, [TEXTS[0]!, 'A BUBBLE THE OLD READER NEVER SAW.'])], gpt.fetch);
    expect(gpt.calls.flatMap(askedOf).map((a) => a.source)).toEqual(['A bubble the old reader never saw.']);
    expect(pagesOf(events)[0]!.body!.regions!.map((r) => r.arabic)).toEqual(['قديم 0', 'ترجمة A bubble the old reader never saw.']);
    // إكمال صفحة لا يُحسب صفحة، ولا يمحو ما دُفع لغير هذا الجهاز
    expect(one(db, 'SELECT COALESCE(SUM(pages), 0) AS n FROM translation_usage')?.n).toBe(0);
    const back = await run(env, [page(0, TEXTS)], gpt.fetch);
    expect(pagesOf(back)[0]!.body!.regions!.map((r) => r.arabic)).toEqual(['قديم 0', 'قديم 1', 'قديم 2', null, 'قديم 4']);
    expect(gpt.calls).toHaveLength(1);
    const withImage = { image: { mediaType: 'image/jpeg', data: 'AAAA', width: 800, height: 1200 } };
    const plainReply = (async () => Response.json({ status: 'completed', usage: {}, output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify({ regions: [{ id: 'r1', source: 'x', kind: 'speech', arabic: 'جديدة', speaker: null }], new_terms: [], characters: [], summary: '' }) }] }] })) as unknown as typeof fetch;
    expect((await oldEndpoint(env, page(0, [TEXTS[2]!, 'YET ANOTHER BUBBLE OF ITS OWN.'], withImage), plainReply)).body.regions!.map((r) => r.arabic)).toEqual(['قديم 2', 'جديدة']);
    expect(pagesOf(await run(env, [page(0, TEXTS)], gpt.fetch))[0]!.body!.cached).toBe(true);
    expect(gpt.calls).toHaveLength(1);
  });

  it.each([['NO!', 'NO...'], ['NO!', 'NO?'], ['LEAVE!', 'LEAVE ME!'], ['I WILL KILL YOU TONIGHT.', 'I WILL NOT KILL YOU TONIGHT.'], ['GIVE ME BACK MY 30 GOLD COINS.', 'GIVE ME BACK MY 50 GOLD COINS.'],
    ['HE WILL COME BACK FOR YOU TONIGHT.', 'SHE WILL COME BACK FOR YOU TONIGHT.'], ['YOU WILL COME WITH ME.', 'YOU WILL COME WITH ME?'], ['THIS MAN SWORE THAT HE KILLED MY FATHER.', 'THIS MAN SWORE THAT HE KILLED MY MOTHER.']])(
    '«%s» never lends its Arabic to «%s»', async (paid, asked) => {
      const { env } = setup();
      await store(env, [{ id: 'old0', source: paid, kind: 'speech', arabic: 'عربي غيرها', speaker: null }]);
      const gpt = luna(plain);
      const events = await run(env, [page(0, [asked])], gpt.fetch);
      expect(gpt.calls).toHaveLength(1);
      expect(JSON.stringify(events)).not.toContain('عربي غيرها');
    });

  it.each([['quality', ''], ['fast', ':fast']])('a %s page that shares nothing with this reading is paid for once, not on every visit', async (speed, suffix) => {
    const { env } = setup();
    await store(env, old(), textEngineOf(env) + suffix);
    const gpt = luna(plain);
    const mine = page(0, ['SOMETHING THE OLD READER MISSED ENTIRELY.', '…'], { speed });
    await run(env, [mine], gpt.fetch);
    expect(gpt.calls).toHaveLength(1);
    expect(pagesOf(await run(env, [mine], gpt.fetch))[0]!.body!.cached).toBe(true);
    expect(pagesOf(await run(env, [page(0, [...TEXTS, '…'], { speed })], gpt.fetch))[0]!.body!.regions!.map((r) => r.arabic)).toEqual(['قديم 0', 'قديم 1', 'قديم 2', null, 'قديم 4', null]);
    expect(gpt.calls).toHaveLength(1);
  });

  it('an id that now names other words is not believed, and one whose reading only improved is', async () => {
    const { env } = setup();
    await store(env, ['THE HOUSE OF BAEK NEVER FORGETS A DEBT.', 'WHO GOFS THERE'].map((source, i) => ({ id: `r${i}`, source, kind: 'speech', arabic: `قديم ${i}`, speaker: null })));
    const gpt = luna(plain);
    const events = await run(env, [page(0, ['LEAVE HER OUT OF THIS.', 'WHO GOES THERE?!'])], gpt.fetch);
    expect(pagesOf(events)[0]!.body!.regions!.map((r) => r.arabic)).toEqual(['ترجمة Leave her out of this.', 'قديم 1']);
  });

  it('twins on one page each get their own, by text first and then by order', async () => {
    const { env } = setup();
    const twins = ['NO...', 'I WILL NOT LET YOU GO ALONE.', 'NO!', 'HUH?', 'I WILL LET YOU GO ALONE.', 'HUH?'];
    await store(env, twins.map((source, i) => ({ id: `old${i}`, source, kind: 'speech', arabic: `قديم ${i}`, speaker: null })));
    const gpt = luna(plain);
    const shuffled = ['NO!', 'I WILL LET YOU GO ALONE.', 'HUH?', 'NO...', 'HUH?', 'I WILL NOT LET YOU GO ALONE.'];
    const events = await run(env, [page(0, shuffled)], gpt.fetch);
    expect(gpt.calls).toHaveLength(0);
    expect(pagesOf(events)[0]!.body!.regions!.map((r) => r.arabic)).toEqual(['قديم 2', 'قديم 4', 'قديم 3', 'قديم 0', 'قديم 5', 'قديم 1']);
  });

  it('sharing tells a member nothing new: only the bubbles they already read, never who paid or what else is saved', async () => {
    const { env } = setup();
    await store(env, [...old(), { id: 'old9', source: 'A SECRET LINE THE ASKER DID NOT SEND US.', kind: 'speech', arabic: 'سطر لم يُطلب', speaker: 'X' }]);
    const gpt = luna(plain);
    const events = await run(env, [page(0, [TEXTS[0]!])], gpt.fetch, {}, other);
    const direct = await oldEndpoint(env, page(0, [TEXTS[0]!]), gpt.fetch);
    for (const seen of [JSON.stringify(events), JSON.stringify(direct)]) {
      expect(seen).toContain('قديم 0');
      for (const hidden of ['سطر لم يُطلب', 'SECRET', 'قديم 2', 'old0', user, 'created_by']) expect(seen).not.toContain(hidden);
    }
    // والنص نفسه في صفحة أخرى ليس مفتاحًا لها
    await run(env, [page(1, [TEXTS[0]!])], gpt.fetch, {}, other);
    expect(gpt.calls).toHaveLength(1);
  });
});
