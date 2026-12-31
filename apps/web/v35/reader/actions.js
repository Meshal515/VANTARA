// Extracted from reader.js (openSmartReader) by tools/agent/module-split.mjs factory.
// Closure inputs: stable = destructured once; live = read through $ctx getters so reassignments stay visible.
import { setReaderTime, flushFollowTime } from '../../lib/follow-time.js';
import { neighbors } from '../reader-core.js';

export function createReaderActions($ctx) {
  const { closeSheet, deps, enterFrameMode, exit, exitFrameMode, goNext, nav, onZoomMove, openChapter, openChapters, openFrameSend, openMenu, openStalls, openTranslateChoice, reach, readerTogetherSection, sameRow, scrollToFrame, sync } = $ctx;
  // live: activeClock, activeTimer, followReportTimer, followResize, nativeTime, observer, onKey, onVisibility, onWheel, q, readingOwner, releaseSurface, scroll, scrollReportFrame, scrollReportTimer, settleTimer, stallRecorder, stopNativeLifecycle, taps, tg, tl, unmountStrip

  // ───────────────────────── الأفعال والرجوع ─────────────────────────

  const actions = {
    exit: () => exit(),
    chapters: () => openChapters(),
    frame: () => enterFrameMode(),
    frameCancel: () => exitFrameMode(),
    frameNext: () => openFrameSend(),
    menu: () => openMenu(),
    translate: () => openTranslateChoice(),
    stalls: () => openStalls(),
    prevChapter: () => {
      const { prev } = nav();
      if (!prev) return;
      // الفصل السابق ما زال فوقك؟ إلى أوله بلا تحميل
      const above = readerTogetherSection().segs[readerTogetherSection().segs.indexOf(readerTogetherSection().state.seg) - 1];
      if (above && neighbors(reach(above.row), above.row).next && sameRow(above.row, prev)) {
        above.current = 0;
        scrollToFrame(above.slots[0]?.frame, false);
      } else void openChapter(prev, { startAt: 0 });
    },
    nextChapter: () => goNext(),
    sheetBackdrop: (e) => {
      if (e.target === $ctx.q('rdSheet')) closeSheet();
    },
  };

  // ‹2› stateful statements in between stay in reader.js
  // RD3: «صفحة صفحة» على الكمبيوتر تقلّب بالمسافة وPageDown/PageUp وأسهم الأعلى والأسفل والعجلة، لا بالأسهم الجانبية وحدها.
  // والكتابة في حقل (بحث، تعليق) لا تقلّب
  const pagedStep = (e) => {
    if (e.target?.closest?.('input, textarea, [contenteditable="true"]')) return 0;
    const [ahead, back] = $ctx.settings.dir === 'ltr' ? ['ArrowRight', 'ArrowLeft'] : ['ArrowLeft', 'ArrowRight'];
    if (e.key === ahead || e.key === 'PageDown' || e.key === 'ArrowDown' || (e.key === ' ' && !e.shiftKey)) return 1;
    if (e.key === back || e.key === 'PageUp' || e.key === 'ArrowUp' || (e.key === ' ' && e.shiftKey)) return -1;
    return 0;
  };

  // ‹3› stateful statements in between stay in reader.js
  function destroy() {
    if ($ctx.activeTimer != null) clearInterval($ctx.activeTimer);
    if ($ctx.waitRow != null) clearInterval($ctx.waitRow);
    if ($ctx.waitRowTimer != null) clearTimeout($ctx.waitRowTimer);
    clearTimeout($ctx.settleTimer);
    $ctx.stallRecorder?.stop();
    try { $ctx.stopNativeLifecycle(); } catch {}
    if ($ctx.nativeTime) void setReaderTime($ctx.readingOwner, false).then(() => flushFollowTime(sync)).catch(() => {});
    readerTogetherSection().state.token++; // pending chapter requests cannot paint a closed reader
    $ctx.activeClock.sample(null);
    $ctx.observer?.disconnect();
    $ctx.followResize?.disconnect();
    readerTogetherSection().followMotion.destroy();
    clearInterval($ctx.followReportTimer);
    clearTimeout($ctx.scrollReportTimer);
    cancelAnimationFrame($ctx.scrollReportFrame);
    document.removeEventListener('keydown', $ctx.onKey);
    $ctx.scroll.removeEventListener('wheel', $ctx.onWheel);
    $ctx.taps.reset();
    document.removeEventListener('visibilitychange', $ctx.onVisibility);
    window.removeEventListener('touchmove', onZoomMove);
    clearTimeout(readerTogetherSection().state.progressTimer);
    deps.setReading?.(null);
    deps.immersive?.(false);
    $ctx.volumeKeys?.off();
    $ctx.stopSettings();
    $ctx.tl.destroy();
    $ctx.tg?.destroy();
    $ctx.unmountStrip?.();
    $ctx.releaseSurface?.();
    try { $ctx.engine?.release?.(); } catch {}
  }

  return { actions, destroy, pagedStep };
}
