import { describe, expect, it } from 'vitest';
import { cleanTextRegionsIn, cleanTextRegionsOut, handleTranslateText, handleTranslateUsage, TEXT_SYSTEM_PROMPT, textEngineOf, translationAllowed } from './translate.ts';
import { sqliteEnv } from './test-d1.ts';

/**
 * `POST /v1/translate/text` — خط الرؤية: النصوص تأتي بمعرّفات من عامل جهاز
 * البيت، وLuna تردّ بالمعرّف. لا إحداثيات تخرج من النموذج.
 */

const A = '9e4b51d9-4ca0-4da2-9b1f-2205e67134ed';
const B = 'bedcf897-a6f0-4730-b757-402b14891ca5';
const hash = (c: string) => c.repeat(64).slice(0, 64);

function testEnv(extra: Record<string, string> = {}) {
  return sqliteEnv({
    VANTARA_SESSION_SECRET: 'translate-secret-that-is-at-least-32-characters',
    VANTARA_IDENTITY_SECRET: 'identity-secret-for-tests-only-32-chars',
    VANTARA_DEVICE_PEPPER: 'device-pepper-for-tests-only-32-chars-x',
    OPENAI_API_KEY: 'test-key',
    ...extra,
  });
}

interface Call {
  body: Record<string, unknown>;
}

function fakeGpt(answer: (body: Record<string, unknown>) => unknown) {
  const calls: Call[] = [];
  const fake: typeof fetch = async (_input, init) => {
    const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
    calls.push({ body });
    return new Response(
      JSON.stringify({
        id: `resp_${calls.length}`,
        model: 'gpt-6-luna',
        status: 'completed',
        output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify(answer(body)) }] }],
      }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );
  };
  return { fetch: fake, calls };
}

const promptOf = (call: Call) => {
  const input = call.body.input as Array<{ content: Array<{ type: string; text?: string }> }>;
  return input[0]?.content.find((c) => c.type === 'input_text')?.text ?? '';
};

const regionsIn = [
  { id: 'r1a2b3c4d', source: 'ONLY OUR MAGICIAN KNOWS THE TRUTH.', kind: 'speech', box: [172, 613, 513, 763] },
  { id: 'rdeadbeef', source: 'CLANG', kind: 'sfx', box: [13, 1911, 295, 2038] },
];

const req = (over: Record<string, unknown> = {}) =>
  new Request('https://sync.test/v1/translate/text', {
    method: 'POST',
    body: JSON.stringify({
      pageHash: hash('a'),
      seriesRef: 'ext:wizardly tower',
      seriesTitle: 'Wizardly Tower',
      chapterKey: 'ext:wizardly tower#n:5',
      chapterNumber: 5,
      pageIndex: 3,
      sourceLang: 'en',
      image: { mediaType: 'image/jpeg', data: 'AAAA', width: 1080, height: 2316 },
      regions: regionsIn,
      ...over,
    }),
  });

const answer = {
  regions: [
    { id: 'r1a2b3c4d', source: 'ONLY OUR MAGICIAN KNOWS THE TRUTH.', kind: 'speech', arabic: 'ساحرنا وحده يعرف الحقيقة.', speaker: 'Yuria' },
    { id: 'rdeadbeef', source: 'CLANG', kind: 'sfx', arabic: 'كلانغ', speaker: null },
    { id: 'rinvented', source: 'made up', kind: 'speech', arabic: 'مختلق', speaker: null },
  ],
  new_terms: [{ term: 'Murim', arabic: 'الموريم', kind: 'organization', note: null }],
  characters: [{ name: 'Yuria', arabic: 'يوريا', gender: 'female' }],
  summary: 'يوريا تكشف أن الساحر وحده يعرف الحقيقة.',
};

