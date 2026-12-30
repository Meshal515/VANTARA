import { beforeEach, describe, expect, it, vi } from 'vitest';

const kv = new Map();
vi.mock('./chapter-store.js', () => ({ readKv: async (k) => kv.get(k) ?? null, writeKv: async (k, value) => { kv.set(k, { value: structuredClone(value), at: 1 }); return true; } }));
const { LEFT_LIMIT, clearLeft, leftReport, leftovers, readLeft, recordLeft, stillForeign } = await import('./translate-review.js');

const pending = (id, extra = {}) => ({ id, status: 'pending', source: 'HELLO THERE', confidence: 0.95, box: [0, 0, 9, 9], ...extra });
const entry = (id, extra = {}) => ({ id, at: 1, chapterKey: 'c1', chapterNumber: 7, pageIndex: 2, why: 'blank', outcome: 'left', source: 'HELLO', ...extra });

describe('what counts as left foreign', () => {
  it('names the reason, and what Luna left on purpose is not there', () => {
    const regions = [pending('none'), pending('blank'), pending('latin'), pending('late', { needsEyes: true, source: '' }), pending('rule', { status: 'skipped:no_text', confidence: 0.84 }), pending('old', { status: 'skipped:unreadable' }),
      pending('ok'), pending('weak', { confidence: 0.4 }), pending('boom'), pending('logo'), pending('empty'), pending('dots', { status: 'skipped:no_text', source: '...', confidence: 1 }), pending('site', { status: 'skipped:mark', confidence: 0.3 })];
    const reply = { regions: [{ id: 'blank', kind: 'speech', arabic: null }, { id: 'latin', kind: 'speech', arabic: 'YUTA' }, { id: 'ok', kind: 'speech', arabic: 'مرحبًا' }, { id: 'weak', kind: 'speech', arabic: 'مرحبًا' },
      { id: 'boom', kind: 'sfx', arabic: null }, { id: 'logo', kind: 'sign', arabic: null, left: 'logo' }, { id: 'empty', kind: 'speech', arabic: null, left: 'empty' }] };
    expect(Object.fromEntries(leftovers(regions, reply).map((x) => [x.region.id, x.why]))).toEqual({ none: 'unanswered', blank: 'blank', latin: 'foreign', late: 'no_crop', rule: 'rule', old: 'unreadable' });
  });

  it('a short abbreviation inside Arabic is Arabic; a foreign word, or no Arabic at all, is not', () => {
    expect(['وكالة FBI هنا', 'مرحبًا', '؟!', '100'].map(stillForeign)).toEqual([false, false, false, false]);
    expect(['YUTA', 'قال HELLO لي', '안녕', 'يا 先生'].map(stillForeign)).toEqual([true, true, true, true]);
  });
});

describe('the silent log', () => {
  beforeEach(() => kv.clear());

  it('one line for a region, its last state; bounded in count and in size', async () => {
    await recordLeft([entry('a')]);
    await recordLeft([entry('a', { outcome: 'touch', arabic: 'مرحبًا' })]);
    expect((await readLeft()).map((e) => e.outcome)).toEqual(['touch']);
    await recordLeft(Array.from({ length: LEFT_LIMIT + 50 }, (_, i) => entry(`n${i}`)));
    expect(await readLeft()).toHaveLength(LEFT_LIMIT);
    await recordLeft(Array.from({ length: 100 }, (_, i) => entry(`big${i}`, { crop: 'x'.repeat(9_000) })));
    const kept = await readLeft();
    expect(JSON.stringify(kept).length).toBeLessThan(410_000);
    expect(kept.at(-1).id).toBe('big99');
    await clearLeft();
    expect(await readLeft()).toEqual([]);
  });

  it('goes out as text: a count for every reason, page numbers as the reader sees them, and no pictures', () => {
    const text = leftReport([entry('a', { crop: 'data:image/jpeg;base64,AAAA' }), entry('b', { why: 'unanswered', outcome: 'review', arabic: 'أهلًا' }), entry('c'), entry('d', { why: 'undetected', outcome: 'touch', arabic: 'دويّ' })]);
    expect(text).toContain('بقيت: 2 · رجعت فارغة 2');
    expect(text).toContain('أصلحتها المراجعة: 1 · لم يصل لها جواب 1');
    expect(text).toContain('أصلحتها ضغطتك: 1 · لم يرها الجهاز 1');
    expect(text).toContain('فصل 7 صفحة 3');
    expect(text).not.toContain('base64');
    expect(leftReport([])).toBe('');
  });
});
