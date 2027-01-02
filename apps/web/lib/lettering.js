/**
 * الخطّاط على الشاشة (العقد 5): من أسلوب الأصل (`region.style` من بكسلاته)، ونبرة المشهد (`mood`)، وحزمة العمل
 * (`pack`) إلى حروف في أماكنها. الحساب نفسه في `Typesetter.kt` للصورة النهائية، بالخط نفسه وبالأعداد نفسها،
 * فلا يقفز النص عند التبديل بينهما. لا DOM في التخطيط: قياس كلمة على canvas مرة واحدة، والباقي حساب.
 *
 * كل اختيار هنا له سببه في دليل الخطّاط (STYLE-LETTERING): العادي عادي، والقوة في الندرة.
 */

import { FACES, PACKS, GENRES, CALM, FALLBACK } from './lettering-packs.js';
import { DUR, EASE, run } from '../v35/motion-system.js';

/** ما يأتي من نموذج أو تخزين مفتاحًا لا يصل إلى خصائص موروثة. */
const own = (table, key) => (Object.hasOwn(table, key ?? '') ? table[key] : undefined);

export const packs = Object.entries(PACKS).map(([id, p]) => ({ id, name: p.name, hint: p.hint }));
/**
 * حزمة العمل: خط اختاره المترجم له (`face`)، وإلا ما يناسب طابعه ولم تأخذه الأعمال المجاورة (`taken`). ما لا نعرفه يأخذ
 * الافتراضية ولا يكسر شيئًا. عمل واقعي هادئ (`quiet`) تُلحق بمعرّفه «~»: خط واحد لكل أصواته، حتى صراخه من عائلته.
 */
export function packFor(genre, { quiet = false, face, taken = [] } = {}) {
  const suits = quiet ? CALM : own(GENRES, genre) ?? [FALLBACK];
  const id = own(PACKS, face) ? face : suits.find((p) => !taken.includes(p)) ?? suits[0];
  return quiet && id !== 'quiet' ? id + '~' : id;
}
/** معرّف الحزمة بلا علامة الهدوء: للعرض والمقارنة في القوائم. */
export const packId = (pack) => String(pack ?? '').replace(/~?(?:!.*)?$/, '');
const hushed = (pack) => /~(?:!|$)/.test(String(pack ?? ''));

/**
 * اختيار الشخص لصوت بعينه يسافر داخل معرّف الحزمة نفسه: `murim~!shout=lalezar,120,b;whisper=,90,`. فيصل الشاشة والصورة النهائية،
 * ويعرف المحفوظ أنه رُسم بغيره فيُرسم من جديد بلا ترجمة. ما لا نعرفه يسقط وحده. نظيره `voices` في Typesetter.kt.
 */
export const VOICE_GROUPS = Object.freeze(['speech', 'thought', 'narration', 'shout', 'rage', 'whisper', 'fun', 'dread']);
export const VOICE_SIZE = Object.freeze([80, 130]);
const GROUP_OF = { fear: 'dread', blood: 'rage', page: 'narration', screen: 'narration', shout: 'shout', scream: 'shout', angry: 'rage', rage: 'rage', menace: 'rage', tender: 'whisper', broken: 'whisper', whisper: 'whisper', playful: 'fun', inhuman: 'dread', lord: 'dread', epic: 'dread', system: 'narration', title: 'narration', memory: 'thought', vow: 'speech' };
const ROLE_GROUP = { shout: 'shout', whisper: 'whisper', thought: 'thought', narration: 'narration', sign: 'narration' };
const parsedVoices = new Map();
function voicesOf(pack) {
  const text = /!(.+)$/.exec(String(pack ?? ''))?.[1];
  if (!text) return null;
  if (parsedVoices.has(text)) return parsedVoices.get(text);
  const out = {};
  for (const part of text.split(';')) {
    const m = /^([a-z]+)=([a-z0-9-]*),(\d{2,3}),(b?)$/.exec(part);
    if (!m || !VOICE_GROUPS.includes(m[1]) || (m[2] && !own(FACES, m[2]))) continue;
    out[m[1]] = { face: m[2] || null, k: Math.min(VOICE_SIZE[1], Math.max(VOICE_SIZE[0], Number(m[3]))) / 100, bold: m[4] === 'b' };
  }
  parsedVoices.set(text, out);
  return out;
}
/** `voices`: ‏{ shout: { face?, size?, bold? } }. ما طابق الحزمة لا يُكتب، فمن لم يغيّر شيئًا معرّفه كما كان. */
export function withVoices(pack, voices) {
  const parts = VOICE_GROUPS.flatMap((g) => { const v = voices?.[g], face = own(FACES, v?.face) ? v.face : '', size = v?.size ?? 100; return face || size !== 100 || v?.bold ? [`${g}=${face},${size},${v.bold ? 'b' : ''}`] : []; });
  return parts.length ? `${pack}!${parts.join(';')}` : pack;
}
const VOICES = ['rage', 'inhuman', 'lord', 'memory', 'thought', 'playful', 'system', 'epic'];
const plain = new Map(), voiced = new Map();
/** خط حوار اختاره الشخص: كل ما كان بخط الحوار يتبعه، والنبرات بخطوطها. */
const chosenBooks = new Map();
function spokenIn(book, face, quiet) {
  if (!chosenBooks.has(book)) chosenBooks.set(book, new Map());
  const kept = chosenBooks.get(book), key = `${face}|${quiet}`, loud = FACES[face].bold ?? face;
  if (!kept.has(key)) kept.set(key, quiet ? { ...book, ...Object.fromEntries(['speech', ...VOICES, ...Object.keys(COMMON)].map((v) => [v, face])), roar: loud, blood: loud, shout: loud, scream: loud, rage: loud } : Object.fromEntries(Object.entries(book).map(([v, f]) => [v, v === 'speech' || f === book.speech ? face : f])));
  return kept.get(key);
}
/**
 * أصوات لا تتغير بحزمة العمل: غضب بفرشاة خشنة، وخوف بيد ترتجف، وهمس بحرف خفيف، ومكتوب (كتاب، رسالة) بنسخ، وشاشة بخط شاشات،
 * وتهديد بكوفي بارد، ودم يسيل. حزمة حوارها من الوجه نفسه تأخذ البديل، فلا يضيع الصوت في الكلام العادي.
 */
const COMMON = { roar: ['roar'], fear: ['quake'], hush: ['harmattan', 'markazi'], page: ['scheherazade', 'mirza'], screen: ['plex', 'estedad'], cold: ['kufam-heavy', 'fustat'], blood: ['bleed'] };
const common = (speech) => Object.fromEntries(Object.entries(COMMON).map(([v, list]) => [v, list.find((f) => f !== speech && FACES[speech].bold !== f) ?? list[0]]));
/** وجوه الحزمة لكل صوت. في الهادئة كلها خط الحوار، والصراخ أثقله. */
function bookOf(pack) {
  const plainBook = own(PACKS, packId(pack)) ?? PACKS[FALLBACK];
  if (!voiced.has(plainBook)) voiced.set(plainBook, { ...common(plainBook.speech), ...plainBook });
  const book = voiced.get(plainBook);
  const mine = voicesOf(pack)?.speech?.face;
  if (mine) return spokenIn(book, mine, hushed(pack));
  if (!hushed(pack)) return book;
  if (!plain.has(book)) { const loud = FACES[book.speech].bold ?? book.speech; plain.set(book, { ...book, ...Object.fromEntries([...VOICES, ...Object.keys(COMMON)].map((v) => [v, book.speech])), roar: loud, blood: loud, shout: loud, scream: loud, rage: loud }); }
  return plain.get(book);
}
export const MOODS = ['fear', 'blood', 'page', 'screen', 'calm', 'tender', 'playful', 'broken', 'angry', 'rage', 'vow', 'menace', 'shout', 'scream', 'whisper', 'inhuman', 'system', 'title', 'epic', 'lord', 'memory'];

const family = (face) => `VT-${face}`;
const STACK = "'Vantara Sans', system-ui, sans-serif";

// ── النص ──