it('processing the last page first cannot inject future glossary or character context into an earlier page', async () => {
  const { env } = testEnv();
  const later = fakeGpt(() => ({ ...answer, new_terms: [{ term: 'FutureTerm', arabic: 'مصطلح النهاية', kind: 'name' }], characters: [{ name: 'FuturePerson', arabic: 'شخصية النهاية', gender: 'male' }] }));
  expect((await handleTranslateText(req({ pageIndex: 99, pageHash: hash('f') }), env, A, Date.UTC(2026, 9, 5), { fetch: later.fetch })).status).toBe(200);
  const earlier = fakeGpt(() => answer);
  expect((await handleTranslateText(req({ pageIndex: 3 }), env, A, Date.UTC(2026, 9, 5), { fetch: earlier.fetch })).status).toBe(200);
  const payload = JSON.stringify(earlier.calls[0]?.body);
  expect(payload).not.toContain('FutureTerm');
  expect(payload).not.toContain('FuturePerson');
});

describe('translate by region id (vision pipeline)', () => {
  it('sends ids + OCR drafts + the page, returns Arabic by id, drops sfx Arabic and invented ids', async () => {
    const { env } = testEnv();
    const gpt = fakeGpt(() => answer);
    const res = await handleTranslateText(req(), env, A, Date.UTC(2026, 8, 24), { fetch: gpt.fetch });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { engine: string; cached: boolean; regions: Array<{ id: string; arabic: string | null; kind: string }>; summary: string };
    expect(body.engine).toBe(textEngineOf(env));
    expect(body.cached).toBe(false);
    expect(body.regions.map((r) => r.id)).toEqual(['r1a2b3c4d', 'rdeadbeef']);
    expect(body.regions[0]?.arabic).toBe('ساحرنا وحده يعرف الحقيقة.');
    // المؤثر الصوتي: الرسم يحتفظ به مهما قال النموذج
    expect(body.regions[1]).toMatchObject({ kind: 'sfx', arabic: null });

    const call = gpt.calls[0]!;
    expect(call.body.instructions).toBe(TEXT_SYSTEM_PROMPT);
    const prompt = promptOf(call);
    expect(prompt).toContain('r1a2b3c4d');
    expect(prompt).toContain('"ONLY OUR MAGICIAN KNOWS THE TRUTH."');
    expect(prompt).toContain('box=172,613,513,763');
    const format = (call.body.text as { format: { schema: { properties: { regions: { items: { required: string[] } } } } } }).format;
    expect(format.schema.properties.regions.items.required).toEqual(['id', 'source', 'kind', 'arabic', 'speaker', 'lettering']);
  });

  it('caches by page hash for every account and feeds the glossary', async () => {
    const { env } = testEnv();
    const gpt = fakeGpt(() => answer);
    await handleTranslateText(req(), env, A, Date.UTC(2026, 8, 24), { fetch: gpt.fetch });
    const again = await handleTranslateText(req(), env, B, Date.UTC(2026, 8, 24), { fetch: gpt.fetch });
    const body = (await again.json()) as { cached: boolean; regions: unknown[] };
    expect(body.cached).toBe(true);
    expect(body.regions).toHaveLength(2);
    expect(gpt.calls).toHaveLength(1);

    const terms = await env.DB.prepare('SELECT term, arabic FROM translation_terms WHERE series_ref = ?').bind('ext:wizardly tower').all<{ term: string; arabic: string }>();
    expect(terms.results).toEqual([{ term: 'Murim', arabic: 'الموريم' }]);
    // الصفحة التالية ترى القاموس والملخص
    const next = fakeGpt(() => ({ regions: [], new_terms: [], characters: [], summary: '' }));
    await handleTranslateText(req({ pageHash: hash('b'), pageIndex: 4, regions: [regionsIn[0]] }), env, A, Date.UTC(2026, 8, 24), { fetch: next.fetch });
    const prompt = promptOf(next.calls[0]!);
    expect(prompt).toContain('Murim → الموريم');
    expect(prompt).toContain('يوريا تكشف');
  });

  it('a request without the image returns a saved page with no upload, and asks for the image otherwise', async () => {
    const { env } = testEnv();
    const gpt = fakeGpt(() => answer);
    const probe = { image: { mediaType: 'image/jpeg', data: '', width: 800, height: 1200 } };
    const first = await handleTranslateText(req(probe), env, A, Date.UTC(2026, 8, 24), { fetch: gpt.fetch });
    expect(first.status).toBe(409);
    expect(((await first.json()) as { error: string }).error).toBe('need_image');
    expect(gpt.calls).toHaveLength(0);
    await handleTranslateText(req(), env, A, Date.UTC(2026, 8, 24), { fetch: gpt.fetch });
    const again = await handleTranslateText(req(probe), env, B, Date.UTC(2026, 8, 24), { fetch: gpt.fetch });
    expect(again.status).toBe(200);
    expect(((await again.json()) as { cached: boolean }).cached).toBe(true);
    expect(gpt.calls).toHaveLength(1);
  });

  it('counts against the weekly limit and refuses without a key', async () => {
    const { env } = testEnv({ TRANSLATE_WEEKLY_PAGES: '1', TRANSLATE_WEEKLY_CHAPTERS: '1' });
    const gpt = fakeGpt(() => answer);
    expect((await handleTranslateText(req(), env, A, Date.UTC(2026, 8, 24), { fetch: gpt.fetch })).status).toBe(200);
    // نفس الفصل يكمل؛ فصل جديد بعد بلوغ الحدّين يُرفض
    expect((await handleTranslateText(req({ pageHash: hash('e') }), env, A, Date.UTC(2026, 8, 24), { fetch: gpt.fetch })).status).toBe(200);
    const limited = await handleTranslateText(req({ pageHash: hash('c'), chapterKey: 'ext:wizardly tower#n:6' }), env, A, Date.UTC(2026, 8, 24), { fetch: gpt.fetch });
    expect(limited.status).toBe(429);
    const { env: noKey } = testEnv({ OPENAI_API_KEY: '' });
    expect((await handleTranslateText(req(), noKey, A, Date.UTC(2026, 8, 24))).status).toBe(503);
  });

  it('validates the request and returns an empty reply for a page with no readable regions', async () => {
    const { env } = testEnv();
    expect((await handleTranslateText(req({ pageHash: 'nope' }), env, A, 0)).status).toBe(400);
    const empty = await handleTranslateText(req({ regions: [] }), env, A, 0);
    expect(empty.status).toBe(200);
    expect(((await empty.json()) as { regions: unknown[] }).regions).toEqual([]);
  });
});

