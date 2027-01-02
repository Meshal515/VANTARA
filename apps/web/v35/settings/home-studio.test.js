import { parseHTML } from 'linkedom';
import { beforeEach, expect, it, vi } from 'vitest';
import { addonRowsKey, catalogKey, readAddonRows } from '../../lib/addon-rows.js';
import { addOwnCatalog, readHomeLayout } from '../../lib/home-layout.js';
import { offerCatalogs, renderHomeStudio } from './home-studio.js';

let doc; let store; let storage; let refuse;
const el = (tag, cls, text) => { const n = doc.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
const glyph = () => '<svg></svg>';
const catalogs = Array.from({ length: 14 }, (_, i) => ({ type: i % 2 ? 'series' : 'movie', id: `c${i}`, name: `كتالوج ${i}`, extra: [] }));
const getRuntime = async () => ({ ready: Promise.resolve(), registry: { list: () => [{ key: 'k', name: 'Atlas', protocol: 'stremio', enabled: true, catalogs }] } });
const key = (i) => catalogKey('k', catalogs[i].type, catalogs[i].id);
beforeEach(() => {
  doc = parseHTML('<html><body></body></html>').document; globalThis.document = doc;
  store = new Map(); refuse = false;
  storage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => { if (refuse) throw new Error('quota'); store.set(k, String(v)); } };
});
async function mount(section = 'cinema') {
  const body = doc.createElement('div'); doc.body.append(body);
  const toast = vi.fn(); const onChange = vi.fn();
  renderHomeStudio(body, { el, glyph, storage, toast, onChange, section, account: 'me', getRuntime });
  body.querySelector(`.ls-section[data-arg="${section}"]`).onclick();
  await new Promise((r) => setTimeout(r, 0));
  const names = (sel) => [...body.querySelectorAll(`${sel} strong`)].map((n) => n.textContent);
  const row = (name) => [...body.querySelectorAll('.hs-item[data-id]')].find((n) => n.querySelector('strong').textContent === name);
  const act = (text) => [...body.querySelectorAll('.hs-do')].find((n) => n.textContent === text);
  return { body, toast, onChange, names, row, act };
}

it('كل صف في رئيسية القسم موجود، وكتالوجات الإضافة معروضة للإضافة لا مفروضة', async () => {
  const m = await mount();
  expect(m.names('.hs-item[data-id]')).toEqual(['أكمل المشاهدة', 'أتابعها', 'آخر التحديثات', 'أفلام رائجة الآن', 'اختيار اليوم من الأعلى تقييمًا', 'مسلسلات يتابعها الجميع', 'أعلى الأفلام تقييمًا', `جديد ${new Date().getFullYear()}`, 'أعلى المسلسلات تقييمًا', 'التصنيفات']);
  expect(m.names('.hs-offer')).toHaveLength(14);
  expect(readAddonRows('me', storage)).toEqual([]);
  expect(m.body.querySelectorAll('iframe')).toHaveLength(1);
});

it('إضافة كتالوج، وتسمية صف، وشكله، وأخذ البنر منه، وإخفاؤه: كلها تُحفظ وتُبلّغ الرئيسية', async () => {
  const m = await mount();
  m.body.querySelector('.hs-offer').onclick();
  expect(readAddonRows('me', storage)).toEqual([key(0)]);
  m.row('كتالوج 0').querySelector('.hs-main').onclick();
  const name = m.body.querySelector('.hs-title'); name.value = ' سهرة الجمعة '; name.onchange();
  expect(m.row('سهرة الجمعة')).toBeTruthy();
  m.body.querySelector('.hs-shape--wide').onclick();
  m.act('خذ البنر من هذا الصف').onclick();
  expect(readHomeLayout('cinema', 'me', storage)).toMatchObject({ names: { [key(0)]: 'سهرة الجمعة' }, shapes: { [key(0)]: 'wide' }, hero: key(0) });
  expect(m.row('سهرة الجمعة').querySelector('.hs-tag').textContent).toBe('البنر · عريض');
  m.act('أخفِ الصف').onclick();
  expect(readAddonRows('me', storage)).toEqual([]);
  expect(m.onChange).toHaveBeenCalledTimes(5);
});

