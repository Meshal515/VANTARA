// وصل تبديل الأقسام (بلاغ المالك، 30 ديسمبر 2026): لا شيء يخفت ثم يرجع، ولا يخلو مكانه، ولا يقفز.
// القياس بعين المستخدم على المتصفح: tools/ui-qa/transition-judge.mjs section
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseHTML } from 'linkedom';
import * as dockModule from './dock.js';
import { createSectionSwitcher } from './shell/section-switcher.js';

const { T, createCrossfade, createDock, createLayers } = dockModule;
const SCRIM = dockModule.SCRIM ?? 0.45;
const css = readFileSync(new URL('./core.css', import.meta.url), 'utf8');
let clock, frames, timers;
const saved = {};
const tick = (ms) => {
  const end = clock + ms;
  while (clock < end) {
    clock = Math.min(end, clock + 16);
    for (const f of frames.splice(0)) f(clock);
    for (const t of [...timers]) if (t.at <= clock) { timers.delete(t); t.fn(); }
  }
};
beforeEach(() => {
  for (const k of ['requestAnimationFrame', 'performance', 'setTimeout', 'clearTimeout', 'matchMedia', 'document', 'scrollTo', 'scrollY', 'requestIdleCallback', 'innerWidth', 'innerHeight']) saved[k] = globalThis[k];
  clock = 0; frames = []; timers = new Set();
  globalThis.requestAnimationFrame = (f) => frames.push(f);
  globalThis.performance = { now: () => clock };
  globalThis.setTimeout = (fn, ms) => { const t = { fn, at: clock + ms }; timers.add(t); return t; };
  globalThis.clearTimeout = (t) => timers.delete(t);
  globalThis.matchMedia = () => ({ matches: false });
  globalThis.scrollY = 0;
  globalThis.scrollTo = ({ top }) => { globalThis.scrollY = top; };
  globalThis.document = parseHTML('<html dir="rtl"><body><section id="home"><header class="header"><span id="word"></span></header><div id="m"></div><div id="a" hidden></div><div id="c" hidden></div></section></body></html>').document;
});
afterEach(() => { for (const [k, v] of Object.entries(saved)) if (v === undefined) delete globalThis[k]; else globalThis[k] = v; });

const views = () => ({ manga: document.getElementById('m'), anime: document.getElementById('a'), cinema: document.getElementById('c') });
const host = () => document.getElementById('home');
const dimOf = (v) => Number(v.querySelector(':scope > .layer-dim')?.style.opacity ?? 0);

describe('ستار المبدّل يغادر مع القسم الخارج', () => {
  for (const [from, to] of [['cinema', 'anime'], ['manga', 'cinema'], ['anime', 'manga'], ['manga', 'anime']]) {
    it(`${from} ← ${to}: الخارج لا يضيء وهو يغادر، والداخل يضيء مرة واحدة ولا يخفت، والترويسة تعود مضيئة بتقدّم الحركة`, () => {
      const v = views();
      for (const id of Object.keys(v)) v[id].hidden = id !== from;
      const layers = createLayers({ views: v, host: host(), current: from });
      layers.go(to, { dim: SCRIM });
      const header = host().querySelector('.header');
      const old = [], fresh = [], top = [];
      for (let t = 0; t < T.enter - 20; t += 16) { tick(16); old.push(dimOf(v[from])); fresh.push(dimOf(v[to])); top.push(Number(header.style.opacity)); }
      expect(Math.min(...old)).toBeGreaterThanOrEqual(SCRIM - 0.001);
      expect(fresh.every((d, i) => i === 0 || d <= fresh[i - 1] + 0.001)).toBe(true); // ينكشف ولا يعتم بعد أن ظهر
      expect(fresh.at(-1)).toBeLessThan(0.05);
      expect(top[0]).toBeLessThan(0.62);
      expect(top.every((o, i) => i === 0 || o >= top[i - 1])).toBe(true);
      tick(400);
      expect(header.style.opacity).toBe('');
      expect(document.querySelector('.layer-dim')).toBeNull();
    });
  }
  it('اختيار ثانٍ في منتصف الأول: العائد يضيء من عتمته تدريجًا، لا في إطار', () => {
    const v = views();
    const layers = createLayers({ views: v, host: host(), current: 'manga' });
    layers.go('anime', { dim: SCRIM });
    tick(200);
    const before = dimOf(v.manga);
    layers.go('manga');
    tick(16);
    expect(Math.abs(dimOf(v.manga) - before)).toBeLessThan(0.08);
    tick(900);
    expect(layers.section).toBe('manga');
  });
  it('العتمة فوق ما يُرى من طبقة نازلة، لا فوق أعلاها الذي مُرِّر', () => {
    const v = views();
    globalThis.scrollY = 640;
    const layers = createLayers({ views: v, host: host(), current: 'manga' });
    layers.go('anime', { dim: SCRIM });
    expect(v.manga.querySelector(':scope > .layer-dim').style.translate).toBe('0 640px');
  });
});

