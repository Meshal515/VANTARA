import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createFreezeLog, phoneSide } from './freeze-log.js';

let clock, tick, observe, listeners, data, hidden;
const world = () => ({
  performance: { now: () => clock }, localStorage: { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, v) },
  setInterval: (fn) => { tick = fn; return 1; }, clearInterval() {}, document: { get hidden() { return hidden; }, addEventListener: (t, fn) => { listeners[t] = fn; }, removeEventListener() {} },
  PerformanceObserver: class { constructor(fn) { observe = (e) => fn({ getEntries: () => [e] }); } observe() {} disconnect() {} },
});
beforeEach(() => { vi.useFakeTimers(); clock = 1000; tick = observe = null; listeners = {}; data = new Map(); hidden = false; });
afterEach(() => vi.useRealTimers());
const beatAfter = (ms) => { clock += ms; tick(); vi.advanceTimersByTime(100); };

it('names the function that held the app, where the user was and what they had just touched', () => {
  const log = createFreezeLog({ win: world(), where: () => 'manga/collection' }); log.start();
  listeners.pointerdown({ target: { closest: () => ({ getAttribute: () => 'رجوع' }) } });
  observe({ startTime: 1100, duration: 640, scripts: [{ duration: 600, sourceFunctionName: 'flush', sourceURL: 'https://localhost/v35/works.js?x=1', sourceCharPosition: 42 }, { duration: 10, invoker: 'TimerHandler' }] });
  expect(log.list()).toHaveLength(1);
  const text = log.text('0.0.1');
  for (const part of ['640ms', 'manga/collection', '«رجوع»', '600ms flush v35/works.js:42']) expect(text).toContain(part);
});
it('a hold with no code of ours in it is written as such: another page is using the same thread', () => {
  const log = createFreezeLog({ win: world() }); log.start();
  beatAfter(500); expect(log.list()).toEqual([]);
  beatAfter(14_500);
  expect(log.list()).toHaveLength(1);
  expect(log.list()[0].ms).toBe(14_000);
  expect(log.text()).toContain('لا كود من صفحتنا');
});
it('one hold is one line, and an app in the background is not a hold', () => {
  const log = createFreezeLog({ win: world() }); log.start();
  observe({ startTime: 1000, duration: 2500, scripts: [] }); beatAfter(3000);
  expect(log.list()).toHaveLength(1);
  hidden = true; beatAfter(60_000); expect(log.list()).toHaveLength(1);
});
it('stays after a restart, and never grows past its limit', () => {
  const log = createFreezeLog({ win: world() }); log.start();
  for (let i = 0; i < 90; i += 1) observe({ startTime: 1000 + i, duration: 200 + i, scripts: [] });
  vi.advanceTimersByTime(2000);
  const again = createFreezeLog({ win: world() });
  expect(again.list()).toHaveLength(40); expect(again.list().at(-1).ms).toBe(289);
});
it('the report names the engine and what held the Android thread, which no tool in the page can see', async () => {
  const blocks = [{ agoMs: 12_000, ms: 183, what: 'Handler', stack: ['JSONTokener.nextValue:94', 'MessageHandler.postMessage:61'] }];
  const win = { navigator: { userAgent: 'Mozilla/5.0 (Linux; Android 16; wv) Chrome/158.0.8127.125 Mobile' }, Capacitor: { Plugins: { SystemUi: { mainThreadStalls: async () => ({ blocks }) } } } };
  const text = createFreezeLog({ win: world() }).text('0.0.1', await phoneSide(win));
  for (const part of ['158.0.8127.125', 'خيط أندرويد: 1 وقفة', 'قبل 12s  183ms  JSONTokener.nextValue:94 < MessageHandler.postMessage:61']) expect(text).toContain(part);
  // التشخيص مطفأ أو Stable: التقرير كما كان
  win.Capacitor.Plugins.SystemUi.mainThreadStalls = async () => { throw new Error('DEBUG_ONLY'); };
  expect(createFreezeLog({ win: world() }).text('0.0.1', await phoneSide(win))).not.toContain('خيط أندرويد');
});

it('بعد تبديل الحساب: الوقفة تُكتب بصفحة الواجهة الحالية، والقديمة لا يبقى لها سائل', async () => {
  vi.resetModules();
  const { freezeLog } = await import('./freeze-log.js');
  const win = world(), old = vi.fn(() => 'manga/home'), next = vi.fn(() => 'anime/anime');
  const log = freezeLog({ win, storage: win.localStorage, where: old }); log.start();
  freezeLog.leave(old);
  freezeLog({ where: next }); freezeLog.leave(old); // هدم متأخر للقديمة لا يمس الجديدة
  beatAfter(4000);
  expect(log.list().at(-1).page).toBe('anime/anime');
  expect(old).not.toHaveBeenCalled();
});
