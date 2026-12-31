import { parseHTML } from 'linkedom';
import { expect, it, vi } from 'vitest';
import { createMangaBanner } from './manga-banner.js';
import { createCinemaHero } from '../cinema/hero.js';

// قرار المالك (31 ديسمبر 2026): زر البنر في الأقسام الثلاثة يفتح بطاقة العمل، ومنها يبدأ. كان يقفز إلى الفصل أو السيرفرات
const page = () => { const { document } = parseHTML('<html><body></body></html>'); return (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; }; };

it('«اقرأ الآن» في بنري المانجا يفتح بطاقة العمل ولا يدخل الفصل', () => {
  const openWork = vi.fn(), el = page(), work = { id: 'ext:1', genres: [], title: { romaji: 'Berserk' } }, node = el('div');
  const banner = createMangaBanner({ STATUS_AR: {}, el, genreAr: (g) => g, libraryEntry: () => null, descriptorOf: () => ({}), mountImage: async () => null, openWork, sync: {}, titleOf: (w) => w.title.romaji, toast() {}, currentPage: () => 'home', q: () => node, root: node, state: { heroItems: [], heroIndex: 0 } });
  const read = banner.linesOf(work).acts.querySelector('.mg-read');
  expect(read.textContent).toBe('اقرأ الآن');
  read.onclick();
  expect(openWork.mock.calls).toEqual([[work]]);
});

it('«شاهد» في بنر السينما كذلك، ولا يشغّل', () => {
  const openWork = vi.fn(), el = page(), film = { id: 'tt1', type: 'movie', title: 'Dune', genres: [], background: 'https://x/b.jpg' };
  vi.stubGlobal('document', el('div').ownerDocument);
  vi.stubGlobal('localStorage', { getItem: () => null, setItem() {} });
  try {
    const button = (cls, html, run) => { const b = el('button', cls); b.innerHTML = html; b.onclick = run; return b; };
    const hero = createCinemaHero({ HERO_FULL_BLEED: false, HERO_SECONDS: 8, deps: { currentPage: () => 'home' }, el, facts: () => el('div'), image: () => el('img'), inList: () => false, openWork, opener: (b) => b, q: () => el('div'), titleMark: () => el('h2'), toast() {}, toggleList() {}, button, genreAr: (g) => g, state: { hero: {} } });
    const play = hero.billboard([film]).querySelector('.cn-btn--play');
    expect(play.textContent).toBe('شاهد');
    play.onclick();
    expect(openWork.mock.calls).toEqual([[film]]);
  } finally { vi.unstubAllGlobals(); }
});
