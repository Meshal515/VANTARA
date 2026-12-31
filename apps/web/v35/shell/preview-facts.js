/**
 * ما يُقال عن عمل في ورقته قبل فتحه: سطره (نوعه وحاله وعدد فصوله) ونبذته. يُحفظ على الجهاز، فالورقة تمتلئ من أول إطار لا
 * بعد ثانية من سطور فارغة. وما يظهر من بطاقات في المحادثة يُجهَّز قبل الضغط.
 *
 *   peek    من الذاكرة، في الإطار نفسه
 *   follow  يرسم المعروف، ثم الجديد إن تغيّر شيء
 *   warm    يجهّز بهدوء: من القرص لكل عمل، ومن الشبكة للأنمي والسينما (سؤال صغير). المانجا تسأل مصادرها كلها، فتنتظر الإصبع
 */
import { createStore } from '../../lib/idb-store.js';

const DAY = 86_400_000;
const IN_MEMORY = 60;
const WAITING = 4;

/** @param {{ load: (work: object) => Promise<{ line: string[], text: string } | null>, store?: object }} o */
export function createPreviewFacts({ load, store = createStore({ name: 'vantara-preview', spaces: { facts: { ttlMs: DAY, maxBytes: 4 * 1024 * 1024 } } }) }) {
  const memory = new Map(); // معرّف ← { facts, stale }
  const asked = new Map();
  const idOf = (work) => String(work?.id ?? '');
  const put = (id, facts, stale = false) => { memory.delete(id); memory.set(id, { facts, stale }); if (memory.size > IN_MEMORY) memory.delete(memory.keys().next().value); };

  async function recall(id) {
    if (!memory.has(id)) { const kept = await store.get('facts', id); if (kept?.value && !memory.has(id)) put(id, kept.value, kept.stale); }
    return memory.get(id) ?? null;
  }
  /** طلب واحد لكل عمل في اللحظة نفسها، من الورقة ومن التجهيز. */
  function ask(work) {
    const id = idOf(work);
    if (!asked.has(id)) {
      asked.set(id, Promise.resolve().then(() => load(work)).then((facts) => {
        if (facts) { put(id, facts); void store.set('facts', id, facts); }
        return facts;
      }).finally(() => asked.delete(id)));
    }
    return asked.get(id);
  }

  let line = Promise.resolve();
  let waiting = 0;
  return {
    peek: (work) => memory.get(idOf(work))?.facts ?? null,
    async follow(work, paint) {
      const known = await recall(idOf(work));
      if (known) paint(known.facts);
      if (known && !known.stale) return;
      const fresh = await ask(work).catch((error) => { if (!known) throw error; return null; });
      if (fresh && JSON.stringify(fresh) !== JSON.stringify(known?.facts)) paint(fresh);
    },
    warm(work) {
      const id = idOf(work);
      if (!id || memory.has(id) || waiting >= WAITING) return;
      waiting += 1;
      line = line.then(async () => {
        const known = await recall(id);
        if ((!known || known.stale) && /^(anime|cinema):/.test(id)) await ask(work);
      }).catch(() => {}).then(() => { waiting -= 1; });
    },
    /** الإصبع على البطاقة: يبدأ السؤال قبل أن تُفتح ورقتها. */
    touch(work) { const id = idOf(work); void recall(id).then((known) => { if (!known || known.stale) return ask(work); }).catch(() => {}); },
  };
}
