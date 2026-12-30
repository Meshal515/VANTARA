/**
 * الإشعارات داخل التطبيق — وداخله فقط.
 *
 * لا Firebase ولا FCM ولا إذن إشعارات من نظام التشغيل ولا تنبيه والجوال مغلق.
 * الإشعار يُنشأ في D1 عند حدوثه، ويصل الجهاز عبر سجل الفروقات نفسه، ويظهر
 * كتنبيه جانبي صغير إن كان VANTARA مفتوحًا.
 *
 * الفاعل لا يُشعر نفسه: توصية «للجميع» تذهب لكل الحسابات إلا صاحبها، وتفاعل على تعليقك منك أنت ليس خبرًا.
 *
 * حالة الإشعار وقرار المنبثق على الجهاز: `apps/web/lib/notifications.js`.
 */

/**
 * الأنواع القابلة للتحكم.
 *
 * قائمة مغلقة بقصد: نوع لا يعرفه العميل لا يستطيع المستخدم إطفاءه، فيصبح
 * إشعارًا لا مهرب منه.
 */
export const NOTIFICATION_KINDS = [
  'RECOMMENDATION',
  'FRAME',
  'COMMENT_REPLY',
  'REACTION',
  'FRIEND_ACTIVITY',
  'SYSTEM',
  'MESSAGE',
  'NEW_UNIT',
  'TOGETHER',
] as const;

/**
 * مستلمو إشعار واحد.
 *
 * `to` فارغ يعني «للجميع». كان الـWorker يُنشئ إشعارًا للمستلم المحدد فقط،
 * فتوصية للجميع لا تُشعر أحدًا: تظهر في سجل التوصيات ولا يعرف بها أحد.
 *
 * المعرّفات مرتبة ومنزوعة التكرار كي يكون `op_id` المشتق لكل مستلم ثابتًا بين
 * المحاولات — وإلا أنتجت إعادة الإرسال إشعارًا ثانيًا لنفس الحدث.
 */
export function notificationTargets(input: {
  accounts: readonly string[];
  actorId: string;
  to?: string | null;
}): string[] {
  const actor = input.actorId;
  if (input.to) {
    return input.to === actor || !input.accounts.includes(input.to) ? [] : [input.to];
  }
  return [...new Set(input.accounts)].filter((id) => id !== actor).sort();
}

/** معرّف الإشعار المشتق من العملية ومستلمها: ثابت، فإعادة التسليم لا تُكرّر. */
export function notificationId(opId: string, userId: string): string {
  return `${opId}:${userId}`;
}