it('السهمان يرتبان بلا سحب، و«الترتيب الأصلي» يظهر حين يُغيَّر شيء وحده', async () => {
  const m = await mount('anime');
  expect(m.body.querySelector('.hs-reset')).toBeNull();
  globalThis.CSS ??= { escape: (x) => x };
  const e = Object.assign(new (doc.defaultView.Event)('keydown'), { key: 'ArrowUp' });
  m.row('الأعلى تقييمًا').querySelector('.hs-grip').dispatchEvent(e);
  expect(m.names('.hs-item[data-id]').slice(-2)).toEqual(['الأعلى تقييمًا', 'الأشهر على الإطلاق']);
  m.body.querySelector('.hs-reset').onclick();
  expect(m.names('.hs-item[data-id]').slice(-2)).toEqual(['الأشهر على الإطلاق', 'الأعلى تقييمًا']);
});

it('رفض الجهاز يُقال ولا يظهر محفوظًا، والحد 12 صفًا يُقال', async () => {
  const m = await mount();
  refuse = true;
  m.body.querySelector('.hs-offer').onclick();
  expect(m.toast).toHaveBeenCalledWith(expect.stringContaining('رفض الحفظ'));
  expect(m.names('.hs-item[data-id]')).toHaveLength(10);
  refuse = false;
  for (let i = 0; i < 13; i++) m.body.querySelector('.hs-offer').onclick();
  expect(readAddonRows('me', storage)).toHaveLength(12);
  expect(m.toast).toHaveBeenLastCalledWith(expect.stringContaining('الحد 12'));
});

it('إضافة جديدة: كتالوجاتها تُعرض، ولا يُضاف إلا ما اختير', () => {
  const sheet = doc.createElement('div'); const onChange = vi.fn(); const openStudio = vi.fn();
  const choices = catalogs.slice(0, 3).map((c, i) => ({ key: key(i), addonKey: 'k', addonName: 'Atlas', type: c.type, id: c.id, title: c.name }));
  offerCatalogs({ el, glyph, openSheet: (fill) => fill(sheet), closeSheet() {}, toast() {}, account: 'me', choices, onChange, openStudio, storage });
  const [later, go] = sheet.querySelectorAll('.sheet-actions button');
  expect([later.textContent, go.disabled]).toEqual(['لاحقًا', true]);
  sheet.querySelectorAll('.hs-pick')[1].onclick();
  go.onclick();
  expect(readAddonRows('me', storage)).toEqual([key(1)]);
  expect(onChange).toHaveBeenCalledTimes(1);
  expect(openStudio).toHaveBeenCalledTimes(1);
});

it('البنر أول القائمة: مصدره ظاهر، ويُختار من صفوف القسم بلمسة، ويرجع لأصله', async () => {
  const m = await mount('anime');
  const hero = () => m.body.querySelector('.hs-item--hero');
  expect(m.body.querySelector('.hs-item')).toBe(hero());
  expect(hero().querySelector('small').textContent).toBe('حلقات اليوم');
  hero().querySelector('.hs-main').onclick();
  const source = (t) => [...hero().querySelectorAll('.hs-source')].find((n) => n.textContent === t);
  expect([...hero().querySelectorAll('.hs-source')].map((n) => n.textContent)).toEqual(['حلقات اليوم', 'الأفضل هذا الموسم', 'رائج هذا الأسبوع', 'الأشهر على الإطلاق', 'الأعلى تقييمًا']);
  source('الأعلى تقييمًا').onclick();
  expect(readHomeLayout('anime', 'me', storage).hero).toBe('top');
  expect(hero().querySelector('small').textContent).toBe('من «الأعلى تقييمًا»');
  source('حلقات اليوم').onclick();
  expect(readHomeLayout('anime', 'me', storage).hero).toBeNull();
});

