/**
 * دفتر زمن القراءة والمشاهدة حيث لا عدّاد أصلي (ويندوز). كل إرسال كتابات على الخادم (باقة Cloudflare المجانية
 * محدودة)، والعملية تراكمية لا تندمج في الطابور: فتُجمع خمس دقائق لكل سطر، ويُرسل الباقي عند المغادرة.
 *
 * ما لم يُرسل محفوظ على الجهاز بمعرّف عمليته: إغلاق قسري لا يضيّعه (يُرسل في الجلسة التالية)، وإن انقطع بين
 * الإرسال والمحو أعيد بالمعرّف نفسه فلا يُحسب مرتين.
 */
const KEY = 'vantara.usage.owed.v1';
export const SEND_EVERY_MS = 5 * 60_000;
const MAX_PER_OP = 15 * 60_000;

/** `scope`: لكل شاشة دفترها، فلا تمحو شاشة ما حفظته أخرى مفتوحة معها. */
export function createUsageLedger({ sync, account, scope, storage = globalThis.localStorage, newId = () => crypto.randomUUID() }) {
  const key = `${KEY}:${scope}:${sync.serverId ?? ''}:${account ?? ''}`;
  const read = () => {
    try {
      const saved = JSON.parse(storage?.getItem(key) ?? '{}');
      return saved && typeof saved === 'object' && !Array.isArray(saved) ? saved : {};
    } catch { return {}; }
  };
  // الذاكرة هي المرجع أثناء الجلسة: جهاز يرفض التخزين يبقى يحسب، ويفقد حماية الإغلاق القسري فقط
  const owed = read();
  const save = () => { try { storage?.setItem(key, JSON.stringify(owed)); } catch { /* التخزين ممتلئ */ } };

  function send(line) {
    const entry = owed[line];
    while (entry?.ms >= 1000) {
      const amount = Math.min(Math.round(entry.ms), MAX_PER_OP);
      try {
        sync.enqueue(entry.op, { ...entry.payload, activeMs: amount }, { opId: entry.id, requireDurable: true });
      } catch {
        // الطابور لم يحفظها: تبقى بمعرّفها للمحاولة التالية
        return;
      }
      entry.ms -= amount;
      entry.id = newId();
      save();
    }
    if (entry) { delete owed[line]; save(); }
  }

  return {
    /** ما بقي من جلسة أُغلقت قسرًا. */
    recover() { for (const line of Object.keys(owed)) send(line); },
    /** `line`: ما يُجمع معًا (عمل، أو يوم وقسم). */
    add(line, op, payload, ms) {
      if (!(ms > 0)) return;
      const entry = (owed[line] ??= { id: newId(), ms: 0 });
      Object.assign(entry, { op, payload, ms: entry.ms + ms });
      save();
      if (entry.ms >= SEND_EVERY_MS) send(line);
    },
    /** أُغلق القارئ أو المشغّل، أو ذهب التطبيق للخلفية. */
    leave() { for (const line of Object.keys(owed)) send(line); },
  };
}

/**
 * دفتر الحساب الحالي على خادمه: تبديل الحساب والشاشة قائمة يفتح دفتره هو، وما بقي للأول محفوظ له حتى يعود، فلا
 * يُرسل باسم غيره.
 */
export function usageLedgerOf({ sync, account, scope }) {
  let ledger = null;
  let owner = null;
  const current = () => `${sync.serverId ?? ''}|${account() ?? ''}`;
  const open = () => {
    if (!ledger || owner !== current()) {
      owner = current();
      ledger = createUsageLedger({ sync, account: account(), scope });
      ledger.recover();
    }
    return ledger;
  };
  /** إغلاق بلا زمن جديد لا يفتح دفترًا، ولا يُرسل دفتر حساب بُدّل. */
  open.leave = () => { if (ledger && owner === current()) ledger.leave(); };
  return open;
}
