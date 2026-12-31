/**
 * اسم العمل أو شعاره في أي بنر: مكان واحد حيّ (lib/work-logos.js يعرف الشعار، وهنا يُعرض).
 *
 *   - شعار جاهز: في الإطار الأول.
 *   - شعار معروف لم يُحمَّل: المكان محجوز لحظة، فلا يُرى الاسم ثم يتحول شعارًا.
 *   - غير معروف: الاسم، والشعار يحل محله حين يصل ولو بعد دقيقة.
 *
 * كل بنر يعطي عقدتيه بأسلوبه، والسلوك واحد. `stay`: الاسم يبقى في الصفحة للقارئ الآلي ويُخفى بـ`has-logo`.
 */
import { DUR, EASE, reduced, run } from './motion-system.js';
import { logoImage, logoReady, savedLogo, watchLogo } from '../lib/work-logos.js';

/** كم ينتظر المكان الفارغ شعارًا معروفًا قبل أن يُكتب الاسم. */
const HOLD = 700;

/**
 * @param {HTMLElement} box
 * @param {{ ref?: string|null, logo?: string|null, ask?: (() => Promise<string|null|undefined>)|null, name: () => HTMLElement, picture: (src: string) => HTMLElement, stay?: boolean, on?: (src: string|null) => void }} o
 */
export function liveMark(box, { ref = null, logo = null, ask = null, name, picture, stay = false, on = null }) {
  const src = logo ?? savedLogo(ref);
  let word = null;
  const write = () => { if (word) return; word = name(); box.append(word); };
  const show = (url, soft) => {
    const img = picture(url), old = word;
    box.classList.add('has-logo');
    if (stay) { if (!old) write(); box.prepend(img); } else if (old) old.replaceWith(img); else box.append(img);
    on?.(url);
    if (soft && box.isConnected && !reduced()) run(img, [{ opacity: 0 }, { opacity: 1 }], { duration: DUR.enter, easing: EASE.move, fill: 'none' });
  };
  if (src && logoReady(src)) { show(src, false); return box; }
  if (src) {
    if (stay) { write(); box.classList.add('is-waiting'); }
    const late = setTimeout(() => { box.classList.remove('is-waiting'); if (!box.classList.contains('has-logo')) write(); }, HOLD);
    void logoImage(src).then((ok) => { if (ok) { clearTimeout(late); box.classList.remove('is-waiting'); } });
  } else write();
  if (src || ask) watchLogo({ ref, logo, ask, on: (url) => show(url, true) });
  return box;
}
