/**
 * مسرح رحلة التصميم (23 ديسمبر 2026): يُحقن في الصفحة ويرسم بوحدات التطبيق وأساليبه نفسها، ببيانات ثابتة بلا شبكة.
 * تستعمله رحلة المحاكي، ويصلح في أي متصفح. كل دالة تُرسل للصفحة كما هي: لا تعتمد على شيء خارجها.
 */

/** البنر الموحّد وحده فوق الشاشة. يسجّل كل إطار أثناء اللمس، ويرجع مكان وسطه بوحدة CSS. */
export async function mountBanner() {
  const { createUnifiedView } = await import('/v35/unified-view.js');
  const art = (h) => 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="200" height="300"><rect width="200" height="300" fill="hsl(${h} 50% 40%)"/></svg>`);
  const el = (t, c, v) => { const n = document.createElement(t); if (c) n.className = c; if (v != null) n.textContent = v; return n; };
  const stage = el('div', 'v35');
  document.getElementById('designStage')?.remove(); // رحلة سقطت قبل أن تُغلق مسرحها
  stage.id = 'designStage';
  stage.style.cssText = 'position:fixed;inset:0;z-index:2147483000;overflow:auto;background:#000';
  const host = el('div');
  // ما تحت المسرح لا يُرسم: جدار الترحيب يتحرك خلف البنر، ولا يجتمعان في التطبيق، وعلى محاكٍ بلا كرت شاشة ينزل الرسم إلى إطار في
  // الثانية فلا تصل حركة الإصبع إلى الصفحة أصلًا (31 ديسمبر 2026)
  stage.append(el('style', null, '#root { display: none !important }'), host);
  document.body.append(stage);
  const seen = (window.__banner = { opened: 0, peeked: 0, followed: 0, view: null });
  const works = ['A', 'B', 'C'].map((title, i) => ({ id: i + 1, title, poster: art(i * 110), score: 8, genres: [] }));
  seen.view = createUnifiedView({ el, glyph: () => '', reducedMotion: () => false,
    data: { continue: () => [], animeHome: () => ({ trending: works, week: [] }), cinema: () => ({ movie: [], series: [] }), mangaPopular: () => [], mangaRecent: () => [], mangaUpdates: () => [], seriesUpdates: () => [], movieUpdates: () => [] },
    open: { browse() {}, anime() { seen.opened += 1; }, manga() {}, cinema() {} } });
  seen.view.mount(host);
  const cards = () => [...host.querySelectorAll('.uv-rc')];
  // البنر يلفّ وحده، وأمر اللمس يبدأ متأخرًا على محاكٍ بطيء: تُقاس السحبة من العمل الذي نزل عليه الإصبع
  host.addEventListener('pointerdown', () => { seen.at = cards().findIndex((c) => c.classList.contains('on')); }, { capture: true });
  const watch = () => {
    if (!stage.isConnected) return;
    const x = (n) => new DOMMatrix(getComputedStyle(n).transform).m41;
    const on = host.querySelector('.uv-rc.on');
    // الإصبع على البنر: الطبقات تتحرك بلا حركة مبرمجة
    if (on && host.querySelector('.uv-hinfo').classList.contains('flowing') && !on.getAnimations().length) {
      seen.followed = Math.max(seen.followed, Math.abs(x(on)));
      seen.peeked = Math.max(seen.peeked, ...cards().filter((c) => c !== on && getComputedStyle(c).visibility === 'visible').map((c) => Number(getComputedStyle(c).opacity)));
    }
    requestAnimationFrame(watch);
  };
  requestAnimationFrame(watch);
  await new Promise((r) => setTimeout(r, 500));
  const r = host.querySelector('.uv-reel').getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2, dpr: devicePixelRatio };
}

/** بنر المانجا وحده، بوحدته وأساليبه. يسجّل أبعد مسافة مشاها الغلاف الأوسط مع الإصبع، وكم مرة فُتح عمل. */
export async function mountMangaBanner() {
  const { createMangaBanner } = await import('/v35/shell/manga-banner.js');
  const art = (h) => 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="200" height="300"><rect width="200" height="300" fill="hsl(${h} 50% 40%)"/></svg>`);
  const el = (t, c, v) => { const n = document.createElement(t); if (c) n.className = c; if (v != null) n.textContent = v; return n; };
  const stage = el('div', 'v35');
  document.getElementById('designStage')?.remove(); // رحلة سقطت قبل أن تُغلق مسرحها
  stage.id = 'designStage';
  for (const k of ['homeAnime', 'homeCinema']) stage.dataset[k] = 'cinematic';
  stage.dataset.homeManga = 'gallery';
  stage.dataset.section = 'manga';
  stage.style.cssText = 'position:fixed;inset:0;z-index:2147483000;overflow:auto;background:#000';
  stage.innerHTML = '<section class="mg-hero" data-k="hero"><div class="mg-amb" data-k="heroAmb"></div><div class="mg-stage" data-k="heroTrack"></div><div class="mg-copy" data-k="heroCopy"></div></section>';
  stage.append(el('style', null, '#root { display: none !important }')); // كما في mountBanner
  document.body.append(stage);
  const q = (k) => stage.querySelector(`[data-k="${k}"]`);
  const state = { heroIndex: 0, heroTimer: null, heroItems: [0, 1, 2, 3, 4].map((i) => ({ id: i + 1, title: `W${i}`, genres: [], cover: art(i * 70) })) };
  const seen = (window.__manga = { opened: 0, followed: 0, state });
  const banner = createMangaBanner({ STATUS_AR: {}, el, genreAr: (g) => g, titleOf: (w) => w.title, openWork: () => { seen.opened += 1; }, currentPage: () => 'home', q, root: stage, state, libraryEntry: () => null, descriptorOf: (w) => ({ seriesRef: String(w.id) }), sync: { enqueue() {} }, toast() {},
    mountImage: async (host, w) => { const img = el('img'); img.src = w.cover; host.append(img); return w.cover; } });
  q('heroTrack').append(...state.heroItems.map((w, i) => banner.heroCoverNode(w, i)));
  banner.bindHero();
  banner.heroPosition(false);
  const watch = () => {
    if (!stage.isConnected) return;
    const middle = q('heroTrack').querySelector('[data-pos="0"]'), flowing = q('heroCopy').classList.contains('flowing');
    // بلاغ المالك (30 ديسمبر): اسم العمل القديم كان يخفت مع الإصبع ثم يرجع كاملًا لحظة الرفع، والأزرار تختفي وترجع
    if (flowing) {
      const name = (n) => Number(getComputedStyle(n.querySelector('.hero-name')).opacity), rows = [...q('heroCopy').children];
      seen.fading ??= rows.find((n) => !n.inert);
      const now = name(seen.fading);
      seen.low = Math.min(seen.low ?? 1, now);
      seen.flash = Math.max(seen.flash ?? 0, now - seen.low);
      seen.buttons = Math.min(seen.buttons ?? 1, rows.reduce((sum, n) => sum + Number(getComputedStyle(n.querySelector('.mg-acts')).opacity), 0));
    } else seen.fading = null, seen.low = 1;
    if (flowing && !middle.getAnimations().length) seen.followed = Math.max(seen.followed, Math.abs(new DOMMatrix(getComputedStyle(middle).transform).m41 + 103));
    requestAnimationFrame(watch);
  };
  requestAnimationFrame(watch);
  await new Promise((r) => setTimeout(r, 500));
  const r = q('heroTrack').getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2, dpr: devicePixelRatio };
}

