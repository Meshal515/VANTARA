import { readFileSync } from 'node:fs';
import { parseHTML } from 'linkedom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { homeStyleOf, patchAppearance, readAppearance } from './appearance.js';
import { DEPTH_SPECS, layerValue } from './depth.js';
import { heroDots, heroSideButtons, mountHomeDepth, portraitHero, refreshHomeLooks, releaseHomeLooks } from './home-look.js';

const memory = (m = new Map()) => ({ getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) });
const el = (tag, cls = '', text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
const frames = () => new Promise((r) => setTimeout(r, 60));
beforeEach(() => { vi.stubGlobal('document', parseHTML('<html><head></head><body></body></html>').document); vi.stubGlobal('requestAnimationFrame', (f) => setTimeout(f, 1)); vi.stubGlobal('window', { innerHeight: 800, scrollY: 0, addEventListener() {}, removeEventListener() {} }); vi.stubGlobal('localStorage', memory()); vi.stubGlobal('matchMedia', (q) => ({ matches: q.includes('max-width: 699px') })); });
afterEach(() => { releaseHomeLooks(); vi.unstubAllGlobals(); });

it('السينمائي هو الأساس، والهادي اختيار يُحفظ ولا يغيّر شيئًا آخر في المظهر', () => {
  const s = memory();
  expect(homeStyleOf(readAppearance(s))).toBe('cinematic');
  patchAppearance(() => ({ pureBlack: false, accent: { anime: 'gold' } }), s);
  patchAppearance(() => ({ home: 'calm' }), s);
  expect(readAppearance(s)).toMatchObject({ home: 'calm', pureBlack: false, accent: { anime: 'gold' } });
  patchAppearance(() => ({ home: 'cinematic' }), s);
  expect(homeStyleOf(readAppearance(s))).toBe('cinematic');
});

it('المشهد وهو يميل ويبتعد يبقى أعرض من الشاشة: لا حافة سوداء على جانبيه عند حده السفلي', () => {
  for (const [key, spec] of Object.entries(DEPTH_SPECS.home)) for (const l of spec.filter((x) => x.s)) for (let t = 0; t <= 1; t += 0.1) {
    const z = l.z[0] + (l.z[1] - l.z[0]) * t;
    const s = l.s[0] + (l.s[1] - l.s[0]) * t;
    expect((l.p / (l.p - z)) * s, `${key} ${t}`).toBeGreaterThanOrEqual(1);
    expect(layerValue(l, t, 500).transform).toContain('rotateX');
  }
});

it('العمق في كل المقاسات بأرقام تناسبها، ويتبدل مع الاختيار، والبنر الذي يبني نفسه من جديد يُستدعى', async () => {
  const home = el('div'); home.id = 'animeHome';
  const hero = el('section', 'ah-hero'); hero.append(el('div', 'ah-art'), el('div', 'ah-lift')); home.append(hero); document.body.append(home);
  const css = () => document.getElementById('home-depth-anime').textContent;
  mountHomeDepth('anime', hero, () => true); await frames();
  expect(css()).toContain('.v35 #animeHome .ah-hero .ah-lift');
  const phone = css();
  vi.stubGlobal('matchMedia', () => ({ matches: false })); refreshHomeLooks(); await frames();
  expect(css()).toContain('.ah-art');
  expect(css()).not.toBe(phone);
  // «المتوسّع» حركته اتساعه، لا نسخة من عمق السينمائي
  patchAppearance(() => ({ home: 'calm' })); refreshHomeLooks(); await frames();
  expect(css()).toBe('');
  const again = vi.fn();
  mountHomeDepth('anime', hero, () => true, again); await frames(); refreshHomeLooks();
  expect(again).toHaveBeenCalledTimes(1);
});

it('زر «قائمتي» يقول حاله بعد كل ضغطة', () => {
  let on = false;
  const [list] = heroSideButtons({ el, glyph: (n) => `<i>${n}</i>`, name: 'قائمتي', isOn: () => on, toggle: () => { on = !on; }, details() {} });
  expect([list.getAttribute('aria-pressed'), list.textContent]).toEqual(['false', 'plus']);
  list.click();
  expect([list.getAttribute('aria-pressed'), list.textContent]).toEqual(['true', 'check']);
});

it('النقاط: المختار واحد دائمًا، وسبع على الأكثر، وعمل واحد بلا نقاط', () => {
  const dots = heroDots(el);
  const at = () => [dots.node.children.length, [...dots.node.children].findIndex((n) => n.className === 'on')];
  dots.set(2, 5); expect(at()).toEqual([5, 2]);
  dots.set(19, 20); expect(at()).toEqual([7, 6]);
  dots.set(0, 1); expect(dots.node.children.length).toBe(0);
});

it('الغلاف الطولي للسينمائي على الجوال وحده', () => {
  expect(portraitHero()).toBe(true);
  patchAppearance(() => ({ home: 'calm' }));
  expect(portraitHero()).toBe(false);
  patchAppearance(() => ({ home: 'cinematic' }));
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  expect(portraitHero()).toBe(false);
});

it('قاعدة المالك: المانجا أيقونتها قراءة، والتشغيل للأنمي والسينما وحدهما', () => {
  const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
  for (const p of ['./shell/manga-banner.js', './shell/work-page.js', './shell/work-bar.js', './shell/mark-chapters.js', './shell/chapter-translation.js', './manga-work.js', './reader.js', './frame-viewer.js']) {
    expect(read(p), p).not.toMatch(/glyph\('play'|M8 6\.5v11/);
  }
  expect(read('./shell/manga-banner.js')).toContain("glyph('manga'");
  expect(read('./shell/preview-sheet.js')).toMatch(/reads \? 'manga' : 'play'/);
});