it('الموحدة: تبويبها أول ما يُرى حين يُفعَّل التوحيد، وصفوفها تُرتَّب وحدها، وتبدأ بكتالوجات السينما والأنمي', async () => {
  storage.setItem('vantara.experience.v1', JSON.stringify({ v: 2, unifyContent: true }));
  storage.setItem(addonRowsKey('me', 'cinema'), JSON.stringify([key(0)]));
  const body = doc.createElement('div'); doc.body.append(body);
  renderHomeStudio(body, { el, glyph, storage, toast: vi.fn(), onChange: vi.fn(), section: 'manga', account: 'me', getRuntime });
  await new Promise((r) => setTimeout(r, 0));
  expect([...body.querySelectorAll('.ls-section')].map((n) => n.dataset.arg)).toEqual(['unified', 'manga', 'anime', 'cinema']);
  const names = () => [...body.querySelectorAll('.hs-item[data-id] strong')].map((n) => n.textContent);
  expect(names()).toEqual(['تصفّح', 'آخر المشاهدات', 'جدول البث', 'آخر التحديثات', 'الأنمي الرائج', 'المانجا الرائجة', 'إنجليزي فقط', 'مسلسلات', 'أفلام', 'كتالوج 0']);
  body.querySelector('.hs-offer').onclick();
  expect(readAddonRows('me', storage, 'unified')).toEqual([key(0), key(1)]);
  expect(readAddonRows('me', storage)).toEqual([key(0)]);
});

it('مجموعة جديدة: اسم، ومجلد باسمه وكتالوجاته بترتيب اختيارها، فتصير بعد ما تتابعه. وتُعدَّل وتُحذف', async () => {
  globalThis.CSS ??= { escape: (x) => x };
  const body = doc.createElement('div'), sheet = doc.createElement('div'); doc.body.append(body);
  const closeSheet = vi.fn(() => sheet.replaceChildren()), toast = vi.fn();
  renderHomeStudio(body, { el, glyph, storage, toast, onChange: vi.fn(), section: 'cinema', account: 'me', getRuntime, genreAr: (g) => g, openSheet: (build) => { sheet.replaceChildren(); build(sheet); }, closeSheet });
  body.querySelector('.ls-section[data-arg="cinema"]').onclick();
  await new Promise((r) => setTimeout(r, 0));
  const press = (text, at = sheet) => [...at.querySelectorAll('button')].find((b) => (b.querySelector('strong') ?? b.querySelector('span') ?? b).textContent === text).onclick();
  const type = (label, v) => { const i = [...sheet.querySelectorAll('input')].find((x) => x.getAttribute('aria-label').startsWith(label)); i.value = v; i.oninput(); };
  const go = () => sheet.querySelector('.hc-setter-foot button');
  const draw = () => new Promise((r) => setTimeout(r, 0));
  press('مجموعة جديدة', body);
  expect(go().disabled).toBe(true);
  type('اسم المجموعة', 'نجم');
  press('أول مجلد');
  type('اسم المجلد', 'أفلام السهرة');
  expect(go().disabled).toBe(true);
  press('كتالوج 3'); press('كتالوج 0'); press('كتالوج 5'); press('كتالوج 3');
  expect([...sheet.querySelectorAll('.hc-setter-list .hs-pick[aria-pressed="true"]')].map((b) => `${b.querySelector('strong').textContent}:${b.querySelector('.hs-plus').textContent}`)).toEqual(['كتالوج 0:1', 'كتالوج 5:2']);
  go().onclick();
  // أُغلقت الورقة قبل الحفظ: المسودة كما تركها
  closeSheet();
  press('مجموعة جديدة', body);
  expect([sheet.querySelector('.st-field').value, sheet.querySelectorAll('.hc-folders .hc-tile').length]).toEqual(['نجم', 1]);
  await go().onclick(); await draw();
  const { own: [set], order } = readHomeLayout('cinema', 'me', storage);
  expect([set.title, set.spec.addons, set.spec.folders[0].title, set.spec.folders[0].parts.map((p) => p.id)]).toEqual(['نجم', ['k'], 'أفلام السهرة', ['c0', 'c5']]);
  expect(order.slice(0, 2)).toEqual(['continue', set.id]);
  const row = () => [...body.querySelectorAll('.hs-item[data-id]')].find((n) => n.dataset.id === set.id);
  expect(row().querySelector('small').textContent).toBe('مجموعة · مجلد واحد');
  row().querySelector('.hs-main').onclick();
  press('عدّل اسمها ومجلداتها', row());
  type('اسم المجموعة', 'نجمي');
  await go().onclick(); await draw();
  expect(readHomeLayout('cinema', 'me', storage).own.map((c) => [c.id, c.title])).toEqual([[set.id, 'نجمي']]);
  row().querySelector('.hs-main').onclick();
  press('احذفها من رئيسيتي…', row());
  // لا حذف بضغطة: تأكيد يقول ما يضيع، وزره مقفل نصف ثانية (المالك، 31 ديسمبر 2026)
  const sure = sheet.querySelector('[data-key="sure-yes"]');
  expect([sure.disabled, sheet.querySelector('.sure-what strong').textContent, readHomeLayout('cinema', 'me', storage).own.length]).toEqual([true, 'نجمي', 1]);
  await new Promise((r) => setTimeout(r, 520));
  expect(sure.disabled).toBe(false);
  sure.onclick();
  expect(readHomeLayout('cinema', 'me', storage).own).toEqual([]);
});