/** علامات عربية ملتصقة بما قبلها، ونقاط ثلاث حرف واحد، ولا كشيدة من خارجنا. */
export function polish(text) {
  return String(text ?? '')
    .replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '')
    .replace(/\u0640+/g, '')
    .replace(/\.{2,}|…+(?:\s*…+)*/g, '…')
    .replace(/,/g, (c, i, s) => (/\d/.test(s[i - 1] ?? '') && /\d/.test(s[i + 1] ?? '') ? c : '،'))
    .replace(/;/g, '؛').replace(/\?/g, '؟').replace(/!+؟+|؟+!+(?:؟*!*)*/g, '؟!')
    .replace(/[^\S\n]+([،؛؟!…:.»)\]])/g, '$1').replace(/([«([])[^\S\n]+/g, '$1')
    .replace(/[^\S\n]+/g, ' ').replace(/ ?\n ?/g, '\n').trim();
}

/** كلمات لا تنتهي بها السطور: حرف جر أو نداء أو نفي ينتظر ما بعده. */
const STICKY = new Set('في من إلى على عن مع يا لا لم لن ما أن إن أو ثم هل قد كي بل حتى كل أي غير بين هذا هذه ذلك تلك أيها أيتها سوف لكن إذا إلا'.split(' '));
const sticky = (word) => { const w = bare(word); return !/[،.؛:!؟…]$/.test(word) && (STICKY.has(w) || (/^[وف]/.test(w) && STICKY.has(w.slice(1)))); };
const bare = (word) => word.replace(/[\u064b-\u0652\u0670]/g, '').replace(/^[«"(\[]+|[»")\],،.؛:!؟…]+$/g, '');

// ── الكشيدة ──

const JOINS = 'بتثجحخسشصضطظعغفقكلمنهيئـ';
const MARK = /[\u064b-\u0652\u0670]/;
/**
 * أين تُمد الكلمة: قبل آخر حرف متصل، وبعد السين والصاد أولى، وقبل التاء المربوطة والراء والدال والياء والنون.
 * لا تُمد كلمة أقصر من أربعة أحرف ولا لفظ الجلالة ولا الكلمة التي تقف بها الجملة، ولا يُمد بعد لام قبل ألف، ولا داخل كلمة فيها لاتيني.
 * يرجع موضع الإدخال ودرجته، أو null.
 */
export function kashidaAt(word, shortest = 4) {
  const core = bare(word);
  if (/[^\u0621-\u064a]/.test(core) || core.length < shortest || /[،.؛:!؟…]$/.test(word) || /الله|لله/.test(core)) return null;
  const letters = [];
  for (let i = 0; i < word.length; i++) if (/[\u0621-\u064a]/.test(word[i])) letters.push(i);
  let best = null;
  for (let k = 0; k < letters.length - 1; k++) {
    const a = word[letters[k]]; const b = word[letters[k + 1]];
    if (!JOINS.includes(a) || b === 'ء' || (a === 'ل' && 'اأإآ'.includes(b))) continue;
    // «ال» التعريف لا تُفك، وأول الكلمة آخر ما يُمد
    if (k < 2 && core.startsWith('ال')) continue;
    const last = k === letters.length - 2;
    let score = last ? 3 : 0;
    if ('سشصض'.includes(a)) score += 4;
    if (last && 'ةردين'.includes(b)) score += 2;
    if ('مهجحخعغ'.includes(b) && !last) score -= 2;
    if (k === 0) score -= 3;
    if (!best || score > best.score) { let at = letters[k] + 1; while (MARK.test(word[at] ?? '')) at++; best = { at, score }; }
  }
  return best && best.score >= 3 ? best : null;
}

// ── القياس ──

let context = null;
const widths = new Map();
/**
 * الكلمة عند حجم 1: عرضها، وكم يصعد حبرها فوق السطر وينزل تحته. الصعود من الحبر نفسه لا من طول الألف: في الرقعة والفارسي
 * تبدأ «بالمجيء» من فوق السطر بحرف ونصف، والحركات فوق الهمزة تزيد. وعرض السطر مجموع كلماته ومسافاته.
 */
export function measureWord(word, face) {
  const key = face + '|' + word;
  let w = widths.get(key);
  if (w === undefined) {
    context ??= document.createElement('canvas').getContext('2d');
    context.direction = 'rtl'; // كما يُرسم: علامة في آخر الكلمة تتبع اتجاهها وتباعدها
    context.font = `1000px ${family(face)}, ${STACK}`;
    const m = context.measureText(word);
    // أندرويد يجبر العرض والحدود إلى أعلى بكسل صحيح (`measureText` و`getTextBounds`). بلا الجبر نفسه يقع الاثنان على طرفي درجة حجم، فيقفز النص حين تصل الصورة
    const up = (v) => Math.max(0, Math.ceil(v - 0.01) / 1000) || 0;
    w = { w: up(m.width), up: up(m.actualBoundingBoxAscent), down: up(m.actualBoundingBoxDescent) };
    if (widths.size > 6000) widths.clear();
    widths.set(key, w);
  }
  return w;
}

// ── النبرة: ما يفعله كل وسم، ولا شيء غيره ──

/**
 * `face` وجه من الحزمة، `k` معامل الحجم، `slant` ميل بالدرجات، والبقية تأثير واحد لا أكثر.
 * ما لا وسم له يُقرأ من الأصل وحده (`role` و`weight`).
 */
const LOOKS = {
  // حزن أو حنان أو همس في حوار عادي يبقى بخط الشخص ووزنه: الكلام نفسه يحمله، وتبدّل الوزن بين فقاعاته يُقرأ خطأ
  tender: { face: 'speech' },
  playful: { face: 'playful' },
  broken: { face: 'hush', k: 1.02 },
  angry: { face: 'roar', k: 1.1, slant: 10, shake: 0.08 },
  rage: { face: 'rage', k: 1.14, slant: 8, shake: 0.13, gradient: true },
  fear: { face: 'fear', k: 1.02, shake: 0.05 },
  blood: { face: 'blood', k: 1.14, gradient: true },
  page: { face: 'page', k: 1.08, aged: true },
  screen: { face: 'screen', k: 0.96 },
  vow: { face: 'roar', k: 1.12, slant: 6, gradient: true },
  menace: { face: 'cold', k: 1.02 },
  dark: { face: 'roar', k: 1.12 },
  shout: { face: 'shout', k: 1.14 },
  scream: { face: 'scream', k: 1.42, slant: 9, shake: 0.14 },
  whisper: { face: 'hush', k: 0.92, dim: true },
  inhuman: { face: 'inhuman', k: 1.12 },
  system: { face: 'system', shadow: true },
  title: { face: 'system' },
  epic: { face: 'epic', k: 1.08 },
  lord: { face: 'lord', k: 1.3 },
  memory: { face: 'memory', k: 1.08, haze: true },
};
const ROLE_LOOKS = { shout: LOOKS.shout, whisper: { face: 'speech' }, thought: { face: 'thought', k: 1.24 }, narration: { face: 'speech' }, sign: { face: 'speech' }, speech: { face: 'speech' } };
/** نبرات هادئة لا تنزع من التأمل خطه: `thought` يُعرف من نوع الفقاعة، والأقوى منها يغلبه. */
const INWARD = new Set(['calm', 'tender', 'broken']);

/**
 * خطوط الذروة (المالك، 31 ديسمبر 2026: «هذه نوع الخطوط اللي أبيها… كلها لها معنى، بس ما أبيها متكررة»): حرف ممزّق أو يسيل، ولكلٍّ
 * معنى. `slash` صدمة، `wrath` انتقام، `claw` وحش أو سيد، `clash` قتال وأمر، `bleed` دم. لا تأتي إلا إن كان حرف الأصل نفسه ممزّقًا
 * (`style.torn`)، أو قال المخرج من القصة إنها ذروة الفصل (`recipe.peak`، مرة في الفصل: luna-core.js). لون الشخصية وحده، والصراخ
 * العادي، بخطهما النظيف: ندرتها هي التي تجعلها تُرى.
 */
