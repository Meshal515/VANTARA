/**
 * VANTARA — واجهات «من يتابع؟» الأربع المبنية على المحرك المشترك الواحد (`gate-carousel.js`):
 * 1) `screenAccounts` — حسابات الخادم الحالي
 * 2) `screenServersGate` — اختيار الخوادم (مع Snapshot المحلي و +N للأعضاء)
 * 3) `screenLocalAccountsGate` — الحسابات المحلية المستقلة
 * 4) `screenSavedAccountsGate` — «تبديل بين حساباتي» (السحابية عبر الخوادم + المحلية برمز الجهاز)
 */

import { gateEntry, rememberGateAccount, rememberedGateAccount } from '../lib/gate-policy.js';
import {
  MAX_LOCAL_ACCOUNTS,
  MAX_QUICK_SWITCH_ACCOUNTS,
  MAX_SAVED_SERVERS,
  addQuickAccount,
  listLocalAccounts,
  listQuickAccounts,
  listSavedServers,
  removeQuickAccount,
  removeServerFromDevice,
} from '../lib/residency.js';
import { hashLocalPin, openAddAccount } from './add-account.js';
import {
  DEVICE_BADGE_SVG,
  LOCK_SVG,
  el,
  mountGateCarousel,
} from './gate-carousel.js';
import { pinPad } from './pin-pad.js';

function agoLabel(timestamp) {
  if (!timestamp) return 'لم يدخل بعد';
  const minutes = Math.max(0, Math.floor((Date.now() - timestamp) / 60_000));
  if (minutes < 1) return 'قبل لحظات';
  if (minutes < 60) return `آخر ظهور قبل ${minutes} دقيقة`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `آخر ظهور قبل ${hours} ساعة`;
  return `آخر ظهور قبل ${Math.floor(hours / 24)} يوم`;
}

function statusLine(account) {
  if (account.status === 'READING') return 'يقرأ الآن';
  if (account.status === 'ONLINE') return 'متصل الآن';
  if (account.status === 'IDLE') return 'خامل';
  return agoLabel(account.lastSeenAt);
}

function storageFailure(error) {
  return error?.code === 'device_storage_unavailable' || error?.code === 'session_storage_full' || error?.name === 'QuotaExceededError' || error?.name === 'SecurityError';
}

function networkFailure(error) {
  return error?.stage === 'session_transport' || error?.name === 'AbortError' || error?.name === 'TimeoutError';
}

export function unreachable(error, online = typeof navigator === 'undefined' ? true : navigator.onLine !== false) {
  if (!online) return true;
  return !/^http_\d+$/.test(String(error?.message ?? ''));
}

