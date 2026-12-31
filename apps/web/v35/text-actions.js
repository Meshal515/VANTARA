import { spoken } from './clip-text.js';

/** النصوص العادية تُنسخ من قائمة VANTARA؛ حقول التحرير تحتفظ بتحديد Android. */
export function copyableText(target) {
  if (!(target instanceof Element)) return null;
  // رسائل المجلس لها قائمة عائمة خاصة بها؛ لا تُفتح قائمة النسخ العامة فوقها.
  if (target.closest('input, textarea, [contenteditable], button, a, [role="button"], .work-card, .mt-body')) return null;
  const node = target.closest('[data-copyable], .pf-bio, blockquote, p, h1, h2, h3');
  const value = node ? spoken(node).trim() : ''; // الاسم كاملًا ولو قُص على الشاشة
  return value && value.length <= 4000 ? value : null;
}

export function editableText(target) {
  return target instanceof Element && Boolean(target.closest('input, textarea, [contenteditable]'));
}
