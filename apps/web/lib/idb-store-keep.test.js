import { IDBFactory } from 'fake-indexeddb';
import { expect, it } from 'vitest';
import { SPACES, createStore } from './idb-store.js';

const ADDONS = { ...SPACES, state: { ttlMs: Infinity, maxBytes: 16 * 1024 * 1024, maxEntryBytes: 16 * 1024 * 1024 } };
/** قاعدة لا تُفتح `times` مرات متتالية (قرص مشغول، خطأ داخلي في المتصفح) ثم تعمل. */
const failing = (real, times) => ({
  open(...args) {
    if (times-- <= 0) return real.open(...args);
    const request = { error: new DOMException('Internal error', 'UnknownError') };
    queueMicrotask(() => request.onerror?.());
    return request;
  },
  deleteDatabase: (name) => real.deleteDatabase(name),
});

it.each([1, 2, 50])('إضافات المستخدم تبقى على القرص مهما فشل فتح القاعدة (%s مرات)', async (times) => {
  const disk = new IDBFactory();
  const first = createStore({ name: 'vantara-addons', indexedDB: disk, spaces: ADDONS });
  await first.set('state', 'installed', ['https://addon.example/manifest.json']);
  const busy = createStore({ name: 'vantara-addons', indexedDB: failing(disk, times), spaces: ADDONS });
  await busy.get('state', 'installed');
  const next = createStore({ name: 'vantara-addons', indexedDB: disk, spaces: ADDONS });
  expect((await next.get('state', 'installed'))?.value ?? await next.get('state', 'installed')).toEqual(['https://addon.example/manifest.json']);
});
