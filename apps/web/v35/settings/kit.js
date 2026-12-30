/** ما يشترك فيه «المظهر» و«رئيسيتي»: أسماء الأقسام، والمعاينة الحية، وما تقرؤه من اختيارات هذا الجهاز. */
import { createLivePreview } from '../live-preview/index.js';
import { readStructure } from '../experience.js';
import { readAppearance, shellOLED } from '../appearance.js';
import { layoutKey } from '../../lib/home-layout.js';
import { ADDON_SECTIONS, readAddonRows } from '../../lib/addon-rows.js';

export const SECTIONS = Object.freeze([['manga', 'المانجا'], ['anime', 'الأنمي'], ['cinema', 'السينما']]);
export const SECTION_LABEL = Object.freeze(Object.fromEntries(SECTIONS));

/** القسم المفتوح في الشاشتين: يبقى بينهما في الجلسة نفسها، ويبدأ بقسم الرئيسية الحالي. */
let open = null;
export const openSection = (fallback) => (open ??= SECTION_LABEL[fallback] ? fallback : 'manga');
export const setOpenSection = (id) => { open = id; };

/** أسماء الأقسام بلغة «مكتبتي»: بلا حاوية، والمختار أكبر. */
export function sectionTabs({ el, current, onPick, sections = SECTIONS }) {
  const bar = el('div', 'ls-sections');
  bar.setAttribute('role', 'tablist');
  bar.setAttribute('aria-label', 'القسم');
  bar.dataset.tabMotion = 'self';
  const paint = (id) => { for (const b of bar.children) { const on = b.dataset.arg === id; b.classList.toggle('active', on); b.setAttribute('aria-selected', String(on)); } };
  for (const [id, name] of sections) {
    const b = el('button', 'library-tab ls-section', name);
    b.type = 'button';
    b.dataset.arg = id;
    b.setAttribute('role', 'tab');
    b.onclick = () => { paint(id); onPick(id); };
    bar.append(b);
  }
  paint(current);
  return bar;
}

const rawLayout = (account, storage) => { try { return JSON.parse(storage?.getItem(layoutKey(account)) ?? '{}') ?? {}; } catch { return {}; } };
/** حالة المعاينة من المحفوظ على الجهاز: ما ستراه الرئيسية وصفحة العمل فعلًا. */
export function previewState({ section, view, account, choices = [], storage = globalThis.localStorage }) {
  const appearance = readAppearance(storage);
  return {
    section, view, unified: readStructure(storage).unifyContent,
    appearance: { ...appearance, pureBlack: shellOLED(storage) }, layout: rawLayout(account, storage), addonRows: Object.fromEntries(ADDON_SECTIONS.map((s) => [s, readAddonRows(account, storage, s)])),
    addonChoices: choices.map(({ key, addonKey, addonName, type, id, title }) => ({ key, addonKey, addonName, type, id, title })),
  };
}

export function stage({ el, state, label, whole = false }) {
  const box = el('div', 'ls-stage');
  const screen = el('div', 'ls-screen');
  box.append(screen);
  let live = null;
  return {
    node: box,
    start() { live = createLivePreview(screen, { state, label, whole }); return live; },
    get live() { return live; },
  };
}
