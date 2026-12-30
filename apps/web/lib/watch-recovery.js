/**
 * مواضع مشاهدة فاتت الواجهة: محرك رسم الـWebView قد يموت والمشغّل الأصلي فوقه، فتقوم الواجهة ولا تعرف ما كان يُشغَّل
 * (`state.playing` فارغ) ويضيع موضع التوقف. أندرويد يحفظ آخر موضع لكل حلقة على القرص (WatchJournal.kt) حتى تقرّه الواجهة.
 *
 * القاعدة: ما عند الواجهة أحدث أو مساوٍ ⇒ إقرار فقط. وإلا يُحفظ بمسار المشاهدة العادي **بوقت قياسه الأصلي** (لا «الآن»:
 * موضع قديم كان سيغلب موضعًا أحدث من جهاز آخر)، ثم يُقرّ بعد أن يُقرأ محفوظًا. ما تعذّر حفظه يبقى عند أندرويد للمرة القادمة.
 * لا طلب شبكة هنا، وجسر أقدم بلا الدالتين لا يفعل شيئًا.
 */
import { listenFollowForeground } from './follow-time.js';
import { MIN_SESSION_MS, createPositionSync } from './watch-position.js';

/** الحدث الحي يصل بعد كتابة القرص بلحظة: فرق أقل من هذا هو القياس نفسه. */
const SAME_MS = 3_000;

const bridge = () => {
  try {
    const native = globalThis.Capacitor?.Plugins?.FollowTime;
    return typeof native?.watched === 'function' && typeof native?.watchedDone === 'function' ? native : null;
  } catch { return null; }
};

/** الرفع للحساب بقاعدة الجلسة نفسها: 30 ثانية شوهدت فعلًا وتقدّمت، فلا يمحو فتحٌ وإغلاق موضعًا أحدث على جهاز آخر. */
function upload(sync, target, item, before, at) {
  const covered = (Number(item.watchedRatio) || 0) * item.duration;
  const moved = Math.abs(item.position - (Number(before?.position) || 0));
  if (Math.min(covered, moved) < MIN_SESSION_MS) return;
  const positions = createPositionSync(sync, { now: () => at });
  for (let ms = 0; ms < MIN_SESSION_MS; ms += 15_000) positions.played(target.positionKey, 15_000);
  positions.record(target.seriesRef, target.positionKey, item.position, item.duration, { final: true });
}

const flights = new WeakMap();
/**
 * @param {object} sync مزامنة الحساب الحالي
 * @param {Record<string, { locate: (item: object, userId: string) => object|null, saved: (target: object) => object|null,
 *   save: (target: object, item: object, at: number, before: object|null) => void }>} sections قسم لكل `item.section`:
 *   أين يُحفظ (`locate`)، وما المحفوظ الآن (`saved`)، والحفظ بمساره العادي (`save`)
 * @returns {Promise<number>} كم موضعًا استُرجع
 */
export function recoverWatched(sync, sections) {
  const native = bridge();
  const userId = sync?.user?.userId;
  if (!native || !userId) return Promise.resolve(0);
  if (flights.has(sync)) return flights.get(sync);
  const job = (async () => {
    const { items = [] } = (await native.watched({ userId })) ?? {};
    const done = [];
    let recovered = 0;
    for (const item of [...items].sort((a, b) => a.at - b.at)) {
      if (sync.user?.userId !== userId) break; // تبدّل الحساب أثناء القراءة: ما بقي لصاحبه
      try {
        const target = sections[item.section]?.locate(item, userId);
        if (!target || !(item.duration > 0) || !(item.position >= 0)) continue;
        const at = Math.min(item.at, Date.now());
        const before = sections[item.section].saved(target);
        if (!(Number(before?.at) >= at - SAME_MS)) {
          sections[item.section].save(target, item, at, before);
          if (!(Number(sections[item.section].saved(target)?.at) >= at)) continue; // لم يُحفظ (تخزين ممتلئ)
          upload(sync, target, item, before, at);
          recovered += 1;
        }
        done.push(item.id);
      } catch (error) {
        console.warn('[watch-recovery] موضع لم يُسترجع بعد', error?.message ?? error);
      }
    }
    if (done.length) await native.watchedDone({ userId, ids: done });
    return recovered;
  })().finally(() => flights.delete(sync));
  flights.set(sync, job);
  return job;
}

/** عند الإقلاع، والرجوع للتطبيق، وتغيّر الجلسة. تبديل الحساب يركّب قشرة جديدة فيبدأ من جديد. يعيد دالة إيقاف. */
export function collectWatched(sync, sections) {
  if (!bridge()) return () => {};
  let closed = false;
  const run = () => { if (!closed && globalThis.document?.visibilityState !== 'hidden') void recoverWatched(sync, sections).catch(() => { /* يبقى على القرص، ويُعاد عند الرجوع القادم */ }); };
  const stopForeground = listenFollowForeground((e) => { if (e?.active) run(); });
  const stopSession = sync.onChange?.((tables) => { if (tables?.includes?.('session')) run(); });
  globalThis.document?.addEventListener?.('visibilitychange', run);
  void Promise.resolve(sync.ready).catch(() => {}).then(run);
  return () => {
    closed = true;
    stopForeground();
    stopSession?.();
    globalThis.document?.removeEventListener?.('visibilitychange', run);
  };
}
