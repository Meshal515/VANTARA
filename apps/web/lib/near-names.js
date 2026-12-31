/**
 * «هل تقصد»: كلمة ناقصة حرفًا أو حرفين (Awaking بدل Awakening) لا يجدها مصدر ولا AniList. الأسماء التي يعرفها الجهاز أصلًا (رئيسيتك،
 * مكتبتك، سجلك، وقاموس الأسماء) تكفي لتصحيحها بلا أي طلب.
 */
const norm = (s) => String(s ?? '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f\u064b-\u0652]/g, '').replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
/** كم حرفًا بين كلمتين (إضافة، حذف، تبديل، قلب جارين)، أو `max + 1` إن زاد. */
export function distance(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let before = null, prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    const row = [i];
    let low = i;
    for (let j = 1; j <= b.length; j += 1) {
      const same = a[i - 1] === b[j - 1];
      row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (same ? 0 : 1));
      if (before && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) row[j] = Math.min(row[j], before[j - 2] + 1);
      low = Math.min(low, row[j]);
    }
    if (low > max) return max + 1;
    before = prev; prev = row;
  }
  return prev[b.length];
}
/** أقرب الأسماء لما كُتب، الأقرب أولًا. الاسم كله، أو كلمة منه حين تكون الكتابة كلمة واحدة. @returns {string[]} */
export function nearNames(q, names, { limit = 3 } = {}) {
  const want = norm(q);
  if (want.length < 4) return [];
  const max = want.length < 6 ? 1 : want.length < 14 ? 2 : 3, single = !want.includes(' '), found = new Map();
  for (const name of names) {
    const n = norm(name);
    if (!n || found.has(n)) continue;
    let d = distance(want, n, max);
    if (d > max && single && n.includes(' ')) for (const w of n.split(' ')) if (w.length > 3) d = Math.min(d, distance(want, w, max) + 0.5);
    if (d > 0 && d <= max + 0.5) found.set(n, [d, n.length, String(name)]);
  }
  return [...found.values()].sort((x, y) => x[0] - y[0] || x[1] - y[1]).slice(0, limit).map((x) => x[2]);
}
