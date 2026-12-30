import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LIMITS, createMoments } from './moments.js';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

const moment = (id, at = 1, extra = {}) => ({ id, at, kind: 'clip', ref: 'anime:21', section: 'anime', workId: '21', title: 'عمل', episode: 5, season: null, startMs: 60_000, endMs: 78_000, label: 'الحلقة 5 · 1:00–1:18', ...extra });
const route = { id: 'r1', code: 'LCL', state: 'READY' };

/** محرك بديل: كل نداء يُسجَّل، والأحداث تُطلق باليد. التجهيز نفسه حالة الورقة كما يصفها playEpisode. */
function rig({ network = { online: true, kind: 'unmetered' }, inline = true, sources = 1, visible = true, cellular = false } = {}) {
  const calls = [], preps = [], opened = [];
  const world = { network, visible, playing: false, cellular, removed: new Set(), sources };
  let onMoment = null, onTap = null;
  const box = createMoments({
    engine: {
      available: () => true, inline: () => inline, on: (n, f) => { if (n === 'moment') onMoment = f; else onTap = f; return () => {}; },
      pick: vi.fn(async (_s, id) => `candidate-${id}`), best: vi.fn(async () => ({ candidate: 'candidate-best', code: 'BST' })),
      moment: vi.fn(async (name, args) => { calls.push([name, args]); return true; }),
    },
    prepare: (m, onUpdate) => { const p = { m, update: onUpdate, stopped: 0, launch: vi.fn(async () => {}) }; preps.push(p); return () => { p.stopped++; }; },
    openWork: (m) => opened.push(m.id), sources: async () => world.sources,
    network: () => world.network, playing: () => world.playing, visible: () => world.visible, cellular: () => world.cellular, removed: (ref) => world.removed.has(ref),
  });
  const tick = (ms = LIMITS.settleMs + 1) => vi.advanceTimersByTimeAsync(ms);
  const names = () => calls.map(([n]) => n);
  const found = async (p, extra = {}) => { p.update({ sheet: { session: 's1', done: true, routes: [route], ...extra }, top: route, prefer: 'LCL', launch: p.launch }); await tick(1); };
  const emit = (state, extra = {}) => onMoment({ id: preps.at(-1).m.id, state, position: 60_000, ...extra });
  const ready = async (id = 'a', at = 1) => { box.offer(moment(id, at), { seen: true }); await tick(); await found(preps.at(-1)); emit('ready'); };
  const press = (action) => onTap({ id: preps.at(-1).m.id, action });
  return { press, box, world, calls, preps, opened, tick, names, found, emit, ready, phase: (id) => box.get(id).phase };
}