/** نافذة أنيقة لكلمة المرور أو مفتاح استرداد VANTARA Trust عند اختيار حساب محمي بكلمة مرور. */
function openPasswordDialog({ account, sync, onSuccess, onCancel }) {
  const root = el('div', 'vacct vacct--in');
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  const panel = el('form', 'vacct__panel');
  panel.noValidate = true;

  const head = el('div', 'vacct__head');
  const headText = el('div', 'vacct__head-text');
  headText.append(
    el('h2', 'vacct__title', account.displayName),
    el('p', 'vacct__subtitle', 'أدخل كلمة مرور الحساب للمتابعة على هذا الجهاز'),
  );
  const close = el('button', 'vacct__close', '✕');
  close.type = 'button';
  head.append(headText, close);

  const field = el('label', 'vacct__field');
  field.append(el('span', 'vacct__label', 'كلمة المرور'));
  const input = el('input', 'vacct__input');
  input.type = 'password';
  input.dir = 'ltr';
  input.placeholder = '••••••••';
  field.append(input);

  let trustMode = false;
  const trustToggle = el('button', 'gate__subbtn', 'نسيت كلمة المرور؟ استرداد عبر عضو موثوق');
  trustToggle.type = 'button';

  const errorEl = el('p', 'vacct__error');
  const submit = el('button', 'vacct__create', 'متابعة');
  submit.type = 'submit';

  const dismiss = () => root.remove();
  close.onclick = () => {
    dismiss();
    onCancel?.();
  };
  trustToggle.onclick = () => {
    trustMode = !trustMode;
    errorEl.textContent = '';
    input.value = '';
    if (trustMode) {
      input.type = 'text';
      input.placeholder = 'XXXXX-XXXXX';
      field.firstChild.textContent = 'رمز الاسترداد من عضو تثق به';
      trustToggle.textContent = 'العودة لإدخال كلمة المرور';
    } else {
      input.type = 'password';
      input.placeholder = '••••••••';
      field.firstChild.textContent = 'كلمة المرور';
      trustToggle.textContent = 'نسيت كلمة المرور؟ استرداد عبر عضو موثوق';
    }
    input.focus?.();
  };

  panel.onsubmit = async (e) => {
    e.preventDefault();
    const val = input.value.trim();
    if (!val) return;
    submit.disabled = true;
    errorEl.textContent = '';
    try {
      if (trustMode) {
        const res = await sync.recoverWithTrust({ username: account.username, code: val });
        dismiss();
        await onSuccess(res.user);
      } else {
        const user = await sync.signIn(account.userId, { password: val });
        dismiss();
        await onSuccess(user);
      }
    } catch (err) {
      submit.disabled = false;
      errorEl.textContent = err?.code === 'password_wrong'
        ? 'كلمة المرور غير صحيحة.'
        : err?.code === 'password_locked'
          ? 'تم قفل المحاولات مؤقتًا. انتظر قليلًا.'
          : err?.code === 'recovery_invalid'
            ? 'رمز الاسترداد غير صحيح أو منتهي الصلاحية.'
            : 'تعذّر التحقق. تأكد من الاتصال وحاول مجددًا.';
    }
  };

  panel.append(head, field, trustToggle, errorEl, submit);
  root.append(panel);
  document.body.append(root);
  setTimeout(() => input.focus?.(), 60);
}

// ═════════════════════════════════════════════════════════════════════════════
// 1. شاشة حسابات الخادم الحالي («من يتابع؟»)
// ═════════════════════════════════════════════════════════════════════════════