/** الأوسط على الشاشة فعلًا: ما تحت وسط البنر هو الغلاف الذي يقوله العدّاد. */
export function readMangaBanner() {
  const { opened, followed, state, flash = 0, buttons = 1 } = window.__manga;
  const r = document.querySelector('#designStage .mg-stage').getBoundingClientRect();
  const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)?.closest('.mg-cover');
  return { on: state.heroIndex, middle: Number(top?.dataset.i ?? -1), opened, followed, flash, buttons, dragging: !!document.querySelector('#designStage .flowing') };
}

export function closeMangaBanner() {
  clearInterval(window.__manga.state.heroTimer);
  clearTimeout(window.__manga.state.heroCopyTimer);
  document.getElementById('designStage').remove();
}

/** إقلاع التطبيق انتهى: 30 إطارًا متتاليًا بلا تعثر (حتى 20 ث). يرجع كم انتظر. */
export async function quietPage() {
  const start = performance.now();
  let last = start, calm = 0;
  while (calm < 30 && performance.now() - start < 20_000) {
    await new Promise((r) => requestAnimationFrame(r));
    const now = performance.now();
    calm = now - last < 60 ? calm + 1 : 0;
    last = now;
  }
  return Math.round(performance.now() - start);
}

export function readBanner() {
  const { opened, peeked, followed, at } = window.__banner;
  const on = [...document.querySelectorAll('#designStage .uv-rc')].findIndex((c) => c.classList.contains('on'));
  const left = [...document.querySelectorAll('#designStage .uv-rc')].filter((c) => c.style.transform || c.style.opacity).length;
  return { on, at, opened, peeked, followed, left };
}

