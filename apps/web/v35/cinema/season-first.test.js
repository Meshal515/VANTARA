import { expect, it } from 'vitest';
import { episodesAr, pageCurve, sceneArt, seasonArt, seasonNext, seasonSoon, seasonTitle, spineFrames } from './season-first.js';

const ep = (n, over = {}) => ({ n, released: 1, ...over });
const at = (seen, records = {}) => ({ seen: (n) => seen.includes(n), record: (n) => records[n] ?? null, now: 100 });

it('صورة الموسم من حلقاته، وبديلها خلفية العمل ثم ملصقه', () => {
  const season = { n: 2, episodes: [ep(1), ep(2, { thumb: 'b780' })] };
  expect(seasonArt({ background: 'bg', poster: 'p' }, season)).toEqual(['b780', 'bg', 'p']);
  expect(seasonArt({}, { n: 1, episodes: [ep(1)] })).toEqual([]);
});

it('زر الموسم: ما وقفت فيه أولًا، ثم أول ما لم تشاهده مما عُرض، وموسم مكتمل يُعاد من أوله', () => {
  const season = { n: 1, episodes: [ep(1), ep(2), ep(3), ep(4, { released: 999 })] };
  expect(seasonNext(season, at([]))).toMatchObject({ episode: 1, started: false, again: false });
  expect(seasonNext(season, at([1]))).toMatchObject({ episode: 2, position: 0, started: true });
  expect(seasonNext(season, at([1], { 3: { position: 60000 } }))).toMatchObject({ episode: 3, position: 60000 });
  expect(seasonNext(season, at([1, 2, 3]))).toMatchObject({ episode: 1, position: 0, again: true });
  expect(seasonNext({ n: 5, episodes: [ep(1, { released: 999 })] }, at([]))).toBeNull();
});

it('اسم الموسم على علبته كما يُقال، وعدّ الحلقات بعربية صحيحة', () => {
  expect([0, 1, 3, 11, 20, 21, 36].map(seasonTitle)).toEqual(['إضافات', 'الموسم الأول', 'الموسم الثالث', 'الموسم الحادي عشر', 'الموسم العشرون', 'الموسم 21', 'الموسم 36']);
  expect([1, 2, 3, 10, 11, 25, 103].map(episodesAr)).toEqual(['حلقة واحدة', 'حلقتان', '3 حلقات', '10 حلقات', '11 حلقة', '25 حلقة', '103 حلقات']);
});

it('العلبة تنفتح من مكانها إلى مكانها، والصورة خلفها بمقاسها في كل نقطة وبين كل نقطتين', () => {
  const scale = (f) => Number(/scaleX\(([\d.]+)\)/.exec(f.transform)[1]), x = (f) => Number(/translate3d\((-?[\d.]+)px/.exec(f.transform)[1]);
  for (const [a, b] of [[{ left: 140, width: 34 }, { left: 102, width: 196 }], [{ left: 178, width: 196 }, { left: 340, width: 34 }], [{ left: 180, width: 64 }, { left: 250, width: 718 }]]) {
    const { box, pic, words } = spineFrames(a, b);
    // أولها حيث كانت بعينها، وآخرها حيث صارت بلا تحويل
    expect([b.left + x(box[0]), b.width * scale(box[0])]).toEqual([expect.closeTo(a.left, 1), expect.closeTo(a.width, 1)]);
    expect([x(box.at(-1)), scale(box.at(-1)), scale(pic.at(-1)), x(words.at(-1))]).toEqual([0, 1, 1, 0]);
    for (let i = 0; i < box.length; i += 1) {
      expect(scale(box[i]) * scale(pic[i])).toBeCloseTo(1, 3);
      // حافة الكلام اليمنى هي حافة العلبة
      expect(b.left + b.width + x(words[i])).toBeCloseTo(b.left + x(box[i]) + b.width * scale(box[i]), 1);
      // المتصفح يمد خطًا بين النقطتين: في منتصفهما لا تتمدد الصورة أكثر من واحد بالمئة ونصف
      if (i) expect(((scale(box[i]) + scale(box[i - 1])) / 2) * ((scale(pic[i]) + scale(pic[i - 1])) / 2)).toBeLessThan(1.015);
    }
  }
  expect([0, 0.5, 1].map((t) => Number(pageCurve(t).toFixed(3)))).toEqual([0, 0.776, 1]);
});

it('صورة العلبة أول لقطات موسمها (لا مقاس آخر قد يكون لقطة أخرى)، وموسم وحيد مشهده خلفية العمل، والقادم أقرب حلقة لم تُعرض', () => {
  const season = { n: 2, episodes: [ep(1, { thumb: 'a780' }), ep(2, { released: 900 }), ep(3, { released: 500 })] };
  expect(sceneArt({ background: 'bg' }, season).src).toBe(seasonArt({ background: 'bg' }, season)[0]);
  expect(sceneArt({ background: 'bg', poster: 'p' }, season, true)).toEqual({ src: 'bg', rest: ['p'] });
  expect(sceneArt({}, { episodes: [ep(1, { thumb: 'a' }), ep(2, { thumb: 'b' })] }, false, 2)).toEqual({ src: 'b', rest: ['a'] });
  expect(seasonSoon(season, 100).n).toBe(3);
  expect(seasonSoon({ episodes: [ep(1)] }, 100)).toBeNull();
});
