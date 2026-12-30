/**
 * مركز الإعدادات: صفحة رئيسية لفئات، وكل فئة تفتح صفحة خياراتها وحدها (`settingsPane` بنظام
 * الصفحات نفسه). الخيارات القديمة كلها باقية بمفاتيحها؛ هنا ترتيبها فقط، و«المظهر والتخصيص» كاملة.
 */

import { ACCENTS, BRAND_DEFAULT, HOME_STYLES, glassAvailable, homeStyleOf, preferenceSaved, readAppearance, sectionNavColor, shellOLED, stylesOf, workStyleOf } from './appearance.js';
import { modeOf, readStructure, SECTION_ORDER, setUnifyContent, writeStructure } from './experience.js';
import { homePreview, homeStylePreview, previewPicture, workPreview } from './look-previews.js';
import { renderAddonRowsSetting } from './cinema/addon-rows-view.js';

/**
 * الفئات بترتيب المالك (اعتماد 4 ديسمبر 2026، docs/brand/DECISIONS.ar.md): تجربتك، المحتوى، أنت، ثم المساعدة والمتقدم.
 * `band`: المجموعة التي تظهر تحتها في الرئيسية. `groups`: مجموعات الإعدادات القديمة التي انتقلت إليها (للاختبار والتوثيق).
 */
export const CATEGORIES = Object.freeze([
  { id: 'appearance', band: 'تجربتك', icon: 'palette', title: 'المظهر', sub: 'ألوان الأقسام وأنماط الصفحات', groups: ['المظهر'] },
  { id: 'alerts', band: 'تجربتك', icon: 'bell', title: 'الإشعارات', sub: 'الجوال وداخل التطبيق والأنواع', groups: ['التنبيهات'] },
  { id: 'playback', band: 'تجربتك', icon: 'play', title: 'التشغيل والقراءة', sub: 'الترجمة العربية وملفاتها', groups: ['الترجمة', 'ملفات الترجمة على الجوال'] },
  { id: 'addons', band: 'المحتوى', icon: 'puzzle', title: 'الإضافات والمصادر', sub: 'مصادر المحتوى التي أضفتها', groups: [] },
  { id: 'storage', band: 'المحتوى', icon: 'downloads', title: 'التحميلات والتخزين', sub: 'المساحة على جهازك وما يُحذف بأمان', groups: [] },
  { id: 'privacy', band: 'أنت', icon: 'eye', title: 'الخصوصية والأصدقاء', sub: 'ما يراه أصدقاؤك وما تراه أنت', groups: ['ما يراه أصدقاؤك', 'ما تراه أنت'] },
  { id: 'accounts', band: 'أنت', icon: 'shield', title: 'الحساب والأمان', sub: 'رمز PIN وكلمة المرور وتبديل الحساب', groups: ['الحساب', 'الخصوصية'] },
  { id: 'sync', band: 'أنت', icon: 'refresh', title: 'المزامنة والنسخ الاحتياطي', sub: 'حالة المزامنة والمزامنة الآن', groups: ['حالة المزامنة', 'المحتوى'] },
  { id: 'about', band: '', icon: 'info', title: 'المساعدة وعن التطبيق', sub: 'أبلغ عن مشكلة، ما الجديد، الإصدار', groups: ['المساعدة', 'عن التطبيق'] },
  { id: 'advanced', band: '', icon: 'sliders', title: 'المتقدم', sub: 'أدوات Debug ومنطقة الخطر', groups: ['أدوات Debug', 'الواجهة الأصلية', 'فحص المصادر', 'منطقة الخطر', 'قراءة المصادر في الويب'] },
]);
const SUB_PANES = Object.freeze([
  { id: 'serverManage', icon: 'server', title: 'إدارة الخادم', sub: 'هوية الخادم والدعوات والأعضاء والترحيل', groups: [] },
  { id: 'trust', icon: 'users', title: 'الاسترداد والثقة', sub: 'أعضاء VANTARA Trust الموثوقون', groups: [] },
]);
/**
 * الفئات التي فيها شيء لهذا الحساب على هذه المنصة. فئة تفتح صفحة فارغة لا تُعرض: المزامنة لحساب محلي، و«التشغيل
 * والقراءة» حيث لا ترجمة (كل خياراتها اليوم للترجمة).
 */
export const visibleCategories = ({ localMode = false, translation = false } = {}) =>
  CATEGORIES.filter((c) => !(localMode && c.id === 'sync') && !(!translation && c.id === 'playback'));
export const categoryOf = (id) => CATEGORIES.find((c) => c.id === id) ?? SUB_PANES.find((c) => c.id === id) ?? null;

