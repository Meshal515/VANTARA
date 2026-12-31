import { parseHTML } from 'linkedom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { addOwnCatalog, homePlan, patchHomeLayout, setRowVisible } from '../lib/home-layout.js';

const asked = vi.hoisted(() => []);
vi.mock('../lib/discover-feed.js', async (real) => ({ ...(await real()), browse: vi.fn(async (spec) => { asked.push(spec); return { items: [{ kind: 'anime', ref: 'anime:7', n: 7, title: 'ليل', cover: 'https://x.y/c.jpg', genres: [] }], hasNext: true }; }) }));
const { createHomeCatalogs } = await import('./home-catalogs.js');

let doc, seen, opened;
const el = (tag, cls, text) => { const n = doc.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
const settle = () => new Promise((r) => setTimeout(r, 0));
beforeEach(() => {
  doc = parseHTML('<html><body></body></html>').document;
  vi.stubGlobal('document', doc);
  seen = []; opened = []; asked.length = 0;
  vi.stubGlobal('IntersectionObserver', class { constructor(fn) { this.fn = fn; seen.push(this); this.nodes = []; } observe(n) { this.nodes.push(n); } unobserve() {} disconnect() {} });
  const m = new Map();
  vi.stubGlobal('localStorage', { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)) });
});
const home = (section = 'anime', extra = {}) => createHomeCatalogs({
  section, el, account: () => 'me', shaped: (shape, title, items) => { const s = el('section', `rail rail--${shape}`, title); s.dataset.n = String(items.length); return s; }, adapt: (x) => x, works: () => [], openCatalog: (spec, from) => opened.push([spec, from]), ...extra,
});
const row = (id) => { const n = el('section'); n.dataset.id = id; return [id, n]; };
const near = (n) => { for (const w of seen) if (w.nodes.includes(n)) w.fn([{ isIntersecting: true, target: n }]); };
const tile = (id, art = null) => patchHomeLayout('anime', 'me', (l) => ({ shapes: { ...l.shapes, [id]: 'tile' }, ...(art && { arts: { ...l.arts, [id]: art } }) }));

describe('الرئيسية بكتالوجاته', () => {
  it('من لم يضف شيئًا يرى صفوفه نفسها، ولا يُطلب شيء', () => {
    const built = [row('season'), row('top')];
    expect(home().arrange(homePlan('anime', 'me'), built)).toEqual(built.map(([, n]) => n));
    expect(asked).toEqual([]);
  });
  it('تصنيف أضافه صف باسمه، يُطلب حين يقترب منه، ورسم الرئيسية من جديد لا يطلبه ثانية', async () => {
    const id = addOwnCatalog('anime', 'me', { title: 'رعب', spec: { world: 'anime', genre: 'Horror' } });
    const h = home(), first = h.arrange(homePlan('anime', 'me'), [row('season')]).at(-1);
    expect([first.dataset.row, asked.length]).toEqual([id, 0]);
    near(first); await settle();
    expect([asked[0], first.querySelector('.rail--covers').textContent]).toEqual([{ world: 'anime', genre: 'Horror', title: 'رعب' }, 'رعب']);
    expect(h.arrange(homePlan('anime', 'me'), [row('season')]).at(-1)).toBe(first);
    expect(asked).toHaveLength(1);
  });
  // كانت تمرر مكان البلاطة لتطير صورتها إلى رأس الصفحة. لا شيء يطير بين صفحتين (المالك، 31 ديسمبر 2026)
  it('بلاطة: اسمها وصورتها، والضغط يفتح صفحتها بصورتها وبلا مصدر تطير منه', () => {
    tile('season', { src: 'https://x.y/s.webp', kind: 'image', from: 'link' });
    const [box] = home().arrange(homePlan('anime', 'me'), [row('season')]), b = box.querySelector('.hc-tile');
    expect([box.className, b.querySelector('.hc-name').textContent, b.querySelector('img').getAttribute('src')]).toEqual(['hc-row hc-row--one', 'الأفضل هذا الموسم', 'https://x.y/s.webp']);
    b.onclick();
    const [spec, ...rest] = opened[0];
    expect([spec.world, spec.title, spec.art.src, rest.filter(Boolean)]).toEqual(['anime', 'الأفضل هذا الموسم', 'https://x.y/s.webp', []]);
  });
  it('بلاطتان متجاورتان صف واحد، وصف بينهما يفرقهما', () => {
    tile('season'); tile('trending'); tile('top');
    const out = home().arrange(homePlan('anime', 'me'), ['season', 'trending', 'popular', 'top'].map(row));
    expect(out.map((n) => (n.classList.contains('hc-row') ? n.children.length : n.dataset.id))).toEqual([2, 'popular', 1]);
  });
  it('GIF يقف خارج الشاشة على لقطته ويعود حين يُرى، وSVG داخل img وحده', () => {
    tile('season', { src: 'https://x.y/a.gif', kind: 'gif', from: 'link' });
    const [box] = home().arrange(homePlan('anime', 'me'), [row('season')]), pic = box.querySelector('.hc-art'), img = pic.querySelector('img');
    const make = doc.createElement.bind(doc);
    doc.createElement = (t) => { const n = make(t); if (t === 'canvas') n.getContext = () => ({ drawImage() {} }); return n; };
    doc.body.append(box);
    Object.defineProperties(img, { naturalWidth: { value: 960 }, naturalHeight: { value: 540 } });
    img.dispatchEvent(new doc.defaultView.Event('load'));
    expect(pic.querySelector('canvas')).toBeTruthy();
    const watch = seen.find((w) => w.nodes.includes(pic));
    watch.fn([{ isIntersecting: false }]); expect(img.getAttribute('src')).toBeNull();
    watch.fn([{ isIntersecting: true }]); expect(img.getAttribute('src')).toBe('https://x.y/a.gif');
    expect(box.querySelectorAll('svg, object, embed, iframe')).toHaveLength(0);
  });
  it('بلاطة كتالوج إضافة لا تطلب إضافتها حتى تُفتح، ثم تفتحها بها', async () => {
    const key = JSON.stringify(['a1', 'anime', 'top']);
    setRowVisible('anime', 'me', key, true); tile(key, { name: 'أعلى الأنمي' });
    let lists = 0;
    const runtime = { ready: Promise.resolve(), registry: { list: () => { lists += 1; return [{ key: 'a1', name: 'Kitsu', protocol: 'stremio', catalogs: [{ type: 'anime', id: 'top', name: 'Top' }] }]; } } };
    const box = home('anime', { getRuntime: async () => runtime }).arrange(homePlan('anime', 'me'), []).at(-1);
    expect([box.querySelector('.hc-name').textContent, lists]).toEqual(['أعلى الأنمي', 0]);
    box.querySelector('.hc-tile').onclick(); await settle();
    expect(opened[0][0]).toMatchObject({ world: 'anime', title: 'أعلى الأنمي', note: 'Kitsu', addon: { key, id: 'top' } });
  });
  it('قائمة من مكتبته: بأعماله بلا طلب، وما ليس من هذا القسم لا يدخل', () => {
    addOwnCatalog('anime', 'me', { title: 'مفضلتي', spec: { shelf: 'favorite' } });
    const works = () => [{ kind: 'anime', ref: 'anime:1', title: 'أ' }, { kind: 'cinema', ref: 'cinema:tt1', title: 'ب' }];
    const box = home('anime', { works }).arrange(homePlan('anime', 'me'), []).at(-1);
    expect([box.querySelector('.rail').dataset.n, asked.length]).toEqual(['1', 0]);
  });
});
