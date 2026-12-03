// Extracted from downloads.js (createDownloadsUI) by tools/agent/module-split.mjs factory.
// Closure inputs: stable = destructured once; live = read through $ctx getters so reassignments stay visible.
import { glyph } from '../icons.js';

export function createDownloadsWorkLink($ctx) {
  const { el, toast } = $ctx;
  // live: ctx

  function sheetButton(icon, label, run, danger = false) {
    const b = el('button', `sheet-item${danger ? ' sheet-item--danger' : ''}`);
    b.type = 'button';
    b.innerHTML = glyph(icon);
    b.append(el('span', null, label));
    b.onclick = run;
    return b;
  }

  /** تشغيل الحلقة/الفيلم المحفوظ: الملف المحلي وحده، بلا طلب سيرفر. */
  async function playItem(item, { position } = {}) {
    if (!item) return toast('هذه الحلقة لم تعد على الجهاز');
    const native = $ctx.ctx.caps.video ? (await import('../../lib/downloads/index.js')).nativeDownloads() : null;
    if (!native?.play) return toast('التشغيل من الجهاز يعمل في تطبيق Android وويندوز');
    try {
      await native.play({
        id: item.id,
        title: item.work.title,
        section: item.section,
        animeId: String(item.work.ref).split(':').slice(1).join(':'),
        episode: item.unit.number ?? 1,
        position: position ?? 0,
        format: item.kind === 'movie' ? 'MOVIE' : 'SERIES',
      });
    } catch (e) {
      toast(`تعذّر التشغيل: ${e?.message ?? e}`);
    }
  }

  return { playItem, sheetButton };
}
