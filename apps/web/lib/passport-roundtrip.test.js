/**
 * Passport كاملًا: حساب حقيقي على خادم حقيقي ← ملف ← حساب فارغ على خادم آخر، ثم ملف من جديد. كل حقل يُقارن.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { device, realServer } from '../test-support/real-sync.js';

afterEach(() => { vi.useRealTimers(); vi.doUnmock('../lib/config.js'); });
const DAY = 86_400_000;
const store = { save: async () => true, latest: async () => null };

async function app(name, deviceId, options) {
  const server = await realServer();
  const userId = await server.account(name);
  const dev = await device(server, deviceId, [userId]);
  const { sync } = await dev.launch(options);
  if (options?.localMode) await sync.enterLocalAccount({ userId: 'local:me', username: 'me', displayName: 'أنا' });
  else { await sync.signIn(userId); await sync.pull(); }
  return { server, userId, sync, backup: await import('./backup.js') };
}

/** حساب عاش: كل ما يحمله Passport، وكل فعل في يومه. */
async function fill(sync) {
  const t0 = Date.now() - 60 * DAY;
  const on = async (day, ...ops) => { vi.setSystemTime(t0 + day * DAY); for (const [kind, payload] of ops) sync.enqueue(kind, payload); await sync.push({ force: true }); };
  await on(1, ['library.add', { seriesRef: 'ext:solo', seriesTitle: 'سولو', coverUrl: 'https://img.example/s.jpg', sourceId: 'src#1' }], ['library.add', { seriesRef: 'anime:21', seriesTitle: 'ون بيس', coverUrl: 'https://img.example/o.jpg', sourceId: 'anilist' }]);
  await on(2, ['favorite.set', { seriesRef: 'ext:solo', member: true }], ['readLater.set', { seriesRef: 'cinema:tt1', seriesTitle: 'فيلم', coverUrl: 'https://img.example/m.jpg', member: true }]);
  await on(3, ['top.set', { seriesRef: 'anime:21', member: true, position: 1 }], ['top.set', { seriesRef: 'ext:solo', member: true, position: 2 }]);
  await on(4, ['completed.set', { seriesRef: 'cinema:tt1', member: true }], ['rating.set', { seriesRef: 'ext:solo', score: 9 }]);
  await on(5, ['progress.set', { chapterKey: 'ext:solo#n:12', seriesRef: 'ext:solo', page: 18, ratio: 0.7 }], ['chapter.mark', { chapterKey: 'ext:solo#n:11', seriesRef: 'ext:solo', read: true }], ['chapter.mark', { chapterKey: 'ext:solo#n:10', seriesRef: 'ext:solo', read: false }]);
  await on(6, ['position.set', { mediaKey: 'anime:21#ep:3', seriesRef: 'anime:21', positionMs: 600_000, durationMs: 1_400_000, at: t0 + 6 * DAY }]);
  await on(7, ['view.add', { seriesRef: 'ext:solo', seriesTitle: 'سولو', chapterLabel: 'الفصل 12', chapterNumber: 12, at: t0 + 7 * DAY }]);
  await on(8, ['chapter.complete', { chapterKey: 'ext:solo#n:9', seriesRef: 'ext:solo', chapterNumber: 9, ratio: 1, activeMs: 9000 }]);
  await on(9, ['settings.patch', { fields: { readerMode: 'webtoon', mappings: { a: 1 } } }]);
  vi.setSystemTime(t0 + 60 * DAY);
  await sync.pull();
}
const byKey = (list) => [...list].sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
const sorted = (data) => Object.fromEntries(Object.entries(data).map(([k, v]) => [k, Array.isArray(v) ? byKey(v) : v]));

