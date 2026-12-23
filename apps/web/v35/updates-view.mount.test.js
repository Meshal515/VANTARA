import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { parseHTML } from 'linkedom';

vi.mock('../lib/update-engine.js', () => ({ timeline: vi.fn() }));
vi.mock('../lib/manga-alias-store.js', () => ({ loadAliases: vi.fn(async () => {}) }));
import { timeline } from '../lib/update-engine.js';
import { loadAliases } from '../lib/manga-alias-store.js';
import { mountTimeline, paintWithScrollAnchor } from './updates-view.js';

let document, host, api;
const event = (id, work = id) => ({ id, work, section: 'manga', title: work, kind: 'chapter', number: Number(id) || 1, at: Date.now(), publishedAt: Date.now(), cover: '/cover.jpg', sources: [{ s: 'teamx' }] });
const page = (events, next = null) => ({ events, next, snapshotAt: Date.now() });
const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text) n.textContent = text; return n; };
const mount = (options = {}) => (api = mountTimeline(host, { section: 'manga', el, open: () => {}, empty: () => el('p', '', 'empty'), image: () => el('img'), ...options }));
beforeEach(() => {
  ({ document } = parseHTML('<html><body><section id="host"></section></body></html>'));
  host = document.getElementById('host');
  vi.stubGlobal('document', document);
  vi.stubGlobal('IntersectionObserver', undefined);
  timeline.mockReset();
  loadAliases.mockReset().mockResolvedValue(undefined);
});
afterEach(() => { api?.dispose(); api = null; vi.unstubAllGlobals(); vi.restoreAllMocks(); });

it('releases loading after a thrown request and allows a successful retry', async () => {
  timeline.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(page([event('1')], 'older'));
  mount();
  await vi.waitFor(() => expect(host.querySelector('.up-error')).not.toBeNull());
  expect(await api.refresh()).toBe(true);
  expect(host.querySelectorAll('.up-card')).toHaveLength(1);
  expect(host.querySelector('.up-load-more').disabled).toBe(false);
});
// بلاغ المالك (صورة 16 نوفمبر): بعد الرجوع للتطبيق يبقى «تعذّر جلب آخر التحديثات» حتى «تحديث» باليد
it('a failed first load recovers by itself: on returning to the app, and on the periodic tick', async () => {
  let tick;
  vi.spyOn(globalThis, 'setInterval').mockImplementation((fn) => { tick = fn; return 0; });
  timeline.mockRejectedValueOnce(new Error('aborted in background'))
    .mockResolvedValueOnce(page([event('1')]))
    .mockRejectedValueOnce(new Error('again'))
    .mockResolvedValueOnce(page([event('2')]));
  mount();
  await vi.waitFor(() => expect(host.querySelector('.up-error')).not.toBeNull());
  document.dispatchEvent(new document.defaultView.Event('visibilitychange'));
  await vi.waitFor(() => expect(host.querySelectorAll('.up-card')).toHaveLength(1));
  expect(host.querySelector('.up-error')).toBeNull();
  // ثانية: يفشل، ثم الاستطلاع الدوري يعيده بعد المهلة (لا يحتاج ضغطة)
  api.dispose();
  timeline.mockClear();
  const now = vi.spyOn(Date, 'now');
  now.mockReturnValue(1_000_000);
  mount();
  await vi.waitFor(() => expect(host.querySelector('.up-error')).not.toBeNull());
  await tick();
  expect(timeline).toHaveBeenCalledTimes(1); // داخل المهلة: لا إلحاح
  now.mockReturnValue(1_000_000 + 16_000);
  await tick();
  await vi.waitFor(() => expect(host.querySelectorAll('.up-card')).toHaveLength(1));
});
it('discards an earlier poll that resolves after a newer manual refresh',async()=>{
  let poll,release;
  vi.spyOn(globalThis,'setInterval').mockImplementation(fn=>{poll=fn;return 0;});
  const now=Date.now(),old={...event('old'),at:now-7200000,publishedAt:now-7200000};
  const backfilled={...event('backfilled'),at:now-3600000,publishedAt:now-3600000};
  timeline.mockResolvedValueOnce(page([old])).mockImplementationOnce(()=>new Promise(r=>{release=r;})).mockResolvedValueOnce(page([backfilled,old]));
  mount();await vi.waitFor(()=>expect(host.querySelectorAll('.up-card')).toHaveLength(1));
  const olderPoll=poll();await vi.waitFor(()=>expect(timeline).toHaveBeenCalledTimes(2));
  await api.refresh();expect(host.querySelectorAll('.up-card')).toHaveLength(2);
  release(page([old]));await olderPoll;
  expect(host.querySelectorAll('.up-card')).toHaveLength(2);
});

