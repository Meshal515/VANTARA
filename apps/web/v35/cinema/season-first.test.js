import { expect, it } from 'vitest';
import { episodesAr, episodeState, seasonArt, seasonNext } from './season-first.js';

const ep = (n, over = {}) => ({ n, released: 1, ...over });
const at = (seen, records = {}) => ({ seen: (n) => seen.includes(n), record: (n) => records[n] ?? null, now: 100 });

it('صورة الموسم من حلقاته، وبديلها خلفية العمل ثم ملصقه، واللقطة الأصلية الثقيلة ليست أولًا', () => {
  const season = { n: 2, episodes: [ep(1), ep(2, { thumb: 'b780', thumbHd: 'bHD' })] };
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

it('حالة كل حلقة في الخط، وعدّ الحلقات بعربية صحيحة', () => {
  expect([episodeState(ep(1), { seen: true, ratio: 0, now: 100 }), episodeState(ep(1), { seen: false, ratio: 0.4, now: 100 }), episodeState(ep(1, { released: 999 }), { seen: false, ratio: 0, now: 100 }), episodeState(ep(1), { seen: false, ratio: 0, now: 100 })]).toEqual(['seen', 'half', 'soon', '']);
  expect([1, 2, 3, 10, 11, 25, 103].map(episodesAr)).toEqual(['حلقة واحدة', 'حلقتان', '3 حلقات', '10 حلقات', '11 حلقة', '25 حلقة', '103 حلقات']);
});
