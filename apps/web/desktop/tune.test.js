import { beforeEach, describe, expect, it, vi } from 'vitest';
import { parseHTML } from 'linkedom';
import { createOverlayView } from './overlay.js';
import { installDesktopPlayer } from './player.js';
import { createDesktopEngine } from './engine.js';
import { pref, prefDefs, resetPref, setPref } from '../lib/prefs.js';
import { playerTune } from '../lib/tune/player.js';

const tick = () => new Promise((r) => setTimeout(r, 0));
beforeEach(() => { const disk = new Map(); vi.stubGlobal('localStorage', { getItem: (k) => disk.get(k) ?? null, setItem: (k, v) => disk.set(k, v) }); for (const d of prefDefs()) resetPref(d.id); });

/** الطبقة والمشغّل والمحرك الحقيقية معًا، وmpv وحده بديل. */
async function player({ why = 'order', together = false, skips = null } = {}) {
  const { document } = parseHTML('<html><body></body></html>');
  const events = [], commands = [], starts = [];
  let say, view;
  const bridge = {
    platform: 'windows', playerViewport: async () => true, playerFullscreen: async () => true, stopPlayback: async () => {}, onEvent: (fn) => { events.push(fn); return () => {}; },
    startPlayback: async (a) => { starts.push(a); return { started: true }; }, playbackCommand: async (a) => { commands.push([a.command, a.value]); },
    playerOverlay: async (m) => { if (!m.open && !m.close) view.update(m); return true; }, onOverlayCommand: (fn) => { say = fn; return () => {}; }, requestResource: async () => ({ text: '{}', status: 200 }),
  };
  const stream = { id: 'x|0', status: 'RESOLVED', type: 'torrent', infoHash: 'a'.repeat(40), fileIdx: 0, quality: 1080, headers: {}, sources: [] };
  const source = { episodes: async () => [{ number: 1, url: 'u' }], servers: async () => [{ name: 'S', url: 'u' }], streams: async () => [stream] };
  const addons = { ready: Promise.resolve(), registry: { snapshot: () => ({ release() {} }), list: () => [] }, sources: { source: () => source, def: () => ({ label: 'S' }), list: () => [] } };
  const engine = createDesktopEngine({ bridge, getRuntime: () => ({ addons, ready: Promise.resolve() }) });
  view = createOverlayView(document, (m) => say({ session: 's', ...m }));
  document.defaultView.HTMLElement.prototype.getBoundingClientRect = () => ({ x: 0, y: 0, width: 1000, height: 600 });
  const ui = installDesktopPlayer({ g: { document, innerWidth: 1000, innerHeight: 800, addEventListener() {}, removeEventListener() {} }, bridge, engine, skipLoader: async () => ({ timings: skips }) });
  const emit = (e) => { for (const fn of events) fn({ session: 's', ...e }); };
  const done = new Promise((r) => engine.addListener('prepared', r));
  await engine.prepare({ session: 's', copies: [{ sourceId: 'addon|x', id: 'tt1' }], episode: 1 });
  await done;
  const best = await engine.best({ session: 's' });
  const start = () => engine.play({ session: 's', candidate: best.candidate, title: 'عمل', animeId: '21', malId: 21, total: 3, section: 'anime', tune: playerTune({ section: 'anime', animeId: '21' }) });
  if (together) engine.playerState = async () => ({ together: true, tune: { work: 'anime:21', ask: true } });
  await start();
  emit({ type: 'playback/preparing', title: 'عمل' });
  await tick(); await tick();
  emit({ type: 'playback/ready', embedded: true });
  emit({ type: 'playback/audio', why, tracks: [{ id: 1, lang: 'rus', label: 'AniLibria', selected: true }, { id: 2, lang: 'jpn', label: 'jpn' }] });
  await tick();
  const sheet = () => view.root.querySelector('.pp-sheet');
  const press = async (text) => { [...sheet().querySelectorAll('button')].find((b) => b.textContent.includes(text)).click(); await tick(); };
  return { view, sheet, press, commands, starts, start, emit, dispose: () => ui.dispose?.() };
}

