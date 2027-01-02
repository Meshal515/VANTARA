import { NEEDED } from '../../../tools/translation/luna-needed.mjs';
import { describe, expect, it } from 'vitest';
import { bookDue, buildLunaBook, cryArabic, growBook, langOf, matchSaved, pickFace, relevantMemory, sameName, steadyVoices, mergeLooks, pagesWorthALook, createItemScanner, createSseReader, harmonizeRegions, LUNA_STREAM_SCHEMA, lunaCostOf, lunaRequestBody, readableCase, relevantMemory, splitEmphasis, tidyArabic, LUNA_STREAM_PROMPT, leftOf } from './luna-core.js';

describe('incremental parsing', () => {
  const doc = JSON.stringify({ lines: [{ i: 1, arabic: 'قال: "نعم" {هنا} \\ [لا]' }, { i: 2, arabic: null }], details: [], summaries: [{ page: 1, text: 'x' }], plain: ['a|"b"', 'c'] });
  it('reports each item the moment its brace closes, whatever the chunk boundaries', () => {
    for (const size of [1, 2, 3, 7, 1000]) {
      const got = [];
      const scan = createItemScanner((key, value) => got.push([key, value]));
      for (let i = 0; i < doc.length; i += size) scan(doc.slice(i, i + size));
      expect(got).toEqual([['lines', { i: 1, arabic: 'قال: "نعم" {هنا} \\ [لا]' }], ['lines', { i: 2, arabic: null }], ['summaries', { page: 1, text: 'x' }], ['plain', 'a|"b"'], ['plain', 'c']]);
    }
  });
  it('never reports an unfinished item', () => {
    const got = [];
    createItemScanner((_, v) => got.push(v))(doc.slice(0, doc.indexOf('}') - 1));
    expect(got).toEqual([]);
  });
  it('reads deltas with escapes, CRLF, missing event lines and text that imitates an event', () => {
    let text = '';
    const ends = [];
    const sse = createSseReader({ onText: (t) => (text += t), onEnd: (name, data) => ends.push([name, data.response?.usage]) });
    const tricky = 'سطر\n"type":"response.completed" "delta":"زائف" \\';
    const wire = `event: response.output_text.delta\r\ndata: ${JSON.stringify({ type: 'response.output_text.delta', item_id: 'a', delta: tricky })}\r\n\r\n`
      + `data: ${JSON.stringify({ type: 'response.output_text.delta', delta: ' ثم' })}\n\n`
      + `event: response.completed\ndata: ${JSON.stringify({ type: 'response.completed', response: { usage: { input_tokens: 3 } } })}`;
    for (const c of wire) sse.push(c);
    sse.end();
    expect(text).toBe(`${tricky} ثم`);
    expect(ends).toEqual([['response.completed', { input_tokens: 3 }]]);
  });
});

describe('what is sent', () => {
  const memory = { terms: [{ term: 'Murim', arabic: 'الموريم', kind: 'organization', note: null }, { term: 'Future Lord', arabic: 'سيد الغد', kind: 'name', note: null }, { term: 'Ki', arabic: 'الكي', kind: null, note: null }],
    characters: [{ name: 'Goomoonryong', arabic: 'غومون ريونغ', gender: 'male', voice: null, late: 1 }, { name: 'Later', arabic: 'لاحق', gender: 'male', voice: null, late: 1 }, { name: 'Min', arabic: 'مين', gender: 'male', voice: null }], summaries: [], recent: [], style: null };
  it('only glossary that appears on these pages, and nobody from later pages who does not', () => {
    const out = relevantMemory(memory, ['THE MURIM KNOWS GOOMOON- RYONG', 'KICK HIM']);
    expect(out.terms.map((t) => t.term)).toEqual(['Murim']);
    expect(out.characters.map((c) => c.name)).toEqual(['Goomoonryong', 'Min']);
  });
  it('Arabic is generated before anything else, and strict mode covers every object', () => {
    expect(Object.keys(LUNA_STREAM_SCHEMA.properties)[0]).toBe('lines');
    const walk = (s) => { if (s?.type === 'object') { expect(s.additionalProperties).toBe(false); expect(s.required).toEqual(Object.keys(s.properties)); Object.values(s.properties).forEach(walk); } if (s?.items) walk(s.items); };
    walk(LUNA_STREAM_SCHEMA);
  });
  it('carries no credential and no address', () => {
    const page = { key: 'k', number: 1 };
    const body = JSON.stringify(lunaRequestBody({ asked: [{ i: 1, page, region: { id: 'a', source: 'HI', kind: 'speech', box: [1, 2, 3, 4] } }], context: {}, memory: { ...memory } }));
    expect(body).not.toMatch(/authorization|bearer|https?:/i);
  });
});

