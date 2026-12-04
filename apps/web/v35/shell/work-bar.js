// Extracted from shell.js (mountV35) by tools/agent/module-split.mjs factory.
// Closure inputs: stable = destructured once; live = read through ctx getters so reassignments stay visible.
import { defaultUnitKey, mangaUnitNumber } from '../../lib/downloads/model.js';
import { displayName, editionRows, sourceRank, isFiller } from '../works.js';
import { chapterKeyOf } from '../reading.js';

export function createWorkBar(ctx) {
  const { closeDetailMenu, titleOf, toast } = ctx;
  // live: detailMenuAway, downloadsDeps, q, state

  /**
   * «تحميل» فصول المانجا: ورقة التنزيل المشتركة بفصول العمل كما تعرضها صفحته.
   * الذكي: الفصل من النسخة التي يختارها العمل نفسه لكل رقم (الأوثق بالعربي أولًا)؛
   * اليدوي: فصول النسخة المختارة وحدها، وما ليس فيها لا يُستبدل من غيرها.
   */
  function openMangaDownload(w) {
    const ref = String(w.id);
    const rows = (ctx.state.chapterSource ? editionRows(w, ctx.state.chapterSource) : w._chapters) ?? [];
    if (!rows.length) return toast('الفصول ما وصلت بعد، لحظة');
    const seen = new Set();
    const units = [];
    for (const r of rows) {
      const key = chapterKeyOf(ref, r);
      if (seen.has(key)) continue;
      seen.add(key);
      // -1 = بلا رقم (إعلان/مقدمة): مجهول يُرتَّب آخرًا، لا «الفصل -1» ولا الفصل الأول
      units.push({ key, number: mangaUnitNumber(r.number), title: r.chapter?.name ?? null, row: r });
    }
    units.sort((a, b) => (a.number ?? Infinity) - (b.number ?? Infinity));
    const next = ctx.state.nextRow ? chapterKeyOf(ref, ctx.state.nextRow) : null;
    const cover = w.coverImage?.extraLarge ?? w.coverImage?.large ?? null;
    const work = {
      ref, title: titleOf(w), cover,
      banner: w.wideBanner ?? (w.bannerImage && w.bannerImage !== w.coverImage?.large ? w.bannerImage : null), color: w.coverImage?.color ?? null,
      // المصدر الذي جاء منه الغلاف: به يُحفظ على الجهاز (Referer/كوكي الموقع)
      coverSource: (w._editions ?? []).find((e) => e.manga?.thumbnailUrl && e.manga.thumbnailUrl === cover)?.sourceId ?? w._editions?.[0]?.sourceId ?? null,
    };
    ctx.downloadsDeps.open({
      section: 'manga',
      kind: 'manga',
      work,
      snapshot: w,
      units,
      current: defaultUnitKey(units, next),
      sources: async () => (w._editions ?? []).filter((e) => e.chapters?.length).map((e) => ({ id: e.sourceId, name: displayName(e.label, e.sourceId) + (isFiller(e.sourceId) ? ' · إنجليزي' : ''), note: `${e.chapters.length}` })),
      build: async (list, choice) => {
        const manual = choice.mode === 'manual' ? new Map(editionRows(w, choice.sourceId).map((r) => [chapterKeyOf(ref, r), r])) : null;
        // الذكي: نفس الفصل (بالرقم) عند نسخ العمل الأخرى، بترتيب ثقة المصادر. فصل بلا صفحات أو مصدر رفضه
        // يُكمل من غيره بدل أن يفشل «المصدر رفض الطلب» وعند غيره الفصل كاملًا (كما يفعل القارئ)
        const alternatesOf = (row) => {
          if (manual || !Number.isFinite(row?.number) || row.number < 0) return [];
          return (w._editions ?? [])
            .filter((e) => e.sourceId !== row.sourceId)
            // DLX1: بديل بالرقم فقط حين يكون واحدًا بالضبط في ذلك المصدر؛ مصدر يحمل فصلين بالرقم نفسه (موسمان، جزءان)
            // غموض، فلا يُنزَّل منه فصل آخر بصمت
            .map((e) => { const same = editionRows(w, e.sourceId).filter((r) => r.number === row.number); return same.length === 1 ? same[0] : null; })
            .filter((r) => r?.chapter)
            .sort((a, b) => sourceRank(a.sourceId) - sourceRank(b.sourceId))
            .slice(0, 4)
            .map((r) => ({ sourceId: r.sourceId, chapter: r.chapter, sourceName: displayName(r.label, r.sourceId) }));
        };
        const specs = [];
        for (const u of list) {
          const row = manual ? manual.get(u.key) : u.row;
          if (!row?.chapter) continue;
          specs.push({
            section: 'manga',
            work,
            unit: { key: u.key, number: u.number, title: u.title },
            source: { mode: choice.mode, sourceId: row.sourceId, sourceName: choice.sourceName ?? displayName(null, row.sourceId) },
            request: { sourceId: row.sourceId, chapter: row.chapter, alternates: alternatesOf(row) },
          });
        }
        if (!specs.length) throw new Error(manual ? 'المصدر المختار لا يحمل هذه الفصول' : 'لا فصول قابلة للتنزيل');
        return specs;
      },
    });
  }

  function toggleDetailMenu(force) {
    const menu = ctx.q('detailMenu');
    if (!menu) return;
    const open = force ?? !menu.classList.contains('open');
    if (!open) return closeDetailMenu();
    menu.classList.add('open');
    ctx.q('detailScrim')?.classList.add('open');
    ctx.q('detailTools')?.querySelector('[aria-haspopup]')?.setAttribute('aria-expanded', 'true');
    // لمسة خارج القائمة أو Esc تغلقها
    const away = (e) => {
      if (e.type === 'keydown' && e.key !== 'Escape') return;
      if (e.type === 'pointerdown' && (menu.contains(e.target) || ctx.q('detailTools')?.contains(e.target))) return;
      // Esc يغلق القائمة وحدها، لا يرجع من الصفحة أيضًا
      if (e.type === 'keydown') e.stopPropagation();
      closeDetailMenu();
    };
    ctx.detailMenuAway = away;
    document.addEventListener('pointerdown', away, true);
    document.addEventListener('keydown', away, true);
  }

  return { openMangaDownload, toggleDetailMenu };
}
