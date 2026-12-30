// Extracted from shell.js (mountV35) by tools/agent/module-split.mjs factory.
// Closure inputs: stable = destructured once; live = read through ctx getters so reassignments stay visible.
import { capabilities as downloadCapabilities } from '../../lib/downloads/index.js';
import { available, browse, scanLatestChapterUpdates } from '../works.js';
import { titlesMatch } from '../../lib/catalog.js';
import { openProfileEditor } from '../profile-editor.js';
import { SECTIONS, readSection } from '../sections.js';
import { fetchAnimeHome } from '../../lib/anime-meta.js';
import { glassDockLayers } from '../page-motion.js';
import { legacyUpdatesAllowed } from '../../lib/update-engine.js';
import { latestGroups } from '../updates-view.js';
import { resolveServerMediaUrl, updateLocalAccount } from '../../lib/residency.js';
import { applyShellAppearance } from '../appearance.js';
import { experienceView, readStructure } from '../experience.js';

export function createExperience(ctx) {
  const { applySection, el, libraryWorks, navTo, openAnimeRef, openCinemaRef, openWork, refreshHomeUpdates, renderAllHome, renderSection, sectionSwitcherSection, sheetItem, showHome, suspendUnifiedOrigin, sync, syncLocalBottomNav, titleOf, toast, workFromRef } = ctx;
  // live: closeSheet, currentPage, dockCtl, downloadsUI, editor, me, openSheet, profile, q, root, together, unifiedDiscover, unifiedView, updatesAskedAt, writeSection

  // ───────────────────────── بنية التجربة (experience.js) ─────────────────────────
  // توحيد المحتوى (`data-content`) يُخفي المبدّل ويُظهر
  // الرئيسية المشتركة. لا شيء هنا يكتب في المكتبة أو التقدم: الرجوع يعيد كل قسم كما تُرك.
  let dockMotion = null;

  let experienceApplied = false;

  /**
   * دمج الكبسولات الثلاث في واحدة (أو فصلها): قياس واحد للحالتين ثم Web Animations على transform وopacity
   * وحدهما، فتبقى الحركة على المؤلِّف بـ120 إطارًا حتى والصفحة مشغولة. لا تحريك لـgap/width/radius.
   */
  function playDockMotion() {
    // خلل «يرتبط ثم يختفي ثم يرجع» (9 نوفمبر): الدمج كان يجعل الكبسولات الحقيقية شفافة وينتظر نسخًا خلفية
    // تُرسم بعد الخمول، فيبقى الشريط بلا سطح لحظات. الآن الشريط بشكله الجديد مرسوم من أول إطار، وحركة
    // واحدة عليه كله (opacity وscale فقط على المؤلِّف): لا لحظة بلا سطح، في الدمج والفصل.
    const nav = ctx.q('bottomNav');
    if (!dockMotion || !nav || nav.hidden) return;
    dockMotion = null;
    ctx.dockCtl?.activate(ctx.currentPage());
    if (document.documentElement.dataset.motion === 'off' || matchMedia?.('(prefers-reduced-motion: reduce)').matches || !nav.animate) return;
    const timing = { duration: 320, easing: 'cubic-bezier(.22,.8,.2,1)' };
    // Glass: opacity على الشريط تعزل زجاجه (الخطة 7.R1)، فالتلاشي نفسه على طبقاته، وscale على الشريط
    const glass = glassDockLayers(nav, 0.35, 1, timing);
    const a = nav.animate(glass ? [{ scale: '0.94' }, { scale: '1' }] : [{ opacity: 0.35, scale: '0.94' }, { opacity: 1, scale: '1' }], timing);
    // بعد الحركة: الدائرة تُوضع من جديد على مركز وجهتها بلا حركة (الشريط تغيّر عرضه)
    if (a) a.onfinish = () => ctx.dockCtl?.repaint?.(true);
  }

  function applyExperience() {
    const view = experienceView(readStructure());
    delete ctx.root.dataset.screens; // «توحيد الشاشات» محذوف (قرار المالك)
    const unified = view.home === 'all';
    const was = ctx.root.dataset.content === 'unified';
    if (unified) ctx.root.dataset.content = 'unified';
    else delete ctx.root.dataset.content;
    if (unified && !was) ctx.dockCtl?.close({ focus: false, instant: true });
    if (unified !== was) applyShellAppearance([ctx.root, document.documentElement]);
    // دمج الكبسولات أو فصلها: يُشغَّل أول ما يظهر الشريط (التبديل يتم من الإعدادات والشريط مخفي هناك)
    // لا عند فتح التطبيق: فقط حين يبدّل المستخدم
    if (unified !== was && experienceApplied) { dockMotion = unified ? 'dock-merge' : 'dock-split'; playDockMotion(); }
    experienceApplied = true;
    ctx.q('brandSectionName').textContent = unified ? 'ALL' : (SECTIONS[ctx.root.dataset.section] ?? SECTIONS.manga).word;
    // الخروج من الموحد: القسم المحفوظ يعود (فتح عمل من الموحد يغيّر data-section مؤقتًا فقط، #323 U-12)
    if (was && !unified && ctx.root.dataset.section !== readSection()) applySection(readSection());
    showHome(ctx.root.dataset.section ?? 'manga');
    // الخروج من الموحد: الإقلاع الموحد لا يرسم أي قسم (#323 U-06)، فالقسم الذي ظهر الآن يُرسم هنا وإلا
    // بقيت رئيسية الأنمي أو السينما فارغة (showPage لا يرسمهما عند الرجوع، وprepareSections يتخطى الحالي).
    if (was && !unified && !sectionSwitcherSection().warmed.has(ctx.root.dataset.section ?? 'manga')) renderSection(ctx.root.dataset.section ?? 'manga');
    // الشريط تغيّر عرضه (المبدّل ظهر أو اختفى): مؤشر الوجهة يُعاد لموضعها بعد التخطيط
    requestAnimationFrame(() => ctx.dockCtl?.activate(ctx.currentPage()));
  }

  // ‹2› stateful statements in between stay in shell.js
  /**
   * الضغط المطوّل على عمل في «آخر المشاهدات»: افتحه، أضفه لمكتبتك (أو هو فيها)، أو أزله من السجل.
   * الإزالة تخفي صف المشاهدة وحده (view.remove): لا تمسّ المكتبة ولا التقدّم ولا تعليم الفصول.
   */
  function openRecentMenu(item) {
    const ref = String(item.ref ?? '');
    if (!ref) return;
    const inLib = sync.rows('library', (r) => r.user_id === ctx.me() && !r.removed && r.series_ref === ref).length > 0;
    const d = { seriesRef: ref, seriesTitle: item.title ?? null, coverUrl: item.cover ?? null, sourceId: null };
    ctx.openSheet((body) => {
      const h = el('h3', null, item.title || 'عمل');
      h.dir = 'auto';
      h.style.marginBottom = '8px';
      body.append(h,
        sheetItem(item.section === 'manga' ? 'book' : 'play', item.section === 'manga' ? 'تابع القراءة' : 'تابع المشاهدة', () => { ctx.closeSheet(); openUnified(item); }),
        inLib
          ? sheetItem('check', 'في مكتبتي', () => ctx.closeSheet(), { pressed: true })
          : sheetItem('plus', 'أضف إلى مكتبتي', () => { ctx.closeSheet(); sync.enqueue('library.add', d); toast('أضيف إلى «أتابعها»'); }),
        sheetItem('close', 'أزل من آخر المشاهدات', () => {
          ctx.closeSheet();
          sync.enqueue('view.remove', { seriesRef: ref });
          toast('أُزيل من آخر المشاهدات');
          renderAllHome({ ifChanged: true });
        }),
      );
    });
  }

  function openUnified(item) {
    suspendUnifiedOrigin();
    if (item.section === 'anime') return openAnimeRef(item.ref, { title: item.title, cover: item.cover });
    if (item.section === 'cinema') return openCinemaRef(item.ref, { title: item.title, cover: item.cover });
    if (ctx.root.dataset.section !== 'manga') {
      ctx.writeSection('manga');
      applySection('manga');
    }
    void openWork(workFromRef(item.ref, item.title, item.cover));
  }

  function browseSection(id) {
    ctx.writeSection(id);
    applySection(id);
    navTo('discover');
  }

  // الرئيسية الموحدة المعتمدة (unified-view.js): القشرة تملك البيانات والتنقل، والعرض هناك
  const unifiedData = { anime: null, cinema: null, series: [], movieUpdates: [], animeUpdates: [], logos: new Map(), asked: false };

  /** شعارات أنمي البنر من مصدر صفحة العمل نفسه (ani.zip ← metahub)، لأول سبعة رائجة فقط. */
  async function loadHeroLogos(trending) {
    const { loadAnimeArt } = await import('../../lib/anime-art.js');
    await Promise.all((trending ?? []).slice(0, 7).map((x) => loadAnimeArt(x.id).then((art) => { if (art?.logo) unifiedData.logos.set(x.id, art.logo); }).catch(() => {})));
  }

  // ‹3› stateful statements in between stay in shell.js
  function loadUnifiedData() {
    if (unifiedData.asked) return;
    unifiedData.asked = true;
    void fetchAnimeHome().then((d) => {
      unifiedData.anime = d;
      // صور جدول البث (خلفية IMDb/fanart) تُطلب مع وصول الجدول لا عند رسم البطاقة، فتكون جاهزة قبل ظهورها
      // الأقرب لـ«الآن» أولًا (اليوم ثم أمس وغدًا): كانت تُطلب بترتيب الأسبوع فتتأخر بطاقات اليوم خلف الأمس
      void import('../../lib/anime-art.js').then(({ loadAnimeArt }) => {
        const t = Date.now();
        const near = [...(d?.week ?? [])].filter((e) => Math.abs(e.airingAt - t) < 36 * 3600_000).sort((a, b) => Math.abs(a.airingAt - t) - Math.abs(b.airingAt - t));
        const ids = [...new Set(near.map((e) => e.id))].slice(0, 12); // داخل سقف كاش الصور (art.js)
        // دفعات صغيرة: لا تزاحم طلبات الصفحة الأولى
        const next = () => { const batch = ids.splice(0, 4); if (batch.length) void Promise.all(batch.map((id) => loadAnimeArt(id).catch(() => null))).then(next); };
        next();
      });
      ctx.unifiedView.refresh();
      ctx.unifiedDiscover.refreshTrending(); // «اكتشف» الظاهر قبل وصول البيانات لا يبقى على «نجهّز الرائج…» (#323 U-05)
      return loadHeroLogos(d?.trending).then(() => ctx.unifiedView.refresh());
    }).catch(() => { unifiedData.asked = false; });
    void import('../../lib/cinema-meta.js').then(({ catalog }) => Promise.all([catalog('movie', 'top'), catalog('series', 'top')]))
      .then(([movie, series]) => {
        unifiedData.cinema = { movie, series };
        ctx.unifiedView.refresh();
        ctx.unifiedDiscover.refreshTrending();
      }).catch(() => {});
  }

  /** تحديثات الأفلام المؤكدة من Update Engine نفسه؛ لا نستنتجها من ترتيب Cinemeta. */
  let movieUpdatesAskedAt = 0;

  async function refreshMovieUpdates({ force = false } = {}) {
    // فتح صفحة التحديثات (force) يجلب الأحدث دائمًا إلا إن جُلب قبل ثوانٍ؛ والرئيسية كل دقيقتين
    if (Date.now() - movieUpdatesAskedAt < (force ? 10_000 : 120_000)) return;
    movieUpdatesAskedAt = Date.now();
    // المصدر نفسه الذي يقرؤه قسما السينما والأنمي (#323 U-03/O-1): حلقات المسلسلات كانت تُستنتج من أول 16
    // مسلسلًا في كتالوج Cinemeta «top» (أشهرها عالميًا لا ما رصده Update Engine)، والأنمي غائب كليًا.
    const [groups, animeGroups] = await Promise.all([latestGroups('cinema', 60).catch(() => null), latestGroups('anime', 60).catch(() => null)]);
    // جلب فشل (الخادم لم يجهز بعد عند الإقلاع): لا يحجب المحاولة التالية دقيقتين
    if (!groups || !animeGroups) movieUpdatesAskedAt = 0;
    const real = (g) => Number.isFinite(g.at) && g.at > 0;
    if (groups) { // Outage: preserve last verified events rather than showing false updates.
      unifiedData.movieUpdates = groups
        .filter((g) => g.kind === 'movie' && /^cinema:[^:]+$/.test(String(g.work ?? '')) && real(g))
        .slice(0, 30)
        .map((g) => ({
          x: { id: String(g.work).slice('cinema:'.length), title: g.title, poster: g.cover, type: 'movie' },
          at: g.at,
          publishedAt: g.publishedAt ?? null,
        }));
      unifiedData.series = groups
        .filter((g) => g.kind === 'episode' && /^cinema:/.test(String(g.work ?? '')) && real(g) && Number.isFinite(g.high))
        .slice(0, 30)
        .map((g) => ({ x: { id: String(g.work).slice('cinema:'.length), title: g.title, poster: g.cover, type: 'series' }, season: g.season ?? 1, episode: g.high, released: g.at }));
    }
    if (animeGroups) {
      unifiedData.animeUpdates = animeGroups
        .filter((g) => g.kind === 'episode' && /^anime:\d+$/.test(String(g.work ?? '')) && real(g))
        .slice(0, 30)
        .map((g) => ({ x: { id: Number(String(g.work).slice('anime:'.length)), title: g.title, poster: g.cover }, episode: g.high, more: g.events?.length ?? 1, at: g.at }));
    }
    if (ctx.currentPage() === 'home' && ctx.root.dataset.content === 'unified') ctx.unifiedView.refreshUpdates();
  }

  // ‹4› stateful statements in between stay in shell.js
  function openTogetherMedia(media) {
    if (!media) return;
    if (media.kind === 'manga') {
      void openWork(workFromRef(media.seriesRef, media.title, media.cover), { readNumber: Number.isFinite(media.chapter) ? media.chapter : null });
    } else if (media.kind === 'anime') {
      // الحلقة التي في الغرفة الآن (قد يكون المضيف انتقل للتالية بعد الدعوة)
      const live = Number(/#(\d+)$/.exec(ctx.together.session?.room.timeline?.media?.key ?? '')?.[1]);
      const episode = Number.isFinite(live) ? live : media.episode;
      openAnimeRef(media.seriesRef, { title: media.title, cover: media.cover, chapter: { number: episode, label: `الحلقة ${episode}` }, play: true });
    } else if (media.kind === 'cinema') {
      const live = Number(/#(\d+)$/.exec(ctx.together.session?.room.timeline?.media?.key ?? '')?.[1]);
      const season = Number(String(media.seriesRef).split(':')[2]) || media.season || null;
      openCinemaRef(media.seriesRef, { title: media.title, cover: media.cover, playAt: { season, episode: Number.isFinite(live) ? live : media.episode } });
    }
  }

  // ‹5› stateful statements in between stay in shell.js
  // مجسّ Latest: صفحات «آخر التحديثات» لكل مصدر وفصول ما صعد فيها منذ المسح السابق.
  // ما يُرى يذهب لـUpdate Engine (عبر محرك الإضافات)، والخادم يقرّر ما الجديد.
  // كان لا يعمل إلا في سكون رئيسية المانجا ويتوقف بمجرد مغادرتها (حتى بفتح «آخر
  // التحديثات» نفسها) ومرة كل 20 دقيقة، فلا يكتمل. المسح الآن تفاضلي رخيص: يعمل
  // ما دام التطبيق ظاهرًا خارج القارئ، كل 10 دقائق، وعند فتح «آخر التحديثات».
  const sweepable = () => legacyUpdatesAllowed('manga') && !document.hidden && ctx.root.isConnected;

  let sweptAt = 0;

  let sweeping = null;

  function sweepLatest({ minGap = 10 * 60_000 } = {}) {
    if (!legacyUpdatesAllowed('manga') || sweeping || !available() || Date.now() - sweptAt < minGap || !sweepable()) return sweeping;
    sweptAt = Date.now();
    sweeping = scanLatestChapterUpdates({ shouldContinue: sweepable }).catch(() => {}).finally(() => {
      sweeping = null;
      ctx.updatesAskedAt = 0;
      setTimeout(() => void refreshHomeUpdates(), 6000);
    });
    return sweeping;
  }

  // ‹6› stateful statements in between stay in shell.js
  function editProfile(start = null) {
    if (ctx.editor?.open) return;
    ctx.editor = openProfileEditor({
      start,
      sync,
      profile: ctx.profile.editable(),
      previewWorks: libraryWorks('all').slice(0, 2).map((w) => ({ title: titleOf(w), cover: w.coverImage?.large || null })),
      openSheet: ctx.openSheet,
      closeSheet: ctx.closeSheet,
      toast,
      onSaved: (fields) => {
        const displayFields = { ...fields };
        if (fields.avatarKey !== undefined) {
          displayFields.avatarKey = fields.avatarKey ? resolveServerMediaUrl(fields.avatarKey, sync.baseUrl) : null;
        }
        if (fields.bannerKey !== undefined) {
          displayFields.bannerKey = fields.bannerKey ? resolveServerMediaUrl(fields.bannerKey, sync.baseUrl) : null;
        }
        ctx.profile.applyLocal(displayFields);
        if (sync.localMode && ctx.me()) {
          const patch = {};
          if (fields.displayName) patch.displayName = fields.displayName;
          if (fields.avatarKey !== undefined) patch.avatarKey = fields.avatarKey;
          if (Object.keys(patch).length) {
            updateLocalAccount(ctx.me(), patch);
            if (sync.user) {
              if (fields.displayName) sync.user.displayName = fields.displayName;
              if (fields.avatarKey !== undefined) sync.user.avatarKey = fields.avatarKey;
            }
            syncLocalBottomNav();
          }
        }
      },
      onClose: () => {
        ctx.editor = null;
      },
    });
  }

  // ‹7› stateful statements in between stay in shell.js
  /** ما تحتاجه قوائم ⋮ في الأقسام: هل يُنزَّل هذا النوع هنا، وكم منه على الجهاز، وفتح ورقة البدء. */
  const downloadsDeps = {
    can: (kind) => (kind === 'manga' ? downloadCapabilities().manga : downloadCapabilities().video),
    count: (ref) => ctx.downloadsUI.count(ref),
    open: (spec) => void ctx.downloadsUI.openDownloadSheet(spec),
    /** على صفحة عمل فُتحت من «على الجهاز»: «تحميل» يعرض ما عليه ويحذف منه. */
    manage: (ref) => void ctx.downloadsUI.manage(ref),
  };

  // ‹8› stateful statements in between stay in shell.js
  /** عمل مانجا من بطاقة رفيق: مرجعك إن كان، وإلا بحث بعناوينه في مصادرنا. */
  async function resolveManga(card) {
    if (card.ref?.startsWith('ext:')) return workFromRef(card.ref, card.title, card.cover);
    if (ctx.root.dataset.section !== 'manga') {
      ctx.writeSection('manga');
      applySection('manga');
      showHome('manga');
    }
    const titles = [card.title, ...(card.titles ?? [])].filter(Boolean);
    for (const t of [...new Set(titles)].slice(0, 3)) {
      try {
        const { items } = await browse({ query: t, keepWestern: true });
        const found = items.find((w) => titles.some((x) => titlesMatch(titleOf(w), x)));
        if (found) return found;
      } catch {
        // المصدر ما ردّ: العنوان التالي
      }
    }
    return null;
  }

  return { applyExperience, browseSection, downloadsDeps, editProfile, loadUnifiedData, openRecentMenu, openTogetherMedia, openUnified, playDockMotion, refreshMovieUpdates, resolveManga, sweepLatest, unifiedData };
}
