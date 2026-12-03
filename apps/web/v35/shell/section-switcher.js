// Extracted from shell.js (mountV35) by tools/agent/module-split.mjs factory.
// Closure inputs: stable = destructured once; live = read through ctx getters so reassignments stay visible.
import { SECTIONS } from '../sections.js';
import { createCrossfade, createDock, createLayers } from '../dock.js';

export function createSectionSwitcher(ctx) {
  const { applySection, homeSection, navTo, refreshFriendsHero, renderAllHome, renderHome, restartHero, selectSection } = ctx;
  // live: anime, cinema, currentPage, dockCtl, layers, q, root, writeSection

  const sectionViews = () => ({ manga: ctx.q('mangaHome'), anime: ctx.q('animeHome'), cinema: ctx.q('cinemaHome') });

  const sectionLayers = () =>
    (ctx.layers ??= createLayers({
      views: sectionViews(),
      host: ctx.q('home'),
      current: ctx.root.dataset.section ?? 'manga',
      label: createCrossfade(ctx.q('brandSection')),
      wordOf: (id) => SECTIONS[id]?.word ?? id.toUpperCase(),
      onSettle: (shown, from) => {
        // سحب أُلغي: الهوية ترجع للقسم الظاهر
        if (ctx.root.dataset.section !== shown) applySection(shown);
        // لا إعادة رسم بعد التبديل: القسم جاهز بمحتواه، وتحديث بياناته يصل من مساراته (المزامنة)
      },
    }));

  // بعد أن يُسلَّم الإطار الأول للمركّب: هنا يجري العمل الثقيل دون أن يؤخر بدء الحركة
  const afterFirstFrame = (fn) => requestAnimationFrame(() => setTimeout(fn, 0));

  const idle = (fn) => (globalThis.requestIdleCallback ? requestIdleCallback(fn, { timeout: 400 }) : setTimeout(fn, 60));

  /** ارسم رئيسية القسم بمحتواها (تحديث «آخر المشاهدات» وما شابه). */
  function renderSection(id) {
    warmed.add(id);
    if (id === 'anime') ctx.anime.show();
    else if (id === 'cinema') ctx.cinema.show();
    else {
      for (const snapshot of homeSection().homeSnapshots.values()) snapshot.refresh();
      refreshFriendsHero();
      renderHome();
      restartHero();
    }
  }

  /** أقسام رُسمت مرة: لا تحتاج رسمًا قبل الانتقال إليها، فمحتواها باقٍ في مكانه. */
  const warmed = new Set();

  /** جهّز الأقسام الأخرى: رسم أول مرة لما لم يُرسم، ثم تخطيطها مخفية. */
  function prepareSections() {
    if (ctx.currentPage() !== 'home' || ctx.root.dataset.content === 'unified') return;
    sectionLayers().prepare();
    for (const id of ['manga', 'anime', 'cinema']) if (!warmed.has(id) && id !== ctx.root.dataset.section) renderSection(id);
  }

  /** ادخل قسمًا: الحركة أولًا، ثم الهوية بعد الإطار الأول، والمحتوى إن لم يُرسم قط. */
  function beginSection(id, run) {
    const motion = sectionLayers(); // قبل تغيير القسم: الطبقات تبدأ مما كان ظاهرًا
    const fresh = !warmed.has(id);
    if (fresh) renderSection(id); // أول زيارة: المحتوى يجب أن يدخل مع طبقته
    run(motion);
    // الهوية بعد الإطار الأول، وفقط إن بقيت الحركة متجهة لهذا القسم (سحب أُلغي قبلها لا يلبّسه هويته)
    afterFirstFrame(() => {
      if (ctx.root.dataset.section !== id && (motion.moving ? motion.target === id : motion.section === id)) {
        applySection(id, { keepLabel: true });
      }
    });
  }  // لوحة المفاتيح تقصّر نافذة WebView فيصعد كل ما هو مثبت بالأسفل. الشريط يبقى في مكانه من الشاشة

  // ‹2› stateful statements in between stay in shell.js
  let standbyTimer = 0;

  const sleepSoon = (ms) => {
    clearTimeout(standbyTimer);
    standbyTimer = setTimeout(() => { if (!ctx.dockCtl?.isOpen() && !ctx.layers?.moving) ctx.layers?.unprepare(); }, ms);
  };

  const dock = () =>
    (ctx.dockCtl ??= createDock({
      bar: ctx.q('bottomNav'),
      scrim: ctx.q('dockScrim'),
      current: ctx.root.dataset.section ?? 'manga',
      onPrepare: () => {
        clearTimeout(standbyTimer);
        prepareSections();
      },
      // أُغلق بلا اختيار: الأقسام المجهّزة ترجع لنومها بعد هدوء الحركة
      onClose: () => sleepSoon(600),
      onNavigate: (page) => navTo(page),
      onDragStart: (to) => {
        if (ctx.currentPage() !== 'home' || !SECTIONS[to]?.ready) return;
        beginSection(to, (motion) => motion.drag(to, 0));
      },
      onDrag: (to, p) => {
        if (ctx.currentPage() === 'home' && ctx.layers?.moving) ctx.layers.drag(to, p);
      },
      onDragEnd: (to, commit) => {
        // لمسة بلا سحب: تفتح المبدّل غالبًا؛ وإلا تنام الأقسام بعد قليل
        if (!to) return sleepSoon(1500);
        if (ctx.currentPage() !== 'home') {
          if (commit) selectSection(to);
          return;
        }
        if (!ctx.layers?.moving) return;
        if (commit) ctx.writeSection(to);
        ctx.layers.release(commit);
      },
    }));

  function setSectionsOpen(open) {
    if (open) dock().open();
    else dock().close();
  }

  const sectionsOpen = () => ctx.dockCtl?.isOpen() ?? false;

  // ‹3› stateful statements in between stay in shell.js
  const HOMES = { manga: 'mangaHome', anime: 'animeHome', cinema: 'cinemaHome' };

  /** رئيسية القسم وحدها ظاهرة؛ وفي توحيد المحتوى الرئيسية المشتركة بدلها كلها. */
  function showHome(id) {
    const all = ctx.root.dataset.content === 'unified';
    for (const [section, home] of Object.entries(HOMES)) ctx.q(home).hidden = all || section !== id;
    const shared = ctx.q('allHome');
    if (shared) {
      shared.hidden = !all;
      // خارج الرئيسية (الإعدادات): البناء يؤجَّل لحين الرجوع إليها (showPage يرسمها)، فلا يثقل اللمسة
      if (all && ctx.currentPage() === 'home') renderAllHome({ ifChanged: true });
    }
  }

  return { HOMES, beginSection, dock, idle, renderSection, sectionLayers, sectionsOpen, setSectionsOpen, showHome, warmed };
}
