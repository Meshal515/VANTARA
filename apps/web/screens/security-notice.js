/**
 * «فُتح حسابك من جهاز جديد» (قرار المالك، 5 ديسمبر 2026): الحساب بلا رمز يُفتح من أي جهاز مقبول في الخادم،
 * وصاحبه يعرف. الخادم يحفظ كل تغيير أمني من جهاز أحدث (security-events.ts)؛ هنا تراه أجهزة صاحب الحساب الأقدم
 * عند دخول الرئيسية، فيختار «هذا أنا» (يُغلق للحساب كله، ولا يُسأل عنه ثانية) أو «لست أنا» (يُخرج ذلك الجهاز ويُرجع
 * كلمة المرور والرمز كما كانا).
 */
import { createStore } from '../lib/idb-store.js';
import { DUR, EASE, run } from '../v35/motion-system.js';
import { button, el } from './entry-ui.js';

const KIND_TEXT = {
  device_added: 'فُتح حسابك من جهاز جديد',
  owner_recovered: 'استُرجعت ملكية الخادم إلى جهاز جديد',
  pin_set: 'تغيّر رمز حسابك من جهاز جديد',
  pin_removed: 'أُزيل رمز حسابك من جهاز جديد',
  password_set: 'تغيّرت كلمة مرورك من جهاز جديد',
  password_removed: 'أُزيلت كلمة مرورك من جهاز جديد',
  device_revoked: 'أُخرج جهاز من حسابك من جهاز جديد',
};

const seenKey = (serverId, userId) => `vantara.security.seen.v1:${serverId}:${userId}`;

/**
 * ما أُجيب عنه. localStorage وحده لا يكفي: جهاز امتلأت مساحته يرفض الكتابة بصمت، فكان «هذا أنا» يضيع والسؤال نفسه يرجع كل
 * دخول (بلاغ المالك، 30 ديسمبر 2026: أكّد ثلاث مرات). فيُحفظ في قاعدة الجهاز أيضًا، وفي الذاكرة لهذه الجلسة.
 * المهلة 72 ساعة: ما بعدها لا يعود الحدث من الخادم، فالقائمة قصيرة.
 */
const DAY = 24 * 60 * 60 * 1000;
function createSeen(store = createStore({ name: 'vantara-notices', spaces: { seen: { ttlMs: 30 * DAY, maxBytes: 64 * 1024 } } })) {
  const session = new Map();
  const local = (key) => { try { const list = JSON.parse(localStorage.getItem(key) ?? '[]'); return Array.isArray(list) ? list : []; } catch { return []; } };
  const read = async (key) => {
    const kept = await Promise.resolve(store.get('seen', key)).then((e) => e?.value ?? e, () => null);
    return new Set([...local(key), ...(Array.isArray(kept) ? kept : []), ...(session.get(key) ?? [])]);
  };
  return {
    read,
    async add(key, ids) {
      session.set(key, [...(session.get(key) ?? []), ...ids]);
      const all = [...await read(key)].slice(-50);
      try { localStorage.setItem(key, JSON.stringify(all)); } catch { /* ممتلئة: قاعدة الجهاز تحفظه */ }
      await Promise.resolve(store.set('seen', key, all)).catch(() => {});
    },
  };
}

/**
 * `getSync()` يرجع المزامنة الحالية (تتبدل عند تبديل الخادم). `check()` آمن للنداء عند كل دخول للرئيسية:
 * نداء واحد للخادم، ولا نافذتين معًا.
 */
export function createSecurityNotice({ getSync, mount = (node) => document.body.append(node), notify = () => {}, seenStore }) {
  let open = null;
  const seen = createSeen(seenStore);

  async function check() {
    const sync = getSync();
    if (open || !sync?.signedIn || !sync.user?.userId || typeof sync.securityEvents !== 'function') return;
    const key = seenKey(sync.serverId ?? 'default', sync.user.userId);
    const [known, all] = await Promise.all([seen.read(key), sync.securityEvents().catch(() => [])]);
    const events = all.filter((e) => e?.id && !known.has(e.id));
    if (!events.length || open || getSync() !== sync) return;
    open = show(sync, key, events);
  }

  function show(sync, key, events) {
    const root = el('div', 'vacct vacct--in vacct--sheet security-notice');
    root.setAttribute('role', 'alertdialog');
    root.setAttribute('aria-modal', 'true');
    const panel = el('div', 'vacct__panel');
    const title = el('h2', 'vacct__title', KIND_TEXT[events[0].kind] ?? 'تغيير أمني على حسابك من جهاز جديد');
    const subtitle = el('p', 'vacct__subtitle', 'إن لم تكن أنت: «لست أنا» يُخرج ذلك الجهاز، ويعيد كلمة المرور والرمز كما كانا.');
    const headText = el('div', 'vacct__head-text');
    headText.append(title, subtitle);
    const head = el('div', 'vacct__head');
    head.append(headText);
    const when = new Intl.DateTimeFormat('ar', { weekday: 'long', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit', numberingSystem: 'latn' });
    const list = el('ul', 'vacct__events');
    for (const e of events) {
      const li = el('li');
      li.append(el('strong', null, KIND_TEXT[e.kind] ?? 'تغيير أمني'), el('small', null, when.format(new Date(e.at))));
      list.append(li);
    }
    const actions = el('div', 'vacct__actions-row');
    const mine = button('vacct__create', 'هذا أنا');
    const notMe = button('vacct__btn-danger', 'لست أنا');
    // يخرج بتلاشٍ، لا يختفي فجأة فوق الرئيسية
    const close = () => { open = null; root.inert = true; run(root, [{ opacity: 1 }, { opacity: 0 }], { duration: DUR.small, easing: EASE.move, onDone: () => root.remove() }); };
    mine.onclick = () => {
      void seen.add(key, events.map((e) => e.id));
      for (const e of events) void sync.confirmSecurityEvent?.(e.id).catch(() => {});
      close();
    };
    notMe.onclick = async () => {
      notMe.disabled = mine.disabled = true;
      // تغييرات الجهاز نفسه تُلغى معًا (security-events.ts)؛ أحدثها يكفي، والبقية للأجهزة الأخرى إن وُجدت
      const results = [];
      for (const e of events) results.push(await sync.undoSecurityEvent(e.id).catch(() => ({ ok: false })));
      const done = results.some((r) => r?.ok);
      void seen.add(key, events.map((e) => e.id));
      close();
      notify(done
        ? { title: 'أُخرج الجهاز من حسابك ✓', body: 'وكلمة المرور والرمز عادا كما كانا. ضع كلمة مرور إن لم تكن لك واحدة.' }
        : { title: 'تعذّر الإلغاء', body: 'انتهت المهلة أو انقطع الاتصال. أخرج الجهاز من «أجهزتي».' });
    };
    actions.append(mine, notMe);
    panel.append(head, list, actions);
    root.append(panel);
    mount(root);
    return root;
  }

  return { check };
}
