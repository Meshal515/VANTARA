import { readFileSync } from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { ACCOUNT, journeyNames, needsAccount, partOf } from './parts.mjs';

const real = journeyNames(readFileSync(new URL('./run.mjs', import.meta.url), 'utf8'));
const list = (before, after) => [...Array(before).fill('قبل'), ACCOUNT, ...Array(after).fill('بعد')];

test('every part that runs journeys after the account one has an account, wherever the split falls', () => {
  for (let more = 0; more < 12; more += 1) for (const parts of [1, 2, 3, 4]) {
    const names = [...real, ...Array(more).fill('رحلة جديدة')]; const at = names.findIndex((n) => n.startsWith(ACCOUNT));
    for (let part = 1; part <= parts; part += 1) {
      const mine = names.map((_, n) => n).filter((n) => partOf(n, names.length, parts) === part);
      assert.ok(mine.length > 0);
      if (mine.some((n) => n > at)) assert.ok(mine.includes(at) || needsAccount(names, { part, parts }), `جزء ${part}/${parts} بلا حساب`);
    }
  }
});
test('does not create one where the welcome screen itself is under test', () => {
  assert.equal(needsAccount(list(4, 4), { part: 1, parts: 3 }), false);
  assert.equal(needsAccount(list(4, 4), { part: 1, parts: 1 }), false);
});
test('a single later journey picked by name gets its account too', () => {
  const names = [...list(3, 2), 'البنر المتوسّع'];
  assert.equal(needsAccount(names, { only: /البنر/ }), true);
  assert.equal(needsAccount(names, { only: /قبل/ }), false);
});
