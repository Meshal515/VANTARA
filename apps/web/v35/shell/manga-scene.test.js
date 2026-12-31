import { describe, expect, it, vi } from 'vitest';
import { aimOf, scenesFor } from './manga-scene.js';

const memory = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v) }; };
const none = async () => [];
const URL1 = 'https://s4.anilist.co/file/anilistcdn/media/manga/banner/105398-x.jpg';

describe('مشهد بنر المانجا لعمل لا يحمله مصدره', () => {
  it('يُسأل عنه مرة، ومن لا مشهد له لا يُسأل عنه كل فتح', async () => {
    const storage = memory(), ask = vi.fn(async (names) => new Map(names.map((n) => [n, { art: n === 'Solo Leveling' ? { banner: URL1 } : null }])));
    const first = await scenesFor(['Solo Leveling', 'عمل مجهول'], { storage, ask, volumes: none, now: 1 });
    expect([Boolean(first.get('Solo Leveling').src), first.get('عمل مجهول').src]).toEqual([true, null]);
    await scenesFor(['Solo Leveling', 'عمل مجهول'], { storage, ask, volumes: none, now: 2 });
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
  it('عمل بلا بنر ولا لأقاربه: أغلفة مجلداته، وغلاف واحد لا يصنع جدارًا، ومن له بنر لا يُسأل عن مجلداته', async () => {
    const ask = async (names) => new Map(names.map((n) => [n, { art: { id: 7, banner: n === 'له بنر' ? URL1 : null } }])), volumes = vi.fn(async (t) => (t === 'له مجلدات' ? ['a', 'b', 'c'] : ['a']));
    const got = await scenesFor(['له بنر', 'له مجلدات', 'غلاف واحد'], { storage: memory(), ask, volumes });
    expect([got.get('له بنر').wall, got.get('له مجلدات').wall, got.get('غلاف واحد').wall]).toEqual([[], ['a', 'b', 'c'], []]);
    expect(volumes.mock.calls.map((c) => c[0])).toEqual(['له مجلدات', 'غلاف واحد']);
    expect(volumes.mock.calls[0][1]).toEqual({ officialId: 7 });
  });
});
