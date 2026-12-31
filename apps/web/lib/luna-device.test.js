import { describe, expect, it } from 'vitest';
import { createDeviceStream, deviceSpendKey } from './luna-device.js';
import { createTextBatcher } from './translate-batch.js';
import { TEXT_PROMPT_VERSION } from './translate.js';

/** مفتاح الجهاز من طرف لطرف: الطابور الحقيقي فوق طبقة أصلية بديلة تبث كما يبث جسر أندرويد. */
const page = (i, sources, over = {}) => ({ pageHash: `h${i}`, seriesRef: 's', seriesTitle: 'Work', chapterKey: 'c', pageIndex: i, sourceLang: 'en', image: { mediaType: 'image/jpeg', data: '', width: 1, height: 1 }, regions: sources.map((source, n) => ({ id: `r${n}`, source, kind: 'speech', box: [0, n, 1, n] })), ...over });
const PROFILE = { genre: 'murim', quiet: false, school: 'old', hand: 'يد جزلة.', narrator: 'سرد مقتضب.', manners: 'رسمي.', names: '', avoid: [], daily: [], salt: [], voices: [], phrases: [], samples: [], faces: ['legend'] };

function device(answer, { reply = null } = {}) {
  const bodies = [];
  const allowed = new Set('model store stream instructions input text reasoning max_output_tokens service_tier prompt_cache_options stream_options'.split(' '));
  const deviceTranslate = async (body, { onChunk }) => {
      // حراسة الطبقة الأصلية: حقل خارج القائمة يُرفض قبل إضافة المفتاح
      if (!Object.keys(body).every((k) => allowed.has(k))) return { status: 400, error: 'request_not_allowed' };
      bodies.push(body);
      const refused = reply?.(bodies.length);
      if (refused) return refused;
      const user = body.input.at(-1).content.map((c) => c.text ?? '').join('\n');
      const asked = [...user.matchAll(/^(\d+) \[[^\]]*\] @\d+,\d+: ("(?:[^"\\]|\\.)*")/gm)].map((m) => ({ i: m[1], source: JSON.parse(m[2]) }));
      const review = user.includes('Review the regions above');
      const json = body.text.format.name === 'work_book' ? PROFILE
        : { lines: review ? [] : asked.map((a) => `${a.i}|${a.source.split(' ').at(-1)}|xx|speech|calm|${answer(a.source)}`), details: [], new_terms: [], characters: review ? [] : (answer.characters?.(asked) ?? []), ...(review && answer.direction ? { direction: answer.direction(user) } : {}), summaries: [] };
      const wire = `event: response.output_text.delta\ndata: ${JSON.stringify({ type: 'response.output_text.delta', delta: JSON.stringify(json) })}\n\nevent: response.completed\ndata: ${JSON.stringify({ type: 'response.completed', response: { usage: { input_tokens: 1000, output_tokens: 100 } } })}\n\n`;
      for (let at = 0; at < wire.length; at += 40) { onChunk(wire.slice(at, at + 40)); await null; }
      return { status: 200 };
  };
  const kv = new Map();
  const storage = { get: async (k) => structuredClone(kv.get(k) ?? null), set: async (k, v) => { kv.set(k, structuredClone(v)); } };
  const never = async () => { throw new Error('no VANTARA server may be asked'); };
  const batcher = createTextBatcher(never, { streamRequest: createDeviceStream({ deviceTranslate, storage, sleep: async () => {} }), waitMs: 0 });
  return { bodies, kv, batcher };
}
const settle = () => new Promise((r) => setTimeout(r, 15));

