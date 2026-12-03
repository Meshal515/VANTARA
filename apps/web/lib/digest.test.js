import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { buildDigest, digestRefOf, DIGEST_WINDOW_MS, markDigestSeen, readDigest } from './digest.js';
import { createIndexedDbBackend, openLatestStore } from './latest-store.js';

const NOW = 1_800_000_000_000;
let n = 0;
const ev = (o) => ({ id: `e${++n}`, section: 'manga', kind: 'chapter', season: null, title: 'عمل', at: NOW - 1000, firstSeenAt: NOW - 1000, sources: [{ s: 'a' }], ...o });

describe('الموجز', () => {
  it('يوحّد مراجع المحرك والخادم والمفضلة', () => {
    expect(digestRefOf('al:21')).toBe('anime:21');
    expect(digestRefOf('TT0944947')).toBe('cinema:tt0944947');
    expect(digestRefOf('cinema:tt0944947:2')).toBe('cinema:tt0944947');
    expect(digestRefOf('ext:solo')).toBe('ext:solo');
  });

  it('يجمع ما نزل من المفضلة وحدها منذ آخر فتح، عملًا واحدًا بمداه، الأحدث أولًا', () => {
    const items = buildDigest({
      favorites: [{ ref: 'ext:solo', title: 'Solo' }, { ref: 'anime:21', title: 'One Piece' }, { ref: 'cinema:tt1:2' }],
      events: [
        ev({ work: 'ext:solo', number: 120, firstSeenAt: NOW - 5000 }),
        ev({ work: 'ext:solo', number: 121, firstSeenAt: NOW - 4000 }),
        ev({ work: 'ext:solo', number: 119, firstSeenAt: NOW - 90_000 }), // عُرف قبل آخر فتح
        ev({ work: 'al:21', section: 'anime', kind: 'episode', number: 1100, firstSeenAt: NOW - 100 }),
        ev({ work: 'cinema:tt1', section: 'cinema', kind: 'episode', season: 2, number: 4, firstSeenAt: NOW - 3000 }),
        ev({ work: 'ext:other', number: 9 }), // ليس في المفضلة
      ],
      since: NOW - 60_000,
      now: NOW,
    });
    expect(items.map((i) => [i.ref, i.from, i.to, i.count])).toEqual([
      ['anime:21', 1100, 1100, 1],
      ['cinema:tt1:2', 4, 4, 1],
      ['ext:solo', 120, 121, 2],
    ]);
    expect(items.find((i) => i.ref === 'cinema:tt1:2').season).toBe(2);
  });

  it('فصل متأخر النشر عرفه الجهاز الآن جديد، وتاريخ أقدم من النافذة لا يُغرق الموجز', () => {
    const items = buildDigest({
      favorites: ['ext:w'],
      events: [
        ev({ work: 'ext:w', number: 5, at: NOW - 3 * 86_400_000, firstSeenAt: NOW - 10 }),
        ev({ work: 'ext:w', number: 1, at: NOW - DIGEST_WINDOW_MS - 1, firstSeenAt: NOW - 10 }),
      ],
      since: NOW - 60_000,
      now: NOW,
    });
    expect(items.map((i) => [i.from, i.to])).toEqual([[5, 5]]);
  });

  it('مرجع المانجا يمر بهوية العمل الواحدة (أسماء العمل البديلة)', () => {
    const canonical = (ref) => (ref === 'ext:magicemperor' ? 'ext:demonicemperor' : ref);
    const items = buildDigest({ favorites: ['ext:demonicemperor'], events: [ev({ work: 'ext:magicemperor', number: 600 })], now: NOW, canonical });
    expect(items).toHaveLength(1);
  });

  it('من المخزن المحلي بكل الأقسام، وفتحه يجعل ما فيه مقروءًا', async () => {
    const store = openLatestStore({ account: 'digest-1', backend: createIndexedDbBackend(indexedDB) });
    await store.putEvents([
      ev({ id: eid('ext:solo', 7), work: 'ext:solo', number: 7 }),
      ev({ id: eid('al:21', 3), work: 'al:21', section: 'anime', kind: 'episode', number: 3 }),
    ], { origin: 'local' });
    const first = await readDigest({ store, favorites: ['ext:solo', 'anime:21'], now: NOW });
    expect(first.items.map((i) => i.ref).sort()).toEqual(['anime:21', 'ext:solo']);
    await markDigestSeen(store, NOW);
    expect((await readDigest({ store, favorites: ['ext:solo', 'anime:21'], now: NOW })).items).toEqual([]);
    await markDigestSeen(store, NOW - 50_000); // ساعة متأخرة لا تعيد القديم
    expect((await readDigest({ store, favorites: ['ext:solo'], now: NOW })).items).toEqual([]);
  });
});

function eid(work, number) { return `${work}|chapter|0|${number}`; }
