/**
 * الربط كاملًا: createSync الحقيقي على الخادم الحقيقي (SQLite)، وAniList وMyAnimeList وTrakt في الذاكرة. ما يُثبت هو ما يراه
 * الشخص في مكتبته وفي قائمته هناك، وأن الرمز لا يخرج من المخزن المشفّر.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { device, realServer } from '../../test-support/real-sync.js';
import { listServices } from '../../test-support/list-services.js';

const CATALOG = [
  { id: 1, mal: 101, title: 'One', episodes: 12 }, { id: 2, mal: 102, title: 'Two', episodes: 24 }, { id: 3, mal: 103, title: 'Three', episodes: 12 }, { id: 4, title: 'No Mal', episodes: 3 },
  { id: 50, mal: 150, title: 'Solo Leveling', type: 'MANGA', format: 'MANGA', chapters: 200 }, { id: 51, title: 'A Novel', type: 'MANGA', format: 'NOVEL' },
  { id: 52, title: 'Same Name', type: 'MANGA', format: 'MANGA' }, { id: 53, title: 'Same Name', type: 'MANGA', format: 'MANGA' },
  { imdb: 'tt1', kind: 'shows', type: 'CINEMA' }, { imdb: 'tt2', kind: 'movies', type: 'CINEMA' }, { imdb: 'tt3', kind: 'movies', type: 'CINEMA' },
];
let n = 0;
afterEach(() => { vi.doUnmock('../config.js'); delete globalThis.Capacitor; });

async function app(services, users = ['fahad']) {
  const server = await realServer(), ids = [];
  for (const u of users) ids.push(await server.account(`${u}_${++n}`));
  const dev = await device(server, `android:00000000000${1000 + n}`, ids);
  const { sync, storage } = await dev.launch();
  await sync.signIn(ids[0]); await sync.pull();
  const vault = new Map();
  globalThis.Capacitor = { getPlatform: () => 'android', Plugins: { SecretStore: { put: async ({ name, value }) => { vault.set(name, value); return { ok: true }; }, get: async ({ name }) => ({ value: vault.get(name) ?? null }), remove: async ({ name }) => { vault.delete(name); } } } };
  const [{ createLinks, linkReturn }, { CLIENTS }, prefs] = await Promise.all([import('./index.js'), import('./clients.js'), import('../prefs.js')]);
  Object.assign(CLIENTS, { anilist: '1', mal: 'm', trakt: 't' });
  const links = createLinks({ sync, send: services.send, pause: async () => {} });
  const rows = (table) => sync.rows(table, (r) => r.user_id === sync.user.userId);
  const seen = (ref) => rows('chapter_marks').filter((r) => r.series_ref === ref && r.read).map((r) => r.chapter_key).sort();
  return { server, ids, sync, storage, map: dev.map, vault, links, linkReturn, prefs, rows, seen };
}
const put = async (sync, ...ops) => { for (const [kind, payload] of ops) sync.enqueue(kind, payload); await sync.push({ force: true }); };

describe('AniList', () => {
  it('معاينة لا تكتب، ثم مزامنة تصل الجهتين، ثم مزامنة ثانية بلا كتابة واحدة', async () => {
    const world = listServices({ catalog: CATALOG, anilist: { ANIME: { 1: { status: 'CURRENT', progress: 4, score: 80 }, 2: { status: 'PLANNING' } }, MANGA: { 50: { status: 'CURRENT', progress: 10 }, 51: { status: 'CURRENT', progress: 3 } } } });
    const a = await app(world);
    await put(a.sync, ['library.add', { seriesRef: 'anime:3', seriesTitle: 'Three' }], ['chapter.markMany', { seriesRef: 'anime:3', keys: ['anime:3#ep:1', 'anime:3#ep:2'], read: true }], ['rating.set', { seriesRef: 'anime:3', score: 6 }],
      ['chapter.markMany', { seriesRef: 'anime:2', keys: ['anime:2#ep:1'], read: true }], ['library.add', { seriesRef: 'anime:addon-x', seriesTitle: 'بلا هوية' }]);
    expect((await a.links.begin('anilist')).url).toContain('response_type=token');
    expect(await a.links.finish('anilist', `  ${world.token}\n`)).toEqual({ id: '77', name: 'fahad' });

    const before = a.server.one('SELECT COUNT(*) AS n FROM chapter_marks').n;
    expect(await a.links.preview('anilist')).toMatchObject({ arriving: 3, leaving: 2 });
    expect([a.server.one('SELECT COUNT(*) AS n FROM chapter_marks').n, world.lists.anilist.ANIME[3]]).toEqual([before, undefined]);

    await a.links.syncNow('anilist');
    await a.sync.pull();
    expect(a.seen('anime:1')).toEqual([1, 2, 3, 4].map((x) => `anime:1#ep:${x}`));
    const manga = a.rows('library').find((r) => r.series_title === 'Solo Leveling');
    expect(manga.series_ref).toMatch(/^ext:/);
    const { chapterKeyOf, isChapterRead } = await import('../../v35/reading.js');
    const row = (x) => ({ sourceId: 's', chapter: { chapterNumber: x, name: `Chapter ${x}`, url: `/${x}` } });
    // ما تراه في صفحة العمل نفسها
    expect([10, 11].map((x) => isChapterRead(a.sync, manga.series_ref, chapterKeyOf(manga.series_ref, row(x))))).toEqual([true, false]);
    expect(a.rows('ratings').find((r) => r.series_ref === 'anime:1').score).toBe(8);
    expect(world.lists.anilist.ANIME[3]).toMatchObject({ status: 'CURRENT', progress: 2, score: 60 });
    expect(world.lists.anilist.ANIME[2]).toMatchObject({ status: 'CURRENT', progress: 1 });
    expect(a.links.state('anilist')).toMatchObject({ who: { name: 'fahad' }, error: null, last: { arriving: 3, leaving: 2 } });

    const ops = a.server.calls.length, wrote = world.calls.filter((c) => /mutation/.test(c.body)).length;
    expect(await a.links.syncNow('anilist')).toMatchObject({ arriving: 0, leaving: 0 });
    expect([a.server.calls.length, world.calls.filter((c) => /mutation/.test(c.body)).length]).toEqual([ops, wrote]);
  });

  it('الرمز في المخزن المشفّر وحده: لا في تخزين الصفحة، ولا في ما يصل خادم VANTARA، ولا إلى خدمة أخرى', async () => {
    const world = listServices({ catalog: CATALOG, anilist: { ANIME: { 1: { progress: 1 } } } });
    const a = await app(world), sent = [];
    a.server.fault = (_path, init, next) => { sent.push(String(init.body ?? '')); return next(); };
    await a.links.finish('anilist', world.token); await a.links.syncNow('anilist');
    expect([...a.vault.values()].some((v) => v.includes(world.token))).toBe(true);
    expect([...a.map.values()].join('\n')).not.toContain(world.token);
    expect(sent.join('\n')).not.toContain(world.token);
    expect(world.calls.filter((c) => c.token).every((c) => c.host === 'graphql.anilist.co')).toBe(true);
    await a.links.unlink('anilist');
    expect([a.vault.size, a.links.state('anilist')]).toEqual([0, null]);
    expect(a.rows('library')).toHaveLength(1); // ما وصل يبقى لك
  });

  it('رمز انتهى: يُقال «اربطه من جديد»، ولا يتغير شيء ولا تُعاد المحاولة وحدها', async () => {
    const world = listServices({ catalog: CATALOG, anilist: { ANIME: { 1: { progress: 1 } } } });
    const a = await app(world);
    await a.links.finish('anilist', world.token); await a.links.syncNow('anilist');
    world.tokens.anilist.clear();
    await expect(a.links.syncNow('anilist')).rejects.toMatchObject({ code: 'expired' });
    const asked = world.calls.length;
    await a.links.tick(0);
    expect([a.links.state('anilist').error, world.calls.length]).toEqual(['expired', asked]);
  });

  it('قائمة طويلة: كل ما فيها يصل الخادم، ولا يسقط شيء من الطابور', async () => {
    const many = Array.from({ length: 620 }, (_, i) => ({ id: 1000 + i, title: `W${i}`, episodes: 12 }));
    const world = listServices({ catalog: many, anilist: { ANIME: Object.fromEntries(many.map((m) => [m.id, { progress: 2, score: 70 }])) } });
    const a = await app(world);
    await a.links.finish('anilist', world.token); await a.links.syncNow('anilist');
    const count = (table) => a.server.one(`SELECT COUNT(*) AS n FROM ${table} WHERE user_id = ?`, a.ids[0]).n;
    expect([count('library'), count('chapter_marks'), count('ratings')]).toEqual([620, 1240, 620]);
  }, 60_000);

  it('انقطع الاتصال في المنتصف: لا يُقال «تم»، والإعادة تكمل ما بقي', async () => {
    const world = listServices({ catalog: CATALOG, anilist: { ANIME: { 1: { progress: 4 }, 2: { progress: 2 } } } });
    const a = await app(world);
    await a.links.finish('anilist', world.token);
    a.server.fault = (path, _init, next) => { if (path === '/v1/ops') throw new TypeError('offline'); return next(); };
    await expect(a.links.syncNow('anilist')).rejects.toMatchObject({ code: 'offline' });
    expect(a.links.state('anilist')).toMatchObject({ at: null, error: 'offline' });
    a.server.fault = null;
    await a.sync.push({ force: true }); await a.links.syncNow('anilist'); await a.sync.pull();
    expect([a.seen('anime:1').length, a.seen('anime:2').length, a.links.state('anilist').error]).toEqual([4, 2, null]);
  });
});

describe('المانجا بعنوانها', () => {
  it('عملان بعنوان واحد: الثاني لا يُكتب تقدمه على الأول', async () => {
    const world = listServices({ catalog: CATALOG, anilist: { MANGA: { 52: { progress: 3 }, 53: { progress: 90 } } } });
    const a = await app(world);
    await a.links.finish('anilist', world.token); await a.links.syncNow('anilist'); await a.sync.pull();
    expect([a.rows('library').length, a.rows('chapter_marks').length]).toEqual([1, 3]);
    await a.links.syncNow('anilist');
    expect(world.lists.anilist.MANGA[53].progress).toBe(90);
  });
  it('مانجا بلا معرّف مؤكد لا تُرسل، ويُقال كم عددها', async () => {
    const world = listServices({ catalog: CATALOG }), a = await app(world);
    await put(a.sync, ['library.add', { seriesRef: 'ext:unheard', seriesTitle: 'Unheard' }]);
    await a.links.finish('anilist', world.token);
    expect(await a.links.preview('anilist')).toEqual({ arriving: 0, leaving: 0, unknown: 1 });
  });
});

it('حساب محلي بلا خادم: القائمة تصل مكتبته على الجهاز، وتبقى بعد إعادة الفتح', async () => {
  const world = listServices({ catalog: CATALOG, anilist: { ANIME: { 1: { progress: 4 } } } });
  const server = await realServer(), dev = await device(server, 'android:0000000000009901', []);
  const first = await dev.launch({ localMode: true });
  await first.sync.enterLocalAccount({ userId: 'local:me', username: 'me', displayName: 'أنا' });
  const vault = new Map();
  globalThis.Capacitor = { getPlatform: () => 'android', Plugins: { SecretStore: { put: async ({ name, value }) => { vault.set(name, value); return { ok: true }; }, get: async ({ name }) => ({ value: vault.get(name) ?? null }), remove: async () => {} } } };
  const { createLinks } = await import('./index.js');
  const links = createLinks({ sync: first.sync, send: world.send });
  await links.finish('anilist', world.token); await links.syncNow('anilist'); await first.idle();
  first.kill();
  const again = await dev.launch({ localMode: true });
  await again.sync.enterLocalAccount({ userId: 'local:me', username: 'me', displayName: 'أنا' });
  expect(again.sync.rows('chapter_marks', (r) => r.series_ref === 'anime:1' && r.read)).toHaveLength(4);
  expect(server.calls).toEqual([]);
});

describe('حسابان على جهاز واحد', () => {
  it('ربط الأول لا يراه الثاني، وتبديل الحساب أثناء المزامنة يوقفها قبل أن تكتب في حساب غيره', async () => {
    const world = listServices({ catalog: CATALOG, anilist: { ANIME: { 1: { progress: 4 } } } });
    const a = await app(world, ['one', 'two']);
    await a.links.finish('anilist', world.token);
    const user = { get: () => a.sync.user };
    let current = user.get();
    const fake = new Proxy(a.sync, { get: (t, k) => (k === 'user' ? current : Reflect.get(t, k)) });
    const { createLinks } = await import('./index.js');
    const links = createLinks({ sync: fake, send: async (req) => { const out = await world.send(req); if (/MediaListCollection/.test(req.body)) current = { ...current, userId: a.ids[1] }; return out; } });
    await expect(links.syncNow('anilist')).rejects.toMatchObject({ code: 'switched' });
    expect(a.server.one('SELECT COUNT(*) AS n FROM library').n).toBe(0);
    expect([links.state('anilist'), a.links.state('anilist').error]).toEqual([null, null]);
    await expect(links.syncNow('anilist')).rejects.toMatchObject({ code: 'expired' });
  });
});

describe('MyAnimeList', () => {
  const back = (url, code = 'good') => `com.vantara.app://link/mal?code=${code}&state=${new URL(url).searchParams.get('state')}`;
  it('يُربط بالرجوع من المتصفح، ويرفض رجوعًا لم نطلبه', async () => {
    const a = await app(listServices({ catalog: CATALOG }));
    const { url } = await a.links.begin('mal');
    expect(a.linkReturn(`com.vantara.app://link/mal?code=x&state=y`)).toMatchObject({ id: 'mal' });
    expect([a.linkReturn('vantara://link/mal?code=x'), a.linkReturn('com.vantara.app://link/anilist?x=1')]).toEqual([null, null]);
    await expect(a.links.finish('mal', 'com.vantara.app://link/mal?code=good&state=other')).rejects.toMatchObject({ code: 'state' });
    expect(await a.links.finish('mal', back(url))).toMatchObject({ name: 'fahad_mal' });
  });
  it('الأنمي بمعرّف AniList نفسه في الجهتين، وما لا معرّف له هناك لا يُرسل، ورمز الساعة يتجدد وحده', async () => {
    const world = listServices({ catalog: CATALOG, mal: { anime: { 101: { status: 'watching', num_episodes_watched: 3, score: 7, updated_at: '2024-01-01T00:00:00Z' } } } });
    const a = await app(world);
    await put(a.sync, ['library.add', { seriesRef: 'anime:2', seriesTitle: 'Two' }], ['rating.set', { seriesRef: 'anime:2', score: 9 }], ['library.add', { seriesRef: 'anime:4', seriesTitle: 'No Mal' }]);
    await a.links.finish('mal', back((await a.links.begin('mal')).url));
    const key = [...a.vault.keys()].find((k) => k.startsWith('link.mal.'));
    a.vault.set(key, JSON.stringify({ ...JSON.parse(a.vault.get(key)), until: Date.now() - 1 }));
    await a.links.syncNow('mal'); await a.sync.pull();
    expect(world.renewals).toBe(1);
    expect(a.seen('anime:1')).toHaveLength(3);
    expect(world.lists.mal.anime[102]).toMatchObject({ status: 'plan_to_watch', score: 9 });
    expect(Object.keys(world.lists.mal.anime)).toEqual(['101', '102']);
    // ما عُرف مقابله لا يُسأل عنه AniList من جديد (حده ثلاثون طلبًا في الدقيقة)
    const asked = world.calls.length;
    await a.links.syncNow('mal');
    expect(world.calls.slice(asked).map((c) => c.body).filter((b) => /idMal_in/.test(b))).toEqual([]);
  });
});

describe('Trakt', () => {
  it('يُربط برمز قصير، والحلقات بمواسمها، والأفلام أفلام، وقائمة المشاهدة مكتبة', async () => {
    const world = listServices({ catalog: CATALOG, trakt: { shows: { tt1: { 1: [1, 2], 2: [1] } }, watchlist: [{ kind: 'movies', imdb: 'tt2' }], ratings: { tt1: { kind: 'shows', rating: 9 } } } });
    const a = await app(world);
    await put(a.sync, ['chapter.markMany', { seriesRef: 'cinema:tt1', keys: ['cinema:tt1#ep:2:2'], read: true }], ['chapter.markMany', { seriesRef: 'cinema:tt3', keys: ['cinema:tt3#ep:0:1'], read: true }]);
    expect(await a.links.begin('trakt')).toEqual({ url: 'https://trakt.tv/activate', code: 'AB12CD34' });
    await a.links.finish('trakt', undefined, { pause: async () => {} });
    await a.links.syncNow('trakt'); await a.sync.pull();
    expect(a.seen('cinema:tt1')).toEqual(['cinema:tt1#ep:1:1', 'cinema:tt1#ep:1:2', 'cinema:tt1#ep:2:1', 'cinema:tt1#ep:2:2']);
    expect(a.rows('library').filter((r) => !r.removed).map((r) => r.series_ref)).toEqual(['cinema:tt2']);
    expect(a.rows('ratings')[0]).toMatchObject({ series_ref: 'cinema:tt1', score: 9 });
    expect([world.lists.trakt.shows.tt1[2], Object.keys(world.lists.trakt.movies)]).toEqual([[1, 2], ['tt3']]);
    expect(await a.links.syncNow('trakt')).toMatchObject({ arriving: 0, leaving: 0 });
  });
});

it('لا طلب حذف واحد يخرج إلى أي خدمة، ولا أمر إزالة يُكتب هنا', async () => {
  const { readFile } = await import('node:fs/promises');
  const code = (await Promise.all(['plan', 'mine', 'services', 'index'].map((f) => readFile(new URL(`./${f}.js`, import.meta.url), 'utf8')))).join('\n');
  expect(code).not.toMatch(/library\.remove|DELETE|DeleteMediaListEntry|\/remove|read: false|member: false/);
});
