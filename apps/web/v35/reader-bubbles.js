/**
 * طبقة العربي فوق الصفحة: كل فقاعة في مكانها لحظة وصول عربيها، قبل أن تجهز الصورة النهائية (العقد 3).
 *
 * الطبقة SVG بمقاس الصورة الأصلية (`viewBox`) وبقاعدة `object-fit: contain` نفسها، فتتبع الصورة في الشريط والصفحات
 * والتكبير وتغيّر المقاس بلا حساب ولا إعادة تخطيط: المتصفح يكبّرها كما يكبّر الصورة. شكل النص وأسطره ولونه للخطّاط
 * (`lib/lettering.js`)، وهنا الطبقة ومكانها وتبديلها، وتغطية النص الأصلي في `reader-cover.js`. ما لا يدخل بحجم يُقرأ، أو لا
 * يُعرف داخل فقاعته، لا يُرسم: يبقى أصله حتى الصورة النهائية، فلا تبييض بلا عربي ولا عربي بلا تبييض.
 */

import { bubbleShown } from '../lib/translate-line.js';
import { letterArt } from '../lib/translation-native.js';
import { coverPath, linesPath } from './reader-cover.js';
import { DUR, EASE, cancel, run } from './motion-system.js';
import { letterBubble, letterSvg, lettersReady, moodReady, spokenAs } from '../lib/lettering.js';

const NS = 'http://www.w3.org/2000/svg';
/** متن الحزمة لم يصل: لا يُقاس نص بخط ويُرسم بآخر. وبعد هذه المهلة يُرسم بخط التطبيق: لا نص يختفي بسبب ملف خط. */
const FONT_WAIT_MS = 1500;
const settled = new Set();
const waiting = new Map();
/** الخط `key` جاهز؟ وإلا يُطلب مرة واحدة، و`again` تُنادى حين يصل. */
function fontReady(key, load, again) {
  if (settled.has(key)) return true;
  if (!waiting.has(key)) {
    const done = () => { settled.add(key); const all = waiting.get(key) ?? []; waiting.delete(key); for (const fn of all) fn(); };
    waiting.set(key, new Set());
    void Promise.race([load(), new Promise((r) => setTimeout(r, FONT_WAIT_MS))]).then(done, done);
  }
  waiting.get(key).add(again);
  return false;
}
const packReady = (pack, again) => fontReady(pack, () => lettersReady(pack), again);
/** وجه نبرة بعينها (غضب، صراخ): تُعرض الفقاعة بمتن الحزمة حتى يصل، ثم تأخذه. */
const BASE_VOICES = new Set(['speech', 'narration']); // وجهاهما مع متن الحزمة
const faceReady = (pack, { mood, kind, recipe = null }, style, again) => {
  const loud = Boolean(style?.torn || recipe); // خط ذروة: وجهه من الأصل أو الوصفة، لا من النبرة وحدها
  return (!loud && !mood && (!kind || BASE_VOICES.has(kind))) || fontReady(`${pack}|${mood ?? ''}|${kind ?? ''}|${loud ? `${style?.torn ? 1 : 0}${JSON.stringify(recipe?.fx ?? null)}` : ''}`, () => moodReady(pack, mood, kind, { style, recipe }), again);
};
/** خطوط الحزمة تُطلب مع فتح الفصل، قبل أول عربي. */
export const warmLetters = (pack) => void packReady(pack, () => {});

const svg = (tag, attrs) => { const n = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, typeof v === 'number' ? String(Math.round(v * 10) / 10) : v); return n; };

/**
 * فقاعة شفافة أو متدرّجة: ما تحت حروفها صورة صغيرة من الجهاز (`region.cover`)، تُمدّ في مكانها وتُقص على الأسطر وحدها، فلا
 * تظهر رقعة بلون واحد. الصورة النهائية تمسح بالبكسلات نفسها.
 */