describe('region cleaning', () => {
  it('keeps only well-formed unique ids and clamps boxes', () => {
    const cleaned = cleanTextRegionsIn(
      [
        { id: 'r1', source: ' hi ', kind: 'speech', box: [-5, 10, 9999, 20] },
        { id: 'r1', source: 'dup' },
        { id: 'BAD ID', source: 'x' },
        { id: 'r2', source: 'no box' },
      ],
      100,
      200,
    );
    expect(cleaned).toEqual([
      { id: 'r1', source: 'hi', kind: 'speech', box: [0, 10, 100, 20], at: [0, 50, 1000, 100] }, // x بعرض الصورة لا بأطول ضلع
      { id: 'r2', source: 'no box', kind: 'speech', box: [0, 0, 0, 0], at: [0, 0, 0, 0] },
    ]);
  });

  it('never returns Arabic for credits or sound effects, and never an unknown id', () => {
    const out = cleanTextRegionsOut(
      [
        { id: 'a', source: 's', kind: 'credit', arabic: 'x', speaker: null },
        { id: 'b', source: 's', kind: 'weird', arabic: ' ok ', speaker: ' Kim ' },
        { id: 'zzz', source: 's', kind: 'speech', arabic: 'no', speaker: null },
      ],
      new Set(['a', 'b']),
    );
    expect(out).toEqual([
      { id: 'a', source: 's', kind: 'credit', arabic: null, speaker: null, lettering: { role: 'neutral', ink: 'auto', intensity: 'normal', emphasis: [] } },
      { id: 'b', source: 's', kind: 'speech', arabic: 'ok', speaker: 'Kim', lettering: { role: 'neutral', ink: 'auto', intensity: 'normal', emphasis: [] } },
    ]);
  });
});

