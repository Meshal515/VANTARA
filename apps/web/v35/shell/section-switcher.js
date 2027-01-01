// Extracted from shell.js (mountV35) by tools/agent/module-split.mjs factory.
// Closure inputs: stable = destructured once; live = read through ctx getters so reassignments stay visible.
import { SECTIONS } from '../sections.js';
import { createCrossfade, createDock, createLayers } from '../dock.js';
import { pref } from '../../lib/prefs.js';
import { poseHome } from '../home-look.js';

export function createSectionSwitcher(ctx) {
  const { applySection, homeSection, navTo, refreshFriendsHero, renderAllHome, renderHome, restartHero, selectSection } = ctx;
  // live: anime, cinema, currentPage, dockCtl, layers, nearWaiters, q, root, writeSection

  const sectionViews = () => ({ manga: ctx.q('mangaHome'), anime: ctx.q('animeHome'), cinema: ctx.q('cinemaHome') });

  const sectionLayers = () =>
    (ctx.layers ??= createLayers({
      views: sectionViews(),
      host: ctx.q('home'),
      current: ctx.root.dataset.section ?? 'manga',
      label: createCrossfade(ctx.q('brandSection')),
      wordOf: (id) => SECTIONS[id]?.word ?? id.toUpperCase(),
      style: () => pref('look.sections'),
      onEnter: poseHome,
      onStandby: (view, y) => quiet(() => warmFirstScreen(view, y)),
      onSettle: (shown, from) => {
        // سحب أُلغي: الهوية ترجع للقسم الظاهر
        if (ctx.root.dataset.section !== shown) applySection(shown);
        // لا إعادة رسم بعد التبديل: القسم جاهز بمحتواه، وتحديث بياناته يصل من مساراته (المزامنة)
      },
    }));

  /**
   * أغلفة أول شاشة من قسم مجهّز. المتصفح لا يطلب صورة كسولة خارج الشاشة، وبطاقاتنا تنتظر اقترابها (nearViewport)، والقسم
   * المجهّز خارجها: فكان يدخل ببطاقات سوداء تمتلئ أمام العين (بلاغ المالك، 30 ديسمبر 2026).
   */
  function warmFirstScreen(view, y = 0) {
    const box = view.getBoundingClientRect(), wide = globalThis.innerWidth, high = globalThis.innerHeight;
    const level = (r) => r.bottom - box.top > y && r.top - box.top < y + high;
    const inside = (n) => { const r = n.getBoundingClientRect(); return r.height > 0 && level(r) && r.right > box.left && r.left < box.left + wide; };
    // الصفوف أولًا ثم ما في صفوف الشاشة وحدها: كل صف بعيد نائم بذاته، وسؤاله عن صورة فيه يوقظه ويحسبه كله. كانت كل صفوف القسم
    // تُحسب واحدًا واحدًا، 316ms بإبطاء ×4 في منتصف التمرير (31 ديسمبر 2026)
    const rows = [];
    const visit = (n, depth) => { for (const c of n.children) { const r = c.getBoundingClientRect(); if (r.height && !level(r)) continue; if (depth && c.children.length) visit(c, depth - 1); else rows.push(c); } };
    visit(view, 1);
    const lazy = rows.flatMap((row) => [...(row.matches('img[loading="lazy"]') ? [row] : row.querySelectorAll('img[loading="lazy"]'))]).filter((img) => !img.complete && inside(img.parentElement ?? img));
    const waiting = [...(ctx.nearWaiters ?? [])].filter(([node]) => rows.some((row) => row.contains(node)) && inside(node));
    for (const img of lazy) img.loading = 'eager';
    for (const [node, go] of waiting) { ctx.nearWaiters.delete(node); go(); }
  }

  // بعد أن يُسلَّم الإطار الأول للمركّب: هنا يجري العمل الثقيل دون أن يؤخر بدء الحركة
  const afterFirstFrame = (fn) => requestAnimationFrame(() => setTimeout(fn, 0));

  const idle = (fn) => (globalThis.requestIdleCallback ? requestIdleCallback(fn, { timeout: 400 }) : setTimeout(fn, 60));

  /** لا تجهيز والإصبع يمرر: يُؤجَّل حتى يهدأ. و`idle` وحدها تعمل بعد مهلتها ولو كان المعالج مشغولًا بالتمرير. */
  let scrolledAt = -1e9;
  ctx.listen?.(globalThis, 'scroll', () => { scrolledAt = performance.now(); }, { passive: true });
  const quiet = (fn) => idle(() => { if (performance.now() - scrolledAt < 250) setTimeout(() => quiet(fn), 300); else fn(); });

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

  /** هوية القسم بعد الإطار الأول، وفقط إن بقيت الحركة متجهة إليه (سحب أُلغي لا يلبّسه هويته). */
  const dressSoon = (id) => afterFirstFrame(() => {
    const motion = sectionLayers();
    if (ctx.root.dataset.section !== id && (motion.moving ? motion.target === id : motion.section === id)) {
      applySection(id, { keepLabel: true });
    }
  });

  /** ادخل قسمًا: الحركة أولًا، ثم الهوية بعد الإطار الأول، والمحتوى إن لم يُرسم قط. */
  function beginSection(id, run) {
    ctx.dropRestore?.(); // موضع الصفحة السابقة كان يُستعاد ثلاث ثوانٍ بعد الرجوع، فيُطبَّق على القسم الجديد
    const motion = sectionLayers(); // قبل تغيير القسم: الطبقات تبدأ مما كان ظاهرًا
    const fresh = !warmed.has(id);
    if (fresh) renderSection(id); // أول زيارة: المحتوى يجب أن يدخل مع طبقته
    run(motion);
    // السحب لم يُحسم بعد: الهوية (ورمز القسم في الشريط) تتبع الإفلات، لا أول حركة إصبع
    if (!motion.held) dressSoon(id);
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
      onNavigate: (page) => navTo(page, { root: true }),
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
        if (commit) dressSoon(to);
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

  return { HOMES, beginSection, dock, idle, renderSection, sectionLayers, quiet, sectionsOpen, setSectionsOpen, showHome, warmFirstScreen, warmed };
}
