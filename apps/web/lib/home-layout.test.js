import { expect, it } from 'vitest';
import { catalogKey, readAddonRows, writeAddonRows } from './addon-rows.js';
import { HOME_ROWS, homePlan, homeRows, layoutChanged, layoutKey, orderIds, patchHomeLayout, readHomeLayout, resetHomeLayout, setRowVisible } from './home-layout.js';

const memory = () => { const m = new Map(); return { m, getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, String(v)), removeItem: (k) => void m.delete(k) }; };
const node = (id) => ({ id, dataset: {} });
const A = catalogKey('k', 'movie', 'a'), B = catalogKey('k', 'series', 'b');
const choices = [{ key: A, addonKey: 'k', addonName: 'Atlas', type: 'movie', id: 'a', title: 'أ' }, { key: B, addonKey: 'k', addonName: 'Atlas', type: 'series', id: 'b', title: 'ب' }];

it('بلا اختيار: الرئيسية كما صُمّمت، ولا يُكتب شيء على الجهاز', () => {
  const s = memory();
  for (const section of Object.keys(HOME_ROWS)) {
    const ids = HOME_ROWS[section].map((r) => r.id);
    expect(homePlan(section, 'me', s).arrange(ids.map((id) => [id, node(id)])).map((n) => n.id)).toEqual(ids);
    expect(layoutChanged(readHomeLayout(section, 'me', s))).toBe(false);
  }
  expect(s.m.size).toBe(0);
});

it('الترتيب والاسم والشكل والإخفاء تُحفظ لقسمها ولحسابها وحدهما، والرجوع للأصل يعيد التصميم', () => {
  const s = memory();
  patchHomeLayout('anime', 'me', () => ({ order: ['top', 'season'], names: { top: 'المفضّل عندي' }, shapes: { top: 'wide' }, hidden: ['genres'] }), s);
  const plan = homePlan('anime', 'me', s);
  expect(plan.arrange([['season', node('season')], ['genres', node('genres')], ['trending', node('trending')], ['top', node('top')]]).map((n) => n.id)).toEqual(['top', 'season', 'trending']);
  expect([plan.title('top', 'الأعلى تقييمًا'), plan.shape('top'), plan.shape('season'), plan.shows('genres')]).toEqual(['المفضّل عندي', 'wide', 'ranked', false]);
  expect(layoutChanged(readHomeLayout('cinema', 'me', s))).toBe(false);
  expect(layoutChanged(readHomeLayout('anime', 'other', s))).toBe(false);
  resetHomeLayout('anime', 'me', s);
  expect(layoutChanged(readHomeLayout('anime', 'me', s))).toBe(false);
});

it('من اختار صفوف إضافاته قبل «رئيسيتي» يجدها بترتيبها، ويُحفظ اختياره في مفتاحه القديم نفسه', () => {
  const s = memory();
  writeAddonRows('me', [B, A], s);
  const on = () => homeRows('cinema', 'me', { choices, storage: s }).filter((r) => !r.hidden).map((r) => r.id);
  expect(on().slice(-2)).toEqual([B, A]);
  setRowVisible('cinema', 'me', B, false, s);
  expect(readAddonRows('me', s)).toEqual([A]);
  resetHomeLayout('cinema', 'me', s);
  expect(readAddonRows('me', s)).toEqual([A]);
  // إضافة أُزيلت: صفها يغيب واختياره محفوظ لعودتها
  expect(homeRows('cinema', 'me', { choices: [], storage: s }).some((r) => r.addon)).toBe(false);
  expect(readAddonRows('me', s)).toEqual([A]);
});

it('صف جديد في إصدار قادم يدخل بعد جاره الطبيعي، ولا يقفز إلى الآخر', () => {
  expect(orderIds(['a', 'b', 'new', 'c'], ['c', 'a', 'b'])).toEqual(['c', 'a', 'b', 'new']);
  expect(orderIds(['new', 'a'], ['a'])).toEqual(['new', 'a']);
});

it('محفوظ تالف أو غريب لا يكسر الرئيسية، وحقول إصدار أحدث تبقى، ورفض الجهاز يُقال', () => {
  const s = memory();
  for (const bad of ['{', '[]', '7', '{"sections":{"anime":{"order":"x","names":[1],"shapes":{"top":"cube"},"hero":4}}}']) {
    s.setItem(layoutKey('me'), bad);
    expect(layoutChanged(readHomeLayout('anime', 'me', s))).toBe(false);
  }
  s.setItem(layoutKey('me'), JSON.stringify({ v: 9, future: 1, sections: { anime: { glow: true } } }));
  expect(patchHomeLayout('anime', 'me', () => ({ hero: 'top' }), s)).toBe(true);
  expect(JSON.parse(s.getItem(layoutKey('me')))).toMatchObject({ future: 1, sections: { anime: { glow: true, hero: 'top' } } });
  s.setItem = () => { throw new Error('quota'); };
  expect(patchHomeLayout('anime', 'me', () => ({ hero: null }), s)).toBe(false);
});