describe('a bubble Luna skipped is never skipped for good', () => {
  const two = [
    { id: 'rleft0001', source: 'THE LEFT COFFIN IS EMPTY...', kind: 'speech', box: [620, 120, 930, 300] },
    { id: 'rright001', source: "AND THE RIGHT IS... OH NO! THERE'S A SCARY SKELETON IN IT!", kind: 'speech', box: [220, 456, 729, 614] },
  ];
  const left = { id: 'rleft0001', source: 'THE LEFT COFFIN IS EMPTY...', kind: 'speech', arabic: 'التابوت الأيسر فارغ…', speaker: null };
  const right = { id: 'rright001', source: "AND THE RIGHT IS... OH NO! THERE'S A SCARY SKELETON IN IT!", kind: 'speech', arabic: 'والأيمن… يا إلهي! فيه هيكل عظمي مخيف!', speaker: null };
  const reply = (regions: unknown[]) => ({ regions, new_terms: [], characters: [], summary: 'فتاة تفتح تابوتين.' });

  it('asks again for just the missing bubble and returns both', async () => {
    const { env } = testEnv();
    const gpt = fakeGpt((body) => (promptOf({ body }).includes('rleft0001') ? reply([left]) : reply([right])));
    const res = await handleTranslateText(req({ regions: two }), env, A, Date.UTC(2026, 8, 24), { fetch: gpt.fetch });
    const out = (await res.json()) as { regions: Array<{ id: string; arabic: string }> };
    expect(out.regions.map((r) => r.arabic)).toEqual([left.arabic, right.arabic]);
    expect(gpt.calls).toHaveLength(2);
    const retryPrompt = promptOf(gpt.calls[1]!);
    expect(retryPrompt).toContain('rright001');
    expect(retryPrompt).not.toContain('rleft0001');
    expect(retryPrompt).toContain('Each one is its own bubble');
    expect(promptOf(gpt.calls[0]!)).not.toContain('Each one is its own bubble');
    // الإصلاح لا يُحسب صفحة ثانية
    const usage = await env.DB.prepare('SELECT pages FROM translation_usage').first<{ pages: number }>();
    expect(usage?.pages).toBe(1);
  });

  it('speech with null Arabic counts as missing; sfx and signs without Arabic do not', async () => {
    const { env } = testEnv();
    const withSign = [...two, { id: 'rsign0001', source: 'EXIT', kind: 'free', box: [10, 10, 60, 30] }];
    const gpt = fakeGpt(() => reply([left, { ...right, arabic: null }, { id: 'rsign0001', source: 'EXIT', kind: 'sign', arabic: null, speaker: null }]));
    await handleTranslateText(req({ regions: withSign }), env, A, Date.UTC(2026, 8, 24), { fetch: gpt.fetch });
    expect(gpt.calls).toHaveLength(2);
    expect(promptOf(gpt.calls[1]!)).toContain('rright001');
    expect(promptOf(gpt.calls[1]!)).not.toContain('rsign0001');
  });

  it('a saved page with a hole is repaired once, for everyone, without charging the week', async () => {
    const { env } = testEnv({ TRANSLATE_WEEKLY_PAGES: '1' });
    // أول مرة: Luna تُسقط الفقاعة في المحاولتين
    const stubborn = fakeGpt(() => reply([left]));
    await handleTranslateText(req({ regions: two }), env, A, Date.UTC(2026, 8, 24), { fetch: stubborn.fetch });
    // لاحقًا (والأسبوع ممتلئ): المحفوظ ناقص ← سؤال عن الناقص وحده
    const later = fakeGpt(() => reply([right]));
    const res = await handleTranslateText(req({ regions: two }), env, B, Date.UTC(2026, 8, 24), { fetch: later.fetch });
    expect(res.status).toBe(200);
    const out = (await res.json()) as { regions: Array<{ arabic: string }> };
    expect(out.regions.map((r) => r.arabic)).toEqual([left.arabic, right.arabic]);
    expect(later.calls).toHaveLength(1);
    // بعد الإصلاح: من المحفوظ بلا نداء
    const done = fakeGpt(() => reply([]));
    const again = (await (await handleTranslateText(req({ regions: two }), env, A, Date.UTC(2026, 8, 24), { fetch: done.fetch })).json()) as { cached: boolean };
    expect(again.cached).toBe(true);
    expect(done.calls).toHaveLength(0);
  });
});

