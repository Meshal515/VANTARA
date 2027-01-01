import { expect, it } from 'vitest';
import { jsonParts } from './json-parts.js';

const row = (i) => ({ user_id: 'u1', series_ref: `manga:${i}`, title: `عمل ${i} 😀`, cover: null, at: 1_700_000_000_000 + i, nested: { a: [1, null, 'x'], b: {} } });
const account = (n) => ({ userId: 'srv:x:u1', cursor: 9, auditedAt: null, savedAt: 1_767_000_000_000, mirror: { works: Object.fromEntries(Array.from({ length: n }, (_, i) => [`k"${i}`, row(i)])), empty: {}, list: Array.from({ length: 60 }, (_, i) => i) } });

it('المجموع هو نص JSON.stringify نفسه: صفوف كثيرة، فراغات، قيم غير معرّفة، وتواريخ', () => {
  const odd = { a: undefined, b: [undefined, () => 1, 3], c: new Date(0), d: [], e: {}, f: 'س"\\\n', g: NaN, h: { i: undefined, j: { k: { l: [[], [{}]] } } }, ['__proto__x']: 1 };
  for (const value of [account(0), account(900), odd, [], {}, { ops: [] }, [1, [2, [3, [4, [5]]]]], new Array(3)]) {
    for (const size of [1, 700, 48_000]) expect([...jsonParts(value, size)].join('')).toBe(JSON.stringify(value));
  }
});
it('لا جزء يتجاوز حجمه إلا بصف واحد، ولا ينقسم حرف من خانتين بين جزأين', () => {
  const value = account(4000), longest = JSON.stringify(row(3999)).length + 20;
  const parts = [...jsonParts(value, 48_000)];
  expect(parts.length).toBeGreaterThan(8);
  for (const part of parts) {
    expect(part.length).toBeLessThan(48_000 + longest);
    expect(part).not.toMatch(/^[\uDC00-\uDFFF]|[\uD800-\uDBFF]$/);
  }
});
