// انتقالات قاضي الوصل: كل سيناريو يفتح التطبيق مرة ويحكم على انتقال أو أكثر. تُشغَّل من transition-judge.mjs.
const goTo = (id) => (a) => a.tap(`#bottomNav .nav[data-page="${id}"]`);
const back = (a) => a.run(() => window.__shell.handleBack());
const down = async (a, y) => { await a.run((v) => scrollTo({ top: v, behavior: 'instant' }), y); await a.wait(500); };
/** افتح المبدّل (خارج النافذة المحكوم عليها) ثم احكم على الاختيار وحده. في الكمبيوتر الأقسام في الشريط الجانبي. */
async function pick(a, id, name, ms = 760, opts) {
  if (a.size === 'pc') return a.see(name, (x) => x.tap(`.drawer-section[data-arg="${id}"]`), ms, opts);
  await a.tap('#sectionSwitch');
  await a.wait(620);
  return a.see(name, (x) => x.tap(`#secOpt-${id}`), ms, opts);
}
const W = 390;

export const SCENES = {
  // ── ما يثبت القاضي نفسه: لا يصرخ على ساكنة ولا على تمرير، ويمسك عيب «المتوسّع» المعروف في 507e6921 ──
  still: { group: 'proof', app: { section: 'cinema' }, run: async (a) => [await a.see('ساكنة: السينما', () => {}, 900)] },
  stillManga: { group: 'proof', app: { section: 'manga' }, run: async (a) => [await a.see('ساكنة: المانجا', () => {}, 900)] },
  scroll: { group: 'proof', app: { section: 'cinema' }, only: 'phone', run: async (a) => [await a.see('تمرير عادي', (x) => x.swipe([200, 640], 0, -360, { ms: 380 }), 700, { scroll: true })] },
  hero: { group: 'proof', app: { section: 'cinema', appearance: { home: 'calm' } }, only: 'phone', run: async (a) => [await a.see('سحب بنر السينما «المتوسّع»', (x) => x.swipe('.xb-stage', 210, 0, { ms: 260 }), 900)] },

  // ── الأقسام ──
  secOpen: { group: 'section', app: { section: 'cinema' }, only: 'phone', run: async (a) => [
    await a.see('فتح مبدّل الأقسام', (x) => x.tap('#sectionSwitch'), 620),
    await a.see('إغلاقه بلا اختيار', (x) => x.tap('#secOpt-cinema'), 620),
  ] },
  secTap: { group: 'section', app: { section: 'cinema' }, run: async (a) => [
    await pick(a, 'anime', 'سينما إلى أنمي'), (await a.wait(500), await pick(a, 'manga', 'أنمي إلى مانجا')), (await a.wait(500), await pick(a, 'cinema', 'مانجا إلى سينما')),
  ] },
  secUp: { group: 'section', app: { section: 'manga' }, run: async (a) => [
    await pick(a, 'anime', 'مانجا إلى أنمي'), (await a.wait(500), await pick(a, 'cinema', 'أنمي إلى سينما')), (await a.wait(500), await pick(a, 'manga', 'سينما إلى مانجا')),
  ] },
  secSwipe: { group: 'section', app: { section: 'cinema' }, only: 'phone', run: async (a) => [
    await a.see('سحب: سينما إلى أنمي', (x) => x.swipe('#sectionSwitch', -170, 0, { ms: 260 }), 700),
    (await a.wait(500), await a.see('سحب: أنمي إلى سينما', (x) => x.swipe('#sectionSwitch', 170, 0, { ms: 260 }), 700)),
    (await a.wait(500), await a.see('سحب قصير يُلغى', (x) => x.swipe('#sectionSwitch', -70, 0, { ms: 260, hold: 120 }), 700)),
  ] },
  secLibrary: { group: 'section', app: { section: 'cinema' }, only: 'phone', run: async (a) => {
    await goTo('library')(a); await a.wait(1200);
    const one = await pick(a, 'anime', 'من مكتبتي: سينما إلى أنمي');
    await a.wait(400); await goTo('library')(a); await a.wait(1200);
    return [one, await a.see('من مكتبتي سحبًا: أنمي إلى سينما', (x) => x.swipe('#sectionSwitch', 170, 0, { ms: 260 }), 760)];
  } },
  secSearch: { group: 'section', app: { section: 'anime' }, only: 'phone', run: async (a) => {
    await goTo('search')(a); await a.wait(1400);
    return [await pick(a, 'cinema', 'من البحث: أنمي إلى سينما')];
  } },
  secScrolled: { group: 'section', app: { section: 'cinema' }, run: async (a) => {
    await down(a, 620);
    const one = await pick(a, 'anime', 'نازلًا: سينما إلى أنمي');
    await a.wait(500);
    return [one, await pick(a, 'cinema', 'راجعًا إلى سينما نازلة')];
  } },
  secSwipeScrolled: { group: 'section', app: { section: 'cinema' }, only: 'phone', run: async (a) => {
    await down(a, 620); await pick(a, 'anime', 'تجهيز'); await a.wait(500);
    return [await a.see('سحبًا إلى سينما نازلة', (x) => x.swipe('#sectionSwitch', 170, 0, { ms: 260 }), 800)];
  } },
  secQuick: { group: 'section', app: { section: 'manga' }, only: 'phone', run: async (a) => {
    await a.tap('#sectionSwitch'); await a.wait(620);
    return [await a.see('اختيار ثانٍ في منتصف الأول', async (x) => { await x.tap('#secOpt-anime'); await x.wait(140); await x.run(() => document.getElementById('sectionSwitch').click()); await x.wait(440); await x.tap('#secOpt-cinema'); }, 900)];
  } },
  secCold: { group: 'section', app: { section: 'manga', settle: 500 }, run: async (a) => [await pick(a, 'anime', 'بعد الإقلاع فورًا: مانجا إلى أنمي', 1500), await pick(a, 'cinema', 'بعد الإقلاع: أنمي إلى سينما', 1500)] },
  secCalm: { group: 'section', app: { section: 'cinema', appearance: { home: 'calm' } }, run: async (a) => [await pick(a, 'anime', 'المتوسّع: سينما إلى أنمي'), (await a.wait(500), await pick(a, 'manga', 'المتوسّع: أنمي إلى مانجا'))] },

  /** فيلم قبل/بعد: رحلة كاملة كما فعلها المالك (FILM=1). */
  filmSection: { group: 'film', app: { section: 'cinema', slow: 6, scale: 2 }, only: 'phone', run: async (a) => [await a.see('رحلة الأقسام', async (x) => {
    for (const id of ['anime', 'manga', 'cinema']) { await x.tap('#sectionSwitch'); await x.wait(700); await x.tap(`#secOpt-${id}`); await x.wait(950); }
    await x.swipe('#sectionSwitch', -200, 0, { ms: 380 }); await x.wait(800);
    await x.swipe('#sectionSwitch', 200, 0, { ms: 380 }); await x.wait(500);
  }, 300)] },

  // ── تبويبات الشريط ──
  tabs: { group: 'tabs', app: { section: 'cinema' }, only: 'phone', run: async (a) => {
    const out = [];
    for (const [id, name] of [['library', 'الرئيسية إلى مكتبتي'], ['search', 'مكتبتي إلى بحث'], ['settings', 'بحث إلى حسابي'], ['home', 'حسابي إلى الرئيسية']]) { out.push(await a.see(name, goTo(id), 800)); await a.wait(700); }
    return out;
  } },
  tabsAnime: { group: 'tabs', app: { section: 'anime' }, only: 'phone', run: async (a) => {
    const out = [];
    for (const [id, name] of [['library', 'أنمي: الرئيسية إلى مكتبتي'], ['home', 'أنمي: مكتبتي إلى الرئيسية'], ['search', 'أنمي: الرئيسية إلى بحث'], ['home', 'أنمي: بحث إلى الرئيسية']]) { out.push(await a.see(name, goTo(id), 800)); await a.wait(700); }
    return out;
  } },
  tabsManga: { group: 'tabs', app: { section: 'manga' }, only: 'phone', run: async (a) => {
    const out = [];
    for (const [id, name] of [['library', 'مانجا: الرئيسية إلى مكتبتي'], ['home', 'مانجا: مكتبتي إلى الرئيسية'], ['search', 'مانجا: الرئيسية إلى بحث'], ['home', 'مانجا: بحث إلى الرئيسية']]) { out.push(await a.see(name, goTo(id), 800)); await a.wait(700); }
    return out;
  } },
  libTabs: { group: 'tabs', app: { section: 'anime' }, run: async (a) => {
    await (a.size === 'pc' ? a.tap('.drawer-item[data-key="library"]') : goTo('library')(a)); await a.wait(1300);
    const tab = (n) => (x) => x.tap(`#animeLibrary .library-tab:nth-child(${n}), #libraryTabs .library-tab:nth-child(${n})`);
    return [await a.see('مكتبتي: تبويب الكل', tab(1), 700), await a.see('مكتبتي: تبويب أتابعها', tab(2), 700), await a.see('مكتبتي: آخر المشاهدات', tab(3), 700)];
  } },

  // ── الدرج والإعدادات ──
  drawer: { group: 'drawer', app: { section: 'anime' }, only: 'phone', run: async (a) => {
    const open = (x) => x.tap('#home .header [data-act="openDrawer"]');
    const one = await a.see('فتح الدرج', open, 700);
    const two = await a.see('إغلاق الدرج', (x) => x.tap('.drawer-mobile-close'), 700);
    await open(a); await a.wait(700);
    const three = await a.see('الدرج إلى الإعدادات', (x) => x.tap('.drawer-item[data-key="settings"]'), 900);
    await a.wait(400);
    const four = await a.see('رجوع من الإعدادات', back, 800);
    await a.wait(300); await open(a); await a.wait(700);
    return [one, two, three, four, await a.see('الدرج إلى مكتبتي', (x) => x.tap('.drawer-item[data-key="library"]'), 900)];
  } },
  settings: { group: 'settings', app: { section: 'cinema' }, run: async (a) => {
    await (a.size === 'pc' ? a.tap('.drawer-item[data-key="settings"]') : goTo('settings')(a)); await a.wait(1000);
    const out = [await a.see('الإعدادات إلى المظهر', (x) => x.tap('#settings [data-cat="appearance"]'), 1100)];
    await a.wait(600);
    out.push(await a.see('رجوع من المظهر', back, 800)); await a.wait(400);
    for (const [cat, name] of [['alerts', 'الإشعارات'], ['sync', 'المزامنة']]) { out.push(await a.see(`الإعدادات إلى ${name}`, (x) => x.run((c) => document.querySelector(`#settings [data-cat="${c}"]`).click(), cat), 800)); await a.wait(400); out.push(await a.see(`رجوع من ${name}`, back, 800)); await a.wait(300); }
    return out;
  } },

  // ── الأعمال (يفتحها ويغلقها القاضي؛ إصلاحها عند غيره) ──
  workCinema: { group: 'work', app: { section: 'cinema' }, run: async (a) => [await a.see('فتح عمل سينما', (x) => x.run(() => window.__open('series', 1)), 1200), (await a.wait(500), await a.see('رجوع من عمل سينما', back, 800))] },
  workAnime: { group: 'work', app: { section: 'anime' }, run: async (a) => [await a.see('فتح عمل أنمي', (x) => x.run(() => window.__open('anime', 2)), 1200), (await a.wait(500), await a.see('رجوع من عمل أنمي', back, 800))] },
  workManga: { group: 'work', app: { section: 'manga' }, run: async (a) => [await a.see('فتح عمل مانجا', (x) => x.run(() => window.__open('manga', 2)), 1200), (await a.wait(500), await a.see('رجوع من عمل مانجا', back, 800))] },

  // ── الترويسة والشريط مع التمرير ──
  dockScroll: { group: 'scroll', app: { section: 'cinema' }, only: 'phone', run: async (a) => [
    await a.see('نزول: الترويسة والشريط يصغر', (x) => x.swipe([W / 2, 640], 0, -420, { ms: 340 }), 900, { scroll: true }),
    await a.see('صعود: يرجعان', (x) => x.swipe([W / 2, 260], 0, 420, { ms: 340 }), 900, { scroll: true }),
  ] },
  libScroll: { group: 'scroll', app: { section: 'anime' }, only: 'phone', run: async (a) => {
    await goTo('library')(a); await a.wait(1200);
    return [await a.see('مكتبتي: نزول', (x) => x.swipe([W / 2, 640], 0, -300, { ms: 300 }), 900, { scroll: true }), await a.see('مكتبتي: صعود', (x) => x.swipe([W / 2, 300], 0, 340, { ms: 300 }), 900, { scroll: true })];
  } },

  // ── الأوراق والنوافذ والبحث والناس ──
  sheets: { group: 'sheets', app: { section: 'anime' }, run: async (a) => {
    await (a.size === 'pc' ? a.tap('.drawer-item[data-key="library"]') : goTo('library')(a)); await a.wait(1300);
    const open = await a.see('فتح قائمة العمل من مكتبتي', (x) => x.tap('#library [aria-haspopup], #library .ah-cw-more, #library [aria-label*="خيارات"], #library [aria-label*="المزيد"]'), 800);
    await a.wait(300);
    return [open, await a.see('إغلاقها', back, 700)];
  } },
  search: { group: 'sheets', app: { section: 'anime' }, only: 'phone', run: async (a) => {
    await goTo('search')(a); await a.wait(1300);
    const type = await a.see('كتابة بحث', async (x) => { await x.tap('#search input, #discover input'); await x.wait(120); await x.page.keyboard.type('سيف', { delay: 60 * x.slow }); }, 1300);
    return [type, await a.see('مسح البحث', (x) => x.run(() => { const i = document.activeElement; i.value = ''; i.dispatchEvent(new Event('input', { bubbles: true })); }), 900)];
  } },
  people: { group: 'people', app: { section: 'cinema' }, run: async (a) => {
    const go = async (key) => { if (a.size === 'phone') { await a.tap('.page.active [data-act="openDrawer"]'); await a.wait(700); } };
    await go();
    const one = await a.see('إلى الملف الشخصي', (x) => x.tap('#drawerMe'), 1100);
    await a.wait(500);
    const two = await a.see('رجوع من الملف', back, 800);
    await a.wait(400); await go();
    const three = await a.see('إلى الأصدقاء', (x) => x.tap('.drawer-item[data-key="friends"]'), 1000);
    await a.wait(400);
    return [one, two, three, await a.see('رجوع من الأصدقاء', back, 800)];
  } },
};
