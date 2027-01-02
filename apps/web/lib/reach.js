/**
 * هل لهذا العمل مصدر عندك؟ قوائم AniList («توب 10»، «اكتشف»، «الأكثر قراءة») لا تعرف مصادرك، فكانت تعرض أعمالًا تُفتح على «لا فصول». يُسأل عن كل
 * عمل مرة في الخلفية، واحدًا بعد واحد، ويُحفظ الجواب. ما لم يُسأل عنه بعد يبقى ظاهرًا: لا يختفي شيء بلا دليل.
 */
const KEY = 'vantara.reach.v1', DAY = 86_400_000, KEEP = 1500;
const AGAIN = { yes: 30 * DAY, no: 5 * DAY };
let book = null, running = null, dropped = false;
const load = () => { if (!book) { try { book = new Map(Object.entries(JSON.parse(globalThis.localStorage?.getItem(KEY) ?? '{}') ?? {})); } catch { book = new Map(); } } return book; };
const save = () => { try { globalThis.localStorage?.setItem(KEY, JSON.stringify(Object.fromEntries([...load()].slice(-KEEP)))); } catch { /* للجلسة */ } };
const known = (ref, now = Date.now()) => { const e = load().get(String(ref)); return e && now - e.at < AGAIN[e.v] ? e.v : null; };
/** سُئلت مصادرك كلها عنه ولم تجده. */
export const unreachable = (ref) => known(ref) === 'no';
/** مصدر أُضيف أو أُزيل: «لا» لم تعد حكمًا. */
export function forgetMissing() { for (const [k, e] of load()) if (e.v === 'no') book.delete(k); save(); dropped = true; }
/**
 * @param works `[{ ref, work }]`، و`ask(work)` ⇐ `{ found, sure, editions }`، و`onFound(work, editions)` يحسم غلافه من مصدره مرة، و`rest()` ⇐ false حين ينشغل التطبيق.
 */
export function probe(works, { ask, rest = async () => true, onChange = () => {}, onFound = null }) {
  running ??= (async () => {
    let gone = 0;
    for (const { ref, work } of works) {
      const was = known(ref);
      if (!work || was === 'no' || (was === 'yes' && (!onFound || load().get(String(ref)).c))) continue;
      if (!(await rest())) break;
      dropped = false;
      const r = await ask(work).catch(() => null);
      if (!r || dropped || (!r.found && !r.sure)) continue; // أكثر المصادر لم يرد، أو تغيّرت وهو يُسأل: لا حكم
      if (r.found && onFound) await Promise.resolve(onFound(work, r.editions ?? [])).catch(() => {});
      load().set(String(ref), { v: r.found ? 'yes' : 'no', at: Date.now(), ...(r.found && onFound ? { c: 1 } : {}) });
      if (!r.found) gone += 1;
      save();
    }
    if (gone) onChange();
    return gone;
  })().finally(() => { running = null; });
  return running;
}
export const _resetReach = () => { book = null; running = null; };
