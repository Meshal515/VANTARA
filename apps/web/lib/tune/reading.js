/**
 * «القراءة»: كيف تُقلَّب الصفحات، وكيف تظهر، وماذا يفعل اللمس. لكل جهاز ضبطه (الجوال غير الكمبيوتر)، ولكل عمل ما يخصه حين يختاره
 * من القارئ. القارئ يقرأ من هنا ويكتب هنا.
 */
import { definePrefs, pref, prefState, setPref } from '../prefs.js';

const android = () => globalThis.Capacitor?.getPlatform?.() === 'android';
const wide = () => (globalThis.innerWidth ?? 0) >= 700 || (globalThis.innerHeight ?? 0) >= 900 && (globalThis.innerWidth ?? 0) >= 600;
const paged = () => pref('read.mode') === 'paged';
export const READ_BACKGROUNDS = Object.freeze([{ id: 'black', name: 'أسود', hex: '#000000' }, { id: 'dark', name: 'داكن', hex: '#1c1c1e' }, { id: 'gray', name: 'رمادي', hex: '#48484a' }, { id: 'paper', name: 'ورقي', hex: '#e9e0cf' }, { id: 'white', name: 'أبيض', hex: '#ffffff' }]);
export const READ_PREFS = Object.freeze([
  { id: 'read.mode', group: 'read', type: 'choice', fallback: 'vertical', options: [{ id: 'vertical', name: 'تمرير', note: 'الصفحات متصلة، وتنزل بها' }, { id: 'paged', name: 'صفحة صفحة', note: 'كل صفحة شاشة، وتقلبها' }], title: 'طريقة القراءة', words: 'عمودي ويبتون مانهوا أفقي' },
  { id: 'read.dir', group: 'read', type: 'choice', fallback: 'rtl', options: [{ id: 'rtl', name: 'من اليمين' }, { id: 'ltr', name: 'من اليسار' }], when: paged, title: 'اتجاه الصفحات', words: 'يمين يسار' },
  { id: 'read.fit', group: 'read', type: 'choice', fallback: 'width', options: [{ id: 'width', name: 'بعرض الشاشة' }, { id: 'height', name: 'الصفحة كاملة' }], when: paged, title: 'مقاس الصفحة', words: 'ملاءمة العرض الارتفاع' },
  { id: 'read.double', group: 'read', type: 'toggle', fallback: false, when: () => paged() && wide(), title: 'صفحتان معًا', note: 'والشاشة بالعرض. الغلاف وحده.', words: 'كتاب مزدوج' },
  { id: 'read.width', group: 'read', type: 'choice', fallback: '820', options: [{ id: '620', name: 'ضيق' }, { id: '820', name: 'وسط' }, { id: '1100', name: 'واسع' }, { id: 'full', name: 'كامل' }], when: () => !paged() && wide(), title: 'عرض الصفحات' },
  { id: 'read.gap', group: 'read', type: 'choice', fallback: '0', options: [{ id: '0', name: 'بلا' }, { id: '8', name: 'صغيرة' }, { id: '24', name: 'كبيرة' }], when: () => !paged(), title: 'المسافة بين الصفحات', words: 'فراغ' },
  { id: 'read.bg', group: 'read', type: 'choice', look: 'color', fallback: 'black', options: READ_BACKGROUNDS, title: 'ما حول الصفحة', words: 'خلفية لون أبيض أسود' },
  { id: 'read.dim', group: 'read', type: 'range', min: 25, max: 100, step: 5, unit: '%', fallback: 100, title: 'السطوع', note: 'داخل القارئ وحده، فوق سطوع الجهاز.', words: 'إضاءة ليل خافت' },
  { id: 'read.tap', group: 'read', type: 'choice', fallback: 'sides', options: [{ id: 'sides', name: 'جهة للتالية وجهة للسابقة' }, { id: 'next', name: 'الجهتان للتالية' }, { id: 'off', name: 'لا شيء' }], when: paged, title: 'لمس الأطراف', words: 'ضغط يمين يسار تقليب' },
  { id: 'read.edge', group: 'read', type: 'toggle', fallback: false, when: () => !paged(), title: 'لمس الأسفل ينزل شاشة', note: 'وأعلى الشاشة يرجع شاشة.', words: 'لمس الأطراف' },
  { id: 'read.zoom', group: 'read', type: 'toggle', fallback: false, title: 'تكبير بلمستين', words: 'زوم' },
  { id: 'read.pinch', group: 'read', type: 'toggle', fallback: false, title: 'تكبير بإصبعين', words: 'زوم' },
  { id: 'read.volume', group: 'read', type: 'toggle', fallback: false, when: android, title: 'أزرار الصوت تقلّب', words: 'رفع خفض' },
  { id: 'read.next', group: 'read', type: 'choice', fallback: 'smart', options: [{ id: 'smart', name: 'ذكي', note: 'كاملًا على الواي فاي، وقائمة صفحاته فقط على بيانات الجوال' }, { id: 'wifi', name: 'على الواي فاي فقط' }, { id: 'always', name: 'دائمًا' }, { id: 'never', name: 'لا' }], title: 'تجهيز الفصل التالي', words: 'حفظ مسبق تحميل' },
  { id: 'read.awake', group: 'read', type: 'toggle', fallback: true, when: android, title: 'الشاشة لا تنطفئ', words: 'نوم إضاءة' },
]);
definePrefs(READ_PREFS);

