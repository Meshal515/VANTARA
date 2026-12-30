import { beforeEach, describe, expect, it, vi } from 'vitest';
import { bindAccount, pref, prefDefs, resetPref, setPref } from '../prefs.js';
import { bestRoute } from '../route-validity.js';
import { describe as facts } from '../../v35/server-sheet.js';
import { adoptOldPlayer, flagsIn, heardOutside, moveOldPlayer, playerSettings, qualityFit, wantedQuality } from './watching.js';
import { heardFromPlayer, playerTune } from './player.js';

beforeEach(() => {
  const disk = new Map();
  vi.stubGlobal('localStorage', { getItem: (k) => disk.get(k) ?? null, setItem: (k, v) => disk.set(k, v) });
  bindAccount(null);
  for (const d of prefDefs()) resetPref(d.id);
});

const wifi = { kind: 'unmetered' }, cell = { kind: 'metered' };
const direct = (id, quality, probeMs, extra = {}) => ({ id, state: 'READY', probed: true, probeMs, quality, type: 'direct', sourceId: 'x', ...extra });
const torrent = (id, quality, seeders, label = '') => ({ id, state: 'READY', type: 'torrent', infoHash: id, runtimeReady: true, seeders, quality, sourceId: 'x', label: `${label} ${quality}p H264 💾 1.4 GB` });
const best = (...routes) => bestRoute(routes, (r) => facts(r))?.id;

describe('«الأفضل لك» يتبع ما اختاره الشخص', () => {
  it('الجودة: ما اختاره على هذه الشبكة، وبلا اختيار 1080 كما كان', () => {
    const list = [direct('a', 2160, 900), direct('b', 1080, 900), direct('c', 480, 900)];
    expect(best(...list)).toBe('b');
    setPref('play.wifi', '2160'); expect(best(...list)).toBe('a');
    setPref('play.wifi', '480'); expect(best(...list)).toBe('c');
    setPref('play.wifi', 'auto'); setPref('play.mobile', '480');
    expect([wantedQuality(wifi), wantedQuality(cell)]).toEqual([null, 480]);
    expect([qualityFit(480, 480) > qualityFit(720, 480), qualityFit(720, 1080) > qualityFit(1440, 1080)]).toEqual([true, true]);
  });
  it('الأسرع بداية أو الأوضح صورة، والمباشر أو التورنت أولًا', () => {
    const list = [direct('fast', 720, 600), direct('clear', 2160, 5000), torrent('t', 1080, 40)];
    setPref('play.start', 'fast'); expect(best(...list)).toBe('fast');
    setPref('play.start', 'clear'); expect(best(...list)).toBe('clear');
    setPref('play.start', 'even'); setPref('play.kind', 'torrent'); expect(best(...list)).toBe('t');
    setPref('play.kind', 'direct'); expect(best(...list)).not.toBe('t');
  });
  it('تورنت أعلامه كلها خارج قائمته يتأخر، ومن يريد الروسية لا يتأخر عنده', () => {
    const ru = torrent('ru', 1080, 900, 'Rutor 🇷🇺'), multi = torrent('ja', 1080, 60, 'Nyaa 🇯🇵 / 🇷🇺');
    expect([flagsIn('🇷🇺 / 🇯🇵'), flagsIn('RUS 1080p')]).toEqual([['ru', 'ja'], []]);
    expect(best(ru, multi)).toBe('ja');
    setPref('audio.anime', ['ru']);
    expect([heardOutside('🇷🇺'), best(ru, multi)]).toEqual([false, 'ru']);
  });
});

describe('ما يصل المشغّل وما يرجع منه', () => {
  it('السقف لكل شبكة، والقيم بأنواعها', () => {
    setPref('play.wifi', '1080'); setPref('play.mobile', '480'); setPref('play.speed', '1.5'); setPref('play.next', '0');
    expect(playerTune({ section: 'anime' }).player).toMatchObject({ capWifi: 1080, capMobile: 480, speed: 1.5, next: 0, skip: 10, hold: 2, sleep: '0', subs: { font: 'device', size: 100, pos: 7, color: 'ffffff' } });
    setPref('play.mobile', 'same');
    expect(playerSettings().capMobile).toBe(1080);
  });
  it('تغيير من داخل المشغّل هو ضبط الإعدادات، وما ليس له أو ليس من نوعه لا يُكتب', () => {
    expect(heardFromPlayer({ kind: 'set', id: 'subs.size', value: 150 })).toBe(true);
    expect(pref('subs.size')).toBe(150);
    for (const e of [{ id: 'audio.anime', value: ['ru'] }, { id: 'subs.font', value: '../../evil' }, { id: 'subs.color', value: 'red;x' }, { id: 'openai.key', value: 'x' }]) expect(heardFromPlayer({ kind: 'set', ...e })).toBe(false);
    expect([pref('subs.font'), pref('subs.color')]).toEqual(['device', 'ffffff']);
  });
});

describe('ما كان محفوظًا في المشغّل قبل هذه الصفحة', () => {
  it('يُنقل بقيمه، ولا يغلب ما اختاره الشخص بعدها، والغريب يُهمل', () => {
    setPref('play.next', '30');
    expect(adoptOldPlayer({ fill: true, subSize: 3, subPos: 1, subBox: true, autoNext: 5, netChip: false })).toEqual(['play.fill', 'subs.size', 'subs.pos', 'subs.box']);
    expect(playerSettings()).toMatchObject({ fill: true, next: 30, subs: { size: 150, pos: 19, box: 'dark' } });
    for (const bad of [null, 'x', { subSize: 99, autoNext: 7, fill: 'yes' }]) expect(adoptOldPlayer(bad)).toEqual([]);
  });
  it('مرة واحدة: من أرجع الافتراضي بعدها لا يعود له القديم، ومن فشل جسره يُنقل في المرة التالية', async () => {
    let caps = null;
    expect(await moveOldPlayer(async () => caps)).toEqual([]);
    caps = { oldPlayer: { fill: true, autoNext: 15 } };
    expect(await moveOldPlayer(async () => caps)).toEqual(['play.fill', 'play.next']);
    resetPref('play.next');
    expect(await moveOldPlayer(async () => caps)).toEqual([]);
    expect(pref('play.next')).toBe('10');
  });
  it('ويندوز: مدته وشريحة شبكته من تخزينه', async () => {
    localStorage.setItem('vantara.player.autoNext', '0'); localStorage.setItem('vantara.player.netChip', '1');
    expect(await moveOldPlayer(async () => null)).toEqual(['play.net', 'play.next']);
    expect(playerSettings()).toMatchObject({ next: 0, net: true });
  });
});
