/** «المشغّل»: الجودة والسيرفر، وشكل ترجمة الفيديو، والتحكم، وما بعد الحلقة. القيم الابتدائية هي ما كان المشغّل يفعله. */
import { definePrefs, pref, prefState, setPref } from '../prefs.js';
import { readNetwork } from '../netpolicy.js';
import { LANGUAGES } from '../languages.js';
import './languages.js';

const desktop = () => Boolean(globalThis.VantaraDesktop);
const q = (v, name = `${v}`) => ({ id: v, name });
/** خطوط مرفقة مع التطبيق ومرخصة (fonts/lettering/OFL.txt)، نفسها على أندرويد وويندوز. */
export const SUBTITLE_FONTS = Object.freeze([
  { id: 'device', name: 'خط الجهاز' }, { id: 'plex', name: 'واضح' }, { id: 'rubik', name: 'ناعم' }, { id: 'alexandria', name: 'هندسي' }, { id: 'zain', name: 'خفيف' },
  { id: 'markazi', name: 'نسخ' }, { id: 'scheherazade', name: 'نسخ عريق' }, { id: 'lalezar', name: 'عريض' },
]);
export const SUBTITLE_COLORS = Object.freeze([
  { id: 'ffffff', name: 'أبيض' }, { id: 'ffe45c', name: 'أصفر' }, { id: 'f3e9d2', name: 'قشدي' }, { id: 'c9ccd1', name: 'رمادي' }, { id: '8fe3ff', name: 'سماوي' }, { id: 'a8f0b0', name: 'أخضر' },
]);