const PEAKS = { scream: 'slash', shout: 'clash', angry: 'clash', rage: 'wrath', vow: 'wrath', menace: 'claw', inhuman: 'claw', lord: 'claw' };
/** أثر يرسمه الحبر على الحرف (نار، صقيع، شرخ) يكفيه حرف نظيف: تمزيق فوقه زحمة. */
const PLAIN_FX = new Set(['glow', 'drip']);
export function peakOf(style, mood, pack, kind, recipe) {
  if (hushed(pack) || kind === 'thought' || style.role === 'thought' || INWARD.has(mood) && !style.torn) return null;
  if (!style.torn && !recipe?.peak) return null;
  if (recipe && !recipe.fx.every((f) => PLAIN_FX.has(f.k))) return null;
  if (recipe?.fx.some((f) => f.k === 'drip')) return 'bleed';
  return own(PEAKS, mood) ?? (style.torn ? 'slash' : null);
}

const onBlack = (style) => !light(style.paper ?? '#ffffff');
export function lookOf(style, mood, pack, kind, recipe = null) {
  const book = bookOf(pack);
  // خط التأمل للخطّاط أولًا: قوسان في الأصل، أو حرف أماله عن حروف الصفحة ووافقه المترجم. ظن المترجم وحده كان يبدّل خط الشخص
  // نفسه بين فقاعتين متجاورتين (المالك، 2 يناير 2027: «الخطوط ليش ما باحترافية»)
  // وفي فقاعة سوداء لا رقعة هادئة: الفريق المحترف يكتبها بحرف حاد (مقارنة المالك، 2 يناير 2027)
  const inner = kind === 'thought' && style.slant >= 8 ? 'thought' : style.role, role = inner === 'thought' && onBlack(style) ? 'speech' : inner;
  // تهديد من السواد بخط غيّره الخطّاط: رعب بفرشاة خشنة، لا برود كوفي
  const cast = mood === 'menace' && style.odd && onBlack(style) ? 'dark' : mood;
  const told = role === 'thought' && (!mood || INWARD.has(mood)) ? undefined : own(LOOKS, cast);
  // calm من المترجم تكسر ظن الشكل: علامة تعجب في فقاعة هادئة ليست صراخًا إلا إن كبّرها الأصل أو ثقّلها
  const base = told ?? (mood === 'calm' && role === 'shout' && style.weight < 900 ? ROLE_LOOKS.speech : own(ROLE_LOOKS, role) ?? ROLE_LOOKS.speech);
  const mine = voicesOf(pack)?.[told ? own(GROUP_OF, mood) : base === ROLE_LOOKS.speech ? 'speech' : own(ROLE_GROUP, role) ?? 'speech'];
  // خط اختاره الشخص لهذا الصوت يغلب خط الذروة
  const peak = mine?.face ? null : peakOf(style, mood, pack, kind, recipe);
  if (peak) return { ...base, k: Math.max(1.14, base.k ?? 1) * (mine?.k ?? 1), face: peak, heavy: peak, slant: Math.max(base.slant ?? 0, style.slant ?? 0, 5), gradient: peak === 'wrath' || peak === 'bleed' };
  const light = mine?.face ?? book[base.face] ?? book.speech, id = mine?.bold ? FACES[light].bold ?? light : light;
  // فقاعة واحدة عائلة واحدة: الكلمة المشدودة بأثقل ما في خط الصوت نفسه
  return { ...base, ...(mine && mine.k !== 1 && { k: (base.k ?? 1) * mine.k }), face: id, heavy: FACES[id].bold ?? id, slant: Math.max(base.slant ?? 0, style.slant ?? 0) };
}

// ── من يتكلم هنا؟ الأصل والقصة شاهدان ──

const hsl = (c) => { const [r, g, b] = [0, 1, 2].map((k) => channel(c, k) / 255), hi = Math.max(r, g, b), lo = Math.min(r, g, b), d = hi - lo; const h = !d ? 0 : hi === r ? ((g - b) / d + 6) % 6 : hi === g ? (b - r) / d + 2 : (r - g) / d + 4; return { h: h * 60, s: hi ? d / hi : 0, v: hi }; };
/** ما يقوله شكل الحرف الأصلي ومكانه وحدهما، بلا قصة: نبرة، أو null حين كُتب عاديًا. */
export function heardIn(style, { kind, said = '' } = {}) {
  const ink = hsl(style.fill), paper = hsl(style.paper), dark = luminance(style.fill) < luminance(style.paper), bang = /!/.test(said ?? ''), heavy = (style.heft ?? 0) >= 0.25 || style.weight >= 900;
  if ((ink.h <= 14 || ink.h >= 342) && ink.s > 0.55 && ink.v > 0.22 && ink.v < 0.8 && (heavy || style.torn || style.fade)) return 'blood';
  if (style.flat && paper.s > 0.35 && paper.v > 0.3 && !dark && kind !== 'thought') return 'system';
  if (/^\s*[[【(].*[\]】)]\s*$/.test(said ?? '') && paper.s > 0.35) return 'system';
  if (dark && paper.h >= 24 && paper.h <= 54 && paper.s >= 0.18 && paper.s <= 0.7 && paper.v > 0.6 && kind !== 'speech') return 'page';
  // فقاعة سوداء يشتعل في قلبها أحمر: غضب مكتوم
  if (!dark && style.glow && paper.v >= 0.2 && paper.v < 0.5 && paper.s > 0.6 && (paper.h <= 14 || paper.h >= 342)) return 'menace';
  if (style.shake) return heavy || bang ? 'angry' : 'fear';
  if (style.slant >= 8 && (style.heft ?? 0) >= 0.25) return 'angry';
  if (style.role === 'shout' && heavy) return 'shout';
  if (style.role === 'whisper' && dark && neutral(style.fill) && ink.v > 0.3) return 'whisper';
  return null;
}
const LOUD = new Set(['angry', 'rage', 'shout', 'scream', 'blood', 'vow']);
/** نبرات هادئة تغيّر الحرف: بلا شاهد من الأصل لا تأتي إلا حين يكون خطّاط الموقع لا يقول شيئًا أصلًا. */
const SOFT = new Set(['whisper', 'broken', 'menace', 'fear']);
/** النبرة وقوتها لفقاعة وصل عربيها: من أسلوبها المحفوظ معها (`style.hand` و`style.odd` من letter-hand.js)، فلا يتبدل صوتها بعد أن يُرى. */
export const spokenAs = (region, { mood, kind, arabic } = {}) => (region?.style?.paper && region.style.fill && mood !== 'title' ? voiceOf(region.style, { mood, kind, said: arabic, hand: region.style.hand }) : { mood, force: 1 });
/**
 * النبرة التي تُكتب بها الفقاعة، وقوتها. `hand`: هل يُؤخذ برأي خطّاط الموقع؟ `good` من غيّر خطه لسبب في هذا الفصل، فما كتبه عاديًا
 * عادي. وغيره (`flat` كتب كل شيء بخط واحد، `poor` أحجامه وألوانه فوضى) لا يُقلَّد، وتقرر القصة.
 */
export function voiceOf(style, { mood = 'calm', kind, said, hand = 'flat' } = {}) {
  const seen = hand === 'poor' ? null : heardIn(style, { kind, said }), told = mood && mood !== 'calm' ? mood : null;
  if (seen && told) return { mood: LOUD.has(seen) && LOUD.has(told) ? told : seen === 'system' || seen === 'page' || seen === 'blood' ? seen : told, force: 1 };
  if (seen) return { mood: seen, force: 0.85 };
  // غيّر الخطّاط خطه عن صفحته وقالت القصة لماذا: الاثنان على لحظة واحدة
  if (told && style.odd && hand !== 'poor') return { mood: told, force: 1 };
  if (told && hand === 'good') return SOFT.has(told) ? { mood: 'calm', force: 1 } : { mood: told, force: LOUD.has(told) ? 0.4 : 1 };
  return { mood: told ?? 'calm', force: told ? 0.7 : 1 };
}

// ── وصفة المخرج (العقد 6): لحظة نادرة تقررها لونا من القصة ──

