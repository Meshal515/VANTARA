/**
 * القصة المطوية، واحدة في صفحات الأعمال الثلاث وورقة السيرفرات و«اكتشف».
 *
 * كانت تُقص بـline-clamp، وعلامته «…» في نص لاتيني محاذى لليمين تُرسم خارج الهامش أو في سطر وحدها، و«المزيد» يظهر أو يحجز
 * سطره وإن لم يُخفَ شيء. الآن الارتفاع أسطر كاملة، وحين يفيض النص فعلًا يتلاشى آخر سطره في اتجاه قراءته ويظهر «المزيد».
 * الأسلوب في core.css (`.story`)، وعدد الأسطر `--story-lines` حيث يختلف.
 */

const known = new WeakMap();
const isFolded = (p) => (p.classList.contains('wl-desc') ? !p.classList.contains('open') : p.classList.contains('clamped'));

/** يقيس بعد كل تغيير في النص أو العرض. نص لم يُركّب بعد ارتفاعه صفر: يُقاس حين يأخذ مكانه (المراقب). */
export function measureStory(p) {
  if (!p) return;
  const { more } = known.get(p) ?? {};
  const folded = isFolded(p);
  const over = folded && p.scrollHeight > p.clientHeight + 2;
  p.classList.toggle('is-over', over);
  if (over) p.dataset.flow = globalThis.getComputedStyle?.(p)?.direction === 'ltr' ? 'ltr' : 'rtl';
  if (more) more.hidden = folded && !over;
}

// مراقب واحد للتطبيق كله: العرض يتغيّر مع الدوران والنافذة والخط حين يصل
let watcher = null;
const watch = (p) => { if (!globalThis.ResizeObserver) return; (watcher ??= new globalThis.ResizeObserver((all) => { for (const e of all) if (e.target.isConnected) measureStory(e.target); else watcher.unobserve(e.target); })).observe(p); };

/**
 * @param {HTMLElement} p فقرة القصة (بصنف `clamped` حين تُطوى)
 * @param {HTMLElement | null} [more] زر «المزيد»: يُخفى ما لم يفض النص
 * @param {{ now?: boolean }} [opts] now: نص وصل إلى صفحة تُرى، ومن يصل محتواها يقيس أماكنه بعد هذا مباشرة. «المزيد» يُحسم الآن:
 *   كان يغيب لحظة القياس ثم يعود، فيُحسب ما تحته أعلى بسطر ويبدأ حركته من خارج الشاشة («الفصول» ترمش، 31 ديسمبر 2026)
 */
export function foldStory(p, more = null, { now = false } = {}) {
  p.classList.add('story');
  if (more) more.hidden = true;
  const first = !known.has(p);
  known.set(p, { more });
  // المراقب يقيسها أول مرة في إطارها نفسه قبل أن تُرسم، والتخطيط جاهز: القياس هنا كان يحسب الصفحة كلها في منتصف بنائها
  if (first && globalThis.ResizeObserver) watch(p);
  if (now || !first || !globalThis.ResizeObserver) measureStory(p);
}

/** «المزيد» و«أقل». يعيد هل صارت مطوية. */
export function toggleStory(p, more = known.get(p)?.more) {
  const folded = p.classList.toggle('clamped');
  if (more) more.textContent = folded ? 'المزيد' : 'أقل';
  measureStory(p);
  if (more && !folded) more.hidden = false;
  return folded;
}
