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
  const stage = el('div', 'v35'); document.body.append(stage);
  renderHomeStudio(stage, { el, glyph, toast() {}, onChange() {}, section: 'anime', account: 'journey-settings', getRuntime: async () => { throw new Error('none'); } });
  stage.querySelector('.ls-section[data-arg="anime"]').click();
  stage.querySelector('.hs-item--hero .hs-main').click();
  [...stage.querySelectorAll('.hs-source')].find((b) => b.textContent === 'الأعلى تقييمًا').click();
  stage.querySelector('.hs-item[data-id="genres"] .hs-main').click();
  [...stage.querySelectorAll('.hs-act')].find((b) => b.textContent.includes('أخفِ الصف')).click();
  releaseLivePreview(); stage.remove();
  return localStorage.getItem('vantara.homeLayout.v1:journey-settings');
}
/** بعد إعادة تشغيل التطبيق: ما تقرؤه رئيسية الأنمي فعلًا. */
export async function readArranged() {
  const { homePlan, layoutScope } = await import('/lib/home-layout.js');
  const plan = homePlan('anime', 'journey-settings');
  return { hero: plan.hero, genres: plan.shows('genres'), top: plan.shows('top'), scope: layoutScope('journey-settings') };
}
export const forgetArranged = () => { for (const k of Object.keys(localStorage)) if (k.includes('journey-settings')) localStorage.removeItem(k); };
