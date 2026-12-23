import { parseHTML } from 'linkedom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createCinemaHome } from './home.js';
import { renderAddonRowsSetting } from './addon-rows-view.js';
import { catalogKey, readAddonRows, writeAddonRows } from '../../lib/addon-rows.js';

let store; let io; let asked; let release;
beforeEach(() => {
  const { document } = parseHTML('<html><body><div id="cinemaHome"></div><div id="settings"></div></body></html>');
  vi.stubGlobal('document', document);
  store = new Map(); io = []; asked = []; release = null;
  vi.stubGlobal('localStorage', { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) });
  vi.stubGlobal('IntersectionObserver', class { constructor(cb) { this.cb = cb; io.push(this); } observe() {} disconnect() { this.gone = true; } });
});
afterEach(() => vi.unstubAllGlobals());

const el = (t, c, v) => { const n = document.createElement(t); if (c) n.className = c; if (v != null) n.textContent = v; return n; };
const addon = (key, name, catalogs) => ({ key, name, protocol: 'stremio', enabled: true, catalogs });
const addons = [addon('a', 'Alpha', [{ type: 'movie', id: 'top', name: 'Top Movies' }, { type: 'series', id: 'new', name: 'New Shows' }]), addon('b', 'Beta', [{ type: 'movie', id: 'x', name: 'Broken' }])];
const meta = (id, type, name) => ({ id, type, name, poster: `https://img.test/${id}.jpg` });
const runtime = { ready: Promise.resolve(), registry: { list: () => addons }, adapter: (key) => ({ catalog: async ({ type, id, signal }) => {
  asked.push(`${key}/${type}/${id}`);
  if (key === 'b') throw new Error('down');
  if (release === 'hold') return new Promise((_, no) => signal.addEventListener('abort', () => { asked.push('aborted'); no(new Error('aborted')); }));
  return [meta('tt0000001', type, `${id} 1`), meta('tt0000002', type, `${id} 2`)];
} }) };
const K = { movies: catalogKey('a', 'movie', 'top'), shows: catalogKey('a', 'series', 'new'), broken: catalogKey('b', 'movie', 'x') };

const home = (kind = 'all', userId = 'me') => {
  const state = { kind, hero: {}, updates: [] };
  const rail = (title, items, card, { sub } = {}) => { const s = el('section', 'cn-rail'); const h = el('header'); h.append(el('h2', null, title)); if (sub) h.append(el('span', 'cn-rail-sub', sub)); const strip = el('div', 'cn-strip'); strip.append(...items.map((m) => card(m))); s.append(h, strip); return s; };
  const ctx = { HERO_FULL_BLEED: false, billboard: () => el('div', 'bill'), chart: () => el('div', 'chart'), continueCard: () => el('i'), continuing: () => [], deps: { sync: { user: { userId } }, currentPage: () => 'home', addonRuntime: async () => runtime }, el, genreGrid: () => el('div', 'genres'), homeLists: () => ({}), openDiscover() {}, openLibrary() {}, openList() {}, posterCard: (m) => el('button', 'card', m.title), q: (id) => document.getElementById(id), rail, shelf: () => [], slim: (x) => x, button: (cls, text, fn) => { const b = el('button', cls, text); b.onclick = fn; return b; }, state };
  const view = createCinemaHome(ctx);
  return { state, view, render: () => view.renderHome({ movies: [{ id: 'm', title: 'M' }], series: [{ id: 's', title: 'S' }] }) };
};
const near = async (yes = true) => { io.at(-1).cb([{ isIntersecting: yes }]); await new Promise((r) => setTimeout(r, 5)); };
const titles = (page) => [...page.querySelectorAll('.cn-addon-row h2')].map((n) => n.textContent);

it('بلا اختيار: الرئيسية كما هي (آخرها التصنيفات ثم سطر المصدر)، ولا تُسأل أي إضافة', async () => {
  const page = home().render();
  expect([...page.children].slice(-2).map((n) => n.className)).toEqual(['genres', 'cn-credit']);
  expect(page.innerHTML).not.toContain('addon');
  expect(io).toHaveLength(0);
  expect(asked).toEqual([]);
});