describe('fast mode and the weekly quota', () => {
  const one = [{ id: 'rright001', source: 'RUN!', kind: 'speech', box: [10, 10, 100, 60] }];
  const answer1 = (arabic: string) => ({ regions: [{ id: 'rright001', source: 'RUN!', kind: 'speech', arabic, speaker: null }], new_terms: [], characters: [], summary: '' });

  it('fast asks Luna without reasoning and never replaces the quality translation', async () => {
    const { env } = testEnv();
    const fastGpt = fakeGpt(() => answer1('اهرب!'));
    await handleTranslateText(req({ regions: one, speed: 'fast' }), env, A, Date.UTC(2026, 8, 24), { fetch: fastGpt.fetch });
    expect((fastGpt.calls[0]!.body.reasoning as { effort: string }).effort).toBe('none');
    // طلب الجودة لا يأخذ السريع: يترجم من جديد
    const quality = fakeGpt(() => answer1('اركض!'));
    const q = (await (await handleTranslateText(req({ regions: one }), env, A, Date.UTC(2026, 8, 24), { fetch: quality.fetch })).json()) as { regions: Array<{ arabic: string }> };
    expect((quality.calls[0]!.body.reasoning as { effort: string }).effort).toBe('low');
    expect(q.regions[0]?.arabic).toBe('اركض!');
    // والسريع بعدها يأخذ الجودة المحفوظة بلا نداء
    const again = fakeGpt(() => answer1('x'));
    const f = (await (await handleTranslateText(req({ regions: one, speed: 'fast' }), env, B, Date.UTC(2026, 8, 24), { fetch: again.fetch })).json()) as { cached: boolean; regions: Array<{ arabic: string }> };
    expect(again.calls).toHaveLength(0);
    expect(f.cached).toBe(true);
    expect(f.regions[0]?.arabic).toBe('اركض!');
  });

  it('reports this week\'s usage, the limit and when it resets', async () => {
    const { handleTranslateUsage } = await import('./translate.ts');
    const { env } = testEnv({ TRANSLATE_WEEKLY_PAGES: '1000', TRANSLATE_USERS: `${A},${B}` });
    const now = Date.UTC(2026, 8, 24, 10); // الخميس قبل 14:00 UTC: ما زال الأسبوع السابق
    await handleTranslateText(req({ regions: one }), env, A, now, { fetch: fakeGpt(() => answer1('اركض!')).fetch });
    const usage = (await (await handleTranslateUsage(env, A, now)).json()) as { used: number; limit: number; resetsAt: number };
    expect(usage.used).toBe(1);
    expect(usage.limit).toBe(1000);
    expect(new Date(usage.resetsAt).toISOString()).toBe('2026-09-24T14:00:00.000Z');
    expect(((await (await handleTranslateUsage(env, B, now)).json()) as { used: number }).used).toBe(0);
  });

  it('two requests for the same page at once pay Luna once: the second waits for the first', async () => {
    const { env } = testEnv();
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const gpt = fakeGpt(() => answer);
    const slow: typeof fetch = async (input, init) => {
      await gate;
      return gpt.fetch(input, init);
    };
    const sleep = async () => {
      release();
      await new Promise((r) => setTimeout(r, 5));
    };
    const [a, b] = await Promise.all([
      handleTranslateText(req(), env, A, 1, { fetch: slow, sleep }),
      handleTranslateText(req(), env, B, 1, { fetch: slow, sleep }),
    ]);
    expect([a.status, b.status]).toEqual([200, 200]);
    expect(gpt.calls).toHaveLength(1);
    const bodies = [await a.json(), await b.json()] as Array<{ cached: boolean }>;
    expect(bodies.map((x) => x.cached).sort()).toEqual([false, true]);
  });

  it('a failed Luna call gives the page and the reserved money back', async () => {
    const { env, db } = testEnv({ TRANSLATE_WEEKLY_PAGES: '1', TRANSLATE_WEEKLY_CHAPTERS: '1' });
    const broken: typeof fetch = async () => new Response('{}', { status: 500 });
    expect((await handleTranslateText(req(), env, A, 1, { fetch: broken })).status).toBe(502);
    const usage = db.prepare('SELECT pages FROM translation_usage').get() as { pages: number } | undefined;
    expect(usage?.pages ?? 0).toBe(0);
    expect(db.prepare('SELECT COUNT(*) AS n FROM translation_usage_chapters').get()).toMatchObject({ n: 0 });
    expect(db.prepare('SELECT usd, reserved FROM translation_spend').get()).toMatchObject({ usd: 0, reserved: 0 });
    expect(db.prepare('SELECT COUNT(*) AS n FROM translation_inflight').get()).toMatchObject({ n: 0 });
    // والحصة لم تُستهلك: الصفحة تُترجم بعدها
    expect((await handleTranslateText(req(), env, A, 2, { fetch: fakeGpt(() => answer).fetch })).status).toBe(200);
  });

  /** Luna بطيئة: كل الطلبات في منتصفها معًا قبل أن يعود أي رد. */
  const heldGpt = () => {
    const gpt = fakeGpt(() => answer);
    let open!: () => void;
    const gate = new Promise<void>((r) => (open = r));
    const held: typeof fetch = async (input, init) => {
      setTimeout(open, 20);
      await gate;
      return gpt.fetch(input, init);
    };
    return { fetch: held, calls: gpt.calls };
  };

  it('concurrent new chapters cannot pass the weekly limit together', async () => {
    const { env } = testEnv({ TRANSLATE_WEEKLY_PAGES: '1', TRANSLATE_WEEKLY_CHAPTERS: '1' });
    const gpt = heldGpt();
    const results = await Promise.all(
      [1, 2, 3].map((n) => handleTranslateText(req({ pageHash: hash(String(n)), chapterKey: `ext:wizardly tower#n:${n}` }), env, A, 1, { fetch: gpt.fetch })),
    );
    expect(results.map((r) => r.status).sort()).toEqual([200, 429, 429]);
    expect(gpt.calls).toHaveLength(1);
  });

  it('concurrent calls cannot pass the monthly cap together', async () => {
    const { env, db } = testEnv({ TRANSLATE_MONTHLY_BUDGET_USD: '0.03' });
    db.prepare('INSERT INTO translation_spend (month, usd, reserved, updated_at) VALUES (?, 0.011, 0, 0)').run('m:2026-09');
    const gpt = heldGpt();
    const now = Date.UTC(2026, 8, 24);
    const results = await Promise.all([1, 2, 3].map((n) => handleTranslateText(req({ pageHash: hash(String(n)) }), env, A, now, { fetch: gpt.fetch })));
    // 0.011 + حجز 0.02 = 0.031 ≥ 0.03: يمر طلب واحد والباقون يُرفضون قبل النداء
    expect(results.map((r) => r.status).sort()).toEqual([200, 429, 429]);
  });
});

