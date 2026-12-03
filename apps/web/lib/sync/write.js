// Extracted from sync.js (createSync) by tools/agent/module-split.mjs factory.
// Closure inputs: stable = destructured once; live = read through ctx getters so reassignments stay visible.

export function createSyncWrite(ctx) {
  const { push } = ctx;
  // live: disposed, pushTimer

  /**
   * يجمّع الكتابات المتلاحقة في إرسال واحد.
   *
   * التمرير يولّد عمليات تقدم كثيرة متتالية. الإرسال عند كل واحدة كان يُفرغ
   * الطابور عملية بعملية فلا يجد الضغط شيئًا يضغطه: ثلاثة طلبات مكان طلب،
   * وثلاث كتابات عند الخادم مكان أعلاها.
   */
  const ENQUEUE_DEBOUNCE_MS = 400;

  // A reader session can enqueue several SQL-heavy operations per chapter.
  // Sending 100 logical ops at once expands to hundreds of D1 statements; one
  // oversized/data-specific failure then blocks every later history/stat write.
  // Keep normal writes bounded, and peel one op on a retryable batch failure so
  // good writes can keep draining without losing the durable queue.
  const MAX_PUSH_BATCH = 12;

  function schedulePush() {
    if (ctx.pushTimer !== null || ctx.disposed) return;
    ctx.pushTimer = setTimeout(() => {
      ctx.pushTimer = null;
      void push();
    }, ENQUEUE_DEBOUNCE_MS);
  }

  return { MAX_PUSH_BATCH, schedulePush };
}
