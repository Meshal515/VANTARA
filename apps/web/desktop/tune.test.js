import { beforeEach, describe, expect, it, vi } from 'vitest';
import { parseHTML } from 'linkedom';
import { createOverlayView } from './overlay.js';
import { installDesktopPlayer } from './player.js';
import { createDesktopEngine } from './engine.js';
import { pref } from '../lib/prefs.js';
import { playerTune } from '../lib/tune/player.js';

const tick = () => new Promise((r) => setTimeout(r, 0));
beforeEach(() => { const disk = new Map(); vi.stubGlobal('localStorage', { getItem: (k) => disk.get(k) ?? null, setItem: (k, v) => disk.set(k, v) }); });

/** الطبقة والمشغّل والمحرك الحقيقية معًا، وmpv وحده بديل. */
async function player({ why = 'order', together = false } = {}) {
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
  const ui = installDesktopPlayer({ g: { document, innerWidth: 1000, innerHeight: 800, addEventListener() {}, removeEventListener() {} }, bridge, engine });
  const emit = (e) => { for (const fn of events) fn({ session: 's', ...e }); };
  const done = new Promise((r) => engine.addListener('prepared', r));
  await engine.prepare({ session: 's', copies: [{ sourceId: 'addon|x', id: 'tt1' }], episode: 1 });
  await done;
  const best = await engine.best({ session: 's' });
  const start = () => engine.play({ session: 's', candidate: best.candidate, title: 'عمل', animeId: '21', section: 'anime', tune: playerTune({ section: 'anime', animeId: '21' }) });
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
