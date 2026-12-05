/**
 * واجهة الحركة القديمة للشاشات، فوق نظام الحركة المركزي (motion-system.js) — بلا GSAP.
 * الأسماء باقية كي لا تتغير الشاشات التي تستدعيها، والتنفيذ الوحيد في motion-system.js.
 */
import { fill, press, reduced as reducedMotion, reveal, run, DUR, EASE } from './motion-system.js';

export const reduced = reducedMotion;

/** نبضة الضغط (M10). */
export const pop = (node) => press(node);

/** ظهور العناصر المعلَّمة `[data-reveal]` داخل حاوية، بترتيبها (M07). */
export function revealIn(container, delay = 0) {
  if (!container) return;
  reveal(container.querySelectorAll('[data-reveal]'), { delay: delay * 1000 });
}

/** بطاقات شريط جديد: ظهور المحتوى الموحّد (M07)، مرة لكل عنصر. */
export function stripIn(cards) {
  reveal(cards);
}

/** شريط تقدّم البانر خلال مدة الشريحة (ثوانٍ). */
export function progressFill(bar, seconds, onDone) {
  return fill(bar, seconds * 1000, onDone);
}

/** بدّل العرض قبل الحركة: إن توقف مؤقت الرسوم في WebView يبقى الهدف ظاهرًا. */
export function swapViews(from, to, { onSwap } = {}) {
  if (from) {
    from.hidden = true;
    from.style?.removeProperty?.('opacity');
    from.style?.removeProperty?.('filter');
    from.style?.removeProperty?.('transform');
  }
  to.hidden = false;
  to.style?.removeProperty?.('opacity');
  onSwap?.();
  globalThis.window?.scrollTo?.({ top: 0, behavior: 'instant' });
  run(to, [{ opacity: 0, transform: 'translate3d(0, 8px, 0)' }, { opacity: 1, transform: 'none' }], { duration: DUR.enter, easing: EASE.enter, fill: 'backwards' });
}
