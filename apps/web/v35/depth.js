/**
 * العمق مع التمرير — ملف واحد لكل الأنماط في كل الأقسام (قرار المالك، 12 نوفمبر).
 *
 * كل نمط صف في DEPTH_SPECS: طبقات تتحرك مع تمرير الصفحة (translate/z/دوران/تكبير/شفافية).
 * محرك واحد يولّد منها:
 *  - CSS بخط زمني للتمرير (animation-timeline: scroll(root)) يجري على المؤلِّف مع الإصبع، لا متأخرًا
 *    إطارًا كما يحدث بجافاسكربت في WebView أندرويد (التمرير على خيط مستقل).
 *  - طبقات collapse-hero بالأرقام نفسها حرفيًا، لمحرك لا يدعمه أو يحبس به التمرير (scrollTimelineStalls: WebView 153–156). فيه لا
 *    تُكتب ورقة CSS أصلًا.
 * الدخول والخروج والتبديل ليست هنا: page-motion.js. والصفحة المغادرة تتجمّد حركاتها هناك، فلا يحتاج
 * أي نمط استثناءً.
 *
 * طبقة العمق لا تشارك عنصرها حركة دخول: خاصية animation واحدة للعنصر، فحركة الدخول على العنصر نفسه
 * تُسقط العمق أو يُسقطها. لذلك عمق «المعرض» على حاوية الغلاف (.mw-lift) ودخوله على الغلاف نفسه.
 */
import { bindCollapsingHero, scrollTimelineStalls } from './collapse-hero.js';
import { arriving, whenArrived } from './arrival.js';

/**
 * بنر الرئيسية وأنت تنزل (اعتماد المالك، 30 ديسمبر 2026: «يوم أنزل فيه انتقال 3D سينمائي سلس»): المشهد يميل للخلف
 * ويغوص، والشعار والأزرار تطفو نحوك ثم تغيب، وما تحت البنر يصعد فوقه. التكبير يعوّض البعد، فلا تنكشف حافة الصورة.
 */
const scene = (sel, k = 1) => ({ sel, at: 'hero', range: [0, 0.6], p: 900, y: [0, 170 * k], z: [0, -200 * k], rx: [0, 20 * k], s: [1, 1 + 0.55 * k], o: [1, 0.15 + 0.5 * (1 - k)] });
const front = (sel, k = 1) => ({ sel, at: 'hero', range: [0, 0.34], p: 900, y: [0, -34 * k], z: [0, 110 * k], o: [1, 0] });
const wide = (sel) => ({ sel, at: 'hero', range: [0, 0.62], p: 1400, y: [0, 190], z: [0, -240], rx: [0, 16], s: [1, 1.5], o: [1, 0.15] });
const covers = (k = 1) => ({ sel: '.mg-stage', at: 'hero', range: [0, 0.5], p: 900, y: [0, 14 * k], z: [0, -300 * k], rx: [0, 34 * k], o: [1, 0.1 + 0.4 * (1 - k)] });