const EDGES = new Set(['worn']);
const EFFECTS = new Set(['drip', 'splatter', 'crack', 'frost', 'flame', 'lightning', 'smoke', 'glow']);
const hex = (c) => (typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c) ? c.toLowerCase() : null);
const within = (v, lo, hi, or) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : or);
/** الوصفة بيانات: ما خرج عن مداه يُقصّ، وما لا نعرفه يسقط وحده، والفارغة null. نظيرها `Recipe.from` في أندرويد. */
export function recipeOf(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const ink = (Array.isArray(raw.ink) ? raw.ink : []).map(hex).filter(Boolean).slice(0, 2);
  const fx = [];
  for (const f of Array.isArray(raw.fx) ? raw.fx : []) if (f && EFFECTS.has(f.k) && fx.length < 2 && !fx.some((g) => g.k === f.k)) { const amt = within(f.amt, 0, 1, 0.4); if (amt > 0.02) fx.push({ k: f.k, amt, color: hex(f.color) }); }
  // أثر واحد قوي ونظيف: أولها، ويسقط ما معه والحافة. التوهج وحده يرافق غيره لأنه نور لا مادة
  const mark = fx.find((f) => f.k !== 'glow');
  const kept = fx.filter((f) => f === mark || f.k === 'glow');
  const grow = Array.isArray(raw.grow) && raw.grow.length === 2 ? raw.grow.map((v) => within(v, 0.8, 1.5, 1)) : null;
  const out = { ink, flow: raw.flow === 'down' ? 'down' : 'across', edge: !mark && EDGES.has(raw.edge) ? raw.edge : 'clean', fx: kept, grow: grow && grow[0] !== grow[1] ? grow : null, hit: typeof raw.hit === 'string' && raw.hit.trim() ? polish(raw.hit) : null, lean: within(raw.lean, -12, 12, 0), peak: typeof raw.peak === 'boolean' ? raw.peak : raw.weight >= 8, rise: within(raw.rise, -8, 8, 0) };
  return ink.length || kept.length || out.edge !== 'clean' || out.grow || out.hit || out.lean || out.rise ? out : null;
}

// ── التنضيد ──

/** نصف العرض الآمن بين صفّين: أضيق ما بينهما. */
function halfBetween(rows, from, to) {
  const a = Math.floor((from - rows.top) / rows.step);
  const b = Math.floor((to - rows.top - 0.01) / rows.step);
  if (a < 0 || b >= rows.half.length) return 0;
  let m = Infinity;
  for (let i = a; i <= b; i++) if (rows.half[i] < m) m = rows.half[i];
  return m;
}

/** أفضل توزيع للكلمات على `n` سطر: امتلاء متساوٍ لكل سطر من عرضه المتاح، ولا سطر ينتهي بكلمة تنتظر ما بعدها. */
function breakInto(words, space, size, n, room) {
  const count = words.length;
  let total = 0;
  for (const w of words) total += w.w * size;
  total += space * size * (count - n);
  let sum = 0;
  for (const r of room) sum += r;
  const fill = total / sum;
  if (!(fill <= 1)) return null;
  let row = new Float64Array(count + 1).fill(Infinity);
  row[0] = 0;
  const from = [];
  for (let l = 0; l < n; l++) {
    const next = new Float64Array(count + 1).fill(Infinity);
    const back = new Int16Array(count + 1).fill(-1);
    for (let j = l + 1; j <= count - (n - 1 - l); j++) {
      let w = -space * size;
      for (let i = j - 1; i >= l; i--) {
        w += (words[i].w + space) * size;
        if (w > room[l]) break;
        if (row[i] === Infinity) continue;
        const gap = w / room[l] - fill;
        let cost = row[i] + gap * gap;
        if (j < count) { if (words[j - 1].sticky) cost += 0.09; cost -= words[j - 1].pause; }
        if (count > 3 && j - i === 1) cost += w < room[l] * 0.55 ? 0.16 : 0.07;
        if (cost < next[j]) { next[j] = cost; back[j] = i; }
      }
    }
    row = next;
    from.push(back);
  }
  if (row[count] === Infinity) return null;
  const cuts = [];
  for (let l = n - 1, j = count; l >= 0; l--) { const i = from[l][j]; cuts.unshift([i, j]); j = i; }
  return { cost: row[count] / n, cuts };
}

/** فراغ الأمان حول المساحة (من هامش القياس نفسه): حرف أو حركة قد تدخله، ولا تتجاوزه إلى إطار الفقاعة. */
const EASE_IN = 0.10;
/** كل كلمة في سطرها: من يمينها إلى يسارها حول المحور. */
const spansOf = (words, [i, j], space, size) => {
  let w = -space;
  for (let k = i; k < j; k++) w += words[k].w + space;
  let right = (w * size) / 2;
  const out = [];
  for (let k = i; k < j; k++) { out.push({ right, left: right - words[k].w * size, up: words[k].up * size, down: words[k].down * size }); right -= (words[k].w + space) * size; }
  return out;
};
/** المسافة التي لا يلمس فيها سطر الذي تحته: من كلمتين متقابلتين فعلًا، لا من أطول حرف في الخط. */
function crowd(lines) {
  let need = 0;
  for (let l = 1; l < lines.length; l++) for (const a of lines[l - 1]) for (const b of lines[l]) if (a.left < b.right && b.left < a.right) need = Math.max(need, (a.down + b.up) * 0.85);
  return need;
}
/** يُجلس الكتلة بحبرها كله داخل المساحة: يزيحها قليلًا إن ضاق أعلاها أو أسفلها، أو null إن خرج حبر. */
function seat(lines, first, lead, size, rows, lean) {
  const ease = EASE_IN * size;
  const top = rows.top - ease;
  const bottom = rows.top + rows.half.length * rows.step + ease;
  let high = Infinity;
  let low = -Infinity;
  lines.forEach((line, l) => { for (const w of line) { high = Math.min(high, first + l * lead - w.up); low = Math.max(low, first + l * lead + w.down); } });
  if (low - high > bottom - top) return null;
  const shift = high < top ? top - high : low > bottom ? bottom - low : 0;
  for (let l = 0; l < lines.length; l++) for (const w of lines[l]) {
    const base = first + shift + l * lead;
    const from = Math.max(rows.top, base - w.up);
    const to = Math.min(bottom - ease, base + w.down);
    const reach = Math.max(w.right, -w.left) + lean * Math.max(Math.abs(base - w.up - rows.cy), Math.abs(base + w.down - rows.cy));
    if (to > from && halfBetween(rows, from, to) + ease < reach) return null;
  }
  return first + shift;
}

/** يضع النص في المساحة بحجم واحد: يجرّب كل عدد أسطر ويختار ما يشبه شكل الفقاعة. */
function setAt(words, space, size, face, rows, tight, lean = 0) {
  const open = face.lead * size * tight;
  const tall = rows.half.length * rows.step;
  const rise = face.asc * size;
  const drop = face.desc * size;
  let best = null;
  const most = Math.min(words.length, Math.floor((tall - rise - drop * 0.5) / open) + 1);
  for (let n = 1; n <= most; n++) {
    let lead = open;
    let first = 0;
    let lines = null;
    let spans = null;
    const room = [];
    for (let pass = 0; pass < 2; pass++) {
      // الكتلة المرئية من رأس ألف السطر الأول إلى بطن آخر سطر، ومنتصفها منتصف المساحة
      first = rows.cy - ((n - 1) * lead + rise + drop * 0.35) / 2 + rise;
      room.length = 0;
      for (let l = 0; l < n; l++) { const base = first + l * lead; room.push(2 * (halfBetween(rows, base - rise * 0.92, base + drop * 0.30) - lean * Math.abs(base - rise / 2 - rows.cy))); }
      lines = room.some((r) => r < size * 0.6) ? null : breakInto(words, space, size, n, room);
      if (!lines) break;
      spans = lines.cuts.map((cut) => spansOf(words, cut, space, size));
      const need = crowd(spans);
      if (need <= lead + 1e-9) break;
      lead = need;
      if (pass) { lines = null; break; }
    }
    if (!lines) continue;
    first = seat(spans, first, lead, size, rows, lean);
    if (first === null) continue;
    let wide = 0;
    for (const [i, j] of lines.cuts) { let w = -space; for (let k = i; k < j; k++) w += words[k].w + space; if (w * size > wide) wide = w * size; }
    const across = wide / (2 * Math.max(...rows.half));
    const down = ((n - 1) * lead + rise + drop * 0.35) / tall;
    // كتلة نسبتها كنسبة الفقاعة: لا شريط يلامس الجانبين ولا عمود يلامس السقف
    const cost = lines.cost + (down > across ? 0.16 : 0.07) * (across - down) ** 2 + (across > 0.94 ? 0.02 : 0) + (down > FULL ? 0.03 : 0) + 0.004 * n;
    if (!best || cost < best.cost) best = { cost, cuts: lines.cuts, room: spans.map((line, l) => { const base = first + l * lead; return Math.min(room[l], 2 * halfBetween(rows, Math.max(rows.top, base - Math.max(...line.map((w) => w.up))), Math.min(rows.top + tall, base + Math.max(...line.map((w) => w.down))))); }), first, lead, across, down, full: down > FULL };
  }
  return best;
}