export const SECTION_NAMES = Object.freeze({ manga: 'المانجا', anime: 'الأنمي', cinema: 'السينما' });

/**
 * بطاقة «المظهر والتخصيص» في رأس الفئات: الأقسام الثلاثة بلقطاتها الحقيقية وألوانها الحالية،
 * فتُرى الواجهة قبل أن تُفتح. مقاس اللقطات محجوز (aspect-ratio) فلا تقفز البطاقة.
 */
export function appearanceFeature({ el, glyph }, run, storage) {
  const doc = globalThis.document;
  const look = readAppearance(storage);
  const mode = modeOf(readStructure(storage));
  const c = categoryOf('appearance');
  const b = el('button', 'settings-feature');
  b.type = 'button';
  b.onclick = run;
  const shots = el('span', 'settings-feature-shots');
  shots.setAttribute('aria-hidden', 'true');
  for (const section of ['manga', 'anime', 'cinema']) {
    const f = el('span', 'look-frame');
    f.append(previewPicture(doc, (vp) => homePreview(section, vp), ''));
    const hex = ACCENTS.find((x) => x.id === look.accent?.[section])?.hex;
    if (hex) f.style.setProperty('--sw', hex);
    shots.append(f);
  }
  const text = el('span', 'settings-feature-text');
  text.append(el('strong', null, c.title), el('small', null, mode === 'content' ? 'محتوى موحّد' : 'كل قسم بشاشته'));
  b.append(shots, text);
  b.insertAdjacentHTML('beforeend', glyph('chevron', { cls: 'icon chev' }));
  return b;
}

/**
 * صفحة «المظهر والتخصيص».
 * @param {HTMLElement} body
 * @param {{ el: Function, glyph: Function, openSheet: Function, closeSheet: Function, toast: Function,
 *   patchAppearance: Function, apply: Function, rerender: Function, storage?: Storage }} ctx
 */
/** تبويب القسم المفتوح في «بطاقات الأعمال»: يبقى بين إعادات الرسم في الجلسة نفسها. */
let lookSection = null;