export const DEPTH_SPECS = Object.freeze({
  // «اكتشف»: المشهد كبنر الرئيسية، وسطح الشريط يظهر حين يمر المحتوى تحته
  // ولا يعتم: كان يهبط إلى 0.3 مع أول النزول فتبقى شاشة سوداء فوق أول صف (مقطع المالك، 31 ديسمبر، 1:31)
  discover: Object.freeze({ scene: [{ ...scene('.dw-scene-art', 0.7), range: [0, 0.9], o: [1, 0.72] }, { ...front('.dw-lift', 0.7), range: [0, 0.6] }, { sel: '.dw-bar-bg', range: [0.34, 0.52], o: [0, 1] }] }),
  home: Object.freeze({
    'anime-cinematic': [scene('.ah-art'), front('.ah-lift')],
    'cinema-cinematic': [scene('.cn-bill-stage'), front('.cn-bill-lift')],
    'manga-cinematic': [covers(), front('.mg-lift')],
    'manga-calm': [covers(0.5)],
    'manga-scene': [scene('.ms-art', 0.7), front('.ms-lift')],
    'manga-scene-wide': [wide('.ms-art'), front('.ms-lift')],
    // الشاشة الواسعة: المشهد أعرض، فالميل أهدأ والمنظور أبعد
    'anime-cinematic-wide': [wide('.ah-art'), front('.ah-lift')],
    'cinema-cinematic-wide': [wide('.cn-bill-stage'), front('.cn-bill-lift')],
    'manga-cinematic-wide': [covers(0.8), front('.mg-lift')],
  }),
  anime: Object.freeze({
    // «الأساسي»: البنر ينطوي للخلف ويغيب، والغلاف يصعد ويميل ويصغر، واللوقو يتبعه بفارق
    core: [
      { sel: '.aw-bg', at: 'hero', span: true, p: 900, y: [0, 0.42], z: [0, -140], rx: [0, 34], s: [1, 1.14], o: [1, 0] },
      { sel: '.aw-cover', range: [0, 0.52], p: 800, y: [0, -40], z: [0, -90], rx: [0, 38], s: [1, 0.84], o: [1, 0], hold: 0.45 },
      { sel: '.aw-stage .an-mark', range: [0.04, 0.6], p: 700, y: [0, -26], z: [0, -60], rx: [0, 46], s: [1, 0.86], o: [1, 0], hold: 0.4 },
    ],
  platform: [
    { sel: '.aw-bg', at: 'hero', span: true, y: [0, 0.35], s: [1, 1.05], o: [1, 0.4] },
    { sel: '.wl-htxt', range: [0, 0.4], y: [0, -20], o: [1, 0] },
  ],
  card: [
    { sel: '.aw-bg', at: 'hero', span: true, y: [0, 0.25] },
    { sel: '.wl-stage3d > .wl-card', range: [0, 0.45], p: 900, y: [0, -24], z: [0, 30], rx: [6, 0], ry: [-18, 0] },
  ],
  screen: [
    { sel: '.aw-hero', at: 'self', range: [0, 0.6], p: 1000, y: [0, 40], z: [0, -260], rx: [0, 4], s: [1, 0.92], o: [1, 0.15] },
    { sel: '.wl-top .wl-cover', range: [0, 0.38], y: [0, -16] },
  ],
  episode: [
    { sel: '.aw-hero', at: 'self', range: [0, 0.4], p: 900, y: [0, 30], z: [0, -60], rx: [0, 7], s: [1, 0.95], o: [1, 0.3] },
    { sel: '.wl-now', range: [0, 0.4], o: [1, 0.4] },
  ],
}),
  // السينما: الصورة تنزل بنصف سرعة الصفحة وتكبر فتغوص خلفها (كان cn-art-depth وheroFrame بنسختين)
  cinema: Object.freeze({
    current: [{ sel: '.cn-detail-art > .cn-img', span: true, y: [0, 0.5], s: [1, 1.12] }],
    premiere: [{ sel: '.cn-detail-art > .cn-img', span: true, y: [0, 0.5], s: [1, 1.12] }],
    marquee: [{ sel: '.cn-detail-art > .cn-img', span: true, y: [0, 0.5], s: [1, 1.12] }],
    // «الملصق» بشخصيته (قرار المالك): خلفية هادئة تتحرك 24px وتكبر ×1.03 فقط، بدل 240px و×1.12
    // «الموسم أولًا»: مشهد الموسم يغوص، وكلامه يسبقه ويخفت كأنك تنزل داخله
    series: [{ sel: '.cn-detail-art > .cn-sw-scene', span: true, y: [0, 0.42], s: [1, 1.14] }],
    poster: [{ sel: '.cn-detail-art > .cn-img', span: true, px: true, y: [0, 24], s: [1, 1.03] }],
  }),
  // المانجا (قرار المالك، 12 نوفمبر): لكل نمط شخصيته مع التمرير، بالمحرك نفسه. الطبقات حاويات لا تحمل
  // حركة دخول (الغلاف والبنر يدخلان بحركتهما في manga.css)، فلا يُسقط أحدهما الآخر.
  manga: Object.freeze({
    // «كلاسيكي»: كتاب يُغلق؛ الغلاف ينعطف جانبًا ويتراجع، والضوء خلفه يتأخر ويخفت
    page: [
      { sel: '.detail-glow', span: true, y: [0, 0.4], o: [1, 0.35] },
      { sel: '.detail-head > .detail-cover', range: [0, 0.4], p: 900, y: [0, -10], z: [0, -120], ry: [0, -16] },
    ],
    // «المعرض»: الغلاف يميل للخلف ويتراجع كصفحة تُطوى (أرقامه السابقة)
    gallery: [{ sel: '.mw-stage > .mw-lift', range: [0, 0.45], p: 1000, y: [0, -22], z: [0, -175], rx: [0, 13] }],
    // «الملف»: البنر يتأخر عن الصفحة ويكبر خلفها، وصف الهوية يقترب نحوك
    profile: [
      { sel: '.mw-ban', at: 'self', span: true, y: [0, 0.45], s: [1, 1.08] },
      { sel: '.mw-idrow', range: [0, 0.35], p: 900, y: [0, -14], z: [0, 60] },
    ],
    // «من حيث وقفت»: البطاقة تنقلب للخلف كورقة في رزمة، ورقم الفصل يكبر نحوك
    resume: [
      { sel: '.mw-resume', at: 'self', range: [0, 0.4], p: 900, rx: [0, -12], z: [0, -90], o: [1, 0.5] },
      { sel: '.mw-resume .mw-big', range: [0, 0.3], y: [0, -6], s: [1, 1.12] },
    ],
    // «ويبتوني»: الفن الطولي يُقرأ كشريط؛ ينزلق أبطأ من الصفحة ويكبر قليلًا، والاسم فوقه يصعد ويغيب
    // الإزاحة بالبكسل على مدى من ارتفاع الشاشة لا من ارتفاع البطل: البطل يكبر كلما وصل الاسم والتصنيفات وسطر
    // الإصدار، فكانت الحركة تُعاد كتابتها بأرقام جديدة أثناء التمرير ويقفز الفن («اهتزازات»، بلاغ المالك 16 نوفمبر).
    // وبلا تكبير: تكبير فن طولي ضخم يعيد رسمه كل إطار على الجوال. الفن ما زال ينزلق أبطأ من الصفحة.
    webtoon: [
      { sel: '.mw-stage > .mw-lift', at: 'hero', range: [0, 0.9], y: [0, 150] },
      { sel: '.mw-stage > .mw-center', range: [0, 0.3], y: [0, -30], o: [1, 0] },
    ],
  }),
});

