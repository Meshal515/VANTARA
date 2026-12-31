/**
 * المسارات بأسمائها: «العربية · OpenSubtitles» لا «ar، ar، ar». المتكرر يُجمع بعدده («العربية · Subsource ×3»).
 */
export function trackList(list, unsaved) {
  if (!list?.length) return null;
  let names;
  try { names = new Intl.DisplayNames(['ar'], { type: 'language' }); } catch { names = null; }
  const lang = (code) => {
    const c = String(code ?? '').trim();
    const tag = { ara: 'ar', arabic: 'ar', eng: 'en', english: 'en' }[c.toLowerCase()] ?? c;
    try { return (tag && /^[a-z]{2,3}(-[a-z0-9]+)?$/i.test(tag) && names?.of(tag)) || c || 'غير محددة'; } catch { return c || 'غير محددة'; }
  };
  const counts = new Map();
  for (const t of list) {
    const x = typeof t === 'string' ? { lang: t } : t;
    const text = `${lang(x.lang)}${x.label ? ` · ${x.label}` : ''}${x.saved === false ? ` (${unsaved})` : ''}`;
    counts.set(text, (counts.get(text) ?? 0) + 1);
  }
  return [...counts].map(([text, n]) => (n > 1 ? `${text} ×${n}` : text)).join('، ');
}
