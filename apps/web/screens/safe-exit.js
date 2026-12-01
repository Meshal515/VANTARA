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
  const root = el('main', 'vacct vacct--in vacct--solid');
  root.setAttribute('aria-label', 'انتهت العضوية في الخادم');

  const panel = el('section', 'vacct__panel');
  const shield = el('div', 'vacct__shield-badge');
  shield.innerHTML =
    '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<path d="M12 3.5 19 6.2v5.3c0 4.2-2.8 7.4-7 8.9-4.2-1.5-7-4.7-7-8.9V6.2Z"/><path d="m9 12 2.2 2.2L15.5 9.8"/></svg>';
  const headText = el('div', 'vacct__head-text');
  headText.append(
    el('h2', 'vacct__title', `انتهت عضويتك في «${serverName}»`),
    el(
      'p',
      'vacct__subtitle',
      'بياناتك الشخصية ما زالت محفوظة بالكامل على جهازك (مكتبتك، فصولك المقروءة، تقييماتك، وإعداداتك). اختر مسار المتابعة:',
    ),
  );

  const actions = el('div', 'vacct__fields');
  const CHEV =
    '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m15 6-6 6 6 6"/></svg>';

  const localBtn = el('button', 'vacct__create', 'المتابعة محليًا ببياناتي');
  localBtn.type = 'button';
  localBtn.onclick = () => void onContinueLocally?.();

  const makeChoice = (iconSvg, title, sub, onClick, accent = false) => {
    const b = el('button', 'vacct__choice');
    b.type = 'button';
    const ic = el('span', `vacct__choice-ic${accent ? ' vacct__choice-ic--accent' : ''}`);
    ic.innerHTML = iconSvg;
    const body = el('span', 'vacct__choice-body');
    body.append(el('strong', null, title), el('small', null, sub));
    const chev = el('span', 'vacct__choice-chev');
    chev.innerHTML = CHEV;
    b.append(ic, body, chev);
    b.onclick = onClick;
    return b;
  };

  const SERVER_IC =
    '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="4.5" width="16" height="6" rx="1.5"/><rect x="4" y="13.5" width="16" height="6" rx="1.5"/><path d="M8 7.5h.01M8 16.5h.01"/></svg>';
  const EXPORT_IC =
    '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v11M7.5 10.5 12 15l4.5-4.5M5 20h14"/></svg>';

  const serversBtn = makeChoice(
    SERVER_IC,
    'الانتقال إلى خادم آخر',
    'افتح واجهة الخوادم للانضمام أو إنشاء خادم شخصي ونقل بياناتك إليه',
    () => void onOpenServers?.(),
    true,
  );

  const statusEl = el('p', 'vacct__hint');
  const exportBtn = makeChoice(
    EXPORT_IC,
    'حفظ نسخة احتياطية على جهازي',
    'ملف VANTARA Passport لاستعادته على أي جهاز أو خادم متى شئت',
    async () => {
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
    },
  );

  actions.append(localBtn, serversBtn, exportBtn);
  panel.append(shield, headText, actions, statusEl);
  root.append(panel);
  mount(root);
  return () => {};
}