it('keeps a grouped work card and its cover mounted when a newer chapter arrives', async () => {
  const art = vi.fn((target) => target.append(el('img')));
  timeline.mockResolvedValueOnce(page([event('1', 'one')])).mockResolvedValueOnce(page([event('2', 'one'), event('1', 'one')]));
  mount({ mountCover: art });
  await vi.waitFor(() => expect(host.querySelectorAll('.up-card')).toHaveLength(1));
  const card = host.querySelector('.up-card'), cover = card.querySelector('img');
  await api.refresh();
  expect(host.querySelector('.up-card')).toBe(card);
  expect(card.querySelector('img')).toBe(cover);
  expect(art).toHaveBeenCalledTimes(1);
  expect(card.querySelector('.up-unit').textContent).toBe('الفصل 2');
  expect(card.querySelector('.up-plus').textContent).toBe('+1');
});

it('continues pagination while the sentinel remains visible after grouped pages', async () => {
  let intersection;
  vi.stubGlobal('IntersectionObserver', class { constructor(fn) { intersection = fn; } observe() {} disconnect() {} });
  timeline.mockResolvedValueOnce(page([event('1', 'one')], 'p2'))
    .mockResolvedValueOnce(page([event('2', 'one')], 'p3'))
    .mockResolvedValueOnce(page([event('3', 'two')]));
  mount();
  document.defaultView.innerHeight = 800;
  host.querySelector('.up-more').getBoundingClientRect = () => ({ top: 400, bottom: 440 });
  intersection([{ isIntersecting: true }]);
  await vi.waitFor(() => expect(timeline).toHaveBeenCalledTimes(3));
  expect(timeline.mock.calls.map(([, options]) => options.before)).toEqual([null, 'p2', 'p3']);
  expect(host.querySelectorAll('.up-card')).toHaveLength(2);
});

it('provides a pagination retry separate from refreshing the newest page', async () => {
  timeline.mockResolvedValueOnce(page([event('1')], 'p2')).mockResolvedValueOnce(null).mockResolvedValueOnce(page([event('0')], null));
  mount();
  await vi.waitFor(() => expect(host.querySelectorAll('.up-card')).toHaveLength(1));
  await api.loadMore();
  expect(host.querySelector('.up-load-more').disabled).toBe(false);
  await api.loadMore();
  expect(timeline.mock.calls.map(([, options]) => options.before)).toEqual([null, 'p2', 'p2']);
  expect(host.querySelectorAll('.up-card')).toHaveLength(2);
});

it('anchors the card inside its scrolling element instead of moving the window', () => {
  const moves = [];
  const view = { innerHeight: 700, scrollBy: () => { throw new Error('window must stay still'); }, getComputedStyle: () => ({ overflowY: 'auto' }) };
  const scroller = { parentElement: null, clientHeight: 300, clientTop: 0, scrollTop: 500, getBoundingClientRect: () => ({ top: 100, bottom: 400 }), scrollBy: (x, y) => moves.push([x, y]) };
  const card = (id, top) => ({ dataset: { eventId: id }, getBoundingClientRect: () => ({ top, bottom: top + 60 }) });
  const list = { parentElement: scroller, ownerDocument: { defaultView: view }, children: [card('clipped', 0), card('visible', 120)] };
  paintWithScrollAnchor(list, () => { list.children = [card('clipped', 50), card('visible', 370)]; });
  expect(moves).toEqual([[0, 250]]);
});

it('marks an undated chapter as observed instead of claiming its publication time', async () => {
  timeline.mockResolvedValueOnce(page([{ ...event('1'), publishedAt: null }]));
  mount();
  await vi.waitFor(() => expect(host.querySelector('.up-when')?.textContent).toMatch(/^رُصد /));
});