/**
 * عمق الكمبيوتر (قرار المالك، 13 نوفمبر): بعض الأنماط لها تركيب مكتبي مستقل لا يصلح له عمق الجوال
 * (عمق ويبتوني الجوال يُنزل الفن ويُخفي الاسم، والفن على الكمبيوتر شريط ثابت بارتفاع الشاشة والاسم في عمود
 * المحتوى). المحرك نفسه؛ صف هنا يحل محل صف الجوال على شاشة ≥1024 بمؤشر دقيق فقط.
 */
export const DESKTOP_DEPTH_SPECS = Object.freeze({
  discover: Object.freeze({ scene: [{ ...scene('.dw-scene-art', 0.3), range: [0, 0.9], o: [1, 0.72] }, { ...front('.dw-lift', 0.4), range: [0, 0.6] }, { sel: '.dw-bar-bg', range: [0.4, 0.62], o: [0, 1] }] }),
  // «الموحد» «منصة العرض»: الملصق في المركز يتراجع قليلًا والمحتوى يصعد نحوه (هوية الجوال بلغة الكمبيوتر)
  anime: Object.freeze({
    unified: [{ sel: '.aw-hero', at: 'self', range: [0, 0.8], p: 1200, y: [0, 26], z: [0, -70], o: [1, 0.86] }],
  }),
  cinema: Object.freeze({
    unified: [{ sel: '.cn-detail-art', range: [0, 0.8], p: 1200, y: [0, 26], z: [0, -70], o: [1, 0.86] }],
  }),
  manga: Object.freeze({
    unified: [{ sel: '.mw-stage > .mw-lift', range: [0, 0.8], p: 1200, y: [0, 26], z: [0, -70], o: [1, 0.86] }],
    // «ويبتوني»: الشريط ثابت، والفن داخله يتقدم قليلًا للأعلى ويهدأ ضوؤه كأنك بدأت القراءة؛ بلا تكبير (لا قص)
    // «ويبتوني» «ألواح الكوميكس»: كل لوح بسرعته كأنك تنزل في الصفحة، والغلاف الأوسط يتراجع قليلًا؛ بلا تكبير
    webtoon: [
      { sel: '.wt-panels > .wt-p:first-child', range: [0, 0.9], y: [0, 70] },
      { sel: '.wt-panels > .wt-p:last-child', range: [0, 0.9], y: [0, -40] },
      { sel: '.mw-stage > .mw-lift', range: [0, 0.9], p: 1200, y: [0, 34], z: [0, -60] },
    ],
  }),
});
export const DESKTOP_DEPTH_QUERY = '(min-width: 1024px) and (hover: hover) and (pointer: fine)';
/** صف العمق لنمط: صف الكمبيوتر إن وُجد وكانت الشاشة كمبيوترًا بالفأرة، وإلا صف الجوال كما هو. */
export function depthSpecOf(section, look, desktop = Boolean(globalThis.matchMedia?.(DESKTOP_DEPTH_QUERY)?.matches)) {
  return (desktop && DESKTOP_DEPTH_SPECS[section]?.[look]) || DEPTH_SPECS[section]?.[look] || [];
}

