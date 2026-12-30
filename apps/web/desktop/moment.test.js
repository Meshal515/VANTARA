import { describe, expect, it, vi } from 'vitest';
import { parseHTML } from 'linkedom';
import { createDesktopEngine } from './engine.js';
import { installDesktopPlayer } from './player.js';
import { createOverlayView } from './overlay.js';
import { easeAt, studioLayout } from './overlay-moment.js';

function desk({ streams = null } = {}) {
  let event;
  const calls = [];
  const log = (name) => vi.fn(async (args) => { calls.push([name, args]); return name === 'startPlayback' ? { started: true } : name === 'momentStill' ? { available: true, src: 'data:image/jpeg;base64,AA' } : true; });
  const bridge = { platform: 'windows', requestResource: async () => ({ text: '{}', status: 200 }), startPlayback: log('startPlayback'), stopPlayback: log('stopPlayback'), playbackCommand: log('playbackCommand'), playerViewport: log('playerViewport'), momentStill: log('momentStill'), onEvent: (f) => { event = f; return () => {}; } };
  const stream = { id: 'd', status: 'RESOLVED', type: 'mp4', url: 'https://media.example.com/a.mp4', quality: 1080, headers: {} };
  const source = { episodes: async () => [{ number: 5, name: 'Episode 5', url: '/5' }], servers: async () => [{ name: 'Local', url: '/5' }], streams: async () => streams ?? [stream] };
  const addons = { ready: Promise.resolve(), registry: { snapshot: () => ({ release() {} }), list: () => [] }, sources: { source: () => source, def: () => ({ label: 'Local' }), list: () => [] } };
  const engine = createDesktopEngine({ bridge, getRuntime: () => ({ addons, ready: Promise.resolve() }) });
  const moments = [], playback = [], grown = [];
  engine.addListener('moment', (e) => moments.push(e));
  engine.addListener('playback', (e) => playback.push(e));
  engine.addListener('momentGrow', (e) => grown.push(e));
  const load = async (args = {}) => {
    const done = new Promise((r) => engine.addListener('prepared', r));
    await engine.prepare({ session: 's', copies: [{ sourceId: 'fixture', url: '/x' }], episode: 5 });
    await done;
    const best = await engine.best({ session: 's' });
    await engine.momentLoad({ id: 'm1', session: 's', candidate: best.candidate, start: 60_000, end: 78_000, ...args });
    return best.candidate;
  };
  const commands = () => calls.filter(([n]) => n === 'playbackCommand').map(([, a]) => [a.command, a.value]);
  return { engine, bridge, calls, commands, moments, playback, grown, load, emit: (e) => event({ session: 's', ...e }) };
}

