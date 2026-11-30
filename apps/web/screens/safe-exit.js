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
  expCopy.append(el('strong', null, 'تصدير نسختي الاحتياطية (JSON)'), el('small', null, 'احفظ ملف بياناتك الشامل على جهازك لاستعادته متى شئت'));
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
  panel.append(headText, actions, statusEl);
  root.append(panel);
  mount(root);
  return () => {};
}