describe('translation with the key on this device', () => {
  it('streams bubbles, then the page, asking no VANTARA server and holding no credential in JS', async () => {
    const d = device((s) => `ترجمة ${s}`);
    const seen = [];
    const out = await d.batcher.enqueueTextPage(page(1, ['HELLO THERE']), { interactive: true, onRegion: (r) => seen.push(r.arabic) });
    expect(seen).toEqual(['ترجمة Hello there']);
    expect(out).toMatchObject({ status: 200, body: { cached: false, engine: `gpt-6-luna:s1:t${TEXT_PROMPT_VERSION}`, regions: [{ id: 'r0', arabic: 'ترجمة Hello there', mood: 'calm' }], work: { genre: null, face: null } } });
    expect(d.bodies[0]).toMatchObject({ model: 'gpt-6-luna', store: false, stream: true, service_tier: 'fast' });
    expect(d.bodies.every((b) => !b.tools && b.max_output_tokens <= 24000)).toBe(true);
    expect(JSON.stringify([d.bodies, [...d.kv]])).not.toMatch(/sk-|bearer|authorization/i);
    expect(d.kv.get(deviceSpendKey)).toMatchObject({ pages: 1 });
    expect(d.kv.get(deviceSpendKey).usd).toBeGreaterThan(0);
  });

  it('a page asked again with one more bubble pays for that bubble alone', async () => {
    const d = device((s) => `ترجمة ${s}`);
    await d.batcher.enqueueTextPage(page(1, ['ONE A'], { speed: 'fast' }), { interactive: true });
    const again = await d.batcher.enqueueTextPage(page(1, ['ONE A', 'TWO B'], { speed: 'fast' }), { interactive: true });
    expect(again.body.regions).toHaveLength(2);
    expect(d.bodies).toHaveLength(2);
    expect(JSON.stringify(d.bodies[1].input[1])).not.toContain('One a');
    const cached = await d.batcher.enqueueTextPage(page(1, ['ONE A', 'TWO B'], { speed: 'fast' }), { interactive: true });
    expect(cached.body.cached).toBe(true);
    expect(d.bodies).toHaveLength(2);
  });

  it('the second reading names the same bubbles anew: only its new bubble is paid for, and neither reading is forgotten', async () => {
    const d = device((s) => `ترجمة ${s}`);
    const named = (texts, prefix) => { const p = page(1, texts); return { ...p, regions: p.regions.map((r, i) => ({ ...r, id: `${prefix}${i}` })) }; };
    const sources = () => d.bodies.flatMap((b) => { const c = b.input.map((m) => (Array.isArray(m.content) ? m.content.map((p) => p.text ?? '').join('') : m.content)).join('\n'); return c.includes('Review the regions above') ? [] : [...c.matchAll(/^\d+ \[[^\]]*\] @\d+,\d+: "([^"]*)"/gm)].map((m) => m[1]); });
    await d.batcher.enqueueTextPage(named(['HELLO THERE', 'WHERE ARE YOU GOING NOW?'], 'q'));
    const before = d.bodies.length;
    const out = await d.batcher.enqueueTextPage(named(['A NEW ONE', 'WHERE ARE YOU GOING NOW?'], 'a'));
    expect(out.body.regions.map((r) => [r.id, r.arabic])).toEqual([['a0', 'ترجمة A new one'], ['a1', 'ترجمة Where are you going now؟']]);
    expect(sources()).toEqual(['Hello there', 'Where are you going now?', 'A new one']);
    const after = d.bodies.length;
    expect(after).toBeGreaterThan(before);
    expect((await d.batcher.enqueueTextPage(named(['HELLO THERE', 'A NEW ONE'], 'z'))).body.cached).toBe(true);
    expect(d.bodies).toHaveLength(after);
  });

  it('the torn lettering belongs to one turning point a chapter, here as on a server', async () => {
    let weight = 0;
    const answer = Object.assign((s) => `ترجمة ${s}`, { direction: () => [{ why: 'قسم', weight, lines: [{ i: 1, wears: null, ink: ['#bb0000'], flow: 'across', edge: 'clean', fx: [], grow: null, hit: null, lean: 0, rise: 0 }] }] });
    const d = device(answer);
    const at = async (i, w, chapterKey = 'c') => { weight = w; return (await d.batcher.enqueueTextPage(page(i, ['I WILL WASH IT WITH YOURS'], { chapterKey }))).body.regions[0].recipe?.peak; };
    expect([await at(1, 6), await at(2, 8), await at(3, 10), await at(4, 9, 'c2')]).toEqual([false, true, false, true]);
  });

  it('parallel pages end with one spelling, and the work learns its character for later pages', async () => {
    const answer = (s) => `جاء ${s.endsWith('0.') ? 'كانغ' : 'كانج'} الآن`;
    answer.characters = (asked) => [{ name: 'KANG', arabic: asked[0].source.endsWith('0.') ? 'كانغ' : 'كانج', gender: 'male' }];
    const d = device(answer);
    const lines = (n) => Array.from({ length: 6 }, (_, i) => `KANG ${i} ${n}.`);
    const [a, b] = await Promise.all([d.batcher.enqueueTextPage(page(1, lines(0)), { interactive: true }), d.batcher.enqueueTextPage(page(2, lines(9)), { interactive: true })]);
    const kept = d.kv.get('luna:work:s').characters[0].arabic;
    for (const out of [a, b]) expect(new Set(out.body.regions.map((r) => r.arabic))).toEqual(new Set([`جاء ${kept} الآن`]));
    await settle();
    expect(d.bodies.filter((x) => x.text.format.name === 'work_book')).toHaveLength(1);
    const later = await d.batcher.enqueueTextPage(page(3, ['KANG IS BACK 0.']), { interactive: true });
    expect(later.body.work).toEqual({ genre: 'murim', looks: [], quiet: false, face: 'legend' });
    expect(JSON.stringify(d.bodies.at(-2).input)).toContain('سرد مقتضب');
    // والخط الذي أخذه العمل محفوظ لجيرانه
    expect(d.kv.get('luna:faces')).toEqual([{ ref: 's', face: 'legend' }]);
  });

  it.each([
    [{ status: 401, error: { error: { code: 'invalid_api_key' } } }, 'key_rejected'],
    [{ status: 429, error: JSON.stringify({ error: { code: 'insufficient_quota' } }) }, 'key_no_credit'],
    [{ status: 429, error: {} }, 'busy'], [{ status: 0 }, 'upstream'],
  ])('a refusal says what the key owner can do: %j', async (reply, error) => {
    const d = device(() => '', { reply: () => reply });
    expect((await d.batcher.enqueueTextPage(page(1, ['HI THERE']), { interactive: true })).body).toEqual({ error });
    expect(d.kv.get(deviceSpendKey)?.usd ?? 0).toBe(0);
  });
});
