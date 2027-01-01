import { expect, it, vi } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import { createStore } from '../../lib/idb-store.js';
import { createKnownDetails } from './known-details.js';

const disk = () => { const indexedDB = new IDBFactory(); return () => createStore({ name: 't', indexedDB, spaces: { detail: { ttlMs: 1e9, maxBytes: 1e6 } } }); };

it('بعد إقفال التطبيق: العمل المعروف يحضر من القرص والشبكة لم ترد بعد، والجديد يُعرف حين يصل', async () => {
  const open = disk();
  await createKnownDetails({ store: open(), fetchDetail: async () => ({ id: 1, aired: 5 }) }).ask(1);
  await new Promise((r) => { setTimeout(r, 30); });
  let answer;
  const next = createKnownDetails({ store: open(), fetchDetail: () => new Promise((r) => { answer = r; }) });
  expect(await next.ask(1)).toEqual({ id: 1, aired: 5 });
  const fresh = next.fresh(1);
  answer({ id: 1, aired: 6 });
  expect(await fresh).toEqual({ id: 1, aired: 6 });
  expect(await next.ask(1)).toEqual({ id: 1, aired: 6 });
});

it('اللمسة والفتح طلب واحد، وفشل الشبكة يُقال لمن لا شيء محفوظ له وحده', async () => {
  const fetchDetail = vi.fn(async () => { throw new Error('429'); }), known = createKnownDetails({ store: disk()(), fetchDetail });
  known.ahead(7);
  await expect(known.ask(7)).rejects.toThrow('429');
  expect(fetchDetail).toHaveBeenCalledTimes(1);
  expect(await known.fresh(7)).toBeNull();
});
