// Extracted from downloads.js (createDownloadsUI) by tools/agent/module-split.mjs factory.
// Closure inputs: stable = destructured once; live = read through $ctx getters so reassignments stay visible.
import { countText } from '../../lib/downloads/model.js';
import { artUrl, saveWorkArt } from '../../lib/downloads/art.js';
import { glyph } from '../icons.js';
import { tagWork } from '../../lib/removed-works.js';
import { cardWork } from '../card-life.js';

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
      for (const e of episodes) if (e.thumb) images[`still-s${s.n}e${e.n}`] = e.thumb;
    }
    return images;
  }

  /**
   * لقطات حلقات الأنمي المحمّلة (طلب المالك 20 نوفمبر: «يحمل ما يحتاج مثل صورة الحلقة مع كل تحميل»): كالسينما،
   * فتظهر صفوف الحلقات بصورها بلا إنترنت. المصدر بترتيب صفحة الأنمي نفسها (metahub ثم AniList ثم ani.zip).
   */
  async function animeArt(work, snapshot, numbers) {
    const images = {};
    const nums = [...numbers].map(Number).filter((n) => Number.isFinite(n) && n > 0);
    if (!nums.length) return images;
    const { loadAnimeArt, loadHdStills } = await import('../../lib/anime-art.js');
    const id = String(work?.ref ?? '').replace(/^anime:/, '');
    const art = await loadAnimeArt(id).catch(() => null);
    const hd = art ? await loadHdStills(art).catch(() => ({})) : {};
    for (const n of nums) {
      const src = hd?.[String(n)]?.mid ?? snapshot?.thumbs?.[n]?.thumbnail ?? art?.episodes?.[String(n)]?.image ?? null;
      if (src) images[`still-e${n}`] = src;
    }
    return images;
  }

  /** فن العمل وصور وحداته معًا، بلا انتظار من الواجهة (الشبكة قد تأخذ ثوانٍ). */
  function saveDownloadArt(store, work, section, snapshot, items) {
    void (async () => {
      const extras = section === 'cinema' ? cinemaArt(snapshot?.seasons, new Set(items.map((i) => i.unit.key)))
        : section === 'anime' ? await animeArt(work, snapshot, new Set(items.map((i) => i.unit.number ?? 1))).catch(() => ({}))
          : {};
      await saveWorkArt(store, work, { local: localArt(work), extras });
    })().catch(() => {});
  }

  function workCard(w) {
    const a = cardWork(tagWork(el('article', 'work-card dl-card'), w.ref, w.work?.ref, w.work?.id), { ref: String(w.ref ?? ''), work: { title: w.work.title, poster: w.work.cover, color: w.work.color } });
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

  return { empty, saveDownloadArt, workCard };
}
