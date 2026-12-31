// قراءة الكود (31 ديسمبر 2026): قاعدة لم تُفتح كانت تعني تنزيلًا «ناجحًا» في الذاكرة يختفي عند إغلاق التطبيق
import { afterEach, expect, it, vi } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
vi.mock('../anime-engine.js', () => ({}));
vi.mock('../native-engine.js', () => ({ isAvailable: () => false }));
afterEach(() => { vi.unstubAllGlobals(); vi.resetModules(); });

it('المخزن لا يُفتح: التنزيل غير متاح ويُقال، ثم يعود متاحًا وحده حين تُفتح القاعدة', async () => {
  const store = new Map();
  vi.stubGlobal('localStorage', { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k), key: () => null, length: 0 });
  vi.stubGlobal('indexedDB', { open() { throw new DOMException('x', 'UnknownError'); } });
  const { downloads } = await import('./index.js');
  const shut = await downloads();
  expect([shut.caps.manga, shut.caps.video, shut.caps.closed]).toEqual([false, false, true]);
  vi.stubGlobal('indexedDB', new IDBFactory());
  const open = await downloads();
  expect([open.store.kind, open.caps.manga, open.caps.closed]).toEqual(['indexeddb', true, undefined]);
});
