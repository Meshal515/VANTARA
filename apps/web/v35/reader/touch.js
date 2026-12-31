// Extracted from reader.js (openSmartReader) by tools/agent/module-split.mjs factory.
// Closure inputs: stable = destructured once; live = read through $ctx getters so reassignments stay visible.

export function createReaderTouch($ctx) {
  const { readerTogetherSection, setChrome, settings, toggleFramePage, turn } = $ctx;

  const pointer = (e) => ({ id: e.pointerId, x: e.clientX, y: e.clientY, t: performance.now(), target: e.target });

  // ‹2› stateful statements in between stay in reader.js
  function onTap(e, frame) {
    if (readerTogetherSection().state.frameMode) {
      // الفريم من فصلٍ واحد: صفحات الفصل المجاور لا تُضاف إليه
      if (frame && Number(frame.dataset.seg) === readerTogetherSection().state.seg?.id) toggleFramePage(Number(frame.dataset.index));
      return;
    }
    if (settings.mode === 'paged') {
      // من اليمين: يسار الشاشة للأمام ويمينها للخلف. من اليسار: العكس. والوسط للشريط
      const x = e.clientX / window.innerWidth, side = x < 0.3 ? 1 : x > 0.7 ? -1 : 0;
      if (side && settings.tap !== 'off') return void turn(settings.tap === 'next' ? 1 : settings.dir === 'ltr' ? -side : side);
    }
    // إظهار الشريط بلمسة في وسط الشاشة فقط؛ وإخفاؤه بأي لمسة
    if (!readerTogetherSection().state.chrome && settings.mode !== 'paged') {
      const x = e.clientX / window.innerWidth;
      const y = e.clientY / window.innerHeight;
      if (settings.edge && (y < 0.22 || y > 0.78)) return void turn(y > 0.5 ? 1 : -1);
      if (x < 0.2 || x > 0.8 || y < 0.22 || y > 0.78) return;
    }
    setChrome(!readerTogetherSection().state.chrome);
  }

  return { onTap, pointer };
}
