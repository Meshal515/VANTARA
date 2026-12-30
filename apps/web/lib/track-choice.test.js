import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { autoSubtitles, chooseAudio } from './track-choice.js';
import { _resetPrefs, bindAccount, definePrefs, pref, setPref, workPrefs } from './prefs.js';
import { LANGUAGE_PREFS } from './tune/languages.js';
import { PLAYER_PREFS } from './tune/watching.js';
import { heardFromPlayer, playerTune, spokenIn } from './tune/player.js';
import { LANGUAGES, languageOf, searchLanguages } from './languages.js';

const CASES = JSON.parse(readFileSync(new URL('../test-support/track-choice.json', import.meta.url), 'utf8'));
let disk;
beforeEach(() => {
  _resetPrefs();
  disk = new Map();
  vi.stubGlobal('localStorage', { getItem: (k) => disk.get(k) ?? null, setItem: (k, v) => disk.set(k, v) });
  definePrefs([...LANGUAGE_PREFS, ...PLAYER_PREFS]);
});

describe('ما يعمل من أصوات الملف هو ما رتّبه الشخص', () => {
  // الحالات نفسها تمر على نسخة أندرويد (TrackChoiceTest.kt)
  it.each(CASES.map((c) => [c.name, c]))('%s', (_, c) => {
    setPref('audio.cinema', c.order);
    const country = c.original === 'ko' ? 'South Korea' : c.original === 'ja' ? 'Japan' : null;
    const got = chooseAudio(c.tracks.map((t, id) => ({ id, ...t })), playerTune({ section: 'cinema', country }).audio);
    expect(got).toEqual({ id: c.id, why: c.why });
  });

  it('تغيير الترتيب من الإعدادات يغيّر ما يختاره المشغّل للملف نفسه', () => {
    const file = [{ id: 0, lang: 'rus', isDefault: true }, { id: 1, lang: 'jpn' }, { id: 2, lang: 'eng' }];
    const plays = () => chooseAudio(file, playerTune({ section: 'anime', animeId: 21 }).audio).id;
    expect(plays()).toBe(1);
    setPref('audio.anime', ['en', 'ja']);
    expect(plays()).toBe(2);
    setPref('audio.anime', ['ru']);
    expect(plays()).toBe(0);
  });
});

describe('الاختيار من داخل المشغّل هو ضبط الإعدادات نفسه', () => {
  it('«لهذا العمل» يغيّره وحده، ولكل مواسمه', () => {
    heardFromPlayer({ kind: 'audio', lang: 'rus', scope: 'work', work: 'cinema:tt1', section: 'cinema', title: 'عمل' });
    expect(playerTune({ section: 'cinema', animeId: 'tt1:3' }).audio.order.map((o) => o.id)).toEqual(['ru', 'en', 'original']);
    expect(pref('audio.cinema')).toEqual(['en', 'original']);
    expect(playerTune({ section: 'cinema', animeId: 'tt2:1' }).audio.order[0].id).toBe('en');
    expect(workPrefs(['audio.cinema'])).toEqual([{ work: 'cinema:tt1', title: 'عمل', values: { 'audio.cinema': ['ru', 'en', 'original'] } }]);
  });
  it('«دائمًا» يقدّمها في الإعدادات للقسم وحده', () => {
    heardFromPlayer({ kind: 'audio', lang: 'en-US', scope: 'always', work: 'anime:1', section: 'anime' });
    expect(pref('audio.anime')).toEqual(['en', 'ja']);
    expect(pref('audio.cinema')).toEqual(['en', 'original']);
  });
  it('جواب «اسألني» يُقبل لهذا العمل بعد لغاته: حلقة فيها اليابانية ترجع إليها', () => {
    heardFromPlayer({ kind: 'audio', lang: 'ru', scope: 'work', last: true, work: 'anime:7', section: 'anime' });
    const { audio } = playerTune({ section: 'anime', animeId: 7 });
    expect(chooseAudio([{ id: 0, lang: 'ru' }], audio)).toEqual({ id: 0, why: 'order' });
    expect(chooseAudio([{ id: 0, lang: 'ru', isDefault: true }, { id: 1, lang: 'ja' }], audio).id).toBe(1);
  });
  it('إيقاف الترجمة دائمًا ثم اختيار لغة: ترجع تظهر، وبهذه اللغة أولًا', () => {
    heardFromPlayer({ kind: 'subs', off: true, scope: 'always', section: 'anime' });
    expect(pref('subs.when')).toBe('never');
    heardFromPlayer({ kind: 'subs', lang: 'fre', scope: 'always', section: 'anime' });
    expect([pref('subs.when'), pref('subs.langs')]).toEqual(['always', ['fr', 'ar', 'en']]);
  });
  it('مسار لا يقول لغته لا يُحفظ، فلا تتغير القائمة بشيء لا معنى له', () => {
    expect(heardFromPlayer({ kind: 'audio', lang: 'und', scope: 'always', section: 'anime' })).toBe(false);
    expect(pref('audio.anime')).toEqual(['ja', 'en']);
  });
  it('اختيار عمل في حساب لا يصل حسابًا آخر على الجهاز نفسه', () => {
    const at = (id) => bindAccount({ id, read: () => ({}), write() {} });
    at('a'); heardFromPlayer({ kind: 'audio', lang: 'ru', scope: 'work', work: 'anime:1', section: 'anime' });
    at('b'); expect(pref('audio.anime', { work: 'anime:1' })).toEqual(['ja', 'en']);
    at('a'); expect(pref('audio.anime', { work: 'anime:1' })[0]).toBe('ru');
  });
});