it('bridges more than a head page of new events before resuming the original older cursor', async () => {
  const initial = event('1', 'old');
  const head = Array.from({ length: 100 }, (_, i) => event(String(300 - i)));
  timeline.mockResolvedValueOnce(page([initial], 'old-page'))
    .mockResolvedValueOnce(page(head, 'new-bridge'))
    .mockResolvedValueOnce(page([event('150', 'missing'), initial], 'unneeded'))
    .mockResolvedValueOnce(page([event('0', 'oldest')]));
  mount();
  await vi.waitFor(() => expect(host.querySelectorAll('.up-card')).toHaveLength(1));
  await api.refresh();
  await api.loadMore();
  await api.loadMore();
  expect(timeline.mock.calls.map(([, options]) => options.before)).toEqual([null, undefined, 'new-bridge', 'old-page']);
  expect(host.querySelectorAll('.up-card')).toHaveLength(103);
});

it('#323 O-2: include يقصر الخط الزمني على نوع واحد (المسلسلات دون الأفلام في الموحد)', async () => {
  const ep = { ...event('7', 'tt-series'), section: 'cinema', kind: 'episode', season: 1 };
  const movie = { ...event('1', 'tt-movie'), section: 'cinema', kind: 'movie' };
  timeline.mockResolvedValueOnce(page([ep, movie]));
  mount({ section: 'cinema', include: (g) => g.kind !== 'movie' });
  await vi.waitFor(() => expect(host.querySelectorAll('.up-card')).toHaveLength(1));
  expect(host.textContent).toContain('tt-series');
  expect(host.textContent).not.toContain('tt-movie');
});

it('every press gets a visible answer: nothing new, or the end of the feed', async () => {
  timeline.mockResolvedValueOnce(page([event('1')])).mockResolvedValueOnce(page([event('1')])).mockResolvedValueOnce(page([event('2'), event('1')]));
  mount();
  await vi.waitFor(() => expect(host.querySelectorAll('.up-card')).toHaveLength(1));
  await api.refresh();
  expect(host.querySelector('.up-status').textContent).toContain('لا جديد');
  await api.refresh();
  expect(host.querySelector('.up-status').textContent).toContain('وصل 1 جديد');
  await api.loadMore();
  expect(host.querySelector('.up-status').textContent).toBe('وصلت لآخر التحديثات');
});

// سحب للتحديث (طلب المالك، 4 ديسمبر): من أعلى القائمة، باهتزاز عند تجاوز العتبة وعند الانتهاء
const touch = (type, y) => {
  const e = new document.defaultView.Event(type, { bubbles: true });
  Object.defineProperty(e, 'touches', { value: type === 'touchend' ? [] : [{ clientY: y }] });
  Object.defineProperty(e, 'changedTouches', { value: [{ clientY: y }] });
  host.dispatchEvent(e);
};
it('pulling down from the top refreshes with one tap at the threshold, and draws nothing itself', async () => {
  timeline.mockResolvedValue(page([event('1')]));
  const onRefresh = vi.fn(async () => {});
  const haptic = vi.fn();
  mount({ onRefresh, haptic, touch: true });
  await vi.waitFor(() => expect(host.querySelectorAll('.up-card')).toHaveLength(1));
  touch('touchstart', 100); touch('touchmove', 160); touch('touchend', 160); // short pull: nothing
  expect(onRefresh).not.toHaveBeenCalled();
  expect(haptic).not.toHaveBeenCalled();
  touch('touchstart', 100); touch('touchmove', 250); touch('touchmove', 420);
  expect(haptic).toHaveBeenCalledTimes(1); // crossing the threshold, once
  expect(host.dataset.pull).toBe('armed');
  touch('touchend', 420);
  await vi.waitFor(() => expect(onRefresh).toHaveBeenCalledTimes(1));
  // no visual of its own (the designer adds it): the hook clears the moment the finger lifts
  expect(host.dataset.pull).toBeUndefined();
  expect(host.style.getPropertyValue('--pull')).toBe('0px');
  expect(host.querySelector('.up-pull, .up-pull-ring')).toBeNull();
  expect(haptic).toHaveBeenCalledTimes(1);
});
it('no pull gesture with a mouse, and none while the list is scrolled down', async () => {
  timeline.mockResolvedValue(page([event('1')]));
  const onRefresh = vi.fn(async () => {});
  mount({ onRefresh, haptic: vi.fn(), touch: false });
  await vi.waitFor(() => expect(host.querySelectorAll('.up-card')).toHaveLength(1));
  touch('touchstart', 100); touch('touchmove', 420); touch('touchend', 420);
  expect(onRefresh).not.toHaveBeenCalled();
  expect(host.dataset.pull).toBeUndefined();
});

