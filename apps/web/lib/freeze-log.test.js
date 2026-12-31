import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createFreezeLog } from './freeze-log.js';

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
