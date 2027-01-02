import { afterEach, expect, it, vi } from 'vitest';
import { parseHTML } from 'linkedom';
import { renderAddonsHub, nativePackage, cloudstreamContent, remoteType, langName } from './addons-hub.js';
import { glyph } from './icons.js';
import { createAddonRegistry } from '../addons/registry.js';
import { addonCopies } from '../addons/video.js';
import { createStore } from '../pwa/cache/store.js';

afterEach(() => { vi.unstubAllGlobals(); });
const tick = async (n = 12) => { for (let i = 0; i < n; i++) await new Promise((r) => setTimeout(r, 0)); };
function setup() {
  const { document, window } = parseHTML('<html><head></head><body><div class="v35"><section class="page" id="utility"><div class="page-top"><div class="page-top-right"><button data-act="goBack"></button></div><h1 id="utilityTitle">VANTARA</h1><div class="page-top-left"></div></div><div class="page-body" id="utilityBody"></div></section></div></body></html>');
  vi.stubGlobal('document', document); vi.stubGlobal('window', window);
  const store = new Map();
  vi.stubGlobal('localStorage', { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)) });
  window.innerWidth = 412;
  return { document, window, store };
}
const REPO = 'https://raw.githubusercontent.com/keiyoushi/extensions/repo';
function manga({ installed = [{ pkg: 'eu.ext.ar.teamx', name: 'Tachiyomi: Team X', version: '1.4.10', repo: REPO }] } = {}) {
  let inst = [...installed];
  const api = {
    list: vi.fn(async () => ({ repos: [{ url: REPO, name: 'keiyoushi' }], installed: inst })),
    add: vi.fn(async (url) => ({ repo: { url } })), remove: vi.fn(async () => ({})),
    extensions: vi.fn(async () => [
      { pkg: 'eu.ext.ar.teamx', name: 'Tachiyomi: Team X', version: '1.4.11', lang: 'ar', installed: '1.4.10', update: true },
      { pkg: 'eu.ext.ar.onma', name: 'Tachiyomi: Onma', version: '1.4.7', lang: 'ar', installed: null, update: false },
      { pkg: 'eu.ext.all.nsfwthing', name: 'Hentai Place', version: '1', lang: 'all', nsfw: true, installed: null },
      { pkg: 'eu.ext.all.plainadult', name: 'Plain Adult', version: '1', lang: 'all', nsfw: true, installed: null },
      { pkg: 'eu.ext.all.mangafire', name: 'Tachiyomi: MangaFire', version: '1.4', lang: 'all', nsfw: true, warning: 'MIXED', installed: null },
    ]),
    install: vi.fn(async (repo, pkg) => { inst = [...inst, { pkg, name: 'Onma', version: '1.4.7', repo }]; }),
    uninstall: vi.fn(async (pkg) => { inst = inst.filter((x) => x.pkg !== pkg); }),
  };
  return api;
}
const mount = (opts) => { const root = renderAddonsHub({ profile: 't', ...opts }); document.getElementById('utilityBody').replaceChildren(root); return root; };
const click = (el) => el.dispatchEvent(new window.Event('click', { bubbles: true, cancelable: true }));

it('يعرض المزوّدين الذين لهم محرك على هذا الجهاز فقط', async () => {
  setup();
  const root = mount({ registry: { list: () => [] }, repositories: manga() });
  await tick();
  const provs = [...root.querySelectorAll('.y-prov[data-y="prov"]')].map((x) => x.dataset.id);
  expect(provs).toEqual(['stremio', 'mihon']);
  expect(root.textContent).not.toContain('CloudStream');
  root.close();
});

it('بلا أي محرك (نسخة المتصفح للتتبع) يقول ذلك صراحة', async () => {
  setup();
  const root = mount({});
  await tick();
  expect(root.textContent).toContain('نسخة المتصفح للتتبع فقط');
  root.close();
});

