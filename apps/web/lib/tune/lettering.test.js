import { beforeEach, expect, it, vi } from 'vitest';
import { bindAccount, prefDefs, resetPref, setPref } from '../prefs.js';
import { FACES } from '../lettering-packs.js';
import { lookOf, packId, VOICE_GROUPS, withVoices } from '../lettering.js';
import { choosePack, forcedPack, packOf } from '../translate-settings.js';
import { LETTER_FACES, voicedPack } from './lettering.js';
import { wireMeta } from '../translate.js';

let disk;
beforeEach(() => {
  disk = new Map();
  vi.stubGlobal('localStorage', { getItem: (k) => disk.get(k) ?? null, setItem: (k, v) => disk.set(k, String(v)) });
  bindAccount(null);
  for (const d of prefDefs('letters')) resetPref(d.id);
  disk.clear();
});
const plain = { role: 'speech', weight: 700, slant: 0 };

it('من لم يغيّر شيئًا: المعرّف نفسه، ولا يُعاد رسم صفحة محفوظة', () => {
  expect([packOf('w'), forcedPack('w'), voicedPack('murim~')]).toEqual(['hunter', null, 'murim~']);
});
it('خط الغضب وحجمه يصلان فقاعة الغضب وحدها، والحزمة تبقى معروفة', () => {
  setPref('tr.rage.face', 'rubik'); setPref('tr.rage.size', 120); setPref('tr.rage.bold', true);
  const pack = packOf('w'), was = lookOf(plain, 'rage', 'hunter');
  expect([pack, packId(pack)]).toEqual(['hunter!rage=rubik,120,b', 'hunter']);
  expect(lookOf(plain, 'rage', pack)).toMatchObject({ face: 'rubik-heavy', k: was.k * 1.2 });
  expect(lookOf(plain, 'shout', pack)).toEqual(lookOf(plain, 'shout', 'hunter'));
  expect(lookOf(plain, undefined, pack)).toEqual(lookOf(plain, undefined, 'hunter'));
});
it('خط الكلام يتبعه كل ما كان بخط الكلام، والعمل الهادئ يبقى خطًا واحدًا', () => {
  setPref('tr.speech.face', 'alexandria');
  expect([lookOf(plain, 'tender', packOf('w')).face, lookOf(plain, 'shout', packOf('w')).face]).toEqual(['alexandria', 'lalezar']);
  expect(['playful', 'lord', 'memory'].map((m) => lookOf(plain, m, voicedPack('legend~')).face)).toEqual(['alexandria', 'alexandria', 'alexandria']);
});
it('ما اختاره للعمل يغلب الطابع العام، والمحفوظ يُرسم من جديد بلا ترجمة', () => {
  setPref('tr.base', 'novel');
  expect([packOf('w'), forcedPack('w')]).toEqual(['novel', 'novel']);
  choosePack('w', 'street');
  expect(packOf('w')).toBe('street');
  // الخط لا يدخل طلب النموذج: التغيير لا يكلّف ترجمة
  expect(wireMeta({ pack: packOf('w'), workTitle: 'x' })).toEqual({ workTitle: 'x' });
});
it('من أرجع الافتراضي: ما رُسم بخطه يُرسم من جديد بالأصل', () => {
  setPref('tr.shout.size', 130); resetPref('tr.shout.size');
  expect(forcedPack('w')).toBe('hunter');
});
it('معرّف غريب لا يكسر الرسم، والأسماء كلها لخطوط موجودة', () => {
  for (const pack of ['hunter!rage=__proto__,100,', 'hunter!nope=zain,100,;rage=zain,9', 'hunter!', '!', null]) expect(lookOf(plain, 'rage', pack)).toEqual(lookOf(plain, 'rage', 'hunter'));
  expect(LETTER_FACES.every((f) => FACES[f.id])).toBe(true);
  expect(withVoices('hunter', Object.fromEntries(VOICE_GROUPS.map((g) => [g, { face: 'nope', size: 100, bold: false }])))).toBe('hunter');
});
