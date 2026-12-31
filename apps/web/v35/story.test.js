import { parseHTML } from 'linkedom';
import { afterEach, expect, it, vi } from 'vitest';
import { foldStory, measureStory, toggleStory } from './story.js';

afterEach(() => vi.unstubAllGlobals());

/** فقرة بارتفاع نص معلوم: `full` ارتفاع النص كله، و`fold` ارتفاعها مطوية. */
function story({ full, fold = 72, dir = 'rtl' }) {
  const { document } = parseHTML('<html><body><p class="mw-desc clamped"></p><button>المزيد</button></body></html>');
  vi.stubGlobal('getComputedStyle', () => ({ direction: dir }));
  const p = document.querySelector('p'), more = document.querySelector('button'); const size = { full };
  Object.defineProperty(p, 'scrollHeight', { get: () => size.full });
  Object.defineProperty(p, 'clientHeight', { get: () => (p.classList.contains('clamped') ? Math.min(size.full, fold) : size.full) });
  return { p, more, size };
}

it('قصة أطول من أسطرها: آخرها يتلاشى و«المزيد» ظاهر، ويفتحها كاملة ثم يطويها', () => {
  const { p, more } = story({ full: 200, dir: 'ltr' });
  foldStory(p, more);
  expect([p.classList.contains('is-over'), more.hidden, p.dataset.flow]).toEqual([true, false, 'ltr']);
  expect(toggleStory(p, more)).toBe(false);
  expect([p.classList.contains('is-over'), more.hidden, more.textContent]).toEqual([false, false, 'أقل']);
  expect(toggleStory(p, more)).toBe(true);
  expect([p.classList.contains('is-over'), more.hidden, more.textContent]).toEqual([true, false, 'المزيد']);
});

it('قصة تتسع لها أسطرها: لا تلاشي ولا «المزيد» ولا سطر محجوز له', () => {
  const { p, more } = story({ full: 48 });
  foldStory(p, more);
  expect([p.classList.contains('is-over'), more.hidden]).toEqual([false, true]);
});

it('الترجمة تصل بعد الرسم أطول من الأصل، والعرض يضيق: يُقاس من جديد', () => {
  let resized = null; const seen = [];
  vi.stubGlobal('ResizeObserver', class { constructor(f) { resized = f; } observe(n) { seen.push(n); } unobserve() {} });
  const { p, more, size } = story({ full: 48 });
  foldStory(p, more);
  expect(more.hidden).toBe(true);
  size.full = 120; measureStory(p);
  expect([p.classList.contains('is-over'), more.hidden]).toEqual([true, false]);
  size.full = 60; resized([{ target: p }]);
  expect([p.classList.contains('is-over'), more.hidden, seen.length]).toEqual([false, true, 1]);
});

// صفحة عمل المانجا، 31 ديسمبر 2026: المراقب كان يُظهر «المزيد» بعد أن تُقاس الأماكن، فيبدأ «الفصول» من خارج الشاشة ويرمش
it('نص وصل إلى صفحة تُرى: «المزيد» محسوم قبل أن يقيس الوصل أماكن ما تحته', () => {
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} });
  const long = story({ full: 200 });
  foldStory(long.p, long.more, { now: true });
  expect([long.more.hidden, long.p.classList.contains('is-over')]).toEqual([false, true]);
});