// قرار المالك (30 ديسمبر 2026 ليلًا): كل عضو بمفتاحه. ينسخ «انشرها عامة للكل»، وكان هذا الاختبار يثبت ذاك القرار
describe('the old server key belongs to the owner and to whoever they name', () => {
  it('without a list: the owner only, before and after translating; members and strangers are told it is not theirs', async () => {
    const { env } = testEnv();
    for (const id of [A, B]) await env.DB.prepare('INSERT INTO accounts (user_id, username, created_at) VALUES (?, ?, 0) ON CONFLICT (user_id) DO NOTHING').bind(id, `u-${id}`).run();
    await env.DB.prepare("UPDATE accounts SET badge = 'owner' WHERE user_id = ?").bind(A).run();
    await env.DB.prepare("UPDATE accounts SET badge = NULL WHERE user_id = ?").bind(B).run();
    expect([await translationAllowed(env, A), await translationAllowed(env, B), await translationAllowed(env, 'someone-else')]).toEqual([true, false, false]);
    const gpt = fakeGpt(() => answer);
    await handleTranslateText(req(), env, A, Date.UTC(2026, 8, 24), { fetch: gpt.fetch });
    expect([await translationAllowed(env, A), await translationAllowed(env, B)]).toEqual([true, false]);
    const locked = (await (await handleTranslateUsage(env, B, Date.UTC(2026, 8, 24))).json()) as { allowed: boolean };
    expect(locked.allowed).toBe(false);
    await env.DB.prepare('UPDATE accounts SET suspended_at = 1 WHERE user_id = ?').bind(A).run();
    expect(await translationAllowed(env, A)).toBe(false);
  });

  it('TRANSLATE_USERS names who it is open to, by username or id', async () => {
    const { env } = testEnv({ TRANSLATE_USERS: 'mishal, ' + B });
    await env.DB.prepare('INSERT INTO accounts (user_id, username, created_at) VALUES (?, ?, 0) ON CONFLICT (user_id) DO UPDATE SET username = excluded.username').bind(A, 'Mishal').run();
    expect(await translationAllowed(env, A)).toBe(true);
    expect(await translationAllowed(env, B)).toBe(true);
    expect(await translationAllowed(env, 'someone-else')).toBe(false);
    // من في القائمة وأُوقف يقف معه مفتاح الخادم
    await env.DB.prepare('UPDATE accounts SET suspended_at = 1 WHERE user_id = ?').bind(A).run();
    expect(await translationAllowed(env, A)).toBe(false);
  });
});