describe('الشريط يسلّم ستاره', () => {
  const mount = () => {
    document.body.innerHTML = '<div id="scrim" hidden></div><nav class="dock brand-dock" id="bar"><div class="dock-cap dock-cap--nav"><div class="cap-body"><button class="nav" data-page="home"></button></div><button class="dock-opt" data-arg="manga"></button></div><div class="dock-cap dock-cap--switch"><button class="dock-switch"></button><button class="dock-opt" data-arg="anime"></button></div><div class="dock-cap dock-cap--nav"><div class="cap-body"><button class="nav" data-page="library"></button></div><button class="dock-opt" data-arg="cinema"></button></div></nav>';
    const scrim = document.getElementById('scrim');
    return { scrim, dock: createDock({ bar: document.getElementById('bar'), scrim, current: 'manga' }) };
  };
  it('عتمته كاملة لحظة الاختيار ثم يغيب في الإطار نفسه ولا يعود أثناء إغلاق المبدّل', () => {
    const { scrim, dock } = mount();
    dock.open(); tick(600);
    expect(scrim.style.opacity).toBe('1.000');
    expect(dock.takeScrim()).toBeCloseTo(SCRIM);
    dock.close();
    for (let i = 0; i < 24; i += 1) { expect(Number(scrim.style.opacity)).toBe(0); tick(16); }
    expect(scrim.hidden).toBe(true);
    dock.open(); tick(600);
    expect(scrim.style.opacity).toBe('1.000');
  });
  it('الإغلاق بلا اختيار يبقى تلاشيًا', () => {
    const { scrim, dock } = mount();
    dock.open(); tick(600); dock.close(); tick(100);
    expect(Number(scrim.style.opacity)).toBeGreaterThan(0.1);
    expect(Number(scrim.style.opacity)).toBeLessThan(1);
  });
  it('عتمة الستار في الكود هي عتمته في core.css', () => {
    // القيمة رمز من لغة التصميم (tokens.css): تُقرأ من مصدرها
    const tokens = readFileSync(new URL('./tokens.css', import.meta.url), 'utf8');
    const token = /\.v35 \.dock-scrim \{[^}]*background: var\((--[\w-]+)\)/.exec(css)[1];
    expect(Number(new RegExp(`${token}: rgb\\(var\\(--ink\\) / ([\\d.]+)\\)`).exec(tokens)[1])).toBe(dockModule.SCRIM);
  });
});

it('اسم القسم: القديم والجديد معًا، ومجموعهما ثابت فلا يخلو مكانهما', () => {
  const fade = createCrossfade(document.getElementById('word'));
  for (let e = 0; e <= 1.0001; e += 0.05) {
    const sum = [...fade.frame('CINEMA', 'ANIME', e).values()].reduce((s, f) => s + Number(f.opacity), 0);
    expect(sum).toBeCloseTo(1, 2);
  }
});

it('رمز القسم في الشريط يتبدّل بتلاشٍ في خانة واحدة، لا يختفي في إطار', () => {
  expect(css).toMatch(/\.dock-section-icon \{ grid-area: 1 \/ 1;[^}]*transition: opacity 200ms/);
  expect(css).toMatch(/\.dock-section-icon\[hidden\] \{ display: grid !important; opacity: 0; \}/);
});

