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
/** ملف فيه أعمال مشتركة بين أقسامه: مفضلة من المكتبة والسجل، ولاحقًا من المكتبة. */
const list = (user, kind, refs) => refs.map(([ref, title, art], i) => ({ user_id: user, kind, series_ref: ref, series_title: title, cover_url: `/v35/demo/${art}-cover.webp`, member: 1, position: i, updated_at: 100 - i }));
const FAVORITES = [['anime:9820002', 'سمر مع تنين', 'anime2'], ['cinema:tt9830001', 'برج الغروب', 'cinema1'], ['ext:رماد', 'رماد', 'manga3'], ['anime:9820005', 'الطلب الأخير', 'anime5'], ['cinema:tt9830006', 'منار', 'cinema6']];
const LATER = [['anime:9820006', 'حديقة هيبيكي', 'anime6'], ['ext:درب السنابل', 'درب السنابل', 'manga4'], ['cinema:tt9830004', 'صدى الغابة', 'cinema4']];
const PEOPLE = { accounts: [{ user_id: 'qa', username: 'qa', display_name: 'QA', created_at: 1 }, { user_id: 'fr', username: 'layan', display_name: 'ليان', created_at: 2 }], profiles: [{ user_id: 'fr', display_name: 'ليان' }], collections: [...list('qa', 'favorite', FAVORITES), ...list('qa', 'read_later', LATER), ...list('fr', 'favorite', FAVORITES), ...list('fr', 'read_later', LATER)] };
const openMine = async (a) => { await a.run(() => window.__shell.openProfile('qa')); await a.wait(1700); };
const toShelves = async (a, y = 150) => { await a.run((v) => scrollTo({ top: scrollY + document.querySelector('.pf-tabs').getBoundingClientRect().top - v, behavior: 'instant' }), y); await a.wait(500); };
const showTab = (x, id) => x.run((k) => { const t = document.querySelector(`.pf-tab[data-kind="${k}"]`), b = t.closest('.pf-tabs'); b.scrollBy({ left: t.getBoundingClientRect().left - b.getBoundingClientRect().left - 60, behavior: 'instant' }); }, id);
const shelfTab = (id) => (x) => x.tap(`.pf-tab[data-kind="${id}"]`);

