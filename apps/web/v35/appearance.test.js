import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { ACCENTS, PAGE_BG, applyShellAppearance, MANGA_WORK_STYLES, RETIRED_STYLES, WORK_STYLES, migrateAppearance, patchAppearance, accentOf, brandOf, stylesOf, applyAppearance, onAccent, paletteVars, readAppearance, toneCss, unifiedLookOn, workStyleOf, writeAppearance } from './appearance.js';

const memory = () => {
  const m = new Map();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)) };
};
const node = () => {
  const props = new Map();
  return { props, style: { setProperty: (k, v) => props.set(k, v), removeProperty: (k) => props.delete(k) } };
};

describe('أنماط المانجا والسينما ولون العلامة', () => {
  it('المانجا بخمسة أنماط متفق عليها أولها «كلاسيكي» (page)، والأنمي كما هو، والسينما بأساسيها وثلاثة أنماط (قرار المالك، 9 نوفمبر)', () => {
    expect(MANGA_WORK_STYLES.map((s) => s.id)).toEqual(['page', 'gallery', 'profile', 'resume', 'webtoon']);
    expect(workStyleOf('manga', readAppearance(memory()))).toBe('page');
    expect(workStyleOf('manga', { style: { manga: 'gallery' } })).toBe('gallery');
    expect(workStyleOf('manga', { style: { manga: 'core' } })).toBe('page');
    expect(workStyleOf('anime', { style: { manga: 'gallery', anime: 'episode' } })).toBe('episode');
    expect(workStyleOf('anime', { style: { anime: 'page' } })).toBe('core');
    // قرار المالك 12 نوفمبر (#323): يُضاف «المسلسل أولًا»
    expect(stylesOf('cinema').map((s) => s.id)).toEqual(['current', 'premiere', 'poster', 'marquee', 'series']);
    expect(workStyleOf('cinema', { style: { cinema: 'series' } })).toBe('series');
    expect(workStyleOf('cinema', { style: { cinema: 'marquee' } })).toBe('marquee');
    expect(workStyleOf('cinema', { style: { cinema: 'core' } })).toBe('current');
    expect(workStyleOf('cinema', { style: {} })).toBe('current');
  });

  it('«مباشر» المحذوف يُرحَّل إلى «المعرض» مرة واحدة دون مس بقية الإعدادات', () => {
    const store = memory();
    store.setItem('vantara.appearance.v1', JSON.stringify({ style: { manga: 'direct', anime: 'card' }, accent: { manga: 'gold' }, pureBlack: true, future: { kept: 1 } }));
    // القراءة وحدها تعطي البديل حتى قبل الترحيل
    expect(workStyleOf('manga', readAppearance(store))).toBe('gallery');
    expect(migrateAppearance(store)).toBe(true);
    expect(JSON.parse(store.getItem('vantara.appearance.v1'))).toEqual({ style: { manga: 'gallery', anime: 'card' }, accent: { manga: 'gold' }, pureBlack: true, future: { kept: 1 } });
    expect(migrateAppearance(store)).toBe(false);
    // كل بديل نمطٌ موجود فعلًا في قسمه
    for (const [section, map] of Object.entries(RETIRED_STYLES)) for (const [gone, next] of Object.entries(map)) {
      expect(stylesOf(section).some((s) => s.id === next)).toBe(true);
      expect(stylesOf(section).some((s) => s.id === gone)).toBe(false);
    }
  });
  it('لا ترحيل ولا كتابة لمن لم يختر نمطًا محذوفًا أو لتخزين تالف', () => {
    const store = memory();
    expect(migrateAppearance(store)).toBe(false);
    expect(store.getItem('vantara.appearance.v1')).toBeNull();
    store.setItem('vantara.appearance.v1', '{broken');
    expect(migrateAppearance(store)).toBe(false);
    expect(store.getItem('vantara.appearance.v1')).toBe('{broken');
    store.setItem('vantara.appearance.v1', JSON.stringify({ style: { manga: 'resume' } }));
    expect(migrateAppearance(store)).toBe(false);
    expect(patchAppearance(() => ({ pureBlack: true }), store).style.manga).toBe('resume');
  });

  it('لون العلامة القديم لا يغيّر اللون الأساسي الجديد', () => {
    expect(brandOf({ accent: {} })).toBeNull();
    const root = node();
    applyAppearance('manga', [root], { style: {}, accent: { brand: 'teal' }, pureBlack: false });
    expect(root.props.get('--brand')).toBe('#f2f2f2');
    expect(root.props.get('--accent')).toBe('#f2f2f2');
    applyAppearance('manga', [root], { style: {}, accent: {}, pureBlack: false });
    expect(root.props.get('--accent')).toBe('#f2f2f2');
  });
});