describe('Passport round trip', () => {
  it.each(['server', 'local'])('to an empty %s account: every field is what it was', async (target) => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const from = await app('passport_from', 'android:0000000000000f01');
    await fill(from.sync);
    const file = from.backup.serialize(await from.backup.collectPassport({ sync: from.sync }));
    const before = JSON.parse(file).data;
    for (const [table, rows] of Object.entries(before)) if (Array.isArray(rows)) expect([table, rows.length > 0]).toEqual([table, true]);
    const to = await app('passport_to', 'android:0000000000000f02', target === 'local' ? { localMode: true } : undefined);
    const result = await to.backup.restorePassport(await to.backup.parsePassport(file), to.sync, { spaceKey: 'x', snapshotStore: store });
    expect(result).toMatchObject({ ok: true, rejected: {}, unsupported: 0 });
    await to.sync.pull();
    const after = (await to.backup.collectPassport({ sync: to.sync })).data;
    // خادم لا يقبل وقت الأصل لهذه الجداول يكتب وقت الاستعادة؛ المكتبة والتقدم والمواضع والسجل بأوقاتها على كل خادم
    const undated = (data) => ({ ...data, ...Object.fromEntries(['collections', 'completions', 'ratings', 'marks'].map((k) => [k, data[k].map(({ updatedAt, ...x }) => x)])) });
    const shape = target === 'local' ? (x) => x : undated;
    expect(sorted(shape(after))).toEqual(sorted(shape(before)));
    expect(after.settings).toEqual({ readerMode: 'webtoon', mappings: { a: 1 } });
    expect(after.views[0]).toMatchObject({ chapterLabel: 'الفصل 12', chapterNumber: 12 });
  });

  it('restoring twice adds nothing and changes no date', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const { sync, backup } = await app('passport_twice', 'android:0000000000000f03');
    await fill(sync);
    const doc = await backup.parsePassport(backup.serialize(await backup.collectPassport({ sync })));
    expect((await backup.restorePassport(doc, sync, { spaceKey: 'x', snapshotStore: store })).total).toBe(0);
  });

  it('more settings than one write can carry all arrive, and nothing secret leaves', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const from = await app('passport_settings', 'android:0000000000000f04');
    for (let i = 0; i < 90; i += 30) from.sync.enqueue('settings.patch', { fields: Object.fromEntries(Array.from({ length: 30 }, (_, k) => [`ext_${i + k}x`, { on: true }])) });
    from.sync.enqueue('settings.patch', { fields: { author: 'a', pinDigits: 4, userAuth: 'x', accessToken: 'x' } });
    await from.sync.push({ force: true });
    const file = from.backup.serialize(await from.backup.collectPassport({ sync: from.sync }));
    expect(file).not.toMatch(/pinDigits|userAuth|accessToken/);
    const to = await app('passport_settings2', 'android:0000000000000f05');
    await to.backup.restorePassport(await to.backup.parsePassport(file), to.sync, { spaceKey: 'x', snapshotStore: store });
    const saved = JSON.parse(to.server.one('SELECT data FROM settings WHERE user_id = ?', to.userId).data);
    expect(Object.keys(saved)).toHaveLength(91);
  });

  it('a list slot already taken here is not shared with a restored work', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const from = await app('passport_slots', 'android:0000000000000f06');
    from.sync.enqueue('top.set', { seriesRef: 'ext:theirs', member: true, position: 1 });
    await from.sync.push({ force: true });
    const file = from.backup.serialize(await from.backup.collectPassport({ sync: from.sync }));
    const to = await app('passport_slots2', 'android:0000000000000f07');
    to.sync.enqueue('top.set', { seriesRef: 'ext:mine', member: true, position: 1 });
    await to.sync.push({ force: true });
    await to.backup.restorePassport(await to.backup.parsePassport(file), to.sync, { spaceKey: 'x', snapshotStore: store });
    expect(to.server.all("SELECT series_ref, position FROM collections WHERE kind = 'top' ORDER BY series_ref").map((r) => ({ ...r }))).toEqual([{ series_ref: 'ext:mine', position: 1 }, { series_ref: 'ext:theirs', position: null }]);
  });
});
