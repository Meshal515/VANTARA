/**
 * تفاصيل أنمي يعرفه هذا الجهاز: تحضر من القرص لحظة فتحه، والجديد يلحقها.
 *
 * كانت في الذاكرة وحدها، فأول فتح لكل عمل بعد كل إقلاع يدخل هيكلًا وينتظر AniList، ثم يتوقف ليُملأ حين تنتهي حركة دخوله
 * (المالك من جواله، 1 يناير 2027: «يدخل ثم يوقف ثم يدخل»، والسينما والمانجا سلستان).
 *
 *   ahead(id)   من نزول الإصبع: القرص والشبكة معًا.
 *   ask(id)     ما تُبنى به الصفحة: المحفوظ إن وُجد، وإلا الشبكة.
 *   fresh(id)   رد الشبكة وحده، أو null إن لم يصل. لمن بنى بالمحفوظ ويريد أن يعرف هل تغيّر شيء.
 */
import { createStore } from '../../lib/idb-store.js';

const DAY = 86_400_000, SESSION = 60;
const SPACE = { detail: { ttlMs: 30 * DAY, maxBytes: 24 * 1024 * 1024 } };

/** @param {{ fetchDetail: (id: number) => Promise<object | null>, store?: object }} o */
export function createKnownDetails({ fetchDetail, store = createStore({ name: 'vantara-anime-works', spaces: SPACE }) }) {
  const latest = new Map(), asking = new Map();
  const note = (id, data) => { latest.delete(id); latest.set(id, data); if (latest.size > SESSION) latest.delete(latest.keys().next().value); };
  /** طلب واحد للعمل مهما سأل عنه: اللمسة، والفتح، ومن ينتظر الجديد. */
  function network(id) {
    if (!asking.has(id)) {
      let sent; try { sent = Promise.resolve(fetchDetail(id)); } catch (error) { sent = Promise.reject(error); }
      const job = sent.then((data) => { if (data) { note(id, data); void store.set('detail', id, data); } return data; });
      asking.set(id, job);
      const drop = () => asking.delete(id);
      job.then(drop, drop);
    }
    return asking.get(id);
  }
  const kept = async (id) => latest.get(id) ?? (await store.get('detail', id).catch(() => null))?.value ?? null;
  return {
    ahead(id) { void network(id).catch(() => {}); void kept(id).then((data) => { if (data && !latest.has(id)) note(id, data); }); },
    async ask(id) {
      const job = network(id), hit = await kept(id);
      if (!hit) return job;
      job.catch(() => {});
      return hit;
    },
    fresh: (id) => network(id).catch(() => null),
  };
}