export const PLAYER_PREFS = Object.freeze([
  { id: 'subs.font', group: 'watch', type: 'choice', look: 'font', fallback: 'device', title: 'الخط', options: SUBTITLE_FONTS, words: 'ترجمة خط نوع الكتابة' },
  { id: 'subs.size', group: 'watch', type: 'range', min: 60, max: 200, step: 10, unit: '%', fallback: 100, title: 'الحجم', words: 'ترجمة تكبير تصغير حجم' },
  { id: 'subs.pos', group: 'watch', type: 'range', min: 1, max: 61, step: 2, unit: '%', fallback: 7, title: 'الارتفاع', words: 'ترجمة موضع أعلى أسفل' },
  { id: 'subs.color', group: 'watch', type: 'choice', look: 'color', fallback: 'ffffff', title: 'اللون', options: SUBTITLE_COLORS, words: 'ترجمة لون أبيض أصفر' },
  { id: 'subs.edge', group: 'watch', type: 'choice', fallback: 'shadow', title: 'الحد', options: [q('shadow', 'ظل'), q('outline', 'حد أسود'), q('none', 'بلا')], words: 'ترجمة إطار ظل حد' },
  { id: 'subs.box', group: 'watch', type: 'choice', fallback: 'none', title: 'الخلفية', options: [q('none', 'بلا'), q('soft', 'خفيفة'), q('dark', 'داكنة'), q('solid', 'سوداء')], words: 'ترجمة خلفية صندوق' },
  { id: 'subs.bold', group: 'watch', type: 'toggle', fallback: true, title: 'ثخين', words: 'ترجمة ثخين عريض' },
  { id: 'subs.force', group: 'watch', type: 'toggle', fallback: false, when: desktop, title: 'شكلي بدل شكل الملف', note: 'ترجمات الأنمي المزخرفة تأخذ خطك ولونك.', words: 'ترجمة ass تنسيق' },

  { id: 'play.wifi', group: 'watch', type: 'choice', fallback: 'auto', title: 'على الواي فاي', note: 'التلقائية تبدأ بـ1080، وتنزل إذا ضعف الاتصال.', options: [q('auto', 'تلقائية'), q('2160', '4K'), q('1080'), q('720'), q('480')], words: 'جودة دقة واي فاي 4k 1080 720' },
  { id: 'play.mobile', group: 'watch', type: 'choice', fallback: 'same', when: () => !desktop(), title: 'على بيانات الجوال', options: [q('same', 'مثل الواي فاي'), q('1080'), q('720'), q('480')], words: 'جودة باقة بيانات توفير جوال' },
  { id: 'play.start', group: 'watch', type: 'choice', fallback: 'even', title: 'الأفضل لك', options: [q('fast', 'الأسرع بداية'), q('even', 'متوازن'), q('clear', 'الأوضح صورة')], words: 'سيرفر أفضل سرعة بداية وضوح' },
  { id: 'play.kind', group: 'watch', type: 'choice', fallback: 'any', title: 'نوع السيرفر', options: [q('any', 'أيهما أفضل'), q('direct', 'المباشر أولًا'), q('torrent', 'التورنت أولًا')], words: 'أولوية المصادر تورنت مباشر سيرفر' },

  { id: 'play.skip', group: 'watch', type: 'range', scope: 'account', min: 5, max: 60, step: 5, unit: (v) => (v > 10 ? ' ثانية' : ' ثوانٍ'), fallback: 10, title: 'التقديم والترجيع', words: 'ثواني تقديم ترجيع قفز' },
  { id: 'play.speed', group: 'watch', type: 'choice', scope: 'account', fallback: '1', title: 'السرعة', options: [q('0.75', '0.75×'), q('1', 'عادية'), q('1.25', '1.25×'), q('1.5', '1.5×'), q('1.75', '1.75×'), q('2', '2×')], words: 'سرعة التشغيل تسريع' },
  { id: 'play.hold', group: 'watch', type: 'choice', fallback: '2', when: () => !desktop(), title: 'الضغط المطوّل يسرّع', options: [q('0', 'لا'), q('1.5', '1.5×'), q('2', '2×'), q('3', '3×')], words: 'إيماءات ضغط مطول تسريع' },
  { id: 'play.doubletap', group: 'watch', type: 'toggle', fallback: true, when: () => !desktop(), title: 'نقرتان للتقديم', note: 'يمين الشاشة يقدّم، ويسارها يرجّع.', words: 'إيماءات نقرتين' },
  { id: 'play.swipe', group: 'watch', type: 'toggle', fallback: true, when: () => !desktop(), title: 'السحب للصوت والسطوع', note: 'يمين الشاشة للصوت، ويسارها للسطوع.', words: 'إيماءات سحب صوت سطوع إضاءة' },
  { id: 'play.fill', group: 'watch', type: 'toggle', fallback: false, title: 'املأ الشاشة', note: 'بلا حواف سوداء، وتُقص أطراف الصورة.', words: 'ملء ملاءمة قص زوم' },
  { id: 'play.net', group: 'watch', type: 'toggle', inPlayer: true, fallback: false, title: 'أظهر سرعة الاتصال فوق الفيديو', words: 'شبكة قياس سرعة' },

  { id: 'play.next', group: 'watch', type: 'choice', scope: 'account', fallback: '10', title: 'الحلقة التالية', options: [q('0', 'لا تعمل وحدها'), q('3', 'بعد 3 ثوانٍ'), q('5', 'بعد 5 ثوانٍ'), q('10', 'بعد 10 ثوانٍ'), q('15', 'بعد 15 ثانية'), q('30', 'بعد 30 ثانية')], words: 'تلقائي التالي مهلة عد' },
  { id: 'play.intro', group: 'watch', type: 'choice', scope: 'account', fallback: 'ask', title: 'المقدمة', options: [q('ask', 'زر أضغطه'), q('auto', 'تُتخطى وحدها'), q('off', 'لا تُتخطى')], words: 'تخطي مقدمة opening' },
  { id: 'play.outro', group: 'watch', type: 'choice', scope: 'account', fallback: 'ask', title: 'النهاية', options: [q('ask', 'زر أضغطه'), q('auto', 'تُتخطى وحدها'), q('off', 'لا تُتخطى')], words: 'تخطي نهاية ending' },
  { id: 'play.sleep', group: 'watch', type: 'choice', fallback: '0', title: 'مؤقت النوم', note: 'يوقف الفيديو وحده. وتغيّره من قائمة المشغّل في أي وقت.', options: [q('0', 'بلا'), q('end', 'نهاية الحلقة'), q('30', '30 دقيقة'), q('60', 'ساعة'), q('90', 'ساعة ونصف')], words: 'نوم إيقاف تلقائي وقت' },
]);
definePrefs(PLAYER_PREFS);

/** ما يستلمه المشغّل الأصلي وطبقة ويندوز بقيمته النهائية: لا يعرفان ضبطًا ولا طبقات. */
export function playerSettings() {
  const num = (id) => Number(pref(id));
  const cap = (id) => (/^\d+$/.test(pref(id)) ? num(id) : 0);
  return {
    skip: pref('play.skip'), speed: num('play.speed'), hold: num('play.hold'), doubleTap: pref('play.doubletap'), swipe: pref('play.swipe'), fill: pref('play.fill'), net: pref('play.net'),
    next: num('play.next'), intro: pref('play.intro'), outro: pref('play.outro'), sleep: pref('play.sleep'),
    // 0 = بلا سقف. «مثل الواي فاي» يأخذ سقفه
    capWifi: cap('play.wifi'), capMobile: pref('play.mobile') === 'same' ? cap('play.wifi') : cap('play.mobile'),
    subs: { font: pref('subs.font'), size: pref('subs.size'), pos: pref('subs.pos'), color: pref('subs.color'), edge: pref('subs.edge'), box: pref('subs.box'), bold: pref('subs.bold'), force: desktop() && pref('subs.force') },
  };
}
const MINE = new Set(PLAYER_PREFS.map((d) => d.id));
/** تغيير من داخل المشغّل («الضبط»، «المزيد»). ما ليس من ضبط المشغّل بقيمة من نوعه لا يُكتب. */
export function setFromPlayer(id, value) {
  if (!MINE.has(id)) return false;
  try { return setPref(id, value); } catch { return false; }
}