describe('اختيار اللغة من داخل مشغّل ويندوز', () => {
  it('«لهذا العمل» يحفظها له، والحلقة التالية تأخذها، والإعدادات كما هي', async () => {
    const p = await player();
    p.view.open.audio();
    expect(p.sheet().textContent).toContain('الروسية');
    await p.press('اليابانية');
    expect(p.commands).toContainEqual(['audio-select', 2]);
    await p.view.open.audio(); await p.press('الروسية');
    expect(pref('audio.anime', { work: 'anime:21' })[0]).toBe('ru');
    expect(pref('audio.anime')).toEqual(['ja', 'en']);
    await p.start();
    expect(p.starts.at(-1).tune.audio.order[0].id).toBe('ru');
    p.dispose();
  });
  it('«دائمًا» يغيّر ترتيب الإعدادات نفسه', async () => {
    const p = await player();
    p.view.open.audio(); await p.press('دائمًا'); await p.press('الروسية');
    expect(pref('audio.anime')).toEqual(['ru', 'ja', 'en']);
    p.view.open.subtitles(); await p.press('إيقاف');
    expect(pref('subs.when')).toBe('never');
    p.dispose();
  });
});

describe('اسألني قبل لغة خارج قائمتي', () => {
  it('يقف الفيديو وتظهر أصواته، والجواب يُقبل لهذا العمل ويكمل', async () => {
    const p = await player({ why: 'outside' });
    expect(p.commands).toContainEqual(['pause', true]);
    expect(p.sheet().hidden).toBe(false);
    expect(p.sheet().textContent).toContain('لا صوت من قائمتك هنا');
    expect(p.sheet().textContent).toContain('سيرفر آخر');
    await p.press('الروسية');
    expect(p.commands.at(-1)).toEqual(['pause', false]);
    expect(pref('audio.anime', { work: 'anime:21' })).toEqual(['ja', 'en', 'ru']);
    p.dispose();
  });
  it('إغلاق القائمة بلا اختيار يكمل، ولا يُسأل ثانية عن الملف نفسه', async () => {
    const p = await player({ why: 'outside' });
    p.view.closeSheet(); await tick();
    expect(p.commands.at(-1)).toEqual(['pause', false]);
    const asked = p.commands.length;
    p.emit({ type: 'playback/audio', why: 'outside', tracks: [{ id: 1, lang: 'rus', label: 'rus', selected: true }] }); await tick();
    expect(p.commands).toHaveLength(asked);
    p.dispose();
  });
  it('في غرفة مع الأصدقاء لا يوقف أحد الجميع', async () => {
    const p = await player({ why: 'outside', together: true });
    expect(p.commands).not.toContainEqual(['pause', true]);
    p.dispose();
  });
});

