/**
 * بطاقة من كتالوج داخل WebView الحقيقي (بلاغ المالك، 2 يناير 2027: «لا فصول متاحة، زمان كانت متاحة»، والغلاف راكب على الاسم، و«الغلاف من برا شي
 * ومن داخل شي»، و«أقدر أسحب الغلاف وأطلعه فوق»). القشرة وصفحة العمل كما هي، والمصادر ردود ثابتة بعناوين مخترعة: اسم البطاقة نطق كوري
 * طويل، والمصدر العربي يسمّيها بالإنجليزي، وAniList وMangaDex لا يردّان.
 */
const NAME = 'Geomeun Tap-ui Majimak Munjigi-ga Doeeotda Geurigo Sesang-eun Dasi Sijakdoenda';
const GATE = { id: 990001, name: NAME, native: '검은 탑의 마지막 문지기가 되었다', also: 'The Last Gatekeeper of the Black Tower!' };
/** عمل لا يملكه إلا مصدر مختلط: المختلط يثري ولا يفتح عملًا وحده (المالك، 22 نوفمبر و2 يناير 2027). */
const DROWNED = { id: 990002, name: 'Garaanjeun Doseogwan-ui Saseo', native: '가라앉은 도서관의 사서', also: 'The Librarian of the Sunken Archive' };

