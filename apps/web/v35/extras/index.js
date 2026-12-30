/**
 * المزايا المضافة بلا طلب (قاعدة المالك، 31 ديسمبر 2026: «ضيفوا مزايا… بحيث إذا قلت لك احذفها تقدر تحذفها بدون ما تكسر شيء»).
 *
 * كل ميزة ملف واحد هنا، وكل ما تعرفه عن التطبيق صفحتا العمل كما هما مرسومتان. لا أحد يستوردها غير هذا السجل.
 * حذف ميزة: ملفها وسطرها هنا. إطفاؤها من «المزايا الإضافية» يعيد الصفحة كما كانت.
 */
import { onPref, pref } from '../../lib/prefs.js';
import { filler } from './filler.js';
import { left } from './left.js';
import { shield } from './shield.js';

export const EXTRAS = Object.freeze([filler, left, shield]);

/**
 * @param {{ root: HTMLElement, works: { anime: () => object|null, cinema: () => object|null } }} ctx
 *   works: العمل المفتوح الآن في كل قسم، من بياناته نفسها
 * @returns {() => void} إيقافها كلها
 */
export function mountExtras(ctx, list = EXTRAS) {
  const live = new Map();
  const apply = () => {
    for (const x of list) {
      const on = pref(`extra.${x.id}`) === true;
      if (on && !live.has(x.id)) live.set(x.id, x.start(ctx) ?? (() => {}));
      else if (!on && live.has(x.id)) { live.get(x.id)(); live.delete(x.id); }
    }
  };
  const offs = list.map((x) => onPref(`extra.${x.id}`, apply));
  apply();
  return () => { for (const off of offs) off(); for (const stop of live.values()) stop(); live.clear(); };
}
