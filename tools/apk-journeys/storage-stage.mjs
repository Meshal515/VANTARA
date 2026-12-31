// «ذاكرة التطبيق الصغيرة ممتلئة» (بلاغ المالك، 31 ديسمبر 2026) داخل WebView الحقيقي: يُملأ localStorage بنسخ الأعمال كما كان يملؤه
// الاستعمال الطويل، ثم يُقلع التطبيق فتنتقل إلى IndexedDB، ويُحفظ الإعداد الذي كان يُرفض، ويبقى بعد إعادة التشغيل.

// كل دالة تُرسل إلى الصفحة وحدها: لا تعتمد على شيء خارجها.

/** يملأ المساحة حتى لا يُحفظ فيها إعداد. يرجع هل رُفض فعلًا: رحلة على مساحة فيها متسع لا تثبت شيئًا. */
export function fillStorage() {
  const WORKS = 'vantara.v35.works', FILL = 'vantara.journey.fill';
  const works = Object.fromEntries(Array.from({ length: 2500 }, (_, i) => [`ext:journey ${i}`, { key: `journey ${i}`, title: `Journey ${i}`, note: 'ص'.repeat(900) }]));
  localStorage.setItem(WORKS, JSON.stringify(works));
  let size = 1024 * 1024, text = '';
  while (size >= 64) { try { localStorage.setItem(FILL, text + 'ط'.repeat(size)); text += 'ط'.repeat(size); } catch { size = Math.floor(size / 2); } }
  let refused = false;
  try { localStorage.setItem('vantara.journey.setting', 'س'.repeat(400)); localStorage.removeItem('vantara.journey.setting'); } catch { refused = true; }
  return { refused, works: localStorage.getItem(WORKS).length, fill: text.length };
}

/** بعد الإقلاع: كم انتظر النقل، وهل الأعمال كلها موجودة، وهل يُحفظ إعداد حقيقي من طريقه المعتاد. */
export async function readAfterMove({ save }) {
  const WORKS = 'vantara.v35.works', FILL = 'vantara.journey.fill';
  const [{ storageFor }, { pref, setPref }] = await Promise.all([import('/lib/roomy-storage.js'), import('/lib/prefs.js'), import('/lib/tune/index.js')]);
  const from = performance.now();
  while (localStorage.getItem(WORKS) != null && performance.now() - from < 10_000) await new Promise((r) => setTimeout(r, 50));
  const works = JSON.parse(storageFor(WORKS)?.getItem(WORKS) ?? '{}');
  const out = {
    movedMs: localStorage.getItem(WORKS) == null ? Math.round(performance.now() - from) : null, first: works['ext:journey 0']?.title ?? null, last: works['ext:journey 2499']?.title ?? null,
    fill: localStorage.getItem(FILL)?.length ?? 0, warned: [...document.querySelectorAll('.toast, [role="status"]')].some((n) => n.textContent.includes('ممتلئة')),
  };
  if (save) out.saved = setPref('play.skip', 45, { layer: 'device' });
  out.skip = pref('play.skip');
  return out;
}
export async function emptyStorage() {
  const WORKS = 'vantara.v35.works', FILL = 'vantara.journey.fill';
  const [{ storageFor }, { resetPref }] = await Promise.all([import('/lib/roomy-storage.js'), import('/lib/prefs.js'), import('/lib/tune/index.js')]);
  localStorage.removeItem(FILL); storageFor(WORKS)?.removeItem(WORKS); resetPref('play.skip', { layer: 'device' });
}