it('سحب إلى قسم تركته نازلًا: يدخل بموضعه، لا من أعلاه ثم يقفز', () => {
  const v = views();
  const layers = createLayers({ views: v, host: host(), current: 'manga' });
  globalThis.scrollY = 700;
  layers.go('anime'); tick(800);
  layers.drag('manga', 0);
  expect(v.manga.scrollTop).toBe(700);
});

describe('مبدّل الأقسام', () => {
  const make = (extra = {}) => {
    const root = document.body; root.dataset.section = 'manga';
    document.body.insertAdjacentHTML('beforeend', '<div id="scrim" hidden></div><nav id="bar"><button class="dock-switch"></button></nav>');
    const NAMES = { mangaHome: 'm', animeHome: 'a', cinemaHome: 'c', brandSection: 'word', dockScrim: 'scrim', bottomNav: 'bar' };
    const q = (id) => document.getElementById(NAMES[id] ?? id);
    const applySection = vi.fn((id) => { root.dataset.section = id; });
    const show = { show: vi.fn() };
    const ctx = { applySection, homeSection: () => ({ homeSnapshots: new Map() }), navTo: vi.fn(), refreshFriendsHero: vi.fn(), renderAllHome: vi.fn(), renderHome: vi.fn(), restartHero: vi.fn(), selectSection: vi.fn(), anime: show, cinema: show, currentPage: () => 'home', dockCtl: null, layers: null, q, root, writeSection: vi.fn(), nearWaiters: new Map(), ...extra };
    return { ctx, applySection, section: createSectionSwitcher(ctx) };
  };
  const pointer = (type, x) => Object.assign(new (document.defaultView.Event)(type, { bubbles: true }), { clientX: x, clientY: 0, pointerId: 1, button: 0 });
  it('السحب لا يلبّس التطبيق هوية القسم ولا رمزه قبل أن يُفلت، والإلغاء لا يلمسها، والطبقة تبدأ من مكانها', () => {
    globalThis.innerWidth = 400;
    const { ctx, applySection, section } = make();
    section.dock();
    const sw = document.querySelector('.dock-switch');
    sw.dispatchEvent(pointer('pointerdown', 100));
    sw.dispatchEvent(pointer('pointermove', 114));
    expect(ctx.layers.moving).toBe(true);
    expect(ctx.q('animeHome').style.transform).toContain('-100.000%'); // كانت تقفز بمسافة تمييز السحب
    sw.dispatchEvent(pointer('pointermove', 180));
    tick(200);
    expect(applySection).not.toHaveBeenCalled();
    sw.dispatchEvent(pointer('pointermove', 330));
    sw.dispatchEvent(pointer('pointerup', 330));
    tick(60);
    expect(applySection).toHaveBeenCalledWith('anime', { keepLabel: true });
    tick(900);
    expect(ctx.layers.section).toBe('anime');
  });
  it('أغلفة أول شاشة من القسم المجهّز تُطلب قبل دخوله، وما تحتها يبقى كسولًا', () => {
    globalThis.innerWidth = 400; globalThis.innerHeight = 800;
    globalThis.requestIdleCallback = (fn) => fn();
    const { ctx, section } = make();
    const at = (top) => () => ({ top, left: -400, right: -300, bottom: top + 100, width: 100, height: 100 });
    const home = document.getElementById('a');
    home.innerHTML = '<span class="near"><img loading="lazy"></span><span class="deep"><img loading="lazy"></span><span class="wait"></span>';
    home.getBoundingClientRect = () => ({ top: 0, left: -400, right: 0, bottom: 800, width: 400, height: 800 });
    home.querySelector('.near').getBoundingClientRect = at(300);
    home.querySelector('.deep').getBoundingClientRect = at(1900);
    home.querySelector('.wait').getBoundingClientRect = at(500);
    for (const img of home.querySelectorAll('img')) { img.complete = false; img.loading = 'lazy'; }
    const go = vi.fn();
    ctx.nearWaiters.set(home.querySelector('.wait'), go);
    section.sectionLayers().prepare();
    expect(home.querySelector('.near img').loading).toBe('eager');
    expect(home.querySelector('.deep img').loading).toBe('lazy');
    expect(go).toHaveBeenCalledOnce();
  });
});