it('fast costs double, flex half, and cache writes their own rate', () => {
  const usage = { input_tokens: 1_000_000, output_tokens: 1_000_000, input_tokens_details: { cached_tokens: 500_000, cache_write_tokens: 100_000 } };
  const base = 0.4 * 0.1 + 0.5 * 0.01 + 0.1 * 0.125 + 0.5;
  expect(lunaCostOf(usage)).toBeCloseTo(base, 9);
  expect(lunaCostOf(usage, 'fast')).toBeCloseTo(base * 2, 9);
  expect(lunaCostOf(usage, 'flex')).toBeCloseTo(base / 2, 9);
});

it('Arabic punctuation, one-character ellipsis, one line; numbers keep their comma', () => {
  expect(tidyArabic('ماذا?\nانتظر ... قال, "1,000" ؟')).toBe('ماذا؟ انتظر… قال، "1,000"؟');
});

it('renames whole names only, in one pass, longest first', () => {
  const swap = (arabic, pairs) => harmonizeRegions([{ id: 'a', arabic }], pairs)[0].arabic;
  expect(swap('وكانغ مع كانغسونغ', [{ from: 'كانغ', to: 'كانج' }, { from: 'كانغسونغ', to: 'كانغ' }])).toBe('وكانج مع كانغ');
});

describe('capitals', () => {
  it('all-caps lettering becomes a sentence, so US is us; known names keep their capital; mixed case is untouched', () => {
    expect(readableCase('YOU WANT TO TAKE US? I WILL... WAIT! NO.')).toBe('You want to take us? I will... Wait! No.');
    expect(readableCase('GOOMOONRYONG AND I LEFT GRACE.', ['Goomoonryong', 'Grace'])).toBe('Goomoonryong and I left Grace.');
    expect(readableCase('The US Army?')).toBe('The US Army?');
    expect(readableCase('[SKILL GAINED]')).toBe('[Skill gained]');
    expect(readableCase('I')).toBe('I');
    expect(readableCase('쾅')).toBe('쾅');
  });
});

it('one stressed word leaves the text clean; kashida and line breaks go, except the layers of a title', () => {
  expect(splitEmphasis('أنت *الوحيد!* هنا')).toEqual({ arabic: 'أنت الوحيد! هنا', emphasis: ['الوحيد'] });
  expect(splitEmphasis('عادي')).toEqual({ arabic: 'عادي', emphasis: [] });
  expect(tidyArabic('لـــا\nتذهب')).toBe('لا تذهب');
  expect(tidyArabic('أيها قائد الطائفة، أيها السيد، أيتها العجوز، أيتها ملكة الثلج')).toBe('يا قائد الطائفة، أيها السيد، أيتها العجوز، يا ملكة الثلج');
  expect(tidyArabic('سيف القمر\nسول', true)).toBe('سيف القمر\nسول');
});

describe('who wears which colour', () => {
  const look = (name, color, basis) => ({ name, kind: 'person', color, accent: null, look: '', basis });
  it('a colour seen in the art never changes; one only read in the text gives way to it', () => {
    const known = [look('Baek', '#b3202a', 'art'), look('Seo', '#0000ff', 'text')];
    expect(mergeLooks(known, [look('BAEK', '#00ff00', 'art'), look('Seo', '#1f5fbf', 'art'), look('Min', '#777777', 'text')]).map((l) => l.color)).toEqual(['#b3202a', '#1f5fbf', '#777777']);
  });
  it('asks to see the pages where named people speak, and none when nobody is named', () => {
    const pages = [{ key: 'a', regions: [{ source: 'HI', speaker: null }] }, { key: 'b', regions: [{ source: 'BAEK!', speaker: 'Seo' }, { source: 'NO', speaker: 'Min' }] }, { key: 'c', regions: [{ source: 'BAEK?', speaker: null }] }];
    expect(pagesWorthALook(pages, [{ name: 'Baek' }])).toEqual(['b', 'c']);
    expect(pagesWorthALook([pages[0]], [{ name: 'Baek' }])).toEqual([]);
  });
});

