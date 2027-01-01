/**
 * «المظهر» استوديو: المعاينة الحية هي الشاشة، والاختيارات تحتها (الجوال) أو بجانبها (الكمبيوتر). كل ضغطة تُحفظ وتظهر في
 * المعاينة فورًا، والصفحة لا تُبنى من جديد: الإطار الحي يبقى نفسه.
 */
import { ACCENTS, BRAND_DEFAULT, glassAvailable, homeStyleOf, homeStylesOf, onAccent, preferenceSaved, readAppearance, shellOLED, stylesOf, workStyleOf } from '../appearance.js';
import { readStructure, setUnifyContent, writeStructure } from '../experience.js';
import { SECTION_LABEL, openSection, previewState, sectionTabs, setOpenSection, stage } from './kit.js';
import { styleSketch } from './sketch.js';
import { reveal } from '../motion-system.js';
import { scopeTag } from './scope.js';
import '../../lib/tune/look.js';
import { pref, prefDefs, setPref } from '../../lib/prefs.js';

export const LOOK_TOOLS = Object.freeze([
  { id: 'style', icon: 'layers', label: 'النمط', view: 'work' },
  { id: 'banner', icon: 'image', label: 'البنر', view: 'home' },
  { id: 'color', icon: 'palette', label: 'اللون', view: 'home' },
  { id: 'surface', icon: 'moon', label: 'الخلفية', view: 'home' },
  { id: 'motion', icon: 'spark', label: 'الحركة', view: 'home' },
  { id: 'unify', icon: 'grid', label: 'التوحيد', view: 'home' },
]);
let tool = 'style';
let colorTarget = null;

