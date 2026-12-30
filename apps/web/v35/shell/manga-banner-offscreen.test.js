import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createMangaBanner } from './manga-banner.js';

// PERF2 (تشخيص 7 ديسمبر): البانر كان يلفّ كل 5.2 ث وأنت ممرّر تحته، فكل لفة تعيد الأنماط وترتيب الطبقات
// إطارات متتالية أثناء تمريرك ولا أحد يراها.
describe('manga hero rotation', () => {
  let io;
  let watching;
  const prev = {};
  beforeEach(() => {
    vi.useFakeTimers();
    prev.IO = globalThis.IntersectionObserver;
    prev.document = globalThis.document;
    globalThis.document = { hidden: false };
    globalThis.IntersectionObserver = class { constructor(cb) { io = cb; } observe() { watching += 1; } disconnect() { watching -= 1; } };
    watching = 0;
  });
  afterEach(() => {
    vi.useRealTimers();
    globalThis.IntersectionObserver = prev.IO;
    globalThis.document = prev.document;
  });

  const make = () => {
    const node = () => ({ dataset: {}, classList: { add() {}, remove() {}, contains: () => false }, addEventListener() {}, append() {}, replaceChildren() {}, children: [], childElementCount: 0 });
    const nodes = { hero: node(), heroTrack: node(), heroCopy: node(), heroAmb: node() };
    const state = { heroItems: [{ id: 1 }, { id: 2 }, { id: 3 }], heroIndex: 0, heroTimer: null };
    const banner = createMangaBanner({
      STATUS_AR: {}, el: () => ({ dataset: {}, append() {}, setAttribute() {}, querySelector: () => null, remove() {}, classList: { add() {} } }), genreAr: (g) => g, libraryEntry: () => null, mountImage: () => Promise.resolve(null), openWork() {}, titleOf: () => '',
      currentPage: () => 'home', q: (id) => nodes[id], root: { dataset: { section: 'manga' } }, state,
    });
    banner.bindHero();
    banner.restartHero();
    return Object.assign(state, { banner });
  };

  it('does not turn while the hero is scrolled off screen', () => {
    const state = make();
    io([{ isIntersecting: false }]);
    vi.advanceTimersByTime(5200 * 3);
    expect(state.heroIndex).toBe(0);
  });

  it('turns again once the hero is back on screen', () => {
    const state = make();
    io([{ isIntersecting: false }]);
    vi.advanceTimersByTime(5200);
    io([{ isIntersecting: true }]);
    vi.advanceTimersByTime(5200);
    expect(state.heroIndex).toBe(1);
  });

  it('destroy stops the timer, the observer and the window listener', () => {
    const live = new Set();
    const prevOn = globalThis.addEventListener, prevOff = globalThis.removeEventListener;
    globalThis.addEventListener = (type, fn) => live.add(fn);
    globalThis.removeEventListener = (type, fn) => live.delete(fn);
    try {
      const state = make();
      expect([live.size, watching]).toEqual([1, 1]);
      state.banner.destroy();
      vi.advanceTimersByTime(5200 * 2);
      expect([live.size, watching, state.heroIndex]).toEqual([0, 0, 0]);
    } finally { globalThis.addEventListener = prevOn; globalThis.removeEventListener = prevOff; }
  });
});
