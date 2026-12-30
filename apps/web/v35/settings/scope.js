/**
 * نطاق كل مجموعة إعدادات: أين يُحفظ ما فيها فعلًا. «هذا الحساب» يتبعك لكل جهاز (settings.patch أو سجل الحساب على الخادم)،
 * و«هذا الجهاز» يبقى هنا (localStorage)، و«الخادم كله» يصل كل الأعضاء. scope.test.js يثبت كل واحد من موضع حفظه.
 */
export const SCOPES = Object.freeze({
  account: { label: 'هذا الحساب', icon: 'user', note: 'يتبعك لكل جهاز تدخل منه بهذا الحساب' },
  device: { label: 'هذا الجهاز', icon: 'phone', note: 'يبقى على هذا الجهاز ولا يغيّر أجهزتك الأخرى' },
  server: { label: 'الخادم كله', icon: 'server', note: 'يصل كل أعضاء الخادم' },
});
/** حساب محلي لا خادم له: كل ما يخصه على هذا الجهاز. */
export const scopeOf = (scope, { localMode = false } = {}) => (localMode && scope === 'account' ? 'device' : scope);

const PHONE = '<svg class="icon" viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><rect x="6.5" y="2.5" width="11" height="19" rx="3"/><path d="M11 18.2h2"/></svg>';
export function scopeTag({ el, glyph }, scope, opts) {
  const s = SCOPES[scopeOf(scope, opts)];
  const tag = el('span', 'sg-scope');
  tag.innerHTML = s.icon === 'phone' ? PHONE : glyph(s.icon, { size: 15 });
  tag.append(el('span', null, s.label));
  tag.title = s.note;
  return tag;
}
