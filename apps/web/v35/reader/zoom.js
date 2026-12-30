// Extracted from reader.js (openSmartReader) by tools/agent/module-split.mjs factory.
// Closure inputs: stable = destructured once; live = read through $ctx getters so reassignments stay visible.
import { zoomAround } from '../reader-zoom.js';

export function createReaderZoom($ctx) {
  // live: q

  // ── التكبير (من الإعدادات فقط) ──

  // التكبير: الصفحة تبدأ من مكانها على الشاشة بلا قفزة، وتكبر وتصغر حول موضع الإصبعين، وتتحرك معهما،
  // والسحب بإصبع لا يُخرجها من الشاشة (reader-zoom.js). كان يكبّر الصورة حول مركزها ويبدأ من نسخة في وسط الشاشة.
  const zoom = { scale: 1, t: { x: 0, y: 0 }, base: null, view: null, pinch: null, pan: null };

  const layerPoint = (x, y) => { const r = $ctx.q('rdZoom').getBoundingClientRect(); return { x: x - r.left, y: y - r.top }; };

  const midOf = (t) => layerPoint((t[0].clientX + t[1].clientX) / 2, (t[0].clientY + t[1].clientY) / 2);

  function openZoom(frame, cx, cy, scale = 1) {
    const img = frame.querySelector('img');
    if (!img) return false;
    const z = $ctx.q('rdZoom');
    const zi = $ctx.q('rdZoomImg');
    zi.decoding = 'sync';
    zi.src = img.src;
    z.hidden = false;
    const layer = z.getBoundingClientRect();
    const r = img.getBoundingClientRect();
    zoom.base = { left: r.left - layer.left, top: r.top - layer.top, width: r.width, height: r.height };
    zoom.view = { left: 0, top: 0, width: layer.width, height: layer.height };
    place(zi);
    zoom.scale = 1;
    zoom.t = { x: 0, y: 0 };
    if (scale !== 1) {
      const p = layerPoint(cx, cy);
      Object.assign(zoom, zoomAround({ base: zoom.base, scale: 1, t: zoom.t, from: p, to: p, ratio: scale }));
    }
    follow(frame, z, zi);
    paintZoom();
    return true;
  }

  const place = (n) => Object.assign(n.style, { left: `${zoom.base.left}px`, top: `${zoom.base.top}px`, width: `${zoom.base.width}px`, height: `${zoom.base.height}px` });

  /** عربي الصفحة طبقة فوق صورتها إلى أن تجهز الصورة النهائية: يكبر معها، وما يصل منه أو يتبدّل وأنت مكبّر يظهر هنا أيضًا. */
  let watcher = null;
  function follow(frame, z, zi) {
    const mirror = () => {
      const src = frame.querySelector(':scope > img')?.src;
      if (src && zi.src !== src) zi.src = src;
      const bubbles = frame.querySelector(':scope > .rd-tl-layer')?.cloneNode(true) ?? null;
      z.querySelector('.rd-tl-layer')?.remove();
      if (bubbles) { place(bubbles); z.append(bubbles); }
    };
    mirror();
    watcher?.disconnect();
    let queued = false;
    watcher = new MutationObserver(() => { if (queued) return; queued = true; requestAnimationFrame(() => { queued = false; if (!z.hidden) { mirror(); paintZoom(); } }); });
    watcher.observe(frame, { childList: true, subtree: true, attributes: true, attributeFilter: ['src'] });
  }

  function closeZoom() {
    const z = $ctx.q('rdZoom');
    if (z.hidden) return false;
    z.hidden = true;
    watcher?.disconnect();
    watcher = null;
    z.querySelector('.rd-tl-layer')?.remove();
    zoom.scale = 1;
    zoom.pinch = null;
    zoom.pan = null;
    zoom.tap = null;
    zoom.lastTap = null;
    return true;
  }

  function paintZoom() {
    for (const n of $ctx.q('rdZoom').children) n.style.transform = `translate(${zoom.t.x}px, ${zoom.t.y}px) scale(${zoom.scale})`;
  }

  const dist = (t) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);

  return { closeZoom, dist, layerPoint, midOf, openZoom, paintZoom, zoom };
}
