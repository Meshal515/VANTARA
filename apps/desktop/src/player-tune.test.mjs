import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { mpvLanguages, readTune } from './player-tune.mjs';

test('اختيار المسار على ويندوز هو نسخة الواجهة نفسها حرفًا بحرف', async () => {
  assert.equal(await readFile(new URL('./track-choice.mjs', import.meta.url), 'utf8'), await readFile(new URL('../../web/lib/track-choice.js', import.meta.url), 'utf8'));
});
test('بلا قائمة يبقى سلوك المشغّل السابق: لا لغة صوت، والعربية ثم الإنجليزية للترجمة', () => {
  assert.deepEqual(mpvLanguages(readTune(null)), ['--slang=ar,ara,en,eng']);
});
test('ما بعد «صوت الملف كما هو» لا يُطلب، و«لا تظهر وحدها» تطفئ الترجمة', () => {
  const order = [{ id: 'ja', codes: ['ja', 'jpn'], names: ['japanese'] }, { id: 'file', file: true }, { id: 'en', codes: ['en'], names: [] }];
  assert.deepEqual(mpvLanguages(readTune({ audio: { order }, subs: { order: [], when: 'never' } })), ['--alang=ja,jpn', '--subs-fallback=no', '--sid=no']);
});
test('لا شيء من الواجهة يصل سطر أوامر mpv إلا رموز لغات', () => {
  const tune = readTune({ audio: { order: [{ codes: ['ja', '--script=/x', 'en,--x', 7, 'JPN'], names: ['ok', 5, 'x'.repeat(99)] }, 'ru', null], ask: 'yes', original: { codes: 'ja' } }, subs: { order: 'ar', when: 'boom' } });
  assert.deepEqual(tune, { given: true, audio: { order: [{ id: 'ja', codes: ['ja'], names: ['ok'] }], original: null, ask: false }, subs: { order: [], when: 'always' } });
  assert.deepEqual(mpvLanguages(tune), ['--alang=ja', '--subs-fallback=no', '--sid=no']);
});
