import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { GATE, requireJourneys, verdict } from './require-journeys.mjs';

const run = (id, conclusion, over = {}) => ({ id, name: GATE, status: conclusion ? 'completed' : 'in_progress', conclusion, app: { slug: 'github-actions' }, ...over });
const clock = () => { let t = 0; return { now: () => t, wait: async (ms) => { t += ms; } }; };
const go = (states) => requireJourneys({ ...clock(), log() {}, read: async () => (states.length > 1 ? states.shift() : states[0]) });

test('الحكم بآخر تشغيل على النسخة، وفحص باسم مشابه من تطبيق آخر لا يُحسب', () => {
  assert.equal(verdict([]), 'missing');
  assert.equal(verdict([run(1, 'success'), run(2, 'failure')]), 'failed');
  assert.equal(verdict([run(2, 'success'), run(1, 'failure')]), 'passed');
  assert.equal(verdict([run(1, 'success'), run(2, null)]), 'running');
  assert.equal(verdict([run(1, 'success', { app: { slug: 'other' } })]), 'missing');
  for (const c of ['cancelled', 'skipped', 'timed_out', 'neutral']) assert.equal(verdict([run(1, c)]), 'failed');
});
test('تشغيل كامل بدأ بعد آخر نجاح يُنتظر حكمه، والتشخيص بجزء واحد لا يعني شيئًا', () => {
  const part = (id, n, conclusion, of = 3) => run(id, conclusion, { name: `journeys (${n}/${of})` });
  const before = [part(1, 1, 'success'), part(2, 2, 'success'), part(3, 3, 'success'), run(4, 'success')];
  assert.equal(verdict(before), 'passed');
  assert.equal(verdict([...before, part(5, 1, null), part(6, 2, 'success')]), 'running');
  assert.equal(verdict([...before, part(5, 1, null), part(6, 2, 'failure')]), 'failed');
  assert.equal(verdict([...before, part(5, 1, 'success'), part(6, 2, 'success'), part(7, 3, 'success')]), 'running');
  assert.equal(verdict([part(1, 1, null)]), 'running');
  assert.equal(verdict([...before, part(9, 1, 'failure', 1)]), 'passed');
});
test('ينتظر ما يعمل ثم يسمح، ويوقف السقوط والغياب وما لا ينتهي', async () => {
  assert.equal(await go([[], [run(1, null)], [run(1, 'success')]]), 'passed');
  await assert.rejects(go([[run(1, null)], [run(1, 'failure')]]), /سقطت/);
  await assert.rejects(go([[]]), /لا تشغيل كامل/);
  await assert.rejects(go([[run(1, null)]]), /لم ينته/);
});
// القفل بلا من يستعمله لا يحمي شيئًا
test('الخادم وStable ينتظران القفل قبل أي سر أو ترحيل، والتشغيل الجزئي لا يكتبه', () => {
  const read = (f) => readFileSync(new URL(`../../.github/workflows/${f}`, import.meta.url), 'utf8');
  for (const [file, job] of [['sync-worker.yml', 'deploy'], ['android-stable.yml', 'apk']]) {
    const text = read(file);
    assert.match(text, /\n {2}emulator:\n[\s\S]*?require-journeys\.mjs "\$\{\{ github\.event\.workflow_run\.head_sha \}\}"/, file);
    assert.match(text, new RegExp(`\\n {2}${job}:\\n {4}needs: emulator\\n`), file);
  }
  const gate = read('apk-journeys.yml');
  assert.match(gate, new RegExp(`name: ${GATE}`));
  assert.match(gate, /if: always\(\) && !inputs\.probe && !inputs\.only && \(!inputs\.api \|\| inputs\.api == '34'\)/);
  assert.match(gate, /test "\$\{\{ needs\.journeys\.result \}\}" = success/);
});