export async function screenAccounts({
  sync,
  mount,
  onSignedIn,
  onLocal = null,
  onBack = null,
  onExitServer = null,
  activeSession = null,
  onResumeActive = null,
}) {
  // جلب القائمة أولًا؛ عند عدم الاتصال نعرض رسالة هادئة مع خيار محلي أو رجوع
  let accounts = [];
  try {
    accounts = await sync.accounts();
  } catch (error) {
    if (onLocal && unreachable(error)) {
      void onLocal();
      return () => {};
    }
    const fallback = mountGateCarousel({
      mount,
      question: 'من يتابع؟',
      items: [],
      emptyTitle: 'تعذّر الوصول إلى الخادم',
      emptySubtitle: 'تحقّق من الاتصال بالإنترنت أو انتقل لوضعك المحلي.',
      onBack,
      activeSession,
      onResumeActive,
    });
    fallback.message.textContent = 'تعذّر الوصول إلى الخادم.';
    if (onLocal) {
      fallback.enter.hidden = false;
      fallback.enter.innerHTML = '<span>المتابعة محليًا</span>';
      fallback.enter.onclick = () => void onLocal();
    }
    return fallback.teardown;
  }

  const remembered = rememberedGateAccount();
  const startAt = Math.max(0, accounts.findIndex((a) => a.userId === remembered));
  let busy = false;
  let approvalTimer = 0;
  let approval = null;
  let authenticated = null;

  const openCreator = () => {
    if (busy) return;
    openAddAccount({
      sync,
      mode: 'server',
      existingAccounts: accounts,
      onCreated: async (user) => {
        rememberGateAccount(user.userId);
        await onSignedIn(user);
      },
    });
  };

  const subActions = [];
  if (onExitServer) {
    subActions.push({ label: 'الخروج من الخادم', run: () => onExitServer() });
  }

  const carousel = mountGateCarousel({
    mount,
    question: 'من يتابع؟',
    ariaLabel: 'اختر حسابك',
    items: accounts,
    startAt,
    emptyTitle: 'لا توجد حسابات بعد',
    emptySubtitle: 'اضغط على + لإنشاء أول حساب في هذا الخادم',
    onEmptyPlus: openCreator,
    onAdd: accounts.length < sync.accountsLimit ? openCreator : null,
    addLabel: 'إضافة حساب',
    onBack,
    backLabel: 'الخوادم',
    subActions,
    activeSession,
    onResumeActive,
    decorateCard(card, account) {
      if (account.active) card.append(el('span', 'gate-card__live'));
      if (account.pinDigits) {
        const pin = el('span', 'gate-card__pin');
        pin.innerHTML = LOCK_SVG;
        pin.setAttribute('aria-label', 'محمي برمز');
        card.append(pin);
      }
    },
    renderSelected(account, ui) {
      const { locked } = gateEntry(account, remembered);
      ui.nameEl.textContent = account.displayName;
      ui.statusEl.textContent = statusLine(account);
      ui.statusEl.classList.toggle('gate__status--live', Boolean(account.active));
      ui.enter.disabled = locked || busy;
      ui.enter.classList.toggle('gate__enter--locked', locked);
      ui.enter.innerHTML = locked
        ? `<span class="gate__enter-lock">${LOCK_SVG}</span><span>متابعة</span>`
        : '<span>متابعة</span>';
      ui.enter.setAttribute('aria-label', locked ? `حساب ${account.displayName} مستخدم الآن` : `متابعة بحساب ${account.displayName}`);
      ui.message.classList.remove('gate__message--error');
      ui.message.textContent = locked ? 'مستخدم الآن على جهاز آخر.' : '';
    },
    onChoose: (account) => chooseAccount(account),
  });

  async function openSignedIn(account, user) {
    authenticated = { accountId: account.userId, user };
    rememberGateAccount(account.userId);
    try {
      await onSignedIn(user);
    } catch {
      busy = false;
      carousel.enter.disabled = false;
      carousel.message.classList.add('gate__message--error');
      carousel.message.textContent = 'تم تسجيل الدخول، لكن تعذّر فتح الرئيسية. اضغط متابعة لإعادة المحاولة.';
      if (!carousel.gate.isConnected) mount(carousel.gate);
    }
  }

  async function chooseAccount(account) {
    if (!account || busy || gateEntry(account, remembered).locked) return;
    busy = true;
    carousel.enter.disabled = true;
    carousel.message.classList.remove('gate__message--error');
    carousel.message.textContent = '';
    if (authenticated?.accountId === account.userId && sync.signedIn && sync.user?.userId === account.userId && !sync.locked) {
      return openSignedIn(account, authenticated.user);
    }
    authenticated = null;
    if (account.pinDigits) return askPin(account);
    try {
      const user = await sync.signIn(account.userId);
      await openSignedIn(account, user);
    } catch (error) {
      failed(account, error);
    }
  }

  function failed(account, error) {
    busy = false;
    carousel.enter.disabled = false;
    if (error?.code === 'password_required') {
      busy = true;
      carousel.enter.disabled = true;
      return openPasswordDialog({
        account,
        sync,
        onSuccess: (user) => openSignedIn(account, user),
        onCancel: () => {
          busy = false;
          carousel.enter.disabled = false;
        },
      });
    }
    if (error?.code === 'device_untrusted' && sync.requestDevice) return void showApproval(account);
    if (error?.code === 'pin_required') {
      account.pinDigits = error.digits ?? 4;
      return askPin(account);
    }
    carousel.message.classList.add('gate__message--error');
    if (error?.code === 'account_suspended') {
      carousel.message.textContent = 'هذا الحساب موقوف من المالك. كلّمه يرجّعه.';
      return;
    }
    carousel.message.textContent = storageFailure(error)
      ? 'تعذّر حفظ الدخول في التخزين المحلي. بياناتك محفوظة؛ لا تمسح بيانات التطبيق.'
      : networkFailure(error)
        ? 'ما فيه اتصال بالخادم. تأكد من النت وحاول مرة ثانية.'
        : 'تعذّر الدخول. حاول مرة أخرى.';
  }

  function askPin(account) {
    let signed = null;
    let deferred = null;
    pinPad({
      mode: 'enter',
      digits: account.pinDigits,
      title: account.displayName,
      subtitle: 'اكتب رمز الحساب',
      avatar: account.avatarKey || null,
      initial: [...String(account.displayName || '؟')][0],
      submit: async (pin) => {
        try {
          signed = await sync.signIn(account.userId, { pin });
          return { ok: true };
        } catch (error) {
          if (error?.code === 'pin_wrong' || error?.code === 'pin_locked') return { error: error.code, retryAt: error.retryAt };
          if (storageFailure(error)) return { error: 'other', message: 'تعذّر حفظ الدخول في التخزين المحلي. بياناتك محفوظة.' };
          if (networkFailure(error)) return { error: 'network' };
          deferred = error;
          return { ok: true };
        }
      },
      forgot: async (key) => {
        try {
          if (typeof sync.recoverWithTrust === 'function' && key.includes('-') && key.replace(/-/g, '').length === 10) {
            const out = await sync.recoverWithTrust({ username: account.username, code: key });
            signed = out.user;
            return { ok: true };
          }
          signed = await sync.signIn(account.userId, { resetKey: key });
          return { ok: true };
        } catch (error) {
          if (error?.code === 'reset_key_wrong' || error?.code === 'recovery_invalid') return { message: 'المفتاح غير صحيح أو انتهى أو استُعمل' };
          if (error?.code === 'account_suspended') return { message: 'هذا الحساب موقوف. كلّم المالك' };
          if (networkFailure(error)) return { message: 'ما فيه اتصال. حاول مرة ثانية' };
          deferred = error;
          return { ok: true };
        }
      },
      onDone: async () => {
        if (deferred) return failed(account, deferred);
        await openSignedIn(account, signed);
      },
      onCancel: () => {
        busy = false;
        carousel.enter.disabled = false;
      },
    });
  }

  async function showApproval(account) {
    clearTimeout(approvalTimer);
    approval?.remove();
    approval = el('div', 'gate-approval');
    approval.setAttribute('role', 'status');
    approval.append(el('strong', 'gate-approval__title', 'اعتماد جهاز جديد'));
    approval.append(el('p', 'gate-approval__text', 'من أي جهاز معتمد داخل الخادم: الإعدادات ← الحسابات والخوادم ← اعتماد جوال جديد، وأدخل هذا الرمز.'));
    const codeEl = el('button', 'gate-approval__code', '····-····');
    codeEl.type = 'button';
    codeEl.setAttribute('aria-label', 'انسخ الرمز');
    const status = el('p', 'gate-approval__status', 'نجهّز الرمز…');
    approval.append(codeEl, status);
    carousel.message.textContent = '';
    carousel.message.classList.remove('gate__message--error');
    carousel.message.after(approval);
    carousel.enter.hidden = true;

    let code = '';
    let expiresAt = 0;
    try {
      ({ code, expiresAt } = await sync.requestDevice());
    } catch {
      status.textContent = 'ما قدرنا نطلب رمز. تأكد من النت.';
      carousel.enter.hidden = false;
      return;
    }
    codeEl.textContent = code;
    codeEl.onclick = async () => {
      try {
        await navigator.clipboard.writeText(code);
        status.textContent = 'نُسخ ✓ — أدخله من جهاز معتمد';
      } catch {
        status.textContent = 'اضغط مطوّلًا على الرمز وانسخه';
      }
    };
    status.textContent = 'بانتظار الاعتماد…';
    const poll = async () => {
      if (!approval?.isConnected) return;
      if (Date.now() > expiresAt) {
        status.textContent = 'انتهت مدة الرمز.';
        const again = el('button', 'gate-approval__again', 'رمز جديد');
        again.type = 'button';
        again.onclick = () => void showApproval(account);
        status.append(' ', again);
        return;
      }
      try {
        const { paired } = await sync.claimDevice();
        if (paired) {
          status.textContent = 'اعتُمد ✓ — ندخلك…';
          approval.remove();
          approval = null;
          carousel.enter.hidden = false;
          busy = false;
          return void chooseAccount(account);
        }
      } catch {
        // انقطاع لحظي
      }
      approvalTimer = setTimeout(poll, 4000);
    };
    approvalTimer = setTimeout(poll, 4000);
  }

  return () => {
    clearTimeout(approvalTimer);
    carousel.teardown();
  };
}

