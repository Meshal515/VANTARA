import { parseHTML } from 'linkedom';
import { beforeEach, expect, it, vi } from 'vitest';
import { addonRowsKey, catalogKey, readAddonRows } from '../../lib/addon-rows.js';
import { readHomeLayout } from '../../lib/home-layout.js';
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
  expect(names()).toEqual(['تصفّح', 'آخر المشاهدات', 'جدول البث', 'آخر التحديثات', 'الأنمي الرائج', 'المانجا الرائجة', 'مسلسلات', 'أفلام', 'كتالوج 0']);
  body.querySelector('.hs-offer').onclick();
  expect(readAddonRows('me', storage, 'unified')).toEqual([key(0), key(1)]);
  expect(readAddonRows('me', storage)).toEqual([key(0)]);
});