describe('ويندوز: اللحظة في مكان بطاقتها', () => {
  it('تبدأ موقوفة عند أول المقطع، وبنهايته، فلا يُنزَّل إلا المدى', async () => {
    const d = desk();
    await d.load();
    expect(d.calls[0]).toEqual(['startPlayback', expect.objectContaining({ session: 's', position: 60_000, pause: true, clipEnd: 78_000 })]);
    d.emit({ type: 'playback/ready' });
    expect(d.moments.at(-1)).toMatchObject({ id: 'm1', state: 'ready', buffered: 1 });
    await vi.waitFor(() => expect(d.moments.at(-1).still).toMatch(/^data:image/));
  });

  it('لا تُسجَّل مشاهدة ولا تقدم وهي بطاقة', async () => {
    const d = desk();
    await d.load();
    d.emit({ type: 'playback/ready' });
    await d.engine.momentPlay({ id: 'm1' });
    d.emit({ type: 'playback/progress', position: 66_000, duration: 1_440_000 });
    expect(d.moments.at(-1)).toMatchObject({ state: 'playing', position: 66_000 });
    await d.engine.momentStop({ id: 'm1' });
    await d.engine.closeSession({ session: 's' });
    expect(d.playback).toEqual([]);
  });

  it('تقف عند آخر المقطع بحدث واحد، والإعادة من أوله', async () => {
    const d = desk();
    await d.load();
    d.emit({ type: 'playback/ready' });
    await d.engine.momentPlay({ id: 'm1' });
    d.emit({ type: 'playback/ended', ended: true });
    expect(d.moments.filter((m) => m.state === 'ended' && !m.still)).toHaveLength(1);
    await d.engine.momentPlay({ id: 'm1', from: 60_000 });
    expect(d.commands().slice(-2)).toEqual([['seek', 60_000], ['pause', false]]);
  });

  it('تكبر بالعملية نفسها: لا تشغيل ثانٍ، ونهاية المقطع باقية، والمشاهدة تُسجَّل بعدها', async () => {
    const d = desk();
    const candidate = await d.load();
    d.emit({ type: 'playback/ready' });
    d.engine.momentPlace({ id: 'm1', x: 10, y: 20, width: 320, height: 180, hidden: false });
    d.emit({ type: 'playback/progress', position: 64_000, duration: 1_440_000 });
    await d.engine.play({ session: 's', candidate, animeId: '21', episode: 5, fromMoment: 'm1', clipStart: 60_000, clipEnd: 78_000 });
    expect(d.calls.filter(([n]) => n === 'startPlayback')).toHaveLength(1);
    expect(d.grown).toEqual([expect.objectContaining({ session: 's', position: 64_000, duration: 1_440_000, rect: expect.objectContaining({ x: 10, width: 320 }) })]);
    expect(d.commands()).toContainEqual(['moment', { end: 78_000, full: true }]);
    expect((await d.engine.playerState({ session: 's' })).clip).toEqual({ start: 60_000, end: 78_000 });
    d.emit({ type: 'playback/progress', position: 65_000, duration: 1_440_000 });
    expect(d.playback.at(-1)).toMatchObject({ position: 65_000, animeId: '21' });
    await d.engine.endClip({ session: 's' });
    expect(d.commands().slice(-2)).toEqual([['moment', { end: null, full: true }], ['pause', false]]);
    expect((await d.engine.playerState({ session: 's' })).clip).toBeNull();
  });

  it('«شاهد اللقطة» بالطريق القديم يقف عند نهايتها كذلك (لم يكن يقف على ويندوز)', async () => {
    const d = desk();
    const done = new Promise((r) => d.engine.addListener('prepared', r));
    await d.engine.prepare({ session: 's', copies: [{ sourceId: 'fixture', url: '/x' }], episode: 5 });
    await done;
    const best = await d.engine.best({ session: 's' });
    await d.engine.play({ session: 's', candidate: best.candidate, animeId: '21', episode: 5, position: 60_000, clipStart: 60_000, clipEnd: 78_000 });
    d.emit({ type: 'playback/ready' });
    expect(d.commands()).toContainEqual(['moment', { end: 78_000 }]);
  });

  it('مشهد مقصوص الطرف لا تغطيه نافذة أصلية لا تُقص: تبقى صورته', async () => {
    const d = desk();
    await d.load();
    d.engine.momentPlace({ id: 'm1', x: 0, y: -40, width: 320, height: 180, clipTop: 40, hidden: false });
    expect(d.calls.at(-1)).toEqual(['playerViewport', expect.objectContaining({ hidden: true })]);
  });

  it('الإرسال من المشغّل: لمن اختير وحده، وبأرقام سليمة', async () => {
    const d = desk();
    const candidate = await d.load();
    d.emit({ type: 'playback/ready' });
    await d.engine.play({ session: 's', candidate, animeId: '21', title: 'عمل', episode: 5, total: 24, fromMoment: 'm1', usageUserId: 'me', friends: [{ userId: 'u2', displayName: 'نواف', avatar: 'https://x/a.jpg' }, { userId: 'server', displayName: 'المجلس', kind: 'group' }] });
    const info = await d.engine.playerState({ session: 's' });
    expect(info.canMoment).toBe(true);
    expect(info.friends[1]).toEqual({ userId: 'server', displayName: 'المجلس', kind: 'group' });
    d.engine.queueMoment({ session: 's', kind: 'clip', startMs: 60_000.4, endMs: 78_000, stars: 9, note: ' كلمة ', toIds: ['u2', 'غريب'] });
    expect((await d.engine.outbox({ userId: 'me' })).items).toEqual([expect.objectContaining({ type: 'moment', kind: 'clip', section: 'anime', animeId: '21', episode: 5, startMs: 60_000, endMs: 78_000, stars: 5, note: 'كلمة', toIds: ['u2'], conv: null, userId: 'me' })]);
    expect(() => d.engine.queueMoment({ session: 's', kind: 'clip', startMs: 0, endMs: 5_000, toIds: ['غريب'] })).toThrow('اختر لمن');
    expect(() => d.engine.queueMoment({ session: 's', kind: 'video', startMs: 0, endMs: 5_000, toIds: ['u2'] })).toThrow();
  });
});