const flawed = (words, cuts) => cuts.some(([i, j]) => (j < words.length && words[j - 1].sticky) || (words.length > 3 && j - i === 1));

/**
 * كشيدة واحدة على الأكثر، حين يقصر سطر عن جاريه بوضوح. أول كلمة في الجملة وكلمة تشد وحدها تُمد طويلًا إن خدمها المد
 * («لقـــــد سئمتُ»)، وغيرهما بقدر قليل. لا في النظام ولا البطاقة ولا الهمس ولا في خط لا يقبلها.
 */
function stretch(lines, room, look, size, measure, spoken) {
  if (!FACES[look.face].tatweel || lines.length < 3) return;
  let pick = null;
  lines.forEach((line, i) => {
    const beside = Math.min(lines[i - 1]?.w ?? Infinity, lines[i + 1]?.w ?? Infinity);
    const gap = (Math.min(beside * 0.96, room[i] * 0.92) - line.w) / size;
    if (gap < 1.1) return;
    line.words.forEach((word, k) => {
      // الكلمة المشدودة وجهها غير وجه السطر: مدّتها بمقاس خطها هي، وخط لا يقبل المد لا يُمد
      const own = word.heavy ? look.heavy : look.face;
      const unit = FACES[own].tatweel * word.scale;
      if (!unit) return;
      // في الحوار العادي لا تُمد إلا كلمة شدّها المتكلم: مدّة بلا سبب تُقرأ خللًا
      if (!spoken && !word.heavy) return;
      const lead = word.i === 0 || word.heavy;
      const at = kashidaAt(word.text, lead ? 3 : 4);
      if (!at) return;
      const score = at.score + gap * 2 + (k === line.words.length - 1 ? 1 : 0) + (lead ? 3 : 0) - (sticky(word.text) && !lead ? 2 : 0);
      if (!pick || score > pick.score) pick = { score, line, k, at: at.at, own, unit, gap, most: lead ? 1.9 : 1.2 };
    });
  });
  if (!pick) return;
  const n = Math.floor(Math.min(pick.gap, pick.most) / pick.unit);
  if (n < 1) return;
  const word = pick.line.words[pick.k];
  const text = word.text.slice(0, pick.at) + 'ـ'.repeat(n) + word.text.slice(pick.at);
  const m = measure(text, pick.own);
  pick.line.words[pick.k] = { ...word, text, w: m.w * word.scale, up: m.up * word.scale, down: m.down * word.scale };
  pick.line.w += (m.w * word.scale - word.w) * size;
}

/** الكلمة التي تشد وحدها: أثقل وأكبر بشعرة. */
const PULL = 1.12;
/** وحين لا أثقل في عائلة الصوت تكبر الكلمة أكثر قليلًا، ليُقرأ الشدّ قرارًا. */
const SWELL = 1.2;
/** كلمة الضربة في لحظة نادرة: تملأ مكانها. */
const HIT = 1.3;
/** نبرات يمد فيها الناس أصواتهم. */
const DRAWN = new Set(['angry', 'rage', 'vow', 'shout', 'epic', 'lord', 'playful']);
const RIGID = new Set(['system', 'title', 'whisper', 'scream', 'broken']);
/** كتلة تملأ أكثر من هذا من ارتفاع المساحة تبدو محشورة. */
const FULL = 0.92;
const ROOMY = [1.5, 1.41, 1.32, 1.24, 1.16, 1.08];
const SMALL_VOICE = new Set(['whisper', 'system', 'title']);
const STEPS = [1, 0.94, 0.88, 0.82, 0.76, 0.70, 0.64, 0.58, 0.52, 0.46, 0.40, 0.34, 0.28];
// حجم مقترح أكبر من مكانه بكثير ينزل درجة درجة حتى الحد: كان يقفز بعد آخرها إلى أصغر حجم، فيصغر كلام في فقاعة واسعة (لقطة المالك، 1 يناير 2027)
for (let s = 0.28 * 0.94; s > 0.01; s *= 0.94) STEPS.push(s);
STEPS.push(0);
/** أصغر حجم مريح على شاشة عرضها 360: 10.5 بكسل. */
const LEGIBLE = 0.0292;
/** ودونه لا يُنزل إلا لجملة لا تدخل أصلًا (`plan.cramped`)، وحتى 5: عربي ضيق خير من إنجليزي باقٍ، حتى تأتي صياغة أقصر. */
const SMALLEST = 0.0138;

/** أسلوب لمنطقة جاءت بلا قياس (محرك أقدم): من مساحتها ولونها وارتفاع حرفها. */
export function styleFrom(region, pageWidth) {
  const [x1, y1, x2, y2] = region.area ?? region.box;
  const step = Math.max(2, Math.round((y2 - y1) / 40));
  const n = Math.max(1, Math.floor((y2 - y1) / step));
  const half = Array.from({ length: n }, (_, i) => {
    const t = Math.abs(((i + 0.5) / n) * 2 - 1);
    return Math.max(0, Math.round(((x2 - x1) / 2) * (region.shape === 'ellipse' ? Math.sqrt(1 - t * t) : 1)));
  });
  const glyph = Number(region.glyphHeight) || pageWidth * 0.017;
  return { role: region.kind === 'narration' ? 'narration' : 'speech', size: Math.min(pageWidth * 0.056, Math.max(glyph * 1.9, pageWidth * 0.031)), fill: region.ink ?? '#111111', stroke: null, glow: null, slant: 0, rotate: 0, weight: 700, paper: region.fill ?? '#ffffff', flat: true, rows: { cx: (x1 + x2) / 2, cy: (y1 + y2) / 2, top: y1, step, half } };
}

const heavySet = (text, emphasis) => {
  const marked = new Set();
  for (const part of emphasis ?? []) for (const w of polish(part).split(/\s+/)) if (w) marked.add(bare(w));
  return text.split(' ').map((w) => marked.size > 0 && marked.has(bare(w)));
};

/**
 * تخطيط فقاعة بوحدات الصورة، أو null إن لم يدخل النص بحجم يُقرأ (تبقى المنطقة أصلها).
 * `measure(word, face)` عرض الكلمة عند حجم 1؛ يُحقن في الاختبار.
 */
