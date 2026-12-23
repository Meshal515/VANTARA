/** Native time is journaled independently of the WebView, then handed off durably. */
const plugin = () => {
  try {
    return globalThis.Capacitor?.Plugins?.FollowTime ?? null;
  } catch {
    return null;
  }
};
export const nativeFollowTime = () => Boolean(plugin());
let readerChain = Promise.resolve();
export function setReaderTime(owner, active) {
  const native = plugin();
  if (!native?.reader) return Promise.resolve();
  readerChain = readerChain.catch(() => {}).then(() => native.reader({ ...owner, active }));
  return readerChain;
}


/**
 * Register the optional native foreground listener without ever making it a
 * render dependency. Capacitor normally returns a Promise handle, but in-place
 * updates can briefly expose a stale/direct bridge shape. Both are accepted.
 */
export function listenFollowForeground(callback) {
  const native = plugin();
  if (!native?.addListener || typeof callback !== 'function') return () => {};

  let closed = false;
  let listener = null;
  try {
    const registration = native.addListener('foreground', callback);
    if (registration?.then) {
      Promise.resolve(registration).then(
        (handle) => {
          if (closed) {
            try { void handle?.remove?.(); } catch {}
          } else {
            listener = handle ?? null;
          }
        },
        () => {},
      );
    } else if (registration?.remove) {
      listener = registration;
    }
  } catch {
    // Optional accounting/lifecycle integration must never abort rendering.
  }

  return () => {
    closed = true;
    try { void listener?.remove?.(); } catch {}
  };
}

const flights = new WeakMap();
const owed = new WeakMap();

/** سقف الخادم للعملية الواحدة (MAX_USAGE_OP_MS): ما فوقه يُقصّ هناك فيضيع. */
const MAX_OP_MS = 15 * 60_000;
/**
 * الدفتر الأصلي يقطع الوقت دقيقة دقيقة. دقائق العمل نفسه في اليوم نفسه تُجمع حتى ربع ساعة: حلقة 45 دقيقة كانت 90 عملية
 * على الخادم (كل واحدة عدة صفوف كتابة في D1)، وصارت 6. معرّف العملية من أول دقيقة فيها، فالإعادة لا تُحسب مرتين.
 */
export function mergeCredits(items) {
  const out = [], open = new Map();
  for (const item of items) {
    const key = JSON.stringify([item.owner.section, item.owner.seriesRef, item.day]);
    const last = open.get(key);
    if (last && last.activeMs + item.activeMs <= MAX_OP_MS) { last.activeMs += item.activeMs; continue; }
    const next = { id: item.id, owner: item.owner, day: item.day, activeMs: item.activeMs };
    open.set(key, next); out.push(next);
  }
  return out;
}

export function flushFollowTime(sync) {
  const native = plugin();
  if (!native?.pending || !native?.acknowledge || !sync?.user?.userId) return Promise.resolve();
  if (flights.has(sync)) return flights.get(sync);
  const userId = sync.user.userId;
  const job = (async () => {
    // إقرار انقطع بعد حفظ عملياته: يُعاد وحده أولًا. تجميع جديد يضم دقائق أُرسلت كان سيحسبها مرتين
    const unacked = owed.get(sync);
    if (unacked) {
      await native.acknowledge(unacked);
      owed.delete(sync);
    }
    for (let batch = 0; batch < 20; batch++) {
      const { items = [] } = await native.pending({ userId });
      if (!items.length || sync.user?.userId !== userId) break;
      const mine = items.filter((item) => item.owner?.userId === userId && item.id && item.activeMs > 0);
      if (!mine.length) break;
      for (const { id, owner, day, activeMs } of mergeCredits(mine)) {
        sync.enqueue('usage.work', {
          section: owner.section, seriesRef: owner.seriesRef, seriesTitle: owner.title,
          coverUrl: owner.coverUrl, activeMs,
        }, { opId: `${id}:work`, requireDurable: true });
        // وقت المشاهدة اليومي للقسم: كان للأنمي وحده، فمسلسلات وأفلام «السينما» من مشغّل الجوال لا تُضاف لوقت
        // مشاهدتك أبدًا (حلقة 40-60 دقيقة تُحسب للعمل ولا تُحسب لك). المشغّل الأصلي يقيسها بالدقيقة الفعلية.
        if (owner.section === 'anime' || owner.section === 'cinema') sync.enqueue('usage.watch', {
          section: owner.section, day, activeMs,
        }, { opId: `${id}:watch`, requireDurable: true });
      }
      const ack = { userId, ids: mine.map((item) => item.id) };
      owed.set(sync, ack);
      await native.acknowledge(ack);
      owed.delete(sync);
      if (items.length < 100) break;
    }
  })().finally(() => flights.delete(sync));
  flights.set(sync, job);
  return job;
}

export const FLUSH_EVERY_MS = 10 * 60_000;
/** One collector per mounted shell. A failed handoff remains in native storage. */
export function collectFollowTime(sync) {
  const native = plugin();
  if (!native) return () => {};

  const visible = () => typeof document === 'undefined' || document.visibilityState !== 'hidden';
  const flush = () => {
    if (visible()) void flushFollowTime(sync).catch(() => {});
  };
  const onForeground = (e) => { if (e?.active) flush(); };

  let timer = null;
  const stopForeground = listenFollowForeground(onForeground);

  try {
    // الدفتر الأصلي يحفظ الوقت كل 5 ثوانٍ، فالإرسال لا يستعجل؛ وصفحات الوقت وإغلاق القارئ والمشغّل تُفرّغ بنفسها
    timer = setInterval(flush, FLUSH_EVERY_MS);
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', flush);
    flush();
  } catch {
    // Accounting must degrade to a no-op, never block the application shell.
  }

  return () => {
    if (timer != null) clearInterval(timer);
    if (typeof document !== 'undefined') {
      try { document.removeEventListener('visibilitychange', flush); } catch {}
    }
    try { stopForeground(); } catch {}
  };
}