it('voices come back under the name the work is stored by, even when the model answers in Arabic', async () => {
  const reply = { genre: 'murim', quiet: false, school: 'old', hand: 'يد هادئة.', narrator: 'هادئ.', manners: 'رسمي.', names: '', avoid: [], daily: [], salt: [], phrases: [{ source: 'God', arabic: 'الله' }], samples: [], faces: ['x'], voices: [{ name: 'غواك تشيون', voice: 'هادئ مستفز', presence: 'lord' }, { name: 'Hollow King', voice: 'بصيغة الجمع', presence: 'inhuman' }] };
  const wire = `event: response.output_text.delta\ndata: ${JSON.stringify({ type: 'response.output_text.delta', delta: JSON.stringify(reply) })}\n\n`;
  const out = await buildLunaBook({ title: 'x', lines: [{ source: 'A', arabic: 'أ' }], characters: [{ name: 'Gwak Cheon', arabic: 'غواك تشيون', gender: 'male' }, { name: 'The Hollow King', arabic: 'الملك الأجوف', gender: null }], call: async () => ({ status: 200, chunks: (async function* one() { yield wire; })() }) });
  expect(out.book.voices).toEqual([{ name: 'Gwak Cheon', voice: 'هادئ مستفز', habit: null, presence: 'lord' }, { name: 'The Hollow King', voice: 'بصيغة الجمع', habit: null, presence: 'inhuman' }]);
  // خط من خارج المكتبة، وعبارة تخالف قاعدة God: لا يدخلان
  expect([out.book.faces, out.book.phrases]).toEqual([[], []]);
  expect([sameName('Gwak', 'Gwak Cheon'), sameName('Gwa', 'Gwak Cheon'), sameName('The', 'The Hollow King')]).toEqual([true, false, false]);
});

describe('one voice for one person', () => {
  const r = (mood, over = {}) => ({ id: 'x', kind: 'speech', source: 'Hello there.', arabic: 'نص', speaker: 'Gwak', mood, emphasis: [], ...over });
  const moods = (list, memory) => steadyVoices(list, memory).map((x) => x.mood);
  const known = { characters: [{ name: 'gwak', presence: 'lord' }] };
  it('a known villain sounds like himself in every line, but still shouts and still breaks', () => {
    expect(moods([r('calm'), r('menace'), r('shout'), r('broken'), r('calm', { speaker: 'Mujin' })], known)).toEqual(['lord', 'lord', 'shout', 'broken', 'calm']);
    expect(steadyVoices([r('calm', { kind: 'thought' })], known)[0]).toMatchObject({ kind: 'thought', mood: 'calm' });
  });
  it('someone not known yet does not change face within a page, and is known from the first pages that make it clear', () => {
    expect(moods([r('lord'), r('calm'), r('lord')], null)).toEqual(['lord', 'lord', 'lord']);
    expect(moods([r('calm'), r('lord'), r('calm')], null)).toEqual(['calm', 'calm', 'calm']);
    // ما سمعه المحرّر في هذه الصفحات يُطبَّق عليها، وما ثبت في العمل يسبقه
    expect(steadyVoices([r('calm')], null, [{ name: 'Gwak Cheon', presence: 'lord' }])[0].mood).toBe('lord');
    expect(steadyVoices([r('calm')], { characters: [{ name: 'Gwak', presence: 'inhuman' }] }, [{ name: 'Gwak', presence: 'lord' }])[0].mood).toBe('inhuman');
  });
  it('a sentence cut across two bubbles keeps one voice; two sentences, or two speakers, do not', () => {
    const cut = steadyVoices([r('calm', { kind: 'thought', source: 'SHE TAUGHT ME...', speaker: null }), r('memory', { source: '...EVERYTHING.', speaker: null })], null);
    expect(cut.map((x) => [x.kind, x.mood])).toEqual([['thought', 'memory'], ['thought', 'memory']]);
    expect(moods([r('calm', { source: 'WAIT...' }), r('shout', { source: 'RUN!' })], null)).toEqual(['calm', 'shout']);
    expect(moods([r('calm', { source: 'IF YOU' }), r('shout', { source: 'DARE!', speaker: 'Mujin' })], null)).toEqual(['calm', 'shout']);
  });
  it('a quiet work never changes face', () => {
    const out = steadyVoices([r('shout', { recipe: { why: 'x' }, emphasis: ['نص'] }), r('system')], { quiet: true });
    expect(out.map((x) => [x.mood, x.emphasis, 'recipe' in x])).toEqual([['calm', [], false], ['system', [], false]]);
  });
});