// «بحثت عن مصادر مثل مانجا فاير، مانجا هير ما لقيتها أبدًا» (المالك، 2 يناير 2027): المختلط كان يُخفى كالإباحي
it('المتاحة تعرض المختلط ووظيفته مكتوبة، ويُعثر عليه بالبحث، والإباحي لا', async () => {
  setup();
  const root = mount({ repositories: manga(), initialState: { stack: [{ v: 'hub' }, { v: 'mihon' }], tab: { mihon: 'avail' } } });
  await tick(); await tick();
  const box = (root.querySelector('[data-y="q"]') ?? (click(root.querySelector('[data-y="search"]') ?? document.querySelector('[data-y="search"]')), document.querySelector('[data-y="q"]')));
  box.value = 'mangafire'; box.dispatchEvent(new window.Event('input', { bubbles: true }));
  await tick(); await tick();
  const rows = () => [...root.querySelectorAll('.y-avail-row')].map((n) => n.textContent.replace(/\s+/g, ' ').trim());
  expect(rows()).toHaveLength(1);
  expect(rows()[0]).toContain('MangaFire');
  expect(rows()[0]).toContain('مختلط، للإثراء');
  expect(root.textContent).not.toMatch(/Hentai|Plain Adult/);
  root.close();
});

it('Mihon: لا مفتاح تفعيل لأن المحرك لا يدعمه، والمتاحة تخفي محتوى الكبار', async () => {
  setup();
  const api = manga();
  const root = mount({ repositories: api, initialState: { stack: [{ v: 'hub' }, { v: 'mihon' }] } });
  await tick();
  expect(root.querySelector('[data-y="toggle"]')).toBeNull();
  expect(root.textContent).toContain('Team X');
  expect(root.textContent).not.toContain('Tachiyomi:');
  root.hub.A.tab('mihon|avail');
  expect(root.textContent).toContain('Onma');
  expect(root.textContent).not.toContain('Hentai');
  root.close();
});

it('التثبيت يمر على المحرك ويتأكد من حفظه قبل إعلان النجاح', async () => {
  setup();
  const api = manga();
  const changed = vi.fn();
  const root = mount({ repositories: api, onSourcesChanged: changed, initialState: { stack: [{ v: 'hub' }, { v: 'mihon' }], tab: { mihon: 'avail' } } });
  await tick();
  const btn = root.querySelector('[data-y="install"][data-id="mihon|eu.ext.ar.onma"]');
  expect(btn).toBeTruthy();
  expect(btn.innerHTML).toContain(/ d="([^"]+)"/.exec(glyph('download'))[1]); // رمز التنزيل من عائلة التطبيق
  click(btn);
  await tick(30);
  expect(api.install).toHaveBeenCalledWith(REPO, 'eu.ext.ar.onma');
  expect(root.hub.S.items.mihon.map((x) => x.id)).toContain('eu.ext.ar.onma');
  expect(root.hub.S.avail.mihon.map((x) => x.id)).not.toContain('eu.ext.ar.onma');
  root.close();
});

it('تثبيت لم يحفظه المحرك لا يُعلن ناجحًا', async () => {
  setup();
  const api = manga(); api.install = vi.fn(async () => {});
  const root = mount({ repositories: api, initialState: { stack: [{ v: 'hub' }, { v: 'mihon' }], tab: { mihon: 'avail' } } });
  await tick();
  click(root.querySelector('[data-y="install"]'));
  await tick(30);
  expect(root.hub.S.items.mihon.map((x) => x.id)).not.toContain('eu.ext.ar.onma');
  expect(document.querySelector('.y-toast').textContent).toContain('لم يؤكد المحرك');
  root.close();
});

it('CloudStream: المفتاح يستدعي enable، والفشل يعيده كما كان', async () => {
  setup();
  const cs = {
    list: async () => ({ repos: [], installed: [{ pkg: 'Akwam', name: 'Akwam', version: '3', enabled: true }] }),
    add: async () => ({}), remove: async () => ({}), extensions: async () => [], install: async () => {}, uninstall: async () => {},
    enable: vi.fn(async () => { throw new Error('رفض المحرك'); }),
  };
  const root = mount({ cloudstreamRepositories: cs, initialState: { stack: [{ v: 'hub' }, { v: 'cloudstream' }, { v: 'details', p: 'cloudstream', id: 'Akwam' }] } });
  await tick();
  const sw = root.querySelector('[data-y="toggle"]');
  expect(sw.getAttribute('aria-checked')).toBe('true');
  click(sw);
  await tick();
  expect(cs.enable).toHaveBeenCalledWith('Akwam', false);
  expect(root.hub.S.items.cloudstream[0].on).toBe(true);
  expect(root.querySelector('[data-y="toggle"]').getAttribute('aria-checked')).toBe('true');
  root.close();
});

