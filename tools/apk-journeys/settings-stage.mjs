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

/** نسبة رسوم المعاينة (شرط الرخصة): «المساعدة» ← «رسوم المعاينة»، بالضغط كما يصلها المستخدم، ومرئية لا موجودة فقط. */
export async function openArtCredit(visibleSrc) {
  const visible = new Function(`return (${visibleSrc})`)();
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const press = (sel, text) => [...document.querySelectorAll(sel)].find((b) => b.querySelector('strong')?.textContent === text).click();
  document.querySelector('#bottomNav [data-arg="settings"]').click();
  await wait(700);
  press('.sg-row', 'المساعدة');
  await wait(900);
  press('.setting', 'رسوم المعاينة');
  await wait(600);
  const links = [...document.querySelectorAll('#sheetBody .st-credits a')].filter(visible).map((a) => a.textContent);
  document.querySelector('#sheet').click();
  await wait(400);
  return links;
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
export const forgetArranged = () => { for (const k of Object.keys(localStorage)) if (k.includes('journey-settings')) localStorage.removeItem(k); };