// ═════════════════════════════════════════════════════════════════════════════
// 2. واجهة اختيار الخوادم (`screenServersGate` — نفس محرك «من يتابع؟»)
// ═════════════════════════════════════════════════════════════════════════════

function openMembersPopover(server) {
  const members = Array.isArray(server?.membersPreview) ? server.membersPreview : [];
  const root = el('div', 'vacct vacct--in');
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  const panel = el('div', 'vacct__panel');
  const head = el('div', 'vacct__head');
  const headText = el('div', 'vacct__head-text');
  headText.append(
    el('h2', 'vacct__title', `أعضاء ${server.name}`),
    el('p', 'vacct__subtitle', `${server.memberCount || members.length} أعضاء مصرح بعرضهم`),
  );
  const close = el('button', 'vacct__close', '✕');
  close.type = 'button';
  close.onclick = () => root.remove();
  head.append(headText, close);

  const list = el('div', 'vacct__member-list');
  for (const m of members) {
    const row = el('div', 'vacct__member-row');
    const av = el('div', 'gate-members__mini');
    av.style.cssText = 'width:34px;height:34px;margin:0;flex:none';
    if (m.avatarKey) {
      const img = el('img');
      img.src = m.avatarKey;
      img.alt = '';
      img.onerror = () => {
        img.remove();
        av.textContent = [...String(m.displayName || '؟')][0] || '؟';
      };
      av.append(img);
    } else {
      av.textContent = [...String(m.displayName || '؟')][0] || '؟';
    }
    row.append(av, el('strong', null, m.displayName));
    list.append(row);
  }
  panel.append(head, list);
  root.append(panel);
  root.addEventListener('click', (e) => {
    if (e.target === root) root.remove();
  });
  document.body.append(root);
}