it('Stremio: المفضّلة والتفعيل والحذف عبر السجل نفسه', async () => {
  setup();
  const rows = [{ key: 'tio', name: 'Torrentio', version: '1', capabilities: ['streams'], contentTypes: ['movie'], enabled: true, pinned: false }];
  const registry = {
    list: () => rows.map((r) => ({ ...r })), pin: vi.fn(async (k, v) => { rows[0].pinned = v; }), enable: vi.fn(async (k, v) => { rows[0].enabled = v; }),
    remove: vi.fn(async () => { rows.length = 0; }), connection: () => ({ manifestUrl: 'https://tio.example/manifest.json' }),
  };
  const root = mount({ registry, initialState: { stack: [{ v: 'hub' }, { v: 'stremio' }] } });
  await tick();
  await root.hub.A.pin('stremio|tio');
  expect(registry.pin).toHaveBeenCalledWith('tio', true);
  await root.hub.A.toggle('stremio|tio');
  expect(registry.enable).toHaveBeenCalledWith('tio', false);
  await root.hub.A.del('stremio|tio');
  expect(registry.remove).toHaveBeenCalledWith('tio');
  root.close();
});

it('تحديات الحماية: مربع في المزوّدين، والتحقق بضغطة المستخدم فقط', async () => {
  setup();
  let subscriber = null;
  const verification = { list: () => [{ host: 'Witanime.cyou', sourceName: 'Witanime', state: 'required' }], subscribe: (f) => { subscriber = f; return () => {}; }, begin: vi.fn(async () => ({ ok: true })) };
  const root = mount({ repositories: manga(), verification });
  await tick();
  expect(root.querySelector('[data-y="guard"]')).toBeTruthy();
  expect(verification.begin).not.toHaveBeenCalled();
  root.hub.A.guard();
  const verify = document.querySelector('.y-sheet [data-y="verify"]');
  expect(verify.dataset.id).toBe('witanime.cyou');
  click(verify);
  await tick();
  expect(verification.begin).toHaveBeenCalledWith('witanime.cyou');
  subscriber([]);
  await tick();
  expect(root.querySelector('[data-y="guard"]')).toBeNull();
  root.close();
});

it('مصدران من CloudStream على موقع واحد: صف لكل منهما، والزر يتحقق لصاحبه', async () => {
  setup();
  const rows = ['a', 'b'].map((x) => ({ host: 'site.example', kind: 'cloudstream', sourceId: `addon|cs3|${x}`, sourceName: `CS ${x}`, state: 'required' }));
  const verification = { list: () => rows, subscribe: () => () => {}, begin: vi.fn(async () => ({ ok: true })) };
  const root = mount({ repositories: manga(), verification });
  await tick();
  root.hub.A.guard();
  const buttons = [...document.querySelectorAll('.y-sheet [data-y="verify"]')];
  expect(buttons).toHaveLength(2);
  click(buttons[1]);
  await tick();
  expect(verification.begin).toHaveBeenCalledWith('site.example', { sourceId: 'addon|cs3|b' });
  root.close();
});

it('الرجوع داخل المدير أولًا، والإغلاق يعيد شريط القشرة كما كان', async () => {
  setup();
  const bar = document.querySelector('.page-top');
  const root = mount({ repositories: manga(), initialState: { stack: [{ v: 'hub' }, { v: 'mihon' }] } });
  // يُربط في المهمة الدقيقة نفسها، لا بمؤقت (كان 16ms فيفشل تحت ضغط CI)
  await Promise.resolve();
  expect(bar.classList.contains('y-bar')).toBe(true);
  await tick();
  expect(document.getElementById('utilityTitle').textContent).toBe('الإضافات');
  expect(root.back()).toBe(true);
  expect(root.hub.S.stack.length).toBe(1);
  expect(root.back()).toBe(false);
  expect(root.snapshot().stack).toEqual([{ v: 'hub' }]);
  root.close();
  expect(bar.classList.contains('y-bar')).toBe(false);
  expect(bar.getAttribute('style')).toBeNull();
  expect(document.querySelector('.page-top-left').innerHTML).toBe('');
});