function gradientCover({ cover, lines, id }, hash, glyph) {
  const [x1, y1, x2, y2] = cover.box;
  const name = `rd-tl-c-${hash.slice(0, 8)}-${id}`;
  const clip = svg('clipPath', { id: name });
  clip.append(svg('path', { d: linesPath(lines?.length ? lines : [cover.box], Math.max(3, glyph * 0.2)) }));
  const node = svg('g', {});
  node.append(clip, svg('image', { href: cover.image, x: x1, y: y1, width: x2 - x1, height: y2 - y1, preserveAspectRatio: 'none', 'clip-path': `url(#${name})` }));
  return node;
}

/** تحديد النص تحت الإصبع: أسطره نفسها، بلون هادئ وحد رفيع حولها كلها. يظهر ويختفي بشفافية، ولا يحرك شيئًا. */
export function markText(frame, { region, width, height }) {
  const lines = region.lines?.length ? region.lines : [region.box];
  const pad = Math.max(3, (Number(region.glyphHeight) || 0) * 0.2);
  const edge = Math.max(1.5, width / 400);
  const name = `rd-tl-mark-${region.id}`;
  const node = svg('svg', { class: 'rd-tl-mark', viewBox: `0 0 ${width} ${height}`, preserveAspectRatio: 'xMidYMid meet', 'aria-hidden': 'true' });
  node.style.aspectRatio = `${width} / ${height}`;
  const outer = linesPath(lines, pad + edge);
  const hole = svg('mask', { id: name, maskUnits: 'userSpaceOnUse', x: 0, y: 0, width, height });
  hole.append(svg('path', { d: outer, fill: '#fff' }), svg('path', { d: linesPath(lines, pad), fill: '#000' }));
  node.append(hole, svg('path', { class: 'rd-tl-mark-fill', d: linesPath(lines, pad) }), svg('path', { class: 'rd-tl-mark-edge', d: outer, mask: `url(#${name})` }));
  frame.append(node);
  run(node, [{ opacity: 0 }, { opacity: 1 }], { duration: DUR.small, easing: EASE.enter });
  return node;
}
export const unmark = (node) => { if (node?.isConnected) run(node, [{ opacity: 1 }, { opacity: 0 }], { duration: DUR.small, easing: EASE.enter, onDone: () => { cancel(node); node.remove(); } }); };

export const layerOf = (frame) => frame?.querySelector?.(':scope > .rd-tl-layer') ?? null;
/** فقاعات وصل عربيها ولم تُعرض (لا تدخل، أو داخل فقاعتها غير معروف): صفحتها لا تُقرأ كاملة قبل الرسم النهائي. */
export const hiddenIn = (frame) => [...(layerOf(frame)?.drawn?.values() ?? [])].filter((d) => !d.shown).length;
export const removeLayer = (frame) => layerOf(frame)?.remove();

/**
 * يرسم ما وصل من فقاعات الصفحة ويحدّث ما تغيّر وحده. الطبقة موسومة ببصمة صفحتها ولا تُوضع إلا على صورة بأبعادها:
 * إطار تبدّلت صورته (مصدر آخر) لا يأخذ عربي غيرها. `again` تُنادى حين يصل خط تنتظره فقاعة. يرجع عدد المعروضة،
 * و`hiddenIn(frame)` عدد ما ينتظر الصورة النهائية.
 */
