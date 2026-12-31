import { expect, it } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import { createStore } from '../../lib/idb-store.js';
import { createPreviewFacts } from './preview-facts.js';

const settle = () => new Promise((r) => { setTimeout(r, 25); });
const work = (id) => ({ id });
function phone(idb = new IDBFactory(), now = () => 1_000) {
  const asked = [];
  let text = 'نبذة';
  const facts = createPreviewFacts({ store: createStore({ name: 'p', indexedDB: idb, now, spaces: { facts: { ttlMs: 86_400_000, maxBytes: 1e6 } } }), load: async (w) => { asked.push(w.id); if (text === null) throw new Error('down'); return { line: ['أنمي'], text: `${text} ${w.id}` }; } });
  return { idb, facts, asked, say: (t) => { text = t; } };
}

it('بطاقة ظهرت على الشاشة: ورقتها معروفة في الإطار نفسه، ولو أُغلق التطبيق بينهما', async () => {
  const a = phone();
  a.facts.warm(work('anime:1'));
  await settle();
  expect(a.facts.peek(work('anime:1'))).toEqual({ line: ['أنمي'], text: 'نبذة anime:1' });
  const b = phone(a.idb);
  b.facts.warm(work('anime:1'));
  await settle();
  expect(b.facts.peek(work('anime:1')).text).toBe('نبذة anime:1');
  expect(b.asked).toEqual([]);
});
it('التجهيز لا يسأل مصادر المانجا، والإصبع على بطاقتها يسألها قبل أن تُفتح', async () => {
  const p = phone();
  p.facts.warm(work('ext:s:1'));
  await settle();
  expect(p.asked).toEqual([]);
  p.facts.touch(work('ext:s:1'));
  await settle();
  expect(p.facts.peek(work('ext:s:1'))).toBeTruthy();
});
it('المعروف يُرسم أولًا، وبعد يوم يُسأل من جديد، وفشل السؤال لا يمحو المعروف', async () => {
  const a = phone();
  await a.facts.follow(work('anime:1'), () => {});
  const later = phone(a.idb, () => 1_000 + 2 * 86_400_000);
  later.say('أحدث');
  const seen = [];
  await later.facts.follow(work('anime:1'), (f) => seen.push(f.text));
  expect(seen).toEqual(['نبذة anime:1', 'أحدث anime:1']);
  const off = phone(a.idb, () => 1_000 + 9 * 86_400_000);
  off.say(null);
  const kept = [];
  await off.facts.follow(work('anime:1'), (f) => kept.push(f.text));
  expect(kept).toEqual(['أحدث anime:1']);
  await expect(off.facts.follow(work('anime:2'), () => {})).rejects.toThrow('down');
});
