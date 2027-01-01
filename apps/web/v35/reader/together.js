// Extracted from reader.js (openSmartReader) by tools/agent/module-split.mjs factory.
// Closure inputs: stable = destructured once; live = read through $ctx getters so reassignments stay visible.
import { chapterLabel } from '../reader-core.js';
import { readerBridge } from '../together.js';
import { readingPosition, readingTop } from '../reader-scroll.js';
import { displayName } from '../works.js';

export function createReaderTogether($ctx) {
  const { enterSegment, jumpTo, openChapter, ref, sequence, settings, toast } = $ctx;
  // live: exited, followAnchor, followDestroyed, followFrame, followLastAt, followReceivedAt, followStartedAt, follower, hub, lastScrollReport, loadingChapter, nativeForeground, pendingFollow, q, scroll, scrollReportFrame, tg, unmountStrip

  const following = () => $ctx.hub?.session && !$ctx.hub.session.room.isHost && ($ctx.hub.session.room.info?.mode ?? $ctx.hub.session.mode) === 'sync';

  // ‹2› stateful statements in between stay in reader.js
  const followStats = { updates: 0, frames: 0, geometryReads: 0, firstFrameDelayMs: null, maxFrameGapMs: 0, settledMs: null };

  const followActive = () => !$ctx.followDestroyed && following() && document.visibilityState !== 'hidden' && $ctx.nativeForeground && settings.mode !== 'paged';

  function placeAt(position) {
    const seg = $ctx.followAnchor && segs.find(s => Number(s.row.number) === $ctx.followAnchor.chapter);
    if (!seg) return;
    const target = readingTop(seg.frames, position, $ctx.scroll.getBoundingClientRect().top, $ctx.scroll.scrollTop);
    followStats.geometryReads++;
    if (target == null) return;
    $ctx.scroll.scrollTop = Math.max(0, Math.min(Math.max(0, $ctx.scroll.scrollHeight - $ctx.scroll.clientHeight), target));
  }

  function moveFollow() {
    $ctx.followFrame = 0;
    if (!followActive() || !$ctx.followAnchor) return;
    const now = performance.now();
    const shown = $ctx.follower.position(now);
    if (!shown) return;
    if ($ctx.followLastAt == null) followStats.firstFrameDelayMs = Math.max(0, now - ($ctx.followReceivedAt ?? now));
    else followStats.maxFrameGapMs = Math.max(followStats.maxFrameGapMs, now - $ctx.followLastAt);
    $ctx.followLastAt = now;
    followStats.frames++;
    placeAt(shown.pos);
    if (!shown.settled) $ctx.followFrame = requestAnimationFrame(moveFollow);
    else { followStats.settledMs = now - ($ctx.followStartedAt ?? now); $ctx.followLastAt = null; }
  }

  const followMotion = {
    suspend() { cancelAnimationFrame($ctx.followFrame); $ctx.followFrame = 0; $ctx.followLastAt = null; },
    update(immediate = false) {
      if (!followActive() || !$ctx.followAnchor) return;
      if (immediate) placeAt($ctx.follower.position(performance.now())?.pos ?? $ctx.followAnchor.position);
      if (!$ctx.followFrame) $ctx.followFrame = requestAnimationFrame(moveFollow);
    },
    destroy() { this.suspend(); $ctx.followDestroyed = true; $ctx.follower.reset(); },
    stats() { return { ...followStats }; },
  };

  function followScroll(position, immediate = false, at = null, chapter = Number(state.row?.number)) {
    if ($ctx.followDestroyed || !Number.isFinite(position)) return;
    if ($ctx.followAnchor?.chapter !== chapter) { followMotion.suspend(); $ctx.follower.reset(); }
    $ctx.followAnchor = { chapter, position, at };
    if (settings.mode === 'paged') { followMotion.suspend(); return jumpTo(Math.floor(position), !immediate); }
    $ctx.followReceivedAt = performance.now();
    $ctx.followStartedAt = $ctx.followReceivedAt;
    followStats.updates++;
    const jumped = at == null ? ($ctx.follower.reset(), true) : $ctx.follower.push(at, position, $ctx.followReceivedAt);
    if ((immediate || jumped) && followActive()) placeAt(position);
    followMotion.update();
  }

  // ‹3› stateful statements in between stay in reader.js
  // اكتمال صورة يغيّر الموضع الكسري بلا تمرير: يُبلَّغ في الإطار التالي (والضيف يُعلن به جاهزيته)
  function reportScroll() {
    if ($ctx.exited || !$ctx.tg || !state.seg || $ctx.scrollReportFrame) return;
    $ctx.scrollReportFrame = requestAnimationFrame(() => { $ctx.scrollReportFrame = 0; $ctx.lastScrollReport = performance.now(); if (state.seg) tgPage(state.seg, state.seg.current ?? 0); });
  }

  function attachTogether(session) {
    if ($ctx.tg || !session || session.media?.kind !== 'manga' || session.media.seriesRef !== ref) return;
    let missing = null;
    $ctx.tg = readerBridge(session, {
      seriesRef: ref,
      onFollow: ({ chapter, index, at }) => {
        $ctx.pendingFollow = { chapter, index, at };
        const seg = segs.find(s => Number(s.row.number) === chapter);
        if (seg) { enterSegment(seg); followScroll(index, false, at, chapter); }
        else if ($ctx.loadingChapter !== chapter) {
          const row = sequence.find((r) => Number(r.number) === chapter);
          if (row) void openChapter(row, { startAt: index });
          // مرة لكل فصل: كل تمريرة من المضيف كانت تعيد التنبيه نفسه 12 مرة في الثانية
          else if (missing !== chapter) { missing = chapter; toast(`المضيف في الفصل ${chapter}، وما لقيناه عندك`); }
        }
      },
    });
    const host = $ctx.q('rdTogether');
    host.hidden = false;
    $ctx.unmountStrip = $ctx.hub.mountStrip(host);
    if (state.seg) tgPage(state.seg, state.seg.current ?? 0);
    else $ctx.tg.preparing();
  }

  function tgPage(seg, index) {
    if (!$ctx.tg) return;
    const viewportTop = $ctx.scroll.getBoundingClientRect().top;
    if (settings.mode !== 'paged') seg = segs.find(s => s.frames.at(-1)?.getBoundingClientRect().bottom > viewportTop) ?? segs.at(-1) ?? seg;
    let position = settings.mode === 'paged' ? index : readingPosition(seg.frames, viewportTop);
    // صفحة لم تُحمَّل بعد ارتفاعها مُخترع، فكسرها يقع على مشهد آخر عند الضيف ويضخّم أصغر
    // تمرير. لكن السكوت عنها يجمّد الضيف حتى تُحمَّل ثم يقفز: نبلّغ بداية الصفحة بالضبط
    // (لا تختلف بين جهازين)، والكسر يعود حين تكتمل الصورة.
    if (settings.mode !== 'paged' && !seg.slots[Math.floor(position)]?.loaded) position = Math.floor(position);
    $ctx.tg?.page({ chapter: Number(seg.row.number), label: chapterLabel(seg.row), index: position, pages: seg.slots.length, source: seg.row.label || seg.row.sourceId ? displayName(seg.row.label, seg.row.sourceId) : null });
  }

  /**
   * القراءة المتواصلة: الفصول قطعٌ متتالية في نفس التمرير (`segs`)، والفصل
   * «الحالي» هو قطعة الصفحة الظاهرة. كل ما يخص الفصل (صفحاته، أبعد ما رأيت،
   * العين، الإحصاء، وقت القراءة) يعيش في قطعته، و`state.row` وأخواتها تقرأ من
   * القطعة الحالية — فالقائمة والفريم والمصدر والبلاغ تعمل على ما أمامك.
   */
  const segs = [];

  // ‹4› stateful statements in between stay in reader.js
  const state = {
    seg: null,
    chrome: false,
    frameMode: false,
    frame: new Map(),
    token: 0,
    progressTimer: null,
  };

  return { attachTogether, followActive, followMotion, followScroll, following, placeAt, reportScroll, segs, state, tgPage };
}
