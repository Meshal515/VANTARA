/**
 * «إدارة الخادم»: روابط الدعوة وطلبات الانضمام. الأعضاء وإجراءاتهم في owner-panel.js (قائمة واحدة، لا اثنتان).
 * القاعدة: لا نقول «لا يوجد» إلا إذا ردّ الخادم فعلًا، ولا «تم» إلا إذا نجح. الفشل يُذكر بسببه ومعه «حاول مجددًا».
 */
import { countLabel } from '../plural.js';
import { requestNumber } from '../../lib/request-number.js';

/** نتيجة أي طلب إدارة بلا رمي: انقطاع الشبكة يصير { ok: false, status: 0 }. */
export const settle = (promise) => Promise.resolve(promise).then((out) => out ?? { ok: false, status: 0 }, (error) => ({ ok: false, status: error?.status ?? 0, data: null }));

/** سبب الفشل كما يفهمه المالك. */
export function manageError(out, fallback = 'تعذّر تنفيذ الإجراء. حاول مجددًا') {
  const code = out?.data?.error;
  if (code === 'limit_reached' || code === 'server_full') return 'الخادم مكتمل: 10 أعضاء. أرشف حسابًا خاملًا أولًا';
  if (code === 'invalid_avatar') return 'الخادم لم يقبل هذه الصورة. اختر صورة أخرى'; // /v1/server/meta
  if (code === 'already_processed') return 'انتهى هذا الطلب من قبل';
  if (code === 'owner_password_required') return 'اكتب كلمة مرور المالك مرة واحدة لتدير الخادم من هذا الجهاز';
  if (code === 'server_unavailable') return 'الخادم متوقف مؤقتًا. لم يتغيّر شيء، حاول لاحقًا';
  if (out?.status === 403) return 'متاح لمالك الخادم فقط';
  if (out?.status === 401) return 'انتهت الجلسة. ادخل حسابك من جديد';
  if (!out?.status) return 'لا يوجد اتصال بالخادم. لم يتغيّر شيء';
  return fallback;
}

/** ما بقي من الوقت بلفظ عربي صحيح: «يومين»، «5 ساعات»، «43 دقيقة». */
export function timeLeft(at, now = Date.now()) {
  const minutes = Math.max(1, Math.ceil((at - now) / 60_000));
  if (minutes < 60) return countLabel(minutes, 'minute');
  const hours = Math.round(minutes / 60);
  return hours < 48 ? countLabel(hours, 'hour') : countLabel(Math.round(hours / 24), 'day');
}