it('المختار يظهر بترتيب اختياره بعد كل الأقسام، ولا يُطلب حتى تقترب منه', async () => {
  writeAddonRows('me', [K.shows, K.movies]);
  const page = home().render();
  expect([...page.children].slice(-3).map((n) => n.className)).toEqual(['genres', 'cn-addon-rows', 'cn-credit']);
  await new Promise((r) => setTimeout(r, 5));
  expect(asked).toEqual([]);
  await near();
  expect(titles(page)).toEqual(['New Shows', 'Top Movies']);
  expect(page.querySelector('.cn-rail-sub').textContent).toBe('Alpha');
  expect([...page.querySelectorAll('.cn-addon-row .card')].map((n) => n.textContent)).toEqual(['new 1', 'new 2', 'top 1', 'top 2']);
});

it('التبويب يفلتر الصفوف، وإعادة رسم الرئيسية لا تعيد الطلب، واختيار حساب لا يظهر لغيره', async () => {
  writeAddonRows('me', [K.shows, K.movies]);
  const h = home();
  h.render(); await near();
  const first = asked.length;
  h.state.kind = 'series';
  const page = h.render(); await near();
  expect(titles(page)).toEqual(['New Shows']);
  expect(asked).toHaveLength(first);
  expect(home('all', 'other').render().querySelector('.cn-addon-rows')).toBeNull();
});

it('الابتعاد أو مغادرة الصفحة يلغي ما لم يصل، والرجوع يطلبه من جديد', async () => {
  writeAddonRows('me', [K.movies]);
  release = 'hold';
  const page = home().render();
  await near();
  await near(false);
  expect(asked).toEqual(['a/movie/top', 'aborted']);
  release = null;
  await near();
  expect(titles(page)).toEqual(['Top Movies']);
});

it('إضافة معطلة لا تُسقط غيرها، وتقول السبب وتُعاد بضغطة', async () => {
  writeAddonRows('me', [K.broken, K.movies]);
  const page = home().render();
  await near();
  expect(page.querySelector('.cn-note').textContent).toContain('تعذّر الوصول إلى الإضافة');
  expect(page.querySelectorAll('.cn-addon-row .card')).toHaveLength(2);
  const before = asked.length;
  page.querySelector('.cn-note button').onclick();
  await new Promise((r) => setTimeout(r, 5));
  expect(asked.length).toBeGreaterThan(before);
});

it('الإعداد: مفتاح لكل كتالوج، والحفظ المرفوض يُقال ولا يظهر محفوظًا', async () => {
  const host = document.getElementById('settings');
  const toast = vi.fn(); const onChange = vi.fn();
  const toggle = (title, sub, on, change) => { const n = el('label', 'setting', title); n.dataset.on = String(on); n.dataset.sub = sub; n.change = change; return n; };
  const open = () => renderAddonRowsSetting(host, { account: 'me', el, getRuntime: async () => runtime, onChange, toast, toggle });
  await open();
  const rows = () => [...host.querySelectorAll('.setting')];
  expect(rows().map((n) => [n.textContent, n.dataset.sub, n.dataset.on])).toEqual([['Top Movies', 'Alpha · أفلام', 'false'], ['New Shows', 'Alpha · مسلسلات', 'false'], ['Broken', 'Beta · أفلام', 'false']]);
  rows()[1].change(true);
  expect(readAddonRows('me')).toEqual([K.shows]);
  expect(rows()[1].dataset.on).toBe('true');
  expect(onChange).toHaveBeenCalledTimes(1);
  localStorage.setItem = () => { throw new Error('quota'); };
  rows()[0].change(true);
  expect(rows()[0].dataset.on).toBe('false');
  expect(toast).toHaveBeenCalledWith(expect.stringContaining('رفض الحفظ'));
  expect(onChange).toHaveBeenCalledTimes(1);
});