const toDoor = async (a) => { await a.run(() => document.querySelector('#worldDiscover .dw-door').click()); await a.wait(2600); };
const toDiscover = async (a) => { await a.run(() => { document.querySelector('[data-act="openDrawer"]')?.click(); document.querySelector('.drawer [data-key="discover"]').click(); }); await a.wait(1600); await a.wait(900); };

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

  filmProfile: { group: 'film', app: { section: 'anime', slow: 6, rows: PEOPLE }, run: async (a) => {
    await openMine(a); await toShelves(a, a.size === 'pc' ? 90 : 120);
    return [await a.see('رحلة الملف الشخصي', async (x) => {
      const tap = async (id) => { await shelfTab(id)(x); await x.wait(910); };
      for (const id of ['list', 'favorite', 'list', 'recent']) await tap(id);
      if (x.size === 'phone') for (const dx of [165, 165, -165, -165]) { await x.swipe([195, 460], dx, 0, { ms: 380 }); await x.wait(620); }
      if (await x.run(() => Boolean(document.querySelector('.pf-tab-box .pf-seal')))) {
        await x.tap('.pf-tab-box:first-child .pf-seal'); await x.wait(700);
        await x.tap('.pf-seal-act'); await x.wait(1100); await x.tap('.pf-seal-act'); await x.wait(900);
        await x.run(() => window.__shell.handleBack());
      }
    }, 500)];
  } },

  // ── «اكتشف» (مقطع المالك، 31 ديسمبر 2026): فتح عمل والرجوع منه، والتصنيف ──
  discoverWork: { group: 'discover', app: { section: 'manga' }, run: async (a) => {
    await toDiscover(a); await toDoor(a);
    const out = [];
    for (const [i, name] of [[0, 'أ'], [2, 'ب']]) {
      await a.run((n) => { const c = document.querySelectorAll('#discoverList .dw-po')[n]; c.scrollIntoView({ block: 'center', behavior: 'instant' }); c.dataset.judge = n; }, i); await a.wait(500);
      out.push(await a.see(`اكتشف: فتح عمل من غلافه (${name})`, (x) => x.tap(`#discoverList .dw-po[data-judge="${i}"]`), 1000)); await a.wait(700);
      out.push(await a.see(`اكتشف: رجوع إلى بطاقته (${name})`, back, 900)); await a.wait(500);
    }
    return out;
  } },
  discoverWide: { group: 'discover', app: { section: 'manga' }, run: async (a) => {
    await toDiscover(a);
    const at = (sel) => a.run((s) => document.querySelector(s).scrollIntoView({ block: 'center', behavior: 'instant' }), sel);
    await at('#worldDiscover .dw-because-head'); await a.wait(500);
    const out = [await a.see('اكتشف: المشهد العريض إلى العمل', (x) => x.tap('#worldDiscover .dw-because-head'), 1000), (await a.wait(700), await a.see('اكتشف: رجوع من المشهد العريض', back, 900))];
    await a.wait(500); await at('#worldDiscover .dw-door'); await a.wait(500);
    out.push(await a.see('اكتشف: فتح تصنيف', (x) => x.tap('#worldDiscover .dw-door'), 1000), (await a.wait(700), await a.see('اكتشف: رجوع من التصنيف', back, 900)));
    return out;
  } },
  discoverSearch: { group: 'discover', app: { section: 'manga' }, run: async (a) => {
    await toDiscover(a);
    const out = [await a.see('اكتشف: فتح البحث', (x) => x.tap('#worldDiscover .dw-find-open'), 1000), (await a.wait(700), await a.see('البحث: رجوع إلى اكتشف', back, 900))];
    await a.wait(500); await a.run(() => document.querySelector('#worldDiscover .dw-fan').scrollIntoView({ block: 'center', behavior: 'instant' })); await a.wait(500);
    out.push(await a.see('اكتشف: اختر لي', (x) => x.tap('#worldDiscover .dw-dice .dw-btn--go, #worldDiscover .dw-fan ~ * .dw-btn--go'), 500), (await a.wait(3200), await a.see('اختر لي: رجوع', back, 900)));
    return out;
  } },
  filmSearch: { group: 'film', app: { section: 'manga', slow: 6 }, run: async (a) => {
    await toDiscover(a);
    return [await a.see('اكتشف والبحث', async (x) => { for (let i = 0; i < 2; i++) { await x.tap('#worldDiscover .dw-find-open'); await x.wait(1500); await back(x); await x.wait(1000); } }, 300)];
  } },
  /** المسار نفسه في مقطع المالك، متصلًا (FILM=1). */
  filmDiscover: { group: 'film', app: { section: 'manga', slow: 6 }, run: async (a) => {
    await toDiscover(a);
    const show = (sel, n) => a.run(([s, i]) => { const c = document.querySelectorAll(s)[i]; for (const x of document.querySelectorAll('[data-judge]')) delete x.dataset.judge; c.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' }); c.dataset.judge = 'now'; }, [sel, n]);
    await show('#worldDiscover .dw-door', 0); await a.wait(400);
    return [await a.see('رحلة اكتشف', async (x) => {
      const go = async (sel, n, stay = 1300) => { for (let i = 0; i < 60 && !await a.run(([q, k]) => document.querySelectorAll(q).length > k && !document.querySelector('.page.active .skeleton, .page.active .dw-sk'), [sel, n]); i++) await x.wait(100); await show(sel, n); await x.wait(300); await x.tap('[data-judge="now"]'); await x.wait(stay); }, leave = async () => { await back(x); await x.wait(900); };
      await go('#worldDiscover .dw-door', 0); await go('#discoverList .dw-po', 0); await leave(); await go('#discoverList .dw-po', 2); await leave(); await leave();
      await go('#worldDiscover .dw-because-head', 0); await leave();
    }, 300)];
  } },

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
  // ── الملف الشخصي ──
  profile: { group: 'profile', app: { section: 'anime', rows: PEOPLE }, run: async (a) => {
    await openMine(a); await toShelves(a);
    const out = [];
    for (const [id, name] of [['list', 'ملفي: آخر المشاهدات إلى مكتبتي'], ['favorite', 'ملفي: مكتبتي إلى المفضلة'], ['recent', 'ملفي: المفضلة إلى آخر المشاهدات']]) { await showTab(a, id); await a.wait(200); out.push(await a.see(name, shelfTab(id), 700)); await a.wait(400); }
    await showTab(a, 'list'); await a.wait(200);
    out.push(await a.see('ملفي: اختيار ثانٍ في منتصف الأول', async (x) => { await shelfTab('list')(x); await x.wait(90); await shelfTab('favorite')(x); }, 800));
    if (a.size === 'phone') { await a.wait(400); await showTab(a, 'list'); await a.wait(200); out.push(await a.see('ملفي: لمسة تمسك الحركة ثم ترتفع', async (x) => { await shelfTab('list')(x); await x.wait(60); await x.swipe([200, 500], 0, 0, { ms: 60 }); }, 700)); }
    return out;
  } },
  profileSwipe: { group: 'profile', app: { section: 'anime', rows: PEOPLE }, only: 'phone', run: async (a) => {
    await openMine(a); await toShelves(a);
    const from = [200, 420], one = await a.see('ملفي سحبًا: التالي', (x) => x.swipe(from, 190, 0, { ms: 300 }), 700);
    await a.wait(400);
    const two = await a.see('ملفي سحبًا: السابق', (x) => x.swipe(from, -190, 0, { ms: 300 }), 700);
    await a.wait(400);
    const three = await a.see('ملفي: سحبة قصيرة ترجع', (x) => x.swipe(from, 60, 0, { ms: 260, hold: 140 }), 700);
    await a.wait(300); await toShelves(a, -260);
    return [one, two, three, await a.see('ملفي نازلًا: سحب إلى التالي', (x) => x.swipe([200, 500], 190, 0, { ms: 300 }), 800)];
  } },
  profileVisitor: { group: 'profile', app: { section: 'cinema', rows: PEOPLE }, run: async (a) => {
    await a.run(() => window.__shell.openProfile('fr')); await a.wait(1700); await toShelves(a);
    await showTab(a, 'later'); await a.wait(200);
    return [await a.see('ملف صديق: المفضلة إلى لاحقًا', shelfTab('later'), 700)];
  } },
  profileSeal: { group: 'profile', app: { section: 'anime', rows: PEOPLE }, run: async (a) => {
    await openMine(a); await toShelves(a, 220);
    const one = await a.see('العين: الشرح في مكانه', (x) => x.tap('.pf-tab-box:first-child .pf-seal'), 500);
    const two = await a.see('العين تصير قفلًا', (x) => x.tap('.pf-seal-act'), 700);
    return [one, two, await a.see('إغلاق الشرح', (x) => x.run(() => window.__shell.handleBack()), 400)];
  } },
  profileOpen: { group: 'profile', app: { section: 'anime', rows: PEOPLE }, run: async (a) => {
    const one = await a.see('فتح ملفي', (x) => x.run(() => window.__shell.openProfile('qa')), 1500);
    await a.wait(400); await back(a); await a.wait(900);
    return [one, await a.see('فتحه ثانية', (x) => x.run(() => window.__shell.openProfile('qa')), 1200)];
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