/** ما كان محفوظًا في المشغّل قبل هذه الصفحة: يُنقل مرة، ولا يغلب ما اختاره الشخص بعدها. ملفه القديم يبقى كما هو. */
export function adoptOldPlayer(old, { size = ['80', '100', '120', '150'], pos = [7, 19, 35] } = {}) {
  if (!old || typeof old !== 'object') return [];
  const seconds = [0, 5, 10, 15].includes(old.autoNext) ? String(old.autoNext) : undefined;
  const values = {
    'play.fill': old.fill, 'play.net': old.netChip, 'play.next': seconds,
    'subs.size': Number(size[old.subSize]) || undefined, 'subs.pos': pos[old.subPos], 'subs.box': old.subBox === true ? 'dark' : undefined,
  };
  return Object.entries(values).filter(([id, v]) => v !== undefined && prefState(id).from === 'fallback' && v !== pref(id) && setFromPlayer(id, v)).map(([id]) => id);
}

// ───── ذوقه في السيرفرات (lib/route-validity.js) ─────

const LADDER = [360, 480, 720, 1080, 1440, 2160];
/** الجودة التي يريدها على هذه الشبكة، أو null = تلقائية. */
export function wantedQuality(network = readNetwork()) {
  const id = !desktop() && network.kind === 'metered' && pref('play.mobile') !== 'same' ? 'play.mobile' : 'play.wifi';
  return pref(id) === 'auto' ? null : Number(pref(id));
}
/** 1 = كما يريد، وتنزل كل درجة تبعد. الأعلى مما يريد يكلّف بيانات وانتظارًا فينزل أسرع. */
export function qualityFit(q$, want) {
  const a = LADDER.indexOf(q$), b = LADDER.indexOf(want);
  if (a < 0 || b < 0) return 0.5;
  return Math.max(0, 1 - (a > b ? 0.4 : 0.25) * Math.abs(a - b));
}
/** لغات أعلام الدول في عنوان السيرفر (🇷🇺 🇯🇵). كلمة «RUS» قد تكون من اسم الملف، والعلم لا. */
const FLAGS = { JP: 'ja', GB: 'en', US: 'en', SA: 'ar', EG: 'ar', AE: 'ar', RU: 'ru', UA: 'uk', KR: 'ko', CN: 'zh', TW: 'zh', HK: 'zh', FR: 'fr', ES: 'es', MX: 'es', DE: 'de', IT: 'it', PT: 'pt', BR: 'pt', TR: 'tr', IN: 'hi', ID: 'id', PL: 'pl', TH: 'th', VN: 'vi', NL: 'nl', SE: 'sv', NO: 'no', DK: 'da', FI: 'fi', GR: 'el', HU: 'hu', CZ: 'cs', RO: 'ro', IL: 'he', IR: 'fa', PH: 'fil', MY: 'ms' };
const known = new Set(LANGUAGES.map((l) => l.id));
export const flagsIn = (label) => [...new Set((String(label ?? '').match(/\p{Regional_Indicator}{2}/gu) ?? []).map((f) => FLAGS[[...f].map((c) => String.fromCharCode(c.codePointAt(0) - 0x1F1E6 + 65)).join('')]).filter((id) => known.has(id)))];
/** أعلامه كلها لغات ليست في قائمة الشخص، لا للصوت ولا للترجمة (العلم قد يكون لأحدهما). */
export function heardOutside(label) {
  const flags = flagsIn(label), mine = new Set([...pref('audio.anime'), ...pref('audio.cinema'), ...pref('subs.langs')]);
  return flags.length > 0 && mine.size > 0 && !mine.has('file') && !flags.some((id) => mine.has(id)) && !/multi|dual/i.test(String(label));
}
export const playTaste = () => ({ quality: wantedQuality(), start: pref('play.start'), kind: pref('play.kind'), arabic: [...pref('subs.langs'), ...pref('audio.anime'), ...pref('audio.cinema')].includes('ar') });

const MOVED = 'vantara.prefs.player-moved.v1';
/**
 * ينقل ما ضبطه الشخص داخل المشغّل قبل هذه الصفحة، مرة على كل جهاز. المحفوظ القديم يبقى، فالرجوع لإصدار أقدم لا يخسره.
 * @param {() => Promise<{oldPlayer?: object}|null>} capabilities قدرات الجسر (أندرويد)
 */
export async function moveOldPlayer(capabilities) {
  const read = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
  if (read(MOVED)) return [];
  const next = read('vantara.player.autoNext'), net = read('vantara.player.netChip');
  const old = (await capabilities())?.oldPlayer ?? (next != null || net != null ? { ...(next != null && { autoNext: Number(next) }), ...(net != null && { netChip: net === '1' }) } : null);
  if (!old) return [];
  const moved = adoptOldPlayer(old);
  try { localStorage.setItem(MOVED, '1'); } catch {}
  return moved;
}