const lerpN = (a, b, t) => a + (b - a) * t;
export function layerValue(l, t, span) {
  // span: المدى ارتفاع البطل والإزاحة نسبة منه؛ px: الإزاحة بالبكسل كما هي ولو كان المدى ارتفاع البطل
  const k = l.span && !l.px ? span : 1;
  const v = (pair, d) => (pair ? lerpN(pair[0], pair[1], t) : d);
  const transform = `perspective(${l.p ?? 1000}px) translate3d(0px, ${(v(l.y, 0) * k).toFixed(1)}px, ${v(l.z, 0).toFixed(1)}px) rotateX(${v(l.rx, 0).toFixed(2)}deg) rotateY(${v(l.ry, 0).toFixed(2)}deg) scale(${v(l.s, 1).toFixed(4)})`;
  // hold: الشفافية ثابتة حتى نسبة hold من المدى ثم تخفت خطيًا (الغلاف واللوقو في «الأساسي»)
  const fade = l.hold == null || t <= l.hold ? (l.hold == null ? t : 0) : (t - l.hold) / (1 - l.hold);
  return { transform, opacity: l.o ? lerpN(l.o[0], l.o[1], fade) : 1 };
}

/**
 * طبقات collapse-hero لنمط، وقواعد CSS المطابقة لها (تُحقن في <style>).
 * span = ارتفاع البطل بالبكسل، vh = ارتفاع الشاشة؛ المدى بالبكسل كي يطابق مسار JS حرفيًا.
 * `scope` محدد صفحة النمط في القسم (الأنمي: `.v35 .aw[data-style='<look>']`).
 */
export function depthMotion(section, look, { hero, dims, scope, hostOf = (h) => h?.closest('.aw'), prefix = 'wl', spec = depthSpecOf(section, look) }) {
  const nodeOf = (l) => () => (l.at === 'self' ? hero : l.at === 'hero' ? hero?.querySelector(l.sel) : hostOf(hero)?.querySelector(l.sel));
  // الأبعاد تُقرأ في كل مرة: البطل يتغيّر ارتفاعه حين تصل صورته، فيُعاد توليد CSS بالأرقام نفسها
  const rangeOf = (l) => (l.span ? [0, dims.span] : l.range.map((r) => Math.round(r * dims.vh)));
  const layers = spec.map((l) => ({ fades: Boolean(l.o), node: nodeOf(l), range: () => rangeOf(l), at: (t) => layerValue(l, t, dims.span) }));
  const css = () => `@supports (animation-timeline: scroll()){@media (prefers-reduced-motion: no-preference){${spec.map((l, i) => {
    const span = dims.span;
    const name = `${prefix}-${look}-${i}`;
    const [a, b] = rangeOf(l);
    const from = layerValue(l, 0, span);
    const to = layerValue(l, 1, span);
    const sel = l.at === 'self' ? `${scope} ${l.sel === '.aw-hero' ? '> .aw-hero' : l.sel}` : `${scope} ${l.sel}`;
    // طبقة لا تتبدل شفافيتها لا تكتبها: كتابة 1 كانت تغلب إخفاء الصورة حتى تصل، فتظهر كاملة في إطار بلا تلاشٍ
    const o = (v) => (l.o ? `;opacity:${v.opacity}` : '');
    const hold = l.hold == null ? '' : `${Math.round(l.hold * 100)}%{opacity:${from.opacity}}`;
    return `@keyframes ${name}{from{transform:${from.transform}${o(from)}}${hold}to{transform:${to.transform}${o(to)}}}
html:not([data-motion='off']) ${sel}{animation:${name} linear both;animation-timeline:scroll(root block);animation-range:${a}px ${Math.max(a + 1, b)}px}`;
  }).join('\n')}}}`;
  return { layers, css };
}

