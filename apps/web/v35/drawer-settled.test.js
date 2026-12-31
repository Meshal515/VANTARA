import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { createDrawerNav } from './shell/drawer-nav.js';

// كانت بنود القائمة تدخل بظهور ثانٍ فوق انزلاقها (خمس حركات 500ms)، ومعه علامة data-settled تمنع تكراره. حُذف الاثنان
// (المالك، 31 ديسمبر 2026: حركة واحدة في اللحظة)
it('the drawer moves as one piece: nothing inside it has an entrance of its own', () => {
  const css = readFileSync(new URL('./core.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const own = [...css.matchAll(/([^{}@;]+)\{([^{}]*)\}/g)].filter(([, sel, body]) => /\.drawer-(scroll|footer|head|group)/.test(sel) && /(?<![\w-])animation\s*:/.test(body));
  expect(own.map(([, sel]) => sel.trim())).toEqual([]);
});

it('a choice that opens a sheet closes the drawer; one that opens a page leaves it to the page transition', async () => {
  const closed = [];
  let open = true;
  const close = (o) => { if (!open) return false; open = false; closed.push(o?.withPage ? 'with the page' : 'as a drawer'); return true; };
  const nav = createDrawerNav({ currentPage: () => 'home', closeDrawer: close, showPage: () => close({ withPage: true }), confirmSwitchAccount: () => {}, state: {}, sync: {}, deps: {}, drawerGroups: [], el: () => null, q: () => null,
    downloadsUI: { open: async () => { await null; close({ withPage: true }); } } });
  for (const key of ['insights', 'switchAccount', 'downloads']) { open = true; nav.drawerNavigate(key); await Promise.resolve(); await new Promise((r) => { setTimeout(r); }); }
  expect(closed).toEqual(['with the page', 'as a drawer', 'with the page']);
});

it('the wide rail shows that more items are below instead of hiding them silently', () => {
  const css = readFileSync(new URL('./wide.css', import.meta.url), 'utf8');
  expect(css).toContain('.v35 .drawer .drawer-scroll::-webkit-scrollbar { display: block; width: 4px; }');
});
