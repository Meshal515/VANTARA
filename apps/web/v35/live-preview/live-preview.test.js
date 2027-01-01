import { existsSync, readdirSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseHTML } from 'linkedom';
import { describe, expect, it, vi } from 'vitest';
import { catalog, resolveWork } from '../../lib/cinema-meta.js';
import { fetchAnimeDetail, fetchAnimeHome } from '../../lib/anime-meta.js';
import { fetchMangaPopular } from '../../lib/manga-meta.js';
import { openPreview, stageSize } from './index.js';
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
    expect(manga.items[0].title.english).toBe('Knuckle Weather');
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

it('ملء الشاشة من خارج الإعدادات: بمقاس العنصر نفسه، واختيار حقل واحد لا يمس غيره ولا يحفظ شيئًا', () => {
  expect(stageSize({ width: 390, height: 844, screenWidth: 390, screenHeight: 844, full: true })).toEqual({ w: 390, h: 844, seen: 844, scale: 1 });
  const { document } = parseHTML('<html><head></head><body><div><div id="h"></div></div></body></html>');
  const saved = [];
  vi.stubGlobal('document', document); vi.stubGlobal('localStorage', { getItem: () => null, setItem: (...a) => saved.push(a) });
  const host = document.getElementById('h');
  const live = openPreview(host, { section: 'cinema', look: { style: { cinema: 'poster' } } });
  live.choose({ home: 'calm' }); live.choose({ style: { anime: 'card' } }); live.show({ view: 'work' });
  expect(host.querySelectorAll('iframe')).toHaveLength(1);
  expect(live.state).toMatchObject({ section: 'cinema', view: 'work', appearance: { home: 'calm', style: { cinema: 'poster', anime: 'card' } } });
  live.destroy();
  expect(host.querySelectorAll('iframe')).toHaveLength(0);
  expect(saved).toEqual([]);
  vi.unstubAllGlobals();
});

it('اختيار بنر القسم أو نمط عمله شكل آخر يدخل بذوبان، واللون والخلفية يتبدلان في مكانهما', async () => {
  const { otherScreen } = await import('./index.js');
  const at = (appearance, rest = {}) => ({ section: 'manga', view: 'home', unified: false, appearance, ...rest });
  expect(otherScreen(at({ homes: { manga: 'cinematic' } }), at({ homes: { manga: 'scene' } }))).toBe(true);
  expect(otherScreen(at({ style: { manga: 'a' } }), at({ style: { manga: 'b' } }))).toBe(true);
  expect(otherScreen(at({}), at({}, { view: 'work' }))).toBe(true);
  expect(otherScreen(at({ homes: { manga: 'scene' }, accent: { manga: '#111' } }), at({ homes: { manga: 'scene' }, accent: { manga: '#222' }, pureBlack: true }))).toBe(false);
});
