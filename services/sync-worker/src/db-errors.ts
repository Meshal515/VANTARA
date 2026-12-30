/**
 * عطل القاعدة ليس جوابًا. نفاد حصة D1 اليومية أو قاعدة مشغولة يرمي كل استعلام: الرد 503 برمز ثابت، لا «غير معتمد» ولا
 * «غير موجود» ولا قائمة فارغة، فيبقى العميل داخلًا ويعيد المحاولة وحده.
 */
const text = (error: unknown) => String((error as { message?: unknown } | null)?.message ?? error);
const MISSING = /no such (?:table|column)/i;

/** `.catch(ifMissing)`: جدول لم تصله هجرته بعد = null (خادم أقدم)، وأي عطل غيره يُرمى. */
export function ifMissing(error: unknown): null {
  if (MISSING.test(text(error))) return null;
  throw error;
}

function databaseUnavailable(error: unknown): boolean {
  const message = text(error);
  return /D1_|daily|limit exceeded|overloaded|too many requests|connection lost|SQLITE_BUSY|database is locked/i.test(message)
    && !MISSING.test(message) && !/constraint|syntax error/i.test(message);
}

/** رد العطل المؤقت مع وقت المحاولة التالية (نفاد الحصة: منتصف الليل UTC)، أو null لخطأ من نوع آخر. */
export function unavailableResponse(error: unknown, now: number, headers: Record<string, string>): Response | null {
  if (!databaseUnavailable(error)) return null;
  const quota = /daily|limit exceeded/i.test(text(error));
  const retryAt = quota ? (Math.floor(now / 86_400_000) + 1) * 86_400_000 : now + 5_000;
  return new Response(JSON.stringify({ error: 'server_unavailable', reason: quota ? 'quota' : 'busy', retryAt }), {
    status: 503,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'retry-after': String(Math.ceil((retryAt - now) / 1000)), ...headers },
  });
}
