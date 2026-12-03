// Extracted from reader.js (openSmartReader) by tools/agent/module-split.mjs factory.
// Closure inputs: stable = destructured once; live = read through $ctx getters so reassignments stay visible.

export function createReaderTouch($ctx) {
  const { jumpTo, readerTogetherSection, setChrome, settings, toggleFramePage } = $ctx;

  const pointer = (e) => ({ id: e.pointerId, x: e.clientX, y: e.clientY, t: performance.now(), target: e.target });

  // ‹2› stateful statements in between stay in reader.js
  function onTap(e, frame) {
    if (readerTogetherSection().state.frameMode) {
      // الفريم من فصلٍ واحد: صفحات الفصل المجاور لا تُضاف إليه
      if (frame && Number(frame.dataset.seg) === readerTogetherSection().state.seg?.id) toggleFramePage(Number(frame.dataset.index));
      return;
    }
    if (settings.mode === 'paged') {
      // اتجاه عربي: يسار الشاشة للأمام، يمينها للخلف، والوسط للشريط
      const x = e.clientX / window.innerWidth;
      if (x < 0.3) return void jumpTo(Math.min(readerTogetherSection().state.current + 1, readerTogetherSection().state.slots.length - 1));
      if (x > 0.7) return void jumpTo(Math.max(readerTogetherSection().state.current - 1, 0));
    }
    // إظهار الشريط بلمسة في وسط الشاشة فقط؛ وإخفاؤه بأي لمسة
    if (!readerTogetherSection().state.chrome && settings.mode !== 'paged') {
      const x = e.clientX / window.innerWidth;
      const y = e.clientY / window.innerHeight;
      if (x < 0.2 || x > 0.8 || y < 0.22 || y > 0.78) return;
    }
    setChrome(!readerTogetherSection().state.chrome);
  }

  return { onTap, pointer };
}
