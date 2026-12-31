import { expect, it } from 'vitest';
import { requestNumber } from './request-number.js';

it('both devices compute the same two digits from the request they already share; no request, no number', () => {
  const id = '3f1c9a52-7d44-4c0e-9f10-2f6b7a1f0c11';
  expect(requestNumber(id)).toMatch(/^\d{2}$/);
  expect(requestNumber(id)).toBe(requestNumber(String(id)));
  expect(requestNumber(null)).toBeNull();
});

it('different requests rarely share a number: spread over all ninety, so a stranger’s request does not match by habit', () => {
  const seen = new Map();
  for (let i = 0; i < 9000; i += 1) { const n = requestNumber(`request-${i}-${i * 7919}`); seen.set(n, (seen.get(n) ?? 0) + 1); }
  expect(seen.size).toBe(90);
  expect(Math.max(...seen.values())).toBeLessThan(180);
});