describe('الترجمة والسؤال', () => {
  const ja = { lang: 'jpn' }, ar = { lang: 'ar' };
  it('متى تظهر: دائمًا، أو إذا كان الصوت بلغة أخرى، أو لا تظهر وحدها', () => {
    const subs = () => playerTune({ section: 'anime' }).subs;
    expect(autoSubtitles(ar, subs()).map((o) => o.id)).toEqual(['ar', 'en']);
    setPref('subs.when', 'other');
    expect(autoSubtitles(ar, subs())).toEqual([]);
    expect(autoSubtitles(ja, subs()).map((o) => o.id)).toEqual(['ar', 'en']);
    setPref('subs.when', 'never');
    expect(autoSubtitles(ja, subs())).toEqual([]);
  });
  it('لغة العمل في قائمته ولا نعرف ما هي: لا يُسأل عن مسار قد يكون هو', () => {
    expect(playerTune({ section: 'cinema', country: 'India' }).audio.ask).toBe(false);
    expect(playerTune({ section: 'cinema', country: 'South Korea' }).audio.ask).toBe(true);
    expect([spokenIn('Germany, United States'), spokenIn('KR'), spokenIn('Canada'), spokenIn(null)]).toEqual(['de', 'ko', null, null]);
  });
});

describe('قائمة اللغات', () => {
  it('كاملة، وتُبحث بالعربية وبلغتها وبالإنجليزية وبالرمز', () => {
    expect(LANGUAGES.length).toBeGreaterThan(130);
    expect(new Set(LANGUAGES.map((l) => l.id)).size).toBe(LANGUAGES.length);
    for (const [q, id] of [['كوري', 'ko'], ['الإيطالية', 'it'], ['ايطالي', 'it'], ['日本', 'ja'], ['türk', 'tr'], ['turk', 'tr'], ['swedish', 'sv'], ['fil', 'fil']]) expect(searchLanguages(q)[0]?.id, q).toBe(id);
    expect(searchLanguages('').slice(0, 3).map((l) => l.id)).toEqual(['ar', 'en', 'ja']);
    expect([languageOf('JPN'), languageOf('pt-BR'), languageOf('ger'), languageOf('und'), languageOf(null)]).toEqual(['ja', 'pt', 'de', null, null]);
  });
});