describe('المظهر', () => {
  it('اختيار اللون يبقى فعالًا في الجلسة عند رفض التخزين', () => {
    const storage = { getItem: () => null, setItem: () => { throw new Error('quota'); } };
    writeAppearance({ style: {}, accent: { anime: 'gold' }, pureBlack: false }, storage);
    expect(accentOf('anime', readAppearance(storage))).toBe('#c9a227');
  });
  // قرار المالك (4 ديسمبر 2026): الأساسي أبيض لا بنفسجي — التطبيق أبيض وأسود، واللون اختيار في المظهر
  it('الأبيض هو الأساسي لكل الأقسام والموحد، مع احترام اللون المحفوظ لكل واحد', () => {
    for (const section of ['manga', 'anime', 'cinema', 'unified']) {
      const root = node();
      applyAppearance(section, [root], { accent: {}, pureBlack: false });
      expect(root.props.get('--accent'), section).toBe('#f2f2f2');
      applyAppearance(section, [root], { accent: { [section]: 'gold' }, pureBlack: false });
      expect(root.props.get('--accent'), section).toBe('#c9a227');
    }
  });
  it('تسعة عشر لونًا أولها ألوان الأقسام الثلاثة بأسماء ألوان فقط، والأبيض هو الأساسي لا خيار مكرر، وخمسة أنماط', () => {
    expect(ACCENTS).toHaveLength(19);
    expect(ACCENTS.slice(0, 3).map((c) => c.name)).toEqual(['بنفسجي', 'أزرق', 'أحمر']);
    expect(ACCENTS.some((c) => c.id === 'white' || c.name === 'أبيض')).toBe(false);
    expect(new Set(ACCENTS.map((c) => c.hex)).size).toBe(19);
    expect(WORK_STYLES.map((s) => s.id)).toEqual(['core', 'platform', 'card', 'screen', 'episode']);
  });

  it('بلا اختيار: النمط الأساسي واللون الأبيض', () => {
    const s = memory();
    const a = readAppearance(s);
    expect(workStyleOf('anime', a)).toBe('core');
    expect(accentOf('anime', a)).toBeNull();
    const root = node();
    applyAppearance('anime', [root], a);
    expect(root.props.get('--accent')).toBe('#f2f2f2');
  });

  it('اختيار محفوظ يُقرأ كما هو؛ وقيمة تالفة ترجع للأساسي', () => {
    const s = memory();
    writeAppearance({ style: { anime: 'card' }, accent: { anime: 'gold' }, pureBlack: false }, s);
    const a = readAppearance(s);
    expect(workStyleOf('anime', a)).toBe('card');
    expect(accentOf('anime', a)).toBe('#c9a227');
    expect(workStyleOf('anime', { style: { anime: 'nope' } })).toBe('core');
    s.setItem('vantara.appearance.v1', '{bad');
    expect(readAppearance(s)).toEqual({ style: {}, accent: {}, pureBlack: false, unifiedLook: false, material: 'current' });
  });

  it('اللون يصل لجذر التطبيق و<html> معًا، ويُمسح كله عند الرجوع للون المصمّم', () => {
    const root = node();
    const html = node();
    applyAppearance('anime', [root, html], { style: {}, accent: { anime: 'teal' }, pureBlack: false });
    for (const n of [root, html]) {
      expect(n.props.get('--accent')).toBe('#169c9a');
      // الأسطح محايدة لا يصبغها لون القسم (قرار المالك): لا تُكتب على القسم أصلًا، ومصدرها tokens.css وحده
      expect([...n.props.keys()].filter((k) => /^--(bg|surface|text|line|ink)/.test(k))).toEqual([]);
    }
    // قسم آخر بلا اختيار: لا يبقى لون الأنمي عالقًا عليه
    applyAppearance('cinema', [root, html], { style: {}, accent: { anime: 'teal' }, pureBlack: false });
    expect(root.props.get('--accent')).toBe('#f2f2f2');
    expect(html.props.get('--accent')).toBe('#f2f2f2');
  });

  it('أسود صافي: خلفية سوداء تمامًا مع لون القسم المصمّم أو المختار، وشريط النظام أسود', () => {
    expect(paletteVars(null)).toEqual({});
    const root = { ...node(), dataset: {} }; const page = node();
    expect(applyShellAppearance([root], true)).toBe('#000000');
    applyAppearance('manga', [page], { style: {}, accent: { manga: 'rose' }, pureBlack: true });
    expect(root.dataset.black).toBe('on');
    expect(page.props.get('--accent')).toBe('#cf5f95');
  });

  it('إطفاء «أسود صافٍ»: سطح واحد من مصدر واحد، لا جذر رمادي وصفحات سوداء (بلاغ المالك بصورته، 31 ديسمبر)', () => {
    const root = { ...node(), dataset: {} }; const pages = [node(), node(), node(), node()];
    expect(applyShellAppearance([root], false)).toBe('#101010');
    expect(root.dataset.black).toBe('off');
    ['manga', 'anime', 'cinema', 'unified'].forEach((id, i) => applyAppearance(id, [pages[i]], { style: {}, accent: { anime: 'gold' }, pureBlack: false }));
    const surface = /^--(bg|surface|text|line|ink)/;
    for (const n of [root, ...pages]) expect([...n.props.keys()].filter((k) => surface.test(k))).toEqual([]);
    expect(toneCss({ style: {}, accent: {}, pureBlack: false })).not.toMatch(/--(bg|surface|text-\d|line)/);
    // والمجموعتان في tokens.css بالأسماء نفسها، وقيمة JS نفسها (شريط النظام)
    const css = readFileSync(new URL('./tokens.css', import.meta.url), 'utf8');
    const set = (sel) => Object.fromEntries([...css.slice(css.indexOf(sel)).match(/\{([^}]*)\}/)[1].matchAll(/(--[\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2]]));
    const on = set("[data-black='on']"), off = set("[data-black='off'] {");
    expect(Object.keys(off).sort()).toEqual(Object.keys(on).sort());
    expect([on['--bg'], off['--bg']]).toEqual(['#000', PAGE_BG.off]);
    expect(off['--ink']).toBe([1, 3, 5].map((i) => parseInt(PAGE_BG.off.slice(i, i + 2), 16)).join(' '));
  });

  it('النص فوق اللون المختار يُحسب من تباينه: أسود فوق الأبيض والفاتح، وأبيض فوق الداكن', () => {
    expect(onAccent('#e6e6ec')).toBe('#0a0a0a');
    expect(onAccent('#c9a227')).toBe('#0a0a0a');
    expect(onAccent('#9fb03c')).toBe('#0a0a0a');
    expect(onAccent('#c1121f')).toBe('#ffffff');
    expect(onAccent('#5260d2')).toBe('#ffffff');
    expect(paletteVars('#e6e6ec')['--on-accent']).toBe('#0a0a0a');
    // الألوان المتوسطة (حتى البنفسجي والأزرق): اللون الداكن أوضح للنص الصغير
    expect(onAccent('#8f5cff')).toBe('#0a0a0a');
    expect(onAccent('#3b82f6')).toBe('#0a0a0a');
  });

  it('كل ألوان الأقسام العشرين تقرأ عليها النصوص الصغيرة بنسبة تباين 4.5:1 أو أعلى', () => {
    const luminance = hex => {
      const ch = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
        .map(v => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
      return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
    };
    const contrast = (a, b) => {
      const [hi, lo] = [luminance(a), luminance(b)].sort((a, b) => b - a);
      return (hi + 0.05) / (lo + 0.05);
    };
    for (const a of ACCENTS) {
      expect(contrast(a.hex, onAccent(a.hex)), a.id).toBeGreaterThanOrEqual(4.5);
      const vars = paletteVars(a.hex);
      expect(vars['--on-accent']).toBe(onAccent(a.hex));
    }
  });

  it('الأوراق تلبس الأبيض الأساسي أو لون القسم المختار', () => {
    expect(toneCss({ style: {}, accent: {}, pureBlack: false })).toContain(".v35 [data-tone='anime']{--accent:#f2f2f2");
    const css = toneCss({ style: {}, accent: { anime: 'gold' }, pureBlack: false });
    expect(css).toContain(".v35 [data-tone='anime']{");
    expect(css).toContain('--accent:#c9a227');
    expect(css).toContain('--on-accent:#0a0a0a');
    expect(css).toContain("[data-tone='cinema']{--accent:#f2f2f2");
  });
});

describe('لون ما يُفتح من الواجهة (المشغّل والقارئ والأوراق) = لون الواجهة نفسه', () => {
  it('لون القسم المختار، وإلا البنفسجي الأساسي (لا أزرق/أحمر مصمّم)، ومع التوحيد لون الموحد', async () => {
    const { liveAccent, toneCss, BRAND_DEFAULT } = await import('./appearance.js');
    const a = { accent: { manga: 'emerald', cinema: 'gold', unified: 'rose' } };
    const hex = (id) => ACCENTS.find((c) => c.id === id)?.hex;
    expect(liveAccent('manga', {}, a)).toBe(hex('emerald'));
    expect(liveAccent('cinema', {}, a)).toBe(hex('gold'));
    expect(liveAccent('anime', {}, a)).toBe(BRAND_DEFAULT);
    expect(liveAccent('cinema', { unified: true }, a)).toBe(hex('rose'));
    expect(liveAccent('anime', { unified: true }, { accent: {} })).toBe(BRAND_DEFAULT);
    // أوراق السيرفرات بنغمة القسم تلبس لون الموحد مع التوحيد
    expect(toneCss(a, { unified: true })).toContain(`[data-tone='cinema']{--accent:${hex('rose')}`);
    expect(toneCss(a)).toContain(`[data-tone='cinema']{--accent:${hex('gold')}`);
  });
});

describe('«النمط الموحد» إعداد مستقل عن توحيد المحتوى (قرار المالك، 13 نوفمبر)', () => {
  it('مقفل افتراضيًا، ويُحفظ ويُقرأ، ولا يمسّ أنماط الأقسام', () => {
    const storage = memory();
    expect(unifiedLookOn(readAppearance(storage))).toBe(false);
    patchAppearance(() => ({ unifiedLook: true }), storage);
    const a = readAppearance(storage);
    expect(unifiedLookOn(a)).toBe(true);
    expect(a.style).toEqual({});
    patchAppearance(() => ({ unifiedLook: false }), storage);
    expect(unifiedLookOn(readAppearance(storage))).toBe(false);
  });
});

describe('Glass in Stable (owner, 22 November): locked "under development"; Debug and local development only', async () => {
  const { glassAvailable, glassChosen } = await import('./appearance.js');
  it('a shipped Stable build (version baked, no debug channel) never applies Glass, even if chosen before', () => {
    expect(glassAvailable({ channel: null, development: false })).toBe(false);
    expect(glassChosen({ material: 'glass' }, false)).toBe(false);
  });
  it('Debug builds and local development keep it, and the normal look is untouched everywhere', () => {
    expect(glassAvailable({ channel: 'debug', development: false })).toBe(true);
    expect(glassAvailable({ channel: null, development: true })).toBe(true);
    expect(glassChosen({ material: 'glass' }, true)).toBe(true);
    expect(glassChosen({ material: 'current' }, true)).toBe(false);
    expect(glassChosen({ material: 'current' }, false)).toBe(false);
  });
});

describe('approved neutral navigation shell', () => {
  it('defaults to OLED, respects explicit false, and never tints chrome with a section colour', async () => {
    const { applyShellAppearance, shellOLED, sectionNavColor } = await import('./appearance.js');
    const storage = memory();
    expect(shellOLED(storage)).toBe(true);
    writeAppearance({ accent: { anime: 'emerald' }, pureBlack: false }, storage);
    expect(shellOLED(storage)).toBe(false);
    const root = { ...node(), dataset: {} }, home = node();
    const look = readAppearance(storage);
    applyShellAppearance([root], shellOLED(storage));
    applyAppearance('anime', [home], look);
    expect(root.props.get('--accent')).toBe('#f2f2f2'); // أبيض فانتارا الواحد، كان هنا أبيض ثانٍ (#fff)
    expect(root.dataset.black).toBe('off');
    expect(home.props.get('--accent')).toBe('#22966a');
    expect(sectionNavColor('anime', look)).toBe('#22966a');
    expect(sectionNavColor('cinema', look)).toBe('#f2f2f2');
  });
});

describe('switching sections does not repaint colours that did not change (Motion System M01)', () => {
  // A real style object: removing then setting the same value is still a change for the browser, and these
  // are inherited properties on the root and every section, so every element under them was recalculated.
  const live = () => {
    const props = new Map(); const writes = [];
    return { writes, props, style: {
      getPropertyValue: (k) => props.get(k) ?? '',
      setProperty: (k, v) => { writes.push(['set', k]); props.set(k, v); },
      removeProperty: (k) => { writes.push(['remove', k]); props.delete(k); },
    } };
  };
  it('the same colours on the same section write nothing; a changed choice writes only what changed', () => {
    const view = live();
    const a = { style: {}, accent: {}, pureBlack: false };
    applyAppearance('anime', [view], a);
    const first = new Map(view.props);
    view.writes.length = 0;
    applyAppearance('anime', [view], a);
    expect(view.writes).toEqual([]);
    applyAppearance('anime', [view], { ...a, accent: { anime: 'gold' } });
    expect(view.writes.length).toBeGreaterThan(0);
    expect(view.writes.every(([op]) => op === 'set')).toBe(true);
    expect(view.props.get('--accent')).not.toBe(first.get('--accent'));
    expect(view.props.has('--bg')).toBe(false);
  });
  it('a style wiped from outside is written again', () => {
    const view = live();
    const a = { style: {}, accent: {}, pureBlack: false };
    applyAppearance('cinema', [view], a);
    view.props.clear();
    applyAppearance('cinema', [view], a);
    expect(view.props.get('--brand')).toBeTruthy();
    expect(view.props.get('--accent')).toBeTruthy();
  });
});
