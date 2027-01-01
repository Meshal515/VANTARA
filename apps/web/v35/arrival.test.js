import { afterEach, beforeEach, expect, it, vi } from 'vitest';

// المحرك مُحاكى: الصفحة «في الحركة» حين نقول، و`afterMotion` ينتظر انتهاءها كما يفعل page-motion.js
const engine = vi.hoisted(() => ({ moving: new Set(), waiting: [] }));
vi.mock('./page-motion.js', () => ({
  motionActive: (page) => engine.moving.has(page),
  afterMotion: (page, fn) => (engine.moving.has(page) ? engine.waiting.push(fn) : fn()),
}));
import { arriving, dwell, expectArrival, settling, warmOnPress, whenArrived, whenSeen, whenStill } from './arrival.js';
import { createCinemaBits } from './cinema/bits.js';

const pageOf = (...cls) => ({ cls: new Set(cls), classList: { contains(c) { return this.set.has(c); }, set: new Set(cls) } });
let frames, idles;
const frame = () => { const now = frames.splice(0); for (const fn of now) fn(); };
const idle = () => { const now = idles.splice(0); for (const fn of now) fn(); };
beforeEach(() => {
  frames = []; idles = [];
  engine.moving.clear(); engine.waiting.length = 0;
  vi.stubGlobal('requestAnimationFrame', (fn) => frames.push(fn));
  vi.stubGlobal('requestIdleCallback', (fn) => idles.push(fn));
});
afterEach(() => vi.unstubAllGlobals());

it('صفحة ساكنة: ما يُرى يُنفَّذ فورًا', () => {
  const page = pageOf('active'), log = [];
  whenArrived(page, () => log.push('ظاهر'));
  expect(log).toEqual(['ظاهر']);
});

it('من تثبيت الصفحة إلى آخر الحركة: لا شيء يُرسم، ومنه الانتظار قبل أن تبدأ، ثم يأتي ما يُرى كله في لحظة واحدة', () => {
  const page = pageOf('page-in'), log = [];
  expect(arriving(page)).toBe(true); // لم تبدأ بعد، وهي في طريقها
  whenArrived(page, () => log.push('فصول'));
  whenArrived(page, () => log.push('قصة'));
  whenArrived(page, () => log.push('معلومات'), { calm: true });
  whenArrived(page, () => log.push('مشابهة'), { calm: true });
  frame(); frame();
  expect(log).toEqual([]);
  engine.moving.add(page); // بدأت الحركة
  frame();
  expect(log).toEqual([]);
  engine.moving.delete(page); page.classList.set.delete('page-in'); // انتهت
  engine.waiting.splice(0).forEach((fn) => fn());
  expect(log).toEqual(['فصول', 'قصة']);
  // وما لا يُرى: قطعة في كل فراغ، فلا يصطدم بأول تمرير
  idle();
  expect(log).toEqual(['فصول', 'قصة', 'معلومات']);
  idle();
  expect(log).toEqual(['فصول', 'قصة', 'معلومات', 'مشابهة']);
});

it('صفحة تُبنى الآن وستدخل بعد لحظة: ما يُطلب أثناء بنائها ينتظر وصولها', async () => {
  const page = pageOf(), log = [];
  expectArrival(page);
  whenArrived(page, () => log.push('طلب شبكة'));
  expect(log).toEqual([]);
  queueMicrotask(() => page.classList.set.add('page-in')); // كما يثبّتها showPage
  await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
  frame();
  expect(log).toEqual([]);
  page.classList.set.delete('page-in');
  frame();
  expect(log).toEqual(['طلب شبكة']);
});

it('خطأ في قطعة لا يُسقط ما بعدها', () => {
  const page = pageOf('page-in'), log = [];
  vi.stubGlobal('reportError', (e) => log.push(e.message));
  whenArrived(page, () => { throw new Error('عطل'); });
  whenArrived(page, () => log.push('بعده'));
  page.classList.set.delete('page-in');
  frame();
  expect(log).toEqual(['عطل', 'بعده']);
});

it('ما يصل قبل أن يكتمل أساس الصفحة يدخل معها، وما يصل بعده ينتظر وصولها، ومثله صورة حُمّلت في الطريق', async () => {
  const page = pageOf('page-in'), log = [];
  let open;
  expectArrival(page, new Promise((r) => { open = r; }));
  whenStill(page, () => log.push('تفاصيل قبل البوابة'));
  expect(log).toEqual(['تفاصيل قبل البوابة']);
  open();
  await Promise.resolve(); await Promise.resolve();
  expect(settling(page)).toBe(true);
  whenStill(page, () => log.push('مواسم'));
  whenSeen({ closest: () => page }, () => log.push('صورة'));
  expect(log).toHaveLength(1);
  page.classList.set.delete('page-in');
  frame();
  expect(log).toEqual(['تفاصيل قبل البوابة', 'مواسم', 'صورة']);
});

