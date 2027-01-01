/**
 * مسرح «المظهر» و«رئيسيتي» (30 ديسمبر 2026): الاستوديوهان بوحدات التطبيق وأساليبه، والمعاينة إطار حي حقيقي. كل دالة تُرسل
 * للصفحة كما هي: لا تعتمد على شيء خارجها.
 */
/** «المظهر»: متى ظهر عمل المعاينة للعين، وهل صوره مفكوكة وفنه داخل الشاشة، وكم إطارًا بقي بعد المغادرة. */
export async function openLook({ visibleSrc, shotMs = 0 }) {
  const visible = eval(visibleSrc);
  const { renderAppearanceStudio } = await import('/v35/settings/appearance-studio.js');
  const { releaseLivePreview } = await import('/v35/live-preview/index.js');
  const { glyph } = await import('/v35/icons.js');
  const el = (t, c, v) => { const n = document.createElement(t); if (c) n.className = c; if (v != null) n.textContent = v; return n; };
  document.getElementById('designStage')?.remove();
  const stage = el('div', 'v35'); stage.id = 'designStage';
  stage.style.cssText = 'position:fixed;inset:0;z-index:2147483000;overflow:auto;background:#000';
  document.body.append(stage);
  const heap = () => Math.round((performance.memory?.usedJSHeapSize ?? 0) / 1048576);
  const before = heap();
  const start = performance.now();
  renderAppearanceStudio(stage, { el, glyph, toast() {}, patchAppearance() {}, apply() {}, section: 'anime', account: 'journey', wide: false });
  const frame = stage.querySelector('iframe');
  const art = () => [...(frame.contentDocument?.images ?? [])].filter((i) => i.src.includes('/v35/demo/geometry-') && i.complete && i.naturalWidth > 0 && i.getBoundingClientRect().width > 40);
  let ms = null;
  while (performance.now() - start < 25_000) {
    if (stage.querySelector('.lp-wait')?.hidden && art().length && visible(frame)) { ms = Math.round(performance.now() - start); break; }
    await new Promise((r) => setTimeout(r, 50));
  }
  const open = heap();
  const names = [...stage.querySelectorAll('.ls-opt-name')].filter(visible).map((n) => n.textContent);
  if (shotMs) await new Promise((r) => setTimeout(r, shotMs));
  window.__leaveLook = async () => { releaseLivePreview(); stage.remove(); await new Promise((r) => setTimeout(r, 1500)); return { frames: document.querySelectorAll('iframe.lp-frame').length, heap: heap() }; };
  return { ms, heap: { before, open }, names, art: art().length };
}
export const leaveLook = () => window.__leaveLook();

/** «المظهر» بتخزين في الذاكرة، فالاختيار يغيّر المعاينة ولا يمس الجهاز. يُغلق بـ`leaveLook`. يرجع مستطيل المعاينة وكم شكلًا في كل أداة. */
export async function mountPicks() {
  const { renderAppearanceStudio } = await import('/v35/settings/appearance-studio.js');
  const { patchAppearance } = await import('/v35/appearance.js');
  const { releaseLivePreview } = await import('/v35/live-preview/index.js');
  const { glyph } = await import('/v35/icons.js');
  const el = (t, c, v) => { const n = document.createElement(t); if (c) n.className = c; if (v != null) n.textContent = v; return n; };
  const held = new Map(), storage = { getItem: (k) => held.get(k) ?? null, setItem: (k, v) => void held.set(k, String(v)), removeItem: (k) => void held.delete(k) };
  document.getElementById('designStage')?.remove();
  const stage = el('div', 'v35'); stage.id = 'designStage';
  stage.style.cssText = 'position:fixed;inset:0;z-index:2147483000;overflow:auto;background:#000';
  document.body.append(stage);
  renderAppearanceStudio(stage, { el, glyph, storage, toast() {}, patchAppearance: (c) => patchAppearance(c, storage), apply() {}, section: 'manga', account: 'journey', wide: false });
  window.__leaveLook = async () => { releaseLivePreview(); stage.remove(); await new Promise((r) => setTimeout(r, 800)); return { frames: document.querySelectorAll('iframe.lp-frame').length }; };
  for (const t0 = performance.now(); !stage.querySelector('.lp-wait')?.hidden && performance.now() - t0 < 25_000;) await new Promise((r) => setTimeout(r, 50));
  await new Promise((r) => setTimeout(r, 1500));
  const b = stage.querySelector('.lp-host').getBoundingClientRect();
  return { ready: stage.querySelector('.lp-wait').hidden, clip: { x: b.x + b.width * 0.1, y: b.y + b.height * 0.06, width: b.width * 0.8, height: b.height * 0.5 }, web: navigator.userAgent.match(/Chrome\/\d+/)?.[0], swaps: typeof document.startViewTransition === 'function' };
}
/** يختار الشكل `i` من أداة، ويراقب إطارًا إطارًا: أقل ما نزلت إليه شفافية المعاينة. */
export async function pickLook({ tool, i }) {
  const stage = document.getElementById('designStage'), frame = stage.querySelector('.lp-frame');
  const tab = stage.querySelector(`[data-arg="${tool}"]`);
  if (tab && tab.getAttribute('aria-selected') !== 'true') { tab.click(); await new Promise((r) => setTimeout(r, 2600)); }
  const name = stage.querySelectorAll('.ls-opt')[i]?.textContent.trim() ?? null;
  window.__pick = { name, low: 1, frames: 0 };
  stage.querySelectorAll('.ls-opt')[i]?.click();
  const t0 = performance.now(), look = () => { window.__pick.low = Math.min(window.__pick.low, Number(getComputedStyle(frame).opacity)); window.__pick.frames += 1; if (performance.now() - t0 < 2500) requestAnimationFrame(look); };
  requestAnimationFrame(look);
  return name;
}
export const readPick = () => window.__pick;

