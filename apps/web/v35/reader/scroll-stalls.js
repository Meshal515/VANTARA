// Extracted from reader.js (openSmartReader) by tools/agent/module-split.mjs factory.
// Closure inputs: stable = destructured once; live = read through $ctx getters so reassignments stay visible.

export function createReaderScrollStalls($ctx) {
  const { el, openSheet, sheetItem, toast } = $ctx;
  // live: stallRecorder

  async function openStalls() {
    if (!$ctx.stallRecorder) return;
    // الـAPK: ما طال على الخيط الرئيسي للتطبيق (MainThreadWatch)، بساعة هذه الصفحة
    let native = [];
    try {
      const { blocks = [] } = (await globalThis.Capacitor?.Plugins?.SystemUi?.mainThreadStalls?.()) ?? {};
      const at = performance.now();
      native = blocks.map((b) => ({ end: at - b.agoMs, start: at - b.agoMs - b.ms, ms: b.ms, what: b.what, stack: b.stack ?? [] }));
    } catch { /* المتصفح، أو Stable: لا رصد أصلي */ }
    const text = $ctx.stallRecorder.report(native);
    openSheet((body) => {
      body.append(el('h3', null, 'وقفات التمرير'));
      const pre = el('pre', 'rd-stalls-report', text);
      pre.dir = 'rtl';
      body.append(pre);
      body.append(sheetItem('copy', 'انسخ التقرير', () => {
        void navigator.clipboard?.writeText(text).then(() => toast('نُسخ التقرير'), () => toast('حدّد النص وانسخه'));
      }));
    });
  }

  return { openStalls };
}