// QA600: real device trace reached mountCover with a restored event without a cover.
it('renders restored manga events without a cover using the shell cover imports', async () => {
  const shell = readFileSync(new URL('./shell.js', import.meta.url), 'utf8');
  const imported = shell.match(/import\s*\{([^}]+)\}\s*from '\.\/covers\.js';/)?.[1].split(',').map(s => s.trim()) ?? [];
  const coverModule = await import('./covers.js');
  expect(imported).toContain('rememberCover');
  const names = imported.filter(name => name in coverModule);
  const begin = shell.indexOf('  function workOfEvent(g) {');
  const end = shell.indexOf('\n  }', begin) + 4;
  expect(begin).toBeGreaterThan(-1);
  const workOfEvent = new Function(...names, 'workFromRef', 'withUpdateSources', shell.slice(begin, end) + '\nreturn workOfEvent;')(
    ...names.map(name => coverModule[name]),
    (ref, title, cover) => ({ id: ref, title, bannerImage: cover, _work: { editions: [] } }),
    (base) => base,
  );
  const restored = { ...event('1', 'ext:qa600-restore'), cover: undefined, sources: [{ s: 'teamx' }] };
  timeline.mockResolvedValue(page([restored]));
  mount({ mountCover: (art, g) => { workOfEvent(g); art.append(el('img')); } });
  await vi.waitFor(() => expect(host.querySelectorAll('.up-card')).toHaveLength(1));
  expect(host.querySelectorAll('.up-skel')).toHaveLength(0);
  expect(host.querySelector('.up-status').textContent).toBe('');
});

it('TL-01: a poll that answers after an older page was loaded never winds the gap cursor back', async () => {
  let tick; vi.spyOn(globalThis, 'setInterval').mockImplementation((fn) => { tick = fn; return 0; });
  const initial = event('1', 'old');
  let answerPoll;
  timeline.mockResolvedValueOnce(page([initial], 'old-page'))
    .mockResolvedValueOnce(page([event('300')], 'gap-1'))
    .mockImplementationOnce(() => new Promise((r) => { answerPoll = r; }))
    .mockResolvedValueOnce(page([event('200'), initial], 'x'))
    .mockResolvedValueOnce(page([event('0', 'oldest')], null));
  mount();
  await vi.waitFor(() => expect(host.querySelectorAll('.up-card')).toHaveLength(1));
  await api.refresh();
  const poll = tick();
  await vi.waitFor(() => expect(answerPoll).toBeTypeOf('function'));
  await api.loadMore(); // يغلق الفجوة
  answerPoll(page([event('250')], 'gap-2'));
  await poll;
  await api.loadMore();
  expect(timeline.mock.calls.at(-1)[1].before).toBe('old-page');
});

it('TL-02: releases inside a gap reached by the periodic poll are shown, not consumed silently', async () => {
  let tick; vi.spyOn(globalThis, 'setInterval').mockImplementation((fn) => { tick = fn; return 0; });
  const hours = Date.now() - 5 * 3600_000;
  timeline.mockResolvedValueOnce(page([event('1', 'old')], 'old-page'))
    .mockResolvedValueOnce(page([event('300')], 'gap'))
    .mockResolvedValueOnce(page([{ ...event('150', 'missing'), at: hours, publishedAt: hours }, event('1', 'old')], null));
  mount();
  await vi.waitFor(() => expect(host.querySelectorAll('.up-card')).toHaveLength(1));
  await api.refresh();
  await tick();
  expect(host.textContent).toContain('missing');
});
