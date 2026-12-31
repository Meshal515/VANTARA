/**
 * «علامة الحشو»: حلقة ليست من القصة الأصلية (filler) أو ملخص لما مضى تُعلَّم في القائمة، فتتخطاها إن شئت. العلامة من MAL،
 * وهي في الرد نفسه الذي نأخذ منه أسماء الحلقات، فلا طلب جديد.
 * عيبه: للأنمي وحده، وما لم يعلّمه MAL لا يظهر.
 */
import { malFlags } from '../../lib/anime-meta.js';
import { style, watchPages } from './pages.js';

const CSS = `
.v35 .ex-mark { flex: none; display: inline-block; margin-inline-end: 7px; padding: 0 8px; border-radius: 99px; background: rgba(255, 255, 255, 0.12); color: #fff; font-size: 11px; font-weight: 700; line-height: 20px; vertical-align: 1px; }
.v35 .sp > .ex-mark { justify-self: start; margin: 4px 0 0; }
`;
/** أين تقف العلامة في صف الحلقة، في كل شكل من أشكال الصفحة. */
const spot = (row) => row.querySelector('.an-er-sub') ?? row.querySelector('.tx') ?? row;

export const filler = Object.freeze({
  id: 'filler', on: true,
  title: 'علامة الحشو',
  note: 'تُعلَّم حلقات الأنمي التي ليست من القصة الأصلية، وحلقات الملخص، فتتخطاها إن شئت.',
  words: 'فلر filler حشو ملخص تخطي حلقات',
  start(ctx) {
    const doc = ctx.root.ownerDocument, off = style(doc, 'filler', CSS);
    const stop = watchPages({ root: ctx.root, works: { anime: ctx.works.anime } }, (page, work) => {
      const flags = malFlags(work.idMal);
      for (const row of page.querySelectorAll('.er[data-ep], .sp[data-ep], .an-er[data-ep]')) {
        const text = flags?.[Number(row.dataset.ep)] === 'filler' ? 'حشو' : flags?.[Number(row.dataset.ep)] === 'recap' ? 'ملخص' : '';
        const mark = row.querySelector('.ex-mark');
        if (!text) { mark?.remove(); continue; }
        if (mark?.textContent === text) continue;
        mark?.remove();
        const node = doc.createElement('span');
        node.className = 'ex-mark';
        node.textContent = text;
        if (spot(row) === row.querySelector('.an-er-sub')) spot(row).prepend(node); else spot(row).append(node);
      }
    });
    return () => { stop(); off(); for (const n of doc.querySelectorAll('.ex-mark')) n.remove(); };
  },
});
