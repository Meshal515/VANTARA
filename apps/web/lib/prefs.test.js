import { beforeEach, expect, it, vi } from 'vitest';
import { _resetPrefs, bindAccount, bindServer, definePrefs, exportPrefs, onPref, pref, prefDefs, prefState, readShape, resetPref, setPref } from './prefs.js';

const LANGS = ['ja', 'en', 'ar'];
let disk, full;
beforeEach(() => {
  _resetPrefs();
  disk = new Map(); full = false;
  vi.stubGlobal('localStorage', { getItem: (k) => disk.get(k) ?? null, setItem: (k, v) => { if (full) throw new Error('QuotaExceededError'); disk.set(k, v); } });
  definePrefs([
    { id: 'anime.audio', type: 'order', options: LANGS, fallback: ['ja', 'en'], group: 'player.audio', scope: 'account' },
    { id: 'player.skip', type: 'range', min: 5, max: 60, step: 5, fallback: 10, group: 'player.controls' },
    { id: 'manga.voice', type: 'map', keys: ['angry', 'whisper'], options: ['rage', 'zain'], fallback: {}, group: 'manga.lettering' },
    { id: 'player.auto', type: 'toggle', fallback: true, group: 'player.controls', when: () => true },
  ]);
});

it('الأقرب يغلب: الجهاز ثم الحساب ثم اقتراح الخادم ثم الافتراضي، والرجوع يكشف ما تحته', () => {
  const kept = {};
  expect(prefState('anime.audio')).toEqual({ value: ['ja', 'en'], from: 'fallback' });
  bindServer({ 'anime.audio': ['en'] });
  expect(prefState('anime.audio')).toEqual({ value: ['en'], from: 'server' });
  bindAccount({ read: () => kept, write: (p) => Object.assign(kept, p) });
  setPref('anime.audio', ['ja']);
  expect(prefState('anime.audio')).toEqual({ value: ['ja'], from: 'account' });
  setPref('anime.audio', ['ar'], { layer: 'device' });
  expect(prefState('anime.audio').from).toBe('device');
  resetPref('anime.audio', { layer: 'device' });
  expect(prefState('anime.audio').from).toBe('account');
});

it('ما يأتي من خادم أو من شكل مشارَك لا يُقبل إلا ضبطًا معرّفًا بقيمة من نوعه', () => {
  bindServer({ 'player.skip': 'alert(1)', 'player.auto': 'yes', 'anime.audio': ['ru', 'ja', 'ja'], __proto__: { x: 1 } });
  expect([pref('player.skip'), pref('player.auto'), pref('anime.audio')]).toEqual([10, true, ['ja']]);
  expect(readShape({ 'player.skip': 999, 'manga.voice': { angry: 'rage', whisper: 'evil.js', other: 'rage' }, 'openai.key': 'sk-x', constructor: 1 })).toEqual({ 'player.skip': 60, 'manga.voice': { angry: 'rage' } });
});

it('الشكل المشارَك ما غيّرته أنت وحده', () => {
  bindServer({ 'player.skip': 30 });
  setPref('player.auto', false);
  expect(exportPrefs()).toEqual({ 'player.auto': false });
});

it('الجهاز الممتلئ: القيمة تعمل لهذه الجلسة، والواجهة تعرف أنها لم تُحفظ', () => {
  full = true;
  expect(setPref('player.skip', 15)).toBe(false);
  expect(pref('player.skip')).toBe(15);
});

it('كل من يستعمل الضبط يُبلَّغ، وتعريف مكرر أو افتراضي خاطئ يُرفض من أول تشغيل', () => {
  const seen = vi.fn(), off = onPref('player.skip', seen);
  setPref('player.skip', 20); off(); setPref('player.skip', 25);
  expect(seen.mock.calls).toEqual([[20, 'player.skip']]);
  expect(() => definePrefs([{ id: 'player.skip', type: 'toggle', fallback: true }])).toThrow(/مرتين/);
  expect(() => definePrefs([{ id: 'x', type: 'range', min: 0, max: 1, step: 1, fallback: 'a' }])).toThrow(/نوعه/);
  expect(() => setPref('player.skip', 'fast')).toThrow();
  expect(prefDefs('player.controls').map((d) => d.id)).toEqual(['player.skip', 'player.auto']);
  expect(prefDefs('player')).toHaveLength(3);
});
