// Extracted from shell.js (mountV35) by tools/agent/module-split.mjs factory.
// Closure inputs: stable = destructured once; live = read through ctx getters so reassignments stay visible.

export function createSheets(ctx) {
  const { el, sheetItem, toast } = ctx;
  // live: closeSheet, openSheet

  function openTextActions(value) {
    ctx.openSheet((body) => {
      const preview = el('p', 'copy-preview', value.length > 180 ? `${value.slice(0, 180)}…` : value);
      preview.dir = 'auto';
      body.append(preview,
        sheetItem('copy', 'نسخ', async () => {
          try { await navigator.clipboard.writeText(value); toast('نُسخ النص'); }
          catch { toast('تعذّر النسخ'); }
          ctx.closeSheet();
        }),
        sheetItem('share', 'مشاركة', async () => {
          ctx.closeSheet();
          try {
            if (navigator.share) await navigator.share({ text: value });
            else { await navigator.clipboard.writeText(value); toast('نُسخ النص للمشاركة'); }
          } catch (error) { if (error?.name !== 'AbortError') toast('تعذّرت المشاركة'); }
        }),
      );
    });
  }

  return { openTextActions };
}
