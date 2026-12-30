/**
 * انتهت عضويتك في الخادم. لا يضيع شيء من بياناتك (المكتبة، التقدم، القوائم، الإعدادات)، والشاشة تقول ذلك أولًا، ثم زر
 * واحد يكمل بها على الجهاز، وتحته طريقان أهدأ.
 */

import { collectPassport, fileName, serialize } from '../lib/backup.js';
import { describeSave, savePassportFile } from '../lib/passport-file.js';

import { ICON, button, choiceRow, el, faceNode } from './entry-ui.js';
import { currentWorld } from './entry-world.js';

export function screenSafeExit({
  mount,
  serverName = 'الخادم',
  serverAvatarKey = null,
  sync = null,
  onContinueLocally,
  onOpenServers,
} = {}) {
  const root = el('main', 'vacct vacct--in vacct--page vacct--solid');
  root.setAttribute('aria-label', 'انتهت العضوية في الخادم');
  const panel = el('section', 'vacct__panel');

  const hero = el('div', 'vacct__hero vacct__hero--place');
  const wrap = el('div', 'vacct__face-wrap');
  wrap.append(faceNode({ avatarKey: serverAvatarKey, name: serverName }, { place: true, className: 'eface--away' }));
  hero.append(wrap);

  const head = el('div', 'vacct__head');
  const headText = el('div', 'vacct__head-text');
  headText.append(
    el('h2', 'vacct__title', `انتهت عضويتك في «${serverName}»`),
    el('p', 'vacct__subtitle', 'مكتبتك وتقدمك وتقييماتك وإعداداتك محفوظة كلها على هذا الجهاز.'),
  );
  head.append(headText);

  const localBtn = button('vacct__create', 'أكمل ببياناتي على هذا الجهاز', async () => {
    localBtn.disabled = true;
    localBtn.textContent = 'ننقل بياناتك…';
    try { await onContinueLocally?.(); } finally { if (localBtn.isConnected) { localBtn.disabled = false; localBtn.textContent = 'أكمل ببياناتي على هذا الجهاز'; } }
  });

  const serversBtn = choiceRow(ICON.server, 'ادخل خادمًا آخر', 'برابطه، أو أنشئ خادمك', () => void onOpenServers?.());

  const statusEl = el('p', 'vacct__hint');
  statusEl.setAttribute('role', 'status');
  const exportBtn = choiceRow(
    ICON.save,
    'احفظ نسخة من بياناتي',
    'ملف تستعيده على أي جهاز أو خادم',
    async () => {
      if (!sync?.user?.userId) {
        statusEl.textContent = 'اضغط «أكمل ببياناتي» أولًا، ثم احفظ النسخة من الإعدادات.';
        return;
      }
      try {
        // نفس طريق الحفظ في كل التطبيق (lib/passport-file.js): «حُفظ» = ملف دائم قُرئ وطابق، لا تنزيل لم يُتحقق منه
        const doc = await collectPassport({ sync });
        const result = await savePassportFile({ name: fileName(), content: serialize(doc) });
        statusEl.textContent = describeSave(result);
      } catch (error) {
        statusEl.textContent = String(error?.message ?? 'تعذّر تصدير الملف الآن.');
      }
    },
  );

  const main = el('div', 'vacct__main');
  const rows = el('div', 'vacct__fields');
  rows.append(serversBtn, exportBtn, statusEl);
  const foot = el('div', 'vacct__foot');
  foot.append(localBtn);
  main.append(rows, foot);
  panel.append(head, hero, main);
  root.append(panel);
  mount(root);
  currentWorld()?.to('page');
  return () => {};
}