// مقطع المالك من جواله (1 يناير 2027): الدخول ثلاث خطوات: القديمة، ثم صفحة بفراغ أسود مكان البنر، ثم البنر. الصورة كانت جاهزة وتُمسك حتى تنتهي الحركة
it('بنر العمل يدخل مع صفحته متى فُكّ، ولا يُمسك حتى تنتهي حركتها؛ وبقية الصور كما كانت', async () => {
  const page = pageOf('page-in', 'active');
  engine.moving.add(page);
  vi.stubGlobal('location', { href: 'https://localhost/' });
  vi.stubGlobal('Image', class { constructor() { this.classes = new Set(); this.classList = { add: (c) => this.classes.add(c), remove: (c) => this.classes.delete(c), contains: (c) => this.classes.has(c) }; this.dataset = {}; } closest() { return page; } addEventListener() {} decode() { return Promise.resolve(); } });
  const { image } = createCinemaBits({ el: () => ({}), openWork() {}, rememberType() {}, runtimeAr() {}, types: {}, state: { details: new Map() } });
  const banner = image('https://x/wide', 'cn-img', { eager: true, hero: true }), face = image('https://x/face', 'cn-img', { eager: true });
  banner.onload(); face.onload();
  await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
  expect([banner.classes.has('loaded'), face.classes.has('loaded')]).toEqual([true, false]);
});

it('صورة العمل تُطلب والإصبع على بطاقته، وتمرير بدأ من فوقها لا يطلب شيئًا، والفأرة حين تقف عليها', async () => {
  vi.useFakeTimers();
  try {
    const asked = [], on = {}, node = { addEventListener: (type, fn) => { on[type] = fn; } };
    vi.stubGlobal('Image', class { set src(v) { asked.push(v); } decode() { return Promise.resolve(); } });
    let src = 'https://x/1';
    warmOnPress(node, async () => src);
    on.pointerdown({}); await vi.advanceTimersByTimeAsync(15); on.pointercancel({}); await vi.advanceTimersByTimeAsync(300);
    expect(asked).toEqual([]);
    on.pointerdown({}); await vi.advanceTimersByTimeAsync(40); on.pointerleave({});
    expect(asked).toEqual(['https://x/1']);
    src = 'https://x/2';
    on.pointerenter({ pointerType: 'mouse' }); await vi.advanceTimersByTimeAsync(60); on.pointerleave({}); await vi.advanceTimersByTimeAsync(300); // مرّت فوقها
    on.pointerenter({ pointerType: 'touch' }); await vi.advanceTimersByTimeAsync(300);
    expect(asked).toHaveLength(1);
    on.pointerenter({ pointerType: 'mouse' }); await vi.advanceTimersByTimeAsync(140);
    on.pointerdown({}); await vi.advanceTimersByTimeAsync(40); // طُلبت من قبل
    expect(asked).toEqual(['https://x/1', 'https://x/2']);
  } finally { vi.useRealTimers(); }
});

it('بنر يتبدّل وحده: المدة من لحظة رجوعك إليه، لا من مهلة كانت تجري وأنت في قسم آخر', async () => {
  vi.useFakeTimers();
  try {
    let here = true; const turn = vi.fn(), count = dwell(8, { seen: () => here, turn });
    count.start();
    await vi.advanceTimersByTimeAsync(7500); here = false; await vi.advanceTimersByTimeAsync(60_000); // غادر قبل أن يتبدّل بنصف ثانية
    here = true; await vi.advanceTimersByTimeAsync(6900);
    expect(turn).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1500);
    expect(turn).toHaveBeenCalledOnce();
    here = null; await vi.advanceTimersByTimeAsync(60_000); // زال البنر: لا عدّ بعده
    expect([turn.mock.calls.length, vi.getTimerCount()]).toEqual([1, 0]);
  } finally { vi.useRealTimers(); }
});

it('لا تُبنى صفوف إضافية في مهلة فراغ لا تكفي أثناء التمرير، ولا تتعطل بلا نهاية', () => {
  const page = pageOf('active'), log = [];
  whenArrived(page, () => log.push('صف'), { calm: true });
  idles.shift()({ timeRemaining: () => 1, didTimeout: false });
  expect(log).toEqual([]);
  idles.shift()({ timeRemaining: () => 12, didTimeout: false });
  expect(log).toEqual(['صف']);
  whenArrived(page, () => log.push('آخر'), { calm: true });
  // مهلته انتهت والجهاز مشغول: يُنفَّذ من أول مرة
  idles.shift()({ timeRemaining: () => 0, didTimeout: true });
  expect(log).toEqual(['صف', 'آخر']);
});