export function letterBubble(region, arabic, { pageWidth, pack, mood, force = 1, emphasis, kind, recipe: raw } = {}, measure = measureWord) {
  const text = polish(arabic);
  if (!text) return null;
  const style = region.style ?? styleFrom(region, pageWidth);
  let recipe = recipeOf(raw);
  const look = lookOf(style, mood, pack, kind, recipe);
  // حروف تسيل بنفسها: لا يرسم الحبر قطراته فوقها ثانية
  if (look.face === 'bleed' && recipe) recipe = { ...recipe, fx: recipe.fx.filter((f) => f.k !== 'drip') };
  look.calm = hushed(pack); // عمل هادئ: لا اهتزاز إلا ما رسمه الأصل
  if (force < 1) { look.force = force; if (look.slant && look.slant > (style.slant ?? 0)) look.slant = Math.round(look.slant * force); if (look.k > 1) look.k = 1 + (look.k - 1) * force; }
  if (recipe?.lean) look.slant = recipe.lean;
  const plan = place(text, style, look, pageWidth, pack, mood, emphasis, recipe, measure);
  // صوت خطه أعرض من مكانه: القراءة أولى، فيعود إلى خط الحوار
  const talk = bookOf(pack).speech;
  if (mood === 'title' || look.face === talk || (plan && !plan.cramped)) return plan;
  const calm = place(text, style, { ...look, face: talk, heavy: FACES[talk].bold ?? talk }, pageWidth, pack, mood, emphasis, recipe, measure);
  return calm && (!plan || !calm.cramped || calm.size / FACES[talk].scale > plan.size / FACES[look.face].scale) ? calm : plan;
}

/**
 * كم حرفًا عربيًا (بمسافاته) تتسع له الفقاعة بأصغر حجم مريح: حدّ أعلى يُعطى للمترجم فيصوغ عليه، فلا يصغر الخط.
 * تقدير من متوسط عرض الحرف، ونصيب السطر الذي يضيع عند كسر الكلمات. null: مساحة غير معروفة.
 */
export function roomFor(region, { pageWidth, pack } = {}) {
  const rows = region?.style?.rows;
  if (!rows?.half?.length || !(pageWidth > 0)) return null;
  const face = FACES[bookOf(pack).speech];
  const size = pageWidth * LEGIBLE * face.scale;
  const tall = rows.half.length * rows.step;
  let best = 0;
  for (let n = 1; n <= 40; n++) {
    const lead = face.lead * size * 0.95;
    const high = (n - 1) * lead + (face.asc + face.desc * 0.35) * size;
    if (n > 1 && high > tall) break;
    let chars = 0;
    for (let l = 0; l < n; l++) { const base = rows.cy - high / 2 + face.asc * size + l * lead; chars += Math.max(0, Math.floor((2 * halfBetween(rows, base - face.asc * size * 0.92, base + face.desc * size * 0.30) * (n === 1 ? 1 : 0.84)) / (face.avg * size))); }
    if (chars > best) best = chars;
  }
  return Math.max(4, best);
}

function place(text, style, look, pageWidth, pack, mood, emphasis, recipe, measure) {
  if (mood === 'title' && text.includes('\n')) return card(text.split('\n'), emphasis, style, look, pack, pageWidth, recipe, measure);
  const plain = text.replace(/\n/g, ' ');
  const heavy = heavySet(plain, emphasis);
  const struck = heavySet(plain, recipe?.hit ? [recipe.hit] : null);
  const list = plain.split(' ');
  let big = 1;
  const words = list.map((w, i) => {
    const pull = heavy[i] || struck[i];
    const swell = (recipe?.grow ? recipe.grow[0] + (recipe.grow[1] - recipe.grow[0]) * (list.length > 1 ? i / (list.length - 1) : 1) : 1) * (struck[i] ? HIT : heavy[i] ? (look.heavy === look.face ? SWELL : PULL) : 1);
    if (swell > big) big = swell;
    const scale = swell * (pull ? FACES[look.heavy].scale / FACES[look.face].scale : 1);
    const m = measure(w, pull ? look.heavy : look.face);
    return { text: w, i, heavy: pull, scale, w: m.w * scale, up: m.up * scale, down: m.down * scale, sticky: sticky(w), pause: /[.!؟…]$/.test(w) ? 0.035 : /[،؛:]$/.test(w) ? 0.012 : 0 };
  });
  // كلمة كبرت في الجملة ترفع سطرها: الارتفاع والمسافة من أكبر كلمة
  const face = { ...FACES[look.face], asc: FACES[look.face].asc * big, lead: FACES[look.face].lead * (1 + (big - 1) * 0.75) };
  const space = measure('\u00a0', look.face).w * face.gap;
  const target = style.size * (look.k ?? 1) * face.scale;
  const legible = Math.min(target, pageWidth * LEGIBLE * face.scale);
  const rows = style.rows;
  const lean = Math.abs(Math.tan((look.slant * Math.PI) / 180)) + Math.abs(Math.tan(((recipe?.rise ?? 0) * Math.PI) / 180)) * 0.5;
  let set = null;
  let size = target;
  // لحظة خاصة كبّرها الخطّاط تملأ مكانها كما ملأته، ولا تزيد عنه
  const staged = style.odd && mood && mood !== 'calm' && !SMALL_VOICE.has(mood) && style.block;
  // يكبر في حدود ما كبر الأصل: كلمة صغيرة في فقاعة واسعة قصدها الخطّاط
  const fitsBlock = (next, at) => !style.block || (next.cuts.length * next.lead <= style.block[1] * (staged ? 1 : LOUD.has(mood) ? 1.7 : 1.2) + at * 0.35 && Math.max(...next.cuts.map(([i, j]) => words.slice(i, j).reduce((a, w) => a + w.w + space, -space) * at)) <= style.block[0] * (staged ? 1.1 : LOUD.has(mood) ? 1.4 : 1.25));
  // الجملة القصيرة تأخذ راحتها: تكبر عن متن الصفحة ما بقي حولها ورق كما في فقاعات المراجع (العرض نحو 0.73 من الفقاعة والارتفاع نحو نصفها)
  // وفقاعة منقوشة أو شفّافة تتسع كالبيضاء: الأحرف فيها كانت أصغر من عمل الفريق المحترف مرة ونصفًا (المالك، 2 يناير 2027)
  if ((!SMALL_VOICE.has(mood) && style.role !== 'whisper') || staged) for (const g of staged ? [2.2, 1.9, 1.65, 1.45, 1.3, 1.15] : ROOMY) {
    const at = target * g;
    const next = setAt(words, space, at, face, rows, 1, lean);
    if (next && (staged || (next.across <= 0.82 && next.down <= 0.64)) && !flawed(words, next.cuts) && fitsBlock(next, at)) { set = next; size = at; break; }
  }
  const tries = [[1, legible], [0.93, legible], [0.87, legible], [0.9, Math.min(legible, pageWidth * SMALLEST * face.scale)]];
  if (!set) for (const [tight, floor] of tries) {
    // درجة أو اثنتان أصغر تُقبلان إن أنقذتا سطرًا ينتهي بحرف جر أو كلمة يتيمة أو كتلة تلامس حافتي الفقاعة، لا لغير ذلك
    let spare = 0;
    for (const s of STEPS) {
      const at = Math.max(floor, target * s);
      const next = setAt(words, space, at, face, rows, tight, lean);
      // أكبر من كتلة الأصل وما زال فوق الحد المريح: ينزل درجة
      if (next && at > legible * 1.02 && !fitsBlock(next, at)) continue;
      if (next && (!set || next.cost + 0.02 * spare < set.cost)) { set = next; size = at; }
      // دون الحد المريح لا ترف: أكبر ما يدخل، ولو انتهى سطر بحرف جر
      if (set && (floor < legible || (!set.full && !flawed(words, set.cuts)) || ++spare > 2)) break;
      if (at === floor) break;
    }
    if (set) break;
  }
  if (!set) return null;
  const lines = set.cuts.map(([i, j]) => { const own = words.slice(i, j); return { words: own, w: own.reduce((a, w) => a + w.w + space, -space) * size }; });
  if (!recipe?.grow && !RIGID.has(mood)) stretch(lines, set.room, look, size, measure, DRAWN.has(mood));
  const plan = dress(lines.map((line, i) => ({ ...line, size, face: look.face, y: set.first + i * set.lead })), style, look, rows, size, space, recipe);
  return { ...plan, cramped: size < legible * 0.995 };
}

