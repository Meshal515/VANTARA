import { describe, it, expect, vi, beforeEach } from 'vitest';
import { parseHTML } from 'linkedom';
import { readFileSync } from 'node:fs';
import { mountWindowBar } from './window-bar.js';

const css = readFileSync(new URL('../v35/wide.css', import.meta.url), 'utf8');
const flush = () => new Promise((r) => setTimeout(r));
let tell, asked, document;
const bridge = (more = {}) => ({ ownFrame: true, windowControl: vi.fn(async ({ action }) => { asked.push(action); return { maximized: false, fullscreen: false }; }), onEvent: (fn) => { tell = fn; return () => {}; }, ...more });
beforeEach(() => { asked = []; ({ document } = parseHTML('<html><body><div id="root"></div></body></html>')); });

describe('أزرار نافذة ويندوز داخل فانتارا (1 يناير 2027)', () => {
  it('الإغلاق في الركن ثم التكبير ثم التصغير، وكل زر ينفّذ فعله باسمه', async () => {
    mountWindowBar({ bridge: bridge(), doc: document }); await flush();
    const buttons = [...document.querySelectorAll('.win-bar button')];
    expect(buttons.map((b) => b.getAttribute('aria-label'))).toEqual(['إغلاق', 'تكبير', 'تصغير']);
    buttons.forEach((b) => b.click());
    expect(asked).toEqual(['state', 'close', 'maximize', 'minimize']);
  });
  it('زر التكبير يقول ما سيفعله: «استعادة الحجم» لنافذة مكبّرة', async () => {
    mountWindowBar({ bridge: bridge(), doc: document }); await flush();
    const name = () => document.querySelector('[data-window="maximize"]').getAttribute('aria-label');
    tell({ type: 'window/state', maximized: true, fullscreen: false }); expect(name()).toBe('استعادة الحجم');
    tell({ type: 'window/state', maximized: false, fullscreen: false }); expect(name()).toBe('تكبير');
  });
  it('F11: الأزرار تختفي وكل شريط يرجع إلى مكانه الأصلي، والخروج يعيدها', async () => {
    mountWindowBar({ bridge: bridge(), doc: document }); await flush(); const root = document.documentElement;
    tell({ type: 'window/state', maximized: false, fullscreen: true }); expect(root.classList.contains('win-full')).toBe(true);
    tell({ type: 'window/state', maximized: false, fullscreen: false }); expect(root.classList.contains('win-full')).toBe(false);
    // كل قاعدة تزيح شيئًا مشروطة بأن النافذة ليست في ملء الشاشة
    const moves = css.split('}').filter((r) => r.includes('.win-own') && /margin|translate|top:|--safe-top|--win-pad/.test(r.split('{')[1] ?? ''));
    expect(moves.length).toBeGreaterThan(4);
    for (const rule of moves) expect(rule).toContain('.win-own:not(.win-full)');
  });
  it('لا تُركَّب فوق نافذة لها شريطها، ولا مرتين', async () => {
    expect(mountWindowBar({ bridge: bridge({ ownFrame: false }), doc: document })).toBe(null);
    mountWindowBar({ bridge: bridge(), doc: document }); mountWindowBar({ bridge: bridge(), doc: document });
    expect(document.querySelectorAll('.win-bar').length).toBe(1);
  });
  it('المقبض وحده يسحب النافذة، وهو أول الصفحة ليستثني ما بعده مكانه منه', () => {
    mountWindowBar({ bridge: bridge(), doc: document });
    expect(document.body.firstElementChild.className).toBe('win-grip');
    expect([...css.matchAll(/app-region: drag/g)].length).toBe(1);
  });
  it('النافذة تُسحب من أعلى أي صفحة ولو حجزت بطاقة نائمة مكان السحب الأصلي، وما يُضغط يبقى للضغط', async () => {
    mountWindowBar({ bridge: bridge(), doc: document }); await flush(); asked.length = 0;
    document.getElementById('root').innerHTML = '<div id="art"></div><button id="go"></button><div id="back" data-act="sheetBackdrop"></div>';
    const fire = (id, type, clientY) => { const e = new document.defaultView.Event(type, { bubbles: true }); Object.assign(e, { clientY, button: 0 }); document.getElementById(id).dispatchEvent(e); };
    fire('art', 'pointerdown', 12); fire('art', 'pointerup', 90); expect(asked).toEqual(['drag-start', 'drag-end']);
    asked.length = 0; fire('back', 'pointerdown', 12); fire('back', 'pointerup', 12); expect(asked).toEqual(['drag-start', 'drag-end']);
    asked.length = 0; fire('go', 'pointerdown', 12); fire('art', 'pointerdown', 60); fire('go', 'dblclick', 12); expect(asked).toEqual([]);
    fire('art', 'dblclick', 12); expect(asked).toEqual(['maximize']);
    asked.length = 0; document.documentElement.classList.add('win-full'); fire('art', 'pointerdown', 12); expect(asked).toEqual([]);
  });
});
