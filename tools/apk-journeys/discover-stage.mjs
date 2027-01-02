/**
 * مسرح رحلة «اكتشف» (30 ديسمبر 2026): بنر الصفحة بوحداته وأساليبه نفسها (scene.js وflow.js) وأعمال ثابتة بلا
 * شبكة. كل دالة تُرسل للصفحة كما هي: لا تعتمد على شيء خارجها.
 */
export async function mountDiscover() {
  const { createScene } = await import('/v35/discover/scene.js');
  const { createParts } = await import('/v35/discover/parts.js');
  const { glyph } = await import('/v35/icons.js');
  const art = (h, w) => 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="300"><rect width="${w}" height="300" fill="hsl(${h} 60% 42%)"/></svg>`);
  const el = (t, c, v) => { const n = document.createElement(t); if (c) n.className = c; if (v != null) n.textContent = v; return n; };
  const stage = el('div', 'v35');
  document.getElementById('discoverStage')?.remove();
  stage.id = 'discoverStage';
  stage.style.cssText = 'position:fixed;inset:0;z-index:2147483000;overflow:auto;background:#000';
  const page = el('div', 'dw');
  stage.append(page);
  document.body.append(stage);
  const seen = (window.__discover = { opened: 0, others: 0, moved: 0, layers: 0, home: null });
  const work = (i, kind) => ({ ref: `${kind}:${i}`, kind, type: 'movie', form: 'فيلم', title: `W${i}`, score: 8, year: 2026, genres: [], cover: art(i * 110, 200), small: art(i * 110, 200), wide: art(i * 110, 480) });
  const list = [work(1, 'cinema'), work(2, 'manga'), work(3, 'cinema')];
  const parts = createParts({ el, glyph, genreAr: (g) => g });
  const scene = createScene({ el, glyph, parts, dice: '', open: () => { seen.opened += 1; }, inList: () => false, toggleList() {}, openPick() {} });
  seen.destroy = scene.destroy;
  page.append(scene.host);
  scene.set(list);
  const watch = () => {
    if (!stage.isConnected) return;
    if (seen.home) {
      // عمل غير الذي بدأنا به يُرى فوق النصف، وكم مشى كلام العمل الأول مع الإصبع من عرض الشاشة
      const other = [...scene.host.querySelectorAll('.dw-shot:not(.flow-off)')].some((n) => n !== seen.home && Number(getComputedStyle(n).opacity) > 0.5);
      if (other) seen.others += 1;
      const line = seen.text?.firstElementChild;
      if (line) seen.moved = Math.max(seen.moved, Math.abs(new DOMMatrix(getComputedStyle(line).transform).m41) / stage.clientWidth);
      seen.layers = Math.max(seen.layers, scene.host.querySelectorAll('.dw-shot').length);
    }
    requestAnimationFrame(watch);
  };
  requestAnimationFrame(watch);
  for (let i = 0; i < 40 && !scene.host.querySelector('.dw-shot:not(.flow-off) img')?.naturalWidth; i++) await new Promise((r) => setTimeout(r, 50));
  await new Promise((r) => setTimeout(r, 700));
  return { x: innerWidth * 0.4, y: innerHeight * 0.35, dpr: devicePixelRatio };
}
/** يصفّر العدّ على العمل الظاهر الآن. */
export function armDiscover() {
  const root = document.querySelector('#discoverStage');
  Object.assign(window.__discover, { others: 0, moved: 0, layers: 0, home: root.querySelector('.dw-shot:not(.flow-off)'), text: [...root.querySelectorAll('.dw-text')].find((n) => !n.inert) });
}
export function readDiscover() {
  const root = document.querySelector('#discoverStage'), shown = [...root.querySelectorAll('.dw-shot:not(.flow-off)')], texts = [...root.querySelectorAll('.dw-text')].filter((n) => !n.inert);
  const pic = shown[0]?.querySelector('.dw-book, .dw-full'), b = pic?.getBoundingClientRect(), { opened, others, moved, layers } = window.__discover;
  const action = root.querySelector('.dw-btn--go'), rect = action?.getBoundingClientRect();
  const top = rect && document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
  const face = [...action.querySelectorAll('.dw-face')].filter((n) => Number(getComputedStyle(n).opacity) > 0.95);
  const label = face.length === 1 && action.contains(top) ? face[0].textContent.trim() : null;
  return { label, film: root.querySelectorAll('.dw-film img').length, phone: innerWidth < 700,
    on: texts[0]?.dataset.ref ?? null, opened, others, moved: Number((moved ?? 0).toFixed(3)), layers, shots: shown.length, texts: texts.length, book: Boolean(shown[0]?.classList.contains('is-book')), width: b ? Math.round((b.width / innerWidth) * 100) : 0,
    drawn: Boolean(pic?.naturalWidth), rest: !root.querySelector('.dw-texts').classList.contains('flowing') };
}
/**
 * قلبة ثم رجوع قبل أن تهدأ (مقطع المالك، 1 يناير 2027): أول حركة للإصبع كانت تُظهر صورة السابق كاملة فوق الحالي إطارًا ثم تخفت. ما يُرى
 * من كل صورة شفافيتها في ما تركه ما فوقها؛ يُقارن قبل اللمسة وبعد أول حركاتها. الإصبع أحداث مؤشر من الصفحة: توقيتها هو المقصود.
 */
export async function quickReturn(waits) {
  const host = document.querySelector('#discoverStage .dw-scene'), frame = () => new Promise((r) => requestAnimationFrame(r)), pause = (ms) => new Promise((r) => setTimeout(r, ms));
  const y = innerHeight * 0.35, send = (type, x) => host.dispatchEvent(new PointerEvent(type, { bubbles: true, clientX: x, clientY: y, pointerId: 7, isPrimary: true, button: type === 'pointermove' ? -1 : 0 }));
  const shares = () => {
    const shots = [...host.querySelectorAll('.dw-shot')].map((n) => { const s = getComputedStyle(n); return { n, o: Number(s.opacity), z: Number(s.zIndex) || 0 }; }).sort((a, b) => b.z - a.z);
    let clear = 1; const out = new Map();
    for (const { n, o } of shots) { out.set(n, clear * o); clear *= 1 - o; }
    return out;
  };
  const runs = [];
  for (const wait of waits) {
    await pause(1300);
    const x0 = innerWidth * 0.3, x1 = innerWidth * 0.75;
    send('pointerdown', x0); for (let i = 1; i <= 6; i += 1) { await frame(); send('pointermove', x0 + i * 22); } await frame(); send('pointerup', x0 + 132);
    await pause(wait);
    send('pointerdown', x1); await frame();
    const before = shares(); let jump = 0;
    for (let i = 1; i <= 3; i += 1) { send('pointermove', x1 - 8 - i * 6); await frame(); await frame(); for (const [n, v] of shares()) jump = Math.max(jump, v - (before.get(n) ?? 0)); }
    for (let i = 4; i <= 16; i += 1) { send('pointermove', x1 - 8 - i * 9); await frame(); }
    await frame(); send('pointerup', x1 - 152);
    runs.push({ wait, jump: Number(jump.toFixed(3)) });
  }
  await pause(1300);
  return { runs, left: [...shares().values()].filter((v) => v > 0.02).length };
}
export function closeDiscover() { window.__discover?.destroy(); document.querySelector('#discoverStage')?.remove(); delete window.__discover; }

/** البحث بلا إنترنت: تقول «ما وصلنا» وزرها يُلمس، لا «ما لقينا» كأن العمل غير موجود. الشبكة تعود بعدها كما كانت. */
export async function searchWithoutNet() {
  const real = window.fetch;
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  window.fetch = async () => { throw new TypeError('Failed to fetch'); };
  try {
    document.querySelector('#bottomNav [data-arg="search"]').click();
    await wait(600);
    const input = document.querySelector('#worldSearch .dw-input');
    input.value = 'solo leveling';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    let note = null;
    // AniList قد يكون رفض طلبًا قبلها فيوقف طابوره حتى 20 ثانية: البحث يقولها بعد 8 (search.js: SAY_MS)
    for (let i = 0; i < 110 && !(note = document.querySelector('#worldSearch .dw-note')); i++) await wait(100);
    await wait(500);
    const button = [...(note?.querySelectorAll('button') ?? [])].find((b) => b.textContent.includes('أعد المحاولة'));
    const r = button?.getBoundingClientRect();
    const top = r && document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return { text: note?.innerText ?? document.querySelector('#worldSearch .dw-results')?.innerText.slice(0, 200) ?? null, kept: input.value, retry: Boolean(button && (top === button || button.contains(top))), height: r ? Math.round(r.height) : 0 };
  } finally { window.fetch = real; }
}

/**
 * البحث من داخل قسم، والتخزين يرفض كل كتابة، والمصدر لا يرد: كان يفتح على «الكل» وفارغًا (المالك، 31 ديسمبر 2026). يُقرأ
 * ما يراه: القسم المختار، والأغلفة العشرة، والأبواب، والحقل بنصه.
 */
export async function searchOnSection() {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms)), real = window.fetch, write = Storage.prototype.setItem;
  // قائمة حُفظت قبل أن تُحجب إحدى أعمالها («موجودة في التوب 8 حتى في آخر نسخة»، المالك، 2 يناير 2027): لا تعود بها
  const old = Array.from({ length: 10 }, (_, i) => ({ kind: 'manga', ref: i === 7 ? 'ext:my favorite vtuber is scary irl' : `ext:old ${i}`, n: i === 7 ? 166929 : 990100 + i, title: `قديم ${i}`, cover: '/v35/demo/manga2-cover.webp', small: '/v35/demo/manga2-cover.webp', genres: [], popularity: 9 }));
  localStorage.setItem('vantara.discover.feed.v1', JSON.stringify({ v: 1, at: Date.now(), partial: false, mTrend: old, mTop: old }));
  window.fetch = async (u, ...rest) => { if (/anilist|cinemeta/.test(String(u?.url ?? u))) throw new TypeError('Failed to fetch'); return real(u, ...rest); };
  Storage.prototype.setItem = function full() { throw new DOMException('full', 'QuotaExceededError'); };
  try {
    document.querySelector('#bottomNav [data-arg="search"]').click();
    let ten = [];
    for (let i = 0; i < 80 && ten.length < 8; i += 1) { await wait(100); ten = [...document.querySelectorAll('#worldSearch .dw-ten-b[data-ref]')]; }
    const input = document.querySelector('#worldSearch .dw-input'), r = input.getBoundingClientRect();
    return { on: document.querySelector('#worldSearch .dw-worlds .on')?.textContent.trim(), ten: ten.length, blocked: ten.filter((n) => /vtuber is scary/.test(n.dataset.ref)).length, kinds: [...new Set(ten.map((n) => n.dataset.kind))], doors: document.querySelectorAll('#worldSearch .dw-ask-b').length, field: r.width > 100 && Boolean(input.placeholder) };
  } finally { window.fetch = real; Storage.prototype.setItem = write; }
}
