import { describe, expect, it } from 'vitest';
import { planSync } from './plan.js';

const NOW = Date.parse('2026-12-31T00:00:00Z'), OLD = NOW - 90 * 86_400_000;
const ref = 'anime:1', all = { library: true, progress: true, rating: true };
const marks = (read, off = [], at = OLD) => new Map([...read.map((n) => [`${ref}#ep:${n}`, { read: true, at }]), ...off.map((n) => [`${ref}#ep:${n}`, { read: false, at }])]);
const mine = (o = {}) => new Map([[ref, { ref, ids: { anilist: 1 }, title: 'أ', library: 'in', done: null, score: 0, progress: 0, marks: new Map(), ...o }]]);
const theirs = (o = {}) => new Map([[ref, { ref, ids: { anilist: 1 }, title: 'A', cover: 'https://c/1.jpg', listed: true, status: 'CURRENT', progress: 0, completed: false, score: 0, at: OLD, total: 12, keyOf: (n) => `${ref}#ep:${n}`, ...o }]]);
const plan = (m, t, o = {}) => planSync({ mine: m, theirs: t, want: all, dir: 'both', now: NOW, ...o });
const none = new Map();

describe('ما يصل من الخدمة', () => {
  it('عمل جديد يصل بمكتبته وتقدمه وتقييمه، بتاريخه هناك لا «اليوم»', () => {
    const { pull, push, arriving, leaving } = plan(none, theirs({ progress: 3, score: 8, completed: false }));
    expect(pull).toEqual([
      ['library.add', { seriesRef: ref, seriesTitle: 'A', coverUrl: 'https://c/1.jpg', at: OLD }],
      ['chapter.markMany', { seriesRef: ref, keys: [1, 2, 3].map((n) => `${ref}#ep:${n}`), read: true, at: OLD }],
      ['rating.set', { seriesRef: ref, seriesTitle: 'A', coverUrl: 'https://c/1.jpg', score: 8, at: OLD }],
    ]);
    expect([push, arriving, leaving]).toEqual([[], 1, 0]);
  });
  it('قائمة حُدّثت الآن لا تملأ ما يراه الأصدقاء: كل تاريخ أقدم من يوم', () => {
    for (const [, p] of plan(none, theirs({ progress: 1, score: 5, completed: true, at: NOW })).pull) expect(p.at).toBeLessThan(NOW - 86_400_000);
  });
  it('ما أزلته من مكتبتك لا يرجع، وما ألغيت علامته بعد تاريخه هناك يبقى ملغى', () => {
    const { pull } = plan(mine({ library: 'out', progress: 1, marks: marks([1], [2], NOW) }), theirs({ progress: 3 }));
    expect(pull).toEqual([['chapter.markMany', expect.objectContaining({ keys: [`${ref}#ep:3`] })]]);
  });
  it('تقدمك أكثر: لا شيء يُلغى هنا، والفجوة التي تركتها تبقى فجوة', () => {
    expect(plan(mine({ progress: 9, marks: marks([1, 9]) }), theirs({ progress: 5 })).pull).toEqual([]);
  });
  it('عمل تركته هناك لا يدخل مكتبتك', () => {
    expect(plan(none, theirs({ listed: false, status: 'DROPPED', progress: 1 })).pull.map(([k]) => k)).toEqual(['chapter.markMany']);
  });
});

describe('ما يُرسل', () => {
  it('ما زاد وحده، ولا يتجاوز عدد الحلقات، ولا ينقص تقدم هناك', () => {
    expect(plan(mine({ progress: 14 }), theirs({ progress: 5 })).push).toEqual([expect.objectContaining({ ref, progress: 12, started: true })]);
    expect(plan(mine({ progress: 4 }), theirs({ progress: 5, listed: true })).push).toEqual([]);
  });
  it('عمل في مكتبتك وليس هناك يُضاف، وما أزلته لا يُضاف ولا يُحذف هناك', () => {
    expect(plan(mine({ progress: 2 }), none).push).toEqual([expect.objectContaining({ add: true, progress: 2 })]);
    expect(plan(mine({ library: 'out', progress: 2 }), none).push).toEqual([]);
    expect(plan(mine({ library: 'out' }), theirs()).push).toEqual([]);
  });
  it('عمل أكملته هناك لا يرجع «يُشاهد» لأنك تعيده هنا', () => {
    expect(plan(mine({ progress: 13, done: 'in' }), theirs({ status: 'COMPLETED', completed: true, progress: 12 })).push).toEqual([]);
  });
});

describe('الاختيار', () => {
  const both = [mine({ progress: 2 }), theirs({ progress: 5 })], other = [mine({ progress: 9, score: 6 }), theirs({ progress: 5 })];
  it('«إلى VANTARA» لا ترسل شيئًا، و«من VANTARA» لا تكتب هنا شيئًا', () => {
    expect(plan(...other, { dir: 'in' }).push).toEqual([]);
    expect(plan(...both, { dir: 'out' }).pull).toEqual([]);
  });
  it('ما أطفأته لا يتحرك', () => {
    const want = { library: false, progress: false, rating: true };
    expect(plan(none, theirs({ progress: 5, score: 7 }), { want }).pull.map(([k]) => k)).toEqual(['rating.set']);
    expect(plan(mine({ progress: 5 }), none, { want }).push).toEqual([]);
  });
});

describe('التقييم', () => {
  const rate = (m, t, seen, o) => plan(mine({ score: m }), theirs({ score: t }), { seen: seen ? { [ref]: seen } : {}, ...o });
  it('مختلفان عند أول لقاء: يبقى كلٌّ كما هو', () => {
    const out = rate(8, 6);
    expect([out.pull, out.push, out.seen]).toEqual([[], [], { [ref]: { m: 8, t: 6 } }]);
  });
  it('بعده ينتقل ما تغيّر وحده، من جهته إلى الأخرى', () => {
    expect(rate(10, 6, { m: 8, t: 6 }).push).toEqual([expect.objectContaining({ score: 10 })]);
    expect(rate(8, 4, { m: 8, t: 6 }).pull).toEqual([['rating.set', expect.objectContaining({ score: 4 })]]);
    expect(rate(8, 6, { m: 8, t: 6 }).push).toEqual([]);
  });
  it('«إلى VANTARA»: تغييرك هنا لا يُرسل، ولا يُمسح بتقييم قديم هناك في المزامنة التالية', () => {
    const first = rate(10, 6, { m: 6, t: 6 }, { dir: 'in' });
    const second = rate(10, 6, first.seen[ref], { dir: 'in' });
    expect([first.pull, first.push, second.pull, second.push]).toEqual([[], [], [], []]);
  });
  it('تقريب الخدمة ليس تغييرًا: 7.3 هنا و7 في خدمة بأعداد صحيحة لا يتبادلان كل مرة', () => {
    const out = rate(7.3, 7, { m: 7.3, t: 7 }, { step: 0.5 });
    expect([out.pull, out.push]).toEqual([[], []]);
  });
});