export function renderAppearancePane(body, ctx) {
  const { el, glyph, openSheet, closeSheet } = ctx;
  const doc = body.ownerDocument ?? globalThis.document;
  const look = readAppearance(ctx.storage);
  const structure = readStructure(ctx.storage);
  const saveLook = (change) => {
    ctx.patchAppearance(change);
    ctx.apply('look');
    ctx.rerender();
    if (!preferenceSaved()) ctx.toast('تعذّر حفظ الإعداد على الجهاز؛ سيبقى خلال هذه الجلسة فقط.');
  };
  const saveStructure = (next) => {
    writeStructure(next, ctx.storage);
    ctx.apply('structure');
    ctx.rerender();
    if (!preferenceSaved()) ctx.toast('تعذّر حفظ الإعداد على الجهاز؛ سيبقى خلال هذه الجلسة فقط.');
  };

  const head = (eyebrow, title, intro) => {
    const h = el('div', 'settings-group-label');
    const eb = el('span', 'settings-eyebrow', eyebrow);
    eb.dir = 'ltr';
    h.append(eb, el('span', 'settings-title', title));
    body.append(h);
    if (intro) body.append(el('p', 'look-intro', intro));
  };
  const tile = ({ pathOf, alt, title, sub, onClick, disabled = false, pressed = null, chip = null, badge = null }) => {
    const b = el('button', 'look-tile');
    b.type = 'button';
    if (pressed !== null) b.setAttribute('aria-pressed', String(pressed));
    if (disabled) b.disabled = true;
    else if (onClick) b.onclick = onClick;
    const frame = el('span', 'look-frame');
    frame.append(previewPicture(doc, pathOf, alt));
    if (badge) frame.append(el('span', 'look-badge', badge));
    const text = el('span', 'look-tile-text');
    const t = el('strong', null, title);
    text.append(t);
    if (chip) {
      const c = el('i', 'look-chip');
      c.style.setProperty('--sw', chip);
      t.prepend(c);
    }
    if (sub) text.append(el('small', null, sub));
    b.append(frame, text);
    return b;
  };
  const tiles = (cls = '') => el('div', `look-tiles${cls ? ` ${cls}` : ''}`);

  // ── بطاقات الأعمال (التصميم المعتمد، docs/brand/appearance review-01): تبويب لكل قسم، ثم صورة واحدة كبيرة في
  // المنتصف لصفحة العمل بالنمط المختار، وتحتها أسماء الأنماط أزرارًا تُمرَّر أفقيًا. الضغط يختار فورًا ويبدّل الصورة
  // بسلاسة. «النمط الموحد» مفعّل: قفل على كل الأنماط بلا رسالة تغطي الشاشة (قرار المالك) ──
  head('CARDS', 'بطاقات الأعمال', 'تصميم صفحة العمل لكل قسم على حدة.');
  const SECTIONS_ORDER = ['manga', 'anime', 'cinema'];
  if (!SECTIONS_ORDER.includes(lookSection)) lookSection = SECTIONS_ORDER.includes(ctx.section) ? ctx.section : 'manga';
  const locked = look.unifiedLook === true;
  const picker = el('div', `look-picker${locked ? ' is-locked' : ''}`);
  const tabsRow = el('div', 'look-sections');
  tabsRow.setAttribute('role', 'tablist');
  const stage = el('div', 'look-stage');
  const chips = el('div', 'look-chips');
  chips.setAttribute('role', 'radiogroup');
  const cards = tiles('look-tiles--styles');
  let shown = null;
  const showPreview = (section, styleId, name) => {
    const key = `${section}:${styleId}`;
    if (shown === key) return;
    shown = key;
    const pic = previewPicture(doc, (vp) => workPreview(section, styleId, vp), `صفحة عمل ${SECTIONS_NAME(section)}: ${name}`);
    pic.className = 'look-stage-pic';
    const old = [...stage.children];
    stage.append(pic);
    // التبديل: الجديدة تظهر فوق القديمة ثم تُزال القديمة بعد انتهاء الحركة
    setTimeout(() => { for (const n of old) n.remove(); }, 380);
  };
  const paintStyles = () => {
    const section = lookSection;
    const list = stylesOf(section);
    const current = list.find((s) => s.id === workStyleOf(section, look)) ?? list[0];
    showPreview(section, current.id, current.name);
    chips.replaceChildren(...list.map((s) => {
      const on = s.id === current.id;
      const c = el('button', `look-chip${on ? ' is-on' : ''}`);
      c.type = 'button';
      c.setAttribute('role', 'radio');
      c.setAttribute('aria-checked', String(on));
      c.title = s.note ?? s.name;
      if (locked || s.soon) {
        c.disabled = true;
        c.insertAdjacentHTML('beforeend', glyph('lock', { size: 14 }));
      } else if (on) c.insertAdjacentHTML('beforeend', glyph('check', { size: 14 }));
      c.append(el('span', null, s.name));
      if (!locked && !s.soon) c.onclick = () => { if (!on) saveLook((a) => ({ style: { ...a.style, [section]: s.id } })); };
      return c;
    }));
    // نفس الأنماط بطاقاتٍ صغيرة لمن يقارن (مخفية في التصميم، تبقى لقارئ الشاشة والاختبارات)
    cards.replaceChildren(...list.map((s) => tile({
      pathOf: (vp) => workPreview(section, s.id, vp), alt: `صفحة عمل ${SECTION_NAMES[section]}: ${s.name}`, title: s.name,
      sub: s.soon ? 'قريبًا' : s.note, pressed: s.id === current.id, disabled: Boolean(s.soon) || locked, badge: s.soon ? 'قريبًا' : null,
      onClick: () => { if (!locked && s.id !== current.id) saveLook((a) => ({ style: { ...a.style, [section]: s.id } })); },
    })));
    for (const t of tabsRow.children) t.setAttribute('aria-selected', String(t.dataset.arg === section));
  };
  const SECTIONS_NAME = (id) => SECTION_NAMES[id];
  for (const section of SECTIONS_ORDER) {
    const t = el('button', 'look-section');
    t.type = 'button';
    t.dataset.arg = section;
    t.setAttribute('role', 'tab');
    t.style.setProperty('--tone', sectionNavColor(section));
    t.innerHTML = glyph(section, { size: 22, solid: true });
    t.append(el('b', null, SECTION_NAMES[section]));
    t.onclick = () => { if (lookSection !== section) { lookSection = section; paintStyles(); } };
    tabsRow.append(t);
  }
  paintStyles();
  picker.append(tabsRow, stage, chips, cards);
  body.append(picker);

  // ── بنر الرئيسية على الجوال (اعتماد المالك، 30 ديسمبر 2026): السينمائي الأساس، والهادي خيار ──
  head('HOME', 'بنر الرئيسية', 'شكل أعلى الرئيسية على الجوال في الأقسام الثلاثة.');
  const homeTiles = tiles('look-tiles--home');
  for (const s of HOME_STYLES) {
    const on = homeStyleOf(look) === s.id;
    homeTiles.append(tile({
      pathOf: () => homeStylePreview(s.id), alt: `الرئيسية بالشكل ${s.name}`, title: s.name, sub: s.note, pressed: on,
      onClick: () => { if (!on) saveLook(() => ({ home: s.id })); },
    }));
  }
  body.append(homeTiles);

  // ── ألوان الأقسام: لقطة رئيسية كل قسم، ولونه المختار ──
  head('COLORS', 'ألوان الأقسام', 'اللون يظهر في الأزرار والتحديد ومؤشر التنقل؛ أسطح الشريط تبقى فحمية.');
  // قرار المالك: لا معاينة للألوان (الفرق ظاهر في التطبيق نفسه)؛ المعاينات للأنماط والواجهات وحدها
  const colors = el('div', 'settings-list');
  // منتقي اللون: دوائر كبيرة على شبكة، والمختار باسمه فوق، واللمسة تطبّق ثم تُغلق (لا معاينة حية)
  const swatchSheet = (title, current, resetLabel, resetHex, pick) => openSheet((sheet) => {
    const opts = [{ id: null, name: resetLabel, hex: resetHex ?? BRAND_DEFAULT }, ...ACCENTS];
    const now = opts.find((o) => o.id === (current ?? null)) ?? opts[0];
    const head = el('div', 'look-pal-head');
    const dot = el('i', 'look-pal-dot'); dot.style.setProperty('--sw', now.hex);
    const name = el('strong', null, now.name);
    const lbl = el('div'); lbl.append(el('small', null, title), name);
    head.append(dot, lbl);
    const grid = el('div', 'look-pal');
    grid.setAttribute('role', 'radiogroup');
    grid.setAttribute('aria-label', title);
    for (const c of opts) {
      const on = c.id === (current ?? null);
      const b = el('button', `look-pal-sw${on ? ' on' : ''}${c.id ? '' : ' is-default'}`);
      b.type = 'button';
      b.setAttribute('role', 'radio');
      b.setAttribute('aria-checked', String(on));
      b.setAttribute('aria-label', c.name);
      b.style.setProperty('--sw', c.hex);
      b.innerHTML = glyph('check', { size: 18 });
      b.onclick = () => {
        for (const x of grid.children) { x.classList.toggle('on', x === b); x.setAttribute('aria-checked', String(x === b)); }
        dot.style.setProperty('--sw', c.hex); name.textContent = c.name;
        setTimeout(() => { closeSheet(); pick(c.id); }, 180);
      };
      grid.append(b);
    }
    sheet.append(head, grid);
  });
  const SECTION_NAMES_ALL = { ...SECTION_NAMES, unified: 'الموحد' };
  for (const section of ['manga', 'anime', 'cinema', 'unified']) {
    const chosen = ACCENTS.find((c) => c.id === look.accent?.[section]);
    const row = el('button', 'setting look-brand');
    row.type = 'button';
    row.innerHTML = glyph('palette');
    const tx = el('div');
    tx.append(el('strong', null, `لون ${SECTION_NAMES_ALL[section]}`), el('small', null, section === 'unified' ? 'لون الواجهة حين توحّد المحتوى' : 'الأزرار والتحديد ومؤشر التنقل'));
    const val = el('span', 'value');
    const chip = el('i', 'look-chip');
    chip.style.setProperty('--sw', chosen?.hex ?? BRAND_DEFAULT);
    val.append(chip, doc.createTextNode(chosen?.name ?? 'أبيض'));
    row.append(tx, val);
    row.insertAdjacentHTML('beforeend', glyph('chevron', { cls: 'icon chev' }));
    row.onclick = () => swatchSheet(`لون ${SECTION_NAMES_ALL[section]}`, chosen?.id ?? null, 'أبيض', BRAND_DEFAULT, (id) => saveLook((a) => {
      const accent = { ...a.accent };
      if (id) accent[section] = id;
      else delete accent[section];
      return { accent };
    }));
    colors.append(row);
  }
  body.append(colors);

  // ── الخلفية الداكنة الصريحة ──
  head('DISPLAY', 'الخلفية');
  const dark = el('div', 'settings-list');
  dark.append(toggleRow(ctx, 'moon', 'الخلفية الداكنة الصريحة', 'أسود كامل بدل الداكن. على شاشات OLED يُطفأ البكسل الأسود فيوفّر شيئًا من الطاقة.', shellOLED(ctx.storage), (on) => saveLook(() => ({ pureBlack: on }))));
  body.append(dark);

  // ── المادة (قرار المالك، 21 نوفمبر): «الحالي» الافتراضي، وGlass خيار مستقل. الخطة: docs/audits/GLASS_UI_PLACEMENT.md ──
  head('MATERIAL', 'المادة');
  const material = el('div', 'settings-list');
  // Stable: الخيار ظاهر ومقفل «قيد التطوير» (قرار المالك، 22 نوفمبر). Debug: يعمل كما هو للتجربة
  material.append(glassAvailable()
    ? toggleRow(ctx, 'spark', 'التأثير الزجاجي (تجريبي)', 'قيد التطوير وفيه مشاكل معروفة نعمل عليها. شريط التنقل والتحديد من زجاج سائل يكسر الضوء بلون كل قسم، وإطفاؤه يرجع المظهر الحالي كما هو.', look.material === 'glass', (on) => saveLook(() => ({ material: on ? 'glass' : 'current' })))
    : toggleRow(ctx, 'spark', 'التأثير الزجاجي', 'قيد التطوير. يتوفر في تحديث قادم.', false, () => {}, { disabled: true }));
  body.append(material);

  // ── أنماط العرض والتكامل: حالتان فقط (قرار المالك: «توحيد الشاشات» محذوف) ──
  head('STRUCTURE', 'أنماط العرض والتكامل', 'العرض فقط يتغيّر: مكتباتك وتقدّمك وتشغيل كل نوع كما هي، وترجع متى شئت.');
  const mode = modeOf(structure);
  const toggles = el('div', 'settings-list');
  toggles.append(
    toggleRow(ctx, 'grid', 'توحيد المحتوى', 'تطبيق واحد لكل أعمالك: رئيسية ومكتبة وبحث واستكشاف بفلتر الأنواع', structure.unifyContent, (on) => saveStructure(setUnifyContent(structure, on))),
    // خياران منفصلان (قرار المالك): المحتوى الموحد يجمع الأقسام، والنمط الموحد شكل صفحة العمل
    toggleRow(ctx, 'layers', 'النمط الموحد', 'صفحة عمل واحدة الشكل للمانجا والأنمي والسينما: الغلاف بعرض الصفحة، وزر واحد، وألسنة', look.unifiedLook === true, (on) => saveLook(() => ({ unifiedLook: on }))),
  );
  body.append(toggles);
  if (mode === 'independent') {
    body.append(el('p', 'look-caption', 'الآن: كل قسم بشاشته وتصميمه.'));
    const strip = tiles('look-tiles--static look-fade');
    for (const section of SECTION_ORDER) {
      const fig = el('figure', 'look-tile look-tile--static');
      const frame = el('span', 'look-frame');
      frame.append(previewPicture(doc, (vp) => homePreview(section, vp), `رئيسية ${SECTION_NAMES[section]}`));
      fig.append(frame, el('figcaption', null, SECTION_NAMES[section]));
      strip.append(fig);
    }
    body.append(strip);
  } else {
    body.append(el('p', 'look-caption', 'الآن: رئيسية ومكتبة واحدة لكل أعمالك بتصميم VANTARA الموحّد.'));
    const fig = el('figure', 'look-tile look-tile--static look-unified look-fade');
    const frame = el('span', 'look-frame');
    frame.append(previewPicture(doc, (vp) => homePreview('unified', vp), 'الرئيسية الموحدة'));
    fig.append(frame, el('figcaption', null, 'الرئيسية الموحدة'));
    body.append(fig);
  }

  // ── صفوف كتالوجات الإضافات تحت أقسام رئيسية السينما (قرار المالك، 23 ديسمبر 2026): مطفأة، والأقسام وترتيبها ثابتة ──
  if (ctx.addonRows) {
    head('ADDON ROWS', 'صفوف الإضافات', 'كتالوجات إضافاتك صفوفًا في آخر رئيسية السينما. الأقسام الحالية تبقى كما هي.');
    const host = el('div');
    body.append(host);
    void renderAddonRowsSetting(host, { ...ctx.addonRows, el, toast: ctx.toast, toggle: (title, sub, on, change) => toggleRow(ctx, 'puzzle', title, sub, on, change) });
  }
}

function toggleRow({ el, glyph }, icon, title, sub, checked, onChange, { disabled = false } = {}) {
  const d = el('label', `setting${disabled ? ' setting--disabled' : ''}`);
  d.innerHTML = glyph(icon);
  const t = el('div');
  t.append(el('strong', null, title));
  if (sub) t.append(el('small', null, sub));
  const input = el('input');
  input.type = 'checkbox';
  input.className = 'switch-input';
  input.setAttribute('role', 'switch');
  input.checked = checked;
  input.disabled = disabled;
  input.onchange = () => onChange(input.checked);
  d.append(t, input);
  return d;
}