export function closeBanner() {
  window.__banner.view.destroy();
  document.getElementById('designStage').remove();
}

/** بطاقات الأنمي في صف واحد بأسماء مختلفة الطول، وسطر «تابع» باسم إنجليزي، و«إذا عجبك هذا»، وصف فصل عشري. */
export async function measureLayout() {
  const { renderLook } = await import('/v35/work-looks.js');
  const stage = document.createElement('div');
  stage.className = 'v35';
  stage.dataset.section = 'anime';
  stage.dir = 'rtl';
  stage.style.cssText = 'position:fixed;inset:0;z-index:2147483000;overflow:auto;background:#000';
  const card = (title) => `<button class="an-card"><span class="an-poster"></span><span class="an-card-title" dir="auto">${title}</span><span class="an-card-meta"><span>2024</span></span></button>`;
  stage.innerHTML = `<div class="an-strip">${card('Frieren: Beyond Journey’s End')}${card('Gintama')}${card('Attack on Titan Final')}</div><div class="wl wl-screen"></div>
    <section id="detail"><div class="mw-ch"><button class="mw-ch-open"><span class="n" dir="ltr">262.5</span><span class="t"><b>الفصل 262.5</b></span></button></div></section>`;
  document.body.append(stage);
  renderLook('screen', stage.querySelector('.wl'), {
    m: { id: 1, title: 'T', recommendations: [{ id: 2, title: 'Hyouka', year: 2012 }], relations: [] }, glyph: () => '<svg></svg>', meta: [], genres: [], facts: [], characters: [{ name: 'A' }],
    point: { episode: 1, resume: true }, label: 'تابع الحلقة 1', total: 2, progressText: 'شاهدت 0 من 2', seenRatio: 0, lineDone: '0',
    epTitle: () => 'I Was Still a Third-Year Middle School Student', epOverview: () => null, still: () => ({ src: '', still: true, fallbacks: [] }), seen: () => false, minutes: () => '24 د',
  });
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  const text = (n) => { const g = document.createRange(); g.selectNodeContents(n); return g.getBoundingClientRect(); };
  const box = (n) => n.getBoundingClientRect();
  const lines = [...stage.querySelectorAll('.wl-go small bdi')].map((n) => Math.round(box(n).top));
  const num = stage.querySelector('.mw-ch .n');
  const out = {
    metaTops: [...new Set([...stage.querySelectorAll('.an-card-meta')].map((n) => Math.round(box(n).top)))],
    headingEdges: [...new Set([...stage.querySelectorAll('.wl-h h2')].map((n) => Math.round(innerWidth - box(n).right)))],
    lines, numberOverflow: Math.round(Math.max(text(num).right - box(num).right, box(num).left - text(num).left)),
  };
  stage.remove();
  return out;
}

