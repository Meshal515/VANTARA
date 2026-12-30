/** يُحقن في الصفحة: هل العنصر ظاهر فعلًا للمستخدم؟ (حجم، شفافية مركّبة، داخل الشاشة، لا شيء يغطي مركزه) */
export const VISIBLE_FN = `(node) => {
  if (!node || !node.isConnected) return false;
  const r = node.getBoundingClientRect();
  if (r.width < 4 || r.height < 4 || r.bottom <= 0 || r.top >= innerHeight || r.right <= 0 || r.left >= innerWidth) return false;
  for (let n = node; n && n.nodeType === 1; n = n.parentElement) {
    const s = getComputedStyle(n);
    if (s.visibility === 'hidden' || s.display === 'none' || Number(s.opacity) < 0.05) return false;
  }
  const x = Math.min(Math.max(r.left + r.width / 2, 0), innerWidth - 1);
  const y = Math.min(Math.max(r.top + r.height / 2, 0), innerHeight - 1);
  const top = document.elementFromPoint(x, y);
  return Boolean(top && (top === node || node.contains(top) || top.contains(node)));
}`;
