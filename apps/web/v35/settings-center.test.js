import { parseHTML } from 'linkedom';
import { beforeEach, describe, expect, it } from 'vitest';
import { HOME_STYLES, applyMotion, homeStyleOf, patchAppearance, readAppearance, stylesOf } from './appearance.js';
import { readStructure } from './experience.js';
import { CATEGORIES, STUDIOS, isStudio } from './settings-center.js';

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

function mount(storage, { wide = true } = {}) {
  const body = doc.createElement('div');
  doc.body.append(body);
  const applied = [];
  STUDIOS.appearance(body, { el, glyph, storage, wide, section: 'manga', account: 'me', toast: () => {}, patchAppearance: (change) => patchAppearance(change, storage), apply: (kind) => applied.push(kind) });
  const open = (label) => [...body.querySelectorAll('.ls-group-head')].find((n) => n.querySelector('span').textContent === label).onclick();
  const section = (id) => body.querySelector(`.ls-section[data-arg="${id}"]`).onclick();
  const option = (name) => [...body.querySelectorAll('.ls-opt')].find((n) => n.textContent === name);
  const toggle = (name) => [...body.querySelectorAll('.ls-toggle')].find((n) => n.querySelector('strong').textContent.startsWith(name))?.querySelector('input');
  const flip = (name, on) => { const t = toggle(name); t.checked = on; t.onchange(); };
  section('manga'); open('النمط');
  return { body, open, section, option, toggle, flip, applied };
}