/** «الموسم أولًا»: صفحة عمل كاملة من createCinema، ثم اختيار الموسم الثالث. */
export async function openSeasons() {
  const KEY = 'vantara.appearance.v1';
  const saved = localStorage.getItem(KEY);
  const host = document.createElement('div');
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  try {
    localStorage.setItem(KEY, JSON.stringify({ style: { cinema: 'series' }, accent: {} }));
    const { createCinema } = await import('/v35/cinema.js');
    const art = (h) => 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="320" height="180"><rect width="320" height="180" fill="hsl(${h} 50% 40%)"/></svg>`);
    host.className = 'v35';
    host.dataset.section = 'cinema';
    host.style.cssText = 'position:fixed;inset:0;z-index:2147483000;overflow:auto;scrollbar-width:none;background:#000';
    host.innerHTML = '<main class="cinema-page" data-stage="cinema"></main>';
    document.body.append(host);
    const el = (t, c, v) => { const n = document.createElement(t); if (c) n.className = c; if (v != null) n.textContent = v; return n; };
    const inside = { cinema: '[data-stage="cinema"]', cinemaBody: '#cinemaBody', cinemaEpisodes: '#cinemaEpisodes', cinemaSources: '#cinemaSources', cinemaSimilar: '#cinemaSimilar', cinemaPlay: '#cinemaPlay' };
    const episodes = (s, n) => Array.from({ length: n }, (_, i) => ({ n: i + 1, title: `Episode ${i + 1}`, released: 1, thumb: art(s * 70 + i) }));
    const work = { id: 'tt9999901', type: 'series', title: 'Journey', year: 2020, poster: art(10), background: art(20), genres: [], seasons: [4, 12, 6].map((n, i) => ({ n: i + 1, episodes: episodes(i + 1, n) })), _sourceCopy: { sourceId: 'journey', url: '/', title: 'Journey' } };
    const cinema = createCinema({ q: (id) => host.querySelector(inside[id] ?? `#${id}`), el, toast() {}, showPage() {}, currentPage: () => 'cinema', openSheet() {}, closeSheet() {} });
    // المحاكي المزدحم أبطأ من مهلة ثابتة: ننتظر النتيجة نفسها، وما لم يحدث خلال 15 ث عطل حقيقي
    const until = async (done) => { const end = performance.now() + 15_000; while (!done() && performance.now() < end) await wait(100); };
    // كعب كل موسم بصورته واسمه: تُرى حين تُفك
    const shown = (c) => { const i = c.querySelector('.cn-sp-pic .cn-img'), b = c.querySelector('.cn-sp-box').getBoundingClientRect(); return Boolean(i?.complete && i.naturalWidth > 0 && Number(getComputedStyle(i).opacity) > 0.5 && b.width > 20 && b.height > 100); };
    await cinema.openWork(work);
    await until(() => { const all = [...host.querySelectorAll('.cn-sp')]; return all.length === 3 && all.every(shown); });
    const cards = [...host.querySelectorAll('.cn-sp')], shelf = host.querySelector('.cn-sp-shelf');
    const name = () => shelf.querySelector('.active .cn-sp-open b')?.textContent.trim();
    const box = (c) => c.querySelector('.cn-sp-box').getBoundingClientRect(), still = () => !shelf.classList.contains('turning');
    const before = { cards: cards.length, images: cards.filter(shown).length, words: cards.map((c) => Number(getComputedStyle(c.querySelector('.cn-sp-side')).opacity) > 0.5), wide: cards.map((c) => box(c).width > 120) };
    // التبديل: العلبة تتسع والصورة خلفها بمقاسها. أكبر فرق في عرض الصورة عن مقاسها طوال الحركة
    const full = cards[2].querySelector('.cn-sp-pic').offsetWidth;
    let stretch = 0, frames = 0;
    const watch = () => { stretch = Math.max(stretch, Math.abs(cards[2].querySelector('.cn-sp-pic').getBoundingClientRect().width - full) / full); frames += 1; if (!still() || frames < 3) requestAnimationFrame(watch); };
    cards[2].click();
    requestAnimationFrame(watch);
    await until(() => still() && host.querySelectorAll('.cn-ep').length === 6);
    await wait(500);
    const third = { title: name(), action: host.querySelector('#cinemaPlay span')?.textContent, episodes: host.querySelectorAll('.cn-ep').length, stretch: Number(stretch.toFixed(3)), opened: box(cards[2]).width > 120, closed: box(cards[0]).width < 80 };
    // السحب على الرف يفتح الموسم المجاور، والسحبة القصيرة لا تبدّل
    const send = (type, x) => shelf.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 71, pointerType: 'touch', isPrimary: true, button: type === 'pointerdown' ? 0 : -1, clientX: x, clientY: 200 }));
    const swipe = async (by) => { const x = innerWidth * 0.7; send('pointerdown', x); for (let i = 1; i <= 6; i += 1) { send('pointermove', x + by * (i / 6)); await wait(30); } await wait(120); send('pointerup', x + by); };
    await swipe(-20);
    await wait(300);
    const stayed = name();
    await swipe(-120);
    await until(() => name() === 'الموسم الثاني' && still());
    const drag = { stayed, landed: name() };
    await wait(300);
    const fits = (c) => { const r = box(c); return r.left >= -1 && r.right <= innerWidth + 1; };
    return { ...before, drag, ...third, same: cards.every((c) => c.isConnected), onScreen: cards.every(fits), sideways: host.scrollWidth - host.clientWidth, overflow: [...host.querySelectorAll('.cn-detail-body *')].filter((n) => { const b = n.getBoundingClientRect(); return b.width && (b.right > innerWidth + 1 || b.left < -1) && !n.closest('.cn-sp-box, .cn-sp-words, .cn-strip, .cn-sw-onward'); }).map((n) => String(n.className)).slice(0, 5) };
  } finally {
    host.remove();
    if (saved === null) localStorage.removeItem(KEY); else localStorage.setItem(KEY, saved);
  }
}