describe('ويندوز: لوحة المشغّل', () => {
  function panel() {
    const { document } = parseHTML('<html><body></body></html>');
    const events = [], listeners = new Map(), commands = [];
    let over;
    const bridge = { playerViewport: vi.fn(async () => true), playerFullscreen: vi.fn(async () => true), playbackCommand: vi.fn(async (a) => commands.push([a.command, a.value])), stopPlayback: vi.fn(async () => {}), previewFrame: vi.fn(async ({ positionMs }) => ({ available: true, positionMs, src: 'data:image/jpeg;base64,AA' })), playerOverlay: vi.fn(async () => true), onOverlayCommand: (f) => { over = f; return () => {}; }, onEvent: (f) => { events.push(f); return () => {}; } };
    const live = new Set(['card']);
    const engine = { isMoment: ({ session }) => live.has(session), addListener: (n, f) => { listeners.set(n, f); return { remove() {} }; }, playerState: async () => ({ title: 'عمل', canMoment: true, episode: 5, total: 24, friends: [{ userId: 'u2', displayName: 'نواف' }], clip: null, sources: [] }), queueMoment: vi.fn(() => true), closeSession: vi.fn(async () => {}) };
    document.defaultView.HTMLElement.prototype.getBoundingClientRect = function () { return { x: 0, y: 0, left: 0, top: 0, width: 1280, height: 720 }; };
    const g = { document, innerWidth: 1280, innerHeight: 720, addEventListener: vi.fn(), removeEventListener: vi.fn(), requestAnimationFrame: (f) => setTimeout(f, 0) };
    installDesktopPlayer({ g, bridge, engine });
    return { document, bridge, engine, commands, live, event: (e) => events.forEach((f) => f(e)), fire: (n, e) => listeners.get(n)?.(e), over: (name, value) => over({ session: 's', name, value }) };
  }

  it('بطاقة تعمل لا تفتح لوحة المشغّل، وحين تكبر تُفتح جاهزة بلا «يجهز الفيديو»', async () => {
    const p = panel();
    p.event({ type: 'playback/preparing', session: 'card' });
    p.event({ type: 'playback/ready', session: 'card' });
    expect(p.document.querySelector('.desktop-player')).toBeNull();
    p.live.delete('card');
    p.fire('momentGrow', { session: 'card', title: 'عمل', position: 64_000, duration: 1_440_000, rect: null });
    expect(p.document.querySelector('.desktop-player')).toBeTruthy();
    expect(p.document.querySelector('.desktop-player-placeholder')).toBeNull();
    expect(p.bridge.playerOverlay).toHaveBeenCalledWith({ open: true, session: 'card' });
  });

  it('أوامر «اللحظة» لا تعمل قبل فتحها، والإغلاق يعيد الموضع والحال كما كانا', async () => {
    const p = panel();
    p.event({ type: 'playback/preparing', session: 's' });
    await Promise.resolve();
    p.event({ type: 'playback/ready', session: 's' });
    p.event({ type: 'playback/state', session: 's', position: 90_000, duration: 1_440_000, paused: false });
    await new Promise((r) => setTimeout(r, 0));
    p.over('moment-loop', { start: 1, end: 2 });
    expect(p.commands).toEqual([]);
    p.over('moment-open');
    p.over('moment-loop', { start: 81_000, end: 93_000 });
    p.over('moment-frame', { left: .1, top: .1, right: .3, bottom: .3 });
    p.over('moment-close');
    expect(p.commands).toEqual([['loop', { start: 81_000, end: 93_000 }], ['seek', 81_000], ['pause', false], ['video-frame', { left: .1, top: .1, right: .3, bottom: .3 }], ['loop', null], ['seek', 90_000], ['pause', false]]);
    p.over('moment-send', { kind: 'clip', startMs: 1, endMs: 9_000, toIds: ['u2'] });
    await new Promise((r) => setTimeout(r, 0));
    expect(p.engine.queueMoment).toHaveBeenCalledWith({ session: 's', kind: 'clip', startMs: 1, endMs: 9_000, toIds: ['u2'] });
  });
});

