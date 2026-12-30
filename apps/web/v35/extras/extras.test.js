/** قاعدة المالك (31 ديسمبر 2026): كل ميزة نضيفها تُطفأ أو تُحذف ولا يبقى منها شيء ولا ينكسر شيء. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { parseHTML } from 'linkedom';
import '../../lib/tune/index.js';
import { setPref } from '../../lib/prefs.js';
import { fetchMalEpisodes } from '../../lib/anime-meta.js';
import { EXTRAS, mountExtras } from './index.js';
import { leftLine, spanAr } from './left.js';

let document, root, tick, seen;
const ROW = (n, cls = '') => `<button class="er ${cls}" data-ep="${n}"><div class="th"><img></div><span class="tx"><b>${n}. اسم</b></span></button>`;
beforeEach(async () => {
  const watchers = [];
  tick = () => watchers.forEach((w) => w());
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {} });
  vi.stubGlobal('requestAnimationFrame', (fn) => { fn(); return 1; });
  vi.stubGlobal('MutationObserver', class { constructor(fn) { this.fn = fn; } observe() { watchers.push(this.fn); } disconnect() { watchers.splice(watchers.indexOf(this.fn), 1); } });
  ({ document } = parseHTML(`<html><head></head><body><div class="v35"><section id="anime"><div class="aw-eps-titles"><h2>الحلقات</h2></div>${ROW(1, 'seen')}${ROW(2, 'cur')}${ROW(3)}</section><section id="cinema"></section></div></body></html>`));
  root = document.querySelector('.v35');
  seen = { unseen: 12, minutes: 24, started: true };
  await fetchMalEpisodes(77, 1, { fetchImpl: async () => ({ ok: true, json: async () => ({ data: [{ mal_id: 1, title: 'a' }, { mal_id: 2, title: 'b', recap: true }, { mal_id: 3, title: 'c', filler: true }] }) }) });
});
afterEach(() => { for (const x of EXTRAS) setPref(`extra.${x.id}`, x.on); vi.unstubAllGlobals(); });
const mount = () => mountExtras({ root, works: { anime: () => ({ idMal: 77, left: () => seen }), cinema: () => null } });
const marks = () => [...root.querySelectorAll('.er')].map((r) => r.querySelector('.ex-mark')?.textContent ?? '');

it('الحشو والملخص يُعلَّمان من رد MAL نفسه، و«كم باقي» يتبع ما شاهدته، ولا يتكرر شيء عند كل تغيير', () => {
  const stop = mount();
  tick(); tick();
  expect(marks()).toEqual(['', 'ملخص', 'حشو']);
  expect([...root.querySelectorAll('.ex-left')].map((n) => n.textContent)).toEqual(['باقي لك 12 حلقة، نحو 4 ساعات و50 دقيقة']);
  seen = { ...seen, unseen: 0 }; tick();
  expect(root.querySelector('.ex-left')).toBeNull();
  stop();
});

it('إطفاء كل ميزة يعيد الصفحة حرفًا بحرف كما كانت، وتشغيلها يعيدها', () => {
  const before = document.documentElement.outerHTML, stop = mount();
  for (const x of EXTRAS) setPref(`extra.${x.id}`, true);
  tick();
  expect(root.hasAttribute('data-shield')).toBe(true);
  expect(document.documentElement.outerHTML).not.toBe(before);
  for (const x of EXTRAS) setPref(`extra.${x.id}`, false);
  expect(document.documentElement.outerHTML).toBe(before);
  setPref('extra.filler', true);
  expect(marks()).toEqual(['', 'ملخص', 'حشو']);
  stop();
  expect(document.documentElement.outerHTML).toBe(before);
});

it('حذف أي ميزة لا يكسر غيرها: كل واحدة تعمل وحدها، ولا يستوردها ملف خارج السجل', () => {
  for (const x of EXTRAS) { setPref(`extra.${x.id}`, true); const stop = mountExtras({ root, works: { anime: () => ({ idMal: 77, left: () => seen }), cinema: () => null } }, [x]); tick(); stop(); }
  const dir = new URL('../../', import.meta.url).pathname;
  const files = readdirSync(dir, { recursive: true }).map(String).filter((f) => f.endsWith('.js') && !f.includes('.test.') && !f.includes('server-bundle') && !f.startsWith('v35/extras/') && f !== 'sw.js');
  const users = files.filter((f) => /extras\/(?:filler|left|shield|pages)\.js/.test(readFileSync(dir + f, 'utf8')));
  expect(users).toEqual([]);
});

it('العدد والوقت بعربية صحيحة، ولا سطر لمن لم يبدأ أو أنهى', () => {
  expect([spanAr(22), spanAr(60), spanAr(130), spanAr(24 * 60)]).toEqual(['20 دقيقة', 'ساعة', 'ساعتان و10 دقيقة', '24 ساعة']);
  expect(leftLine({ unseen: 1, minutes: 24, started: true })).toBe('باقي لك حلقة واحدة، نحو 25 دقيقة');
  expect([leftLine({ unseen: 5, minutes: 24, started: false }), leftLine({ unseen: 0, minutes: 24, started: true })]).toEqual(['', '']);
  expect(leftLine({ unseen: 3, minutes: null, started: true })).toBe('باقي لك 3 حلقات');
});
