// «وضع أول زائر» (المالك، 1 يناير 2027): التطبيق كأنه حُمّل الآن، في Debug وحده، وعلى كل شاشة طريق الرجوع إلى نسختك.
// الفصل نفسه في VisitorMode.kt (أندرويد) وvisitor.cjs (ويندوز): مكان حفظ آخر، ونسختك لا تُلمس.
import { glyph } from './icons.js';

const call = (args) => {
  const native = globalThis.Capacitor?.isNativePlatform?.() ? globalThis.Capacitor.Plugins?.SystemUi : null;
  const go = native?.visitor ?? globalThis.VantaraDesktop?.visitor;
  return go ? Promise.resolve(go.call(native ?? globalThis.VantaraDesktop, args)) : Promise.resolve(null);
};
let state = { available: false, active: false }, asked = null;
/** حال الوضع: يُسأل مرة. ما لا يعرفه (الويب، ونسخة أقدم) غير متاح. */
export const visitorReady = () => (asked ??= call({}).then((s) => { state = { available: s?.available === true, active: s?.active === true }; return state; }, () => state));
export const visitorState = () => state;
export const enterVisitor = () => call({ on: true });
export const leaveVisitor = () => call({ on: false });

/** علامة صغيرة فوق كل الشاشات ما دمت زائرًا: اللمسة الأولى تقول ما هي، والثانية ترجع. */
export async function mountVisitorMark(doc = document) {
  if (!(await visitorReady()).active || doc.querySelector('.visitor-mark')) return null;
  const mark = doc.createElement('button');
  mark.type = 'button'; mark.className = 'visitor-mark'; mark.setAttribute('aria-label', 'أنت أول زائر. ارجع إلى نسختك'); mark.setAttribute('aria-expanded', 'false');
  mark.innerHTML = `${glyph('eye', { size: 18 })}<span>ارجع إلى نسختي</span>`;
  let fold = 0;
  mark.onclick = () => {
    clearTimeout(fold);
    if (mark.getAttribute('aria-expanded') === 'true') { mark.disabled = true; void leaveVisitor().catch(() => { mark.disabled = false; }); return; }
    mark.setAttribute('aria-expanded', 'true');
    fold = setTimeout(() => mark.setAttribute('aria-expanded', 'false'), 5000);
  };
  doc.body.append(mark);
  return mark;
}