function openServerAddChoice({ onJoinServer, onCreateServer }) {
  const root = el('div', 'vacct vacct--in');
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  const panel = el('div', 'vacct__panel');
  const head = el('div', 'vacct__head');
  const headText = el('div', 'vacct__head-text');
  headText.append(
    el('h2', 'vacct__title', 'إضافة خادم'),
    el('p', 'vacct__subtitle', 'انضم إلى خادم صديقك أو أنشئ خادمك المجاني الخاص'),
  );
  const close = el('button', 'vacct__close', '✕');
  close.type = 'button';
  close.onclick = () => root.remove();
  head.append(headText, close);

  const joinBtn = el('button', 'vacct__sec-item');
  joinBtn.type = 'button';
  joinBtn.style.cssText = 'width:100%;text-align:start;cursor:pointer;border:0;color:inherit';
  const joinCopy = el('div', 'vacct__sec-copy');
  joinCopy.append(el('strong', null, 'الانضمام إلى خادم'), el('small', null, 'عبر لصق رابط الدعوة أو مسح رمز QR'));
  joinBtn.append(joinCopy);
  joinBtn.onclick = () => {
    root.remove();
    onJoinServer?.();
  };

  const createBtn = el('button', 'vacct__sec-item');
  createBtn.type = 'button';
  createBtn.style.cssText = 'width:100%;text-align:start;cursor:pointer;border:0;color:inherit';
  const createCopy = el('div', 'vacct__sec-copy');
  createCopy.append(el('strong', null, 'إنشاء خادم جديد'), el('small', null, 'خادمك الشخصي المجاني على Cloudflare خطوة بخطوة'));
  createBtn.append(createCopy);
  createBtn.onclick = () => {
    root.remove();
    onCreateServer?.();
  };

  panel.append(head, joinBtn, createBtn);
  root.append(panel);
  root.addEventListener('click', (e) => {
    if (e.target === root) root.remove();
  });
  document.body.append(root);
}

