/**
 * مهلة لأي طلب شبكة: ينتهي بخطأ يفهمه المنادي، ولا يبقى معلقًا.
 *
 * `fetch` في WebView بلا مهلة: على شبكة جوال ضعيفة (الاتصال قائم ولا شيء يصل) ينتظر دقائق أو إلى الأبد، ومعه كل زر وشاشة تنتظره.
 * المهلة إلى أول الرد؛ ما بعدها (بث ترجمة، ملف كبير) يأخذ وقته. والخطأ من نوع خطأ الشبكة نفسه (TypeError)، فكل من يعالج
 * الانقطاع يعالجه بلا تغيير.
 */
export const timeoutError = () => Object.assign(new TypeError('network_timeout'), { code: 'network_timeout' });

/**
 * @template T
 * @param {(signal: AbortSignal) => Promise<T>} run @param {number} ms @param {AbortSignal|null} [signal] إلغاء المنادي، يبقى موصولًا بعد الرد
 * @returns {Promise<T>}
 */
export async function withDeadline(run, ms, signal = null) {
  if (signal?.aborted) throw signal.reason ?? new DOMException('Aborted', 'AbortError');
  const ctrl = new AbortController();
  let late = false;
  signal?.addEventListener('abort', () => ctrl.abort(signal.reason), { once: true });
  let timer;
  const over = new Promise((_, no) => { timer = setTimeout(() => { late = true; no(timeoutError()); ctrl.abort(); }, ms); });
  try {
    return await Promise.race([run(ctrl.signal), over]);
  } catch (error) {
    if (late && !signal?.aborted) throw timeoutError();
    throw error;
  } finally { clearTimeout(timer); }
}
