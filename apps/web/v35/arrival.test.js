import { afterEach, beforeEach, expect, it, vi } from 'vitest';

// المحرك مُحاكى: الصفحة «في الحركة» حين نقول، و`afterMotion` ينتظر انتهاءها كما يفعل page-motion.js
const engine = vi.hoisted(() => ({ moving: new Set(), waiting: [] }));
vi.mock('./page-motion.js', () => ({
  motionActive: (page) => engine.moving.has(page),
  afterMotion: (page, fn) => (engine.moving.has(page) ? engine.waiting.push(fn) : fn()),
}));
import { arriving, expectArrival, settling, whenArrived, whenSeen, whenStill } from './arrival.js';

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
