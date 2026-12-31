import { parseHTML } from 'linkedom';
import { beforeEach, expect, it, vi } from 'vitest';
import { readSourceSettings, renderSourceSettings } from './source-settings.js';

let doc;
const el = (tag, cls, text) => { const n = doc.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
const settle = () => new Promise((r) => setTimeout(r, 0));
const SCREEN = () => [
  { key: 'baseUrl', type: 'text', title: 'رابط الموقع', group: 'الاتصال', value: 'https://a.b', secret: false, filled: true, note: 'اتركه فارغًا للأصلي', enabled: true },
  { key: 'token', type: 'text', title: 'API key', group: 'الاتصال', value: '', secret: true, filled: true, note: '', enabled: true },
  { key: 'quality', type: 'choice', title: 'الجودة', group: null, options: [{ id: 'hi', name: 'عالية' }, { id: 'lo', name: 'منخفضة' }], value: 'hi', note: '', enabled: true },
  { key: 'hide', type: 'many', title: 'أخفِ', group: null, options: [{ id: '1', name: 'خام' }, { id: '2', name: 'ملوّن' }], value: ['1'], note: '', enabled: true },
  { key: 'random', type: 'toggle', title: 'وكيل عشوائي', group: null, value: false, note: 'يفيد حين يحجبك الموقع', enabled: true },
];
let state, calls;
beforeEach(() => {
  doc = parseHTML('<html><body></body></html>').document;
  vi.stubGlobal('document', doc);
  state = SCREEN(); calls = [];
  const api = { sourcePreferences: async () => ({ items: state }), setSourcePreference: async (a) => { calls.push(a); if (a.value === 'bad') throw new Error('SOURCE_PREFERENCE_REFUSED'); state = state.map((x) => (x.key === a.key ? { ...x, value: x.secret ? '' : a.value } : x)); return { items: state }; } };
  vi.stubGlobal('Capacitor', { Plugins: { ExtensionEngine: api, AnimeEngine: { ...api, sourcePreferences: async () => ({}) } } });
});
async function open() {
  const host = el('div'), toast = vi.fn(); doc.body.append(host);
  renderSourceSettings(host, { el, glyph: () => '<svg></svg>', toast, name: 'Olympus', kind: 'mihon', sourceId: 'x', items: await readSourceSettings('mihon', 'x') });
  const row = (t) => [...host.querySelectorAll('.setting')].find((n) => n.querySelector('strong').textContent === t);
  return { host, toast, row, value: (t) => row(t).querySelector('.value')?.textContent };
}

it('إعدادات الإضافة أسطر بقيمها، والسر لا تظهر قيمته', async () => {
  const p = await open();
  expect(['رابط الموقع', 'API key', 'الجودة', 'أخفِ'].map(p.value)).toEqual(['https://a.b', 'مكتوب', 'عالية', '1 من 2']);
  p.row('API key').onclick();
  expect([p.host.querySelector('input').getAttribute('type') ?? p.host.querySelector('input').type, p.host.querySelector('input').value]).toEqual(['password', '']);
});
it('كل نوع يصل الإضافة بقيمته، والسطر يقول ما قبلته', async () => {
  const p = await open();
  p.row('الجودة').onclick(); p.host.querySelector('[data-value="lo"]').onclick(); await settle();
  expect(p.value('الجودة')).toBe('منخفضة');
  const flip = p.row('وكيل عشوائي').querySelector('input'); flip.checked = true; flip.onchange(); await settle();
  p.row('أخفِ').onclick(); const second = p.host.querySelectorAll('input[type=checkbox]')[1]; second.checked = true; second.onchange(); p.host.querySelector('.btn').onclick(); await settle();
  expect(calls.map((c) => [c.sourceId, c.key, c.value])).toEqual([['x', 'quality', 'lo'], ['x', 'random', true], ['x', 'hide', ['1', '2']]]);
  expect(p.value('أخفِ')).toBe('2 من 2');
});
it('قيمة رفضتها الإضافة: يُقال، والسطر يبقى على ما هو', async () => {
  const p = await open();
  p.row('رابط الموقع').onclick(); p.host.querySelector('input').value = 'bad'; p.host.querySelector('.btn').onclick(); await settle();
  expect([p.toast.mock.calls.length, p.value('رابط الموقع')]).toEqual([1, 'https://a.b']);
});
it('إضافة بلا شاشة، أو جهاز بلا جسر: لا شيء يُعرض', async () => {
  expect(await readSourceSettings('aniyomi', 'x')).toEqual([]);
  vi.stubGlobal('Capacitor', undefined);
  expect(await readSourceSettings('mihon', 'x')).toEqual([]);
});