/**
 * «الحقوق والتراخيص» (المالك، 31 ديسمبر 2026: «أهم شيء وضّح أننا لا نرتبط بها ولا نحظى بتأييدها»): «المساعدة» ← السطر، بالضغط كما
 * يصلها المستخدم. أول ما يُقرأ عدم الارتباط، والخدمات بأسمائها وشعاراتها، ونسبة الرسامين (شرط رخصتهم) تصلها بالتمرير. ثم يعود إلى
 * الرئيسية: رحلة تركت الإعدادات مفتوحة أسقطت أربعًا بعدها.
 */
export async function openRights(visibleSrc) {
  const visible = new Function(`return (${visibleSrc})`)();
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const press = (sel, text) => { const n = [...document.querySelectorAll(sel)].find((b) => b.querySelector('strong')?.textContent === text); if (!n) throw new Error(`لا سطر «${text}»`); n.click(); };
  try {
    document.querySelector('#bottomNav [data-arg="settings"]').click(); await wait(900);
    press('.sg-row', 'المساعدة'); await wait(1100);
    press('.setting', 'الحقوق والتراخيص'); await wait(1100);
    const lead = document.querySelector('.rg-lead'), first = lead && visible(lead) ? lead.textContent : null;
    const rows = [...document.querySelectorAll('.rg-row')], services = rows.map((r) => r.querySelector('strong').textContent), marks = rows.filter((r) => r.querySelector('.rg-mark')?.getBoundingClientRect().width > 20).length;
    const artist = [...document.querySelectorAll('.page.active a, .page.active button, .page.active strong')].find((n) => n.textContent.includes('David Revoy'));
    artist?.scrollIntoView({ block: 'center', behavior: 'instant' }); await wait(500);
    return { first, services, marks, artist: Boolean(artist && visible(artist)) };
  } finally { document.querySelector('#bottomNav [data-arg="home"]')?.click(); await wait(1200); }
}

