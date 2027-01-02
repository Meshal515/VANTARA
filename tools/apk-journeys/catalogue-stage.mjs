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
  const P = 'eu.kanade.tachiyomi.extension', AR = `${P}.ar.fixture#1`, EN = `${P}.en.asurascans#2`, MX = `${P}.en.cloudfixture#3`, drowned = 'The Librarian of the Sunken Archive', title = 'The Last Gatekeeper of the Black Tower';
  const real = globalThis.__catalogueReal = { capacitor: globalThis.Capacitor, web: globalThis.VantaraWeb, desk: globalThis.VantaraDesktop, fetch: globalThis.fetch, look: localStorage.getItem('vantara.appearance.v1') };
  const list = { sources: [{ id: AR, pkg: `${P}.ar.fixture`, label: 'مصدر عربي', lang: 'ar', user: true, warning: 'SAFE', enabled: true }, { id: EN, pkg: `${P}.en.asurascans`, label: 'English', lang: 'en', user: true, filler: true, warning: 'SAFE', enabled: true }, { id: MX, pkg: `${P}.en.cloudfixture`, label: 'Cloud', lang: 'en', user: true, filler: true, warning: 'MIXED', enabled: true }] };
  const chapters = Array.from({ length: 30 }, (_, i) => ({ url: `/c/${i + 1}`, name: `الفصل ${i + 1}`, number: i + 1, date: Date.now() - i * 864e5 }));
  const engine = {
    sources: async () => list, prepare: async () => ({ ok: true }), popular: async () => ({ mangas: [], hasNextPage: false, page: 1 }), latest: async () => ({ mangas: [], hasNextPage: false, page: 1 }),
    search: async ({ sourceId, query }) => {
      const own = { [AR]: [[title, '/m/gate']], [EN]: [[title, '/m/gate'], ['Lantern of the Drowned Tower Road', '/m/lantern'], ['Velvet Nights at the Tower', '/m/velvet'], ['Scarlet Hours at the Tower', '/m/scarlet'], ['Pale Shadows at the Tower', '/m/pale']], [MX]: [[drowned, '/m/drowned']] }[sourceId] ?? [];
      const hits = own.filter(([name]) => name.toLowerCase().includes(String(query).toLowerCase())); if (sourceId === MX && hits.length) globalThis.__cloudAnswered = true;
      return { mangas: hits.map(([name, url]) => ({ url, title: name, ...(globalThis.__catalogueCover ? { thumbnailUrl: (sourceId === AR && globalThis.__plainCover) || globalThis.__catalogueCover } : {}) })), hasNextPage: false };
    },
    series: async ({ manga }) => ({ manga: { ...manga, description: 'حارس أخير.', genre: { '/m/scarlet': 'Smut', '/m/pale': 'Manhwa' }[manga.url] ?? 'Action', ...(manga.url === '/m/drowned' ? { altNames: ['가라앉은 도서관의 사서'] } : {}) }, chapters }), chapters: async () => ({ chapters }),
  };
  const plugins = new Proxy(real.capacitor?.Plugins ?? {}, { get: (t, k) => (k === 'ExtensionEngine' ? engine : t[k]) });
  globalThis.Capacitor = new Proxy(real.capacitor ?? {}, { get: (t, k) => (k === 'Plugins' ? plugins : t[k]) });
  // `__anilistKnows`: AniList يرد على البحث بالعمل نفسه وبغلافه هو (رحلة «الغلاف من مصدرك»)، وما عداه بلا نتيجة
  const answer = (body) => { const all = { data: {} }; if (String(body).includes('SEARCH_MATCH')) Object.assign(all.data, { a: { media: [] }, m: { media: [globalThis.__anilistKnows] } }); return new Response(JSON.stringify(all), { status: 200, headers: { 'content-type': 'application/json' } }); };
  globalThis.fetch = async (url, init) => (globalThis.__anilistKnows && /graphql\.anilist\.co/.test(String(url)) ? answer(init?.body) : /graphql\.anilist\.co|api\.mangadex\.org/.test(String(url)) ? new Response('{}', { status: 429, headers: { 'retry-after': '60' } }) : real.fetch.call(globalThis, url, init));
  const { noteSourceTiers } = await import('/lib/source-policy.js'); noteSourceTiers(list.sources);
  const { resetSources } = await import('/v35/works.js'); resetSources();
  const { patchAppearance } = await import('/v35/appearance.js'); patchAppearance((a) => ({ ...a, style: { ...(a.style ?? {}), manga: 'page' } }));
}
export async function clearCatalogue() {
  const real = globalThis.__catalogueReal; if (!real) return;
  globalThis.Capacitor = real.capacitor; globalThis.fetch = real.fetch;
  if (real.look === null) localStorage.removeItem('vantara.appearance.v1'); else localStorage.setItem('vantara.appearance.v1', real.look);
  const { resetSources } = await import('/v35/works.js'); resetSources();
  delete globalThis.__catalogueReal; delete globalThis.__cloudAnswered; delete globalThis.__catalogueCover; delete globalThis.__plainCover; delete globalThis.__anilistKnows;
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

/**
 * بحث واحد بلا خيارات («نبحث ويجي بكل بساطة. هل في وسوم؟»، المالك، 2 يناير 2027): العربي يظهر بلا وسم، وعمل لا يملكه إلا مصدر إنجليزي آمن يظهر ومعه
 * «إنجليزي» ويُفتح بفصوله، وعمل لا يعرفه AniList تحكم فيه صفحته في مصدره: النظيفة تظهر، والصامتة لمن كتب اسمه، والوسخة لا تظهر. تُقاس الكلمة حيث يراها: فوقها لا شيء، ولا ينقطع منها حرف.
 */
export async function searchFor(term) {
  const { noteVerdicts } = await import('/lib/manga-verdict.js'); noteVerdicts([['Lantern of the Drowned Tower Road', 'clean'], ['Velvet Nights at the Tower', 'unknown'], ['Scarlet Hours at the Tower', 'unknown'], ['Pale Shadows at the Tower', 'unknown']]);
  // غلاف Asura، وغلاف المصدر العربي العادي الذي لا يفوز عليه: روابط حقيقية من ملفات التطبيق، فاختيار الغلاف لا يقبل صورة ملصقة في النص
  globalThis.__catalogueCover = new URL('/v35/demo/manga2-cover.webp', location.href).href; globalThis.__plainCover = new URL('/v35/demo/manga7-cover.webp', location.href).href;
  document.querySelector('[data-act="openSearch"]').click();
  for (let i = 0; i < 60 && !document.querySelector('#worldSearch .dw-input'); i += 1) await new Promise((r) => setTimeout(r, 100));
  const input = document.querySelector('#worldSearch .dw-input'); input.value = term; input.dispatchEvent(new Event('input', { bubbles: true }));
}
export function readSearch() {
  return [...document.querySelectorAll('#search.active .dw-results .dw-best-b, #search.active .dw-results .dw-po[data-ref]')].map((n) => {
    const word = n.querySelector('.dw-lang'), r = word?.getBoundingClientRect(), img = n.querySelector('img'), hit = r?.width ? document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) : null;
    return { title: n.querySelector('.dw-best-t, .dw-t')?.textContent ?? null, lang: word?.textContent ?? null, seen: Boolean(r && r.left >= 0 && r.right <= innerWidth && word.scrollWidth <= word.clientWidth + 1 && (hit === word || n.contains(hit))), own: Boolean(globalThis.__catalogueCover && img?.src === globalThis.__catalogueCover), cover: Boolean(img?.complete && img.naturalWidth) };
  });
}
/**
 * «خل الأغلفة تجي من مصادرك، هذا أنظف» (المالك، 2 يناير 2027): AniList يعرف العمل ويرد بغلافه، والمصدر العربي عنده العمل بغلاف عادي، وAsura بغلاف أجمل. بطاقة واحدة، وعليها غلاف Asura.
 */