it('لا أزرار بلا محرك: لا لون ثيم ولا إلغاء ولا نسب تقدّم مزيفة', async () => {
  setup();
  const api = manga();
  let release; api.install = vi.fn(() => new Promise((r) => { release = r; }));
  const root = mount({ repositories: api, initialState: { stack: [{ v: 'hub' }, { v: 'mihon' }], tab: { mihon: 'avail' } } });
  await tick();
  click(root.querySelector('[data-y="install"]'));
  await tick();
  const html = root.innerHTML + document.querySelector('.page-top').innerHTML;
  for (const fake of ['data-y="theme"', 'data-y="cancel"']) expect(html).not.toContain(fake);
  expect(root.textContent).not.toMatch(/\d+%/);
  expect(root.querySelector('.y-prog.ind')).toBeTruthy();
  release(); root.close();
});

it('المساعدات: هوية الحزمة، ونوع CloudStream بالأغلبية، ونوع إضافة الويب، واللغة', () => {
  expect(nativePackage({ sourceId: 'addon|cs3|Akwam' })).toBe('Akwam');
  expect(nativePackage({ internalName: 'Anime4up' })).toBe('Anime4up');
  expect(cloudstreamContent({ tvTypes: ['Movie', 'TvSeries', 'Anime'] })).toBe('cinema');
  expect(cloudstreamContent({ tvTypes: ['Anime', 'Movie'] })).toBe('anime');
  expect(remoteType({ capabilities: ['subtitles'] })).toBe('subs');
  expect(langName('pt-BR')).toBe('البرتغالية');
});

it('زر التثبيت متمركز بصريًا: مركز الحبر بين مركز الصندوق ومركز الثقل عند منتصف الشبكة', () => {
  const ys = [...glyph('download').matchAll(/M[-\d.]+ ([-\d.]+)l([^z]*)z/g)].flatMap(([, y0, body]) => { const d = body.match(/-?\d*\.?\d+/g).map(Number); let y = Number(y0); const out = [y]; for (let i = 1; i < d.length; i += 2) out.push(y += d[i]); return out; });
  const box = (Math.min(...ys) + Math.max(...ys)) / 2;
  expect(box).toBeLessThan(12.6);
  expect(box).toBeGreaterThan(11.2);
});

it('فتح الإضافة يمرر للقشرة السجل الذي يحتاجه createNativeCatalog (النوع والمخزن والمحتوى)', async () => {
  setup();
  const opened = vi.fn();
  const cs = {
    family: 'cloudstream',
    list: async () => ({ repos: [{ url: 'https://example.org/repo.json', name: 'r' }], installed: [{ pkg: 'Akwam', name: 'Akwam', version: '3', enabled: true, repo: 'https://example.org/repo.json' }] }),
    add: async () => ({}), remove: async () => ({}), install: async () => {}, uninstall: async () => {}, enable: async () => {},
    extensions: async () => [{ internalName: 'Akwam', name: 'Akwam', version: '3', tvTypes: ['Movie', 'TvSeries'], installed: '3' }],
  };
  const root = mount({ cloudstreamRepositories: cs, onOpenNativeSource: opened, initialState: { stack: [{ v: 'hub' }, { v: 'cloudstream' }] } });
  await tick(20);
  root.hub.A.enterSource('cloudstream|Akwam');
  expect(opened).toHaveBeenCalledTimes(1);
  const record = opened.mock.calls[0][0];
  expect(record).toMatchObject({ pkg: 'Akwam', kind: 'anime', content: 'cinema', _url: 'https://example.org/repo.json' });
  expect(record._store.family).toBe('cloudstream');
  root.close();
});

