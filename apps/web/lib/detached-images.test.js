import { expect, it, vi } from 'vitest';
import { parseHTML } from 'linkedom';
import { watchDetachedImages } from './detached-images.js';

function page() {
  const { document } = parseHTML('<html><body><div id="home"></div></body></html>');
  let notify, sweep;
  class Observer { constructor(fn) { notify = fn; } observe() {} }
  const later = vi.fn((fn) => { sweep = fn; });
  watchDetachedImages(document, { Observer, later });
  const home = document.getElementById('home');
  const card = (src, state = {}) => { const c = document.createElement('article'); c.innerHTML = `<span><img src="${src}"></span>`; Object.assign(c.querySelector('img'), { complete: false, naturalWidth: 0, ...state }); return c; };
  const img = (c) => c.querySelector('img');
  const add = (c) => { home.append(c); notify([{ addedNodes: [c], removedNodes: [] }]); };
  const remove = (c) => { c.remove(); notify([{ addedNodes: [], removedNodes: [c] }]); };
  return { card, img, add, remove, later, pass: () => sweep() };
}

it('صورة ناقصة على بطاقة أُزيلت تتوقف، والمكتملة تبقى كما هي', () => {
  const p = page();
  const waiting = p.card('/a.jpg'), lazy = p.card('/b.jpg', { complete: true, loading: 'lazy' }), done = p.card('/c.jpg', { complete: true, naturalWidth: 300 });
  for (const c of [waiting, lazy, done]) { p.add(c); p.remove(c); }
  expect(p.later).toHaveBeenCalledTimes(1);
  expect(p.img(waiting).getAttribute('src')).toBe('/a.jpg'); // مهلة: قد ترجع في الرسم نفسه
  p.pass();
  expect([waiting, lazy, done].map((c) => p.img(c).getAttribute('src'))).toEqual([null, null, '/c.jpg']);
});

it('بطاقة نُقلت أو رجعت لا تخسر صورتها', () => {
  const p = page();
  const moved = p.card('/m.jpg'), back = p.card('/r.jpg');
  p.add(moved); p.remove(moved); p.add(moved);
  p.pass();
  expect(p.img(moved).getAttribute('src')).toBe('/m.jpg');
  p.add(back); p.remove(back); p.pass();
  expect(p.img(back).getAttribute('src')).toBeNull();
  p.add(back);
  expect(p.img(back).getAttribute('src')).toBe('/r.jpg');
  expect(p.img(back).hasAttribute('data-paused-src')).toBe(false);
  // أُعطيت غلافًا آخر وهي خارج الصفحة: الجديد يبقى
  p.remove(back); p.pass(); p.img(back).setAttribute('src', '/new.jpg'); p.add(back);
  expect(p.img(back).getAttribute('src')).toBe('/new.jpg');
});
