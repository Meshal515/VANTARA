/**
 * زمن القراءة حيث لا عدّاد أصلي (ويندوز). كل إرسال كتابات على الخادم (باقة Cloudflare المجانية محدودة)، والعملية
 * تراكمية لا تندمج في الطابور: فيُجمع لكل عمل خمس دقائق، ويُرسل الباقي عند الخروج أو ذهاب التطبيق للخلفية.
 *
 * ما لم يُرسل محفوظ على الجهاز بمعرّف عمليته: إغلاق قسري لا يضيّعه (يُرسل عند فتح القارئ التالي)، وإن انقطع بين
 * الإرسال والمحو أعيد بالمعرّف نفسه فلا يُحسب مرتين.
 */
const KEY = 'vantara.reader.owedTime.v1';
export const SEND_EVERY_MS = 5 * 60_000;
const MAX_PER_OP = 15 * 60_000;

export function createReadingTime({ sync, account, work, storage = globalThis.localStorage, newId = () => crypto.randomUUID() }) {
  const key = `${KEY}:${sync.serverId ?? ''}:${account ?? ''}`;
  const read = () => {
    try {
      const saved = JSON.parse(storage?.getItem(key) ?? '{}');
      return saved && typeof saved === 'object' && !Array.isArray(saved) ? saved : {};
    } catch { return {}; }
  };
  // الذاكرة هي المرجع أثناء القراءة: جهاز يرفض التخزين يبقى يحسب، ويفقد حماية الإغلاق القسري فقط
  const owed = read();
  const save = () => { try { storage?.setItem(key, JSON.stringify(owed)); } catch { /* التخزين ممتلئ */ } };

  function send(ref) {
    const entry = owed[ref];
    while (entry?.ms >= 1000) {
      const amount = Math.min(entry.ms, MAX_PER_OP);
      try {
        sync.enqueue('usage.work', { seriesRef: ref, seriesTitle: entry.title, coverUrl: entry.cover ?? null, section: 'manga', activeMs: amount }, { opId: entry.id, requireDurable: true });
      } catch {
        // الطابور لم يحفظها: تبقى بمعرّفها للمحاولة التالية
        return;
      }
      entry.ms -= amount;
      entry.id = newId();
      save();
    }
    if (entry && entry.ms < 1000) { delete owed[ref]; save(); }
  }

  return {
    /** ما بقي من جلسة أُغلقت قسرًا. */
    recover() { for (const ref of Object.keys(owed)) send(ref); },
    add(ms) {
      if (!(ms > 0)) return;
      const { ref, title, cover } = work();
      const entry = (owed[ref] ??= { id: newId(), ms: 0 });
      Object.assign(entry, { ms: entry.ms + ms, title, cover });
      save();
      if (entry.ms >= SEND_EVERY_MS) send(ref);
    },
    /** مغادرة القارئ أو إخفاء التطبيق. */
    leave() { send(work().ref); },
  };
}