describe('ويندوز: «اللحظة» داخل المشغّل', () => {
  const friends = [{ userId: 'server', displayName: 'المجلس', kind: 'group' }, { userId: 'u2', displayName: 'نواف' }, { userId: 'u3', displayName: 'ريم' }];
  function studio(extra = {}) {
    vi.useFakeTimers();
    const { document } = parseHTML('<html><body></body></html>');
    const sent = [];
    const view = createOverlayView(document, (m) => sent.push(m), { timers: globalThis });
    view.update({ ready: true, position: 600_000, duration: 1_440_000, episode: 5, total: 24, title: 'عمل', canMoment: true, friends, ...extra });
    const open = () => view.root.querySelector('[data-action="moment"]').click();
    const people = () => [...view.root.querySelectorAll('.pm-person')];
    return { document, view, sent, open, people, last: (name) => sent.filter((m) => m.name === name).at(-1), done: () => vi.useRealTimers() };
  }

  it('الزر يظهر لمن يقدر يرسل وحده', () => {
    const s = studio({ canMoment: false });
    expect(s.view.root.querySelector('[data-action="moment"]').hidden).toBe(true);
    s.view.update({ canMoment: true });
    expect(s.view.root.querySelector('[data-action="moment"]').hidden).toBe(false);
    s.done();
  });

  it('يفتح على ما حدث للتو والفيديو يدور فيه، ولا يُرسل شيء بلا وجهة', () => {
    const s = studio();
    s.open();
    expect(s.last('moment-loop').value).toEqual({ start: 591_000, end: 603_000 });
    expect(s.view.root.querySelector('.pm-send').disabled).toBe(true);
    s.view.root.querySelector('.pm-send').click();
    expect(s.last('moment-send')).toBeUndefined();
    s.done();
  });

  it('أشخاص معًا، أو مجموعة وحدها: لا يختلطان، والزر يقول لمن', () => {
    const s = studio();
    s.open();
    const [group, nawaf, reem] = s.people();
    nawaf.click(); reem.click();
    expect(s.view.root.querySelector('.pm-send').textContent).toBe('رشّحه لنواف وريم');
    group.click();
    expect(s.view.root.querySelector('.pm-send').textContent).toBe('رشّحه في المجلس');
    expect(s.people().map((n) => n.classList.contains('is-on'))).toEqual([true, false, false]);
    nawaf.click();
    expect(s.people().map((n) => n.classList.contains('is-on'))).toEqual([false, true, false]);
    s.done();
  });

  it('المقطع بنجومه وكلمته يُرسل مرة واحدة، ثم يعود الفيديو', () => {
    const s = studio();
    s.open();
    s.view.root.querySelectorAll('.mo-rate-star')[3].click();
    s.view.root.querySelector('.pm-note').value = '  شف هذا  ';
    s.people()[1].click();
    const go = s.view.root.querySelector('.pm-send');
    go.click(); go.click();
    expect(s.sent.filter((m) => m.name === 'moment-send')).toEqual([{ name: 'moment-send', value: { kind: 'clip', startMs: 591_000, endMs: 603_000, stars: 4, note: 'شف هذا', toIds: ['u2'], conv: null } }]);
    vi.advanceTimersByTime(3_000);
    expect(s.last('moment-close')).toBeTruthy();
    s.done();
  });

  it('فريم: إطار واحد موقوف، والحلقة كلها: بلا زمن', () => {
    const s = studio();
    s.open();
    const tabs = [...s.view.root.querySelectorAll('.pm-tab')];
    tabs[1].click();
    expect(s.last('moment-still').value).toBe(600_000);
    s.people()[0].click();
    s.view.root.querySelector('.pm-send').click();
    expect(s.last('moment-send').value).toMatchObject({ kind: 'frame', startMs: 600_000, endMs: 600_000, conv: 'server', toIds: [] });
    s.done();
  });

  it('صور الشريط واحدة في الطريق دائمًا، والتي لا تصل لا توقف الباقي', () => {
    const s = studio();
    s.open();
    const asked = () => s.sent.filter((m) => m.name === 'moment-thumb').map((m) => m.value);
    expect(asked()).toHaveLength(1);
    s.view.update({ thumb: { ms: asked()[0], src: 'data:image/jpeg;base64,AA' } });
    expect(asked()).toHaveLength(2);
    expect(s.view.root.querySelectorAll('.pm-thumb img')).toHaveLength(1);
    vi.advanceTimersByTime(7_001);
    expect(asked()).toHaveLength(3);
    expect(new Set(asked()).size).toBe(3);
    s.done();
  });

  it('Escape يرجعك إلى الفيديو، وتبديل المصدر يغلقها بلا أمر لجلسة انتهت', () => {
    const s = studio();
    s.open();
    const e = new s.document.defaultView.Event('keydown'); e.key = 'Escape'; e.preventDefault = () => {};
    s.document.dispatchEvent(e);
    expect(s.last('moment-close')).toBeTruthy();
    const t = studio({ loadEpoch: 1 });
    t.open();
    t.view.update({ loadEpoch: 2 });
    expect(t.view.root.querySelector('.pm')).toBeNull();
    expect(t.last('moment-close')).toBeUndefined();
    s.done();
  });

  it('انتهى المقطع: «أكمل الحلقة» و«أعد المقطع»، ولا عدّ للحلقة التالية', () => {
    const s = studio({ clip: { start: 600_000, end: 618_000 } });
    s.view.update({ ended: true, position: 618_000, paused: true });
    const card = s.view.root.querySelector('.pp-clipend');
    expect(card.hidden).toBe(false);
    expect([...card.children].map((b) => b.textContent)).toEqual(['أكمل الحلقة', 'أعد المقطع']);
    card.children[1].click();
    expect(s.sent.at(-1)).toEqual({ name: 'clip-again' });
    s.done();
  });

  it('الإطار داخل النافذة ولا يتداخل مع اللوحة ولا الشريط، من نافذة صغيرة إلى شاشة عريضة', () => {
    for (const [w, h] of [[960, 600], [1100, 680], [1440, 900], [1920, 1080], [2560, 1440], [3440, 1440]]) {
      const l = studioLayout(w, h);
      expect(l.frame.x).toBeGreaterThanOrEqual(l.pad - 1);
      expect(l.frame.x + l.frame.width).toBeLessThanOrEqual(w - l.pad - l.panel - 39);
      expect(l.frame.y).toBeGreaterThanOrEqual(l.head - 1);
      expect(l.frame.y + l.frame.height).toBeLessThanOrEqual(l.stripTop - l.time);
      expect(l.margins.left + l.margins.right).toBeLessThanOrEqual(0.95);
      expect(l.margins.top + l.margins.bottom).toBeLessThanOrEqual(0.95);
      expect(l.frame.width / l.frame.height).toBeCloseTo(16 / 9, 5);
    }
  });

  it('منحنى الهوامش يبدأ من الشاشة وينتهي على الإطار بلا رجوع', () => {
    const v = Array.from({ length: 21 }, (_, i) => easeAt(i / 20));
    expect(v[0]).toBe(0);
    expect(v[20]).toBe(1);
    expect(v.every((x, i) => i === 0 || x >= v[i - 1])).toBe(true);
  });
});