export function screenServersGate({
  mount,
  activeServerId = null,
  onEnterServer,
  onJoinServer,
  onCreateServer,
  onCancelPending = null,
  onFollowMigration = null,
  onBack = null,
  onRefreshGate = null,
  activeSession = null,
  onResumeActive = null,
}) {
  const servers = listSavedServers();
  const startAt = Math.max(0, servers.findIndex((s) => s.id === activeServerId));
  const canAddMore = servers.length < MAX_SAVED_SERVERS;
  const triggerAdd = () => openServerAddChoice({ onJoinServer, onCreateServer });

  const subActions = servers.length > 0
    ? [
        ...(onCancelPending
          ? [
              {
                label: 'إلغاء طلب الانضمام',
                run: async (srv) => {
                  if (!srv || srv.membershipStatus !== 'PENDING') return;
                  await onCancelPending(srv);
                  onRefreshGate?.();
                },
              },
            ]
          : []),
        {
          label: 'إزالة الخادم من الجهاز',
          danger: true,
          run: (srv) => {
            if (!srv) return;
            removeServerFromDevice(srv.id);
            onRefreshGate?.();
          },
        },
      ]
    : [];

  const carousel = mountGateCarousel({
    mount,
    question: 'الخوادم',
    ariaLabel: 'اختر الخادم',
    items: servers,
    startAt,
    emptyTitle: 'لا توجد خوادم محفوظة',
    emptySubtitle: 'اضغط على + للانضمام إلى خادم أو إنشاء خادمك الشخصي',
    onEmptyPlus: triggerAdd,
    onAdd: canAddMore ? triggerAdd : null,
    addLabel: 'إضافة خادم',
    onBack,
    backLabel: 'رجوع',
    subActions,
    activeSession,
    onResumeActive,
    decorateCard(card, srv) {
      if (srv.membershipStatus === 'ACTIVE' && srv.online !== false) {
        card.append(el('span', 'gate-card__live'));
      }
      if (srv.id === activeServerId) {
        card.append(el('span', 'gate-card__current-tag', 'النشط'));
      }
    },
    renderSelected(srv, ui) {
      ui.nameEl.textContent = srv.name;
      const statusText =
        srv.membershipStatus === 'PENDING'
          ? 'بانتظار موافقة الخادم'
          : srv.membershipStatus === 'ENDED'
            ? 'انتهت العضوية في هذا الخادم'
            : srv.migratedToUrl
              ? 'انتقل هذا الخادم إلى عنوان جديد'
              : srv.stale || srv.online === false
                ? 'محفوظ محليًا · بلا اتصال حاليًا'
                : 'متصل';
      ui.statusEl.textContent = statusText;
      ui.statusEl.classList.toggle('gate__status--live', srv.membershipStatus === 'ACTIVE' && srv.online !== false && !srv.migratedToUrl);

      // شريط مصغرات الأعضاء + إشعار ترحيل الخادم إن وُجد
      ui.extraCaptionEl.replaceChildren();
      if (srv.migratedToUrl && onFollowMigration) {
        const migBtn = el('button', 'gate__subbtn', 'الانتقال للخادم الجديد ←');
        migBtn.type = 'button';
        migBtn.style.marginBottom = '8px';
        migBtn.onclick = () => void onFollowMigration(srv);
        ui.extraCaptionEl.append(migBtn);
      }
      const preview = Array.isArray(srv.membersPreview) ? srv.membersPreview : [];
      const total = Number(srv.memberCount || preview.length) || 0;
      if (srv.membershipStatus === 'ACTIVE' && (preview.length > 0 || total > 0)) {
        const strip = el('div', 'gate-members');
        const stack = el('div', 'gate-members__stack');
        for (const m of preview.slice(0, 2)) {
          const mini = el('span', 'gate-members__mini');
          if (m.avatarKey) {
            const img = el('img');
            img.src = m.avatarKey;
            img.alt = '';
            img.onerror = () => {
              img.remove();
              mini.textContent = [...String(m.displayName || '؟')][0] || '؟';
            };
            mini.append(img);
          } else {
            mini.textContent = [...String(m.displayName || '؟')][0] || '؟';
          }
          stack.append(mini);
        }
        const remaining = Math.max(0, total - Math.min(2, preview.length));
        if (remaining > 0) {
          const moreBtn = el('button', 'gate-members__more', `+${remaining}`);
          moreBtn.type = 'button';
          moreBtn.setAttribute('aria-label', `عرض كل الأعضاء (${total})`);
          moreBtn.onclick = () => openMembersPopover(srv);
          stack.append(moreBtn);
        }
        strip.append(stack, el('span', 'gate-members__count', `${total} أعضاء`));
        ui.extraCaptionEl.append(strip);
      }

      // إظهار زر «إلغاء طلب الانضمام» فقط للخوادم المعلّقة
      const cancelBtn = ui.subBar.querySelector('button:not(.gate__subbtn--danger)');
      if (cancelBtn) cancelBtn.hidden = srv.membershipStatus !== 'PENDING';

      const canEnter = srv.membershipStatus === 'ACTIVE';
      ui.enter.disabled = !canEnter;
      ui.enter.classList.toggle('gate__enter--locked', !canEnter);
      ui.enter.innerHTML = canEnter ? '<span>دخول الخادم</span>' : `<span>${srv.membershipStatus === 'PENDING' ? 'بانتظار الموافقة' : 'انتهت العضوية'}</span>`;
    },
    onChoose: (srv) => {
      if (srv?.membershipStatus === 'ACTIVE') onEnterServer?.(srv);
    },
  });

  return carousel.teardown;
}