export function anilistKnows() {
  const cover = 'https://s4.anilist.co/file/anilistcdn/media/manga/cover/large/bx990001-journey.jpg';
  globalThis.__anilistKnows = { id: 990001, type: 'MANGA', format: 'MANGA', status: 'RELEASING', isAdult: false, genres: ['Action'], tags: [], synonyms: [], popularity: 90000, averageScore: 82, countryOfOrigin: 'KR',
    title: { english: 'The Last Gatekeeper of the Black Tower', romaji: 'The Last Gatekeeper of the Black Tower', native: null }, coverImage: { extraLarge: cover, large: cover, color: null }, bannerImage: null, description: '' };
}
export async function searchJourney({ page, shot = async () => {} }) {
  await page.evaluate(plantCatalogue);
  try {
    await page.evaluate(anilistKnows); await page.evaluate(searchFor, 'Black Tower');
    await page.waitForFunction(() => [...document.querySelectorAll('#search.active .dw-results img')].some((i) => i.src === globalThis.__catalogueCover && i.complete && i.naturalWidth), null, { timeout: 15_000 }).catch(() => {});
    await page.waitForTimeout(900); const worn = await page.evaluate(readSearch); await shot('search-source-cover');
    const same = worn.filter((c) => c.title === 'The Last Gatekeeper of the Black Tower');
    if (same.length !== 1 || !same[0].own || !same[0].cover) throw new Error(`الغلاف ليس أجمل أغلفة المصادر: ${JSON.stringify(worn)}`);
    await page.evaluate(() => { delete globalThis.__anilistKnows; });
    await page.evaluate(searchFor, 'tower');
    // المجهول آخر ما يصل: بعد رد AniList ثم صفحته في مصدره
    await page.waitForFunction(() => [...document.querySelectorAll('#search.active .dw-results .dw-lang')].some((x) => x.closest('button')?.textContent.includes('Velvet')), null, { timeout: 25_000 }).catch(() => {});
    await page.waitForTimeout(1200);
    const cards = await page.evaluate(readSearch); await shot('search-one'); const by = Object.fromEntries(cards.map((c) => [c.title, c])), fail = (why) => { throw new Error(`${why}: ${JSON.stringify(cards)}`); };
    const arabic = by['The Last Gatekeeper of the Black Tower'], english = by['Lantern of the Drowned Tower Road'], unknown = by['Velvet Nights at the Tower'];
    if (!arabic || arabic.lang || !arabic.cover) fail('العمل العربي غائب أو عليه وسم أو بلا غلاف');
    if (english?.lang !== 'إنجليزي' || !english.seen || !english.cover) fail('العمل الإنجليزي غائب أو وسمه لا يُرى');
    if (unknown?.lang !== 'إنجليزي') fail('عمل لا يعرفه AniList وصفحته نظيفة لم يظهر');
    if (cards.length !== 3) fail('ظهر وسخ أو صامت، أو تكرر عمل');
    // بالاسم: الصامتة تظهر، والوسخة لا ولو كُتب اسمها كاملًا
    const typed = {};
    for (const name of ['Scarlet Hours at the Tower', 'Pale Shadows at the Tower']) {
      await page.evaluate(searchFor, name); await page.waitForFunction((n) => [...document.querySelectorAll('#search.active .dw-results .dw-lang')].some((x) => x.closest('button')?.textContent.includes(n)), name, { timeout: 9000 }).catch(() => {});
      typed[name] = (await page.evaluate(readSearch)).filter((c) => c.title === name).map((c) => c.lang);
    }
    if (typed['Scarlet Hours at the Tower'].length || typed['Pale Shadows at the Tower'][0] !== 'إنجليزي') throw new Error(`المجهول بالاسم: ${JSON.stringify(typed)}`);
    await page.evaluate(searchFor, 'tower'); await page.waitForFunction(() => [...document.querySelectorAll('#search.active .dw-results .dw-lang')].some((x) => x.closest('button')?.textContent.includes('Lantern')), null, { timeout: 15_000 }).catch(() => {}); await page.waitForTimeout(600);
    await page.evaluate(() => [...document.querySelectorAll('#search.active .dw-results .dw-best-b, #search.active .dw-results .dw-po')].find((n) => n.querySelector('.dw-lang') && n.textContent.includes('Lantern'))?.click());
    await page.waitForFunction(() => document.querySelectorAll('#detail.active .mw-ch:not(.mw-ch--skel), #detail.active [data-chapter-row]').length > 5, null, { timeout: 25_000 }).catch(() => {});
    await page.waitForTimeout(800); const open = await page.evaluate(readCatalogueWork, ''); await shot('search-english-work');
    if (open.rows < 6 || open.off) throw new Error(`العمل الإنجليزي لا يُفتح بفصوله: ${JSON.stringify(open)}`);
    return { worn: same[0], cards, typed, open: { rows: open.rows, cta: open.cta } };
  } finally { await page.evaluate(clearCatalogue); }
}
