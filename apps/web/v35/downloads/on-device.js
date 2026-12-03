// Extracted from downloads.js (createDownloadsUI) by tools/agent/module-split.mjs factory.
// Closure inputs: stable = destructured once; live = read through $ctx getters so reassignments stay visible.
import { countText } from '../../lib/downloads/model.js';
import { artUrl, saveWorkArt } from '../../lib/downloads/art.js';
import { glyph } from '../icons.js';
import { tagWork } from '../../lib/removed-works.js';

export function createDownloadsOnDevice($ctx) {
  const { el, openWork, selectable, storage } = $ctx;
  // live: ctx

  /** مسار الجلب الأصلي للصور التي يرفض WebView قراءتها مباشرة. */
  function localArt(work) {
    return async (src) => (await import('../covers.js')).nativeCover(src, work.coverSource ?? null);
  }

  function cinemaArt(seasons, keys) {
    const images = {};
    for (const s of seasons ?? []) {
      const episodes = (s.episodes ?? []).filter((e) => keys.has(`s${s.n}e${e.n}`));
      if (!episodes.length) continue;
      if (s.poster) images[`season-s${s.n}`] = s.poster;
      for (const e of episodes) if (e.thumb ?? e.thumbHd) images[`still-s${s.n}e${e.n}`] = e.thumb ?? e.thumbHd;
    }
    return images;
  }

  function workCard(w) {
    const a = tagWork(el('article', 'work-card dl-card'), w.ref, w.work?.ref, w.work?.id);
    a.tabIndex = 0;
    a.setAttribute('role', 'link');
    a.setAttribute('aria-label', `${w.work.title} — ${countText(w.kind, w.count)} على الجهاز`);
    const frame = el('div', 'work-card-frame');
    const p = el('div', 'poster');
    if (w.work.color) p.style.background = `color-mix(in srgb, ${w.work.color} 40%, var(--surface-2))`;
    frame.append(p);
    const img = el('img');
    img.alt = '';
    img.decoding = 'async';
    void artUrl($ctx.ctx.store, w.ref, 'cover').then(async (u) => {
      // تنزيل حُفظ بلا غلاف (أغلفة المانجا قبل الإصلاح): يُستكمل مرة بمحرّك المصدر ثم يُعرض من الجهاز
      if (!u && navigator.onLine !== false && w.work.cover) {
        await saveWorkArt($ctx.ctx.store, w.work, { local: localArt(w.work) });
        u = await artUrl($ctx.ctx.store, w.ref, 'cover');
      }
      const src = u ?? (navigator.onLine !== false ? w.work.cover : null);
      if (!src) return;
      img.src = src;
      p.append(img);
    });
    const t = el('div', 'work-title', w.work.title);
    t.dir = 'auto';
    const m = el('div', 'work-meta', countText(w.kind, w.count));
    a.append(frame, t, m);
    selectable(a, 'device', w.ref, () => openWork(w.ref));
    a.onkeydown = (e) => { if (e.key === 'Enter') a.click(); };
    return a;
  }

  function empty(icon, title, hint) {
    const box = el('div', 'dl-empty');
    box.innerHTML = `<span class="dl-empty-icon">${glyph(icon, { size: 30 })}</span>`;
    box.append(el('b', null, title), el('p', null, hint));
    // المساحة لا تتعلق بوجود تنزيلات: الكاش وبقايا البث قد تكون جيجابايتات والقائمة فارغة
    const space = el('button', 'btn dl-empty-space');
    space.type = 'button';
    space.innerHTML = glyph('chart', { size: 16 });
    space.append(el('span', null, 'إدارة المساحة'));
    space.onclick = () => void storage.open();
    box.append(space);
    return box;
  }

  return { cinemaArt, empty, localArt, workCard };
}
