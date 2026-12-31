import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

/** اللمسة تسبق رفع الإصبع: ما على الجهاز يُقرأ فيها، فتُبنى الصفحة بفصولها من أول مرة، ولا يخرج منها طلب. */
vi.mock('../lib/extension-engine.js', () => ({
  default: { isAvailable: () => true, sources: vi.fn(async () => [{ id: 'team', label: 'Team X', lang: 'ar' }]), search: vi.fn(async () => ({ mangas: [], hasNextPage: false })), chapters: vi.fn(), series: vi.fn() },
}));
const chapter = (n) => ({ url: `/c/${n}`, chapterNumber: n, name: `الفصل ${n}` });
const editions = [{ sourceId: 'team', label: 'Team X', manga: { title: 'Berserk', url: '/b' }, chapters: Array.from({ length: 391 }, (_, i) => chapter(391 - i)) }];
let engine, works, store, work;
beforeEach(async () => {
  vi.resetModules();
  vi.stubGlobal('indexedDB', new IDBFactory());
  vi.stubGlobal('localStorage', undefined);
  ({ default: engine } = await import('../lib/extension-engine.js'));
  works = await import('./works.js');
  store = await import('../lib/chapter-store.js');
  engine.chapters.mockReset().mockImplementation(() => new Promise(() => {})); // المصدر لا يرد أبدًا
  engine.series.mockReset().mockImplementation(() => new Promise(() => {}));
  engine.search.mockClear();
  work = works.toV35Work({ key: 'berserk', title: 'Berserk', editions: editions.map(({ chapters: _c, ...e }) => e) });
  await store.writeWork(String(work.id), { editions, detail: null, discoveredAt: Date.now(), discoveredSources: ['team'], discoveryRetryAt: {}, discoveryVersion: 1 });
});
afterEach(() => vi.unstubAllGlobals());

it('لمسة وحدها: لا مصدر يُسأل', async () => {
  works.primeWork(work);
  await new Promise((r) => setTimeout(r, 30));
  expect(engine.chapters).not.toHaveBeenCalled();
  expect(engine.series).not.toHaveBeenCalled();
  expect(engine.search).not.toHaveBeenCalled();
});

it('الضغطة بعدها تجد الفصول حاضرة بلا انتظار مؤقت ولا إطار، والمصادر تُسأل كما كانت', async () => {
  works.primeWork(work);
  await new Promise((r) => setTimeout(r, 30)); // الإصبع على الشاشة
  const early = works.startWork(work, { fresh: true });
  let task = false;
  setTimeout(() => { task = true; }, 0);
  await early.reading;
  expect(task).toBe(false); // قبل أي مهمة أخرى: مهام صغرى وحدها
  expect(early.peek()?._chapters.length).toBe(391);
  // ومن استلم بعدها يأخذ الشيء نفسه لا نسخة ثانية تُرسم من جديد
  const got = [];
  void early.attach({ onUpdate: (full) => got.push(full), onStored() {} });
  expect(got[0]).toBe(early.peek());
  await vi.waitFor(() => expect(engine.series.mock.calls.length + engine.chapters.mock.calls.length).toBeGreaterThan(0));
});

it('لمسة عمل ثم فتح غيره: لا يُعرض محفوظ الأول', async () => {
  works.primeWork(work);
  const other = works.toV35Work({ key: 'vagabond', title: 'Vagabond', editions: [{ sourceId: 'team', label: 'Team X', manga: { title: 'Vagabond', url: '/v' } }] });
  const early = works.startWork(other, { fresh: true });
  await early.reading;
  expect(early.peek()).toBeNull();
});
