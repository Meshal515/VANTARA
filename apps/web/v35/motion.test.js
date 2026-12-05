import { expect, it, vi } from 'vitest';

import { swapViews } from './motion.js';

it('makes the destination visible synchronously even if animation frames never run', () => {
  const from = { hidden: false, opacity: 1, scale: 1, filter: '' };
  const to = { hidden: true, querySelectorAll: () => [], animate: vi.fn(() => ({})) };
  let called = 0;
  swapViews(from, to, { onSwap: () => { called += 1; } });
  expect(from.hidden).toBe(true);
  expect(to.hidden).toBe(false);
  expect(called).toBe(1);
  // نظام الحركة المركزي (بلا GSAP): الهدف يدخل بحركة واحدة
  expect(to.animate).toHaveBeenCalledTimes(1);
});

// #323 D4: ظهور الشبكات بعقد الحركة نفسه (تلاشٍ واندفاع 96%، MOTION)، مرة لكل عنصر، ولا شيء مع إيقاف الحركة
const card = () => ({ style: {}, isConnected: true, animate: vi.fn() });
it('in-app motion off disables list motion', async () => {
  const { stripIn, reduced } = await import('./motion.js');
  const before = globalThis.document;
  try {
    globalThis.document = { documentElement: { dataset: { motion: 'off' } } };
    expect(reduced()).toBe(true);
    const c = card(); stripIn([c]);
    expect(c.animate).not.toHaveBeenCalled();
  } finally { globalThis.document = before; }
});

// نظام الحركة المركزي (5 ديسمبر 2026، أمر المالك): ظهور محتوى واحد في التطبيق كله (M07) — صعود 8px مع ظهور،
// 360ms بمنحنى الدخول، تتابع 30ms، مرة لكل عنصر. كان: تكبير 0.96 في 400ms بتتابع 40.
it('cards reveal with the one content-reveal motion, once per DOM identity', async () => {
  // جهاز قادر (8 أنوية): الحكم لا يتبع عدد أنوية جهاز الاختبار
  vi.stubGlobal('navigator', { hardwareConcurrency: 8, deviceMemory: 8 });
  const { stripIn } = await import('./motion.js');
  const { DUR, EASE, SHIFT } = await import('./motion-system.js');
  const a = card(), b = card();
  stripIn([a, b]); stripIn([a, b]);
  expect(a.animate).toHaveBeenCalledTimes(1);
  expect(a.animate.mock.calls[0][0]).toEqual([{ opacity: 0, transform: `translate3d(0, ${SHIFT.reveal}px, 0)` }, { opacity: 1, transform: 'none' }]);
  expect(a.animate.mock.calls[0][1]).toMatchObject({ duration: DUR.enter, easing: EASE.enter, delay: 0 });
  expect(b.animate.mock.calls[0][1]).toMatchObject({ delay: SHIFT.stagger });
  const gone = { ...card(), isConnected: false }; stripIn([gone]);
  expect(gone.animate).not.toHaveBeenCalled();
  const c = card(); stripIn([a, c]);
  expect(a.animate).toHaveBeenCalledTimes(1);
  expect(c.animate).toHaveBeenCalledTimes(1);
});

it('a weak device gets the same reveal with less at once: no stagger, at most four moving together', async () => {
  vi.stubGlobal('navigator', { hardwareConcurrency: 4, deviceMemory: 2 });
  const { reveal, tier, DUR } = await import('./motion-system.js');
  expect(tier()).toBe('lite');
  expect(tier({ hardwareConcurrency: 8, deviceMemory: 8 })).toBe('full');
  const cards = Array.from({ length: 7 }, () => card());
  reveal(cards);
  const moved = cards.filter((c) => c.animate.mock.calls.length);
  expect(moved).toHaveLength(4);
  for (const c of moved) expect(c.animate.mock.calls[0][1]).toMatchObject({ duration: DUR.enter, delay: 0 });
  vi.unstubAllGlobals();
});
