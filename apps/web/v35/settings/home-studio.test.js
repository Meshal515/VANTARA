import { parseHTML } from 'linkedom';
import { beforeEach, expect, it, vi } from 'vitest';
import { catalogKey, readAddonRows } from '../../lib/addon-rows.js';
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
  const row = (name) => [...body.querySelectorAll('.hs-item')].find((n) => n.querySelector('strong').textContent === name);
  const act = (text) => [...body.querySelectorAll('.hs-act')].find((n) => n.textContent === text);
  return { body, toast, onChange, names, row, act };
}

it('كل صف في رئيسية القسم موجود، وكتالوجات الإضافة معروضة للإضافة لا مفروضة', async () => {
  const m = await mount();
  expect(m.names('.hs-item')).toEqual(['أكمل المشاهدة', 'أتابعها', 'آخر التحديثات', 'أفلام رائجة الآن', 'اختيار اليوم من الأعلى تقييمًا', 'مسلسلات يتابعها الجميع', 'أعلى الأفلام تقييمًا', `جديد ${new Date().getFullYear()}`, 'أعلى المسلسلات تقييمًا', 'التصنيفات']);
  expect(m.names('.hs-offer')).toHaveLength(14);
  expect(readAddonRows('me', storage)).toEqual([]);
  expect(m.body.querySelectorAll('iframe')).toHaveLength(1);
});

it('إضافة كتالوج، وتسمية صف، وشكله، وأخذ البنر منه، وإخفاؤه: كلها تُحفظ وتُبلّغ الرئيسية', async () => {
  const m = await mount();
  m.body.querySelector('.hs-offer').onclick();
  expect(readAddonRows('me', storage)).toEqual([key(0)]);
  m.row('كتالوج 0').querySelector('.hs-main').onclick();
  const name = m.body.querySelector('.hs-name'); name.value = ' سهرة الجمعة '; name.onchange();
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
  expect(m.names('.hs-item').slice(-2)).toEqual(['الأعلى تقييمًا', 'الأشهر على الإطلاق']);
  m.body.querySelector('.hs-reset').onclick();
  expect(m.names('.hs-item').slice(-2)).toEqual(['الأشهر على الإطلاق', 'الأعلى تقييمًا']);
});

it('رفض الجهاز يُقال ولا يظهر محفوظًا، والحد 12 صفًا يُقال', async () => {
  const m = await mount();
  refuse = true;
  m.body.querySelector('.hs-offer').onclick();
  expect(m.toast).toHaveBeenCalledWith(expect.stringContaining('رفض الحفظ'));
  expect(m.names('.hs-item')).toHaveLength(10);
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