describe('what a throat does, whatever the alphabet', () => {
  it.each([['GAHHH!!', 'آآآه!!'], ['HEH.', 'هه.'], ['HAA... HAA...', 'هاه… هاه…'], ['TSK.', 'تشه.'], ['HMPH!', 'همف!'], ['UGH...', 'أفف…'], ['COUGH! COUGH!', 'كح! كح!'], ['HUH?!', 'هاه؟!'], ['으아아악!', 'آآه!'], ['흥', 'همف']])('%s → %s', (source, arabic) => { expect(cryArabic(source)).toBe(arabic); });
  it('longer cries are longer, and a real word is never mistaken for a cry', () => {
    expect(cryArabic('AAAAAAAAH!').length).toBeGreaterThan(cryArabic('AAH!').length);
    for (const word of ['YUTA.', 'HE.', 'HAND', 'MAY', 'A', 'NO!', 'HANA', 'HAHN', 'GAG', 'HUG', 'HAA, YOU CAME?', '...']) expect(cryArabic(word)).toBeNull();
  });
});

describe('the book of a work', () => {
  it.each([[{}, true], [{ genre: 'murim' }, false], [{ school: 'noir' }, false], [{ voices: [{ name: 'Gwak', voice: 'هادئ مستفز', habit: null, presence: 'lord' }] }, false]])('one face for the whole work only when nothing in it says otherwise: %j', async (over, quiet) => {
    const reply = { genre: 'modern', quiet: true, school: 'bare', hand: 'يد هادئة.', narrator: '', manners: '', names: '', avoid: [], daily: [], salt: [], voices: [], phrases: [], samples: [], ...over };
    const wire = `event: response.output_text.delta\ndata: ${JSON.stringify({ type: 'response.output_text.delta', delta: JSON.stringify(reply) })}\n\n`;
    expect((await buildLunaBook({ title: null, lines: [{ source: 'A' }], call: async () => ({ status: 200, chunks: (async function* one() { yield wire; })() }) })).book.quiet).toBe(quiet);
  });
  const book = (over = {}) => ({ v: 1, seed: 'x', genre: 'crime', quiet: false, school: 'noir', hand: 'يد باردة.', narrator: null, manners: null, names: null, avoid: [], daily: { yes: 'نعم' }, salt: [], voices: [{ name: 'Tak', voice: 'مقتضب', habit: null, presence: null }], phrases: [], samples: [{ source: 'Bodies?', arabic: 'والجثث؟' }], faces: ['heist', 'street'], ...over });
  it('the second reading may correct the hand; after that the hand is fixed, and only new people and phrases are added', () => {
    const first = growBook(null, book());
    const second = growBook({ ...first, face: 'heist' }, book({ hand: 'يد أدق.', quiet: true, voices: [{ name: 'TAK', voice: 'آخر', habit: null, presence: null }, { name: 'Bae', voice: 'مهذب', habit: null, presence: 'lord' }], faces: ['novel'] }));
    const third = growBook(second, book({ hand: 'يد ثالثة.', quiet: false, daily: { yes: 'أجل' } }));
    expect([second.hand, second.quiet, third.hand, third.quiet, third.daily.yes]).toEqual(['يد أدق.', true, 'يد أدق.', true, 'نعم']);
    expect(third.voices.map((v) => [v.name, v.voice])).toEqual([['Tak', 'مقتضب'], ['Bae', 'مهذب']]);
    expect([third.face, third.faces]).toEqual(['heist', ['heist', 'street']]);
  });
  it('is due at once for a new work, then after a chapter, then rarely', () => {
    const at = (pages, builtAt, b = book()) => bookDue({ book: b, pages, builtAt });
    expect([at(0, null, null), at(6, 0), at(24, 0), at(60, 24), at(96, 24), at(1, 0, book({ v: 0 }))]).toEqual([true, false, true, false, true, true]);
  });
  it('picks the first suiting face no neighbour wears, else the least worn', () => {
    expect([pickFace(['a', 'b'], []), pickFace(['a', 'b'], ['a']), pickFace(['a', 'b'], ['a', 'a', 'b']), pickFace([], ['a'])]).toEqual(['a', 'b', 'b', null]);
  });
});