describe('مركز الإعدادات', () => {
  beforeEach(() => {
    doc = parseHTML('<html><body></body></html>').document;
    globalThis.document = doc;
  });

  // عشر فئات اعتمدها المالك (4 ديسمبر 2026)، و«رئيسيتي» أضافها (30 ديسمبر 2026: نظام الكتالوجات)، ومعها صفحات الضبط في
  // مجموعتها («أهم شيء الإعدادات أبيها شاملة كاملة»، 30 ديسمبر 2026)
  it('الفئات بترتيب التصميم المعتمد ومعها «رئيسيتي»، وكل مجموعة إعدادات قديمة لها فئة', () => {
    expect(CATEGORIES.map((c) => c.title)).toEqual([
      'المظهر', 'رئيسيتي', 'الإشعارات', 'اللغات', 'التشغيل والقراءة', 'الإضافات والمصادر', 'التحميلات والتخزين',
      'الخصوصية والأصدقاء', 'الحساب والأمان', 'المزامنة والنسخ الاحتياطي', 'المزايا الإضافية', 'المساعدة وعن التطبيق', 'المتقدم',
    ]);
    expect(CATEGORIES.filter((c) => isStudio(c.id)).map((c) => c.id)).toEqual(['appearance', 'myHome']);
    expect([...new Set(CATEGORIES.map((c) => c.band))]).toEqual(['تجربتك', 'المشاهدة والقراءة', 'المحتوى', 'أنت', '']);
    const mapped = CATEGORIES.flatMap((c) => c.groups);
    for (const old of ['المظهر', 'الحساب', 'الخصوصية', 'ما يراه أصدقاؤك', 'ما تراه أنت', 'التنبيهات', 'الترجمة', 'ملفات الترجمة على الجوال', 'المحتوى', 'أدوات Debug', 'منطقة الخطر', 'حالة المزامنة']) {
      expect(mapped, old).toContain(old);
    }
  });

  // قرار المالك (30 ديسمبر 2026): معاينة حية بعمل بلا حقوق بدل اللقطات الثابتة. لا صورة من مجلد اللقطات القديم
  it('المظهر معاينة حية واحدة، وفيه كل ما كان: النمط والبنر واللون والخلفية والحركة والتوحيد', () => {
    const { body } = mount(memory());
    expect(body.querySelectorAll('iframe.lp-frame')).toHaveLength(1);
    expect([...body.querySelectorAll('.ls-group-head span')].map((n) => n.textContent)).toEqual(['النمط', 'البنر', 'اللون', 'الخلفية', 'الحركة', 'التوحيد']);
    for (const img of body.querySelectorAll('img')) expect(img.getAttribute('src')).toMatch(/^\/v35\/demo\//);
  });

  it('إعادة فتح المعاينة تهدم السابقة: إطار حي واحد مهما فُتح', () => {
    const a = mount(memory()); const b = mount(memory());
    expect(a.body.querySelectorAll('iframe')).toHaveLength(0);
    expect(b.body.querySelectorAll('iframe')).toHaveLength(1);
  });

  it('كل نمط معرّف في الأقسام الثلاثة يُعرض برسمه، والسينمائي بنر من لم يختر', () => {
    const m = mount(memory());
    for (const id of ['manga', 'anime', 'cinema']) {
      m.section(id);
      expect([...m.body.querySelectorAll('.ls-opt')].map((n) => n.textContent), id).toEqual(stylesOf(id).map((s) => s.name));
      for (const n of m.body.querySelectorAll('.ls-sketch')) expect(n.childElementCount).toBeGreaterThan(3);
    }
    m.open('البنر');
    expect([...m.body.querySelectorAll('.ls-opt')].map((n) => n.getAttribute('aria-checked'))).toEqual(HOME_STYLES.map((s) => String(s.id === 'cinematic')));
  });

  it('اختيار نمط المانجا يُحفظ لها وحدها، ولا يمسّ نمط الأنمي', () => {
    const storage = memory({ 'vantara.appearance.v1': JSON.stringify({ style: { anime: 'card' }, accent: {}, pureBlack: false }) });
    const m = mount(storage);
    m.option('من حيث وقفت').onclick();
    expect(readAppearance(storage).style).toEqual({ anime: 'card', manga: 'resume' });
    expect(m.option('من حيث وقفت').getAttribute('aria-checked')).toBe('true');
    expect(m.applied).toEqual(['look']);
  });

  it('«توحيد المحتوى» و«النمط الموحد» خياران منفصلان، ولا يفعّل أحدهما الآخر', () => {
    const storage = memory();
    const m = mount(storage);
    m.open('التوحيد');
    m.flip('النمط الموحد', true);
    expect([readAppearance(storage).unifiedLook, readStructure(storage).unifyContent]).toEqual([true, false]);
    m.flip('توحيد المحتوى', true);
    expect(readStructure(storage).unifyContent).toBe(true);
    expect(m.applied).toEqual(['look', 'structure']);
    // النمط الموحد مفعّل: أنماط الأقسام لا تُعرض كأنها تعمل، وزر واحد يوقفه
    m.open('النمط');
    expect(m.body.querySelectorAll('.ls-opt')).toHaveLength(0);
    m.body.querySelector('.ls-locked button').onclick();
    expect(readAppearance(storage).unifiedLook).toBe(false);
    expect(m.body.querySelectorAll('.ls-opt')).toHaveLength(5);
  });

  it('«التأثير الزجاجي» خيار مستقل: الحالي افتراضيًا، وتفعيله يحفظ Glass وإطفاؤه يرجع الحالي', () => {
    const storage = memory();
    const m = mount(storage);
    m.open('الخلفية');
    expect(m.toggle('التأثير الزجاجي').checked).toBe(false);
    m.flip('التأثير الزجاجي', true);
    expect(readAppearance(storage)).toMatchObject({ material: 'glass', pureBlack: false });
    m.flip('التأثير الزجاجي', false);
    expect(readAppearance(storage).material).toBe('current');
  });

  it('الألوان الأربعة تبدأ بـ«أبيض» مرة واحدة بلا اسم قسم، واللون يُحفظ لمكانه وحده', () => {
    const storage = memory();
    const m = mount(storage);
    m.open('اللون');
    const names = () => [...m.body.querySelectorAll('.ls-color')].map((r) => r.getAttribute('aria-label'));
    expect(names()[0]).toBe('أبيض');
    expect(names().filter((n) => n === 'أبيض')).toHaveLength(1);
    expect(names().some((n) => /المانجا|الأنمي|السينما/.test(n))).toBe(false);
    const pick = (name) => [...m.body.querySelectorAll('.ls-color')].find((n) => n.getAttribute('aria-label') === name).onclick();
    for (const id of ['manga', 'anime', 'cinema']) { m.section(id); pick('ذهبي'); }
    [...m.body.querySelectorAll('.ls-target')].find((n) => n.textContent === 'لون الموحد').onclick();
    pick('وردي');
    expect(readAppearance(storage).accent).toEqual({ manga: 'gold', anime: 'gold', cinema: 'gold', unified: 'rose' });
    pick('أبيض');
    expect(readAppearance(storage).accent.unified).toBeUndefined();
    [...m.body.querySelectorAll('.ls-target')][0].onclick();
  });

  it('«الحركة الكاملة»: إطفاؤها يصل كل ما يقرأ data-motion، وتشغيلها يرفعه، ولا تلمس ما وضعه غيرها', () => {
    const storage = memory();
    const m = mount(storage);
    m.open('الحركة');
    m.flip('الحركة الكاملة', false);
    const html = { dataset: {} };
    applyMotion(html, readAppearance(storage));
    expect(html.dataset.motion).toBe('off');
    m.flip('الحركة الكاملة', true);
    applyMotion(html, readAppearance(storage));
    expect(html.dataset.motion).toBeUndefined();
    const other = { dataset: { motion: 'off' } };
    applyMotion(other, readAppearance(storage));
    expect(other.dataset.motion).toBe('off');
  });

  it('على الجوال: مجموعة واحدة في الشاشة والأدوات تحتها، والاختيار نفسه', () => {
    const storage = memory();
    const { body } = (() => { const b = doc.createElement('div'); doc.body.append(b); STUDIOS.appearance(b, { el, glyph, storage, section: 'manga', account: 'me', toast: () => {}, patchAppearance: (c) => patchAppearance(c, storage), apply: () => {} }); return { body: b }; })();
    expect(body.querySelectorAll('.ls-group')).toHaveLength(1);
    const tools = [...body.querySelectorAll('.ls-tool')];
    expect(tools).toHaveLength(6);
    tools[1].onclick();
    [...body.querySelectorAll('.ls-opt')][1].onclick();
    expect(homeStyleOf(readAppearance(storage))).toBe('calm');
  });
});
