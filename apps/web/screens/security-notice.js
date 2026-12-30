/**
 * «انفتح حسابك من جهاز جديد» (قرار المالك، 5 ديسمبر 2026): الحساب بلا رمز يُفتح من أي جهاز مقبول في الخادم،
 * وصاحبه يعرف. الخادم يحفظ كل تغيير أمني من جهاز أحدث (security-events.ts)؛ هنا تراه أجهزة صاحب الحساب الأقدم
 * عند دخول الرئيسية، فيختار «هذا أنا» (لا يُعرض ثانية على هذا الجهاز) أو «لست أنا» (يُخرج ذلك الجهاز ويُرجع
 * كلمة المرور والرمز كما كانا). على حساب المالك «هذا أنا» يعتمد الجهاز لإدارة الخادم أيضًا (admin-devices.ts).
 */
import { el } from './gate-carousel.js';

const KIND_TEXT = {
  device_added: 'انفتح حسابك من جهاز جديد',
  owner_recovered: 'استُرجعت ملكية الخادم إلى جهاز جديد',
  pin_set: 'تغيّر رمز حسابك من جهاز جديد',
  pin_removed: 'أُزيل رمز حسابك من جهاز جديد',
  password_set: 'تغيّرت كلمة مرورك من جهاز جديد',
  password_removed: 'أُزيلت كلمة مرورك من جهاز جديد',
  device_revoked: 'أُخرج جهاز من حسابك من جهاز جديد',
};

const seenKey = (serverId, userId) => `vantara.security.seen.v1:${serverId}:${userId}`;

function readSeen(key) {
  try {
    const list = JSON.parse(localStorage.getItem(key) ?? '[]');
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

function markSeen(key, ids) {
  // المهلة 72 ساعة: ما بعدها لا يعود الحدث من الخادم، فالقائمة تبقى قصيرة
  try { localStorage.setItem(key, JSON.stringify([...new Set([...readSeen(key), ...ids])].slice(-50))); } catch { /* يُعرض ثانية فقط */ }
}

/**
 * `getSync()` يرجع المزامنة الحالية (تتبدل عند تبديل الخادم). `check()` آمن للنداء عند كل دخول للرئيسية:
 * نداء واحد للخادم، ولا نافذتين معًا.
 */
export function createSecurityNotice({ getSync, mount = (node) => document.body.append(node), notify = () => {} }) {
  let open = null;

  async function check() {
    const sync = getSync();
    if (open || !sync?.signedIn || !sync.user?.userId || typeof sync.securityEvents !== 'function') return;
    const key = seenKey(sync.serverId ?? 'default', sync.user.userId);
    const seen = new Set(readSeen(key));
    const events = (await sync.securityEvents().catch(() => [])).filter((e) => e?.id && (e.needsAdmin || !seen.has(e.id))); // طلب الإدارة يبقى حتى يُقرَّر
    if (!events.length || open || getSync() !== sync) return;
    open = show(sync, key, events);
  }

  function show(sync, key, events) {
    const root = el('div', 'vacct vacct--in security-notice');
    root.setAttribute('role', 'alertdialog');
    root.setAttribute('aria-modal', 'true');
    const panel = el('div', 'vacct__panel');
    const title = el('h2', 'vacct__title', KIND_TEXT[events[0].kind] ?? 'تغيير أمني على حسابك من جهاز جديد');
    const list = el('ul', 'vacct__hint');
    for (const e of events) {
      list.append(el('li', null, `${KIND_TEXT[e.kind] ?? 'تغيير أمني'} · ${new Date(e.at).toLocaleString('ar')}`));
    }
    const hint = el('p', 'vacct__hint', 'إذا ما كان أنت، «لست أنا» يُخرج ذلك الجهاز من حسابك ويرجّع كلمة المرور والرمز كما كانت.');
    const forAdmin = events.filter((e) => e.needsAdmin);
    if (forAdmin.length) hint.textContent += ' و«هذا أنا» يسمح له بإدارة الخادم.';
    const actions = el('div', 'vacct__actions-row');
    const mine = el('button', 'vacct__btn-ghost', 'هذا أنا');
    mine.type = 'button';
    const notMe = el('button', 'vacct__btn-danger', 'لست أنا');
    notMe.type = 'button';
    const close = () => { root.remove(); open = null; };
    mine.onclick = async () => {
      notMe.disabled = mine.disabled = true;
      const results = [];
      for (const e of forAdmin) results.push(await sync.adminCall('approve-device', { eventId: e.id }).catch(() => ({ ok: false })));
      const approved = results.every((r) => r?.ok);
      // لم يُعتمد (انقطاع): لا يُعلَّم مقروءًا، فيُسأل عنه عند الدخول القادم
      markSeen(key, events.filter((e) => approved || !forAdmin.includes(e)).map((e) => e.id));
      close();
      if (!approved) notify({ title: 'تعذّر اعتماد الجهاز لإدارة الخادم', body: 'تأكد من النت. نسألك عنه مرة ثانية عند فتح التطبيق.' });
    };
    notMe.onclick = async () => {
      notMe.disabled = mine.disabled = true;
      // تغييرات الجهاز نفسه تُلغى معًا (security-events.ts)؛ أحدثها يكفي، والبقية للأجهزة الأخرى إن وُجدت
      const results = [];
      for (const e of events) results.push(await sync.undoSecurityEvent(e.id).catch(() => ({ ok: false })));
      const done = results.some((r) => r?.ok);
      markSeen(key, events.map((e) => e.id));
      close();
      notify(done
        ? { title: 'أُخرج الجهاز من حسابك ✓', body: 'وكلمة المرور والرمز رجعت كما كانت. حط كلمة مرور إذا ما عندك.' }
        : { title: 'تعذّر الإلغاء', body: 'انتهت المهلة أو انقطع الاتصال. أخرج الجهاز من «أجهزتي».' });
    };
    actions.append(notMe, mine);
    panel.append(title, list, hint, actions);
    root.append(panel);
    mount(root);
    return root;
  }

  return { check };
}
