import { readFileSync } from 'node:fs';
import { parseHTML } from 'linkedom';
import { expect, it } from 'vitest';
import { createDrawerNav } from './shell/drawer-nav.js';

it('a drawer rebuilt while open keeps its items on screen: the entry animation belongs to opening only', () => {
  const { document, Image } = parseHTML('<div id="drawerBackdrop"><div id="drawerContent"></div><div id="drawerMe"></div><div id="drawerVersion"></div><div id="drawerFooter"></div></div>');
  const previous = { document: globalThis.document, Image: globalThis.Image };
  Object.assign(globalThis, { document, Image });
  try {
    const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text) n.textContent = text; return n; };
    const ctx = {
      q: (id) => document.getElementById(id), el, root: { dataset: { section: 'manga' } }, me: () => 'u',
      sync: { rows: () => [], user: { username: 'qa' }, localMode: false }, deps: {}, state: {},
      drawerGroups: [['', [['الرئيسية', 'home', 'home']]], ['', [['الإعدادات', 'settings', 'settings']]]],
      avatarNode: () => el('span'), currentPage: () => 'home', syncLocalBottomNav: () => {}, mediaUrl: (x) => x,
    };
    const nav = createDrawerNav(ctx);
    const scroll = document.getElementById('drawerContent');
    nav.buildDrawer(); // يُبنى قبل أن يُضاف open: الفتح يتحرك
    expect(scroll.hasAttribute('data-settled')).toBe(false);
    document.getElementById('drawerBackdrop').classList.add('open');
    nav.buildDrawer(); // تبديل القسم والقائمة مفتوحة
    expect(scroll.hasAttribute('data-settled')).toBe(true);
    document.getElementById('drawerBackdrop').classList.remove('open');
    nav.buildDrawer(); // الفتح التالي يتحرك من جديد
    expect(scroll.hasAttribute('data-settled')).toBe(false);
  } finally {
    Object.assign(globalThis, previous);
  }
  expect(readFileSync(new URL('./core.css', import.meta.url), 'utf8')).toContain('.drawer-scroll[data-settled] > * { animation: none; }');
});

it('the wide rail shows that more items are below instead of hiding them silently', () => {
  const css = readFileSync(new URL('./wide.css', import.meta.url), 'utf8');
  expect(css).toContain('.v35 .drawer .drawer-scroll::-webkit-scrollbar { display: block; width: 4px; }');
});