describe('strict God correction is page-scoped and charged once per page', () => {
  it('retries invalid wording once then stores safe fallback, keeping neighbouring results', async () => {
    const { env } = testEnv();
    const gpt = fakeGpt(() => ({ ...answer, regions: [
      { id: 'r1a2b3c4d', source: 'Gods have returned.', kind: 'speech', arabic: 'الآلهة عادوا.', speaker: null },
      answer.regions[1],
    ] }));
    const response = await handleTranslateText(req({ regions: [{ ...regionsIn[0], source: 'Gods have returned.' }, regionsIn[1]] }),env,A,Date.UTC(2026,8,24),{ fetch: gpt.fetch });
    const result = await response.json() as { regions: Array<{ arabic: string | null }> };
    expect(gpt.calls).toHaveLength(2);
    expect(promptOf(gpt.calls[1]!)).toContain('CORRECTION REQUIRED');
    expect(promptOf(gpt.calls[1]!)).not.toContain('rdeadbeef');
    expect(result.regions[0]?.arabic).toBe('الملوك عادوا.');
    expect(result.regions[1]?.arabic).toBeNull();
    const usage = await env.DB.prepare('SELECT pages FROM translation_usage WHERE user_id = ?').bind(A).first<{ pages: number }>();
    expect(usage?.pages).toBe(1);
  });
  it('accepts a correct directed retry without deterministic substitution', async () => {
    const { env } = testEnv();
    let count = 0;
    const gpt = fakeGpt(() => ({ ...answer, regions: [{ id: 'r1a2b3c4d', source: 'God', kind: 'speech', arabic: ++count === 1 ? 'إله' : 'الملك العظيم', speaker: null }] }));
    const response = await handleTranslateText(req({ regions: [{ ...regionsIn[0], source: 'God' }] }),env,A,Date.UTC(2026,8,24),{ fetch: gpt.fetch });
    expect((await response.json() as { regions: Array<{ arabic: string }> }).regions[0]?.arabic).toBe('الملك العظيم');
    expect(count).toBe(2);
  });
});
