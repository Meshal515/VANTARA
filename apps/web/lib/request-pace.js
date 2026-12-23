/**
 * إيقاع الطلبات الدورية: كم مرة نسأل الخادم ومتى. الحساب هنا وحده (بلا DOM) حتى يُختبر.
 * كل طلب يقرأ من D1، فما لا يغيّر شيئًا أمام المستخدم لا يُسأل.
 */
export const HOT_PULSE_MS = 4_000;
export const PULSE_MS = 15_000;
export const IDLE_PULSE_MS = 60_000;
export const HOT_IDLE_PULSE_MS = 30_000;
export const IDLE_AFTER_MS = 2 * 60_000;
export const HOT_IDLE_AFTER_MS = 5 * 60_000;

/** `hot`: داخل المجلس أو غرفة المشاهدة. `idleMs`: منذ آخر لمسة أو مفتاح. */
export function pulseInterval({ hot, idleMs }) {
  if (hot) return idleMs >= HOT_IDLE_AFTER_MS ? HOT_IDLE_PULSE_MS : HOT_PULSE_MS;
  return idleMs >= IDLE_AFTER_MS ? IDLE_PULSE_MS : PULSE_MS;
}

export const BEAT_MS = 25_000;
export const IDLE_BEAT_MS = 60_000;

/** نبضة الحضور (كتابة في D1): جوال مفتوح بلا لمس يكفيه كل دقيقة، ويبقى تحت مهلة «غير متصل» (90 ث). */
export function beatInterval({ idleMs, reading = false }) {
  return !reading && idleMs >= IDLE_AFTER_MS ? IDLE_BEAT_MS : BEAT_MS;
}

/**
 * ذاكرة قصيرة لنداء يطلبه أكثر من شاشة: الطلبات المتزامنة تشترك في ردّ واحد، وما عمره أقل من `ttlMs` يُعاد كما هو.
 * `key` يتغير بتغير الحساب فلا يُقرأ رد حساب لآخر، والفشل لا يُحفظ.
 */
export function createShortCache({ ttlMs, now = () => Date.now() }) {
  let entry = null;
  return function read(key, load) {
    if (entry && entry.key === key && (entry.pending || now() - entry.at < ttlMs)) return entry.promise;
    const mine = { key, at: now(), pending: true, promise: null };
    entry = mine;
    mine.promise = Promise.resolve().then(load).then(
      (value) => { mine.pending = false; mine.at = now(); return value; },
      (error) => { if (entry === mine) entry = null; throw error; },
    );
    return mine.promise;
  };
}
