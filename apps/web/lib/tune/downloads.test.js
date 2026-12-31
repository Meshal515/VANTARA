import { beforeEach, expect, it, vi } from 'vitest';
import { bindAccount, pref, resetPref, setPref } from '../prefs.js';
import { DOWNLOAD_PREFS, adoptOldDownloads, cleanWatched, downloadQuality, downloadSettings, watchedHere } from './downloads.js';

const DAY = 86_400_000;
beforeEach(() => {
  const m = new Map();
  vi.stubGlobal('localStorage', { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)) });
  bindAccount(null);
  for (const d of DOWNLOAD_PREFS) resetPref(d.id);
});
const item = (id, o = {}) => ({ id, state: 'ready', section: 'anime', kind: 'episode', work: { ref: 'anime:21' }, unit: { number: 3, season: null }, ...o });
const manager = (items) => { const gone = []; return { gone, list: () => items.filter((i) => !gone.includes(i.id)), remove: async (ids) => { gone.push(...ids); } }; };

it('من لم يغيّر شيئًا: كما كان التحميل، ومن ضبطه قديمًا يجد ضبطه', () => {
  expect([downloadSettings(), downloadQuality()]).toEqual([{ parallel: 2, wifiOnly: false }, null]);
  adoptOldDownloads({ parallel: 4, wifiOnly: true });
  expect(downloadSettings()).toEqual({ parallel: 4, wifiOnly: true });
  setPref('dl.parallel', '1'); adoptOldDownloads({ parallel: 3 });
  expect(pref('dl.parallel')).toBe('1');
  setPref('dl.quality', '720'); expect(downloadQuality()).toBe(720);
});
it('لا يُحذف شيء حتى يختار: لا بعد المشاهدة، ولا إن اختار بعدها', async () => {
  watchedHere({ ref: 'anime:21', number: 3 }, 0);
  const m = manager([item('a')]);
  expect(await cleanWatched(m, { now: 90 * DAY })).toBe(0);
  setPref('dl.clean', 'done');
  expect(await cleanWatched(m, { now: 90 * DAY })).toBe(0);
});
it('بعد وقتها تُحذف الحلقة التي شوهدت وحدها: لا غيرها، ولا ما لم يكتمل، ولا المانجا، ولا ما يعمل الآن', async () => {
  setPref('dl.clean', 'week');
  watchedHere({ ref: 'anime:21', number: 3 }, 0);
  const list = [item('seen'), item('next', { unit: { number: 4 } }), item('other', { work: { ref: 'anime:22' } }), item('half', { state: 'downloading' }), item('manga', { section: 'manga', kind: 'manga' })];
  const m = manager(list);
  expect(await cleanWatched(m, { now: 3 * DAY })).toBe(0);
  expect(await cleanWatched(m, { now: 8 * DAY, playing: 'seen' })).toBe(0);
  expect([await cleanWatched(m, { now: 8 * DAY }), m.gone]).toEqual([1, ['seen']]);
  expect(await cleanWatched(m, { now: 9 * DAY })).toBe(0);
});
it('موسم آخر برقم الحلقة نفسه لا يُحذف، والفيلم بمرجعه', async () => {
  setPref('dl.clean', 'done');
  watchedHere({ ref: 'cinema:tt1', season: 2, number: 1 }, 0); watchedHere({ ref: 'cinema:tt9' }, 0);
  const m = manager([item('s1', { section: 'cinema', work: { ref: 'cinema:tt1' }, unit: { season: 1, number: 1 } }), item('s2', { section: 'cinema', work: { ref: 'cinema:tt1:2' }, unit: { season: 2, number: 1 } }), item('film', { section: 'cinema', kind: 'movie', work: { ref: 'cinema:tt9' }, unit: { number: null } })]);
  await cleanWatched(m, { now: DAY });
  expect(m.gone).toEqual(['s2', 'film']);
});
