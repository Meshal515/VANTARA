// Extracted from reader.js (openSmartReader) by tools/agent/module-split.mjs factory.
// Closure inputs: stable = destructured once; live = read through $ctx getters so reassignments stay visible.
import { usageLedgerOf } from '../usage-ledger.js';
import { AUTO_READ_RATIO, HISTORY_READ_RATIO, markChapter, shouldAutoMark } from '../reading.js';
import { PRIORITY, chapterLabel, neighbors, readRatio } from '../reader-core.js';

/** أقل مدة بين موضعين متتاليين للفصل نفسه على الخادم. */
export const SERVER_POSITION_MS = 60_000;

export function createReaderScroll($ctx) {
  const { ctx, enterSegment, imageKey, jumpTo, loadSlot, reach, readerTogetherSection, ref, scheduler, segById, sync, tgPage, tickActive, writePosition } = $ctx;
  // live: keyOf, nativeTime, observer, q, root, scroll, scrubQuietUntil, scrubbing, tl

  /** مراقبٌ واحد لصفحات كل الفصول المعروضة: الأكثر ظهورًا هي «أنت هنا». */
  function observePages() {
    $ctx.observer?.disconnect();
    const visible = new Map();
    $ctx.observer = new IntersectionObserver(
      (entries) => {
        for (const e of entries) visible.set(`${e.target.dataset.seg}:${e.target.dataset.index}`, e.intersectionRatio);
        let best = null;
        let bestRatio = 0;
        for (const [k, r] of visible) {
          if (r > bestRatio) {
            best = k;
            bestRatio = r;
          }
        }
        if (!best) return;
        const [segId, index] = best.split(':');
        const seg = segById(segId);
        if (seg) onPage(seg, Number(index));
      },
      { root: $ctx.scroll, threshold: [0, 0.25, 0.5, 0.75, 1] },
    );
    for (const seg of readerTogetherSection().segs) for (const sl of seg.slots) $ctx.observer.observe(sl.frame);
  }

  function onPage(seg, index) {
    if (seg !== readerTogetherSection().state.seg) {
      seg.current = index;
      seg.furthest = Math.max(seg.furthest, index);
      enterSegment(seg);
    } else if (index === seg.current && index <= seg.furthest) return;
    seg.current = index;
    seg.furthest = Math.max(seg.furthest, index);
    // ما أمامك يسبق: الصفحة الحالية والثلاث التي بعدها
    for (let i = index; i <= index + 3; i++) {
      const sl = seg.slots[i];
      if (sl && !sl.loaded) scheduler.bump(imageKey(seg.row, i), i === index ? PRIORITY.VISIBLE : PRIORITY.NEAR);
    }
    // آخر صفحات الفصل: أول صفحات التالي تصعد قبلك
    if (index >= seg.slots.length - 3 && seg.next) {
      for (let i = 0; i < 3; i++) if (seg.next.slots[i] && !seg.next.slots[i].loaded) void loadSlot(seg.next, i, PRIORITY.NEAR);
    }
    updateProgress();
    afterProgress();
    $ctx.tl.focus(seg, index, readerTogetherSection().segs);
    tgPage(seg, index);
  }

  /** الدائرة والتعبئة داخل المسار دائمًا: مركز الدائرة من 9px إلى (العرض − 9px)، فلا تُقص عند الطرفين. */
  function paintScrub(f) {
    const k = Math.min(1, Math.max(0, f));
    $ctx.q('rdKnob').style.insetInlineStart = `calc((100% - 18px) * ${k.toFixed(4)})`;
    $ctx.q('rdProgress').style.width = `calc((100% - 18px) * ${k.toFixed(4)} + 9px)`;
  }

  const fractionOf = (i, n) => (n > 1 ? i / (n - 1) : 1);

  function updateProgress() {
    const n = readerTogetherSection().state.pages.length;
    // أثناء السحب الرقم والدائرة للإصبع؛ تمرير الصفحات تحته لا يرجعهما
    if (!$ctx.scrubbing) {
      $ctx.q('rdPageLabel').textContent = n ? `${readerTogetherSection().state.current + 1} / ${n}` : '';
      paintScrub(n ? fractionOf(readerTogetherSection().state.current, n) : 0);
    }
    $ctx.q('rdScrub').setAttribute('aria-valuenow', String(readerTogetherSection().state.current + 1));
    $ctx.q('rdScrub').setAttribute('aria-valuemax', String(n));
  }

  /**
   * السحب على الشريط (قرار المالك): الصفحة تتحرك مع الإصبع والرقم معها، لا قفزة واحدة عند الإفلات
   * (كانت تُسوِّد الشاشة لحظة ثم تنقلك). صفحة واحدة لكل إطار على الأكثر، والصور تُطلب أولًا بأول.
   */
  function scrubIndex(e) {
    const bar = $ctx.q('rdScrub'); const r = bar.getBoundingClientRect(); const n = readerTogetherSection().state.pages.length;
    const rtl = getComputedStyle(bar).direction === 'rtl';
    const span = Math.max(1, r.width - 18);
    const x = rtl ? r.right - 9 - e.clientX : e.clientX - r.left - 9;
    const f = Math.min(1, Math.max(0, x / span));
    return { i: Math.max(0, Math.min(n - 1, Math.round(f * (n - 1)))), f, n };
  }

  function bindScrub() {
    const bar = $ctx.q('rdScrub');
    let shown = -1;
    let want = -1;
    let frame = 0;
    const follow = () => {
      frame = 0;
      if (!$ctx.scrubbing || want < 0 || want === shown) return;
      shown = want;
      jumpTo(want, false);
    };
    const move = (e) => {
      const { i, f, n } = scrubIndex(e);
      paintScrub(f);
      $ctx.q('rdKnobLabel').textContent = n ? `${i + 1}` : '';
      $ctx.q('rdPageLabel').textContent = n ? `${i + 1} / ${n}` : '';
      want = i;
      if (!frame) frame = requestAnimationFrame(follow);
      return i;
    };
    const stop = () => {
      $ctx.scrubbing = false; $ctx.scrubQuietUntil = performance.now() + 400; $ctx.root.classList.remove('rd--scrubbing');
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
    };
    bar.addEventListener('pointerdown', (e) => {
      if (!readerTogetherSection().state.pages.length) return;
      $ctx.scrubbing = true; $ctx.root.classList.add('rd--scrubbing');
      shown = readerTogetherSection().state.current; want = -1;
      bar.setPointerCapture?.(e.pointerId); move(e); e.preventDefault();
    });
    bar.addEventListener('pointermove', (e) => { if ($ctx.scrubbing) move(e); });
    const end = (e) => {
      if (!$ctx.scrubbing) return;
      const i = move(e);
      stop();
      // الصفحة غالبًا وصلت أثناء السحب؛ الإفلات يثبّت آخر موضع فقط
      if (i !== shown) jumpTo(i, false);
      updateProgress();
    };
    bar.addEventListener('pointerup', end);
    bar.addEventListener('pointercancel', () => { stop(); updateProgress(); });
    bar.addEventListener('keydown', (e) => {
      const d = { ArrowLeft: 1, ArrowRight: -1, ArrowUp: -1, ArrowDown: 1 }[e.key];
      if (d && readerTogetherSection().state.pages.length) { e.preventDefault(); jumpTo(Math.max(0, Math.min(readerTogetherSection().state.pages.length - 1, readerTogetherSection().state.current + d)), false); }
    });
  }

  // ‹2› stateful statements in between stay in reader.js
  function afterProgress() {
    tickActive();
    const seg = readerTogetherSection().state.seg;
    if (!seg) return;
    const progressRatio = readRatio(seg.furthest, seg.pages.length);
    const readMs = Object.values(seg.pageMs).reduce((sum, ms) => sum + ms, 0);
    const ratio = seg.pages.length ? Object.entries(seg.pageMs).filter(([page, ms]) => Number(page) >= 0 && Number(page) < seg.pages.length && ms >= 500).length / seg.pages.length : 0;
    // معظم الصفحات مع وقت قراءة فعلي؛ السجل له حد مستقل.
    if (shouldAutoMark({ ratio: progressRatio, alreadyRead: seg.marked, readMs, pages: seg.pages.length })) {
      seg.marked = true;
      markChapter(sync, ref, seg.row, true);
    }
    if (!seg.historyRecorded && progressRatio >= HISTORY_READ_RATIO) {
      seg.historyRecorded = true;
      sync.enqueue('view.add', {
        seriesRef: ref,
        seriesTitle: ctx.title,
        coverUrl: ctx.work?.coverImage?.large ?? seg.row.manga?.thumbnailUrl ?? null,
        chapterLabel: chapterLabel(seg.row),
        chapterNumber: Number.isFinite(seg.row.number) && seg.row.number >= 0 ? seg.row.number : null,
        at: Date.now(),
      });
    }
    if (!seg.completed && ratio >= AUTO_READ_RATIO && readMs >= 5_000) {
      seg.completed = true;
      sync.enqueue('chapter.complete', {
        chapterKey: $ctx.keyOf(seg.row),
        seriesRef: ref,
        // القراءة وحدها تعرّف العمل للأصدقاء باسمه وغلافه
        seriesTitle: ctx.title,
        coverUrl: ctx.work?.coverImage?.large ?? seg.row.manga?.thumbnailUrl ?? null,
        chapterNumber: Number.isFinite(seg.row.number) && seg.row.number >= 0 ? seg.row.number : null,
        ratio,
        activeMs: Math.round(readMs),
      });
      // آخر فصل في عمل انتهى نشره = أكملته: يظهر في «المكتمل» عندك وفي ملفك
      if (!neighbors(reach(seg.row), seg.row).next && ctx.work?.status === 'FINISHED') {
        sync.enqueue('completed.set', {
          seriesRef: ref,
          seriesTitle: ctx.title,
          coverUrl: ctx.work?.coverImage?.large ?? null,
          member: true,
        });
      }
    }
    clearTimeout(readerTogetherSection().state.progressTimer);
    readerTogetherSection().state.progressTimer = setTimeout(() => flushProgress(), 1500);
  }

  // زمن القراءة يُنسب إلى العمل نفسه ولا يُستنتج من وقت بقاء التطبيق مفتوحًا. تجميعه وإرساله في usage-ledger.js
  const ledgerOf = usageLedgerOf({ sync, account: () => sync.user?.userId, scope: 'manga' });
  const reader = sync.user?.userId;

  /**
   * `final`: خروج من القارئ أو ذهاب التطبيق للخلفية. `leaving`: مغادرة هذا الفصل (إلى غيره أو خروجًا)؛ الزمن للعمل
   * كله فلا يُرسل بها.
   */
  function flushProgress({ final = false, leaving = final } = {}) {
    clearTimeout(readerTogetherSection().state.progressTimer);
    readerTogetherSection().state.progressTimer = null;
    let fresh = 0;
    for (const part of readerTogetherSection().segs) {
      // الفصل التالي يُلحق تحت الحالي قبل أن تصله: لم يُقرأ منه شيء، وكتابته كانت تصفّر موضعك المحفوظ فيه
      if (part === readerTogetherSection().state.seg || part.activeMs > 0 || part.furthest > 0) writePosition(part);
      const credit = Math.floor((part.activeMs ?? 0) - (part.creditedMs ?? 0));
      if ($ctx.nativeTime || credit <= 0) continue;
      part.creditedMs = (part.creditedMs ?? 0) + credit;
      fresh += credit;
    }
    // بُدّل الحساب والقارئ مفتوح: ما قُرئ للأول لا يُحسب للثاني
    if (!$ctx.nativeTime && sync.user?.userId === reader) {
      const coverUrl = ctx.work?.coverImage?.large ?? readerTogetherSection().segs[0]?.row.manga?.thumbnailUrl ?? null;
      ledgerOf().add(ref, 'usage.work', { seriesRef: ref, seriesTitle: ctx.title, coverUrl, section: 'manga' }, fresh);
      if (final) ledgerOf().leave();
    }
    const seg = readerTogetherSection().state.seg;
    if (!seg || !seg.pages.length) return;
    writePosition(seg);
    // نفس الموضع لا يُرسل مرتين (#323 U-07): كان progress.set يذهب للخادم كل 5 ثوانٍ بلا تغيير
    const progress = { chapterKey: $ctx.keyOf(seg.row), seriesRef: ref, page: seg.current, ratio: readRatio(seg.furthest, seg.pages.length) };
    const sentSig = `${progress.chapterKey}|${progress.page}|${progress.ratio}`;
    if (seg.sentSig === sentSig) return;
    // موضعك محفوظ على الجهاز مع كل صفحة (writePosition). الخادم لأجهزتك الأخرى: أول صفحة من الفصل، ثم مرة في الدقيقة،
    // وفورًا حين تتركه أو تنهيه أو تغلق الشاشة. كانت كل قلبة صفحة طلبًا وكتابة، وسحبًا عند كل جهاز آخر مفتوح.
    const finished = seg.furthest >= seg.pages.length - 1;
    if (!leaving && !finished && seg.sentAt != null && Date.now() - seg.sentAt < SERVER_POSITION_MS) return;
    seg.sentAt = Date.now();
    seg.sentSig = sentSig;
    sync.enqueue('progress.set', progress);
  }

  return { afterProgress, bindScrub, flushProgress, observePages, updateProgress };
}
