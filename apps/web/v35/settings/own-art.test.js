import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { WORKS, demoRows, demoTimeline, useWorks } from '../live-preview/demo-works.js';
import { mirrorOf, ownArt, ownWorks } from './own-art.js';

const V35 = fileURLToPath(new URL('..', import.meta.url));
const walk = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(resolve(dir, e.name)) : [resolve(dir, e.name)]));

describe('رسوم المعاينة في «المظهر» وحده، وما سواه أعمال المستخدم', () => {
  // وبطاقة «إنجليزي فقط»: صفحة واحدة بلغتين، لا عمل من أعماله. المالك رأى الصورة وقال «ابدأ» (2 يناير 2027)
  it('لا ملف في الواجهة يذكر رسوم المعاينة إلا المعاينة نفسها ورسوم أنماط «المظهر»', () => {
    const users = walk(V35).filter((f) => f.endsWith('.js') && !f.endsWith('.test.js') && /v35\/demo\/|demo-works\.js/.test(readFileSync(f, 'utf8'))).map((f) => f.slice(V35.length)).sort();
    expect(users).toEqual(['discover/english.js', 'live-preview/demo-works.js', 'live-preview/index.js', 'live-preview/realm.js', 'settings/sketch.js']);
  });

  it('كل رسمة لها رسام ورخصة تجارية ومصدر مسجّل', () => {
    const { items } = JSON.parse(readFileSync(resolve(V35, '../../../tools/preview-art/sources.json'), 'utf8'));
    expect(items.filter((x) => x.license === 'VANTARA').map((x) => [x.key, x.author])).toEqual([['geometry', 'من المالك، 30 ديسمبر 2026'], ['room', 'من المالك، 30 ديسمبر 2026'], ['knuckle', 'من المالك، 30 ديسمبر 2026']]);
    expect(items.map((i) => i.key).sort()).toEqual(Object.values(WORKS).flat().map((w) => w.key).sort());
    for (const i of items.filter((x) => x.license !== 'VANTARA')) { expect(i.license).toMatch(/^CC BY [34]\.0$/); expect(i.url).toMatch(/^https:/); expect(i.author).toBeTruthy(); }
  });

  it('أعمال الرئيسية المفتوحة أولًا وبصورها العريضة، ثم ما تابعه، بلا تكرار', () => {
    const w = ownWorks({
      manga: { trending: [{ title: { english: 'أ' }, coverImage: { large: 'a.jpg' } }, { title: { english: 'ب' }, coverImage: { large: 'b.jpg' }, wideBanner: 'bw.jpg' }] },
      views: [{ series_ref: 'ext:أ', series_title: 'أ', cover_url: 'x', viewed_at: 9 }, { series_ref: 'anime:1', series_title: 'ج', cover_url: 'c.jpg', viewed_at: 3 }],
    });
    expect(w.manga.map((x) => x.title)).toEqual(['ب', 'أ']);
    expect(ownArt(ownWorks())('manga', 'wide')).toBeNull();
    const art = ownArt(w);
    expect([art('manga', 'wide'), art('manga', 'cover'), art('anime', 'wide'), art('cinema', 'wide')]).toEqual(['bw.jpg', 'b.jpg', 'c.jpg', 'bw.jpg']);
  });

  it('«كيف يراك أصدقاؤك» من صفوف حسابه: غلاف المفضلة من العمل، و«الآن» لما تابعه خلال ساعة فقط', () => {
    const views = [{ series_ref: 'ext:أ', series_title: 'أ', cover_url: 'a.jpg', viewed_at: 5_000_000 }];
    const collections = [{ kind: 'favorite', series_ref: 'ext:أ', member: 1, updated_at: 2 }, { kind: 'read_later', series_ref: 'ext:ب', member: 1, updated_at: 2 }];
    expect(mirrorOf({ views, collections, now: 5_100_000 })).toMatchObject({ now: { title: 'أ', verb: 'يقرأ' }, showRecentViews: 'a.jpg', shareFavorites: 'a.jpg', shareReadLater: null, shareLibrary: null });
    expect(mirrorOf({ views, now: 50_000_000 }).now).toBeNull();
  });

  it('معاينة «رئيسيتي» تعرض أعمال المستخدم، وقسم بلا بيانات يبقى بلا رسوم «المظهر»', () => {
    useWorks({ manga: [{ title: 'عملي', cover: 'https://x/c.jpg', wide: 'https://x/w.jpg' }] });
    expect(new Set(demoTimeline('manga').events.map((e) => e.title))).toEqual(new Set(['عملي']));
    expect(JSON.stringify([demoRows(), demoTimeline('anime'), demoTimeline('cinema')])).not.toMatch(/v35\/demo\//);
  });
});
