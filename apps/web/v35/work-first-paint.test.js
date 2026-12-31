import { readFileSync } from 'node:fs';
import { parseHTML } from 'linkedom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mergeChapters } from '../lib/catalog.js';
import { _resetPending, chapterKeyOf, chapterReader, isChapterRead, mainChapters, startChapter } from './reading.js';
import { mountDepth } from './depth.js';

/** ما يُبنى عند فتح عمل (المالك، 31 ديسمبر 2026: «أضغط وبعد أجزاء من الثانية يدخلني»). renderChapters تُشغَّل كما هي من shell.js. */
const shell = readFileSync(new URL('./shell.js', import.meta.url), 'utf8');
const cut = (name) => { const a = shell.indexOf(`\n  function ${name}(`); return shell.slice(a + 1, shell.indexOf('\n  }\n', a) + 5); };

afterEach(() => { vi.unstubAllGlobals(); _resetPending(); });

describe('قائمة الفصول', () => {
  const chapters = Array.from({ length: 120 }, (_, i) => ({ number: 120 - i, sourceId: 's', chapter: { url: `/c/${120 - i}`, name: `الفصل ${120 - i}`, chapterNumber: 120 - i } }));
  let document, state, later, render;
  const q = (id) => document.getElementById(id);
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
  const skeleton = () => { const list = el('div', 'mw-chs'); list.setAttribute('aria-busy', 'true'); for (let i = 0; i < 8; i += 1) list.append(el('div', 'mw-ch mw-ch--skel')); q('chapterPanel').replaceChildren(list); };
  beforeEach(() => {
    ({ document } = parseHTML('<html><body><section id="detail"><span id="chapterCount"></span><button id="chapterSort"><span></span></button><div id="chapterPanel"></div></section></body></html>'));
    vi.stubGlobal('document', document);
    state = { chapterSource: null, chapterNewestFirst: true, chapterShown: 60, chapterQuery: '', detailLook: 'gallery' };
    later = [];
    const deps = {
      q, el, state, later, chapterReader, isChapterRead, chapterKeyOf, mainChapters, startChapter, sync: { user: { userId: 'u' }, row: () => null, rows: () => [] },
      chapterMessage() {}, setReadCta() {}, editionRows: () => [], continueRow: () => null, available: () => false, warmChapter() {}, readerEngine: null, paintProgress() {}, paintStats() {},
      visibleRows: (w) => w._chapters, countMainChapters: (r) => r.length, countLabel: (n) => String(n), lookIs: () => false, glyph: () => '', matchChapters: (r) => r, CHAPTER_BATCH: 60,
      chapterRow: (_w, r) => { const n = el('div', 'mw-ch'); n.dataset.n = r.number; return n; }, monthOf: () => null, reopening: false, FIRST_ROWS: () => 10,
      whenArrived: (_p, fn) => later.push(fn), idle: (fn) => later.push(fn), afterMotion: (_p, fn) => fn(), motionActive: () => false, currentPage: () => 'detail', workShown: () => false, settleIn() {}, redraw: (_h, fn) => fn(), rowsInGroup: () => [], paintRanges() {},
    };
    const body = cut('renderChapters').replaceAll('FIRST_ROWS()', 'first$()').replaceAll('FIRST_ROWS', 'first$()');
    render = new Function(...Object.keys(deps), 'first$', `${body}; return renderChapters;`)(...Object.values(deps), () => 10);
  });

  it('أول دفعة تملأ الشاشة، وبعد الوصول تكتمل الستون: ما بين العاشر والستين لا يضيع', () => {
    skeleton();
    render({ id: 'ext:a', _chapters: chapters });
    expect(document.querySelectorAll('#chapterPanel .mw-ch').length).toBe(10);
    for (const fn of later.splice(0)) fn();
    const rows = [...document.querySelectorAll('#chapterPanel .mw-ch')];
    expect(rows.length).toBe(60); // كانت تبقى عشرة، وزر «اعرض 60 أخرى» تحتها يبدأ من الحادي والستين
    expect(rows.at(-1).dataset.n).toBe('61');
  });

  it('عمل يُفتح مرة ثانية: الفصول تحل محل الهيكل، ولا يُحسب الهيكل فصولًا مرسومة', () => {
    const w = { id: 'ext:a', _chapters: chapters };
    skeleton(); render(w); for (const fn of later.splice(0)) fn();
    skeleton(); render({ ...w }); // الرجوع ثم الفتح: صفحة جديدة بهيكلها، والفصول نفسها
    expect(document.querySelector('#chapterPanel .mw-ch--skel')).toBeNull();
    expect(document.querySelectorAll('#chapterPanel .mw-ch').length).toBeGreaterThanOrEqual(10);
  });
});