it('حزمة CloudStream تالفة (unreadable) تظهر بسببها وتُحذف، لا تختفي', async () => {
  setup();
  const cs = {
    list: async () => ({ repos: [], installed: [], unreadable: [{ pkg: 'Broken', error: 'PACKAGE_METADATA_UNREADABLE' }] }),
    add: async () => ({}), remove: async () => ({}), extensions: async () => [], install: async () => {}, enable: async () => {},
    uninstall: vi.fn(async () => ({ ok: true })),
  };
  const root = mount({ cloudstreamRepositories: cs, initialState: { stack: [{ v: 'hub' }, { v: 'cloudstream' }] } });
  await tick(20);
  const it0 = root.hub.S.items.cloudstream.find((x) => x.id === 'Broken');
  expect(it0.bad).toContain('تعذّرت قراءة الحزمة');
  await root.hub.A.del('cloudstream|Broken');
  expect(cs.uninstall).toHaveBeenCalledWith('Broken');
  root.close();
});

it('الترتيب: Stremio يُحفظ في السجل نفسه، والبقية على الجهاز وتعود بعد إعادة الفتح', async () => {
  const { store } = setup();
  const rows = ['a', 'b', 'c'].map((k) => ({ key: k, name: k.toUpperCase(), version: '1', capabilities: ['streams'], contentTypes: ['movie'], enabled: true }));
  const registry = { list: () => rows.map((r) => ({ ...r })), order: vi.fn(async () => {}), pin: async () => {}, enable: async () => {} };
  let root = mount({ registry, initialState: { stack: [{ v: 'hub' }, { v: 'stremio' }] } });
  await tick();
  expect(root.querySelectorAll('[data-y="grip"]').length).toBe(3);
  root.hub.A.moveDown('stremio|a');
  await tick();
  expect(registry.order).toHaveBeenCalledWith(['b', 'a', 'c']);
  root.close();
  // سجل بلا ترتيب (إصدار قديم): لا مقبض ولا أزرار ترتيب وهمية
  root = mount({ registry: { list: registry.list }, initialState: { stack: [{ v: 'hub' }, { v: 'stremio' }] } });
  await tick();
  expect(root.querySelector('[data-y="grip"]')).toBeNull();
  root.close();
  const api = manga({ installed: [{ pkg: 'p1', name: 'One', version: '1', repo: REPO }, { pkg: 'p2', name: 'Two', version: '1', repo: REPO }] });
  root = mount({ repositories: api, initialState: { stack: [{ v: 'hub' }, { v: 'mihon' }] } });
  await tick();
  root.hub.A.toTop('mihon|p2');
  expect(root.hub.S.items.mihon.map((x) => x.id).slice(0, 2)).toEqual(['p2', 'p1']);
  root.close();
  root = mount({ repositories: api, initialState: { stack: [{ v: 'hub' }, { v: 'mihon' }] } });
  await tick();
  expect(root.hub.S.items.mihon.map((x) => x.id).slice(0, 2)).toEqual(['p2', 'p1']);
  expect([...store.keys()].some((k) => k.startsWith('vantara.addons.hub.v1'))).toBe(true);
  root.close();
});

it('المعطّلة بعد الرجوع من التفاصيل: مبلورة ومعها المفتاح من أول إطار (لا إخفاء مؤجل)', async () => {
  setup();
  const cs = { list: async () => ({ repos: [], installed: [{ pkg: 'Akwam', name: 'Akwam', version: '3', enabled: true }] }), add: async () => ({}), remove: async () => ({}), extensions: async () => [], install: async () => {}, uninstall: async () => {}, enable: vi.fn(async () => {}) };
  const root = mount({ cloudstreamRepositories: cs, initialState: { stack: [{ v: 'hub' }, { v: 'cloudstream' }, { v: 'details', p: 'cloudstream', id: 'Akwam' }] } });
  await tick();
  await root.hub.A.toggle('cloudstream|Akwam');
  root.back();
  const row = root.querySelector('[data-k="cloudstream-Akwam"]');
  expect(row.classList.contains('is-off')).toBe(true);
  expect(row.querySelector(':scope>.y-sw')).toBeTruthy();
  root.close();
});

it('renders a bounded available window and searches beyond it', async () => {
  setup();
  const api = manga({ installed: [] });
  api.extensions.mockResolvedValue(Array.from({ length: 1154 }, (_, i) => ({
    pkg: 'test.extensions.item' + i, name: 'Extension ' + String(i).padStart(4, '0'), lang: 'en',
  })));
  const root = mount({ repositories: api, initialState: { stack: [{ v: 'hub' }, { v: 'mihon' }], tab: { mihon: 'avail' } } });
  await tick();
  expect(root.querySelectorAll('.y-avail-row').length).toBeLessThan(40);
  root.hub.S.q = 'Extension 1153';
  root.hub.render();
  expect(root.querySelector('.y-avail-row .y-nm').textContent).toBe('Extension 1153');
  root.close();
});

