/** جدار الدخول: ما يراه من يفتح التطبيق لأول مرة، ومن أين يأتي. */
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const storage = () => { const map = new Map(); return { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => map.set(k, String(v)) }; };
const anime = (n, over = {}) => Array.from({ length: n }, (_, i) => ({ id: i, poster: `https://s4.anilist.co/a${i}.jpg`, banner: `https://images.metahub.space/background/fan${i}.jpg`, genres: ['Action'], ...over }));
const manga = (n, over = {}) => Array.from({ length: n }, (_, i) => ({ id: i, coverImage: { extraLarge: `https://s4.anilist.co/m${i}.jpg` }, genres: ['Drama'], ...over }));
const films = (n) => Array.from({ length: n }, (_, i) => ({ id: `tt${i}`, poster: `https://images.metahub.space/poster/medium/tt${i}/img`, genres: ['Drama'] }));

let art, kv;
beforeEach(async () => {
  vi.resetModules();
  vi.stubGlobal('indexedDB', new IDBFactory());
  art = await import('./entry-art.js');
  kv = await import('./chapter-store.js');
});
afterEach(() => vi.unstubAllGlobals());

const load = (over = {}) => art.loadWall({ storage: storage(), anime: async () => ({ trending: anime(9) }), manga: async () => ({ items: manga(12) }), cinema: async () => films(12), ...over });

describe('جدار الدخول', () => {
  it('ثلاثة أقسام، أغلفة رسمية وحدها، ولا إيتشي ولا محتوى للكبار في أول شاشة', async () => {
    const wall = await load({
      anime: async () => ({ trending: [...anime(1, { poster: 'https://s4.anilist.co/ecchi.jpg', genres: ['Comedy', 'Ecchi'] }), ...anime(6)] }),
      manga: async () => ({ items: [...manga(1, { coverImage: { extraLarge: 'https://s4.anilist.co/hentai.jpg' }, genres: ['Hentai'] }), ...manga(6)] }),
    });
    expect(Object.keys(wall)).toEqual(['manga', 'anime', 'cinema']);
    for (const list of Object.values(wall)) expect(list.length).toBeGreaterThanOrEqual(4);
    expect(JSON.stringify(wall)).not.toMatch(/ecchi|hentai|background/);
  });

  it('ما جلبه الترحيب يجده مخزن الرئيسية: لا يُطلب مرتين', async () => {
    await load();
    await vi.waitFor(async () => {
      expect((await kv.readKv('anime.home.v2'))?.value.trending).toHaveLength(9);
      expect((await kv.readKv('manga.global-popular.1'))?.value.items).toHaveLength(12);
    });
    const again = vi.fn();
    await art.loadWall({ storage: storage(), anime: again, manga: again, cinema: async () => films(9) });
    expect(again).not.toHaveBeenCalled();
  });

  it('من داخل التطبيق (قفل، أو إنشاء خادم): لا طلب واحد', async () => {
    const asked = vi.fn();
    expect(await art.loadWall({ storage: storage(), network: false, anime: asked, manga: asked, cinema: asked })).toBeNull();
    expect(asked).not.toHaveBeenCalled();
  });

  it('مصدر واقف لا يترك عمودًا فارغًا، وبلا شبكة كلها null', async () => {
    const down = async () => { throw new TypeError('Failed to fetch'); };
    const wall = await load({ cinema: down });
    expect(wall.cinema.length).toBeGreaterThanOrEqual(4);
    vi.stubGlobal('indexedDB', new IDBFactory());
    vi.resetModules();
    art = await import('./entry-art.js');
    expect(await load({ anime: down, manga: down, cinema: down })).toBeNull();
  });

  it('المرة القادمة من الجهاز مباشرة، وأعمال المالك ملفات مع التطبيق', async () => {
    const store = storage();
    expect(art.savedWall(store)).toBeNull();
    const wall = await load({ storage: store });
    expect(art.savedWall(store)).toEqual(wall);
    for (const w of art.OWN_WORKS) for (const src of [w.cover, w.wide]) expect(existsSync(fileURLToPath(new URL(`..${src}`, import.meta.url))), src).toBe(true);
  });
});