/**
 * فتح عمل والمعالج مشغول ببنائه (مقطع المالك، 31 ديسمبر 2026: القديمة بقيت ظاهرة تحت الجديدة 0.4 ث ثم اختفت فجأة). المقياس ما
 * يراه: الستار يتحرك من اللمسة نفسها (`dimming` واحد. كان صفرًا حتى مساء 31 ديسمبر 2026: كل شيء ينتظر البناء، فقال «في شيء يضغط على
 * الدخول السلس»)، ويكمل من حيث وصل بلا عودة إلى الوراء (كان نصف التعتيم يعود كاملًا لحظة قبل الانتقال: وميض)، وعليه حركة جارية واحدة
 * دائمًا (اثنتان لا يسرّعهما المحرك)، وآخرها ستار كامل.
 */
export async function openingUnderLoad() {
  const { pageIn, pageOut, pressPage, readyGate } = await import('/v35/page-motion.js');
  const host = document.createElement('div');
  host.className = 'v35';
  host.style.cssText = 'position:fixed;inset:0;z-index:2147483000;overflow:hidden;background:#000';
  host.innerHTML = '<section class="page active" style="display:block;min-height:100vh;background:#fff"></section><section class="page" style="min-height:100vh;background:#123"></section>';
  document.body.append(host);
  const [old, next] = host.children, frame = () => new Promise(requestAnimationFrame);
  const busy = (ms) => { const end = performance.now() + ms; while (performance.now() < end); };
  const running = () => (host.querySelector('.page-veil')?.getAnimations() ?? []).filter((a) => a.playState === 'running').length;
  try {
    await frame();
    const t0 = performance.now(), painted = pressPage(old);
    if (!painted) return { still: true };
    await painted;
    const answered = Math.round(performance.now() - t0), dimming = running();
    const depth = () => Number(getComputedStyle(host.querySelector('.page-veil') ?? old).opacity);
    const gate = readyGate(2000);
    pageOut(old, { gate: gate.promise });
    old.classList.remove('active'); next.classList.add('active');
    pageIn(next, { gate: gate.promise });
    busy(60); // بناء الصفحة أقصر من التعتيم: تبدأ الثانية والأولى لم تنته
    gate.ready();
    await gate.promise;
    await Promise.resolve();
    let most = running();
    // إلى أين تذهب الحركة الجارية: على محاكٍ بطيء تنتهي كلها بين إطارين، فلا تُقرأ من شفافية لحظة
    const reach = () => Number((host.querySelector('.page-veil')?.getAnimations() ?? []).find((a) => a.playState === 'running')?.effect.getKeyframes().at(-1).opacity ?? 0);
    let cover = reach(), deep = 0, back = 0;
    busy(200);
    for (let i = 0; i < 40 && host.querySelector('.page-veil'); i += 1) { const d = depth(); back = Math.max(back, deep - d); deep = Math.max(deep, d); most = Math.max(most, running()); cover = Math.max(cover, reach()); await frame(); }
    await new Promise((r) => setTimeout(r, 700));
    return { answered, dimming, most, cover, back: Number(back.toFixed(2)), left: host.querySelectorAll('.page-veil').length, clean: old.className === 'page' && next.className === 'page active' };
  } finally { host.remove(); }
}

