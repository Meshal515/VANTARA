/**
 * طيّ شريط الكمبيوتر وفتحه: حركة واحدة متصلة.
 *
 * كان انتقال لقطات (View Transitions): الصفحة الجديدة تُعرض كاملة بمقاسها الأخير من أول إطار ثم تنزلق، فيقفز كل ما
 * ليس على حافة الشريط (بلاغ المالك من ويندوز، 1 يناير 2027: «بدل ما يصير سلس يقفز»). صُوّرت إطاراتها: الأغلفة من 59
 * إلى 71 بكسل دفعة واحدة، والبحث والجرس خارج الشاشة، وأيقونات الشريط تنزل مئة بكسل.
 *
 * الآن عرض الشريط وهامش الصفحة وحدهما يتحركان (wide.css)، والصفحة تتسع فعلًا: كل إطار تخطيط حقيقي، فلا شيء يقفز.
 * كلفته على الرئيسيات 3 إلى 5ms للإطار (قيست في كروميوم)، والشريط للكمبيوتر وحده. وهنا ما لا يقدر عليه CSS:
 *   - ما يتغير ارتفاعه داخل الشريط (الأقسام الثلاثة من صف إلى عمود، والعناوين تغيب) ينزلق من مكانه إلى مكانه.
 *   - الشبكات لا تزيد عمودًا في نصف الحركة: كانت الأغلفة كلها تتبادل أماكنها. يبقى عددها وتكبر.
 */
import { DUR, EASE, run } from './motion-system.js';

const PARTS = '.rail-logo, .drawer-section svg, .drawer-section b, .drawer-item, .drawer-item > :is(.icon, .drawer-room-pic), .drawer-label, .drawer-me, .drawer-me > :is(img, .avatar-letter), .rail-toggle, .drawer-account-switch';
/** الشبكات التي ثُبّت عدد أعمدتها، حتى يتغيّر مقاس النافذة أو يرجع الشريط. */
const locked = new Set();
const unlock = (grid) => { grid.style.removeProperty('grid-template-columns'); locked.delete(grid); };
const columns = (grid) => getComputedStyle(grid).gridTemplateColumns.split(' ').length;

/** شبكات ظاهرة أعمدتها من العرض: أكثر من عمود، وعرضها يتبع الصفحة. */
function gridsIn(page) {
  const out = [];
  for (const grid of page.querySelectorAll('[class*="grid"], [class*="list"], [class*="eps"], [class*="shelf"]')) {
    if (locked.has(grid) || grid.style.gridTemplateColumns || !grid.checkVisibility?.({ contentVisibilityAuto: true })) continue;
    const box = grid.getBoundingClientRect();
    if (box.bottom < 0 || box.top > innerHeight) continue;
    const style = getComputedStyle(grid);
    if (style.display === 'grid' && style.gridAutoFlow.startsWith('row') && style.gridTemplateColumns.split(' ').length > 1) out.push(grid);
  }
  return out;
}

/**
 * @param {{ root: HTMLElement, rail: HTMLElement, page: HTMLElement | null, swap: () => void }} o `swap` يبدّل الصنف وحده.
 */
export function moveRail({ root, rail, page, swap }) {
  const parts = [...rail.querySelectorAll(PARTS)];
  const spot = (n) => { const r = n.getBoundingClientRect(); return { right: r.right, middle: r.top + r.height / 2, seen: r.width > 0 }; };
  const before = parts.map(spot);
  const held = (page ? gridsIn(page) : []).map((grid) => [grid, columns(grid)]);
  for (const [grid, n] of held) { grid.style.gridTemplateColumns = `repeat(${n}, minmax(0, 1fr))`; locked.add(grid); }

  root.classList.add('rail-moving');
  swap();
  // كل القياس قبل أول حركة. والأيقونة داخل بندها تتحرك بما زاد على إزاحته وحده
  const shifts = new Map(parts.map((n, i) => { const now = spot(n), was = before[i]; return [n, now.seen && was.seen ? [was.right - now.right, was.middle - now.middle] : [0, 0]]; }));
  parts.forEach((n) => {
    const own = shifts.get(n), base = shifts.get(n.parentElement) ?? [0, 0], dx = own[0] - base[0], dy = own[1] - base[1];
    if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) return;
    // `translate` لا `transform`: أيقونات الأقسام غير المختارة مصغّرة، والإزاحة داخل التصغير تنقص خُمسها
    run(n, [{ translate: `${dx}px ${dy}px` }, { translate: '0px 0px' }], { duration: DUR.enter, easing: EASE.enter });
  });
  clearTimeout(moveRail.timer);
  moveRail.timer = setTimeout(() => {
    root.classList.remove('rail-moving');
    // رجع العرض إلى ما كان: العدد الطبيعي هو المثبّت نفسه، فلا حاجة للتثبيت
    for (const grid of [...locked]) {
      const kept = grid.style.gridTemplateColumns, n = columns(grid);
      grid.style.removeProperty('grid-template-columns');
      if (grid.isConnected && grid.getClientRects().length && columns(grid) !== n) grid.style.gridTemplateColumns = kept;
      else unlock(grid);
    }
  }, DUR.enter + 60);
}
/** مقاس النافذة تغيّر: كل شبكة تحسب أعمدتها من جديد. */
export const releaseGrids = () => { for (const grid of [...locked]) unlock(grid); };
