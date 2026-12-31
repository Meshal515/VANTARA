/**
 * قائمة من المصادر («كل الأعمال»، التصنيفات، الاستكشاف) لا تنتظر أبطأ مصدر.
 *
 * كانت الصفحة تُرسم بعد أن ترد كل المصادر، ومهلة المصدر الواحد 20 ثانية: مصدر ميت واحد يترك الشاشة هياكل فارغة 20 ثانية
 * (لقطة المالك، 31 ديسمبر 2026). هنا تُرسم مع أول مصدر يرد، وما بعده ينضم في آخرها فلا يتحرك ما تحت الإصبع، وعمل ظاهر يكسب
 * نسخته الثانية في مكانه. وأول شاشة من آخر مرة محفوظة على الجهاز، فتظهر مع فتح القائمة قبل أي شبكة.
 */
import { readKv, writeKv } from '../lib/chapter-store.js';
import { isAdult, isWestern, surfaceAllows } from './works.js';

/** بعد أول البطاقات: لا يُحبس زر «المزيد» على مصدر متأخر. وما يصل بعدها ينضم أيضًا. */
export const PATIENCE_MS = 3500;
const KEPT = 36;
const memory = new Map();
const kvKey = (key) => `listing.v1:${key}`;

/** اسم القائمة في الحفظ: الكتالوج، وكل تصنيف. وما سواهما (الرائج، الآن) له حفظه. */
export const listingKey = ({ kind = null, genre = null } = {}) => (genre ? `genre:${genre.en ?? genre.ar}` : kind === 'catalogue' ? kind : null);
/** عمل محفوظ يمر على البوابة نفسها التي يمر عليها ما وصل الآن: مصدر حُذف أو عمل حُجب بعد الحفظ لا يظهر. */
export const listable = (work) => { try { const w = work?._work; return Boolean(work?.id && w && surfaceAllows(w) && !isAdult(w) && !isWestern(w)); } catch { return false; } };

/** المحفوظ من الذاكرة الآن (فُتحت في هذه الجلسة)، أو قائمة فارغة. */
export const peekListing = (key, allow = listable) => (memory.get(key) ?? []).filter(allow);
/** المحفوظ من الجهاز. */
export async function storedListing(key, { allow = listable } = {}) {
  const kept = memory.get(key) ?? (await readKv(kvKey(key)))?.value;
  return Array.isArray(kept) ? kept.filter(allow) : [];
}
export function keepListing(key, items) {
  if (!items?.length) return;
  const kept = items.slice(0, KEPT);
  memory.set(key, kept);
  try { void writeKv(kvKey(key), JSON.parse(JSON.stringify(kept))); } catch { /* عمل لا يُحفظ: تبقى نسخة الذاكرة */ }
}

/**
 * صفحة واحدة في `list` ({ items }). `paint` مع كل ما ينضم. يعود حين ترد المصادر كلها أو تنتهي المهلة بعد أول البطاقات،
 * ويرمي حين لا يرد مصدر واحد. `current` كاذبة: غادر المستخدم القائمة، فلا يُكتب فيها شيء.
 */
export function loadListingPage(list, spec, { live, merge, paint, current = () => true, patience = PATIENCE_MS, key = null }) {
  return new Promise((resolve, reject) => {
    let done = false, timer = null;
    const end = (hasNextPage) => { if (done) return; done = true; clearTimeout(timer); resolve({ page: spec.page, hasNextPage }); };
    const add = (part) => {
      if (!current() || !part?.items?.length) return;
      const first = !list.items.length;
      list.items = merge([...list.items, ...part.items]);
      paint({ first });
      if (!done) timer ??= setTimeout(end, patience, true);
    };
    live(spec, add, { shouldContinue: current }).then((r) => {
      if (!r.items?.length && !r.okSources && r.failedSources) return done ? undefined : reject(new Error('لم يرد أي مصدر'));
      add(r);
      if (key && spec.page === 1 && current()) keepListing(key, r.items);
      return end(Boolean(r.hasNextPage));
    }).catch((error) => { if (!done) { done = true; clearTimeout(timer); reject(error); } });
  });
}
