import { nativeFollowTime, setReaderTime, listenFollowForeground } from '../lib/follow-time.js';
/**
 * القارئ الذكي.
 *
 * الصفحات أولًا وكل ما عداها ثانيًا:
 *
 *   - ملء الشاشة فعلًا، بلا زرّ عائم ولا سهم «التالي» فوق الصفحات. لمسة
 *     واحدة تُظهر الشريط (رجوع، العمل والفصل، فريم، ⋮) ولمسة أخرى تخفيه،
 *     والتمرير يخفيه أيضًا.
 *   - التكبير مقفول افتراضيًا (لمسة مزدوجة وإصبعان)، ويُفتح من الإعدادات.
 *   - القراءة متواصلة: بعد آخر صفحة شريطٌ صغير («انتهى الفصل 620»، «الفصل
 *     التالي 621») ثم صفحات 621 نفسها في نفس التمرير. الزرّ يقفز، والتمرير
 *     يكمل، ولا حدّ إلا آخر فصل متاح فعلًا.
 *   - القارئ يسبقك: من أول الفصل يُلحق التالي تحته (قائمة صفحاته، ثم صوره حسب
 *     الشبكة وإعدادك) بأولوية لا تنافس ما تقرؤه الآن.
 *
 * القراءة تُحفظ في حسابك: وقت فعلي وصفحات عُرضت، والسجل منفصل عن إكمال الفصل.
 */

import { glyph, iconButton } from './icons.js';
import { applyAppearance } from './appearance.js';
import { readStructure } from './experience.js';
import { countLabel } from './plural.js';
import { chapterKeyOf } from './reading.js';
import { editionRows, safeAlternates, sourceLabel } from './works.js';
import { readerSettings } from '../lib/tune/reading.js';
import { PRIORITY, chapterLabel, chapterSequence, createScheduler, createActiveClock, neighbors, stepPage, PAGES_TIMEOUT_MS, withDeadline } from './reader-core.js';
import { MAX_FRAME_PAGES } from '../lib/frame.js';
import { createFollower } from '../lib/together/follow.js';
import { clampPan, clampSides, isDoubleTap, zoomAround } from './reader-zoom.js';
import { createReaderTranslation } from './reader-translate.js';
import { createTapRecognizer, createScrollIntent } from './tap-gesture.js';
import { diagnosticsUi } from '../lib/diagnostics-ui.js';
import { createStallRecorder } from './reader-stalls.js';
import { createReaderTogether } from './reader/together.js';
import { createReaderToolbar } from './reader/toolbar.js';
import { createReaderChapter } from './reader/chapter.js';
import { createReaderScroll } from './reader/scroll-progress.js';
import { createReaderTouch } from './reader/touch.js';
import { createReaderZoom } from './reader/zoom.js';
import { createReaderFrame } from './reader/frame.js';
import { createReaderMenu } from './reader/menu.js';
import { createReaderScrollStalls } from './reader/scroll-stalls.js';
import { createReaderActions } from './reader/actions.js';

const el = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
};

// ── كاش الجلسة: يعيش بين فتحات القارئ ──
// قائمة صفحات الفصل، وصور الصفحات (وعود بروابطها). الفصل الذي جُهّز مسبقًا
// يُقرأ من هنا بلا طلب جديد، والرجوع لفصلٍ قرأته قبل قليل فوري.
// كاش لكل محرك: محرك المصادر، ومحرك «على الجهاز» المحلي، ومحرك هجين يقرأ المحمّل أولًا. كانت جدولةٌ واحدة
// للوحدة تلتقط **أول** محرك يُفتح به القارئ: فصل من الإنترنت ثم فصل محمّل ⇒ صور المحمّل تُطلب من محرك
// الإضافات بمعرّف «local:» فتفشل كل صفحة («التحميل ينجح والصفحات لا تظهر»)، والعكس يكسر القراءة من الإنترنت.
const caches = new WeakMap();
function cacheOf(engine) {
  let c = caches.get(engine);
  if (!c) {
    c = {
      pageLists: new Map(),
      scheduler: createScheduler({
        concurrency: 5,
        run: async (_key, { sourceId, page }) => (await engine.pageImage(sourceId, page)).src,
      }),
    };
    caches.set(engine, c);
  }
  return c;
}
const MAX_CACHED_IMAGES = 420;
const MAX_CACHED_LISTS = 24;

function remember(map, key, value, max) {
  map.delete(key);
  map.set(key, value);
  while (map.size > max) map.delete(map.keys().next().value);
}

const chapterId = (row) => `${row.sourceId}|${row.chapter?.url ?? ''}|${row.chapter?.memo ?? ''}`;
const imageKey = (row, index) => `${chapterId(row)}#${index}`;

function ensureScheduler(engine) {
  return cacheOf(engine).scheduler;
}
function sharedPages(engine, row) {
  const { pageLists } = cacheOf(engine);
  const id = chapterId(row);
  let promise = pageLists.get(id);
  if (!promise) {
    // بلا مهلة كانت «جارٍ فتح الفصل» تبقى للأبد إن علق المحرك (بلاغ المالك 16 نوفمبر)
    promise = withDeadline(engine.pages(row.sourceId, row.chapter), PAGES_TIMEOUT_MS, 'لم يرسل المصدر صفحات الفصل').then((list) => {
      if (!list.length) throw new Error('الفصل بلا صفحات عند المصدر');
      return list;
    });
    promise.catch(() => pageLists.delete(id));
  }
  // LRU لا FIFO (#311 H-001): إعادة الاستعمال تنقل الفصل لآخر الترتيب، فالمقروء باستمرار لا يُطرد أولًا
  remember(pageLists, id, promise, MAX_CACHED_LISTS);
  return promise;
}

/**
 * يسبق ضغطتك: صفحة العمل تجهّز الفصل الذي ستفتحه (قائمة صفحاته وأول صوره)
 * وأنت تقرأ النبذة، فيفتح القارئ على صورٍ جاهزة.
 */
export function warmChapter(engine, row, images = 3) {
  if (!row?.chapter || !engine?.pages) return;
  const sch = ensureScheduler(engine);
  sharedPages(engine, row)
    .then((pages) => {
      for (let i = 0; i < Math.min(images, pages.length); i++) {
        void sch.request(imageKey(row, i), { sourceId: row.sourceId, page: pages[i] }, PRIORITY.NEXT_CHAPTER).catch(() => {});
      }
    })
    .catch(() => {});
}

/**
 * @param {{
 *   sync: any,
 *   engine: { pages: Function, pageImage: Function },
 *   mount: (node: Element) => void,
 *   exit: () => void,
 *   friends?: () => Array<{userId: string, displayName: string, avatarKey: string|null}>,
 *   sendFrame?: (payload: object) => void,
 *   report?: (input: object) => Promise<unknown>,
 *   setReading?: (info: object|null) => void,
 *   immersive?: (on: boolean) => void,
 * }} deps
 * @param {{ work: any, seriesRef: string, title: string, rows: any[], row: any }} ctx
 */
