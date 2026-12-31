/** القفل على قسم في البروفايل وعد: جهاز الصديق الحقيقي على الخادم الحقيقي لا يبقى فيه شيء من القسم، ولا خبر ما أُضيف إليه. */
import { afterEach, expect, it, vi } from 'vitest';
import { device, realServer } from '../test-support/real-sync.js';

afterEach(() => { vi.doUnmock('../lib/config.js'); });
const SECTIONS = [
  ['المكتبة', 'shareLibrary', ['library.add', { seriesRef: 'ext:mine', seriesTitle: 'لي وحدي' }]],
  ['المفضلة', 'shareFavorites', ['favorite.set', { seriesRef: 'ext:mine', member: true, seriesTitle: 'لي وحدي' }]],
];

it.each(SECTIONS)('%s: ما وصل جهاز الصديق قبل القفل يُسحب منه بعده، وبقية النشاط تبقى، ومرآة صاحبه كاملة', async (_name, setting, write) => {
  const server = await realServer();
  const me = await server.account('locks_it'), friend = await server.account('visits_me');
  const mine = await (await device(server, 'android:00000000000000a1', [me])).launch();
  await mine.sync.signIn(me);
  mine.sync.enqueue(...write);
  mine.sync.enqueue('rating.set', { seriesRef: 'ext:open', score: 8 });
  await mine.sync.push({ force: true });

  const theirs = await (await device(server, 'android:00000000000000b2', [friend])).launch();
  await theirs.sync.signIn(friend);
  await theirs.sync.pull();
  const traces = () => theirs.sync.rows('activity', (a) => a.actor_id === me).map((a) => a.series_ref).sort();
  expect(traces()).toEqual(['ext:mine', 'ext:open']);

  mine.sync.enqueue('settings.patch', { fields: { [setting]: false } });
  await mine.sync.push({ force: true });
  await theirs.sync.pull();
  expect(traces()).toEqual(['ext:open']);
  for (const table of ['library', 'collections']) expect(theirs.sync.rows(table, (r) => r.user_id === me && r.series_ref === 'ext:mine')).toEqual([]);
  await mine.sync.pull();
  expect(mine.sync.rows('activity', (a) => a.actor_id === me).map((a) => a.series_ref)).toContain('ext:mine');
});