/** المصادر البديلة وشكل الصفحة «كلاسيكي». تبقى حتى clearCatalogue. */
export async function plantCatalogue() {
  const P = 'eu.kanade.tachiyomi.extension', AR = `${P}.ar.fixture#1`, EN = `${P}.en.fixture#2`, MX = `${P}.en.cloudfixture#3`, drowned = 'The Librarian of the Sunken Archive', title = 'The Last Gatekeeper of the Black Tower';
  const real = globalThis.__catalogueReal = { capacitor: globalThis.Capacitor, web: globalThis.VantaraWeb, desk: globalThis.VantaraDesktop, fetch: globalThis.fetch, look: localStorage.getItem('vantara.appearance.v1') };
  const list = { sources: [{ id: AR, pkg: `${P}.ar.fixture`, label: 'مصدر عربي', lang: 'ar', user: true, warning: 'SAFE', enabled: true }, { id: EN, pkg: `${P}.en.fixture`, label: 'English', lang: 'en', user: true, filler: true, warning: 'SAFE', enabled: true }, { id: MX, pkg: `${P}.en.cloudfixture`, label: 'Cloud', lang: 'en', user: true, filler: true, warning: 'MIXED', enabled: true }] };
  const chapters = Array.from({ length: 30 }, (_, i) => ({ url: `/c/${i + 1}`, name: `الفصل ${i + 1}`, number: i + 1, date: Date.now() - i * 864e5 }));
  const engine = {
    sources: async () => list, prepare: async () => ({ ok: true }), popular: async () => ({ mangas: [], hasNextPage: false, page: 1 }), latest: async () => ({ mangas: [], hasNextPage: false, page: 1 }),
    search: async ({ sourceId, query }) => { const own = sourceId === MX ? drowned : title, hit = own.toLowerCase().includes(String(query).toLowerCase()); if (sourceId === MX && hit) globalThis.__cloudAnswered = true; return { mangas: hit ? [{ url: sourceId === MX ? '/m/drowned' : '/m/gate', title: own }] : [], hasNextPage: false }; },
    series: async ({ manga }) => ({ manga: { ...manga, description: 'حارس أخير.', genre: 'Action', ...(manga.url === '/m/drowned' ? { altNames: ['가라앉은 도서관의 사서'] } : {}) }, chapters }), chapters: async () => ({ chapters }),
  };
  const plugins = new Proxy(real.capacitor?.Plugins ?? {}, { get: (t, k) => (k === 'ExtensionEngine' ? engine : t[k]) });
  globalThis.Capacitor = new Proxy(real.capacitor ?? {}, { get: (t, k) => (k === 'Plugins' ? plugins : t[k]) });
  globalThis.fetch = async (url, init) => (/graphql\.anilist\.co|api\.mangadex\.org/.test(String(url)) ? new Response('{}', { status: 429, headers: { 'retry-after': '60' } }) : real.fetch.call(globalThis, url, init));
  const { noteSourceTiers } = await import('/lib/source-policy.js'); noteSourceTiers(list.sources);
  const { resetSources } = await import('/v35/works.js'); resetSources();
  const { patchAppearance } = await import('/v35/appearance.js'); patchAppearance((a) => ({ ...a, style: { ...(a.style ?? {}), manga: 'page' } }));
}
export async function clearCatalogue() {
  const real = globalThis.__catalogueReal; if (!real) return;
  globalThis.Capacitor = real.capacitor; globalThis.fetch = real.fetch;
  if (real.look === null) localStorage.removeItem('vantara.appearance.v1'); else localStorage.setItem('vantara.appearance.v1', real.look);
  const { resetSources } = await import('/v35/works.js'); resetSources();
  delete globalThis.__catalogueReal; delete globalThis.__cloudAnswered;
}
/** بطاقة حقيقية من الصفحة تُعطى عمل الكتالوج ثم تُلمس. */
export async function tapCatalogueCard([work, sel]) {
  const { mangaMetadata } = await import('/lib/manga-meta.js');
  // غلاف أعرض من المعتاد (0.77، كغلاف بلاغ المالك): أقصر من عمود الاسم، وهناك كان يتمدد ويركب فوقه
  const c = Object.assign(document.createElement('canvas'), { width: 616, height: 800 }), g = c.getContext('2d'), sky = g.createLinearGradient(0, 0, 616, 800);
  sky.addColorStop(0, '#143a5c'); sky.addColorStop(1, '#c0562e'); g.fillStyle = sky; g.fillRect(0, 0, 616, 800);
  const cover = c.toDataURL('image/png');
  const w = mangaMetadata({ id: work.id, title: { romaji: work.name, english: null, native: work.native }, synonyms: [work.also], averageScore: 82, coverImage: { extraLarge: cover, large: cover }, status: 'RELEASING', genres: ['Action'] });
  const card = document.querySelector(sel); card._work = w; card.click();
  return cover;
}
/** ما تراه العين في صفحة العمل. */
export function readCatalogueWork(cover) {
  const q = (s) => document.querySelector(`#detail.active ${s}`), box = (n) => { const r = n?.getBoundingClientRect(); return r && { l: Math.round(r.left), t: Math.round(r.top), r: Math.round(r.right), b: Math.round(r.bottom) }; };
  const art = q('#detailCover'), name = q('#detailTitle'), img = art?.querySelector(':scope > img'), a = box(art), words = [];
  // الحروف نفسها لا صندوق العنصر: كل سطر من الاسم والعدد، وبينها وبين الغلاف ثمانية بكسل على الأقل
  for (const n of [name, q('.detail-folio')]) if (n) { const range = document.createRange(); range.selectNodeContents(n); for (const r of range.getClientRects()) if (r.width > 1) words.push({ l: r.left, t: r.top, r: r.right, b: r.bottom }); }
  const over = a ? words.filter((w) => w.l < a.r + 8 && w.r > a.l - 8 && w.t < a.b - 1 && w.b > a.t + 1).length : -1;
  return { look: document.getElementById('detail')?.dataset.look, rows: document.querySelectorAll('#detail.active .mw-ch:not(.mw-ch--skel), #detail.active [data-chapter-row]').length, cta: q('#readCta')?.textContent.trim() ?? null, off: q('#readCta')?.disabled ?? null,
    lines: words.length, over, cover: a, src: img?.src.slice(0, 60) ?? null, sameCover: Boolean(img && img.src === cover && img.complete && img.naturalWidth > 0) };
}
/** صفوف تُسحب جانبًا ولا يجوز أن تنزلق تحت الإصبع طولًا: «أقدر أسحب الغلاف وأطلعه فوق وتشوف كيف يغطي». */
export function slippingRows() {
  return [...document.querySelectorAll('.v35 *')].filter((n) => {
    if (n.scrollHeight - n.clientHeight < 2 || n.clientHeight < 20 || n.scrollWidth - n.clientWidth < 2 || !n.checkVisibility()) return false;
    const s = getComputedStyle(n); return /auto|scroll/.test(s.overflowX) && /auto|scroll/.test(s.overflowY) && !/^(?:BODY|HTML)$/.test(n.tagName) && n.clientWidth > n.clientHeight;
  }).map((n) => `${n.className || n.id}: ${n.scrollHeight - n.clientHeight}px`);
}
export async function catalogueJourney({ page, pressBack, shot = async () => {}, sel = '.page.active .work-card' }) {
  await page.evaluate(plantCatalogue);
  try {
    const cover = await page.evaluate(tapCatalogueCard, [GATE, sel]);
    await page.waitForFunction(() => document.querySelectorAll('#detail.active .mw-ch:not(.mw-ch--skel), #detail.active [data-chapter-row]').length > 5, null, { timeout: 25_000 }).catch(() => {});
    await page.waitForTimeout(1200);
    const r = await page.evaluate(readCatalogueWork, cover); await shot('catalogue-work');
    const bad = [];
    if (r.rows < 6 || r.off || /لا فصول/.test(r.cta ?? '')) bad.push('بلا فصول مع أن مصدرها العربي عنده العمل باسمه الإنجليزي');
    if (r.look !== 'page' || r.over) bad.push('الغلاف فوق الاسم أو العدد');
    if (!r.sameCover) bad.push('غلاف الصفحة غير غلاف البطاقة');
    if (bad.length) throw new Error(`${bad.join('، ')}: ${JSON.stringify(r)}`);
    // الثاني: المصدر المختلط يجده ويرد بفصوله، والصفحة تقول إنه ليس في مصادرك ولا تفتحه
    await pressBack(); await page.waitForFunction(() => !document.querySelector('#detail.active'), null, { timeout: 15_000 }); await page.waitForTimeout(900);
    const art = await page.evaluate(tapCatalogueCard, [DROWNED, sel]);
    await page.waitForFunction(() => /لا فصول/.test(document.querySelector('#detail.active #readCta')?.textContent ?? '') || document.querySelectorAll('#detail.active .mw-ch:not(.mw-ch--skel), #detail.active [data-chapter-row]').length > 5, null, { timeout: 40_000 }).catch(() => {});
    await page.waitForTimeout(800); const m = { ...await page.evaluate(readCatalogueWork, art), answered: await page.evaluate(() => globalThis.__cloudAnswered === true) }; await shot('catalogue-mixed-only');
    if (!m.answered) throw new Error(`المصدر المختلط لم يُسأل، فلا تثبت الرحلة شيئًا: ${JSON.stringify(m)}`);
    if (m.rows || !/لا فصول/.test(m.cta ?? '')) throw new Error(`عمل لا يملكه إلا مصدر مختلط فُتح بفصوله: ${JSON.stringify(m)}`);
    return { ...r, mixed: { rows: m.rows, cta: m.cta } };
  } finally { await page.evaluate(clearCatalogue); }
}
