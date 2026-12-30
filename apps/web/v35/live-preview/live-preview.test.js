import { existsSync, readdirSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { catalog, resolveWork } from '../../lib/cinema-meta.js';
import { fetchAnimeDetail, fetchAnimeHome } from '../../lib/anime-meta.js';
import { fetchMangaPopular } from '../../lib/manga-meta.js';
import { stageSize } from './index.js';
import { WORKS, demoAddonRuntime, demoFetch, demoImage } from './demo-works.js';
import { catalogChoices } from '../../lib/addon-rows.js';

const DEMO = fileURLToPath(new URL('../demo/', import.meta.url));
const fetchImpl = demoFetch({ own: () => { throw new Error('network'); } });
const urls = (v) => (JSON.stringify(v).match(/"(https?:)?\/[^"]*"/g) ?? []).map((x) => x.slice(1, -1));

describe('المعاينة الحية: أعمال تجريبية تمر من وحدات البيانات الحقيقية بلا شبكة', () => {
  it('الأنمي والسينما والمانجا تُقرأ بالمحلّل نفسه، وعمل البنر أولها، وكل صورة من ملفاتنا', async () => {
    const home = await fetchAnimeHome({ fetchImpl });
    expect(home.trending[0].title).toBe('A Geometry of Sleep');
    expect(home.week.length).toBeGreaterThan(4);
    const detail = await fetchAnimeDetail(WORKS.anime[0].id, { fetchImpl });
    expect(Object.keys(detail.thumbs)).toHaveLength(12);
    const movies = await catalog('movie', 'top', { fetchImpl });
    expect(movies[0].title).toBe('Room Without Noon');
    const { work } = await resolveWork(WORKS.cinema[0].imdb, { title: 'Room Without Noon', fetchImpl });
    expect([work.type, work.seasons.length]).toEqual(['series', 3]);
    const manga = await fetchMangaPopular({ fetchImpl });
    expect(manga.items[0].title.english).toBe('رماد');
    for (const u of [home, detail, movies, work, manga].flatMap(urls)) expect(u).toMatch(/^\/v35\/demo\//);
  });

  it('طلب لا نعرفه يفشل كأن الجهاز بلا اتصال، وشعار من مضيف خارجي يُقرأ من رسومنا', async () => {
    await expect(fetchImpl('https://example.com/x.json')).rejects.toThrow('Failed to fetch');
    expect(demoImage(`https://images.metahub.space/logo/medium/${WORKS.anime[0].imdb}/img`)).toBe('/v35/demo/geometry-logo.webp');
    expect(demoImage('/v35/demo/x.webp')).toBe('/v35/demo/x.webp');
  });

  it('كل رسمة مطلوبة موجودة وخفيفة، ولا ملف يتيم', () => {
    const want = new Set(Object.values(WORKS).flat().flatMap((w) => [w.cover, w.wide, w.logo]).filter(Boolean).map((p) => p.split('/').pop()));
    for (const f of want) expect(existsSync(resolve(DEMO, f)), f).toBe(true);
    expect(readdirSync(DEMO).filter((f) => !want.has(f))).toEqual([]);
    expect(readdirSync(DEMO).reduce((a, f) => a + statSync(resolve(DEMO, f)).size, 0)).toBeLessThan(1_400_000);
  });

  it('كتالوجات المستخدم تظهر في المعاينة بأسمائها وأعمالها منا', async () => {
    const choices = [{ key: '["k","movie","a"]', addonKey: 'k', addonName: 'Atlas', type: 'movie', id: 'a', title: 'مهرجان' }];
    const rt = demoAddonRuntime(choices);
    expect(catalogChoices(rt.registry.list()).map((c) => [c.key, c.title])).toEqual([['["k","movie","a"]', 'مهرجان']]);
    expect((await rt.adapter('k').catalog({ type: 'movie', id: 'a' })).length).toBe(8);
  });

  it('مقاس الإطار: شاشة الجهاز كاملة في «المظهر» على الجوال، وبعرض المساحة على الكمبيوتر', () => {
    const phone = stageSize({ width: 358, height: 520, screenWidth: 390, screenHeight: 844, whole: true });
    expect(phone.w).toBe(390);
    expect(Math.round(phone.h * phone.scale)).toBeLessThanOrEqual(521);
    expect(phone.w * phone.scale).toBeLessThanOrEqual(358);
    const pc = stageSize({ width: 660, height: 740, screenWidth: 1440, screenHeight: 900 });
    expect(pc.w).toBeGreaterThanOrEqual(1100);
    expect(Math.round(pc.w * pc.scale)).toBe(660);
  });
});
