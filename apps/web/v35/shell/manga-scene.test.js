import { describe, expect, it, vi } from 'vitest';
import { aimOf, scenesFor } from './manga-scene.js';

const memory = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v) }; };
const URL1 = 'https://s4.anilist.co/file/anilistcdn/media/manga/banner/105398-x.jpg';

describe('مشهد بنر المانجا لعمل لا يحمله مصدره', () => {
  it('يُسأل عنه مرة، ومن لا مشهد له لا يُسأل عنه كل فتح', async () => {
    const storage = memory(), ask = vi.fn(async (names) => new Map(names.map((n) => [n, { art: n === 'Solo Leveling' ? { banner: URL1 } : null }])));
    const first = await scenesFor(['Solo Leveling', 'عمل مجهول'], { storage, ask, now: 1 });
    expect([Boolean(first.get('Solo Leveling').src), first.get('عمل مجهول').src]).toEqual([true, null]);
    await scenesFor(['Solo Leveling', 'عمل مجهول'], { storage, ask, now: 2 });
    expect(ask).toHaveBeenCalledTimes(1);
    await scenesFor(['Solo Leveling'], { storage, ask, now: 40 * 86_400_000 });
    expect(ask).toHaveBeenCalledTimes(2);
  });
  it('بلا شبكة: لا شيء يُحفظ خطأً، ويُسأل حين تعود', async () => {
    const storage = memory(), down = vi.fn(async () => { throw new Error('offline'); });
    expect((await scenesFor(['Berserk'], { storage, ask: down })).get('Berserk').src).toBeNull();
    const up = vi.fn(async (names) => new Map(names.map((n) => [n, { art: { banner: URL1 } }])));
    expect((await scenesFor(['Berserk'], { storage, ask: up })).get('Berserk').src).toBeTruthy();
  });
  it('القص يذهب إلى حيث التفصيل لا إلى الوسط، والفاتحة تُعتّم والداكنة لا', () => {
    const w = 60, h = 12, paint = (fn) => { const px = new Uint8ClampedArray(w * h * 4); for (let i = 0; i < w * h; i++) px.fill(fn(i % w, Math.floor(i / w)), i * 4, i * 4 + 3); return px; };
    const left = aimOf(paint((x, y) => (x > 4 && x < 18 ? ((x + y) % 2) * 220 : 235)), w, h, 0.3), right = aimOf(paint((x, y) => (x > 44 && x < 58 ? ((x + y) % 2) * 90 : 20)), w, h, 0.3);
    expect([left.x < 0.2, right.x > 0.85, left.dim > 0.3, right.dim]).toEqual([true, true, true, 0]);
    expect(aimOf(paint(() => 40), w, h, 1).x).toBe(0.5);
  });
  it('وجوه على طرف الشريط تغلب وسطًا كثير الخطوط بلا رؤوس (شريط Jujutsu Kaisen الرسمي)، والفراء الأبيض ليس بشرة', () => {
    const w = 96, h = 20, px = new Uint8ClampedArray(w * h * 4), put = (x, y, c) => px.set([...c, 255], (y * w + x) * 4);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      put(x, y, (x * 7 + y * 3) % 5 ? [30, 12, 14] : [70, 20, 24]);
      if (x > 38 && x < 56 && y > 9) put(x, y, (x + y) % 3 ? [255, 252, 234] : [10, 10, 10]); // باندا في الوسط
      if (x > 78 && x < 86 && y > 6 && y < 14) put(x, y, (x + y) % 3 ? [250, 220, 190] : [18, 10, 10]); // وجه على اليمين
    }
    const { x } = aimOf(px, w, h, 0.29), at = x * (w - Math.round(w * 0.29));
    expect([at < 79, at + w * 0.29 > 85]).toEqual([true, true]);
  });
});
