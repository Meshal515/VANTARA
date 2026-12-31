/**
 * جوال المالك (31 ديسمبر 2026): localStorage ممتلئ بما تعلّمه التطبيق، فلا يُحفظ إعداد. هنا الحال نفسه: مخزن صغير بسقفه الحقيقي
 * وقاعدة IndexedDB حقيقية السلوك (fake-indexeddb).
 */
import { IDBFactory } from 'fake-indexeddb';
import { afterEach, expect, it, vi } from 'vitest';
import { createSavedWorks } from '../v35/works.js';
import { ROOMY_KEYS, joined, openRoomy } from './roomy-storage.js';
import { saveWithRelief } from './storage-relief.js';

/** localStorage بسقف Chromium: خمسة ملايين حرف للمفاتيح والقيم معًا. */
function small(limit = 5 * 1024 * 1024) {
  const map = new Map();
  const used = () => [...map].reduce((n, [k, v]) => n + k.length + v.length, 0);
  return {
    get length() { return map.size; }, key: (i) => [...map.keys()][i] ?? null, used,
    getItem: (k) => map.get(k) ?? null, removeItem: (k) => void map.delete(k),
    setItem(k, v) { const next = used() - (map.has(k) ? k.length + map.get(k).length : 0) + k.length + String(v).length; if (next > limit) throw Object.assign(new Error('quota'), { name: 'QuotaExceededError' }); map.set(k, String(v)); },
  };
}
const WORKS = 'vantara.v35.works';
const work = (i, size) => ({ key: `w${i}`, title: `عمل ${i}`, note: 'ص'.repeat(size) });
const many = (n, size) => JSON.stringify(Object.fromEntries(Array.from({ length: n }, (_, i) => [`ext:w${i}`, work(i, size)])));
const device = () => { const storage = small(); vi.stubGlobal('localStorage', storage); return { storage, idb: new IDBFactory() }; };
afterEach(() => vi.unstubAllGlobals());

it('مساحة ممتلئة: الأعمال تنتقل كاملة، والمساحة ترجع، والإعداد الذي كان يُرفض يُحفظ', async () => {
  const { storage, idb } = device();
  const works = many(3000, 1600);
  storage.setItem(WORKS, works);
  storage.setItem('vantara.queue.mine', 'ط'.repeat(5 * 1024 * 1024 - storage.used() - 18 - 40));
  expect(saveWithRelief(storage, 'vantara.prefs.v1', JSON.stringify({ 'audio.anime': ['en', 'ja'], x: 'س'.repeat(60) }))).toBe(false); // الحال قبل الإصلاح
  const roomy = await openRoomy({ idb });
  expect(roomy.getItem(WORKS)).toBe(works); // متزامنة من أول قراءة، قبل أن ينتهي النقل
  expect(await roomy.moved).toBeGreaterThan(8_000_000);
  expect(storage.getItem(WORKS)).toBeNull();
  expect(storage.getItem('vantara.queue.mine')).toHaveLength(5 * 1024 * 1024 - works.length - WORKS.length - 18 - 40); // ما ليس منها لا يُمس
  expect(saveWithRelief(storage, 'vantara.prefs.v1', JSON.stringify({ 'audio.anime': ['en', 'ja'], x: 'س'.repeat(60) }))).toBe(true);
  // فتح جديد: من القاعدة وحدها
  const again = await openRoomy({ idb });
  expect(again.getItem(WORKS)).toBe(works);
});

it('ما يُكتب بعد النقل يبقى بعد إعادة الفتح، بالكاتب الحقيقي للأعمال المحفوظة', async () => {
  const { idb } = device();
  const roomy = await openRoomy({ idb, delayMs: 1 });
  const saved = createSavedWorks({ key: WORKS, storage: roomy });
  for (let i = 0; i < 50; i += 1) expect(saved.put(`ext:w${i}`, work(i, 20))).toBe(true);
  await roomy.flush();
  const next = createSavedWorks({ key: WORKS, storage: await openRoomy({ idb }) });
  expect(next.get('ext:w49')).toEqual(work(49, 20));
  expect(next.get('ext:w0')).toEqual(work(0, 20));
});

it('إصدار أقدم كتب في الصغير بعد النقل: يُدمج، والأحدث يغلب، ولا يضيع القديم', async () => {
  const { storage, idb } = device();
  storage.setItem(WORKS, JSON.stringify({ 'ext:a': { title: 'قديم' }, 'ext:b': { title: 'باقٍ' } }));
  await (await openRoomy({ idb })).moved;
  storage.setItem(WORKS, JSON.stringify({ 'ext:a': { title: 'جديد' }, 'ext:c': { title: 'ثالث' } }));
  const roomy = await openRoomy({ idb });
  const want = { 'ext:a': { title: 'جديد' }, 'ext:b': { title: 'باقٍ' }, 'ext:c': { title: 'ثالث' } };
  expect(JSON.parse(roomy.getItem(WORKS))).toEqual(want);
  await roomy.moved;
  expect(JSON.parse((await openRoomy({ idb })).getItem(WORKS))).toEqual(want);
});

it('لا يُمسح من الصغير ما لم يُقرأ من القاعدة: قاعدة ترفض الكتابة تُبقي الأصل', async () => {
  const { storage, idb } = device();
  storage.setItem(WORKS, '{"ext:a":{"title":"عمل"}}');
  const real = idb.open.bind(idb);
  const broken = { open: (...a) => { const r = real(...a); r.addEventListener('success', () => { const base = r.result, tx = base.transaction.bind(base); base.transaction = (s, mode) => { if (mode === 'readwrite') throw new Error('disk'); return tx(s, mode); }; }); return r; } };
  const roomy = await openRoomy({ idb: broken });
  expect(JSON.parse(roomy.getItem(WORKS))).toEqual({ 'ext:a': { title: 'عمل' } });
  expect(await roomy.moved).toBe(0);
  expect(storage.getItem(WORKS)).toBe('{"ext:a":{"title":"عمل"}}');
});

it('بلا قاعدة، أو قاعدة لا تجيب: يُكمل على الصغير كما كان ولا يحبس الإقلاع', async () => {
  device();
  expect(await openRoomy({ idb: null })).toBeNull();
  const t = performance.now();
  expect(await openRoomy({ idb: { open: () => ({}) }, waitMs: 40 })).toBeNull();
  expect(performance.now() - t).toBeLessThan(1000);
});

it('قيمة لا تُقرأ لا تمحو قيمة سليمة، وسجل الهوية ليس مما يُنقل', () => {
  expect(joined('{"a":1}', '{مكسور')).toBe('{"a":1}');
  expect(joined(null, '{"a":1}')).toBe('{"a":1}');
  expect(joined('{"a":1}', null)).toBe('{"a":1}');
  for (const key of ['vantara.manga.refAliases.v1', 'vantara.manga.identity.v1', 'vantara.manga.splits.v1']) expect(ROOMY_KEYS).not.toContain(key);
});