/** صفوف الإضافات في رئيسية السينما: بلا اختيار لا يُضاف شيء، والمختار يُرى بعد كل الأقسام. إضافة بديلة، والتخزين حقيقي. */
export async function addonRows() {
  const { createCinemaHome } = await import('/v35/cinema/home.js');
  const { catalogKey, writeAddonRows } = await import('/lib/addon-rows.js');
  const account = 'design-journey';
  const el = (t, c, v) => { const n = document.createElement(t); if (c) n.className = c; if (v != null) n.textContent = v; return n; };
  const stage = el('div', 'v35');
  stage.dataset.section = 'cinema';
  stage.style.cssText = 'position:fixed;inset:0;z-index:2147483000;overflow:auto;background:#000';
  const host = el('div', 'cinema-page');
  stage.append(host);
  document.body.append(stage);
  let asked = 0;
  const addon = { key: 'journey', name: 'Journey', protocol: 'stremio', enabled: true, catalogs: [{ type: 'movie', id: 'top', name: 'Journey Movies' }] };
  const runtime = { ready: Promise.resolve(), registry: { list: () => [addon] }, adapter: () => ({ catalog: async () => { asked += 1; return [1, 2, 3].map((n) => ({ id: `tt000000${n}`, type: 'movie', name: `Movie ${n}` })); } }) };
  const rail = (title, items, card) => { const s = el('section', 'cn-rail'); const strip = el('div', 'cn-strip'); strip.append(...items.map((m) => card(m))); s.append(el('h2', null, title), strip); return s; };
  const view = createCinemaHome({ HERO_FULL_BLEED: false, billboard: () => el('div'), chart: () => el('div'), continueCard: () => el('i'), continuing: () => [], deps: { sync: { user: { userId: account } }, currentPage: () => 'home', addonRuntime: async () => runtime }, el, genreGrid: () => el('div', 'journey-genres'), homeLists: () => ({}), openDiscover() {}, openLibrary() {}, openList() {}, posterCard: (m) => el('button', 'cn-poster', m.title), q: () => host, rail, shelf: () => [], slim: (x) => x, button: (c, t) => el('button', c, t), state: { kind: 'all', hero: {}, updates: [] } });
  try {
    writeAddonRows(account, []);
    const off = view.renderHome({ movies: [], series: [] });
    const without = { rows: off.querySelectorAll('.cn-addon-rows').length, asked };
    const saved = writeAddonRows(account, [catalogKey('journey', 'movie', 'top')]);
    const on = view.renderHome({ movies: [], series: [] });
    await new Promise((r) => setTimeout(r, 1200));
    const cards = [...on.querySelectorAll('.cn-addon-row .cn-poster')];
    const r = cards[0]?.getBoundingClientRect();
    return { without, saved, order: [...on.children].slice(-3).map((n) => n.className), cards: cards.length, title: on.querySelector('.cn-addon-row h2')?.textContent, shown: Boolean(r && r.width > 20 && r.height > 5), asked };
  } finally {
    view.stopAddonRows();
    writeAddonRows(account, []);
    localStorage.removeItem(`vantara.cinema.addonRows.v1:${account}`);
    stage.remove();
  }
}