// Regression: a malformed view preference must never hide installed engines on Windows.
it.each([
  'true',
  '{"provPins":{}}',
  '{"langs":{"stremio":{}}}',
  '{"pins":{"mihon":42},"order":{"mihon":"bad"},"repoMeta":false}',
])('Windows: malformed saved display preferences do not block the addons hub (%s)', async (saved) => {
  const { window, store } = setup();
  window.innerWidth = 1366;
  store.set('vantara.addons.hub.v1:t', saved);
  const root = mount({ registry: { list: () => [] }, repositories: manga() });
  await tick();
  expect(root.querySelector('[data-y="prov"][data-id="stremio"]')).toBeTruthy();
  expect(root.querySelector('[data-y="prov"][data-id="mihon"]')).toBeTruthy();
  expect(root.textContent).not.toContain('لا محرك إضافات هنا');
  expect(store.get('vantara.addons.hub.v1:t')).toBe(saved);
  root.close();
});

// ── المفتاح والحالات (المالك، 31 ديسمبر 2026: «مفتاح الإغلاق والفتح فيه مشاكل… ليه تيجي كلمة فعّلها/قفلها») ──
const cloud = (enable = async () => {}) => ({
  list: async () => ({ repos: [{ url: REPO, name: 'r' }], installed: [{ pkg: 'Akwam', name: 'Akwam', version: '3', enabled: true, repo: REPO }, { pkg: 'Shahid', name: 'Shahid', version: '1', enabled: false, repo: REPO }] }),
  add: async () => ({}), remove: async () => ({}), extensions: async () => [], install: async () => {}, uninstall: async () => {}, enable: vi.fn(enable),
});
const web = (rows, more = {}) => ({ list: () => rows.map((r) => ({ ...r })), enable: vi.fn(async (k, v) => { rows.find((r) => r.key === k).enabled = v; }), pin: async () => {}, order: async () => {}, connection: (k) => ({ manifestUrl: `https://${k}.example/manifest.json` }), ...more });
const ROWS = () => [{ key: 'tio', name: 'Torrentio', version: '1', capabilities: ['streams'], contentTypes: ['movie'], enabled: true }, { key: 'cat', name: 'Cinemeta', version: '1', capabilities: ['catalog'], contentTypes: ['movie'], enabled: false }];

it('المفتاح مفتاح التطبيق وحده في كل مكان: لا كلمة فوقه ولا بجانبه، وتسميته لا تتغير بحاله', async () => {
  for (const width of [1366, 412]) {
    const { window } = setup(); window.innerWidth = width;
    for (const [v, id, name] of [['stremio'], ['cloudstream'], ['stremio', 'tio', 'Torrentio'], ['cloudstream', 'Akwam', 'Akwam']]) {
      const root = mount({ registry: web(ROWS()), cloudstreamRepositories: cloud(), initialState: { stack: [{ v: 'hub' }, { v }, ...(id ? [{ v: 'details', p: v, id }] : [])] } });
      await tick();
      const all = [...root.querySelectorAll('[role="switch"]')];
      expect(all.length).toBeGreaterThan(0);
      for (const s of all) {
        // تلميح «عطّلها/فعّلها» كان يُرسم في ‎::after، وهي نفسها مقبض المفتاح: يختفي المقبض وتظهر الكلمة مكانه
        expect(s.hasAttribute('data-tip')).toBe(false);
        expect(s.classList.contains('switch-input')).toBe(true);
        expect(s.hasAttribute('checked')).toBe(s.getAttribute('aria-checked') === 'true');
        expect(s.getAttribute('aria-label')).toMatch(/^تفعيل /);
      }
      expect(root.innerHTML).not.toMatch(/عطّلها|فعّلها/);
      if (id) {
        const label = root.querySelector('[role="switch"]').getAttribute('aria-label');
        await root.hub.A.toggle(`${v}|${id}`);
        expect(root.querySelector('[role="switch"]').getAttribute('aria-label')).toBe(label);
        expect(label).toContain(name);
      }
      root.close();
    }
  }
});