it('هل الفصل مقروء؟ مراجع العمل تُقرأ مرة لقائمة كاملة، والجواب نفسه', () => {
  const marks = { 'u/ext:a#n:3': { read: 1, updated_at: 5 }, 'u/ext:old#n:4': { read: 1, updated_at: 9 }, 'u/ext:a#n:4': { read: 0, updated_at: 2 }, 'u/ext:a#n:7.099999904632568': { read: 1, updated_at: 1 } };
  const sync = { user: { userId: 'u' }, row: (_t, k) => marks[k] ?? null };
  const refsOf = vi.fn(() => ['ext:a', 'ext:old']);
  const read = chapterReader(sync, 'ext:a', { refsOf });
  const keys = ['ext:a#n:3', 'ext:a#n:4', 'ext:a#n:5', 'ext:a#n:7.1', 'ext:b#n:3'];
  expect(keys.map(read)).toEqual([true, true, false, true, false]);
  expect(refsOf).toHaveBeenCalledTimes(1);
  expect(keys.map((k) => isChapterRead(sync, 'ext:a', k, { refsOf }))).toEqual([true, true, false, true, false]);
});

it('دمج فصول مصدرين لا يطبّع أسماء الفصل نفسه في المصدر الثاني', () => {
  let asked = 0;
  const list = (src) => Array.from({ length: 40 }, (_, i) => ({ url: `/${src}/${i}`, chapterNumber: i + 1, get name() { asked += 1; return `الفصل ${i + 1}`; } }));
  const rows = mergeChapters([{ sourceId: 'a', manga: { url: 'a' }, chapters: list('a') }, { sourceId: 'b', manga: { url: 'b' }, chapters: list('b') }]);
  expect(rows.length).toBe(40);
  expect(asked).toBe(0); // كان 80: ثلث وقت الفتح لعمل بمئات الفصول
});

it('عمق الصفحة: الورقة نفسها لا تُكتب مرتين، والصفحة المخفية تبدأ بآخر مدى قيس لا بمئتين تخمينًا', () => {
  const { document } = parseHTML('<html><head></head><body><section id="detail" class="page"><div class="detail-glow"></div><div class="detail-head"><div class="detail-cover"></div></div></section></body></html>');
  vi.stubGlobal('document', document);
  vi.stubGlobal('window', { innerHeight: 800, scrollY: 0, addEventListener() {}, removeEventListener() {} });
  vi.stubGlobal('innerHeight', 800); vi.stubGlobal('innerWidth', 390);
  vi.stubGlobal('getComputedStyle', () => ({ animationName: 'none' }));
  vi.stubGlobal('requestAnimationFrame', () => 0);
  let seen = [];
  vi.stubGlobal('ResizeObserver', class { constructor(fn) { seen.push(fn); } observe() {} disconnect() {} });
  const hero = document.querySelector('.detail-glow');
  let height = 0;
  const open = () => { seen = []; return mountDepth('manga', 'page', { hero, scope: '#detail', styleId: 't-depth', prefix: 'mw', hostOf: () => document.querySelector('#detail'), spanOf: () => height, active: () => true }); };
  open();
  const tag = document.getElementById('t-depth');
  height = 512; seen[0](); // ظهرت وقيست
  const css = tag.textContent;
  expect(css).toContain('0px 512px');
  let writes = 0;
  const own = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(Object.getPrototypeOf(tag)), 'textContent') ?? { get() { return css; } };
  Object.defineProperty(tag, 'textContent', { configurable: true, get: () => own.get.call(tag), set() { writes += 1; } });
  height = 0; open(); // فتحة ثانية وهي مخفية: لا مقاس، والورقة هي هي
  expect(writes).toBe(0);
});