/** @param {{ el, glyph, toast, storage, patchAppearance, apply, section, account, wide }} ctx */
export function renderAppearanceStudio(body, ctx) {
  const { el, glyph, wide = false } = ctx;
  const storage = ctx.storage ?? globalThis.localStorage;
  let section = openSection(ctx.section);
  const toolOf = () => LOOK_TOOLS.find((t) => t.id === tool) ?? LOOK_TOOLS[0];
  // «لون الموحد» يُرى على الرئيسية الموحدة ولو لم تكن مفعّلة
  const state = () => { const s = previewState({ section, view: toolOf().view, account: ctx.account, storage }); s.dock = tool === 'surface' || tool === 'unify'; return tool === 'color' && colorTarget === 'unified' ? { ...s, unified: true } : s; };
  const root = el('div', `ls ls--look${wide ? ' ls--wide' : ''}`);
  const view = stage({ el, state: state(), label: 'معاينة حية للمظهر بعمل تجريبي', whole: true });
  const panel = el('div', 'ls-panel');
  const caption = el('p', 'ls-caption');

  const said = () => { if (!preferenceSaved()) ctx.toast('تعذّر حفظ الإعداد على الجهاز؛ سيبقى خلال هذه الجلسة فقط.'); };
  const saveLook = (change) => { ctx.patchAppearance(change); ctx.apply('look'); after(); };
  const saveStructure = (next) => { writeStructure(next, storage); ctx.apply('structure'); after(); };
  function after() { view.live?.update(state()); paint(); said(); }

  const option = ({ art, name, note, on, run, disabled = false }) => {
    const b = el('button', `ls-opt${on ? ' is-on' : ''}`);
    b.type = 'button';
    b.setAttribute('role', 'radio');
    b.setAttribute('aria-checked', String(on));
    b.title = note ?? name;
    b.disabled = disabled;
    b.append(art, el('span', 'ls-opt-name', name));
    b.onclick = () => { if (!on) run(); };
    return b;
  };
  const toggle = (title, note, on, change, { disabled = false } = {}) => {
    const row = el('label', `ls-toggle${disabled ? ' is-off' : ''}`);
    const text = el('span', 'ls-toggle-text');
    text.append(el('strong', null, title), el('small', null, note));
    const input = el('input', 'switch-input');
    input.type = 'checkbox';
    input.setAttribute('role', 'switch');
    input.checked = on;
    input.disabled = disabled;
    input.onchange = () => change(input.checked);
    row.append(text, input);
    return row;
  };
  /** ضبط باختيار واحد من عدة: اسمه وشرحه، وتحته الخيارات كلها ظاهرة. */
  const choice = (d, now, change) => {
    const box = el('div', 'ls-choice'), text = el('span', 'ls-toggle-text'), row = el('div', 'hs-scope-row');
    text.append(el('strong', null, d.title), el('small', null, d.note));
    row.setAttribute('role', 'radiogroup');
    row.setAttribute('aria-label', d.title);
    row.style.setProperty('--n', String(Math.min(3, d.options.length)));
    row.append(...d.options.map((o) => { const b = el('button', `hs-scope-opt${o.id === now ? ' is-on' : ''}`); b.type = 'button'; b.setAttribute('role', 'radio'); b.setAttribute('aria-checked', String(o.id === now)); b.append(el('strong', null, o.name)); b.onclick = () => { if (o.id !== now) change(o.id); }; return b; }));
    box.append(text, row);
    return box;
  };
  const options = (label, list) => { const r = el('div', 'ls-opts'); r.setAttribute('role', 'radiogroup'); r.setAttribute('aria-label', label); r.append(...list); return r; };

  const look = () => readAppearance(storage);
  const groups = {
    style() {
      const a = look();
      if (a.unifiedLook) {
        const box = el('div', 'ls-locked');
        const text = el('span', 'ls-toggle-text');
        text.append(el('strong', null, 'النمط الموحد مفعّل'), el('small', null, 'صفحة عمل واحدة الشكل في الأقسام الثلاثة. أوقفه لتختار لكل قسم نمطه.'));
        const b = el('button', 'ls-btn', 'أوقفه');
        b.type = 'button';
        b.onclick = () => saveLook(() => ({ unifiedLook: false }));
        box.append(text, b);
        return [box];
      }
      const now = workStyleOf(section, a);
      return [options(`نمط صفحة العمل في ${SECTION_LABEL[section]}`, stylesOf(section).map((s) => option({ art: styleSketch(section, s.id), name: s.name, note: s.note, on: s.id === now, disabled: Boolean(s.soon), run: () => saveLook((x) => ({ style: { ...x.style, [section]: s.id } })) })))];
    },
    banner: () => [options(`بنر رئيسية ${SECTION_LABEL[section] ?? 'الأنمي'}`, homeStylesOf(section).map((s) => option({ art: styleSketch('home', s.id), name: s.name, note: s.note, on: homeStyleOf(look(), section) === s.id, run: () => saveLook((x) => ({ homes: { ...x.homes, [section]: s.id } })) })))],
    color() {
      const a = look();
      const target = colorTarget === 'unified' ? 'unified' : section;
      const pick = el('div', 'ls-targets');
      pick.setAttribute('role', 'radiogroup');
      pick.setAttribute('aria-label', 'أين يظهر اللون');
      for (const [id, name] of [[section, `لون ${SECTION_LABEL[section]}`], ['unified', 'لون الموحد']]) {
        const b = el('button', `ls-target${id === target ? ' is-on' : ''}`, name);
        b.type = 'button';
        b.setAttribute('role', 'radio');
        b.setAttribute('aria-checked', String(id === target));
        b.onclick = () => { colorTarget = id === 'unified' ? 'unified' : null; view.live?.update(state()); paint(); };
        pick.append(b);
      }
      const now = a.accent?.[target] ?? null;
      const grid = el('div', 'ls-colors');
      grid.setAttribute('role', 'radiogroup');
      grid.setAttribute('aria-label', target === 'unified' ? 'لون الواجهة الموحدة' : `لون ${SECTION_LABEL[section]}`);
      for (const c of [{ id: null, name: 'أبيض', hex: BRAND_DEFAULT }, ...ACCENTS]) {
        const on = (c.id ?? null) === now;
        const b = el('button', `ls-color${on ? ' is-on' : ''}`);
        b.type = 'button';
        b.setAttribute('role', 'radio');
        b.setAttribute('aria-checked', String(on));
        b.setAttribute('aria-label', c.name);
        b.title = c.name;
        b.style.setProperty('--sw', c.hex);
        b.style.color = onAccent(c.hex);
        b.innerHTML = glyph('check', { size: 18 });
        b.onclick = () => { if (!on) saveLook((x) => { const accent = { ...x.accent }; if (c.id) accent[target] = c.id; else delete accent[target]; return { accent }; }); };
        grid.append(b);
      }
      return [pick, grid];
    },
    surface: () => [
      toggle('أسود صافٍ', 'الشاشة سوداء تمامًا، ويوفّر طاقة على OLED.', shellOLED(storage), (on) => saveLook(() => ({ pureBlack: on }))),
      glassAvailable()
        ? toggle('التأثير الزجاجي (تجريبي)', 'شريط التنقل زجاجي. قيد التطوير وفيه مشاكل معروفة.', look().material === 'glass', (on) => saveLook(() => ({ material: on ? 'glass' : 'current' })))
        : toggle('التأثير الزجاجي', 'قيد التطوير. يتوفر في تحديث قادم.', false, () => {}, { disabled: true }),
    ],
    motion: () => [toggle('الحركة الكاملة', 'الصور تغوص وأنت تنزل، والصفحات تدخل بعمق. أطفئها ليصير كل شيء فوريًا وأهدأ.', look().motion !== false, (on) => { saveLook(() => ({ motion: on })); view.live?.demo(); }),
      // بلا حركة كل تبديل فوري: لا معنى للاختيار
      ...(look().motion === false ? [] : prefDefs('look.motion').map((d) => choice(d, pref(d.id), (v) => { if (!setPref(d.id, v)) ctx.toast('الجهاز رفض الحفظ. التغيير لهذه المرة فقط.'); after(); view.live?.demo({ sections: v }); }))),
      // للكمبيوتر وحده: على الآيباد والجوال الإصبع يسحب الصف
      ...(wide && globalThis.matchMedia?.('(hover: hover) and (pointer: fine)').matches ? prefDefs('look.rows').map((d) => (d.type === 'choice' ? choice : (x, now, fn) => toggle(x.title, x.note, now, fn))(d, pref(d.id), (v) => { if (!setPref(d.id, v)) ctx.toast('الجهاز رفض الحفظ. التغيير لهذه المرة فقط.'); after(); })) : [])],
    unify: () => [
      toggle('توحيد المحتوى', 'رئيسية ومكتبة وبحث واحد لكل أعمالك. مكتبتك وتقدّمك كما هما، وترجع متى شئت.', readStructure(storage).unifyContent, (on) => saveStructure(setUnifyContent(readStructure(storage), on))),
      toggle('النمط الموحد', 'صفحة عمل بشكل واحد للمانجا والأنمي والسينما.', look().unifiedLook === true, (on) => saveLook(() => ({ unifiedLook: on }))),
    ],
  };

  const tools = el('div', 'ls-tools');
  tools.setAttribute('role', 'tablist');
  tools.setAttribute('aria-label', 'ما تريد تغييره');
  tools.dataset.tabMotion = 'self';
  const choose = (id) => { if (tool === id) return; tool = id; view.live?.update(state()); paint(); reveal(panel.querySelectorAll('.ls-opt, .ls-toggle, .ls-color')); };
  for (const t of LOOK_TOOLS) {
    const b = el('button', 'ls-tool');
    b.type = 'button';
    b.dataset.arg = t.id;
    b.setAttribute('role', 'tab');
    b.innerHTML = glyph(t.icon, { size: 22, solid: true });
    b.append(el('span', null, t.label));
    b.onclick = () => choose(t.id);
    tools.append(b);
  }

  function group(t, open) {
    const g = el('section', 'ls-group');
    if (!wide) { g.append(...groups[t.id]()); return g; }
    const h = el('button', `ls-group-head${open ? ' is-on' : ''}`);
    h.type = 'button';
    h.setAttribute('aria-expanded', String(open));
    h.innerHTML = glyph(t.icon, { size: 22, solid: true });
    h.append(el('span', null, t.label), el('small', null, summary(t.id)));
    h.onclick = () => choose(t.id);
    g.append(h);
    if (open) { const inner = el('div', 'ls-group-body'); inner.append(...groups[t.id]()); g.append(inner); }
    return g;
  }
  /** قيمة كل مجموعة الآن، بجانب اسمها: تُعرف الإعدادات كلها بلا فتحها. */
  function summary(id) {
    const a = look();
    if (id === 'style') return a.unifiedLook ? 'موحد' : stylesOf(section).find((s) => s.id === workStyleOf(section, a))?.name ?? '';
    if (id === 'banner') return homeStylesOf(section).find((s) => s.id === homeStyleOf(a, section))?.name ?? '';
    if (id === 'color') return ACCENTS.find((c) => c.id === a.accent?.[section])?.name ?? 'أبيض';
    if (id === 'surface') return shellOLED(storage) ? 'أسود صافٍ' : 'داكنة';
    if (id === 'motion') return a.motion === false ? 'هادئة' : 'كاملة';
    return readStructure(storage).unifyContent ? 'محتوى موحد' : 'كل قسم وحده';
  }

  function paint() {
    const keep = panel.querySelector('.ls-opts, .ls-colors')?.scrollLeft ?? 0;
    const same = panel.dataset.for === `${section}:${tool}`;
    panel.dataset.for = `${section}:${tool}`;
    panel.replaceChildren(...(wide ? LOOK_TOOLS.map((t) => group(t, t.id === tool)) : [group(toolOf(), true)]));
    for (const b of tools.children) { const on = b.dataset.arg === tool; b.classList.toggle('active', on); b.setAttribute('aria-selected', String(on)); }
    const strip = panel.querySelector('.ls-opts, .ls-colors');
    if (strip) { if (same) strip.scrollLeft = keep; else strip.querySelector('.is-on')?.scrollIntoView?.({ block: 'nearest', inline: 'center', behavior: 'instant' }); }
    const s = stylesOf(section).find((x) => x.id === workStyleOf(section, look()));
    const note = tool === 'style' && !look().unifiedLook ? `${s?.name}: ${s?.note}` : tool === 'banner' ? (() => { const h = homeStylesOf(section).find((x) => x.id === homeStyleOf(look(), section)); return `${h.name}: ${h.note}`; })() : 'معاينة حية بأعمال للمعاينة فقط. مرّر داخلها.';
    caption.textContent = note;
  }

  const tabs = sectionTabs({ el, current: section, onPick: (id) => { if (id === section) return; section = id; setOpenSection(id); view.live?.update(state()); paint(); } });
  paint();
  const bar = el('div', 'ls-bar');
  bar.append(tabs, scopeTag(ctx, 'device'));
  if (wide) {
    const side = el('div', 'ls-side');
    side.append(bar, panel);
    view.node.append(caption);
    root.append(side, view.node);
  } else root.append(bar, view.node, panel, tools);
  body.append(root);
  view.start();
  return root;
}
