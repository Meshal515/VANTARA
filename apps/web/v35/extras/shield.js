/**
 * «درع الحرق»: لقطة الحلقة التي لم تشاهدها واسمها وقصتها مموّهة، وتظهر حين تشاهدها. أسلوب وحده بلا كود يعمل.
 * عيبه: اللقطة الجميلة لا تُرى قبل المشاهدة، لهذا هو مطفأ حتى تختاره.
 */
import { style } from './pages.js';

const NEW = ':not(.seen, .soon)';
const row = (what) => `.v35[data-shield] :is(#anime .er, #anime .sp, #anime .an-er, #anime .wl-track button, #cinema .cn-ep)${NEW} ${what}`;
const CSS = `
${row(':is(.th, .an-er-art, .cn-ep-art)')} { overflow: hidden; }
${row('img')} { filter: blur(18px) saturate(0.8); transform: scale(1.25); }
${row(':is(.tx b, .tx p, .an-er-title, .cn-ep-title, .cn-ep-over)')}, .v35[data-shield] #anime .sp${NEW} > b { filter: blur(7px); user-select: none; }
.v35[data-shield] #cinema .cn-ep.bare .cn-ep-art { filter: none; }
`;

export const shield = Object.freeze({
  id: 'shield', on: false,
  title: 'درع الحرق',
  note: 'يموّه لقطة الحلقة التي لم تشاهدها واسمها وقصتها. تظهر بعد أن تشاهدها.',
  words: 'حرق أحداث تمويه إخفاء لقطات سبويلر spoiler',
  start({ root }) {
    const off = style(root.ownerDocument, 'shield', CSS);
    root.dataset.shield = '';
    return () => { delete root.dataset.shield; off(); };
  },
});
