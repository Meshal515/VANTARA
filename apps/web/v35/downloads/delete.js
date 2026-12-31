// Extracted from downloads.js (createDownloadsUI) by tools/agent/module-split.mjs factory.
// Closure inputs: stable = destructured once; live = read through $ctx getters so reassignments stay visible.
import { STATES } from '../../lib/downloads/model.js';
import { dropWorkArt } from '../../lib/downloads/art.js';
import { formatBytes } from '../../lib/downloads/units.js';
import { mixedCount, unitText } from './words.js';

export function createDownloadsDelete($ctx) {
  const { closeSheet, deps, el, ltr, openSheet, openWork, toast, view } = $ctx;
  // live: ctx

  // ───────────── الحذف (بتأكيد) والإلغاء ─────────────

  function confirmDelete(items, { title, all = false, ref = null, after = null }) {
    const bytes = items.reduce((s, i) => s + (Number(i.storage?.bytes ?? i.bytes) || 0), 0);
    openSheet((body) => {
      body.classList.add('dl-confirm');
      const h = el('h3', null, title);
      h.dir = 'auto';
      const p = el('p', 'dl-confirm-text');
      p.append(el('span', null, `${mixedCount(items)} ${items.length === 1 && items[0].kind !== 'episode' ? 'يُحذف' : 'تُحذف'} من هذا الجهاز`));
      if (bytes > 0) p.append(el('span', null, '، ويتحرّر '), ltr(el, formatBytes(bytes)));
      p.append(el('span', null, '. حسابك ومكتبتك وتقدّمك كما هي.'));
      const row = el('div', 'sheet-actions');
      const cancel = el('button', 'btn btn-secondary', 'أبقِه');
      cancel.type = 'button';
      cancel.onclick = () => closeSheet();
      const del = el('button', 'btn btn-danger', 'احذف');
      del.type = 'button';
      del.onclick = async () => {
        del.disabled = true;
        const freed = await $ctx.ctx.manager.remove(items.map((i) => i.id));
        if (all && ref) await dropWorkArt($ctx.ctx.store, ref);
        else if (ref == null) {
          // كل عمل لم يبقَ منه شيء على الجهاز: يُحذف فنه المحفوظ أيضًا
          for (const r of new Set(items.map((i) => i.work.ref))) if (!$ctx.ctx.manager.list().some((i) => i.work.ref === r)) await dropWorkArt($ctx.ctx.store, r);
        }
        closeSheet();
        after?.();
        // الصفحة الأصلية مفتوحة من الجهاز: تُعاد بما بقي، أو يُرجع منها إن لم يبق شيء
        const ref0 = items[0]?.work.ref;
        if (ref0 && view.localRef === ref0 && ['anime', 'cinema', 'detail'].includes(deps.currentPage?.())) {
          if ($ctx.ctx.manager.list().some((i) => i.work.ref === ref0 && i.state === STATES.ready)) void openWork(ref0);
          else deps.goBack?.();
        }
        const f = freed > 0 ? formatBytes(freed) : null;
        toast(f ? `حُذف وتحرّر ${f}` : 'حُذف من الجهاز');
      };
      row.append(cancel, del);
      body.append(h, p, row);
    }, { tone: items[0]?.section });
  }

  function confirmCancel(item) {
    openSheet((body) => {
      body.classList.add('dl-confirm');
      body.append(el('h3', null, `إلغاء تحميل ${unitText(item)}`));
      const p = el('p', 'dl-confirm-text', item.bytes > 0 || item.pages > 0 ? 'يُحذف ما وصل منه ويخرج من الطابور. للإبقاء عليه استعمل «أوقف مؤقتًا».' : 'يخرج من الطابور.');
      const row = el('div', 'sheet-actions');
      const keep = el('button', 'btn btn-secondary', 'تراجع');
      keep.type = 'button';
      keep.onclick = () => closeSheet();
      const go = el('button', 'btn btn-danger', 'ألغِ التحميل');
      go.type = 'button';
      go.onclick = async () => {
        go.disabled = true;
        await $ctx.ctx.manager.cancel(item.id);
        closeSheet();
        toast('أُلغي التحميل');
      };
      row.append(keep, go);
      body.append(p, row);
    }, { tone: item.section });
  }

  return { confirmCancel, confirmDelete };
}