it('ضغطة ثانية والمحرك يحفظ الأولى: تُسمع، وتُرسل بعدها لا معها، والمحفوظ آخر ما اختاره', async () => {
  const { window } = setup(); window.innerWidth = 1366;
  const rows = ROWS(); let running = 0, peak = 0; const sent = [];
  const registry = web(rows, { enable: async (k, v) => { peak = Math.max(peak, ++running); await new Promise((r) => setTimeout(r, 15)); running--; sent.push(v); rows.find((r) => r.key === k).enabled = v; } });
  const root = mount({ registry, initialState: { stack: [{ v: 'hub' }, { v: 'stremio' }] } });
  await tick();
  const sw = () => root.querySelector('[role="switch"][data-id="stremio|tio"]');
  const done = root.hub.A.toggle('stremio|tio');
  expect(sw().getAttribute('aria-checked')).toBe('false');
  root.hub.A.toggle('stremio|tio');
  expect(sw().getAttribute('aria-checked')).toBe('true');
  expect(sw().hasAttribute('disabled')).toBe(false);
  await done;
  expect(sent).toEqual([false, true]);
  expect(peak).toBe(1);
  expect(rows[0].enabled).toBe(true);
  await tick(30);
  expect(sw().getAttribute('aria-checked')).toBe('true');
  root.close();
});

it('الإضافة المعطّلة تبقى معطّلة بعد إغلاق الصفحة وفتحها، ومفتاحها بحالها', async () => {
  const { window } = setup(); window.innerWidth = 1366;
  const rows = ROWS(), registry = web(rows);
  let root = mount({ registry, initialState: { stack: [{ v: 'hub' }, { v: 'stremio' }] } });
  await tick();
  await root.hub.A.toggle('stremio|tio');
  root.close();
  root = mount({ registry, initialState: { stack: [{ v: 'hub' }, { v: 'stremio' }] } });
  await tick();
  expect(root.querySelector('[role="switch"][data-id="stremio|tio"]').getAttribute('aria-checked')).toBe('false');
  root.close();
});

it('لا إضافة بعد: كيف تبدأ وماذا يجلب كل مزوّد، لا ثلاثة أصفار؛ ولا يُقال «لا إضافات» والمحرك ما زال يقرأ', async () => {
  setup();
  const api = { ...manga({ installed: [] }), extensions: async () => [] }; let release; const read = new Promise((r) => { release = r; }); const list = api.list; api.list = async () => { await read; return list(); };
  const root = mount({ registry: web([]), repositories: api });
  await tick();
  expect(root.querySelector('.y-start')).toBeNull();
  expect(root.textContent).toContain('يقرأ');
  release(); await tick(20);
  expect(root.querySelector('.y-start').textContent).toContain('أضف أول إضافة');
  expect(root.querySelector('.y-overview-stats')).toBeNull();
  expect(root.querySelector('[data-id="mihon"] .y-mt').textContent).toContain('مانجا');
  root.close();
});

it('تعذّرت قراءة المحرك: الخطأ وزر يعيد القراءة، لا «أضف مستودعًا»', async () => {
  setup();
  const api = manga(); const list = api.list; let broken = true; api.list = vi.fn(async () => { if (broken) throw new Error('المحرك لا يستجيب'); return list(); });
  const root = mount({ repositories: api, initialState: { stack: [{ v: 'hub' }, { v: 'mihon' }] } });
  await tick(20);
  expect(root.querySelector('.empty--error').textContent).toContain('المحرك لا يستجيب');
  expect(root.querySelector('[data-y="addRepo"]')).toBeNull();
  broken = false;
  click(root.querySelector('[data-y="reread"]'));
  await tick(30);
  expect(root.textContent).toContain('Team X');
  root.close();
});

it('العدد بلفظه: لا «1 إضافات» ولا «2 موقعان»', async () => {
  setup();
  const verification = { list: () => ['a.example', 'b.example'].map((host) => ({ host, sourceName: host, state: 'required' })), subscribe: () => () => {}, begin: async () => ({ ok: true }) };
  const root = mount({ registry: web(ROWS().slice(0, 1)), repositories: manga(), verification });
  await tick(20);
  expect(root.querySelector('[data-id="stremio"] .y-mt').textContent).toBe('إضافة واحدة');
  expect(root.querySelector('.y-guard .y-mt').textContent).toBe('موقعان ينتظران تحققك');
  expect(root.textContent).not.toMatch(/(?:^|\D)1 (?:إضافات|تحديث)/);
  root.close();
});