/** ما يختلف من عمل لآخر: ما يخص الصفحة نفسها. البقية عادة الشخص. */
export const WORK_READ = Object.freeze(['read.mode', 'read.dir', 'read.fit', 'read.double', 'read.width', 'read.gap', 'read.bg']);
export const READER_IDS = Object.freeze({ mode: 'read.mode', dir: 'read.dir', fit: 'read.fit', double: 'read.double', width: 'read.width', gap: 'read.gap', bg: 'read.bg', dim: 'read.dim', tap: 'read.tap', edge: 'read.edge', doubleTapZoom: 'read.zoom', pinchZoom: 'read.pinch', volume: 'read.volume', prefetch: 'read.next' });
/** ضبط القارئ لعمل: ما اختاره لهذا العمل، ثم ضبطه العام. `work`: ‏manga:<مرجعه>. */
export function readerSettings(work = null) {
  const out = Object.fromEntries(Object.entries(READER_IDS).map(([k, id]) => [k, pref(id, { work: WORK_READ.includes(id) ? work : null })]));
  return { ...out, gap: Number(out.gap) };
}
/** يكتب ما تغيّر من داخل القارئ: لهذا العمل، أو لكل الأعمال. */
export function setReader(key, value, { work = null, title = null } = {}) {
  const id = READER_IDS[key];
  return setPref(id, id === 'read.gap' ? String(value) : value, work && WORK_READ.includes(id) ? { work, title } : {});
}

const MOVED = 'vantara.prefs.reader-moved.v1';
/** إعدادات القارئ القديمة: تُنقل مرة على كل جهاز، ولا تغلب ما اختاره بعدها. */
export function moveOldReader(old) {
  try { if (localStorage.getItem(MOVED)) return; } catch { return; }
  for (const key of ['mode', 'fit', 'gap', 'doubleTapZoom', 'pinchZoom', 'prefetch']) {
    const now = readerSettings()[key];
    if (old?.[key] === undefined || old[key] === now || prefState(READER_IDS[key]).from !== 'fallback') continue;
    try { setReader(key, old[key]); } catch { /* قيمة من إصدار آخر: الأساس يكفي */ }
  }
  try { localStorage.setItem(MOVED, '1'); } catch { /* تُنقل في مرة لاحقة */ }
}

/** جسر القارئ مع الجهاز: الشاشة لا تنطفئ، وأزرار الصوت. المتصفح وويندوز بلا جسر: لا شيء. */
export const systemReader = Object.freeze({
  immersive: (on, g = globalThis) => void g.Capacitor?.Plugins?.SystemUi?.immersive?.({ on, awake: pref('read.awake') })?.catch?.(() => {}),
  volumeKeys(turn, g = globalThis) {
    const plugin = g.Capacitor?.Plugins?.SystemUi;
    if (typeof plugin?.volumeKeys !== 'function') return null;
    let last = false;
    const listener = plugin.addListener('volumeKey', (e) => turn(e?.down ? 1 : -1));
    const send = (on) => { if (on === last) return; last = on; void Promise.resolve(plugin.volumeKeys({ on })).catch(() => {}); };
    // بعد الخروج تعود الأزرار للصوت دائمًا
    return { set: send, off() { send(false); void Promise.resolve(listener).then((l) => l?.remove?.()).catch(() => {}); } };
  },
});
