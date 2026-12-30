import { parseHTML } from 'linkedom';
import { beforeEach, describe, expect, it } from 'vitest';
import { patchAppearance, readAppearance } from './appearance.js';
import { readStructure } from './experience.js';
import { CATEGORIES, renderAppearancePane } from './settings-center.js';

const memory = (init = {}) => {
  const m = new Map(Object.entries(init));
  return { m, getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)) };
};

let doc;
const el = (tag, cls, text) => {
  const n = doc.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
};
const glyph = () => '<svg class="icon"></svg>';

function mount(storage) {
  const body = doc.createElement('div');
  doc.body.append(body);
  const sheets = [];
  const ctx = {
    el, glyph, storage,
    openSheet: (fill) => { const s = doc.createElement('div'); fill(s); sheets.push(s); },
    closeSheet: () => {},
    patchAppearance: (change) => patchAppearance(change, storage),
    apply: () => {},
    rerender: () => { body.replaceChildren(); renderAppearancePane(body, ctx); },
  };
  renderAppearancePane(body, ctx);
  return { body, sheets };
}

describe('مركز الإعدادات', () => {
  beforeEach(() => {
    doc = parseHTML('<html><body></body></html>').document;
    globalThis.document = doc;
  });

  // التصميم المعتمد (4 ديسمبر 2026): عشر فئات في مجموعات «تجربتك» و«المحتوى» و«أنت»، ثم المساعدة والمتقدم
  it('الفئات العشر بترتيب التصميم المعتمد، وكل مجموعة إعدادات قديمة لها فئة', () => {
    expect(CATEGORIES.map((c) => c.title)).toEqual([
      'المظهر', 'الإشعارات', 'التشغيل والقراءة', 'الإضافات والمصادر', 'التحميلات والتخزين',
      'الخصوصية والأصدقاء', 'الحساب والأمان', 'المزامنة والنسخ الاحتياطي', 'المساعدة وعن التطبيق', 'المتقدم',
    ]);
    expect([...new Set(CATEGORIES.map((c) => c.band))]).toEqual(['تجربتك', 'المحتوى', 'أنت', '']);
    const mapped = CATEGORIES.flatMap((c) => c.groups);
    for (const old of ['المظهر', 'الحساب', 'الخصوصية', 'ما يراه أصدقاؤك', 'ما تراه أنت', 'التنبيهات', 'الترجمة', 'ملفات الترجمة على الجوال', 'المحتوى', 'أدوات Debug', 'منطقة الخطر', 'حالة المزامنة']) {
      expect(mapped, old).toContain(old);
    }
  });

  // التصميم المعتمد (4 ديسمبر 2026): «بطاقات الأعمال» تبويب لكل قسم وتحته أنماطه كلها، والضغط يختار فورًا (لا ورقة)
  it('المظهر بالترتيب: البطاقات ثم الألوان ثم الخلفية ثم أنماط العرض، وكلها بلقطات حقيقية', () => {
    const { body } = mount(memory());
    expect([...body.querySelectorAll('.settings-title')].map((n) => n.textContent)).toEqual(['بطاقات الأعمال', 'بنر الرئيسية', 'ألوان الأقسام', 'الخلفية', 'المادة', 'أنماط العرض والتكامل']);
    // التبويبات: المانجا ثم الأنمي ثم السينما، والمانجا مفتوحة أولًا
    const tabs = [...body.querySelectorAll('.look-section')];
    expect(tabs.map((t) => t.dataset.arg)).toEqual(['manga', 'anime', 'cinema']);
    expect(tabs[0].getAttribute('aria-selected')).toBe('true');
    const tiles = () => [...body.querySelectorAll('.look-tiles')];
    expect(tiles()[0].querySelectorAll('.look-tile')).toHaveLength(5);
    expect(tiles()[0].querySelector('img').getAttribute('src')).toBe('/v35/looks/work-manga-page-phone.webp');
    expect(tiles()[0].querySelector('source').getAttribute('srcset')).toBe('/v35/looks/work-manga-page-pc.webp');
    // بنر الرئيسية (اعتماد المالك، 30 ديسمبر 2026): شكلان، والسينمائي هو المختار ما لم يُختر غيره
    expect([...tiles()[1].querySelectorAll('.look-tile')].map((t) => [t.querySelector('strong').textContent, t.getAttribute('aria-pressed')])).toEqual([['السينمائي', 'true'], ['المتوسّع', 'false']]);
    expect(tiles()[2].querySelector('img').getAttribute('src')).toBe('/v35/looks/home-manga-phone.webp');
    // السينما صارت بأنماط: تبويبها يعرض أنماطًا قابلة للاختيار، والتبويب يتبدّل في مكانه
    tabs[2].onclick();
    expect(tabs[2].getAttribute('aria-selected')).toBe('true');
    expect(tiles()[0].querySelector('img').getAttribute('src')).toMatch(/^\/v35\/looks\/work-cinema-/);
    expect(tiles()[0].querySelector('.look-tile').hasAttribute('disabled')).toBe(false);
    tabs[0].onclick();
  });

  it('اختيار نمط المانجا يُحفظ لها وحدها، ولا يمسّ نمط الأنمي', () => {
    const storage = memory({ 'vantara.appearance.v1': JSON.stringify({ style: { anime: 'card' }, accent: {}, pureBlack: false }) });
    const { body, sheets } = mount(storage);
    body.querySelector('.look-section[data-arg="manga"]').onclick();
    const options = body.querySelectorAll('.look-tiles .look-tile');
    expect(options.length).toBeGreaterThanOrEqual(5);
    body.querySelectorAll('.look-tiles')[0].querySelectorAll('.look-tile')[3].onclick();
    expect(sheets).toHaveLength(0);
    expect(readAppearance(storage).style).toEqual({ anime: 'card', manga: 'resume' });
    // المختار بعد الحفظ يظهر مضغوطًا
    expect(body.querySelectorAll('.look-tiles')[0].querySelectorAll('.look-tile')[3].getAttribute('aria-pressed')).toBe('true');
  });

  it('«توحيد المحتوى» و«النمط الموحد» خياران منفصلان (توحيد الشاشات محذوف)، ويعملان مباشرة بلا شرط', () => {
    const storage = memory();
    const { body } = mount(storage);
    const switches = () => [...body.querySelectorAll('input[role="switch"]')];
    expect(switches()).toHaveLength(4); // الخلفية، التأثير الزجاجي، المحتوى، النمط الموحد
    expect(body.textContent).not.toContain('توحيد الشاشات');
    const content = () => switches().find((s) => s.closest('.setting, label, div')?.textContent.includes('توحيد المحتوى'));
    expect(content().disabled).toBe(false);
    expect(body.querySelector('.look-tiles--static')).toBeTruthy();
    content().checked = true;
    content().onchange();
    expect(readStructure(storage).unifyContent).toBe(true);
    expect(body.querySelector('.look-tiles--static')).toBeFalsy();
    expect([...body.querySelectorAll('.look-caption')].at(-1).textContent).toContain('الموحّد');
  });

  it('«التأثير الزجاجي» خيار مستقل: الحالي افتراضيًا، وتفعيله يحفظ Glass وإطفاؤه يرجع الحالي', () => {
    const storage = memory();
    const { body } = mount(storage);
    const glass = () => [...body.querySelectorAll('input[role="switch"]')].find((s) => s.closest('.setting, label, div')?.textContent.includes('التأثير الزجاجي'));
    expect(readAppearance(storage).material).toBe('current');
    expect(glass().checked).toBe(false);
    glass().checked = true;
    glass().onchange();
    expect(readAppearance(storage).material).toBe('glass');
    expect(readAppearance(storage).pureBlack).toBe(false); // لا يمس إعدادًا آخر
    glass().checked = false;
    glass().onchange();
    expect(readAppearance(storage).material).toBe('current');
  });

  it('«النمط الموحد» متاح دائمًا ومستقل: تفعيله لا يفعّل توحيد المحتوى', () => {
    const storage = memory();
    const { body } = mount(storage);
    const look = () => [...body.querySelectorAll('input[role="switch"]')].find((s) => s.closest('.setting, label, div')?.textContent.includes('النمط الموحد'));
    expect(look()).toBeTruthy();
    expect(look().disabled).toBe(false);
    look().checked = true;
    look().onchange();
    expect(readAppearance(storage).unifiedLook).toBe(true);
    expect(readStructure(storage).unifyContent).toBe(false);
  });

  it('ألوان الأقسام الأربعة تبدأ بالأساسي «أبيض» مكتوبًا باسمه، بلا خيار مستقل للعلامة (قرار المالك 4 ديسمبر)', () => {
    const { body, sheets } = mount(memory());
    expect(body.textContent).not.toContain('لون علامة VANTARA');
    const rows = [...body.querySelectorAll('button.setting')];
    for (const label of ['لون المانجا', 'لون الأنمي', 'لون السينما', 'لون الموحد']) {
      const row = rows.find((node) => node.textContent.includes(label));
      expect(row?.textContent, label).toContain('أبيض');
      row.onclick();
      const names = [...sheets.at(-1).querySelectorAll('[role="radio"]')].map((r) => r.getAttribute('aria-label'));
      expect(names[0]).toBe('أبيض');
      // الأبيض مرة واحدة، والأسماء ألوان فقط بلا قسم
      expect(names.filter((n) => n === 'أبيض')).toHaveLength(1);
      expect(names.some((n) => /المانجا|الأنمي|السينما/.test(n))).toBe(false);
    }
    expect(body.textContent).not.toContain('لون القسم');
  });
});