it('الزر الأيمن على الإضافة يفتح ما في ⋮، واللمس المطوّل في النظام لا يفتحه مرتين', async () => {
  const { window } = setup(); window.innerWidth = 1366;
  const root = mount({ registry: web(ROWS()), initialState: { stack: [{ v: 'hub' }, { v: 'stremio' }] } });
  await tick();
  const press = (pointerType) => { const e = new window.Event('contextmenu', { bubbles: true, cancelable: true }); e.pointerType = pointerType; root.querySelector('[data-k="st-tio"] .y-nm, [data-k="st-tio"] .y-dn').dispatchEvent(e); return e; };
  expect(press('touch').defaultPrevented).toBe(true);
  expect(document.querySelector('.y-sheet')).toBeNull();
  press('mouse');
  const menu = [...document.querySelectorAll('.y-sheet [data-y]')].map((b) => b.dataset.y);
  expect(menu).toEqual(expect.arrayContaining(['copy', 'askDel', 'toBottom']));
  root.close();
});

it('صفحة الإضافة لا تعرض زرًا لا يعمل', async () => {
  setup();
  const root = mount({ registry: web(ROWS()), initialState: { stack: [{ v: 'hub' }, { v: 'details', p: 'stremio', id: 'tio' }] } });
  await tick();
  expect([...root.querySelectorAll('.y-acts [disabled]')]).toEqual([]);
  expect(root.querySelector('.y-acts [data-y="copy"]')).toBeTruthy();
  root.close();
});

it('Esc يغلق الورقة أو البحث وحده: لا يصل للقشرة فترجع خطوة ثانية', async () => {
  const { window } = setup(); window.innerWidth = 1366;
  const root = mount({ registry: web(ROWS()), initialState: { stack: [{ v: 'hub' }, { v: 'stremio' }] } });
  await tick();
  const shell = vi.fn(); document.addEventListener('keydown', shell);
  const escape = (el) => { const e = new window.Event('keydown', { bubbles: true, cancelable: true }); e.key = 'Escape'; el.dispatchEvent(e); };
  root.hub.A.itemMenu('stremio|tio');
  escape(document.querySelector('.y-sheet .y-pan'));
  expect(shell).not.toHaveBeenCalled();
  expect(root.hub.S.stack.length).toBe(2);
  escape(root.querySelector('.y-ext-info'));
  expect(shell).toHaveBeenCalledTimes(1);
  root.close();
});

it('المفتاح يوقف الإضافة فعلًا: بالسجل الحقيقي، المتوقفة لا تُسأل عن سيرفرات، والمشغّلة تُسأل، وصفها لا يفقد أزراره', async () => {
  const { window } = setup(); window.innerWidth = 1366;
  const registry = createAddonRegistry({ store: createStore({ indexedDB: null }), transport: { json: async () => ({ id: 'org.demo', name: 'Demo', version: '1.0.0', types: ['movie'], resources: ['stream'], catalogs: [], idPrefixes: ['tt'] }) } });
  await registry.ready;
  const preview = await registry.inspect('https://addon.test/manifest.json'); await registry.install(preview);
  const key = preview.manifest.key, film = { kind: 'movie', externalIds: { imdb: 'tt0111161' } };
  const asked = () => addonCopies(registry, film).map((x) => x.sourceId);
  expect(asked()).toEqual([`addon|${key}`]);
  const root = mount({ registry, initialState: { stack: [{ v: 'hub' }, { v: 'stremio' }] } });
  await tick();
  const acts = () => [...root.querySelectorAll('.y-dacts button')].map((b) => b.dataset.y);
  const before = acts();
  await root.hub.A.toggle(`stremio|${key}`);
  expect(asked()).toEqual([]);
  expect(acts()).toEqual(before);
  await root.hub.A.toggle(`stremio|${key}`);
  expect(asked()).toEqual([`addon|${key}`]);
  root.close();
});
