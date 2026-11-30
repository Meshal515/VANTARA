/**
 * VANTARA Safe Exit — الخروج الآمن عند انتهاء عضوية المستخدم في الخادم.
 *
 * يضمن عدم ضياع أي بيانات شخصية (المكتبة، التقدم، العلامات، القوائم، الإعدادات)
 * ويمنح المستخدم ثلاثة مسارات واضحة ومهدئة.
 */

import { collectPassport, fileName, serialize } from '../lib/backup.js';

const el = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
};

export function screenSafeExit({
  mount,
  serverName = 'الخادم',
  sync = null,
  onContinueLocally,
  onOpenServers,
} = {}) {
  const root = el('main', 'vacct vacct--in');
  root.style.background = '#060608';
  root.setAttribute('aria-label', 'انتهت العضوية في الخادم');

  const panel = el('section', 'vacct__panel');
  const shield = el('div');
  shield.style.cssText = 'width:46px;height:46px;border-radius:14px;display:grid;place-items:center;background:rgba(255,255,255,0.08);border:1px solid rgba(255,255,255,0.14);color:#f5f5f7';
  shield.innerHTML =
    '<svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor" aria-hidden="true">' +
    '<path fill-rule="evenodd" clip-rule="evenodd" d="M12 2.4C11.6 2.4 11.2 2.5 10.8 2.65L4.6 5.1C3.65 5.48 3 6.4 3 7.42V11.8C3 16.55 6.3 20.65 11.2 21.85C11.73 21.98 12.27 21.98 12.8 21.85C17.7 20.65 21 16.55 21 11.8V7.42C21 6.4 20.35 5.48 19.4 5.1L13.2 2.65C12.8 2.5 12.4 2.4 12 2.4ZM15.53 9.47C15.92 9.86 15.92 10.49 15.53 10.88L11.78 14.63C11.39 15.02 10.76 15.02 10.37 14.63L8.47 12.73C8.08 12.34 8.08 11.71 8.47 11.32C8.86 10.93 9.49 10.93 9.88 11.32L11.08 12.51L14.12 9.47C14.51 9.08 15.14 9.08 15.53 9.47Z"/>' +
    '</svg>';
  const headText = el('div', 'vacct__head-text');
  headText.append(
    el('h2', 'vacct__title', `انتهت عضويتك في «${serverName}»`),
    el(
      'p',
      'vacct__subtitle',
      'بياناتك الشخصية لا تزال محفوظة بالكامل على جهازك (مكتبتك، فصولك المقروءة، تقييماتك، وإعداداتك). اختر كيف ترغب في المتابعة:',
    ),
  );

  const actions = el('div', 'vacct__fields');

  const localBtn = el('button', 'vacct__create', 'المتابعة محليًا ببياناتي');
  localBtn.type = 'button';
  localBtn.onclick = () => void onContinueLocally?.();

  const serversBtn = el('button', 'vacct__sec-item');
  serversBtn.type = 'button';
  serversBtn.style.cssText = 'width:100%;text-align:start;cursor:pointer;border:0;color:inherit';
  const srvCopy = el('div', 'vacct__sec-copy');
  srvCopy.append(el('strong', null, 'الانتقال إلى خادم آخر'), el('small', null, 'افتح واجهة الخوادم للانضمام أو إنشاء خادم شخصي ونقل بياناتك إليه'));
  serversBtn.append(srvCopy);
  serversBtn.onclick = () => void onOpenServers?.();

  const exportBtn = el('button', 'vacct__sec-item');
  exportBtn.type = 'button';
  exportBtn.style.cssText = 'width:100%;text-align:start;cursor:pointer;border:0;color:inherit';
  const expCopy = el('div', 'vacct__sec-copy');
  expCopy.append(el('strong', null, 'حفظ نسخة احتياطية على جهازي'), el('small', null, 'ملف بياناتك الشامل لاستعادته على أي جهاز أو خادم متى شئت'));
  exportBtn.append(expCopy);
  const statusEl = el('p', 'vacct__hint');

  exportBtn.onclick = async () => {
    if (!sync?.user?.userId) {
      statusEl.textContent = 'انتقل محليًا أولًا لحفظ النسخة.';
      return;
    }
    try {
      const doc = await collectPassport({ sync });
      const text = serialize(doc);
      const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName();
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 15_000);
      statusEl.textContent = 'تم حفظ ملف نسختك بنجاح ✓';
    } catch {
      statusEl.textContent = 'تعذّر تصدير الملف الآن.';
    }
  };

  actions.append(localBtn, serversBtn, exportBtn);
  panel.append(shield, headText, actions, statusEl);
  root.append(panel);
  mount(root);
  return () => {};
}