export function createServerManage(ctx) {
  const { avatarNode, canManage, doubleConfirm, el, openSheet, serverUrl, sync, toast } = ctx;

  const button = (cls, text, run) => {
    const b = el('button', cls, text);
    b.type = 'button';
    if (run) b.onclick = run;
    return b;
  };

  function sheetHead(title, text) {
    const wrap = el('div', 'vs-sheet');
    const head = el('div', 'vs-head');
    head.append(el('h3', null, title), el('p', null, text));
    wrap.append(head);
    return wrap;
  }

  /** فشل التحميل: السبب وزر إعادة، لا قائمة فارغة تكذب. */
  function failed(host, out, retry) {
    const box = el('div', 'vs-failed');
    box.append(el('p', 'vs-empty', out?.status ? manageError(out, 'تعذّر التحميل من الخادم.') : 'لا يوجد اتصال بالخادم.'), button('vs-pill-btn', 'حاول مجددًا', retry));
    host.replaceChildren(box);
  }

  /** قائمة من الخادم: { items } أو { error }. الفراغ لا يُصدَّق إلا من رد ناجح (strict). */
  const fetchList = (load) => Promise.resolve().then(() => load({ strict: true })).then((items) => ({ items: Array.isArray(items) ? items : [] }), (error) => ({ error: { status: error?.status ?? 0 } }));

  function openServerInvitesSheet() {
    if (!canManage()) return;
    const srvUrl = serverUrl();
    openSheet((body) => {
      const wrap = sheetHead('روابط الدعوة والمشاركة', 'شارك عنوان الخادم أو أنشئ رابط دعوة مؤقتًا للأعضاء الجدد.');
      const actions = el('div', 'sheet-actions');
      const copyLink = async (link, done) => {
        try { await navigator.clipboard.writeText(link); toast(done); }
        catch { toast('انسخ الرابط يدويًا'); outBox.replaceChildren(linkCard(link)); }
      };
      const linkCard = (link) => {
        const card = el('div', 'vs-code-card');
        const code = el('code', null, link);
        code.dir = 'ltr';
        card.append(code);
        return card;
      };
      const newInvite = button('btn btn-primary', 'إنشاء رابط دعوة');
      actions.append(button('btn btn-secondary', 'نسخ رابط الخادم', () => void copyLink(srvUrl, 'نُسخ رابط الخادم ✓')), newInvite);
      const outBox = el('div');
      const list = el('div', 'vs-list');

      const load = async () => {
        list.replaceChildren(el('p', 'vs-empty', 'نجلب الروابط النشطة…'));
        const { items, error } = await fetchList(sync.listServerInvites);
        if (error) return failed(list, error, () => void load());
        if (!items.length) return list.replaceChildren(el('p', 'vs-empty', 'لا توجد روابط دعوة نشطة حاليًا.'));
        list.replaceChildren(...items.map((inv) => {
          const item = el('div', 'vs-row');
          const copy = el('div', 'vs-row-copy');
          copy.append(el('strong', null, `استُعمل ${inv.uses} من ${inv.max_uses}`), el('small', null, `ينتهي خلال ${timeLeft(inv.expires_at)}`));
          item.append(copy, button('vs-pill-btn vs-pill-btn--danger', 'إلغاء', () => doubleConfirm({
            title: 'إلغاء رابط الدعوة؟',
            text: 'سيتوقف هذا الرابط فورًا ولن يتمكن أحد من الانضمام عبره.',
            step1Label: 'متابعة',
            finalTitle: 'تأكيد إلغاء الدعوة',
            finalText: 'لا يؤثر الإلغاء على الأعضاء الذين انضموا مسبقًا.',
            finalLabel: 'ألغِ الرابط',
            run: async () => {
              const out = await settle(sync.revokeServerInvite(inv.invite_id));
              toast(out.ok ? 'أُلغيت الدعوة' : manageError(out, 'تعذّر إلغاء الدعوة. الرابط ما زال يعمل'));
            },
            onDone: openServerInvitesSheet,
          })));
          return item;
        }));
      };

      newInvite.onclick = async () => {
        newInvite.disabled = true;
        newInvite.textContent = 'جارٍ الإنشاء…';
        const out = await settle(sync.createServerInvite({ maxUses: 5, expiresInHours: 168 }));
        newInvite.disabled = false;
        newInvite.textContent = 'إنشاء رابط دعوة';
        if (!out.ok || !out.data?.token) {
          toast(out.status === 404 ? 'روابط الدعوة تحتاج تحديث الخادم. يمكنك نسخ رابط الخادم مباشرة' : manageError(out, 'تعذّر إنشاء الدعوة'));
          return;
        }
        const link = `${srvUrl}/?invite=${out.data.token}`;
        outBox.replaceChildren(linkCard(link));
        await copyLink(link, 'أُنشئ رابط الدعوة ونُسخ ✓');
        await load();
      };

      wrap.append(actions, outBox, list);
      body.append(wrap);
      void load();
    });
  }

  function openMembershipRequestsSheet({ onChange = null } = {}) {
    openSheet((body) => {
      const wrap = sheetHead('طلبات الانضمام', 'راجع طلبات الأعضاء الجدد واقبلها أو ارفضها.');
      const host = el('div', 'vs-list');
      wrap.append(host);
      body.append(wrap);

      const load = async () => {
        if (!host.childNodes.length) host.append(el('p', 'vs-empty', 'نفحص الطلبات المعلّقة…'));
        const { items, error } = await fetchList(sync.pendingMembershipRequests);
        if (error) return failed(host, error, () => void load());
        counted = { at: Date.now(), server: serverUrl(), n: items.length };
        onChange?.(items.length);
        if (!items.length) return host.replaceChildren(el('p', 'vs-empty', 'لا توجد طلبات معلّقة حاليًا.'));
        // القبول يُدخل الجهاز للخادم؛ صاحبه بعده ينشئ حسابه أو يدخل حسابه (بأقوى رمز عليه، وبلا رمز مباشرة).
        host.replaceChildren(...items.map((r) => {
          const item = el('div', 'vs-row');
          const copy = el('div', 'vs-row-copy');
          const name = el('strong', null, r.display_name);
          name.dir = 'auto';
          copy.append(name, el('small', null, r.bio || 'بانتظار موافقة المالك'));
          // الرقم نفسه على الجهاز الذي أرسل الطلب: المالك يقبل الجهاز الذي أمامه لا غيره
          const number = requestNumber(r.request_id);
          if (number) copy.append(el('small', null, `رقم الطلب ${number}`));
          if (r.message) copy.append(el('small', null, `«${r.message}»`));
          const btns = el('div', 'vs-row-actions');
          const decide = async (decision, done, fallback) => {
            // الزران معًا: ضغطة ثانية على الآخر كانت ترسل قرارين متعاكسين
            for (const b of btns.children) b.disabled = true;
            const out = await settle(sync.decideMembershipRequest(r.request_id, decision));
            toast(out.ok ? done : manageError(out, fallback));
            if (out.ok || out.status === 409) return void (await load());
            for (const b of btns.children) b.disabled = false;
          };
          btns.append(
            button('vs-pill-btn vs-pill-btn--primary', 'قبول', () => void decide('approve', `قُبل ${r.display_name} في الخادم ✓`, 'تعذّر القبول. حاول مجددًا')),
            button('vs-pill-btn', 'رفض', () => void decide('reject', 'رُفض الطلب', 'تعذّر الرفض. الطلب ما زال معلّقًا')),
          );
          item.append(avatarNode({ displayName: r.display_name }, 38), copy, btns);
          return item;
        }));
      };
      void load();
    });
  }

  /** عدد الطلبات المنتظرة، أو null إن لم يردّ الخادم. دقيقة بين سؤالين: الإعدادات يعاد رسمها كثيرًا. */
  let counted = { at: 0, server: null, n: null };
  function pendingCount(now = Date.now()) {
    const server = serverUrl();
    if (counted.server !== server || now - counted.at >= 60_000) {
      counted = { at: now, server, n: fetchList(sync.pendingMembershipRequests).then((out) => out.items?.length ?? null) };
    }
    return Promise.resolve(counted.n);
  }

  return { openMembershipRequestsSheet, openServerInvitesSheet, pendingCount };
}
