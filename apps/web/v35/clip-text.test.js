import { parseHTML } from 'linkedom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { clipAll, longestFit, spoken, uncut } from './clip-text.js';

beforeEach(() => { vi.stubGlobal('document', parseHTML('<html><body></body></html>').document); });
afterEach(() => vi.unstubAllGlobals());

/** linkedom بلا تخطيط: كل حرف 10px، والسطر 100px، والصندوق سطران. */
function box(text) {
  const el = document.createElement('div'), node = document.createTextNode(text);
  el.append(node); document.body.append(el);
  vi.stubGlobal('getComputedStyle', () => ({ textAlign: 'right', direction: 'rtl', unicodeBidi: 'plaintext', webkitLineClamp: '2', paddingRight: '0', paddingLeft: '0', fontWeight: '600', fontSize: '13px', fontFamily: 'x' }));
  const lines = () => Math.ceil(node.nodeValue.length / 10);
  Object.defineProperty(el, 'clientHeight', { get: () => 40 });
  Object.defineProperty(el, 'scrollHeight', { get: () => lines() * 20 });
  el.getBoundingClientRect = () => ({ top: 0, left: 0, right: 100, width: 100, bottom: 40, height: 40 });
  document.createRange = () => { let n = 0; return { setStart() {}, setEnd(_, i) { n = i; }, getClientRects: () => Array.from({ length: Math.ceil(n / 10) }, (_, i) => ({ top: i * 20, bottom: i * 20 + 20, right: 100, left: 100 - Math.min(10, n - i * 10) * 10 })) }; };
  return el;
}

it('أطول بداية داخل الصندوق، ولو كان كله خارجه أو كله داخله', () => {
  expect([longestFit(10, (n) => n <= 6), longestFit(10, () => true), longestFit(10, (n) => n === 0)]).toEqual([6, 10, 0]);
});

it('اسم لاتيني لا يسعه مكانه يُقص ونقاطه حرف منه، والاسم كاملًا محفوظ لمن يسأل', () => {
  const name = 'Welcome to the Rose Mansion', el = box(name);
  expect(clipAll([el])).toBe(1);
  expect(el.textContent.endsWith('…')).toBe(true);
  expect(el.textContent.length).toBeLessThanOrEqual(20);
  expect([el.title, uncut(el), spoken(document.body)]).toEqual([name, name, name]);
  // صاحبه كتب اسمًا آخر أقصر: لا يبقى شيء من القديم
  el.firstChild.nodeValue = 'Naruto';
  expect(uncut(el)).toBeNull();
  clipAll([el]);
  expect([el.textContent, el.hasAttribute('title')]).toEqual(['Naruto', false]);
});

it('العربي والقصير لا يُمسان', () => {
  const arabic = box('عودة الناسك الذي عاش ألف عام في الجبل');
  expect([clipAll([arabic]), arabic.textContent]).toEqual([0, 'عودة الناسك الذي عاش ألف عام في الجبل']);
  const short = box('One Piece');
  expect([clipAll([short]), short.textContent, uncut(short)]).toEqual([0, 'One Piece', null]);
});

it('عند دوران الشاشة تُستعاد النصوص كلها قبل قياسها مجددًا، فلا يُحسب تخطيط لكل بطاقة', () => {
  const list = Array.from({ length: 20 }, () => box('Welcome to the Rose Mansion'));
  clipAll(list);
  const counts = [];
  for (const el of list) el.getBoundingClientRect = () => {
    counts.push(list.filter((n) => n.textContent.endsWith('…')).length);
    return { top: 0, width: 110 };
  };
  expect(clipAll(list)).toBe(20);
  expect([...new Set(counts)]).toEqual([20, 0]);
  expect(list.every((n) => n.textContent.endsWith('…'))).toBe(true);
});
