/**
 * «كم باقي لك»: تحت عنوان الحلقات، كم حلقة لم تشاهدها وكم ساعة تأخذ. من مدة الحلقة المعروفة وسجلك، بلا طلب.
 * عيبه: المدة متوسط الحلقة، فالرقم تقريبي («نحو»).
 */
import { style, watchPages } from './pages.js';

const unit = (n, one, two, few, many) => (n === 1 ? one : n === 2 ? two : n >= 3 && n <= 10 ? `${n} ${few}` : `${n} ${many}`);
export function spanAr(minutes) {
  const m = Math.max(5, Math.round(minutes / 5) * 5), h = Math.floor(m / 60), r = m % 60;
  if (!h) return `${r} دقيقة`;
  const hours = unit(h, 'ساعة', 'ساعتان', 'ساعات', 'ساعة');
  // فوق عشر ساعات لا تعني الدقائق شيئًا
  return r && h < 10 ? `${hours} و${r} دقيقة` : hours;
}
/** @param {{ unseen: number, minutes: number|null, started: boolean }} w */
export function leftLine({ unseen, minutes, started }) {
  if (!started || !unseen) return '';
  const eps = unit(unseen, 'حلقة واحدة', 'حلقتان', 'حلقات', 'حلقة');
  return `باقي لك ${eps}${minutes ? `، نحو ${spanAr(unseen * minutes)}` : ''}`;
}

const CSS = '.v35 .ex-left { margin: 6px 0 0; font-size: 13.5px; font-weight: 600; line-height: 1.6; color: var(--text-3); }';

export const left = Object.freeze({
  id: 'left', on: true,
  title: 'كم باقي لك',
  note: 'يكتب تحت «الحلقات» كم حلقة لم تشاهدها، وكم ساعة تأخذ.',
  words: 'الوقت المتبقي ساعات حلقات باقي',
  start(ctx) {
    const doc = ctx.root.ownerDocument, off = style(doc, 'left', CSS);
    const stop = watchPages(ctx, (page, work, section) => {
      const host = page.querySelector(section === 'anime' ? '.aw-eps-titles' : '.cn-sf-head, .cn-eps-head');
      if (!host) return;
      const text = leftLine(work.left?.() ?? { unseen: 0 });
      let line = section === 'anime' ? host.querySelector('.ex-left') : host.nextElementSibling?.classList.contains('ex-left') ? host.nextElementSibling : null;
      if (!text) { line?.remove(); return; }
      if (!line) { line = doc.createElement('p'); line.className = 'ex-left'; if (section === 'anime') host.append(line); else host.after(line); }
      if (line.textContent !== text) line.textContent = text;
    });
    return () => { stop(); off(); for (const n of doc.querySelectorAll('.ex-left')) n.remove(); };
  },
});
