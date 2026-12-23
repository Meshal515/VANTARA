/**
 * وقت الاستخدام: يُجمع هنا ويُرسل عملية واحدة كل عشر دقائق وعند مغادرة التطبيق.
 *
 * كان يُرسل كل دقيقتين. كل عملية 18 صف كتابة في D1 (المجاني 100 ألف يوميًا)، وترفع رقم المزامنة فيسحب كل جهاز مفتوح
 * عند الأصدقاء 38 جدولًا من أجل وقت لا يخصه (tools/cloudflare-meter.mjs). ما لم يُرسل بعد يُحفظ على الجهاز كل دقيقة، فإغلاق
 * التطبيق قسرًا لا يضيّعه.
 */
/** أقل من سقف الخادم للعملية الواحدة (MAX_USAGE_OP_MS = 15 دقيقة): ما فوقه يُقصّ هناك. */
export const USAGE_FLUSH_MS = 10 * 60_000;
const SAVE_EVERY_MS = 60_000;
const KEY = 'vantara.usage.pending.v1';

/** `scope()`: خادم وحساب الآن، أو null بلا دخول. وقت حساب لا يُحسب لغيره. */
export function createUsageMeter({ enqueue, scope, storage = globalThis.localStorage, now = Date.now }) {
  let owner = null, day = null, ms = 0, savedMs = 0, since = 0;
  const today = () => new Date(now()).toISOString().slice(0, 10);
  const slot = (who) => `${KEY}:${who}`;
  const drop = (who) => { try { storage?.removeItem(slot(who)); } catch { /* */ } };
  const save = () => {
    if (!owner || ms === savedMs) return;
    try { storage?.setItem(slot(owner), JSON.stringify({ day, ms })); savedMs = ms; } catch { /* يبقى في الذاكرة */ }
  };
  function begin(who) {
    owner = who; day = today(); ms = 0; savedMs = 0; since = now();
    if (!who) return;
    try {
      const left = JSON.parse(storage?.getItem(slot(who)) ?? 'null');
      if (left && /^\d{4}-\d\d-\d\d$/.test(left.day) && Number.isFinite(left.ms) && left.ms > 0) { day = left.day; ms = savedMs = left.ms; }
    } catch { /* محفوظ تالف */ }
  }
  function flush() {
    if (!owner || ms < 1000 || scope() !== owner) return;
    enqueue({ activeMs: Math.floor(ms), day });
    ms = savedMs = 0; since = now();
    drop(owner);
  }
  return {
    add(delta) {
      const who = scope();
      if (who !== owner) { save(); begin(who); }
      if (!who || !(delta > 0)) return;
      // يوم جديد: وقت أمس يُسجَّل لأمس
      if (day !== today()) { flush(); day = today(); }
      ms += delta;
      if (ms >= USAGE_FLUSH_MS || now() - since >= USAGE_FLUSH_MS) flush();
      else if (ms - savedMs >= SAVE_EVERY_MS) save();
    },
    flush,
  };
}
