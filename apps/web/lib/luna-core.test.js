import { describe, expect, it } from 'vitest';
import { buildLunaProfile, sameName, steadyVoices, mergeLooks, pagesWorthALook, createItemScanner, createSseReader, harmonizeRegions, LUNA_STREAM_SCHEMA, lunaCostOf, lunaRequestBody, readableCase, relevantMemory, splitEmphasis, tidyArabic } from './luna-core.js';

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
  const reply = { genre: 'murim', world: 'عالم.', narrator: 'هادئ.', register: 'رسمي.', quiet: false, voices: [{ name: 'غواك تشيون', voice: 'هادئ مستفز', presence: 'lord' }, { name: 'Hollow King', voice: 'بصيغة الجمع', presence: 'inhuman' }] };
  const wire = `event: response.output_text.delta\ndata: ${JSON.stringify({ type: 'response.output_text.delta', delta: JSON.stringify(reply) })}\n\n`;
  const out = await buildLunaProfile({ title: 'x', lines: [{ source: 'A', arabic: 'أ' }], characters: [{ name: 'Gwak Cheon', arabic: 'غواك تشيون', gender: 'male' }, { name: 'The Hollow King', arabic: 'الملك الأجوف', gender: null }], call: async () => ({ status: 200, chunks: (async function* one() { yield wire; })() }) });
  expect(out.voices).toEqual([{ name: 'Gwak Cheon', voice: 'هادئ مستفز', presence: 'lord' }, { name: 'The Hollow King', voice: 'بصيغة الجمع', presence: 'inhuman' }]);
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
