// حركة واحدة في اللحظة (31 ديسمبر 2026): «مكتبتي» من قسم الأنمي كانت تدخل، وبطاقاتها تظهر بحركة ثانية فوق حركتها
import { parseHTML } from 'linkedom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { stripIn } from './motion.js';

let moved;
beforeEach(() => {
  moved = [];
  const { document, window } = parseHTML('<html><body><div class="v35"><section class="page active" id="library"><i class="card"></i><i class="card"></i></section></div></body></html>');
  vi.stubGlobal('document', document); vi.stubGlobal('requestAnimationFrame', (fn) => setTimeout(fn, 0));
  window.HTMLElement.prototype.animate = function animate() { moved.push(this); return { cancel() {}, finished: Promise.resolve() }; };
});
afterEach(() => vi.unstubAllGlobals());

it('cards of a page that is entering come in with it, and never a second time on their own', () => {
  const page = document.getElementById('library'), cards = [...page.children];
  page.classList.add('page-in');
  stripIn(cards);
  page.classList.remove('page-in');
  stripIn(cards);
  expect(moved).toEqual([]);
});

it('cards that arrive on a page already here appear once', () => {
  const cards = [...document.getElementById('library').children];
  stripIn(cards); stripIn(cards);
  expect(moved).toEqual(cards);
});