describe('التجهّز قبل الضغط', () => {
  it('رسالة ظهرت: تُجهَّز بلا ضغطة، والمدى وحده يُطلب', async () => {
    const r = rig();
    r.box.offer(moment('a'), { seen: true });
    expect(r.preps).toHaveLength(0); // تمرير سريع لا يبدأ شيئًا
    await r.tick();
    expect(r.phase('a')).toBe('finding');
    await r.found(r.preps[0]);
    expect(r.calls).toEqual([['Load', expect.objectContaining({ id: 'a', session: 's1', candidate: 'candidate-r1', start: 60_000, end: 78_000, auto: true })]]);
    r.emit('ready');
    expect(r.phase('a')).toBe('ready');
    expect(r.names()).toEqual(['Load']); // لا يعمل وحده
  });

  it('واحدة في الوقت نفسه، والظاهرة قبل الأحدث', async () => {
    const r = rig();
    r.box.offer(moment('newest', 9));
    r.box.offer(moment('shown', 2), { seen: true });
    r.box.offer(moment('shown-later', 3), { seen: true });
    await r.tick();
    expect(r.preps.map((p) => p.m.id)).toEqual(['shown-later']);
    await r.tick(5_000);
    expect(r.preps).toHaveLength(1);
  });

  it('يقف مع أي تشغيل ويُغلق جلسته، ولا يبدأ غيره حتى ينتهي', async () => {
    const r = rig();
    await r.ready();
    r.world.playing = true;
    r.box.rest();
    expect(r.names()).toEqual(['Load', 'Stop']);
    expect(r.preps[0].stopped).toBe(1);
    expect(r.phase('a')).toBe('idle');
    r.box.offer(moment('b', 5), { seen: true });
    await r.tick(5_000);
    expect(r.preps).toHaveLength(1);
    r.world.playing = false;
    r.box.resume();
    await r.tick();
    expect(r.preps.map((p) => p.m.id)).toEqual(['a', 'b']);
  });

  it('بيانات الجوال: لا يبدأ وحده ويقول السبب، والضغطة تبدأ مباشرة', async () => {
    const r = rig({ network: { online: true, kind: 'metered' } });
    r.box.offer(moment('a'), { seen: true });
    await r.tick();
    expect(r.preps).toHaveLength(0);
    expect(r.box.get('a')).toMatchObject({ phase: 'idle', why: 'metered' });
    r.box.tap(moment('a'));
    expect(r.preps).toHaveLength(1);
    const allowed = rig({ network: { online: true, kind: 'metered' }, cellular: true });
    allowed.box.offer(moment('a'), { seen: true });
    await allowed.tick();
    expect(allowed.preps).toHaveLength(1);
  });

  it('لا يعمل والتطبيق في الخلفية، ولا بلا شبكة، ويعود حين ترجع', async () => {
    const r = rig({ visible: false });
    r.box.offer(moment('a'), { seen: true });
    await r.tick(60_000);
    expect(r.preps).toHaveLength(0);
    r.world.visible = true;
    r.world.network = { online: false };
    r.box.resume();
    await r.tick();
    expect(r.box.get('a').why).toBe('offline');
    r.world.network = { online: true, kind: 'unmetered' };
    r.box.resume();
    await r.tick();
    expect(r.phase('a')).toBe('finding');
  });

  it('ما جهز ولم يُشغَّل يُحرَّر بعد مهلته', async () => {
    const r = rig();
    await r.ready();
    await r.tick(LIMITS.holdMs + 1);
    expect(r.names()).toEqual(['Load', 'Stop']);
    expect(r.phase('a')).toBe('idle');
  });

  it('بحث لا ينتهي له مهلة، وثلاث محاولات وحدها في الجلسة', async () => {
    const r = rig();
    for (const [i, id] of ['a', 'b', 'c', 'd', 'e'].entries()) r.box.offer(moment(id, 10 - i), { seen: true });
    for (let i = 0; i < 6; i++) await r.tick(LIMITS.findMs + LIMITS.settleMs + 10);
    expect(r.preps.map((p) => p.m.id)).toEqual(['a', 'b', 'c']);
    expect(r.preps.every((p) => p.stopped === 1)).toBe(true);
    expect(r.phase('a')).toBe('missing');
  });

  it('جسر وصل بعد إنشاء الآلة: أحداثه تُسمع (كانت البطاقة تتجهز بلا نهاية ثم تفشل)', async () => {
    let bridge = null, heard = null;
    const phases = [];
    const box = createMoments({
      engine: { available: () => Boolean(bridge), inline: () => Boolean(bridge), pick: async () => 'c', best: async () => null, moment: async () => true, on: (n, f) => { if (bridge && n === 'moment') heard = f; return () => {}; } },
      prepare: (_m, onUpdate) => { queueMicrotask(() => onUpdate({ sheet: { session: 's', done: true, routes: [route] }, top: route, launch: async () => {} })); return () => {}; },
      openWork() {}, sources: async () => 1, network: () => ({ online: true, kind: 'unmetered' }), playing: () => false, visible: () => true, cellular: () => false, removed: () => false,
    });
    box.subscribe((_id, s) => phases.push(s.phase));
    bridge = {};
    box.offer(moment('a'), { seen: true });
    await vi.advanceTimersByTimeAsync(LIMITS.settleMs + 1);
    heard?.({ id: 'a', state: 'ready', position: 60_000 });
    expect(phases.at(-1)).toBe('ready');
  });

  it('ما خرج من الشاشة قبل دوره لا يُجهَّز', async () => {
    const r = rig();
    r.box.offer(moment('a'), { seen: true });
    r.box.withdraw('a');
    await r.tick(5_000);
    expect(r.preps).toHaveLength(0);
  });
});

