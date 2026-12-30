import { expect, it, vi } from 'vitest';
import { anilistIdOf, normalizeAddonMeta } from './addon-anime.js';
import { catalogChoices, catalogKey, loadAddonRows, readAddonRows, writeAddonRows } from './addon-rows.js';

const memory = () => { const m = new Map(); return { m, getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, String(v)) }; };
const addon = (key, name, catalogs, more = {}) => ({ key, name, protocol: 'stremio', enabled: true, catalogs, ...more });
const ADDONS = [
  addon('kitsu', 'Anime Kitsu', [{ type: 'anime', id: 'pop', name: 'Popular', extra: [] }]),
  addon('films', 'Atlas', [{ type: 'movie', id: 'top', name: 'مهرجان', extra: [] }]),
  addon('mal', 'Lists', [{ type: 'series', id: 'air', name: 'Airing', extra: [] }], { idPrefixes: ['mal:'] }),
];

it('كل كتالوج في قسمه: الأنمي للأنمي، والأفلام للسينما، والموحدة تأخذ الاثنين، والمانجا لا شيء', () => {
  const titles = (s) => catalogChoices(ADDONS, s).map((c) => c.title);
  expect(titles('anime')).toEqual(['Popular', 'Airing']);
  expect(titles('cinema')).toEqual(['مهرجان', 'Airing']);
  expect(titles('unified')).toEqual(['Popular', 'مهرجان', 'Airing']);
  expect(titles('manga')).toEqual([]);
});

it('اختيار كل قسم وحده؛ والموحدة تبدأ باختيار السينما والأنمي حتى يغيّرها المستخدم، ولو أفرغها', () => {
  const s = memory();
  writeAddonRows('me', ['c'], s, 'cinema'); writeAddonRows('me', ['a'], s, 'anime');
  expect(readAddonRows('me', s, 'unified')).toEqual(['c', 'a']);
  writeAddonRows('me', [], s, 'unified');
  expect(readAddonRows('me', s, 'unified')).toEqual([]);
  expect([readAddonRows('me', s), readAddonRows('me', s, 'anime'), readAddonRows('me', s, 'manga')]).toEqual([['c'], ['a'], []]);
});

it('معرّف الأنمي يُربط بجدول المعرّفات لا بالاسم، وما لا رابط له يعيد null، والتعذّر لا يُحفظ', async () => {
  const work = normalizeAddonMeta({ id: 'kitsu:44240', name: 'Attack', poster: 'p.jpg', background: 'b.jpg', releaseInfo: '2022-', imdbRating: '8.8' });
  expect(work).toMatchObject({ type: 'anime', title: 'Attack', banner: 'b.jpg', year: 2022, score: 8.8 });
  const down = vi.fn(async () => { throw new Error('offline'); });
  expect(await anilistIdOf(work, { fetchImpl: down })).toBeNull();
  const ok = vi.fn(async (url) => { expect(url).toBe('https://api.ani.zip/mappings?kitsu_id=44240'); return new Response(JSON.stringify({ mappings: { anilist_id: 131681 } })); });
  expect([await anilistIdOf(work, { fetchImpl: ok }), await anilistIdOf(work, { fetchImpl: ok })]).toEqual([131681, 131681]);
  expect(ok).toHaveBeenCalledTimes(1);
  expect(await anilistIdOf(normalizeAddonMeta({ id: 'kitsu:1', name: 'x' }), { fetchImpl: async () => new Response(JSON.stringify({ mappings: { anilist_id: null } })) })).toBeNull();
  expect(normalizeAddonMeta({ id: 'anilist:5', name: 'y' }).id).toBe(5);
  expect(normalizeAddonMeta({ id: 'tmdb:5', name: 'y' })).toBeNull();
});

it('صف أنمي من إضافة يصل بأعماله، ونفس الكتالوج في السينما يقول إن أعماله بلا رقم نعرفه', async () => {
  const runtime = { ready: Promise.resolve(), registry: { list: () => ADDONS }, adapter: () => ({ catalog: async () => [{ id: 'mal:1', name: 'أ' }, { id: 'mal:1', name: 'أ' }] }) };
  const keys = [catalogKey('mal', 'series', 'air')];
  expect((await loadAddonRows({ runtime, keys, section: 'anime' }))[0]).toMatchObject({ state: 'ready', items: [{ title: 'أ' }] });
  expect((await loadAddonRows({ runtime, keys }))[0].state).toBe('unsupported');
});
