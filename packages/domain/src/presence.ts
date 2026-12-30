/**
 * قواعد الحضور: الحالة المعروضة وما يراه الآخرون.
 */

/** الفاصل المتوقع بين النبضات. العميل يرسل كل 25 ثانية. */
export const HEARTBEAT_INTERVAL_MS = 25_000;

/**
 * أقصى ما تُحتسبه نبضة واحدة. لو نامت الشاشة أو نام الجهاز ثم عادت نبضة بعد
 * ساعة، نحتسب هذا السقف لا الساعة كلها.
 */
export const MAX_BEAT_CREDIT_MS = HEARTBEAT_INTERVAL_MS * 2;

/** نبضتان فائتتان = خامل، وثلاث إلى أربع نبضات = غير متصل؛ لا يبقى
 * من أغلق التطبيق «متصلًا» لخمس دقائق، وتبقى مهلة لشبكة الهاتف المتقطعة. */
export const IDLE_AFTER_MS = 60_000;
export const OFFLINE_AFTER_MS = 90_000;

export type PresenceStatus = 'READING' | 'ONLINE' | 'IDLE' | 'OFFLINE';

/** الحالة المعروضة، مشتقة من آخر نبضة. */
export function statusFor(
  lastBeatAgoMs: number,
  options: { reading: boolean } = { reading: false },
): PresenceStatus {
  if (lastBeatAgoMs >= OFFLINE_AFTER_MS) return 'OFFLINE';
  if (lastBeatAgoMs >= IDLE_AFTER_MS) return 'IDLE';
  return options.reading ? 'READING' : 'ONLINE';
}

export interface VisiblePresence {
  userId: string;
  username: string;
  status: PresenceStatus;
  seriesTitle?: string;
  chapterLabel?: string;
  progress?: number;
}

/**
 * ما يراه الآخرون.
 *
 * الإخفاء لا يخفي وجودك، يخفي ما تقرأه: تبقى ONLINE بلا عمل ولا فصل. وهذا يسدّ
 * التسريب الذي يخلقه خيار محتوى البالغين لو بُثّ العمل للجميع.
 */
export function redactForViewers(
  presence: VisiblePresence,
  opts: { incognito: boolean },
): VisiblePresence {
  if (!opts.incognito) return presence;
  return {
    userId: presence.userId,
    username: presence.username,
    status: presence.status === 'READING' ? 'ONLINE' : presence.status,
  };
}