/** بنر الرئيسية الحقيقي في القشرة: ما يراه المستخدم منه ومن الترويسة الآن. */
export function readHome() {
  const root = document.querySelector('.v35'), section = root.dataset.section;
  const [hero, scene, front] = { manga: ['.mg-hero', '.mg-stage', '.mg-lift'], anime: ['.ah-hero', '.ah-art', '.ah-lift'], cinema: ['.cn-bill', '.cn-bill-stage', '.cn-bill-lift'] }[section].map((s) => document.querySelector(s));
  const header = document.querySelector('#home > .header'), menu = header.querySelector('.header-start .icon-btn'), box = menu.getBoundingClientRect();
  const look = (n) => { const c = n && getComputedStyle(n); return c ? { opacity: Number(c.opacity), transform: c.transform } : null; };
  const acts = [...(hero?.querySelectorAll('.cn-bill-actions button, .hl-acts button, .mg-acts button') ?? [])].map((b) => b.getBoundingClientRect()).filter((r) => r.width);
  const x = box.left + box.width / 2, y = box.top + box.height / 2;
  return {
    section, style: root.dataset[{ anime: 'homeAnime', cinema: 'homeCinema', manga: 'homeManga' }[section]], scrollY: Math.round(scrollY), dpr: devicePixelRatio, height: innerHeight, width: innerWidth,
    hero: hero ? Math.round(hero.getBoundingClientRect().height) : 0, scene: look(scene), front: look(front),
    cover: Boolean(document.querySelector('.cn-bill.is-cover .cn-bill-art:not(.flow-off) .cn-bill-img.loaded')),
    title: section === 'manga' ? document.querySelector('.mg-copy .hero-name')?.textContent ?? null : null,
    inset: Math.max(0, screen.height - innerHeight),
    acts: acts.length ? { left: Math.round(Math.min(...acts.map((r) => r.left))), right: Math.round(Math.max(...acts.map((r) => r.right))) } : null,
    header: { bottom: Math.round(header.getBoundingClientRect().bottom), background: getComputedStyle(header).backgroundColor, button: getComputedStyle(menu).backgroundColor },
    menu: { x, y, reachable: Boolean(document.elementFromPoint(x, y)?.closest('button') === menu) },
  };
}

/** ما تحت البنر بأساليب التطبيق نفسه: خط أزرار القشرة الظاهرة، وبطاقة غلاف باسم قصير، وبطاقة «تابع القراءة». */
export function readHomeRows() {
  const root = document.querySelector('.v35');
  const face = (n) => getComputedStyle(n).fontFamily.split(',')[0].replace(/["']/g, '').trim();
  const want = face(root);
  const wrongFont = [...root.querySelectorAll('button')].filter((b) => b.textContent.trim() && b.getBoundingClientRect().width && face(b) !== want && face(b) !== 'Inter').slice(0, 5).map((b) => [b.className, face(b)]);
  document.getElementById('designStage')?.remove();
  const stage = document.createElement('div');
  stage.id = 'designStage';
  stage.className = 'v35';
  stage.dataset.section = 'manga';
  stage.dir = 'rtl';
  stage.style.cssText = 'position:fixed;inset:0;z-index:2147483000;overflow:auto;background:#000';
  stage.innerHTML = `<div id="mangaHome"><div id="homeSections">
    <section class="section"><div class="card-strip card-strip--covers"><article class="work-card"><div class="work-card-frame"><div class="poster"></div></div><div class="work-title" dir="auto">Berserk</div><div class="work-meta">الفصل 33</div><div class="work-facts"></div></article></div></section>
    <section class="section"><div class="card-strip card-strip--resume"><article class="work-card"><div class="work-card-frame"><div class="poster"></div></div><div class="work-title" dir="auto">Berserk</div><div class="work-meta">الفصل 33</div><div class="work-facts"></div><div class="work-when">آخر قراءة أمس</div><span class="work-go">x</span></article></div></section></div></div>`;
  document.body.append(stage);
  const box = (s) => stage.querySelector(s).getBoundingClientRect();
  const go = box('.card-strip--resume .work-go'), card = box('.card-strip--resume .work-card');
  return {
    celebration: Boolean(document.querySelector('.vcele')), wrongFont,
    gap: Math.round(box('.card-strip--covers .work-meta').top - box('.card-strip--covers .work-title').bottom),
    book: go.width >= 32 && go.left >= card.left && go.right <= card.right && go.bottom <= card.bottom,
  };
}