/** بطاقة تعريف: لقب آلي، ثم اسم يُكرَّم بخطه وأكبر، ثم صلة أصغر. كتلة واحدة على محور واحد. */
function card(parts, emphasis, style, look, pack, pageWidth, recipe, measure) {
  const book = bookOf(pack);
  const marked = (emphasis ?? []).map(polish);
  let name = parts.findIndex((p) => marked.includes(p));
  if (name < 0) name = parts.length > 2 ? 1 : 0;
  const { rows } = style;
  const tall = rows.half.length * rows.step;
  const layers = parts.filter(Boolean).map((text, i) => ({ text, id: i === name ? book.honor : look.face, k: i === name ? 1.45 : i < name ? 0.92 : 0.78 }));
  for (const s of STEPS) {
    const placed = [];
    let y = 0;
    for (const layer of layers) {
      const face = FACES[layer.id];
      const size = style.size * layer.k * face.scale * s;
      if (size < pageWidth * SMALLEST * face.scale * 0.9) return null;
      const space = measure('\u00a0', layer.id).w * face.gap;
      const words = layer.text.split(' ').map((text, i) => ({ text, i, scale: 1, pause: 0, ...measure(text, layer.id) }));
      const all = words.reduce((a, w) => a + w.w + space, -space) * size;
      const wide = 2 * Math.max(...rows.half) * 0.94;
      const cut = all <= wide ? [[0, words.length]] : breakInto(words, space, size, 2, [wide, wide])?.cuts;
      if (!cut) { y = Infinity; break; }
      for (const [i, j] of cut) {
        const own = words.slice(i, j);
        const up = Math.max(...own.map((w) => w.up)) * size;
        const down = Math.max(...own.map((w) => w.down)) * size;
        if (placed.length) y += up + style.size * s * 0.14;
        placed.push({ words: own, w: own.reduce((a, w) => a + w.w + space, -space) * size, size, space, face: layer.id, y, rise: up, drop: down });
        y += down;
      }
    }
    if (!(y < Infinity)) continue;
    const rise = placed[0].rise;
    if (y + rise > tall) continue;
    const first = rows.cy - (y + rise) / 2 + rise;
    for (const l of placed) l.y += first;
    if (placed.every((l) => l.w <= 2 * halfBetween(rows, l.y - l.rise, l.y + l.drop - 0.01) + 2 * EASE_IN * l.size)) return dress(placed, style, look, rows, placed[0].size, 0, recipe);
  }
  return null;
}

const channel = (c, k) => parseInt(c.slice(1 + k * 2, 3 + k * 2), 16);
const light = (c) => (0.299 * channel(c, 0) + 0.587 * channel(c, 1) + 0.114 * channel(c, 2)) > 140;
const neutral = (c) => Math.max(channel(c, 0), channel(c, 1), channel(c, 2)) - Math.min(channel(c, 0), channel(c, 1), channel(c, 2)) <= 38;

