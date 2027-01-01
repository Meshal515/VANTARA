import { afterEach, expect, it, vi } from 'vitest';
import { createSectionSwitcher } from './section-switcher.js';

afterEach(() => vi.unstubAllGlobals());

/** صف فيه صور كسولة، ويُعدّ كم مرة سُئل ما بداخله عن مكانه: سؤال صف نائم يوقظه ويحسب تخطيطه كله. */
function row(top, asked) {
  const rect = { top, bottom: top + 200, left: 0, right: 390, width: 390, height: 200 };
  const img = { complete: false, loading: 'lazy', children: [], getBoundingClientRect: () => { asked.push(top); return rect; } };
  img.parentElement = img;
  const r = { children: [], getBoundingClientRect: () => rect, matches: () => false, querySelectorAll: () => [img], contains: (n) => n === img, img };
  return r;
}

it('تجهيز القسم المجاور يسأل صفوف شاشته الأولى وحدها، ولا يوقظ صفًّا بعيدًا', () => {
  vi.stubGlobal('innerWidth', 390); vi.stubGlobal('innerHeight', 800);
  const asked = [], rows = Array.from({ length: 15 }, (_, i) => row(i * 260, asked)), go = vi.fn();
  const view = { children: rows, getBoundingClientRect: () => ({ top: 0, bottom: 4000, left: 0, right: 390, height: 4000 }) };
  const nearWaiters = new Map([[rows[1].img, go], [rows[12].img, go]]);
  createSectionSwitcher({ nearWaiters, listen() {} }).warmFirstScreen(view);
  expect(rows.map((r) => r.img.loading)).toEqual([...Array(4).fill('eager'), ...Array(11).fill('lazy')]);
  expect(Math.max(...asked)).toBeLessThan(800);
  expect([go.mock.calls.length, nearWaiters.size]).toEqual([1, 1]);
});

it('والإصبع يمرر لا يُجهَّز شيء: ينتظر حتى يهدأ', () => {
  vi.useFakeTimers();
  let scrolled = null, now = 1000;
  vi.stubGlobal('performance', { now: () => now });
  vi.stubGlobal('requestIdleCallback', (fn) => setTimeout(fn, 1));
  const fn = vi.fn(), { quiet } = createSectionSwitcher({ listen: (_, type, on) => { if (type === 'scroll') scrolled = on; } });
  scrolled();
  quiet(fn);
  now += 100; vi.advanceTimersByTime(2);
  expect(fn).not.toHaveBeenCalled();
  now += 400; vi.advanceTimersByTime(400);
  expect(fn).toHaveBeenCalledOnce();
  vi.useRealTimers();
});

it('لا يوقظ الصورة بعد أن نام قسمها، ولا يعيد قياس الصفوف أثناء التبديل', () => {
  const measure = vi.fn(() => ({ top: 0 }));
  const view = { isConnected: true, hidden: true, children: [], classList: { contains: () => false }, getBoundingClientRect: measure };
  const ctx = { layers: { moving: false } };
  const switcher = createSectionSwitcher(ctx);
  switcher.warmFirstScreen(view);
  ctx.layers.moving = true;
  view.hidden = false;
  switcher.warmFirstScreen(view);
  expect(measure).not.toHaveBeenCalled();
});

it('الغلاف الكسول المنتظر يُقاس مرة واحدة وتصل صورته', () => {
  vi.stubGlobal('innerWidth', 390); vi.stubGlobal('innerHeight', 800);
  const asked = [], first = row(0, asked);
  const view = { children: [first], getBoundingClientRect: () => ({ top: 0, left: 0 }) };
  const go = vi.fn();
  createSectionSwitcher({ nearWaiters: new Map([[first.img, go]]) }).warmFirstScreen(view);
  expect(first.img.loading).toBe('eager');
  expect(go).toHaveBeenCalledOnce();
  expect(asked).toEqual([0]);
});

it('لا يبني أقسامًا خلف شاشة مقفلة ويستأنف مرة واحدة عند العودة', () => {
  const doc = new EventTarget();
  doc.hidden = true;
  vi.stubGlobal('document', doc);
  vi.stubGlobal('requestIdleCallback', (fn) => fn());
  const start = vi.fn();
  const { idle } = createSectionSwitcher({ listen: (target, type, fn, options) => target.addEventListener?.(type, fn, options) });
  idle(start);
  expect(start).not.toHaveBeenCalled();
  doc.hidden = false;
  doc.dispatchEvent(new Event('visibilitychange'));
  doc.dispatchEvent(new Event('visibilitychange'));
  expect(start).toHaveBeenCalledOnce();
});