/** الأنمي كما كان (work-looks.js يصدّرها بالاسم نفسه). */
export const lookMotion = (look, { hero, dims }) => depthMotion('anime', look, { hero, dims, scope: `.v35 .aw[data-style='${look}']` });

/**
 * يركّب عمق نمط على صفحته: يحقن CSS الخط الزمني في <style id> واحدة للقسم، يعيد توليدها حين يتغيّر ارتفاع
 * البطل أو الشاشة، ويربط الطبقات المكتوبة والشريط (collapse-hero). نمط بلا صف في الجدول لا يحرّك شيئًا ولا يسجّل
 * مستمعًا. الأقسام الثلاثة تمر من هنا: لا نسخة ربط لكل قسم.
 * @param {{ hero: HTMLElement, bar?: HTMLElement|null, scope: string, styleId: string, spanOf: () => number, active: () => boolean, hostOf?: Function, prefix?: string }} o
 * @returns {() => void} فكّ الربط
 */
/** الطبقات المكتوبة والشريط المنطوي لصفحة في طريقها: تُربط حين تصل. ربطها يقيس الصفحة ويكتب فيها، ولا تمرير قبل وصولها. */
function bindSettled(o) {
  const page = o.hero?.closest?.('.page');
  if (!arriving(page)) return bindCollapsingHero(o);
  let off = null, gone = false;
  whenArrived(page, () => { if (!gone) off = bindCollapsingHero(o); });
  return Object.assign(() => { gone = true; off?.(); }, { pose: (y) => off?.pose(y) });
}

/**
 * آخر مدى قيس لكل نمط على هذا العرض. صفحة العمل تُركَّب قبل أن تظهر فلا مقاس لها بعد، وقياسها لحظة تركيبها كان يفرض تخطيط الصفحة
 * كلها وهي نصف مبنية. تبدأ بآخر ما عُرف، والمراقب يصحح بعد أول تخطيط إن اختلف.
 */
const spans = new Map();
/** ورقة أسلوب تُكتب من جديد تعيد حساب أسلوب المستند كله، ولو لم يتغيّر فيها حرف. */
const write = (tag, css) => { if (tag.textContent !== css) tag.textContent = css; };
export function mountDepth(section, look, { hero, bar = null, scope, styleId, spanOf, active, hostOf, prefix }) {
  const doc = hero?.ownerDocument ?? globalThis.document;
  let tag = doc.getElementById(styleId);
  if (!tag) {
    tag = doc.createElement('style');
    tag.id = styleId;
    doc.head.append(tag);
  }
  const spec = depthSpecOf(section, look);
  if (!spec.length) {
    write(tag, '');
    // الشريط ينطوي مع البطل حتى في نمط بلا طبقات عمق
    return bar ? bindSettled({ hero, bar, active }) : () => {};
  }
  const key = `${section}|${look}|${globalThis.innerWidth || 0}`;
  const dims = { span: spans.get(key) || (arriving(hero.closest?.('.page')) ? 0 : spanOf()) || 300, vh: globalThis.innerHeight || 800 };
  const motion = depthMotion(section, look, { hero, dims, scope, spec, ...(hostOf ? { hostOf } : {}), ...(prefix ? { prefix } : {}) });
  const linked = !scrollTimelineStalls();
  write(tag, linked ? motion.css() : '');
  // عند رأس الصفحة لا يُرى فرق بين مدى ومدى، فصفحة في طريقها لا تُكتب ورقتها: كتابتها تعيد حساب الأسلوب بين الضغطة والحركة
  const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(() => whenArrived(hero.closest?.('.page'), () => {
    const next = { span: spanOf() || dims.span, vh: globalThis.innerHeight || dims.vh };
    if (next.span === dims.span && next.vh === dims.vh) return;
    Object.assign(dims, next);
    spans.set(key, dims.span);
    if (linked) write(tag, motion.css());
  })) : null;
  ro?.observe(hero);
  const unbind = bindSettled({ hero, bar, layers: motion.layers, active });
  return Object.assign(() => { ro?.disconnect(); unbind(); }, { pose: (y) => unbind.pose?.(y) });
}