export function paintLayer(frame, img, state, again = () => {}) {
  const { width, height, hash, pack } = state;
  if (img.naturalWidth > 0 && Math.abs(img.naturalWidth / img.naturalHeight - width / height) > 0.02 * (width / height)) { removeLayer(frame); return 0; }
  let layer = layerOf(frame);
  if (layer && (layer.dataset.page !== hash || layer.dataset.pack !== pack)) { layer.remove(); layer = null; }
  if (!layer) {
    layer = svg('svg', { class: 'rd-tl-layer', viewBox: `0 0 ${width} ${height}`, preserveAspectRatio: 'xMidYMid meet', role: 'group', 'aria-label': 'الترجمة العربية', lang: 'ar' });
    layer.dataset.page = hash;
    layer.dataset.pack = pack;
    layer.style.aspectRatio = `${width} / ${height}`;
    // التغطية كلها تحت النصوص كلها: فقاعتان متلاصقتان لا تمسح إحداهما كلام الأخرى
    layer.append(svg('g', { class: 'rd-tl-covers' }), svg('g', { class: 'rd-tl-texts' }));
    layer.drawn = new Map();
    layer.inside = new Map(); // غطاء كل فقاعة، يُحسب مرة
    layer.asked = new Set();
    img.after(layer);
  }
  layer.again = again;
  // مناطق تبدّلت (نصفا فقاعة صارا واحدة): ما خرج منها يُرفع
  const ids = new Set(state.regions.map((r) => r.id));
  for (const [id, { nodes }] of layer.drawn) if (!ids.has(id)) { nodes.forEach((n) => n.remove()); layer.drawn.delete(id); }
  const [covers, texts] = layer.children;
  for (const region of state.regions) {
    const told = state.arabic[region.id];
    // الصوت من شكل الأصل ومن القصة معًا، ومن خطّاط هذا الموقع (lettering.js `voiceOf`)
    const hit = told && { ...told, ...spokenAs(region, told) };
    const arabic = bubbleShown(region, hit) ? hit.arabic.trim() : null;
    // النص نفسه قد يعود بنبرة أو وصفة (نظرة المحرّر): الفقاعة تأخذها
    const said = arabic && JSON.stringify([arabic, hit.kind, hit.mood, hit.force, hit.emphasis, hit.recipe]);
    const old = layer.drawn.get(region.id);
    if ((old && old.said === said && !(old.plain && faceReady(pack, hit, region.style, again))) || (!old && !arabic)) continue;
    old?.nodes.forEach((n) => n.remove());
    layer.drawn.delete(region.id);
    if (!arabic) continue;
    if (!packReady(pack, again)) continue;
    const plain = !faceReady(pack, hit, region.style, again);
    const plan = letterBubble(region, arabic, { pageWidth: width, pack, kind: plain ? undefined : hit.kind, mood: plain ? 'calm' : hit.mood, force: hit.force, emphasis: hit.emphasis, recipe: hit.recipe });
    const glyph = Number(region.glyphHeight) || (plan?.size ?? 0) * 0.5;
    const own = layer;
    if (plan && !region.cover && !layer.asked.has(region.id)) {
      let later = false;
      own.asked.add(region.id);
      void coverPath(region, { img, width, height, glyph }).then((d) => { own.inside.set(region.id, d); if (later) own.again(); });
      later = true;
    }
    if (plan && !region.cover && !layer.inside.has(region.id)) continue;
    const inside = layer.inside.get(region.id);
    if (!plan || (!region.cover && inside === null)) { layer.drawn.set(region.id, { said, nodes: [], shown: false }); continue; }
    const cover = region.cover ? gradientCover(region, hash, glyph) : svg('path', { fill: region.fill ?? '#ffffff', d: inside });
    // لون وميل: من الطبقة وحدها. حافة أو أثر (`plan.art`): الحبر يُضغط على الجهاز ويصل في مكانه، والنص الملوّن معروض قبله
    const press = plan.art ? () => letterArt({ style: region.style, arabic, kind: hit.kind, mood: hit.mood, force: hit.force, emphasis: hit.emphasis, recipe: hit.recipe, pack, pageWidth: width }) : null;
    const text = letterSvg(plan, `${hash.slice(0, 8)}-${region.id}`, press ? { press } : {});
    text.dataset.id = region.id;
    // الخطّاط يضع الكلمات واحدة واحدة: قارئ الشاشة يقرأ الجملة كما هي
    text.setAttribute('role', 'img');
    text.setAttribute('aria-label', arabic);
    covers.append(cover);
    texts.append(text);
    layer.drawn.set(region.id, { said, nodes: [cover, text], shown: true, plain });
  }
  return [...layer.drawn.values()].filter((d) => d.shown).length;
}