it('صورة مجلد من هذا الجهاز يُحفظ معها بديل من أعماله، فلا يظهر على أجهزته الأخرى بلا صورة', async () => {
  globalThis.CSS ??= { escape: (x) => x };
  const local = 'local:0123456789abcdef', spec = { addons: ['k'], folders: [{ id: 'a', title: 'سهرة', view: 'rows', all: true, art: { src: local, kind: 'image', from: 'device' }, parts: [{ on: 0, type: 'movie', id: 'c0', world: 'cinema', title: 'كتالوج 0' }] }] };
  const id = addOwnCatalog('cinema', 'me', { title: 'نجم', spec }, storage);
  const body = doc.createElement('div'), sheet = doc.createElement('div'); doc.body.append(body);
  const runtime = { ...await getRuntime(), adapter: () => ({ catalog: async () => [{ id: 'tt1', type: 'movie', name: 'فيلم', poster: 'https://p.example/a.jpg', background: 'https://p.example/wide.jpg' }] }) };
  renderHomeStudio(body, { el, glyph, storage, toast: vi.fn(), onChange: vi.fn(), section: 'cinema', account: 'me', getRuntime: async () => runtime, genreAr: (g) => g, openSheet: (build) => { sheet.replaceChildren(); build(sheet); }, closeSheet: vi.fn() });
  body.querySelector('.ls-section[data-arg="cinema"]').onclick();
  await new Promise((r) => setTimeout(r, 0));
  const row = [...body.querySelectorAll('.hs-item[data-id]')].find((n) => n.dataset.id === id);
  row.querySelector('.hs-main').onclick();
  [...body.querySelectorAll('.hs-do')].find((b) => b.textContent === 'عدّل اسمها ومجلداتها').onclick();
  sheet.querySelector('.hc-folders .hc-tile').onclick();
  sheet.querySelector('.hc-setter-foot button').onclick();
  await sheet.querySelector('.hc-setter-foot button').onclick();
  expect(readHomeLayout('cinema', 'me', storage).own[0].spec.folders[0].art).toMatchObject({ src: local, from: 'device', alt: 'https://p.example/wide.jpg' });
});