const linear = (v) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
const luminance = (c) => 0.2126 * linear(channel(c, 0)) + 0.7152 * linear(channel(c, 1)) + 0.0722 * linear(channel(c, 2));
export const contrast = (a, b) => { const x = luminance(a); const y = luminance(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
/** يغمّق اللون أو يفتّحه بصبغته حتى يُقرأ على خلفيته. نظير `LetterStyleProbe.readable`. */
export function readable(fill, on) {
  if (contrast(fill, on) >= 4.5) return fill;
  const end = contrast('#111111', on) >= contrast('#ffffff', on) ? '#111111' : '#ffffff';
  for (let k = 1; k <= 10; k++) { const c = '#' + [0, 1, 2].map((i) => Math.trunc(channel(fill, i) + (channel(end, i) - channel(fill, i)) * (k / 10)).toString(16).padStart(2, '0')).join(''); if (contrast(c, on) >= 4.5) return c; }
  return end;
}

/**
 * كلمات السطر على خط واحد مستقيم، كما صممها مصمم الخط. كل كلمة تُرسم في مكانها لا السطر كله: بعض الخطوط (الرقعة) يقرّب
 * الكلمات عبر المسافة، وأندرويد يشكّل كلمة كلمة، فكان السطر نفسه يخرج بعرضين.
 */
function settle(line, rows, gap) {
  let right = rows.cx + line.w / 2;
  return line.words.map((word) => { const w = word.w * line.size; const x = right - w / 2; right -= w + gap * line.size; return { text: word.text, heavy: !!word.heavy, x, y: line.y, size: line.size * word.scale }; });
}

/** التلوين والتأثير: لون الأصل وحدّه وتوهجه كما قيست، ثم تأثير النبرة الواحد أو وصفة المخرج. */
function dress(lines, style, look, rows, size, space, recipe) {
  const box = [Infinity, Infinity, -Infinity, -Infinity];
  let turn = 0; // قصّتا الخط الواحد تتناوبان على الكلمات: كلمة تتكرر لا تتمزّق بالشكل نفسه كأنها ختم
  const cutOf = (face) => (FACES[face].cut && turn++ % 2 ? FACES[face].cut : face);
  const out = lines.map((line) => {
    box[0] = Math.min(box[0], rows.cx - line.w / 2); box[2] = Math.max(box[2], rows.cx + line.w / 2);
    for (const w of line.words) { box[1] = Math.min(box[1], line.y - w.up * line.size); box[3] = Math.max(box[3], line.y + w.down * line.size); }
    const words = settle(line, rows, line.space ?? space).map(({ heavy, ...w }) => ({ ...w, family: family(cutOf(heavy ? look.heavy : line.face)) }));
    return { text: line.words.map((w) => w.text).join(' '), x: rows.cx, y: line.y, width: line.w, size: line.size, family: family(line.face), words };
  });
  // اللون للرسام أولًا: حرف لوّنه الأصل يبقى بلونه، مهما كانت النبرة أو الوصفة
  const ground = style.stroke?.color ?? style.glow?.color ?? style.paper ?? '#ffffff';
  const free = neutral(style.fill);
  let fill = style.fill;
  let gradient = null;
  // حبر الكتاب بني قديم، والهمس رمادي. لون الرسام يسبقهما
  if (free && look.aged && !light(fill)) fill = '#2b1b10';
  if (free && look.dim && !light(fill)) fill = '#4d4d4d';
  if (style.fade) gradient = { from: style.fade[0], to: style.fade[1], flow: 'down' };
  else if (free && recipe?.ink.length) { const c = recipe.ink.map((i) => readable(i, ground)); if (c.length > 1) gradient = { from: c[0], to: c[1], flow: recipe.flow }; else [fill] = c; }
  // أبيض بهالة ملوّنة لون اختاره الخطّاط: يبقى أبيض، والهالة تحمل الغضب. كان يُصبغ أحمر فوق أسود فلا يُقرأ
  else if (free && look.gradient && !style.glow) gradient = light(style.fill) ? { from: '#ff5a4d', to: '#b3121a', flow: 'across' } : { from: '#d80a12', to: '#1c0204', flow: 'across' };
  // البرق نور: على ورق فاتح خيط باهت يعبر الحروف، فيصير توهجًا بلونه. وعلى السواد صاعقة
  const shines = (f) => f.k === 'glow' || (f.k === 'lightning' && light(ground));
  const halo = recipe?.fx.find(shines);
  const art = recipe && (recipe.edge !== 'clean' || recipe.fx.some((f) => !shines(f)));
  return {
    family: out[0].family, weight: 400, size, fill, gradient,
    stroke: style.stroke ? { color: style.stroke.color, width: style.stroke.width * size * 2 } : null,
    // اهتزاز الأصل بمداه واتجاهه نفسه. وما أتت به القصة وحدها يصعد وينزل بقدر قوتها
    shake: style.shake ? { upright: style.shake.upright, reach: Math.min(0.17, style.shake.reach) * size } : look.shake && !look.calm ? { upright: true, reach: look.shake * (look.force ?? 1) * size } : null,
    glow: style.glow ? { color: style.glow.color, size: style.glow.size * size * 2 } : halo ? { color: halo.color ?? recipe.ink[0] ?? '#ffffff', size: (0.09 + 0.18 * halo.amt) * size * 2, strength: 0.55 } : look.haze && !light(fill) ? { color: '#000000', size: 0.30 * size * 2, strength: 0.07, dy: 0.10 * size } : null,
    shadow: look.shadow && light(fill) ? { dy: 0.05 * size, color: '#000000', opacity: 0.35 } : null,
    slant: look.slant, rotate: (style.rotate ?? 0) - (recipe?.rise ?? 0), center: [rows.cx, (box[1] + box[3]) / 2], box, lines: out, art: !!art,
  };
}

// ── الرسم ──

/** توهج يذوب إلى الصفر: حدود متداخلة شفافية كل منها تكمل ما تحتها إلى منحنى ناعم. */
export const GLOW = [[1, 0.05], [0.88, 0.08], [0.76, 0.12], [0.64, 0.17], [0.52, 0.24], [0.4, 0.33], [0.28, 0.45], [0.16, 0.6]];
/** نسخ الاهتزاز: بُعدها من المدى وشفافيتها. يُلمح ولا يُتعب: القراءة المريحة أولًا (المالك، 2 يناير 2027). */
export const SHAKE = [[1, 0.07], [0.7, 0.11], [0.4, 0.17]];
const NS = 'http://www.w3.org/2000/svg';
const r1 = (v) => String(Math.round(v * 10) / 10);
const node = (tag, attrs, kids = []) => { const n = document.createElementNS(NS, tag); for (const k in attrs) n.setAttribute(k, typeof attrs[k] === 'number' ? r1(attrs[k]) : attrs[k]); n.append(...kids); return n; };

/**
 * عنصر SVG كامل للفقاعة. لا filter: الضبابية نسخ شفافة، والتوهج حدود متراكبة، فلا كلفة على التمرير.
 *
 * `press(plan)` لحظة نادرة (`plan.art`): الأصلي يضغط الحبر من شكل الحروف ويرجع `{ src, x, y, width, height }` بوحدات
 * الصورة، أو null فيبقى النص بلونه. النص ظاهر من أول لحظة، ثم يستيقظ حبره في مكانه: الحروف نفسها، فلا قفزة.
 */
export function letterSvg(plan, id, { press = null } = {}) {
  // علامة اتجاه في أول كل قطعة: ما يبدأ برقم أو لاتيني يبقى عربي الاتجاه
  const texts = () => plan.lines.flatMap((line) => line.words.map((w) => { const t = node('text', { x: w.x, y: w.y, 'font-size': w.size, 'font-family': `${w.family}, ${STACK}` }); t.textContent = '\u200f' + w.text; return t; }));
  const layer = (attrs) => node('g', attrs, texts());
  const turn = [];
  const [cx, cy] = plan.center;
  if (plan.rotate) turn.push(`rotate(${r1(plan.rotate)} ${r1(cx)} ${r1(cy)})`);
  if (plan.slant) turn.push(`translate(${r1(cx)} ${r1(cy)}) skewX(${r1(-plan.slant)}) translate(${r1(-cx)} ${r1(-cy)})`);
  const g = node('g', { 'text-anchor': 'middle', direction: 'rtl', 'font-weight': '400', 'stroke-linejoin': 'round', ...(turn.length ? { transform: turn.join(' ') } : {}) });
  let fill = plan.fill;
  if (plan.gradient) {
    const key = `vt-${id}`;
    const { from, to, flow } = plan.gradient;
    const [x1, y1, x2, y2] = plan.box;
    const line = flow === 'down' ? { x1: 0, x2: 0, y1, y2 } : { x1: x2, x2: x1, y1: 0, y2: 0 };
    g.append(node('defs', {}, [node('linearGradient', { id: key, gradientUnits: 'userSpaceOnUse', ...line }, [node('stop', { offset: '0', 'stop-color': from }), node('stop', { offset: '0.9', 'stop-color': to })])]));
    fill = `url(#${key})`;
  }
  if (plan.glow) for (const [k, o] of GLOW) g.append(node('g', { opacity: String(Math.round(o * (plan.glow.strength ?? 1) * 1000) / 1000), ...(plan.glow.dy ? { transform: `translate(0 ${r1(plan.glow.dy)})` } : {}) }, [layer({ fill: 'none', stroke: plan.glow.color, 'stroke-width': plan.glow.size * k })]));
  if (plan.shadow) g.append(node('g', { transform: `translate(0 ${r1(plan.shadow.dy)})`, opacity: String(plan.shadow.opacity) }, [layer({ fill: plan.shadow.color })]));
  if (plan.stroke) g.append(layer({ fill: 'none', stroke: plan.stroke.color, 'stroke-width': plan.stroke.width }));
  if (plan.shake) for (const [k, o] of SHAKE) for (const side of [-1, 1]) { const d = r1(side * k * plan.shake.reach); g.append(node('g', { transform: plan.shake.upright ? `translate(0 ${d})` : `translate(${d} 0)`, opacity: String(o) }, [layer({ fill })])); }
  const body = layer({ fill });
  g.append(body);
  if (!plan.art || !press) return g;
  // الصورة خارج الميل والدوران: رُسمت بهما
  const stage = node('g', {}, [g]);
  Promise.resolve().then(() => press(plan)).then((art) => {
    if (!art?.src) return;
    const image = node('image', { href: art.src, x: art.x, y: art.y, width: art.width, height: art.height, opacity: '0' });
    const wake = () => { if (!stage.isConnected) return; image.setAttribute('opacity', '1'); run(image, [{ opacity: 0 }, { opacity: 1 }], { duration: DUR.big, easing: EASE.move }); run(body, [{ opacity: 1 }, { opacity: 1, offset: 0.6 }, { opacity: 0 }], { duration: DUR.big, easing: EASE.move, onDone: () => body.remove() }); };
    image.addEventListener('load', wake, { once: true });
    stage.append(image);
  }).catch(() => { /* الأثر زينة: النص باقٍ كما هو */ });
  return stage;
}

// ── الخطوط ──

const loading = new Map();
const BASE = new URL('../fonts/lettering/', import.meta.url);
function load(face) {
  if (!loading.has(face)) {
    const font = new FontFace(family(face), `url(${new URL(face + '.woff2', BASE)}) format('woff2')`);
    loading.set(face, font.load().then((f) => { document.fonts.add(f); for (const key of widths.keys()) if (key.startsWith(face + '|')) widths.delete(key); return true; }, () => { loading.delete(face); return false; }));
  }
  return loading.get(face);
}
/** خط واحد خارج الفقاعات (شكل ترجمة الفيديو في الإعدادات): عائلته الآن، ويُحمَّل في الخلفية. */
export function loadFace(face) { if (globalThis.FontFace) void load(face); return { family: family(face) }; }
const voiceFaces = (pack) => Object.values(voicesOf(pack) ?? {}).map((v) => v.face).filter(Boolean);
/** خطوط الحزمة قبل أول قياس، فلا قياس بخط ورسم بآخر ولا وميض: المتن أولًا، ووجوه النبرات تلحق في الخلفية. */
export function lettersReady(pack) {
  const book = bookOf(pack);
  const need = [...new Set([book.speech, FACES[book.speech].bold ?? book.speech, book.shout])];
  return Promise.all(need.map(load)).then((all) => {
    for (const f of new Set([...voiceFaces(pack), book.rage, book.system, book.scream, book.inhuman, book.playful, book.epic, book.honor, book.lord, book.memory, book.thought])) load(f);
    return all.every(Boolean);
  });
}
/** وجه النبرة بعينها: يُنتظر قبل رسم فقاعتها فقط. */
export function moodReady(pack, mood, kind, { style = null, recipe = null } = {}) {
  const book = bookOf(pack);
  const faces = [...voiceFaces(pack), book[own(LOOKS, mood)?.face ?? 'speech'], ...(kind === 'thought' ? [book.thought] : []), ...(mood === 'title' ? [book.honor] : []), ...(style ? [peakOf(style, mood, pack, kind, recipeOf(recipe))].filter(Boolean) : [])];
  return Promise.all([...new Set(faces.flatMap((f) => [f, FACES[f].bold ?? f, FACES[f].cut ?? f]))].map(load)).then((all) => all.every(Boolean));
}
