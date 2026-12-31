// صور المالك (31 ديسمبر 2026): «المشهد» أسود فارغ لعمل تعذّر بنره، وضباب لعمل بلا بنر. الغلاف نفسه حادًا تحت كل مشهد، والرسمي فوقه.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { parseHTML } from 'linkedom';
import { createMangaScene } from './manga-scene.js';

const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text) n.textContent = text; return n; };
let outcome;
beforeEach(() => {
  const { document, window } = parseHTML('<html><body><div id="hero"></div></body></html>'), kept = new Map();
  vi.stubGlobal('document', document); vi.stubGlobal('window', window);
  vi.stubGlobal('localStorage', { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => void kept.set(k, String(v)) });
  outcome = {};
  vi.stubGlobal('Image', function () { const n = document.createElement('img'); Object.defineProperty(n, 'src', { get() { return n._src ?? ''; }, set(v) { n._src = v; setTimeout(() => (outcome[v] ? n.onload?.() : n.onerror?.()), 0); } }); return n; });
  localStorage.setItem('vantara.manga.scenes.v2', JSON.stringify(Object.fromEntries(['Awakening', 'Seijo'].map((t) => [t, { at: Date.now(), src: null, genres: ['x'] }]))));
});
afterEach(() => vi.unstubAllGlobals());
const mountImage = async (box, w) => { const img = document.createElement('img'); img.setAttribute('src', w.cover); box.append(img); return w.cover; };
const scene = (over = {}) => createMangaScene({ el, hero: document.querySelector('#hero'), titleOf: (w) => w.title, mountImage, openWork() {}, factsOf: () => 'x', linesOf: () => ({ acts: el('div', 'mg-acts') }), onAim() {}, ...over });
const settle = () => new Promise((r) => setTimeout(r, 60));
const pic = () => document.querySelector('.ms-pic');

it('عمل بلا بنر: غلافه بنرًا، بلا ضباب وبلا فراغ', async () => {
  scene().show([{ id: 'a', title: 'Awakening', cover: 'cover-a' }]);
  await settle();
  expect(pic().querySelector('.ms-band > img').getAttribute('src')).toBe('cover-a');
  expect(document.querySelector('.ms-amb, .ms-wall')).toBeNull();
});
it('بنر معروف لا يُحمّل: يبقى الغلاف، لا سواد', async () => {
  scene({ knownWide: () => 'https://s4.anilist.co/file/dead.jpg' }).show([{ id: 's', title: 'Seijo', cover: 'cover-s' }]);
  await settle();
  expect([pic().querySelector('.ms-wide'), pic().querySelector('.ms-band > img').getAttribute('src')]).toEqual([null, 'cover-s']);
});
it('بنر رسمي وصل متأخرًا يحل فوق الغلاف، ويُسأل عنه مرة لكل عمل', async () => {
  const url = 'https://s4.anilist.co/file/late.jpg', findWide = vi.fn(async () => url);
  outcome[url] = true;
  scene({ findWide }).show([{ id: 's', title: 'Seijo', cover: 'cover-s' }]);
  await settle();
  expect([findWide.mock.calls.length, pic().querySelector('.ms-wide')?.src]).toEqual([1, url]);
});