// «خليني أقدر أرتبها» (المالك، 31 ديسمبر 2026): كان الترتيب بترتيب الضغط وحده، ومن أراد غيره ألغى وأعاد
it('كتالوجات المجلد ومجلدات المجموعة تُرتَّب من مقبضها، وكتالوج أزيلت إضافته يظهر ويُحذف', async () => {
  globalThis.CSS ??= { escape: (x) => x };
  const part = (i, on = 0) => ({ on, type: i % 2 ? 'series' : 'movie', id: `c${i}`, world: 'cinema', title: `كتالوج ${i}` });
  const art = { src: 'https://p.example/a.jpg', kind: 'image', from: 'link' };
  const id = addOwnCatalog('cinema', 'me', { title: 'نجم', spec: { addons: ['k', 'gone'], folders: [{ id: 'a', title: 'سهرة', view: 'rows', all: true, art, parts: [part(0), part(1), part(2), part(9, 1)] }, { id: 'b', title: 'رعب', view: 'rows', all: true, art, parts: [part(3)] }, { id: 'c', title: 'أنمي', view: 'rows', all: true, art, parts: [part(4)] }] } }, storage);
  const body = doc.createElement('div'), sheet = doc.createElement('div'); doc.body.append(body);
  renderHomeStudio(body, { el, glyph, storage, toast: vi.fn(), onChange: vi.fn(), section: 'cinema', account: 'me', getRuntime, genreAr: (g) => g, openSheet: (build) => { sheet.replaceChildren(); build(sheet); }, closeSheet: vi.fn() });
  body.querySelector('.ls-section[data-arg="cinema"]').onclick();
  await new Promise((r) => setTimeout(r, 0));
  const row = [...body.querySelectorAll('.hs-item[data-id]')].find((n) => n.dataset.id === id);
  row.querySelector('.hs-main').onclick();
  [...body.querySelectorAll('.hs-do')].find((b) => b.textContent === 'عدّل اسمها ومجلداتها').onclick();
  const key = (n, k) => n.querySelector('.hs-grip').dispatchEvent(Object.assign(new doc.defaultView.Event('keydown'), { key: k }));
  const folders = () => [...sheet.querySelectorAll('.hc-folder')], order = () => [...sheet.querySelectorAll('.hc-order .tn-item')], names = (list) => list.map((n) => (n.querySelector('.hc-name') ?? n.querySelector('strong')).textContent);
  key(folders()[2], 'ArrowRight'); key(folders()[1], 'ArrowRight');
  expect(names(folders())).toEqual(['أنمي', 'سهرة', 'رعب']);
  folders()[1].querySelector('.hc-tile').onclick();
  expect(order()[3].querySelector('small').textContent).toBe('إضافته غير مثبّتة أو موقوفة');
  order()[3].querySelector('.tn-off').onclick();
  key(order()[2], 'ArrowUp'); key(order()[1], 'ArrowUp');
  expect(names(order())).toEqual(['كتالوج 2', 'كتالوج 0', 'كتالوج 1']);
  // رقمه في قائمة الاختيار يتبع مكانه الجديد
  expect([...sheet.querySelectorAll('.hc-setter-list .hs-pick[aria-pressed="true"]')].map((b) => `${b.querySelector('strong').textContent}:${b.querySelector('.hs-plus').textContent}`)).toEqual(['كتالوج 0:2', 'كتالوج 1:3', 'كتالوج 2:1']);
  sheet.querySelector('.hc-setter-foot button').onclick();
  await sheet.querySelector('.hc-setter-foot button').onclick();
  expect(readHomeLayout('cinema', 'me', storage).own[0].spec.folders.map((f) => [f.title, f.parts.map((p) => p.id)])).toEqual([['أنمي', ['c4']], ['سهرة', ['c2', 'c0', 'c1']], ['رعب', ['c3']]]);
});