describe('ضبط «المشاهدة» في مشغّل ويندوز', () => {
  const at = async (p, position) => { p.emit({ type: 'playback/progress', position, duration: 1_440_000, paused: false }); await tick(); };
  const skips = { opening: { startMs: 90_000, endMs: 180_000 }, ending: { startMs: 1_300_000, endMs: 1_390_000 } };
  it('ما ضبطه يصل mpv عند البدء: شكل الترجمة والملء والسرعة، والقفزة على السهمين', async () => {
    setPref('subs.font', 'rubik'); setPref('subs.color', 'ffe45c'); setPref('play.fill', true); setPref('play.speed', '1.5'); setPref('play.skip', 30);
    const p = await player();
    expect(p.commands.find(([c]) => c === 'subtitle-style')[1]).toMatchObject({ font: 'rubik', color: 'ffe45c' });
    expect(p.commands).toEqual(expect.arrayContaining([['video-fit', 'fill'], ['speed', 1.5]]));
    await at(p, 600_000);
    const ahead = p.view.root.querySelector('[data-action="forward"]');
    expect([ahead.querySelector('text').textContent, ahead.getAttribute('aria-label')]).toEqual(['30', 'تقديم 30 ثانية']);
    ahead.click(); await tick();
    expect(p.commands).toContainEqual(['seek', 630_000]);
    p.dispose();
  });
  it('من لم يغيّر شيئًا: السرعة والملء كما كانا، بلا أمر', async () => {
    const p = await player();
    expect(p.commands.map(([c]) => c)).not.toEqual(expect.arrayContaining(['speed']));
    expect(p.commands.map(([c]) => c)).not.toEqual(expect.arrayContaining(['video-fit']));
    p.dispose();
  });
  it('يغيّر الشكل من داخل المشغّل: يظهر فورًا ويبقى في الإعدادات', async () => {
    const p = await player();
    p.view.open.subtitles(); await p.press('الضبط'); await p.press('داكنة');
    expect(p.commands.at(-1)).toEqual(['subtitle-style', expect.objectContaining({ box: 'dark' })]);
    expect(pref('subs.box')).toBe('dark');
    expect([...p.sheet().querySelectorAll('.pp-chip.is-on')].map((n) => n.textContent)).toContain('داكنة');
    p.dispose();
  });
  it('المقدمة: زر كما كانت، أو وحدها مرة، أو لا شيء. ومن رجع إليها يبقى له الزر', async () => {
    const seen = async (wish, room = false) => {
      setPref('play.intro', wish);
      const p = await player({ skips, together: room });
      await at(p, 1000); await at(p, 95_000);
      const button = () => p.view.root.querySelector('.pp-skip:not([hidden])')?.textContent ?? null, first = [button(), p.commands.filter(([c]) => c === 'seek').length];
      await at(p, 181_000); await at(p, 100_000);
      const again = [button(), p.commands.filter(([c]) => c === 'seek').length];
      p.dispose();
      return [first, again];
    };
    expect(await seen('ask')).toEqual([['تخطي المقدمة', 0], ['تخطي المقدمة', 0]]);
    expect(await seen('auto')).toEqual([[null, 1], ['تخطي المقدمة', 1]]);
    expect(await seen('off')).toEqual([[null, 0], [null, 0]]);
  });
  it('مؤقت النوم: يقف الفيديو في وقته، و«نهاية الحلقة» لا تفتح التالية', async () => {
    const p = await player(), start = Date.now();
    p.view.open.more(); await p.press('مؤقت النوم'); await p.press('بعد 30 دقيقة');
    await at(p, 1000);
    p.view.open.more(); expect(p.sheet().textContent).toContain('بقي 30 دقيقة'); p.view.closeSheet();
    vi.spyOn(Date, 'now').mockReturnValue(start + 31 * 60_000);
    await at(p, 2000);
    expect(p.commands.at(-1)).toEqual(['pause', true]);
    vi.restoreAllMocks();
    p.view.open.more(); await p.press('مؤقت النوم'); await p.press('نهاية الحلقة'); p.view.closeSheet();
    await at(p, 1_439_500);
    p.emit({ type: 'playback/ended', ended: true }); await tick();
    expect(p.view.root.querySelector('.pp-next').hidden).toBe(true);
    p.dispose();
  });
  it('الحلقة التالية: المدة من الإعدادات، وتغييرها هنا يغيّرها هناك', async () => {
    setPref('play.next', '3');
    const p = await player(); await at(p, 1000);
    p.view.open.more(); expect(p.sheet().textContent).toContain('تعمل بعد 3 ثوانٍ');
    await p.press('الحلقة التالية'); await p.press('تعمل بعد 30 ثانية'); p.view.closeSheet();
    expect(pref('play.next')).toBe('30');
    await at(p, 1_439_500);
    p.emit({ type: 'playback/ended', ended: true }); await tick();
    expect(p.view.root.querySelector('.pp-next').textContent).toContain('تبدأ خلال 30 ث');
    p.dispose();
  });
});