export function openSmartReader(deps, ctx) {
  const { sync, engine } = deps;
  const scheduler = ensureScheduler(engine);

  /** ضبط هذا العمل فوق الضبط العام (lib/tune/reading.js). كائن واحد يُعدَّل في مكانه، فكل قسم يرى الجديد. */
  const settingsWork = `manga:${ctx.seriesRef}`;
  const settings = readerSettings(settingsWork);
  const sequence = chapterSequence(ctx.rows?.length ? ctx.rows : [ctx.row]);
  /**
   * بلا اتصال: التالي والسابق والتمرير المتواصل تمر على الفصول المحمّلة وحدها (كقارئ Mihon)، فلا يقف القارئ عند
   * فصل غير محمّل بينها. مع الاتصال: كل الفصول كما هي. محرك «على الجهاز» فصوله كلها محمّلة أصلًا.
   */
  const reach = (row) => {
    if (globalThis.navigator?.onLine !== false || typeof engine.hasLocal !== 'function') return sequence;
    const same = (a, b) => a === b || (Number.isFinite(a?.number) && a.number >= 0 && a.number === b?.number) || Boolean(a?.chapter?.url && a.chapter.url === b?.chapter?.url);
    return sequence.filter((r) => same(r, row) || engine.hasLocal(r.sourceId, r.chapter) !== false);
  };
  /**
   * التالي ومعه ما تُخطّي (بلاغ المالك: «انتقال مفاجئ إلى الفصل 272»). بلا اتصال، أو حين يظن WebView ذلك لحظة،
   * كان `reach` يجعل «التالي» أقرب فصل **محمّل** فيُلحق بالتمرير بصمت ولو كان بعد مئات الفصول. الآن التالي
   * الحقيقي (`skipped`) يُعرف، والقفز لا يحدث إلا بضغطة صريحة على زر يقول إنه المحمّل التالي.
   */
  const nextOf = (row) => {
    const { next } = neighbors(reach(row), row);
    const real = neighbors(sequence, row).next;
    return { next, skipped: next && real && next !== real ? real : null };
  };
  const ref = ctx.seriesRef;
  const me = () => sync.user?.userId;
  const readingUser = me();
  const nativeTime = nativeFollowTime();
  let nativeForeground = true;
  let nativeReaderActive = null;
  const readingOwner = { userId: readingUser, seriesRef: ref, title: ctx.title,
    coverUrl: ctx.work?.coverImage?.large ?? ctx.row?.manga?.thumbnailUrl ?? null };

  const root = el('div', 'v35 rd');
  // القارئ جذر .v35 جديد: قاعدة .v35 في core.css تعطيه البنفسجي مباشرة فلا يرث اللون المختار. يلبس لون الواجهة
  // نفسه: لون المانجا المختار (أو البنفسجي الأساسي)، ومع توحيد المحتوى لون الموحد (ملاحظة المالك، 9 نوفمبر)
  try { applyAppearance(readStructure().unifyContent ? 'unified' : 'manga', [root]); } catch { /* اللون تحسين لا شرط */ }
  root.setAttribute('role', 'application');
  root.setAttribute('aria-label', 'القارئ');
  root.innerHTML = `
    <div class="rd-scroll" id="rdScroll"></div>
    <header class="rd-top" id="rdTop">
      ${iconButton('back', 'رجوع', { act: 'exit' })}
      <button class="rd-titles rd-titles--chapters" type="button" data-act="chapters" aria-label="الفصول" aria-haspopup="dialog"><strong id="rdWork" dir="auto"></strong><span id="rdChapter" dir="auto"></span></button>
      <span class="rd-together" id="rdTogether" hidden></span>
      <button class="rd-tl-btn" type="button" data-act="translate" id="rdTlBtn" hidden aria-pressed="false">${glyph('translateAr', { size: 20 })}<span>ترجمة</span></button>
      <button class="rd-tl-btn" type="button" data-act="stalls" id="rdStalls" hidden><span>وقفات 0</span></button>
      ${iconButton('camera', 'فريم', { act: 'frame', cls: 'icon-btn rd-camera' })}
      ${iconButton('more', 'خيارات', { act: 'menu' })}
    </header>
    <header class="rd-top rd-top--frame" id="rdFrameTop" hidden>
      ${iconButton('close', 'إلغاء الفريم', { act: 'frameCancel' })}
      <div class="rd-titles"><strong>فريم</strong><span id="rdFrameCount"></span></div>
      <button class="btn btn-primary rd-frame-next" type="button" data-act="frameNext" id="rdFrameNext">التالي</button>
    </header>
    <footer class="rd-bottom" id="rdBottom">
      <!-- الرسمتان المعتمدتان بهندسة المشغل (يسار←يمين)، والقارئ عربي: «التالي» يسارًا فيأخذ السهم المتجه يسارًا -->
      ${iconButton('skipNext', 'الفصل السابق', { act: 'prevChapter', cls: 'icon-btn rd-prev' })}
      <div class="rd-progress"><span id="rdPageLabel"></span><div class="progress-bar rd-scrub" id="rdScrub" role="slider" aria-label="الصفحة" tabindex="0"><i id="rdProgress"></i><b class="rd-knob" id="rdKnob"><em id="rdKnobLabel"></em></b></div></div>
      ${iconButton('skipPrev', 'الفصل التالي', { act: 'nextChapter', cls: 'icon-btn rd-next' })}
    </footer>
    <div class="rd-tray" id="rdTray" hidden><div class="rd-tray-strip" id="rdTrayStrip"></div><p id="rdTrayHint">المس الصفحات لتضيفها أو تشيلها</p></div>
    <div class="rd-zoom" id="rdZoom" hidden><img alt="" id="rdZoomImg"></div>
    <div class="sheet-backdrop" id="rdSheet" data-act="sheetBackdrop"><div class="sheet" role="dialog" aria-modal="true" id="rdSheetBody"></div></div>
    <div class="toast rd-toast" id="rdToast" role="status" aria-live="polite"></div>`;
  deps.mount(root);
  const q = (id) => root.querySelector(`#${id}`);
  let scrubbing = false;
  let scrubQuietUntil = 0;
  queueMicrotask(() => bindScrub());
  const scroll = q('rdScroll');

  // ───────────────────────── Together: القراءة مع الأصدقاء ─────────────────────────
  // الأفاتارات جزء من الشريط العلوي: تظهر حين تضغط على الصفحة وتختفي معه.
  const hub = deps.together ?? null;
  const releaseSurface = hub?.useSurface({ openSheet: (b) => openSheet(b), closeSheet: () => closeSheet(), toast: (t) => toast(t) }) ?? null;
  let tg = null;
  let unmountStrip = null;
  let followAnchor = null;
  let pendingFollow = null;
  let loadingChapter = null;
  /** مسجّل الوقفات (reader-stalls.js): Debug مع «إظهار التشخيص» فقط، وإلا null. */
  let stallRecorder = null;
  let scrollReportFrame = 0;
  let scrollReportTimer = null;
  let lastScrollReport = -Infinity;
  // Moved to reader/together.js (12 declarations; 16 stateful statements stay here in order). Created lazily.
  var readerTogetherSection$;
  function readerTogetherSection() {
    return (readerTogetherSection$ ??= createReaderTogether({
      get hub() { return hub; },
      get followDestroyed() { return followDestroyed; }, set followDestroyed(v) { followDestroyed = v; },
      get nativeForeground() { return nativeForeground; },
      get settings() { return settings; },
      get followAnchor() { return followAnchor; }, set followAnchor(v) { followAnchor = v; },
      get scroll() { return scroll; },
      get followFrame() { return followFrame; }, set followFrame(v) { followFrame = v; },
      get follower() { return follower; },
      get followLastAt() { return followLastAt; }, set followLastAt(v) { followLastAt = v; },
      get followReceivedAt() { return followReceivedAt; }, set followReceivedAt(v) { followReceivedAt = v; },
      get followStartedAt() { return followStartedAt; }, set followStartedAt(v) { followStartedAt = v; },
      get jumpTo() { return jumpTo; },
      get exited() { return exited; },
      get tg() { return tg; }, set tg(v) { tg = v; },
      get scrollReportFrame() { return scrollReportFrame; }, set scrollReportFrame(v) { scrollReportFrame = v; },
      get lastScrollReport() { return lastScrollReport; }, set lastScrollReport(v) { lastScrollReport = v; },
      get ref() { return ref; },
      get pendingFollow() { return pendingFollow; }, set pendingFollow(v) { pendingFollow = v; },
      get enterSegment() { return enterSegment; },
      get loadingChapter() { return loadingChapter; },
      get sequence() { return sequence; },
      get openChapter() { return openChapter; },
      get toast() { return toast; },
      get q() { return q; },
      get unmountStrip() { return unmountStrip; }, set unmountStrip(v) { unmountStrip = v; },
    }));
  }
  function attachTogether() { return readerTogetherSection().attachTogether.apply(this, arguments); }
  function followActive() { return readerTogetherSection().followActive.apply(this, arguments); }
  function followScroll() { return readerTogetherSection().followScroll.apply(this, arguments); }
  function following() { return readerTogetherSection().following.apply(this, arguments); }
  function placeAt() { return readerTogetherSection().placeAt.apply(this, arguments); }
  function reportScroll() { return readerTogetherSection().reportScroll.apply(this, arguments); }
  function tgPage() { return readerTogetherSection().tgPage.apply(this, arguments); }
  // Buffer timestamped host positions so guests follow the same motion at a small fixed delay.
  const follower = createFollower();
  let followFrame = 0, followDestroyed = false, followReceivedAt = null, followLastAt = null, followStartedAt = null;
  // ‹2› reader/together.js: declarations that were here moved with the section above
  const followResize = typeof ResizeObserver === 'function' ? new ResizeObserver(() => {
    if (followAnchor && followActive() && !followFrame) placeAt(follower.position(performance.now())?.pos ?? followAnchor.position);
    // Loading an image changes the host's fractional anchor even without scrolling.
    reportScroll();
  }) : null;
  // ‹3› reader/together.js: declarations that were here moved with the section above
  let segSeq = 0;
  // ‹4› reader/together.js: declarations that were here moved with the section above
  for (const key of ['row', 'pages', 'slots', 'current', 'furthest', 'marked', 'completed', 'preloaded', 'activeMs']) {
    Object.defineProperty(readerTogetherSection().state, key, {
      get: () => readerTogetherSection().state.seg?.[key] ?? (key === 'slots' || key === 'pages' ? [] : key === 'row' ? ctx.row : key === 'current' || key === 'furthest' || key === 'activeMs' ? 0 : null),
      set: (v) => {
        if (readerTogetherSection().state.seg) readerTogetherSection().state.seg[key] = v;
      },
    });
  }

  // Moved to reader/toolbar.js (3 declarations; 4 stateful statements stay here in order). Created lazily.
  var readerToolbarSection$;
  function readerToolbarSection() {
    return (readerToolbarSection$ ??= createReaderToolbar({
      get volumeKeys() { return volumeKeys; },
      get root() { return root; },
      get settings() { return settings; },
      get followAnchor() { return followAnchor; },
      get following() { return following; },
      get followScroll() { return followScroll; },
      get readerTogetherSection() { return readerTogetherSection; },
      get el() { return el; },
    }));
  }
  function applySettings() { return readerToolbarSection().applySettings.apply(this, arguments); }
  function setChrome() { return readerToolbarSection().setChrome.apply(this, arguments); }
  function sheetItem() { return readerToolbarSection().sheetItem.apply(this, arguments); }
  function toast(text) {
    const t = q('rdToast');
    t.textContent = text;
    t.classList.add('show');
    clearTimeout(t._x);
    t._x = setTimeout(() => t.classList.remove('show'), 1800);
  }

  let sheetClose = null;
  function openSheet(build) {
    closeSheet();
    const body = q('rdSheetBody');
    body.innerHTML = '<div class="sheet-handle"></div>';
    sheetClose = build(body) ?? null;
    q('rdSheet').classList.add('show');
  }
  function closeSheet() {
    if (!q('rdSheet').classList.contains('show')) return false;
    q('rdSheet').classList.remove('show');
    sheetClose?.();
    sheetClose = null;
    return true;
  }
  // ‹2› reader/toolbar.js: declarations that were here moved with the section above

  // ───────────────────────── الفصل ─────────────────────────

  const keyOf = (row) => chapterKeyOf(ref, row);
  // Moved to reader/chapter.js (33 declarations; 8 stateful statements stay here in order). Created lazily.
  var readerChapterSection$;
  function readerChapterSection() {
    return (readerChapterSection$ ??= createReaderChapter({
      get reach() { return reach; },
      get readerTogetherSection() { return readerTogetherSection; },
      get chapterId() { return chapterId; },
      get openSheet() { return openSheet; },
      get el() { return el; },
      get sequence() { return sequence; },
      get sync() { return sync; },
      get ref() { return ref; },
      get keyOf() { return keyOf; },
      get engine() { return engine; },
      get closeSheet() { return closeSheet; },
      get openChapter() { return openChapter; },
      get sharedPages() { return sharedPages; },
      get ctx() { return ctx; },
      get autoAlternates() { return autoAlternates; },
      get POS_KEY() { return POS_KEY; },
      get q() { return q; },
      get root() { return root; },
      get deps() { return deps; },
      get segSeq() { return segSeq; }, set segSeq(v) { segSeq = v; },
      get followResize() { return followResize; },
      get tl() { return tl; },
      get sheetItem() { return sheetItem; },
      get nextOf() { return nextOf; },
      get settings() { return settings; },
      get stallRecorder() { return stallRecorder; },
      get observer() { return observer; },
      get scheduler() { return scheduler; },
      get MAX_CACHED_IMAGES() { return MAX_CACHED_IMAGES; },
      get scroll() { return scroll; },
      get otherSources() { return otherSources; },
      get openSourceSheet() { return openSourceSheet; },
      get imageKey() { return imageKey; },
      get toast() { return toast; },
      get labelOf() { return labelOf; },
      get settleTimer() { return settleTimer; }, set settleTimer(v) { settleTimer = v; },
      get fingerDown() { return fingerDown; },
      get nativeAnchoring() { return nativeAnchoring; },
      get tickActive() { return tickActive; },
      get reportScroll() { return reportScroll; },
      get exit() { return exit; },
      get scrollToFrame() { return scrollToFrame; },
    }));
  }
  function announce() { return readerChapterSection().announce.apply(this, arguments); }
  function appendNext() { return readerChapterSection().appendNext.apply(this, arguments); }
  function chapterError() { return readerChapterSection().chapterError.apply(this, arguments); }
  function goNext() { return readerChapterSection().goNext.apply(this, arguments); }
  function loadSlot() { return readerChapterSection().loadSlot.apply(this, arguments); }
  function loadingBlock() { return readerChapterSection().loadingBlock.apply(this, arguments); }
  function makeSegment() { return readerChapterSection().makeSegment.apply(this, arguments); }
  function nav() { return readerChapterSection().nav.apply(this, arguments); }
  function openChapters() { return readerChapterSection().openChapters.apply(this, arguments); }
  function openTranslateChoice() { return readerChapterSection().openTranslateChoice.apply(this, arguments); }
  function pagesFor() { return readerChapterSection().pagesFor.apply(this, arguments); }
  function pagesOf() { return readerChapterSection().pagesOf.apply(this, arguments); }
  function requestSegment() { return readerChapterSection().requestSegment.apply(this, arguments); }
  function sameRow() { return readerChapterSection().sameRow.apply(this, arguments); }
  function savedPage() { return readerChapterSection().savedPage.apply(this, arguments); }
  function scrollActivity() { return readerChapterSection().scrollActivity.apply(this, arguments); }
  function segById() { return readerChapterSection().segById.apply(this, arguments); }
  function switchSource() { return readerChapterSection().switchSource.apply(this, arguments); }
  function syncTranslateButtons() { return readerChapterSection().syncTranslateButtons.apply(this, arguments); }
  function trimSegments() { return readerChapterSection().trimSegments.apply(this, arguments); }
  function writePosition() { return readerChapterSection().writePosition.apply(this, arguments); }

  // الترجمة العربية للفصول غير العربية (التكملة الإنجليزية): طابورها يتبع موضعك
  const tl = createReaderTranslation({
    sync,
    ref,
    title: ctx.title,
    root,
    toast: (text) => toast(text),
    keyOf,
    getImage: (seg, index) => {
      const { row, page } = seg.slots[index].from ?? { row: seg.row, page: seg.slots[index].page };
      return scheduler.request(imageKey(row, index), { sourceId: row.sourceId, page }, PRIORITY.CHAPTER);
    },
    // للدرس من الفصول العربية: كل فصول العمل من كل مصادره، وصفحات أي فصل وصوره
    rows: ctx.work?._chapters ?? ctx.rows ?? [],
    pagesOf: (row) => pagesOf(row),
    imageOf: (row, index, page) => scheduler.request(imageKey(row, index), { sourceId: row.sourceId, page }, PRIORITY.NEXT_CHAPTER),
  });
  // ‹2› reader/chapter.js: declarations that were here moved with the section above
  const POS_KEY = `vantara.reader.positions.${encodeURIComponent(readingUser ?? '')}`;
  // ‹3› reader/chapter.js: declarations that were here moved with the section above

  /** فتحٌ من الصفر: أول فصل، أو قفزة (الفصل السابق من الشريط، مصدر آخر، إعادة المحاولة). */
  async function openChapter(row, { startAt = null } = {}) {
    readerTogetherSection().followMotion.suspend();
    loadingChapter = Number(row.number);
    tickActive();
    flushProgress({ leaving: true });
    readerTogetherSection().state.token += 1;
    const token = readerTogetherSection().state.token;
    // كل ما لم يبدأ من الفصول المعروضة لا يزاحم ما ستقرؤه الآن
    const leaving = new Set(readerTogetherSection().segs.map((x) => chapterId(x.row)));
    scheduler.cancel((key, job) => leaving.has(key.split('#')[0]) && job.priority < PRIORITY.NEXT_CHAPTER);
    observer?.disconnect();
    followResize?.disconnect();
    readerTogetherSection().segs.length = 0;
    readerTogetherSection().state.seg = null;
    tickActive();
    exitFrameMode();
    announce(row);
    scroll.replaceChildren(loadingBlock());
    scroll.scrollTo({ top: 0, left: 0, behavior: 'instant' });

    let pages;
    try {
      ({ row, pages } = await pagesFor(row));
    } catch (error) {
      if (token !== readerTogetherSection().state.token) return;
      // الفصل ما انفتح من مصدره: نجرّب مصدرًا ثانيًا عنده نفس الفصل قبل أي رسالة
      if (switchSource({ row }, startAt ?? 0)) return;
      loadingChapter = null;
      scroll.replaceChildren(chapterError(row, error));
      setChrome(true);
      return;
    }
    if (token !== readerTogetherSection().state.token) return;
    loadingChapter = null;
    const seg = makeSegment(row, pages);
    readerTogetherSection().segs.push(seg);
    scroll.replaceChildren(seg.el);
    observePages();
    const latest = following() && pendingFollow?.chapter === Number(row.number) ? pendingFollow.index : startAt;
    const requested = latest ?? savedPage(row, pages.length);
    const start = Math.min(Math.floor(requested), pages.length - 1);
    requestSegment(seg, start);
    seg.current = start;
    seg.furthest = start;
    enterSegment(seg);
    if (following() && latest != null) {
      followScroll(requested, true, pendingFollow?.chapter === Number(row.number) ? pendingFollow.at : null, Number(row.number));
    } else if (start > 0) {
      requestAnimationFrame(() => {
        jumpTo(start, false);
        toast(`كمّلت من صفحة ${start + 1}`);
      });
    }
  }
  // ‹4› reader/chapter.js: declarations that were here moved with the section above

  /** صار هذا الفصل أمامك: الشريط له، وما بعده يُجهَّز من الآن. */
  function enterSegment(seg) {
    if (readerTogetherSection().state.seg === seg) return;
    if (readerTogetherSection().state.seg) {
      tickActive();
      flushProgress({ leaving: true });
    }
    readerTogetherSection().state.seg = seg;
    stallRecorder?.note('chapter', `دخول ${chapterLabel(seg.row)}`);
    tickActive();
    announce(seg.row);
    tl.focus(seg, seg.current, readerTogetherSection().segs);
    syncTranslateButtons();
    if (!seg.requested) requestSegment(seg, seg.current);
    updateProgress();
    // من أول الفصل لا من آخره: التالي يصل قبل أن تصل إليه
    appendNext(seg);
    trimSegments();
  }
  // ‹5› reader/chapter.js: declarations that were here moved with the section above
  /**
   * صفحة فوقك اكتمل تحميلها فكبرت من ارتفاعها المؤقت إلى الحقيقي: كروم يثبّت ما تقرؤه (scroll anchoring)،
   * وسفاري (آيفون، والـPWA عليه) لا يفعل، فكانت الصفحة التي أمامك تنزاح (قيس: 16072 بكسل في فصل واحد).
   * حيث لا تثبيت أصلي يعوّض القارئ الفرق بنفسه لصفحةٍ كلها فوق موضعك؛ وحيث يوجد لا يضاعفه.
   */
  const nativeAnchoring = globalThis.CSS?.supports?.('overflow-anchor', 'auto') ?? false;
  // ‹6› reader/chapter.js: declarations that were here moved with the section above
  let fingerDown = false;
  let settleTimer = null;
  // ‹7› reader/chapter.js: declarations that were here moved with the section above

  // ───────────────────────── التمرير والتقدّم ─────────────────────────

  let observer = null;
  // Moved to reader/scroll-progress.js (9 declarations; 5 stateful statements stay here in order). Created lazily.
  var readerScrollSection$;
  function readerScrollSection() {
    return (readerScrollSection$ ??= createReaderScroll({
      get observer() { return observer; }, set observer(v) { observer = v; },
      get segById() { return segById; },
      get scroll() { return scroll; },
      get readerTogetherSection() { return readerTogetherSection; },
      get enterSegment() { return enterSegment; },
      get scheduler() { return scheduler; },
      get imageKey() { return imageKey; },
      get loadSlot() { return loadSlot; },
      get tl() { return tl; },
      get tgPage() { return tgPage; },
      get q() { return q; },
      get scrubbing() { return scrubbing; }, set scrubbing(v) { scrubbing = v; },
      get jumpTo() { return jumpTo; },
      get scrubQuietUntil() { return scrubQuietUntil; }, set scrubQuietUntil(v) { scrubQuietUntil = v; },
      get root() { return root; },
      get tickActive() { return tickActive; },
      get sync() { return sync; },
      get ref() { return ref; },
      get ctx() { return ctx; },
      get keyOf() { return keyOf; },
      get reach() { return reach; },
      get writePosition() { return writePosition; },
      get nativeTime() { return nativeTime; },
    }));
  }
  function afterProgress() { return readerScrollSection().afterProgress.apply(this, arguments); }
  function bindScrub() { return readerScrollSection().bindScrub.apply(this, arguments); }
  function flushProgress() { return readerScrollSection().flushProgress.apply(this, arguments); }
  function observePages() { return readerScrollSection().observePages.apply(this, arguments); }
  function updateProgress() { return readerScrollSection().updateProgress.apply(this, arguments); }
  const activeClock = createActiveClock();
  function tickActive() {
    const active = !exited && me() === readingUser && nativeForeground && document.visibilityState === 'visible' && Boolean(readerTogetherSection().state.slots[readerTogetherSection().state.current]?.loaded);
    activeClock.sample(active ? readerTogetherSection().state.seg : null, readerTogetherSection().state.current);
    if (nativeTime && nativeReaderActive !== active) {
      nativeReaderActive = active;
      void setReaderTime(readingOwner, active).catch(() => { nativeReaderActive = null; });
    }
  }
  // ‹2› reader/scroll-progress.js: declarations that were here moved with the section above

  function scrollToFrame(frame, smooth = true) {
    if (!frame) return;
    if (settings.mode === 'paged') {
      frame.scrollIntoView({ behavior: smooth ? 'smooth' : 'instant', inline: 'start', block: 'nearest' });
    } else {
      const top = frame.getBoundingClientRect().top - scroll.getBoundingClientRect().top + scroll.scrollTop;
      scroll.scrollTo({ top, behavior: smooth ? 'smooth' : 'instant' });
    }
  }
  function jumpTo(index, smooth = true) {
    intent.mark(); // تقليب طلبه المستخدم
    scrollToFrame(readerTogetherSection().state.slots[index]?.frame, smooth);
  }

  /** الصفحة التالية أو السابقة بأي طريق: لمس، لوحة مفاتيح، عجلة، زر صوت. في التمرير: شاشة إلا قليلًا، فيبقى سطر يصل ما قبله بما بعده. */
  function turn(step) {
    const { state } = readerTogetherSection();
    if (settings.mode === 'paged') return jumpTo(stepPage(state.current, step, state.slots.length, root.dataset.double === 'true'));
    intent.mark();
    scroll.scrollBy({ top: step * scroll.clientHeight * 0.86, behavior: 'smooth' });
  }
  // أزرار الصوت (أندرويد): تقلّب لمن اختار، وتبقى للصوت لغيره
  var volumeKeys = deps.volumeKeys?.((step) => { if (!readerTogetherSection().state.frameMode) turn(step); });
  volumeKeys?.set(settings.volume === true);

  // ───────────────────────── اللمس ─────────────────────────

  // اللمسة: `tap-gesture.js` يقرر هل هي ضغطة فعلًا (قواعد Android/Mihon) —
  // لا تمرير، ولا لمسةٌ أوقفت تمريرًا، ولا إصبعان
  const intent = createScrollIntent(scroll);
  // حركة يصنعها القارئ لا تُفسد لمسة: موضعها لا يُحسب تمريرًا
  const scrollPos = () => (!intent.user ? 0 : settings.mode === 'paged' ? scroll.scrollLeft : scroll.scrollTop);
  const taps = createTapRecognizer({
    scrollPos,
    doubleTap: () => settings.doubleTapZoom,
    onTap: ({ x, y, target }) => onTap({ clientX: x, clientY: y }, target?.closest?.('.rd-page') ?? null),
    onDoubleTap: ({ x, y, target }) => {
      const frame = target?.closest?.('.rd-page');
      if (frame) openZoom(frame, x, y, 2.2); // حول موضع النقرة
    },
    // ضغطة مطوّلة على كلام بقي أجنبيًا: يُحدَّد ثم يُترجم
    onHold: (step, at) => {
      const frame = at?.target?.closest?.('.rd-page');
      if (step !== 'look') tl.hold(step);
      else if (frame && !readerTogetherSection().state.frameMode) tl.hold(step, { seg: segById(Number(frame.dataset.seg)), index: Number(frame.dataset.index), x: at.x, y: at.y });
    },
  });
  // Moved to reader/touch.js (2 declarations; 11 stateful statements stay here in order). Created lazily.
  var readerTouchSection$;
  function readerTouchSection() {
    return (readerTouchSection$ ??= createReaderTouch({
      get readerTogetherSection() { return readerTogetherSection; },
      get toggleFramePage() { return toggleFramePage; },
      get settings() { return settings; },
      get turn() { return turn; },
      get setChrome() { return setChrome; },
    }));
  }
  function onTap() { return readerTouchSection().onTap.apply(this, arguments); }
  function pointer() { return readerTouchSection().pointer.apply(this, arguments); }
  scroll.addEventListener('scroll', () => {
    if (intent.user) taps.scrolled(performance.now());
    if (!nativeAnchoring) scrollActivity();
  }, { passive: true });
  if (!nativeAnchoring) {
    scroll.addEventListener('touchstart', () => { fingerDown = true; }, { passive: true });
    const lift = (e) => { if (!e.touches?.length) { fingerDown = false; scrollActivity(); } };
    scroll.addEventListener('touchend', lift, { passive: true });
    scroll.addEventListener('touchcancel', lift, { passive: true });
  }
  scroll.addEventListener('scroll', () => {
    if (!tg || !readerTogetherSection().state.seg || !hub?.session?.room.isHost || scrollReportFrame || scrollReportTimer != null) return;
    const delay = Math.max(0, 80 - (performance.now() - lastScrollReport));
    scrollReportTimer = setTimeout(() => {
      scrollReportTimer = null;
      scrollReportFrame = requestAnimationFrame(() => { scrollReportFrame = 0; lastScrollReport = performance.now(); if (readerTogetherSection().state.seg) tgPage(readerTogetherSection().state.seg, readerTogetherSection().state.seg.current ?? 0); });
    }, delay);
  }, { passive: true });
  scroll.addEventListener('pointerdown', (e) => {
    if (e.target.closest('button, a, input')) return;
    taps.down(pointer(e));
  });
  scroll.addEventListener('pointermove', (e) => taps.move(pointer(e)), { passive: true });
  scroll.addEventListener('pointerup', (e) => taps.up(pointer(e)));
  scroll.addEventListener('pointercancel', (e) => taps.cancel(pointer(e)));
  // ‹2› reader/touch.js: declarations that were here moved with the section above
  let lastScrollY = 0;
  scroll.addEventListener(
    'scroll',
    () => {
      const y = settings.mode === 'paged' ? scroll.scrollLeft : scroll.scrollTop;
      // التمرير يُخفي الشريط: القراءة لا تتوقف لتغلقه. إلا التمرير الذي يحدثه سحب دائرة شريط الصفحات (وما يصل
      // منه بعد رفع الإصبع): الأدوات تبقى ظاهرة حتى ينتهي السحب (ملاحظة المالك، 10 نوفمبر)
      if (scrubbing || performance.now() < scrubQuietUntil) { lastScrollY = y; return; }
      if (intent.user && readerTogetherSection().state.chrome && !readerTogetherSection().state.frameMode && Math.abs(y - lastScrollY) > 24) setChrome(false);
      lastScrollY = y;
    },
    { passive: true },
  );

  // Moved to reader/zoom.js (7 declarations; 18 stateful statements stay here in order). Created lazily.
  var readerZoomSection$;
  function readerZoomSection() {
    return (readerZoomSection$ ??= createReaderZoom({
      get q() { return q; },
    }));
  }
  function closeZoom() { return readerZoomSection().closeZoom.apply(this, arguments); }
  function dist() { return readerZoomSection().dist.apply(this, arguments); }
  function layerPoint() { return readerZoomSection().layerPoint.apply(this, arguments); }
  function midOf() { return readerZoomSection().midOf.apply(this, arguments); }
  function openZoom() { return readerZoomSection().openZoom.apply(this, arguments); }
  function paintZoom() { return readerZoomSection().paintZoom.apply(this, arguments); }
  scroll.addEventListener(
    'touchstart',
    (e) => {
      if (!settings.pinchZoom || e.touches.length !== 2) return;
      const frame = e.target.closest('.rd-page');
      if (!frame) return;
      // إصبعان على الصفحة ليسا تكبيرًا: يُفتح فقط حين يتباعدان أو يتقاربان فعلًا
      // (كـScaleGestureDetector في أندرويد) — لا حين يسند أحدٌ الجوال بإصبع ثانٍ
      pinch = { frame, d: dist(e.touches) };
    },
    { passive: true },
  );
  let pinch = null;
  scroll.addEventListener(
    'touchmove',
    (e) => {
      if (!pinch || e.touches.length !== 2) return;
      const d = dist(e.touches);
      if (Math.abs(d / pinch.d - 1) < 0.12) return;
      const frame = pinch.frame;
      pinch = null;
      // من مكان الصفحة نفسه، والإصبعان يكملان التكبير من هنا
      if (openZoom(frame, 0, 0)) readerZoomSection().zoom.pinch = { d, mid: midOf(e.touches) };
    },
    { passive: true },
  );
  scroll.addEventListener('touchend', (e) => {
    if (e.touches.length < 2) pinch = null;
  }, { passive: true });
  const zoomEl = q('rdZoom');
  zoomEl.addEventListener(
    'touchstart',
    (e) => {
      if (e.touches.length === 2) { readerZoomSection().zoom.pinch = { d: dist(e.touches), mid: midOf(e.touches) }; readerZoomSection().zoom.pan = null; readerZoomSection().zoom.tap = null; }
      else if (e.touches.length === 1) {
        readerZoomSection().zoom.pan = layerPoint(e.touches[0].clientX, e.touches[0].clientY);
        readerZoomSection().zoom.tap = { x: e.touches[0].clientX, y: e.touches[0].clientY, at: performance.now() };
      }
    },
    { passive: true },
  );
  window.addEventListener('touchmove', onZoomMove, { passive: true });
  function onZoomMove(e) {
    if (zoomEl.hidden || !readerZoomSection().zoom.base) return;
    if (e.touches.length === 2 && readerZoomSection().zoom.pinch) {
      const d = dist(e.touches);
      const mid = midOf(e.touches);
      Object.assign(readerZoomSection().zoom, zoomAround({ base: readerZoomSection().zoom.base, scale: readerZoomSection().zoom.scale, t: readerZoomSection().zoom.t, from: readerZoomSection().zoom.pinch.mid, to: mid, ratio: d / readerZoomSection().zoom.pinch.d }));
      readerZoomSection().zoom.t = clampSides({ base: readerZoomSection().zoom.base, scale: readerZoomSection().zoom.scale, t: readerZoomSection().zoom.t, view: readerZoomSection().zoom.view });
      readerZoomSection().zoom.pinch = { d, mid };
      paintZoom();
    } else if (e.touches.length === 1 && readerZoomSection().zoom.pan && readerZoomSection().zoom.scale > 1) {
      if (readerZoomSection().zoom.tap && Math.hypot(e.touches[0].clientX - readerZoomSection().zoom.tap.x, e.touches[0].clientY - readerZoomSection().zoom.tap.y) > 10) readerZoomSection().zoom.tap = null;
      const p = layerPoint(e.touches[0].clientX, e.touches[0].clientY);
      readerZoomSection().zoom.t = clampPan({ base: readerZoomSection().zoom.base, scale: readerZoomSection().zoom.scale, t: { x: readerZoomSection().zoom.t.x + p.x - readerZoomSection().zoom.pan.x, y: readerZoomSection().zoom.t.y + p.y - readerZoomSection().zoom.pan.y }, view: readerZoomSection().zoom.view });
      readerZoomSection().zoom.pan = p;
      paintZoom();
    }
  }
  zoomEl.addEventListener('touchend', (e) => {
    if (e.touches.length === 1) {
      // رُفع إصبع من اثنين: الباقي يسحب من حيث هو
      readerZoomSection().zoom.pinch = null;
      readerZoomSection().zoom.pan = layerPoint(e.touches[0].clientX, e.touches[0].clientY);
    } else if (e.touches.length === 0) {
      readerZoomSection().zoom.pinch = null;
      readerZoomSection().zoom.pan = null;
      // نقرتان على الصفحة المكبّرة ترجعانك للقراءة، أيًّا كان ما كبّرها (نقرتان أو إصبعان)
      const tap = readerZoomSection().zoom.tap && performance.now() - readerZoomSection().zoom.tap.at < 250 ? readerZoomSection().zoom.tap : null;
      readerZoomSection().zoom.tap = null;
      if (tap) {
        if (isDoubleTap(readerZoomSection().zoom.lastTap, tap)) { readerZoomSection().zoom.lastTap = null; closeZoom(); return; }
        readerZoomSection().zoom.lastTap = tap;
      }
      // الإفلات قرب الحجم الطبيعي يرجعك للقراءة
      if (readerZoomSection().zoom.scale < 1.08) closeZoom();
      else { readerZoomSection().zoom.t = clampPan({ base: readerZoomSection().zoom.base, scale: readerZoomSection().zoom.scale, t: readerZoomSection().zoom.t, view: readerZoomSection().zoom.view }); paintZoom(); }
    }
  });
  zoomEl.addEventListener('click', (e) => {
    if (e.target === zoomEl) closeZoom();
  });
  // RD1: الكمبيوتر: الصفحة المكبّرة كانت فخًا بالماوس (لا سحب ولا عجلة ولا إغلاق إلا بالإصبع). السحب بالمؤشر، والعجلة
  // تكبّر وتصغّر حول المؤشر، والنقر المزدوج يرجعك للقراءة (والتصغير للحجم الطبيعي كذلك)
  let mouseDrag = null;
  zoomEl.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'mouse' || e.button !== 0 || zoomEl.hidden) return;
    mouseDrag = layerPoint(e.clientX, e.clientY);
    zoomEl.setPointerCapture?.(e.pointerId);
  });
  zoomEl.addEventListener('pointermove', (e) => {
    if (!mouseDrag || e.pointerType !== 'mouse' || readerZoomSection().zoom.scale <= 1) return;
    const p = layerPoint(e.clientX, e.clientY);
    readerZoomSection().zoom.t = clampPan({ base: readerZoomSection().zoom.base, scale: readerZoomSection().zoom.scale, t: { x: readerZoomSection().zoom.t.x + p.x - mouseDrag.x, y: readerZoomSection().zoom.t.y + p.y - mouseDrag.y }, view: readerZoomSection().zoom.view });
    mouseDrag = p;
    paintZoom();
  });
  const endDrag = () => { mouseDrag = null; };
  zoomEl.addEventListener('pointerup', endDrag);
  zoomEl.addEventListener('pointercancel', endDrag);
  zoomEl.addEventListener('wheel', (e) => {
    if (zoomEl.hidden || !readerZoomSection().zoom.base) return;
    e.preventDefault();
    const at = layerPoint(e.clientX, e.clientY);
    Object.assign(readerZoomSection().zoom, zoomAround({ base: readerZoomSection().zoom.base, scale: readerZoomSection().zoom.scale, t: readerZoomSection().zoom.t, from: at, to: at, ratio: Math.exp(-e.deltaY * 0.0015) }));
    if (readerZoomSection().zoom.scale < 1.02) { closeZoom(); return; }
    readerZoomSection().zoom.t = clampPan({ base: readerZoomSection().zoom.base, scale: readerZoomSection().zoom.scale, t: readerZoomSection().zoom.t, view: readerZoomSection().zoom.view });
    paintZoom();
  }, { passive: false });
  zoomEl.addEventListener('dblclick', () => closeZoom());

  // Moved to reader/frame.js (6 declarations; 1 stateful statements stay here in order). Created lazily.
  var readerFrameSection$;
  function readerFrameSection() {
    return (readerFrameSection$ ??= createReaderFrame({
      get readerTogetherSection() { return readerTogetherSection; },
      get root() { return root; },
      get q() { return q; },
      get setChrome() { return setChrome; },
      get el() { return el; },
      get toggleFramePage() { return toggleFramePage; },
      get deps() { return deps; },
      get closeSheet() { return closeSheet; },
      get toast() { return toast; },
      get openSheet() { return openSheet; },
    }));
  }
  function enterFrameMode() { return readerFrameSection().enterFrameMode.apply(this, arguments); }
  function exitFrameMode() { return readerFrameSection().exitFrameMode.apply(this, arguments); }
  function openFrameSend() { return readerFrameSection().openFrameSend.apply(this, arguments); }
  function paintFrame() { return readerFrameSection().paintFrame.apply(this, arguments); }
  function toggleFramePage(index) {
    const slot = readerTogetherSection().state.slots[index];
    if (!slot) return;
    if (readerTogetherSection().state.frame.has(index)) readerTogetherSection().state.frame.delete(index);
    else if (readerTogetherSection().state.frame.size >= MAX_FRAME_PAGES) return void toast(`حدّ الفريم ${countLabel(MAX_FRAME_PAGES, 'page')}`);
    else readerTogetherSection().state.frame.set(index, slot.page);
    paintFrame();
  }
  // ‹2› reader/frame.js: declarations that were here moved with the section above
  // Moved to reader/menu.js (10 declarations; 4 stateful statements stay here in order). Created lazily.
  var readerMenuSection$;
  function readerMenuSection() {
    return (readerMenuSection$ ??= createReaderMenu({
      get settingsWork() { return settingsWork; },
      get openSheet() { return openSheet; },
      get el() { return el; },
      get readerTogetherSection() { return readerTogetherSection; },
      get sheetItem() { return sheetItem; },
      get tl() { return tl; },
      get syncTranslateButtons() { return syncTranslateButtons; },
      get closeSheet() { return closeSheet; },
      get openSourceSheet() { return openSourceSheet; },
      get deps() { return deps; },
      get hub() { return hub; },
      get tg() { return tg; },
      get settings() { return settings; },
      get applySettings() { return applySettings; },
      get jumpTo() { return jumpTo; },
      get ctx() { return ctx; },
      get labelOf() { return labelOf; },
      get sync() { return sync; },
      get ref() { return ref; },
      get keyOf() { return keyOf; },
      get toast() { return toast; },
      get readingOwner() { return readingOwner; },
      get attachTogether() { return attachTogether; },
      get q() { return q; },
    }));
  }
  function openMenu() { return readerMenuSection().openMenu.apply(this, arguments); }
  function openTogetherInvite() { return readerMenuSection().openTogetherInvite.apply(this, arguments); }
  function workNow() { return readerMenuSection().workNow.apply(this, arguments); }
  /** اسم مصدر الفصل؛ صفّ القارئ الذكي الإنجليزي بلا اسم فيُؤخذ من نسخته. */
  function labelOf(row) {
    return row.label || sourceLabel(workNow()?._editions?.find((e) => e.sourceId === row.sourceId)) || null;
  }
  /** نسخ هذا الفصل نفسه (بالرقم) عند مصادر العمل الأخرى. */
  function otherSources(row) {
    const work = workNow();
    const editions = work?._editions ?? [];
    if (!Number.isFinite(row.number) || row.number < 0) return [];
    return editions
      .filter((e) => e.sourceId !== row.sourceId)
      .map((e) => editionRows(work, e.sourceId).find((r) => r.number === row.number))
      .filter(Boolean);
  }
  /** ما يُستبدل تلقائيًا: مرايا الموقع نفسه بنفس مسار الفصل فقط (لا عمل آخر أبدًا). البقية في ورقة المصدر باختيارك. */
  const autoAlternates = (row) => safeAlternates(row, otherSources(row));
  function openSourceSheet() {
    const here = readerTogetherSection().state.row;
    const others = otherSources(here);
    openSheet((body) => {
      body.append(el('h3', null, 'المصدر'));
      const note = el('p', null, others.length ? 'نفس الفصل عند مصادر ثانية. التبديل يكمّل من نفس الصفحة.' : 'هذا الفصل متوفر عند هذا المصدر فقط.');
      note.style.marginBottom = '8px';
      body.append(note);
      body.append(sheetItem('layers', labelOf(here) || 'المصدر الحالي', closeSheet, { pressed: true }));
      for (const r of others) {
        body.append(
          sheetItem('layers', r.label, () => {
            closeSheet();
            const at = readerTogetherSection().state.current;
            void openChapter(r, { startAt: at });
          }),
        );
      }
    });
  }
  // ‹2› reader/menu.js: declarations that were here moved with the section above

  // ───────────────────────── وقفات التمرير (Debug، «إظهار التشخيص» فقط) ─────────────────────────
  // يقيس على جهازك ما يحدث لحظة الوقفة (reader-stalls.js). بلا التشخيص لا يُنشأ ولا يكلّف شيئًا.
  void diagnosticsUi.initialize().then(() => {
    if (exited || !diagnosticsUi.visible()) return;
    stallRecorder = createStallRecorder({ scroll, page: () => ({ index: readerTogetherSection().state.current ?? 0, total: readerTogetherSection().state.pages?.length ?? 0 }) });
    const badge = q('rdStalls');
    badge.hidden = false;
    stallRecorder.onStall((n) => { badge.querySelector('span').textContent = `وقفات ${n}`; });
  }).catch(() => {});
  // Moved to reader/scroll-stalls.js (1 declarations; 1 stateful statements stay here in order). Created lazily.
  var readerScrollStallsSection$;
  function readerScrollStallsSection() {
    return (readerScrollStallsSection$ ??= createReaderScrollStalls({
      get stallRecorder() { return stallRecorder; },
      get openSheet() { return openSheet; },
      get el() { return el; },
      get sheetItem() { return sheetItem; },
      get toast() { return toast; },
    }));
  }
  function openStalls() { return readerScrollStallsSection().openStalls.apply(this, arguments); }

  // Moved to reader/actions.js (3 declarations; 27 stateful statements stay here in order). Created lazily.
  var readerActionsSection$;
  function readerActionsSection() {
    return (readerActionsSection$ ??= createReaderActions({
      get settings() { return settings; },
      get volumeKeys() { return volumeKeys; },
      get stopSettings() { return readerToolbarSection().stopSettings; },
      get exit() { return exit; },
      get openChapters() { return openChapters; },
      get enterFrameMode() { return enterFrameMode; },
      get exitFrameMode() { return exitFrameMode; },
      get openFrameSend() { return openFrameSend; },
      get openMenu() { return openMenu; },
      get openTranslateChoice() { return openTranslateChoice; },
      get openStalls() { return openStalls; },
      get nav() { return nav; },
      get readerTogetherSection() { return readerTogetherSection; },
      get reach() { return reach; },
      get sameRow() { return sameRow; },
      get scrollToFrame() { return scrollToFrame; },
      get openChapter() { return openChapter; },
      get goNext() { return goNext; },
      get q() { return q; },
      get closeSheet() { return closeSheet; },
      get activeTimer() { return activeTimer; },
      get waitRow() { return waitRow; },
      get waitRowTimer() { return waitRowTimer; },
      get engine() { return engine; },
      get settleTimer() { return settleTimer; },
      get stallRecorder() { return stallRecorder; },
      get stopNativeLifecycle() { return stopNativeLifecycle; },
      get nativeTime() { return nativeTime; },
      get readingOwner() { return readingOwner; },
      get sync() { return sync; },
      get activeClock() { return activeClock; },
      get observer() { return observer; },
      get followResize() { return followResize; },
      get followReportTimer() { return followReportTimer; },
      get scrollReportTimer() { return scrollReportTimer; },
      get scrollReportFrame() { return scrollReportFrame; },
      get onKey() { return onKey; },
      get scroll() { return scroll; },
      get onWheel() { return onWheel; },
      get taps() { return taps; },
      get onVisibility() { return onVisibility; },
      get onZoomMove() { return onZoomMove; },
      get deps() { return deps; },
      get tl() { return tl; },
      get tg() { return tg; },
      get unmountStrip() { return unmountStrip; },
      get releaseSurface() { return releaseSurface; },
    }));
  }
  function destroy() { return readerActionsSection().destroy.apply(this, arguments); }
  function pagedStep() { return readerActionsSection().pagedStep.apply(this, arguments); }
  root.addEventListener('click', (e) => {
    const t = e.target.closest('[data-act]');
    if (!t || !root.contains(t)) return;
    readerActionsSection().actions[t.dataset.act]?.(e, t);
  });
  // ‹2› reader/actions.js: declarations that were here moved with the section above
  const onKey = (e) => {
    if (e.key === 'Escape') handleBack();
    if (settings.mode !== 'paged') return;
    const step = pagedStep(e);
    if (!step) return;
    e.preventDefault();
    turn(step);
  };
  document.addEventListener('keydown', onKey);
  let wheelSum = 0;
  let wheelQuietUntil = 0;
  const onWheel = (e) => {
    if (settings.mode !== 'paged' || e.ctrlKey) return;
    e.preventDefault();
    const now = performance.now();
    if (now < wheelQuietUntil) return;
    // لوحة اللمس ترسل دفعات صغيرة متتالية: صفحة لكل 60px متراكمة، ثم هدوء قصير فلا تقفز صفحات بلمسة واحدة
    wheelSum += e.deltaY;
    if (Math.abs(wheelSum) < 60) return;
    const step = wheelSum > 0 ? 1 : -1;
    wheelSum = 0;
    wheelQuietUntil = now + 280;
    turn(step);
  };
  scroll.addEventListener('wheel', onWheel, { passive: false });
  // RD2: العمودي يستجيب للأسهم وPageDown والمسافة فور الفتح بلا نقرة داخله: التركيز على حاوية التمرير نفسها
  scroll.tabIndex = -1;
  try { scroll.focus({ preventScroll: true }); } catch { /* بيئة بلا تركيز */ }
  const onVisibility = () => {
    tickActive();
    if (document.visibilityState === 'hidden') { flushProgress({ final: true }); readerTogetherSection().followMotion.suspend(); }
    else if (followAnchor && following()) readerTogetherSection().followMotion.update(true);
  };
  document.addEventListener('visibilitychange', onVisibility);

  // The chapter render is the critical path. Native usage accounting is not:
  // start loading the chapter first, then attach optional lifecycle telemetry.
  let exited = false;
  let activeTimer = null;
  let waitRow = null;
  let waitRowTimer = null;
  let stopNativeLifecycle = () => {};
  applySettings();
  deps.immersive?.(true);
  // دخلت من بطاقة «قراءة معًا»: الجلسة جاهزة، والقارئ يربط نفسه بها، ويفتح على
  // صفحة المضيف نفسها إن كانت الغرفة متزامنة وبدأت (لا فصل الدعوة القديم)
  attachTogether(hub?.session);
  const follow = tg?.initial() ?? null;
  const followRow = follow ? sequence.find((r) => Number(r.number) === follow.chapter) : null;
  if (followRow) void openChapter(followRow, { startAt: follow.index });
  // من زر «اقرأ مع أصدقائك» في صفحة العمل: الفصل المختار يفتح ثم ورقة الدعوة مباشرة
  else void openChapter(ctx.row);
  if (!followRow && ctx.inviteTogether && hub && !tg) {
    waitRow = setInterval(() => {
      if (exited) { clearInterval(waitRow); return; }
      if (readerTogetherSection().state.row) { clearInterval(waitRow); clearTimeout(waitRowTimer); if (!tg && !exited) openTogetherInvite(); }
    }, 150);
    waitRowTimer = setTimeout(() => clearInterval(waitRow), 15000);
  }

  stopNativeLifecycle = listenFollowForeground((e) => {
    nativeForeground = e?.active !== false;
    tickActive();
    if (e?.active === false) { flushProgress({ final: true }); readerTogetherSection().followMotion.suspend(); }
    else if (followAnchor && following()) readerTogetherSection().followMotion.update(true);
  });
  const followReportTimer = setInterval(() => { if (tg && following() && readerTogetherSection().state.seg && document.visibilityState !== 'hidden') tgPage(readerTogetherSection().state.seg, readerTogetherSection().state.seg.current ?? 0); }, 1000);
  activeTimer = setInterval(() => {
    afterProgress();
    if (document.visibilityState === 'visible') flushProgress();
  }, 5_000);

  /** رجوع أندرويد: الورقة، ثم التكبير، ثم وضع الفريم، ثم الخروج. */
  function handleBack() {
    if (closeSheet() || closeZoom() || exitFrameMode()) return true;
    exit();
    return true;
  }
  function exit() {
    if (exited) return;
    exited = true;
    // الخروج لا يتوقف على شيء: فشل حفظ أو تفكيك كان يترك القارئ معلّقًا وزر الرجوع ميتًا بعدها
    for (const step of [tickActive, () => flushProgress({ final: true }), destroy]) {
      try { step(); } catch (error) { console.warn('[reader] exit step failed', error?.message ?? error); }
    }
    deps.exit();
  }
  // ‹3› reader/actions.js: declarations that were here moved with the section above

  return { root, handleBack, syncStats: () => ({ ...readerTogetherSection().followMotion.stats(), rttMs: hub?.session?.room.clock.rtt ?? null, clockUncertaintyMs: hub?.session?.room.clock.uncertainty ?? null }), destroy: () => !exited && (exited = true, tickActive(), flushProgress(), destroy()) };
}
