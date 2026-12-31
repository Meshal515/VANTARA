/**
 * صفحات الضبط: مجموعات قصيرة، وكل سطر اسم وقيمته الآن يفتح ضبطه وحده. القيم من prefs، وصفحة جديدة تُضاف هنا.
 * `prefs`: ما يُضبط حين يُفتح السطر. سطر بمفتاح واحد يُقلب في مكانه. `view` معاينته (settings/previews.js).
 */
import './languages.js';
import './watching.js';
import './extras.js';
import './downloads.js';
import './reading.js';
import './torrent.js';
import { VOICES } from './lettering.js';
import { pref, prefDefs } from '../prefs.js';
import { EXTRAS } from '../../v35/extras/index.js';

const one = (id, extra = {}) => ({ prefs: [id], ...extra });
/** صوت في الترجمة: خطه وحجمه وثقله في ضبط واحد، ومعاينته فقاعة بخطه. */
const voice = (g) => ({ title: VOICES[g].title, prefs: ['face', 'size', 'bold'].map((k) => `tr.${g}.${k}`), view: 'bubble', voice: g, tools: true });
export const TUNE_PAGES = Object.freeze({
  watch: {
    title: 'المشاهدة',
    groups: [
      { title: 'اللغة', rows: [one('audio.anime', { view: 'voices', section: 'anime' }), one('audio.cinema', { view: 'voices', section: 'cinema' }), { title: 'الترجمة', prefs: ['subs.langs', 'subs.when'], view: 'voices' }, one('audio.ask')] },
      { title: 'الصورة', rows: [{ title: 'الجودة', prefs: ['play.wifi', 'play.mobile'] }, { title: 'السيرفر', prefs: ['play.start', 'play.kind'], view: 'servers' }, { title: 'شكل الترجمة', prefs: ['subs.font', 'subs.size', 'subs.color', 'subs.edge', 'subs.box', 'subs.pos', 'subs.bold', 'subs.force'], view: 'subtitle', tools: true }, one('play.fill')] },
      { title: 'الاتصال', rows: [{ title: 'التورنت', prefs: ['tor.on'], link: 'torrent' }] },
      { title: 'أثناء المشاهدة', rows: [one('play.skip'), one('play.speed'), { title: 'اللمس', prefs: ['play.hold', 'play.doubletap', 'play.swipe'] }] },
      { title: 'بعد الحلقة', rows: [one('play.next'), { title: 'المقدمة والنهاية', prefs: ['play.intro', 'play.outro'] }, one('play.sleep')] },
    ],
  },
  read: {
    title: 'القراءة',
    groups: [
      { title: 'الصفحة', rows: [one('read.mode', { view: 'reading' }), { title: 'شكل الصفحات', prefs: ['read.dir', 'read.fit', 'read.double', 'read.width', 'read.gap'], view: 'reading' }, { title: 'الخلفية والسطوع', prefs: ['read.bg', 'read.dim'], view: 'reading' }] },
      { title: 'اللمس', rows: [one('read.tap'), one('read.edge'), { title: 'التكبير', prefs: ['read.zoom', 'read.pinch'] }, one('read.volume')] },
      { title: 'وأنت تقرأ', rows: [one('read.next'), one('read.awake')] },
    ],
  },
  torrent: {
    title: 'التورنت',
    groups: [
      { title: null, explain: true, rows: [one('tor.on'), one('tor.wifi'), one('tor.warm')] },
      { title: 'الحدود', rows: [one('tor.down'), one('tor.up'), one('tor.peers'), one('tor.space')] },
    ],
  },
  letters: {
    title: 'خط الترجمة',
    groups: [
      { title: 'الكلام', rows: [one('tr.base', { view: 'bubble', voice: 'speech' }), ...['speech', 'thought', 'narration'].map(voice)] },
      { title: 'النبرات', rows: ['shout', 'rage', 'whisper', 'fun', 'dread'].map(voice) },
    ],
  },
  // تحت «الإضافات» و«التحميلات» في الصفحة نفسها (settings/pages.js)
  content: { title: 'المحتوى', groups: [{ title: 'التحميل', rows: [one('dl.wifi'), one('dl.quality'), one('dl.parallel'), one('dl.clean')] }] },
  // كل ميزة سطر يُقلب في مكانه، ومعه سطر يقول ما تفعل: أسماؤها جديدة على من يقرؤها أول مرة
  extras: { title: 'المزايا الإضافية', groups: [{ title: null, explain: true, rows: EXTRAS.map((x) => one(`extra.${x.id}`)) }] },
});
export const isTune = (id) => Object.hasOwn(TUNE_PAGES, id ?? '');

const defOf = (id) => prefDefs().find((d) => d.id === id) ?? null;
/** أسطر الصفحة على هذا الجهاز: ما لا يعنيه (لمس على الكمبيوتر) لا يظهر، وسطر فرغ يختفي. */
export const tuneGroups = (page) => TUNE_PAGES[page].groups.map((g) => ({ ...g, rows: g.rows.map((r) => {
  const defs = r.prefs.map((id) => defOf(id)).filter(Boolean);
  return defs.length ? { ...r, id: r.prefs[0], title: r.title ?? defs[0].title, defs } : null;
}).filter(Boolean) })).filter((g) => g.rows.length);

const nameOf = (def, id) => (typeof def.options === 'function' ? def.options() : def.options ?? []).find((o) => o.id === id)?.name ?? null;
export const withUnit = (def, v) => `${v}${typeof def.unit === 'function' ? def.unit(v) : def.unit ?? ''}`;
/** قيمة ضبط واحد بكلمة. */
export function valueText(def) {
  const v = pref(def.id);
  if (def.type === 'choice') return nameOf(def, v);
  if (def.type === 'order') return v.length ? nameOf(def, v[0]) : 'كما في الملف';
  if (def.type === 'range') return withUnit(def, v);
  return v ? 'مفعّل' : 'مطفأ';
}
export function rowValue(row) {
  if (row.id === 'subs.langs' && pref('subs.when') === 'never') return 'لا تظهر وحدها';
  if (row.id === 'play.wifi' && row.defs.length > 1 && pref('play.mobile') !== 'same') return `${valueText(row.defs[0])}، و${valueText(row.defs[1])} بالجوال`;
  if (row.id === 'play.intro' && pref('play.outro') !== pref('play.intro')) return 'مختلفتان';
  if (row.voice && row.id !== 'tr.base') { const [face, size, bold] = row.defs, bits = [valueText(face), pref(size.id) !== 100 ? withUnit(size, pref(size.id)) : null, pref(bold.id) ? 'أثقل' : null]; return bits.filter(Boolean).join('، '); }
  if (row.link) return pref('tor.on') ? (pref('tor.wifi') ? 'على الواي فاي' : 'يعمل') : 'مطفأ';
  if (row.id === 'play.hold') return null;
  if (row.id === 'read.dir' && pref('read.mode') !== 'paged') return pref('read.gap') === '0' ? 'متصلة' : 'بينها مسافة';
  if (row.id === 'read.zoom') return pref('read.zoom') && pref('read.pinch') ? 'مفعّل' : pref('read.zoom') ? 'بلمستين' : pref('read.pinch') ? 'بإصبعين' : 'مطفأ';
  if (row.id === 'read.bg' && pref('read.dim') < 100) return `${valueText(row.defs[0])}، ${pref('read.dim')}%`;
  return valueText(row.defs[0]);
}
