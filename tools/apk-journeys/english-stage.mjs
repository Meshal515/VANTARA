/**
 * «إنجليزي فقط» داخل WebView الحقيقي (2 يناير 2027): المحرك والبوابة والصفحة كما هي، والمصدر وAniList وMangaDex ردود ثابتة بأشكالها.
 * عشرة أعمال، خمسة منها نظيفة بلا عربي. البقية يرفضها باب مختلف لكل واحد، فباب تعطّل يظهر عمله هنا.
 */
export async function mountEnglish() {
  const P = 'eu.kanade.tachiyomi.extension', EN = `${P}.en.fixture#1`, AR = `${P}.ar.fixture#2`;
  const clean = ['Ash of the Ninth', 'Two-Faced Witch', 'Tidekeeper', 'Raven Mark', 'The Last Threshold'];
  const dirty = { 'Velvet Cage': 'anilist', 'Summer Glance': 'dex', 'Unseen Name': 'unwitnessed', 'Midnight Lease': 'page', 'Already Here': 'arabic' };
  const names = ['Velvet Cage', clean[0], 'Summer Glance', clean[1], 'Unseen Name', clean[2], 'Midnight Lease', clean[3], 'Already Here', clean[4]];
  const cover = (n) => `${location.origin}/v35/demo/manga${[3, 5, 7, 1, 6][Math.max(0, clean.indexOf(n))]}-cover.webp`;
  const manga = (title) => ({ url: `/m/${title}`, title, thumbnailUrl: cover(title) });
  const engine = {
    sources: async () => ({ sources: [{ id: EN, pkg: `${P}.en.fixture`, label: 'Fixture', lang: 'en', user: true, filler: true, warning: 'SAFE', enabled: true }, { id: AR, pkg: `${P}.ar.fixture`, label: 'عربي', lang: 'ar', user: true, warning: 'SAFE', enabled: true }] }),
    prepare: async () => ({ ok: true }), popular: async ({ page }) => ({ mangas: page === 1 ? names.map(manga) : [], hasNextPage: false, page }),
    search: async ({ sourceId, query }) => ({ mangas: sourceId === AR && /already here/i.test(query) ? [manga('Already Here')] : [], hasNextPage: false }),
    series: async ({ manga: m }) => ({ manga: { ...m, genre: m.title === 'Midnight Lease' ? 'Drama, Smut' : 'Action, Fantasy', description: 'A quiet story.' }, chapters: [{ url: '/c/1', name: 'Chapter 1', chapterNumber: 1 }] }),
  };
  const media = (title) => ({ id: names.indexOf(title) + 1, format: 'MANGA', isAdult: false, genres: ['Action', 'Fantasy'], tags: title === 'Velvet Cage' ? [{ name: 'Nudity', category: 'Cast-Traits', isAdult: false }] : [{ name: 'Magic', category: 'Theme-Fantasy', isAdult: false }],
    title: { english: title, romaji: title }, synonyms: [], description: 'A quiet story.', countryOfOrigin: ['KR', 'JP', 'CN'][names.indexOf(title) % 3], status: 'RELEASING', chapters: title === clean[0] ? 75 : null, popularity: 1000 - names.indexOf(title), averageScore: 81,
    coverImage: { extraLarge: cover(title), large: cover(title), color: null }, bannerImage: null, startDate: { year: 2024 } });
  const real = { capacitor: globalThis.Capacitor, web: globalThis.VantaraWeb, desk: globalThis.VantaraDesktop, fetch: globalThis.fetch };
  const asked = { anilist: 0, dex: 0 };
  // الواجهة تسأل الجسر عند كل نداء: محرك ثابت بدل الأصلي، وبقية الجسر كما هي
  const plugins = new Proxy(real.capacitor?.Plugins ?? {}, { get: (t, k) => (k === 'ExtensionEngine' ? engine : k === 'AddonEngine' ? undefined : t[k]) });
  globalThis.Capacitor = new Proxy(real.capacitor ?? {}, { get: (t, k) => (k === 'Plugins' ? plugins : t[k]) });
  const answer = (body) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
  globalThis.fetch = async (url, init) => {
    if (String(url).startsWith('https://graphql.anilist.co')) { asked.anilist += 1; const v = JSON.parse(init.body).variables; return answer({ data: Object.fromEntries(Object.entries(v).map(([k, t]) => [`p${k.slice(1)}`, { media: [media(t)] }])) }); }
    if (String(url).startsWith('https://api.mangadex.org')) {
      asked.dex += 1;
      const t = new URL(url).searchParams.get('title');
      return answer({ data: t === 'Unseen Name' ? [] : [{ attributes: { title: { en: t }, altTitles: [], contentRating: t === 'Summer Glance' ? 'suggestive' : 'safe', links: { al: String(names.indexOf(t) + 1) }, tags: [], availableTranslatedLanguages: ['en'] } }] });
    }
    return real.fetch.call(globalThis, url, init);
  };
  const { writeKv } = await import('/lib/chapter-store.js');
  await writeKv('english-only.v1', null);
  const { noteSourceTiers } = await import('/lib/source-policy.js');
  noteSourceTiers((await engine.sources()).sources);
  const [{ createEnglishShell }, { glyph }, { repositories }] = await Promise.all([import('/v35/shell/english.js'), import('/v35/icons.js'), import('/lib/extension-engine.js')]);
  const el = (t, c, v) => { const n = document.createElement(t); if (c) n.className = c; if (v != null) n.textContent = v; return n; };
  document.getElementById('englishStage')?.remove();
  const stage = el('div', 'v35');
  stage.id = 'englishStage'; stage.dir = 'rtl'; stage.dataset.section = 'manga';
  stage.style.cssText = 'position:fixed;inset:0;z-index:2147483000;overflow:auto;background:#000';
  const page = el('section', 'page active dw dw-news dw-english'), door = el('div', 'dw');
  page.style.display = 'block';
  stage.append(page, door);
  document.body.append(stage);
  const seen = (window.__english = { lists: [], read: null, opened: null, saved: new Set(), asked });
  const shell = createEnglishShell({
    root: stage, handsDown: 0, handsAt: 0, changed() { seen.lists.push(shell.row().length); },
    page: { el, glyph, q: () => page, genreAr: (g) => ({ Action: 'أكشن', Fantasy: 'فانتازيا' })[g] ?? g, currentPage: () => 'discoverEnglish', showPage() {}, goBack() {}, openItem: (x) => { seen.opened = x.title; }, read: (w) => { seen.read = w.title.english; },
      inList: (x) => seen.saved.has(x.ref), toggleList: (x) => { if (!seen.saved.delete(x.ref)) seen.saved.add(x.ref); }, addSource() {} },
  });
  seen.restore = () => { shell.destroy(); globalThis.Capacitor = real.capacitor; globalThis.fetch = real.fetch; return writeKv('english-only.v1', null); };
  seen.doorAtStart = shell.card()?.textContent ?? null; // قبل أن يُفحص عمل واحد
  seen.card = () => { const c = shell.card(); if (c) { page.style.display = 'none'; door.replaceChildren(c); } return Boolean(c); };
  void repositories;
  shell.open();
  return { dpr: devicePixelRatio, inset: Math.max(0, screen.height - innerHeight) };
}
/** ما يراه المستخدم: الأسماء الظاهرة، والبطل وصورته، والأنواع. */
export function readEnglish() {
  const stage = document.getElementById('englishStage'), box = (n) => { const r = n?.getBoundingClientRect(); return r && r.width ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null; };
  const drawn = (img) => Boolean(img?.naturalWidth && img.getBoundingClientRect().width > 60 && Number(getComputedStyle(img).opacity) > 0.95);
  const hit = (n) => { const b = box(n), top = b && document.elementFromPoint(b.x, b.y); return Boolean(top && (n === top || n.contains(top))); };
  const go = stage.querySelector('.dw-eng-hero .dw-btn--go'), save = stage.querySelector('.dw-eng-hero .dw-btn--quiet'), door = stage.querySelector('.dw-eng');
  return {
    titles: [...stage.querySelectorAll('.dw-eng-hero-t, .dw-grid .dw-t')].map((n) => n.textContent), hero: stage.querySelector('.dw-eng-hero-t')?.textContent ?? null, facts: stage.querySelector('.dw-eng-hero .dw-facts')?.textContent ?? null,
    heroDrawn: drawn(stage.querySelector('.dw-eng-hero img')), covers: [...stage.querySelectorAll('.dw-grid .dw-po img')].filter(drawn).length, go: hit(go) ? box(go) : null, save: hit(save) ? box(save) : null, saved: save?.getAttribute('aria-pressed') ?? null,
    kinds: [...stage.querySelectorAll('.dw-eng-kind')].filter((n) => !n.hidden && n.getBoundingClientRect().width).map((n) => n.textContent), foot: stage.querySelector('.dw-eng-foot')?.textContent ?? '',
    door: door && hit(door) ? { ...box(door), words: door.innerText, pictures: [...door.querySelectorAll('img')].filter(drawn).length } : null,
    read: window.__english.read, opened: window.__english.opened, doorAtStart: window.__english.doorAtStart, lists: window.__english.lists, asked: window.__english.asked,
  };
}
export async function closeEnglish() { await window.__english?.restore(); document.getElementById('englishStage')?.remove(); delete window.__english; }