// ═════════════════════════════════════════════════════════════════════════════
// 3. شاشة الحسابات المحلية المستقلة (`screenLocalAccountsGate`)
// ═════════════════════════════════════════════════════════════════════════════

export function screenLocalAccountsGate({
  mount,
  activeLocalUserId = null,
  onSelectLocalAccount,
  onBack = null,
  onRefreshGate = null,
  activeSession = null,
  onResumeActive = null,
}) {
  const locals = listLocalAccounts();
  const startAt = Math.max(0, locals.findIndex((a) => a.userId === activeLocalUserId));
  const canAdd = locals.length < MAX_LOCAL_ACCOUNTS;

  const openLocalCreator = () => {
    openAddAccount({
      mode: 'local',
      onCreated: async (account) => {
        await onSelectLocalAccount?.(account);
      },
    });
  };

  const carousel = mountGateCarousel({
    mount,
    question: 'من يتابع؟',
    ariaLabel: 'اختر حسابك المحلي',
    items: locals,
    startAt,
    emptyTitle: 'لا توجد حسابات محلية بعد',
    emptySubtitle: 'اضغط على + لإنشاء حساب محلي مستقل على جهازك',
    onEmptyPlus: openLocalCreator,
    onAdd: canAdd ? openLocalCreator : null,
    addLabel: 'إضافة حساب محلي',
    onBack,
    backLabel: 'رجوع',
    activeSession,
    onResumeActive,
    decorateCard(card, acc) {
      if (acc.userId === activeLocalUserId) {
        card.append(el('span', 'gate-card__current-tag', 'الحالي'));
      }
      if (acc.pinDigits) {
        const pin = el('span', 'gate-card__pin');
        pin.innerHTML = LOCK_SVG;
        card.append(pin);
      }
    },
    renderSelected(acc, ui) {
      ui.nameEl.textContent = acc.displayName;
      ui.statusEl.textContent = 'محليًا · على هذا الجهاز';
      ui.enter.disabled = false;
      ui.enter.innerHTML = acc.userId === activeLocalUserId ? '<span>متابعة الحساب النشط</span>' : '<span>متابعة</span>';
    },
    onChoose: async (acc) => {
      if (!acc) return;
      if (acc.userId === activeLocalUserId && typeof onResumeActive === 'function') {
        await onResumeActive();
        return;
      }
      if (acc.pinDigits && acc.pinHash) {
        pinPad({
          mode: 'enter',
          digits: acc.pinDigits,
          title: acc.displayName,
          subtitle: 'اكتب رمز الحساب المحلي',
          avatar: acc.avatarKey || null,
          initial: [...String(acc.displayName || '؟')][0],
          submit: async (pin) => {
            const hashed = await hashLocalPin(pin);
            if (hashed !== acc.pinHash) return { error: 'pin_wrong' };
            return { ok: true };
          },
          onDone: () => void onSelectLocalAccount?.(acc),
        });
        return;
      }
      await onSelectLocalAccount?.(acc);
    },
  });

  void onRefreshGate;
  return carousel.teardown;
}

// ═════════════════════════════════════════════════════════════════════════════
// 4. «تبديل بين حساباتي» (`screenSavedAccountsGate` — السحابية + المحلية في «من يتابع؟»)
// ═════════════════════════════════════════════════════════════════════════════

