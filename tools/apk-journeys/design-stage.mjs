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
  stage.id = 'designStage';
  stage.style.cssText = 'position:fixed;inset:0;z-index:2147483000;overflow:auto;background:#000';
  const host = el('div');
  stage.append(host);
  document.body.append(stage);
  const seen = (window.__banner = { opened: 0, peeked: 0, followed: 0, view: null });
  const works = ['A', 'B', 'C'].map((title, i) => ({ id: i + 1, title, poster: art(i * 110), score: 8, genres: [] }));
  seen.view = createUnifiedView({ el, glyph: () => '', reducedMotion: () => false,
    data: { continue: () => [], animeHome: () => ({ trending: works, week: [] }), cinema: () => ({ movie: [], series: [] }), mangaPopular: () => [], mangaRecent: () => [], mangaUpdates: () => [], seriesUpdates: () => [], movieUpdates: () => [] },
    open: { browse() {}, anime() { seen.opened += 1; }, manga() {}, cinema() {} } });
  seen.view.mount(host);
  const cards = () => [...host.querySelectorAll('.uv-rc')];
  const watch = () => {
    if (!stage.isConnected) return;
    const x = (n) => new DOMMatrix(getComputedStyle(n).transform).m41;
    const on = host.querySelector('.uv-rc.on');
    if (on && host.querySelector('.uv-reel').classList.contains('dragging')) {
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

export function readBanner() {
  const { opened, peeked, followed, view } = window.__banner;
  const on = [...document.querySelectorAll('#designStage .uv-rc')].findIndex((c) => c.classList.contains('on'));
  const left = [...document.querySelectorAll('#designStage .uv-rc')].filter((c) => c.style.transform || c.style.opacity).length;
  view.destroy();
  document.getElementById('designStage').remove();
  return { on, opened, peeked, followed, left };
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
    host.style.cssText = 'position:fixed;inset:0;z-index:2147483000;overflow:auto;background:#000';
    host.innerHTML = '<main data-stage="cinema"></main>';
    document.body.append(host);
    const el = (t, c, v) => { const n = document.createElement(t); if (c) n.className = c; if (v != null) n.textContent = v; return n; };
    const inside = { cinema: '[data-stage="cinema"]', cinemaBody: '#cinemaBody', cinemaEpisodes: '#cinemaEpisodes', cinemaSources: '#cinemaSources', cinemaSimilar: '#cinemaSimilar', cinemaPlay: '#cinemaPlay' };
    const episodes = (s, n) => Array.from({ length: n }, (_, i) => ({ n: i + 1, title: `Episode ${i + 1}`, released: 1, thumb: art(s * 70 + i) }));
    const work = { id: 'tt9999901', type: 'series', title: 'Journey', year: 2020, poster: art(10), background: art(20), genres: [], seasons: [4, 12, 6].map((n, i) => ({ n: i + 1, episodes: episodes(i + 1, n) })), _sourceCopy: { sourceId: 'journey', url: '/', title: 'Journey' } };
    const cinema = createCinema({ q: (id) => host.querySelector(inside[id] ?? `#${id}`), el, toast() {}, showPage() {}, currentPage: () => 'cinema', openSheet() {}, closeSheet() {} });
    await cinema.openWork(work);
    await wait(900);
    const cards = [...host.querySelectorAll('.cn-sf-season')];
    const before = { cards: cards.length, images: cards.filter((c) => { const i = c.querySelector('img'); return i?.complete && i.naturalWidth > 0 && Number(getComputedStyle(i).opacity) > 0.5; }).length, ticks: host.querySelectorAll('.cn-sf-ticks i').length };
    cards[2].click();
    await wait(900);
    const r = cards[2].getBoundingClientRect();
    return { ...before, same: cards.every((c) => c.isConnected), title: host.querySelector('.cn-season-btn')?.textContent.trim(), episodes: host.querySelectorAll('.cn-ep').length, onScreen: r.left >= 0 && r.right <= innerWidth, overflowX: host.scrollWidth - host.clientWidth };
  } finally {
    host.remove();
    if (saved === null) localStorage.removeItem(KEY); else localStorage.setItem(KEY, saved);
  }
}