/** «رئيسيتي»: يختار مصدر البنر ويخفي صفًا بضغطات على أزراره، ويرجع المحفوظ على الجهاز. */
export async function arrangeHome() {
  const { renderHomeStudio } = await import('/v35/settings/home-studio.js');
  const { releaseLivePreview } = await import('/v35/live-preview/index.js');
  const { glyph } = await import('/v35/icons.js');
  const el = (t, c, v) => { const n = document.createElement(t); if (c) n.className = c; if (v != null) n.textContent = v; return n; };
  // رحلة أُعيدت بعد أن أغلق النظام التطبيق تجد ترتيبها السابق، والصف الذي تخفيه مخفي أصلًا: تبدأ من الأساس (31 ديسمبر 2026)
  localStorage.removeItem('vantara.homeLayout.v1:journey-settings');
  const stage = el('div', 'v35'); document.body.append(stage);
  renderHomeStudio(stage, { el, glyph, toast() {}, onChange() {}, section: 'anime', account: 'journey-settings', getRuntime: async () => { throw new Error('none'); } });
  stage.querySelector('.ls-section[data-arg="anime"]').click();
  stage.querySelector('.hs-item--hero .hs-main').click();
  [...stage.querySelectorAll('.hs-source')].find((b) => b.textContent === 'الأعلى تقييمًا').click();
  stage.querySelector('.hs-item[data-id="genres"] .hs-main').click();
  [...stage.querySelectorAll('.hs-do')].find((b) => b.textContent.includes('أخفِ الصف')).click();
  releaseLivePreview(); stage.remove();
  return localStorage.getItem('vantara.homeLayout.v1:journey-settings');
}
/** بعد إعادة تشغيل التطبيق: ما تقرؤه رئيسية الأنمي فعلًا. */
export async function readArranged() {
  const { homePlan, layoutScope } = await import('/lib/home-layout.js');
  const plan = homePlan('anime', 'journey-settings');
  return { hero: plan.hero, genres: plan.shows('genres'), top: plan.shows('top'), scope: layoutScope('journey-settings') };
}
/** كتالوج أضافه بلاطةً بصورة SVG من جهازه (فيها سكربت لا يجوز أن يعمل): يُحفظ ملفها في قاعدة التطبيق. */
export async function placeTile() {
  const { addOwnCatalog, patchHomeLayout } = await import('/lib/home-layout.js');
  const { artFromFile } = await import('/lib/catalog-art.js');
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 240"><script>window.top.__tileScript = 1</script><rect width="400" height="240" fill="#e23b2e"/></svg>';
  const art = await artFromFile(new File([svg], 'art.svg', { type: 'image/svg+xml' }));
  const id = addOwnCatalog('anime', 'journey-settings', { title: 'ليالي الرعب', spec: { world: 'anime', genre: 'Horror' } });
  patchHomeLayout('anime', 'journey-settings', () => ({ shapes: { [id]: 'tile' }, arts: { [id]: art } }));
  return { id, art };
}
/** بعد إعادة التشغيل: البلاطة مرسومة وصورتها ظاهرة بلونها، والضغط يفتح صفحتها. */
export async function seeTile({ visibleSrc }) {
  const visible = new Function(`return (${visibleSrc})`)();
  const [{ createHomeCatalogs }, { homePlan }] = await Promise.all([import('/v35/home-catalogs.js'), import('/lib/home-layout.js')]);
  const el = (t, c, v) => { const n = document.createElement(t); if (c) n.className = c; if (v != null) n.textContent = v; return n; };
  const stage = el('div', 'v35'); stage.style.cssText = 'position:fixed;inset:0;z-index:2147483000;background:#000;overflow:auto';
  document.body.append(stage);
  let opened = null;
  const home = createHomeCatalogs({ section: 'anime', el, account: () => 'journey-settings', shaped: () => el('i'), adapt: (x) => x, openCatalog: (spec, from) => { opened = { title: spec.title, genre: spec.genre, art: Boolean(spec.art?.src), from: Boolean(from?.node) }; } });
  stage.append(...home.arrange(homePlan('anime', 'journey-settings'), []));
  const tile = stage.querySelector('.hc-tile');
  for (let i = 0; i < 60 && !stage.querySelector('.hc-art img')?.naturalWidth; i++) await new Promise((r) => setTimeout(r, 50));
  const img = stage.querySelector('.hc-art img'), seen = { name: tile?.textContent, visible: visible(tile), image: Boolean(img?.naturalWidth) && (() => { const r = img.getBoundingClientRect(); return document.elementsFromPoint(r.left + r.width / 2, r.top + r.height / 5).includes(img) && getComputedStyle(img).visibility === 'visible'; })(), height: Math.round(tile?.getBoundingClientRect().height ?? 0), script: window.__tileScript ?? null };
  tile?.click();
  home.destroy(); stage.remove();
  return { ...seen, opened };
}
const SET_ADDON = 'https://journey-catalogs.invalid|journey.catalogs';
/** مجموعة «نجم»: مجلد بصورة من جهازه وكتالوجين من إضافة، ومجلد ثانٍ تبويبات (المالك، 31 ديسمبر 2026). */
export async function placeSet({ addon }) {
  const [{ addOwnCatalog }, { packSet }, { artFromFile }] = await Promise.all([import('/lib/home-layout.js'), import('/lib/catalog-sets.js'), import('/lib/catalog-art.js')]);
  const paint = (fill) => new File([`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 360"><rect width="640" height="360" fill="${fill}"/></svg>`], 'mine.svg', { type: 'image/svg+xml' });
  const part = (id, title) => ({ addonKey: addon, type: 'series', id, world: 'cinema', title });
  return addOwnCatalog('anime', 'journey-settings', { title: 'نجم', spec: packSet([
    { id: 'one', title: 'anime', view: 'rows', all: true, art: await artFromFile(paint('#1f7ae0')), parts: [part('action', 'Action'), part('gone', 'Gone')] },
    { id: 'two', title: 'سهرة', view: 'tabs', all: true, art: await artFromFile(paint('#2fae66')), parts: [part('action', 'Action'), part('top', 'Top')] },
  ]) });
}
/** بعد إعادة التشغيل: العنوان وتحته الصورتان، والضغط يفتح صفوف الكتالوجات، وكتالوج أزيل من إضافته يقول ذلك ولا يعطل جاره. */
export async function seeSet({ visibleSrc, addon }) {
  const visible = new Function(`return (${visibleSrc})`)(), wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const [{ createHomeCatalogs }, { homePlan }, { createBrowse }, { createParts }, { addonPages }, { glyph }] = await Promise.all([import('/v35/home-catalogs.js'), import('/lib/home-layout.js'), import('/v35/discover/browse.js'), import('/v35/discover/parts.js'), import('/lib/addon-pages.js'), import('/v35/icons.js')]);
  const el = (t, c, v) => { const n = document.createElement(t); if (c) n.className = c; if (v != null) n.textContent = v; return n; };
  const cover = (fill) => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 300"><rect width="200" height="300" fill="${fill}"/></svg>`)}`;
  const runtime = async () => ({ ready: Promise.resolve(), registry: { list: () => [{ key: addon, name: 'Journey', protocol: 'stremio', enabled: true, catalogs: [{ type: 'series', id: 'action', name: 'Action' }, { type: 'series', id: 'top', name: 'Top' }] }] }, adapter: () => ({ catalog: async ({ id }) => Array.from({ length: 12 }, (_, i) => ({ id: `tt9${id === 'top' ? 1 : 2}${String(i).padStart(5, '0')}`, type: 'series', name: `${id} ${i}`, poster: cover(id === 'top' ? '#884422' : '#224488') })) }) });
  const stage = el('div', 'v35'), page = el('section', 'page active'), list = el('div');
  stage.style.cssText = 'position:fixed;inset:0;z-index:2147483000;background:#000;overflow:auto';
  page.id = 'journeySetPage'; page.append(list); page.hidden = true;
  document.body.append(stage);
  const parts = createParts({ el, glyph, genreAr: (g) => g });
  const browse = createBrowse({ el, glyph, parts, root: stage, q: (id) => (id === 'discoverList' ? page : list), genreAr: (g) => g, open() {}, feed: () => null, loadCatalog: addonPages(runtime), back() {}, dice: '', openSheet() {}, closeSheet() {}, showPage: () => { page.hidden = false; }, currentPage: () => 'discoverList' });
  let asked = 0;
  const home = createHomeCatalogs({ section: 'anime', el, account: () => 'journey-settings', shaped: () => el('i'), adapt: (x) => x, openCatalog: (spec) => { asked += 1; page.hidden = false; for (const n of [...stage.children]) if (n !== page) n.hidden = true; browse.open(spec); } });
  stage.append(...home.arrange(homePlan('anime', 'journey-settings'), []), page);
  const box = stage.querySelector('.hc-set'), tiles = [...(box?.querySelectorAll('.hc-tile') ?? [])];
  box?.scrollIntoView({ block: 'center' });
  for (let i = 0; i < 80 && !tiles.every((t) => t.querySelector('img')?.naturalWidth); i++) await wait(50);
  const row = { title: box?.querySelector('h2')?.textContent, names: tiles.map((t) => t.textContent), visible: tiles.map((t) => visible(t)), images: tiles.map((t) => Boolean(t.querySelector('img')?.naturalWidth)), side: tiles.length === 2 && Math.abs(tiles[0].getBoundingClientRect().top - tiles[1].getBoundingClientRect().top) < 2 };
  tiles[0]?.click();
  const posters = () => [...page.querySelectorAll('.dw-shelf .dw-po:not(.dw-sk)')];
  for (let i = 0; i < 100 && !posters().length; i++) await wait(50);
  await wait(700);
  const first = posters()[0], r = first?.getBoundingClientRect(), hit = r && document.elementFromPoint(r.left + r.width / 2, r.top + Math.min(r.height / 2, innerHeight - r.top - 10));
  const seen = Boolean(first && (first === hit || first.contains(hit)));
  // الصف الثاني يُطلب حين يقترب منه: على شاشة المحاكي القصيرة تحتها، فينزل إليه كما ينزل المستخدم (31 ديسمبر 2026)
  const gone = page.querySelectorAll('.dw-shelf')[1];
  gone?.scrollIntoView({ block: 'center' });
  for (let i = 0; i < 100 && !gone?.textContent.includes('غير مثبّتة'); i++) await wait(50);
  const opened = { asked, told: visible(gone?.querySelector('.dw-note strong')), title: page.querySelector('h1')?.textContent, shelves: [...page.querySelectorAll('.dw-shelf')].map((s) => [s.querySelector('h2').textContent, s.querySelectorAll('.dw-po:not(.dw-sk)').length, s.textContent.includes('غير مثبّتة')]), seen };
  home.destroy(); browse.destroy?.(); stage.remove();
  return { row, opened };
}
/** محرر مجلد فيه ثلاثة كتالوجات، داخل ورقة تُمرَّر: يرجع مكان مقبض الثالث والأول ليسحبه إصبع حقيقي (المالك، 31 ديسمبر 2026). */
export async function mountSetOrder({ addon }) {
  const [{ openSetEditor }, { glyph }] = await Promise.all([import('/v35/settings/set-editor.js'), import('/v35/icons.js')]);
  const el = (t, c, v) => { const n = document.createElement(t); if (c) n.className = c; if (v != null) n.textContent = v; return n; };
  const stage = el('div', 'v35'), sheet = el('div', 'sheet');
  stage.id = 'journeySetOrder';
  stage.style.cssText = 'position:fixed;inset:0;z-index:2147483000;background:#000';
  sheet.style.cssText = 'position:absolute;inset:0;width:100%;max-width:none;max-height:none;margin:0;transform:none;overflow:auto';
  stage.append(sheet); document.body.append(stage);
  const choices = ['Action', 'Detective', 'Trending', 'Romance', 'Sports', 'Top', 'New', 'Movies'].map((title, i) => ({ key: `${addon}:${i}`, addonKey: addon, addonName: 'Journey', type: 'series', id: `c${i}`, world: 'cinema', title }));
  const draft = { title: 'نجم', folders: [{ id: 'one', title: 'anime', view: 'rows', all: true, parts: choices.slice(0, 3).map((c) => ({ ...c, name: c.title })) }] };
  openSetEditor({ el, glyph, toast() {}, openSheet: (build) => build(sheet), closeSheet() {}, section: 'cinema', genreAr: (g) => g, shelves: {}, works: () => [], getRuntime: async () => { throw new Error('none'); }, choices, draft, isNew: true, save: () => true });
  sheet.querySelector('.hc-folders .hc-tile').click();
  await document.fonts?.ready;
  sheet.querySelector('.hc-order').scrollIntoView({ block: 'center' });
  await new Promise((r) => setTimeout(r, 500));
  const at = (n) => { const r = sheet.querySelectorAll('.hc-order .hs-grip')[n].getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; };
  return { dpr: devicePixelRatio, from: at(2), to: at(0), scrolls: sheet.scrollHeight > sheet.clientHeight + 40 };
}
export const readSetOrder = () => { const s = document.querySelector('#journeySetOrder .sheet'); return { names: [...s.querySelectorAll('.hc-order strong')].map((n) => n.textContent), top: s.scrollTop, stuck: Boolean(s.querySelector('.is-drag, .is-sorting')) }; };
export const closeSetOrder = () => document.querySelector('#journeySetOrder')?.remove();
export const SET_JOURNEY = Object.freeze({ addon: SET_ADDON });
export const forgetArranged = () => { for (const k of Object.keys(localStorage)) if (k.includes('journey-settings')) localStorage.removeItem(k); };
