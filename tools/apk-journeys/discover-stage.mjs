/**
 * مسرح رحلة «اكتشف» (30 ديسمبر 2026): بنر الصفحة بوحداته وأساليبه نفسها (scene.js وshared-element.js) وأعمال ثابتة بلا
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
  const seen = (window.__discover = { opened: 0, others: 0, moved: 0, leaned: 0, home: null });
  const work = (i, kind) => ({ ref: `${kind}:${i}`, kind, type: 'movie', form: 'فيلم', title: `W${i}`, score: 8, year: 2026, genres: [], cover: art(i * 110, 200), small: art(i * 110, 200), wide: art(i * 110, 480) });
  const list = [work(1, 'cinema'), work(2, 'manga'), work(3, 'cinema')];
  const parts = createParts({ el, glyph, genreAr: (g) => g });
  const scene = createScene({ el, glyph, parts, dice: '', open: () => { seen.opened += 1; }, inList: () => false, toggleList() {}, openPick() {} });
  page.append(scene.host);
  scene.set(list);
  const watch = () => {
    if (!stage.isConnected) return;
    const win = scene.host.querySelector('.jt');
    if (win && seen.home) {
      // العمل الغالب على النافذة الآن: آخر لوح شفافيته فوق النصف
      const top = [...win.querySelectorAll('.jt-plate')].filter((n) => Number(getComputedStyle(n).opacity) > 0.5).pop()?.firstElementChild.src;
      if (top && top !== seen.home) seen.others += 1;
      const m = new DOMMatrix(getComputedStyle(win).transform);
      seen.leaned = Math.max(seen.leaned, Math.abs(m.m13));
      seen.moved = Math.max(seen.moved, Math.abs(1 - win.getBoundingClientRect().width / stage.clientWidth));
    }
    requestAnimationFrame(watch);
  };
  requestAnimationFrame(watch);
  for (let i = 0; i < 40 && !scene.host.querySelector('.jt-plate img')?.naturalWidth; i++) await new Promise((r) => setTimeout(r, 50));
  await new Promise((r) => setTimeout(r, 700));
  return { x: innerWidth * 0.4, y: innerHeight * 0.35, dpr: devicePixelRatio };
}
/** يصفّر العدّ على العمل الظاهر الآن. */
export function armDiscover() { Object.assign(window.__discover, { others: 0, moved: 0, leaned: 0, home: document.querySelector('#discoverStage .jt-plate:last-of-type img')?.src }); }
export function readDiscover() {
  const root = document.querySelector('#discoverStage'), win = root.querySelector('.jt'), b = win.getBoundingClientRect();
  const { opened, others, moved, leaned } = window.__discover;
  return { on: root.querySelector('.dw-text:last-child')?.dataset.ref, opened, others, moved: Number(moved.toFixed(3)), leaned: Number(leaned.toFixed(3)),
    windows: root.querySelectorAll('.jt').length, plates: root.querySelectorAll('.jt-plate').length, texts: root.querySelectorAll('.dw-text').length, book: win.classList.contains('is-book'), width: Math.round((b.width / innerWidth) * 100) };
}
export function closeDiscover() { document.querySelector('#discoverStage')?.remove(); delete window.__discover; }
