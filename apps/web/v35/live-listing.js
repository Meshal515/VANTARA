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

const editionIds = (w) => (w?._work?.editions ?? []).map((e) => `${e.sourceId}|${e.manga?.url ?? ''}`);
const marks = (w) => [String(w.id), ...editionIds(w), ...(w._work?.keys ?? []).map((k) => `ext:${k}`)];
/**
 * `next` ينضم إلى `shown`: عمل ظاهر كسب نسخة يُدمج وحده في مكانه، وعمل كما هو يبقى كائنه نفسه (فلا تُمس بطاقته)، والجديد في الآخر. كان كل
 * مصدر يرد يدمج القائمة كلها بنفسها من جديد: ألف عمل على خيط الواجهة لأجل عشرين.
 */
export function joinWorks(shown, next, merge) {
  const groups = new Map(), order = [];
  const place = (w, fresh) => {
    const ids = marks(w), hits = [...new Set(ids.map((id) => groups.get(id)).filter(Boolean))];
    let group = hits[0];
    if (!group) order.push(group = { shown: [], fresh: [] });
    // بطاقتان ظاهرتان تبيّن أنهما عمل واحد: في موضع أسبقهما
    for (const other of hits.slice(1)) { group.shown.push(...other.shown); group.fresh.push(...other.fresh); other.gone = true; for (const [id, g] of groups) if (g === other) groups.set(id, group); }
    (fresh ? group.fresh : group.shown).push(w);
    for (const id of ids) groups.set(id, group);
  };
  for (const w of shown) place(w, false);
  for (const w of next) place(w, true);
  return order.filter((g) => !g.gone).flatMap(({ shown: was, fresh }) => {
    if (was.length === 1) { const have = new Set(editionIds(was[0])); if (fresh.every((w) => editionIds(w).every((id) => have.has(id)))) return was; }
    return was.length + fresh.length === 1 ? fresh : merge([...was, ...fresh]);
  });
}

/**
 * صفحة واحدة في `list` ({ items }). `paint` مع كل ما ينضم. يعود حين ترد المصادر كلها أو تنتهي المهلة بعد أول البطاقات،
 * ويرمي حين لا يرد مصدر واحد. `current` كاذبة: غادر المستخدم القائمة، فلا يُكتب فيها شيء.
 */
export function loadListingPage(list, spec, { live, merge, paint, current = () => true, patience = PATIENCE_MS, key = null, resting = null }) {
  return new Promise((resolve, reject) => {
    let done = false, timer = null;
    const end = (hasNextPage) => { if (done) return; done = true; clearTimeout(timer); resolve({ page: spec.page, hasNextPage }); };
    const add = (part, whole = false) => {
      if (!current() || !part?.items?.length) return;
      const first = !list.items.length;
      // ما ينضم وحده يُحسب مع كل مصدر، والقائمة كلها مرة حين ترد كلها
      list.items = first || whole ? merge([...list.items, ...part.items]) : joinWorks(list.items, part.items, merge);
      paint({ first });
      if (!done) timer ??= setTimeout(end, patience, true);
    };
    live(spec, add, { shouldContinue: current, resting }).then((r) => {
      if (!r.items?.length && !r.okSources && r.failedSources) return done ? undefined : reject(new Error('لم يرد أي مصدر'));
      add(r, true);
      if (key && spec.page === 1 && current()) keepListing(key, r.items);
      return end(Boolean(r.hasNextPage));
    }).catch((error) => { if (!done) { done = true; clearTimeout(timer); reject(error); } });
  });
}
