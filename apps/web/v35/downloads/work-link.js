// Extracted from downloads.js (createDownloadsUI) by tools/agent/module-split.mjs factory.
// Closure inputs: stable = destructured once; live = read through $ctx getters so reassignments stay visible.
import { artDataUrl, durableUrl } from '../../lib/downloads/art.js';
import { playerTune } from '../../lib/tune/player.js';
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
    // شعار العمل وبنره وغلافه من نسخة التحميل نفسها، ثم الرابط الحقيقي إن وُجد إنترنت: المشغّل يعرض الشعار لا اسم العمل
    const online = navigator.onLine !== false;
    const saved = async (kind, fallback) => (await artDataUrl($ctx.ctx.store, item.work.ref, kind).catch(() => null)) ?? (online && durableUrl(fallback) ? fallback : null);
    const [logo, backdrop, poster] = await Promise.all([saved('logo', item.work.logo), saved('banner', item.work.banner), saved('cover', item.work.cover)]);
    try {
      await native.play({
        id: item.id,
        title: item.work.title,
        ...(logo ? { logo } : {}),
        ...(backdrop ? { backdrop } : {}),
        ...(poster ? { poster } : {}),
        section: item.section,
        animeId: String(item.work.ref).split(':').slice(1).join(':'),
        episode: item.unit.number ?? 1,
        position: position ?? 0,
        tune: playerTune({ section: item.section, animeId: String(item.work.ref).split(':')[1], country: item.work.country ?? null }),
        format: item.kind === 'movie' ? 'MOVIE' : 'SERIES',
        // التأثير الزجاجي كما يطبّقه الويب: المشغّل الأصلي يلبسه لأزراره
        ...(globalThis.document?.documentElement?.dataset?.material === 'glass' ? { material: 'glass' } : {}),
      });
    } catch (e) {
      toast(`تعذّر التشغيل: ${e?.message ?? e}`);
    }
  }

  return { playItem, sheetButton };
}