describe('one work, several languages', () => {
  it('knows a language by its script, and a kanji line by its page', () => {
    expect([langOf('가자'), langOf('行くぞ'), langOf('快逃'), langOf('魔法', 'ja'), langOf('Vite !', 'fr'), langOf('RUN'), langOf('Беги')]).toEqual(['ko', 'ja', 'zh', 'ja', 'fr', 'en', 'ru']);
  });
  it('finds a Korean name glued to its particle, and carries every fixed name into a chapter in another script', () => {
    const memory = { terms: [{ term: '유나', arabic: 'يونا', kind: 'name' }, { term: '무림맹', arabic: 'تحالف الموريم', kind: 'organization' }], characters: [] };
    expect(relevantMemory(memory, ['유나는 어디 있어?']).terms.map((t) => t.arabic)).toEqual(['يونا']);
    expect(relevantMemory(memory, ['Where is Yuna?']).terms).toHaveLength(2);
  });
  it('an unread crop is never answered by guesswork from a page saved before it', () => {
    const saved = [{ id: 'a', source: 'HELLO', kind: 'speech', arabic: 'مرحبًا', at: [0, 0, 100, 100] }];
    expect(matchSaved([{ id: 'a', source: 'HELLO', kind: 'speech' }, { id: 'k', source: '', crop: 1, kind: 'speech', at: [500, 500, 700, 700] }], saved).regions.map((r) => r.id)).toEqual(['a']);
  });
});

describe('the first rule: words without a bubble, and not everything written is translated', () => {
  const lines = NEEDED.flatMap((s) => s.lines);
  it('the exam is balanced, and the container gives nothing away', () => {
    const [say, leave] = [lines.filter((l) => l.want === 'say'), lines.filter((l) => !['say', 'talk'].includes(l.want))];
    expect([say.length, leave.length]).toEqual([20, 20]);
    expect(say.filter((l) => l.kind === 'free').length).toBeGreaterThanOrEqual(18);
    expect(leave.filter((l) => l.kind === 'speech').length).toBeGreaterThanOrEqual(3);
    expect(lines.filter((l) => l.hard).length).toBeGreaterThanOrEqual(8);
  });
  it('no line of the exam is in the prompt', () => {
    for (const l of lines) if (/\p{L}{3}.*\s.*\p{L}{3}/u.test(l.source)) expect(LUNA_STREAM_PROMPT.toLowerCase()).not.toContain(l.source.toLowerCase());
  });
  it('a region left on purpose always has its reason; one that is missing has none', () => {
    expect([leftOf({ kind: 'sfx', arabic: null }), leftOf({ kind: 'sign', arabic: null, left: 'logo' }), leftOf({ kind: 'credit', arabic: null }), leftOf({ kind: 'speech', arabic: null }), leftOf({ kind: 'sign', arabic: 'لافتة' }), leftOf(null)]).toEqual(['effect', 'logo', 'credit', null, null, null]);
  });
});

// المالك، 1 يناير 2027: لا جملة فيها تعظيم لغير الله، ولو على لسان شخصية. التهديد يبقى
it('a villain keeps his threat and loses the act of worship', () => {
  for (const [said, kept] of [['اركعوا أمام ملككم!', 'اخضعوا أمام ملككم!'], ['اسجدوا لي.', 'اخضعوا لي.'], ['واسجد لي الآن', 'واخضع لي الآن'], ['اعبدوني', 'أطيعوني'], ['فاركعي!', 'فاخضعي!']]) expect(tidyArabic(said)).toBe(kept);
  for (const plain of ['اسجدوا لله شكرًا.', 'اعبدوا الله وحده.', 'ركع على ركبتيه.', 'المسجد قريب', 'سجّل هدفًا', 'يا إلهي!']) expect(tidyArabic(plain)).toBe(plain);
});