describe('الضغطة', () => {
  it('جاهز: يعمل في مكانه فورًا، وضغطة ثانية تكبّره من موضعه نفسه', async () => {
    const r = rig();
    await r.ready();
    r.box.tap(moment('a'));
    expect(r.names()).toEqual(['Load', 'Play']);
    r.emit('playing', { position: 64_500 });
    r.box.tap(moment('a'));
    await r.tick(1);
    expect(r.preps[0].launch).toHaveBeenCalledExactlyOnceWith('candidate-r1', 'LCL', { moment: { position: 64_500, fromMoment: 'a' } });
    expect(r.names()).toEqual(['Load', 'Play']); // المشغّل يتسلّم الطبقة نفسها: لا إيقاف
  });

  it('ويندوز: الضغطة على نافذة الفيديو نفسها تكبّره، وEsc يوقفه، ولا أثر لها قبل أن يعمل', async () => {
    const r = rig();
    await r.ready();
    r.press('grow');
    expect(r.preps[0].launch).not.toHaveBeenCalled();
    r.box.tap(moment('a'));
    r.emit('playing', { position: 61_000 });
    r.press('pause');
    expect(r.names().at(-1)).toBe('Pause');
    r.press('grow');
    await r.tick(1);
    expect(r.preps[0].launch).toHaveBeenCalledTimes(1);
  });

  it('وهو يتجهز: يبدأ وحده أول ما يجهز', async () => {
    const r = rig();
    r.box.offer(moment('a'), { seen: true });
    await r.tick();
    r.box.tap(moment('a'));
    expect(r.box.get('a').waiting).toBe(true);
    await r.found(r.preps[0]);
    r.emit('ready');
    expect(r.names()).toEqual(['Load', 'Play']);
    expect(r.preps).toHaveLength(1); // لا تجهيز ثانيًا
  });

  it('لحظة غيرها: الأولى تُغلق قبل أن تبدأ الثانية', async () => {
    const r = rig();
    await r.ready('a');
    r.box.tap(moment('b', 4));
    expect(r.names()).toEqual(['Load', 'Stop']);
    expect(r.preps.map((p) => p.m.id)).toEqual(['a', 'b']);
  });

  it('بلا اقتراح من الورقة (رابط لم يُفحص: ويندوز) يختار بترتيب المحرك نفسه', async () => {
    const r = rig();
    r.box.tap(moment('a'));
    r.preps[0].update({ sheet: { session: 's1', done: true, routes: [route] }, top: null, prefer: null, launch: r.preps[0].launch });
    await r.tick(1);
    expect(r.calls[0]).toEqual(['Load', expect.objectContaining({ candidate: 'candidate-best' })]);
  });

  it('انتهى المقطع: إعادة من أوله، أو الحلقة كاملة بلا نهاية مقطع', async () => {
    const r = rig();
    await r.ready();
    r.box.tap(moment('a'));
    r.emit('ended', { position: 78_000 });
    r.box.again(moment('a'));
    expect(r.calls.at(-1)).toEqual(['Play', { id: 'a', from: 60_000 }]);
    r.emit('ended', { position: 78_000 });
    await r.box.grow(moment('a'), { on: true });
    expect(r.preps[0].launch).toHaveBeenCalledWith('candidate-r1', 'LCL', { moment: { position: 78_000, fromMoment: 'a', clipStart: -1, clipEnd: -1 } });
  });

  it('فريم: الضغطة تفتحه في المشغّل عند إطاره، بلا نهاية مقطع', async () => {
    const r = rig();
    const f = moment('a', 1, { kind: 'frame', endMs: 60_000 });
    r.box.offer(f, { seen: true });
    await r.tick();
    await r.found(r.preps[0]);
    expect(r.calls[0][1]).toMatchObject({ start: 60_000, end: 60_000, frame: true });
    r.emit('ready');
    r.box.tap(f);
    await r.tick(1);
    expect(r.preps[0].launch).toHaveBeenCalledWith('candidate-r1', 'LCL', { moment: { position: 60_000, fromMoment: 'a', clipStart: -1, clipEnd: -1 } });
  });

  it('إصدار بلا المشغّل الصغير: الطريق القديم كما هو', async () => {
    const r = rig({ inline: false });
    r.box.offer(moment('a'), { seen: true });
    await r.tick(5_000);
    expect(r.preps).toHaveLength(0);
    r.box.tap(moment('a'));
    expect(r.opened).toEqual(['a']);
  });
});

describe('حين لا يعمل', () => {
  it('ما عنده مصدر أصلًا يُقال غير «مصادرك ما فيها هذه الحلقة»', async () => {
    const none = rig({ sources: 0 });
    none.box.tap(moment('a'));
    none.preps[0].update({ sheet: { session: null, done: true, routes: [], work: false }, top: null, launch: null });
    await none.tick(1);
    expect(none.phase('a')).toBe('nosource');
    const some = rig({ sources: 3 });
    some.box.tap(moment('a'));
    some.preps[0].update({ sheet: { session: null, done: true, routes: [], work: false }, top: null, launch: null });
    await some.tick(1);
    expect(some.phase('a')).toBe('missing');
  });

  it('فشل التشغيل يُقال، ويُغلق ما بدأ، والمحاولة ثانية ممكنة', async () => {
    const r = rig();
    await r.ready();
    r.emit('failed');
    expect(r.phase('a')).toBe('failed');
    expect(r.names()).toEqual(['Load', 'Stop']);
    r.box.tap(moment('a'));
    expect(r.preps).toHaveLength(2);
  });

  it('عمل حذفه المالك لا يُبحث عنه ولا يُفتح', async () => {
    const r = rig();
    r.world.removed.add('anime:21');
    r.box.offer(moment('a'), { seen: true });
    await r.tick(5_000);
    r.box.tap(moment('a'));
    expect(r.preps).toHaveLength(0);
    expect(r.opened).toHaveLength(0);
    expect(r.phase('a')).toBe('gone');
  });

  it('حدث متأخر من لحظة أُغلقت لا يغيّر التي بعدها', async () => {
    const r = rig();
    await r.ready('a');
    r.box.tap(moment('b', 4));
    r.preps[0].update({ sheet: { session: 'old', done: true, routes: [route] }, top: route, launch: null });
    await r.tick(1);
    expect(r.names()).toEqual(['Load', 'Stop']);
    expect(r.phase('b')).toBe('finding');
  });
});