export function screenSavedAccountsGate({
  mount,
  activeServerId = null,
  activeUserId = null,
  onSelectCloudAccount,
  onSelectLocalAccount,
  onAddAccountToQuickSwitch = null,
  onBack = null,
  onRefreshGate = null,
  activeSession = null,
  onResumeActive = null,
}) {
  const cloudItems = listQuickAccounts().map((acc) => ({
    ...acc,
    kind: 'cloud',
    isCurrent: acc.serverId === activeServerId && acc.userId === activeUserId,
  }));
  const localItems = listLocalAccounts().map((acc) => ({
    ...acc,
    kind: 'local',
    serverName: 'محليًا',
    isCurrent: !activeServerId && acc.userId === activeUserId,
  }));
  const allItems = [...cloudItems, ...localItems];
  const startAt = Math.max(0, allItems.findIndex((x) => x.isCurrent));
  const canAddMore = cloudItems.length < MAX_QUICK_SWITCH_ACCOUNTS || localItems.length < MAX_LOCAL_ACCOUNTS;

  const subActions = [
    {
      label: 'إزالة من القائمة',
      run: (item) => {
        if (!item || item.kind !== 'cloud') return;
        removeQuickAccount(item.serverId, item.userId);
        onRefreshGate?.();
      },
    },
  ];

  const carousel = mountGateCarousel({
    mount,
    question: 'حساباتي',
    ariaLabel: 'تبديل بين حساباتي',
    items: allItems,
    startAt,
    emptyTitle: 'لا توجد حسابات محفوظة للتبديل السريع',
    emptySubtitle: 'اضغط على + لإضافة حساب من خوادمك أو إنشاء حساب محلي',
    onEmptyPlus: onAddAccountToQuickSwitch,
    onAdd: canAddMore ? onAddAccountToQuickSwitch : null,
    addLabel: 'إضافة حساب للتبديل السريع',
    onBack,
    backLabel: 'رجوع',
    subActions,
    activeSession,
    onResumeActive,
    decorateCard(card, item) {
      if (item.isCurrent) {
        card.append(el('span', 'gate-card__current-tag', 'الحالي'));
      }
      // شارة صغيرة متناسقة: أفاتار الخادم للحساب السحابي، أو رمز الجهاز للحساب المحلي!
      const subBadge = el('span', 'gate-card__sub-badge');
      if (item.kind === 'local') {
        subBadge.innerHTML = DEVICE_BADGE_SVG;
        subBadge.title = 'حساب محلي';
      } else if (item.serverAvatarKey) {
        const img = el('img');
        img.src = item.serverAvatarKey;
        img.alt = item.serverName || '';
        img.onerror = () => {
          img.remove();
          subBadge.textContent = [...String(item.serverName || 'خ')][0] || 'خ';
        };
        subBadge.append(img);
      } else {
        subBadge.textContent = [...String(item.serverName || 'خ')][0] || 'خ';
      }
      card.append(subBadge);
    },
    renderSelected(item, ui) {
      ui.nameEl.textContent = item.displayName;
      ui.statusEl.textContent = item.kind === 'local'
        ? 'محليًا'
        : item.membershipStatus === 'ENDED'
          ? `${item.serverName} · انتهت العضوية`
          : item.serverName;
      ui.enter.disabled = item.kind === 'cloud' && item.membershipStatus === 'ENDED';
      ui.enter.innerHTML = item.isCurrent ? '<span>متابعة الحساب النشط</span>' : '<span>التبديل لهذا الحساب</span>';
      // زر «إزالة من القائمة» يظهر فقط للحسابات السحابية المضافة للاختصار (لا يحذف الحساب الحقيقي!)
      ui.subBar.hidden = item.kind !== 'cloud';
    },
    onChoose: async (item) => {
      if (!item) return;
      if (item.isCurrent && typeof onResumeActive === 'function') {
        await onResumeActive();
        return;
      }
      if (item.kind === 'local') {
        if (item.pinDigits && item.pinHash) {
          pinPad({
            mode: 'enter',
            digits: item.pinDigits,
            title: item.displayName,
            subtitle: 'اكتب رمز الحساب المحلي',
            avatar: item.avatarKey || null,
            initial: [...String(item.displayName || '؟')][0],
            submit: async (pin) => ((await hashLocalPin(pin)) === item.pinHash ? { ok: true } : { error: 'pin_wrong' }),
            onDone: () => void onSelectLocalAccount?.(item),
          });
          return;
        }
        await onSelectLocalAccount?.(item);
      } else {
        await onSelectCloudAccount?.(item);
      }
    },
  });

  return carousel.teardown;
}

export { addQuickAccount };
