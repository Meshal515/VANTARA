/**
 * VANTARA — الانضمام المختصر إلى خادم (`openJoinServer`).
 *
 * تجربة مختصرة جدًا وواضحة:
 * - لصق رابط الدعوة أو الخادم.
 * - مسح رمز QR (كاميرا مباشرة أو صورة QR من الجهاز عبر BarcodeDetector).
 * - معاينة فورية لاسم الخادم وصورته وحالة المقاعد دون كشف أي بيانات أعضاء غير مصرح بها.
 * - الدخول المباشر (إن كانت الدعوة فورية) أو إرسال طلب انضمام وحفظ الخادم بحالة «بانتظار الموافقة»
 *   دون إخراج المستخدم من جلسته الحالية.
 */

import { MAX_SAVED_SERVERS, listSavedServers, resolveServerMediaUrl, saveServer, serverIdForUrl } from '../lib/residency.js';
import { deviceCredentialKeyFor, deviceIdFor, deviceIdKeyFor, newDeviceCredential, credentialFor } from '../lib/session-store.js';
import { serverFetch } from '../lib/server-api.js';

const el = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
};

export function parseServerInviteInput(raw) {
  const text = String(raw ?? '').trim();
  if (!text) return null;
  try {
    const u = new URL(text.startsWith('http') ? text : `https://${text}`);
    if (u.protocol !== 'https:' && u.hostname !== '127.0.0.1' && u.hostname !== 'localhost') return null;
    const inviteToken = u.searchParams.get('invite') || u.searchParams.get('pair') || '';
    const baseUrl = `${u.protocol}//${u.host}`;
    return { baseUrl, inviteToken };
  } catch {
    return null;
  }
}

const JOIN_ERRORS = {
  limit_reached: 'الخادم ممتلئ (10 حسابات).',
  join_closed: 'صاحب هذا الخادم قافل الانضمام الآن. كلّمه يفتحه أو يرسل لك رابط دعوة.',
  too_many_pending_requests: 'طلبات الانضمام المعلّقة كثيرة الآن. حاول لاحقًا.',
};

/**
 * المعرّف القديم المشترك، لخادم يعرفه الجهاز من قبل ولم يُثبَّت معرّفه بعد (session-store.js: deviceIdFor).
 * الخادم الجديد على الجهاز يأخذ معرّفًا خاصًا به ولا يمر من هنا.
 */
async function defaultJoinDeviceId() {
  const stored = localStorage.getItem('vantara.device.id');
  if (stored) return stored;
  const { nativeStableDeviceId } = await import('../lib/sync.js');
  return (await nativeStableDeviceId().catch(() => null)) || crypto.randomUUID();
}

export function openJoinServer({
  mount = document.body,
  getDeviceId = defaultJoinDeviceId,
  defaultDisplayName = '',
  defaultAvatarUrl = '',
  initialUrl = '',
  fetchImpl = globalThis.fetch,
  onJoinedActive,
  onSavedPending,
  onClose,
} = {}) {
  // خادم محفوظ يُعاد طلبه (رُفض الطلب أو انتهت العضوية) لا يأخذ مكانًا جديدًا
  const again = parseServerInviteInput(initialUrl)?.baseUrl;
  if (listSavedServers().length >= MAX_SAVED_SERVERS && !listSavedServers().some((s) => s.url === again)) {
    const full = el('div', 'vacct vacct--in');
    const p = el('div', 'vacct__panel');
    p.append(
      el('h2', 'vacct__title', 'اكتملت الخوادم المحفوظة'),
      el('p', 'vacct__hint', `لديك ${MAX_SAVED_SERVERS} خوادم محفوظة بالفعل. أزل خادمًا قديمًا من واجهة الخوادم لإضافة خادم جديد.`),
    );
    const ok = el('button', 'vacct__create', 'حسنًا');
    ok.type = 'button';
    ok.onclick = () => full.remove();
    p.append(ok);
    full.append(p);
    mount.append(full);
    return { close: () => full.remove() };
  }

  let preview = null;
  let parsed = null;
  let busy = false;

  const root = el('div', 'vacct');
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  root.setAttribute('aria-label', 'الانضمام إلى خادم');
  const panel = el('div', 'vacct__panel');

  const head = el('div', 'vacct__head');
  const headText = el('div', 'vacct__head-text');
  headText.append(
    el('h2', 'vacct__title', 'الانضمام إلى خادم'),
    el('p', 'vacct__subtitle', 'الصق رابط الدعوة أو امسح رمز QR لمعاينة الخادم'),
  );
  const close = el('button', 'vacct__close', '✕');
  close.type = 'button';
  head.append(headText, close);

  const linkField = el('label', 'vacct__field');
  const linkHead = el('div', 'vacct__field-head');
  const qrInput = el('input');
  qrInput.type = 'file';
  qrInput.accept = 'image/*';
  qrInput.capture = 'environment';
  qrInput.hidden = true;
  const qrBtn = el('button', 'vacct__upload-pill', 'مسح QR');
  qrBtn.type = 'button';
  linkHead.append(el('span', 'vacct__label', 'رابط الدعوة أو الخادم'), qrBtn);

  const urlInput = el('input', 'vacct__input');
  urlInput.dir = 'ltr';
  urlInput.placeholder = 'https://my-server.workers.dev';
  if (initialUrl) urlInput.value = initialUrl;
  linkField.append(linkHead, qrInput, urlInput);

  const previewBox = el('div', 'vacct__sec-item');
  previewBox.hidden = true;

  // الطلب يحمل ما يعرّف صاحبه للمالك: الاسم والنبذة ورسالة اختيارية (والصورة إن وُجدت).
  const reqNameField = el('div', 'vacct__fields');
  reqNameField.hidden = true;
  const field = (label, placeholder, maxLength, value = '') => {
    const wrap = el('label', 'vacct__field');
    const input = el('input', 'vacct__input');
    input.maxLength = maxLength;
    input.value = value;
    input.placeholder = placeholder;
    wrap.append(el('span', 'vacct__label', label), input);
    reqNameField.append(wrap);
    return input;
  };
  const reqNameInput = field('اسمك الظاهر في طلب الانضمام', 'اسمك ليظهر لمالك الخادم', 32, defaultDisplayName);
  const reqBioInput = field('نبذة قصيرة (اختياري)', 'جملة تعرّف بك', 160);
  const reqMessageInput = field('رسالة للمالك (اختياري)', 'مثال: أنا صديق خالد', 280);

  const errorEl = el('p', 'vacct__error');
  const actionBtn = el('button', 'vacct__create', 'فحص الرابط');
  actionBtn.type = 'button';
  actionBtn.disabled = true;

  // مالك الخادم الذي مُسحت بيانات تطبيقه: «عضو بالفعل» ولا أحد يوافق على رجوعه غيره. يسترجعه بمفتاح Cloudflare.
  // مالك أعاد التثبيت أو ضاعت كل أجهزته: لا أحد يقبل طلبه غيره، فالمخرج ظاهر مع كل خادم مؤسَّس
  const ownerRecoveryBtn = el('button', 'gate__subbtn', 'هذا خادمي: استرجاع الملكية بمفتاح Cloudflare');
  ownerRecoveryBtn.type = 'button';
  ownerRecoveryBtn.hidden = true;
  panel.append(head, linkField, previewBox, reqNameField, errorEl, ownerRecoveryBtn, actionBtn);
  root.append(panel);
  mount.append(root);
  requestAnimationFrame(() => root.classList.add('vacct--in'));
  setTimeout(() => urlInput.focus?.(), 160);

  function dismiss() {
    root.classList.remove('vacct--in');
    setTimeout(() => root.remove(), 200);
  }
  close.onclick = () => {
    dismiss();
    onClose?.();
  };

  qrBtn.onclick = () => qrInput.click();
  qrInput.onchange = async () => {
    const file = qrInput.files?.[0];
    if (!file) return;
    if (typeof globalThis.BarcodeDetector === 'function') {
      try {
        const detector = new globalThis.BarcodeDetector({ formats: ['qr_code'] });
        const bmp = await createImageBitmap(file);
        const codes = await detector.detect(bmp);
        bmp.close?.();
        if (codes?.[0]?.rawValue) {
          urlInput.value = codes[0].rawValue;
          await inspectUrl();
          return;
        }
      } catch {}
    }
    errorEl.textContent = 'تعذّرت قراءة رمز QR من الصورة؛ الصق الرابط نصيًا.';
  };

  function offerOwnerRecovery() {
    const server = { id: serverIdForUrl(parsed.baseUrl, preview.serverId), url: parsed.baseUrl, name: preview.name || 'خادم VANTARA' };
    ownerRecoveryBtn.hidden = false;
    ownerRecoveryBtn.onclick = async () => {
      const [{ openOwnerRecovery }, { deviceProofForServer }] = await Promise.all([
        import('./cloudflare-wizard.js'),
        import('../lib/sync.js'),
      ]);
      openOwnerRecovery({
        mount,
        server,
        fetchImpl,
        deviceProof: (target) => deviceProofForServer(target.serverId, target.url),
        onRecovered: async () => {
          dismiss();
          await onJoinedActive?.(listSavedServers().find((s) => s.id === server.id) ?? server);
        },
      });
    };
  }

  async function inspectUrl() {
    parsed = parseServerInviteInput(urlInput.value);
    preview = null;
    ownerRecoveryBtn.hidden = true;
    previewBox.hidden = true;
    reqNameField.hidden = true;
    errorEl.textContent = '';
    if (!parsed) {
      actionBtn.textContent = 'فحص الرابط';
      actionBtn.disabled = true;
      return;
    }
    busy = true;
    actionBtn.disabled = true;
    actionBtn.textContent = 'نفحص الخادم…';
    try {
      if (typeof globalThis.VantaraDesktop?.setFirstPartyOrigin === 'function') {
        try { await globalThis.VantaraDesktop.setFirstPartyOrigin({ origin: new URL(parsed.baseUrl).origin }); } catch {}
      }
      const q = parsed.inviteToken ? `?invite=${encodeURIComponent(parsed.inviteToken)}` : '';
      const res = await serverFetch(parsed.baseUrl, `/v1/server/prejoin${q}`, {}, fetchImpl);
      if (res.status === 404) {
        // خادم VANTARA بنسخة سابقة (قبل /v1/server/prejoin): نفحص /v1/accounts
        const accRes = await serverFetch(parsed.baseUrl, `/v1/accounts`, {}, fetchImpl);
        if (!accRes.ok) throw new Error(`http_${accRes.status}`);
        const accData = await accRes.json().catch(() => null);
        if (!accData || !Array.isArray(accData.content)) throw new Error('not_vantara_server');
        const limit = Number(accData.limit ?? 10);
        preview = {
          legacy: true,
          serverId: `srv-${parsed.baseUrl.replace(/^https?:\/\//, '').replace(/[^a-z0-9]/gi, '').slice(0, 16) || 'legacy'}`,
          name: new URL(parsed.baseUrl).hostname.replace(/\.workers\.dev$/i, ''),
          avatarKey: null,
          joinPolicy: 'legacy_direct',
          accountsCount: accData.content.length,
          limit,
          spotsLeft: Math.max(0, limit - accData.content.length),
          inviteValid: true,
        };
      } else {
        if (!res.ok) throw new Error(`http_${res.status}`);
        preview = await res.json();
      }
      previewBox.replaceChildren();
      previewBox.hidden = false;
      const row = el('div', 'vacct__sec-row');
      const av = el('div', 'vacct__preview-av');
      const previewAvatarUrl = resolveServerMediaUrl(preview.avatarKey, parsed.baseUrl);
      if (previewAvatarUrl) {
        const img = el('img');
        img.src = previewAvatarUrl;
        img.alt = '';
        img.onerror = () => {
          img.remove();
          av.textContent = [...String(preview.name || 'خ')][0] || 'خ';
        };
        av.append(img);
      } else {
        av.textContent = [...String(preview.name || 'خ')][0] || 'خ';
      }
      const copy = el('div', 'vacct__choice-body');
      const immediateJoin = preview.legacy || (preview.joinPolicy === 'invite_auto' && preview.inviteValid);
      copy.append(
        el('strong', null, preview.name || 'خادم VANTARA'),
        el('small', null, preview.legacy
          ? 'خادم VANTARA جاهز للدخول المباشر'
          : preview.spotsLeft <= 0
            ? 'الخادم ممتلئ (10/10): الدخول لمن له حساب فيه'
            : immediateJoin
              ? 'دعوة فورية صالحة — يمكنك الدخول مباشرة'
              : 'يتطلب موافقة للدخول — سيُحفظ طلبك حتى يُقبل'),
      );
      row.append(av, copy);
      previewBox.append(row);

      if (!preview.legacy) offerOwnerRecovery();
      if (!preview.legacy && preview.joinPolicy === 'closed') {
        actionBtn.textContent = 'الانضمام مقفول';
        actionBtn.disabled = true;
        errorEl.textContent = JOIN_ERRORS.join_closed;
      } else if (preview.legacy) {
        reqNameField.hidden = true;
        actionBtn.textContent = 'حفظ ودخول الخادم';
        actionBtn.disabled = false;
      } else if (immediateJoin) {
        reqNameField.hidden = false;
        actionBtn.textContent = 'انضمام ودخول الخادم';
        actionBtn.disabled = false;
      } else {
        reqNameField.hidden = false;
        actionBtn.textContent = 'إرسال طلب الانضمام';
        actionBtn.disabled = false;
      }
    } catch {
      errorEl.textContent = 'تعذّر الوصول إلى هذا الخادم. تأكد من صحة الرابط واتصالك بالإنترنت.';
      actionBtn.textContent = 'إعادة الفحص';
      actionBtn.disabled = false;
    } finally {
      busy = false;
    }
  }

  let debounceTimer = 0;
  urlInput.oninput = () => {
    clearTimeout(debounceTimer);
    parsed = parseServerInviteInput(urlInput.value);
    preview = null;
    ownerRecoveryBtn.hidden = true;
    previewBox.hidden = true;
    reqNameField.hidden = true;
    errorEl.textContent = '';
    actionBtn.textContent = 'معاينة الخادم';
    actionBtn.disabled = !parsed;
    if (parsed) debounceTimer = setTimeout(() => void inspectUrl(), 420);
  };

  actionBtn.onclick = async () => {
    if (busy) return;
    if (!preview) {
      await inspectUrl();
      return;
    }
    if (preview.legacy) {
      const saved = saveServer({
        id: serverIdForUrl(parsed.baseUrl, preview.serverId),
        url: parsed.baseUrl,
        name: preview.name || 'خادم VANTARA',
        avatarKey: null,
        membershipStatus: 'ACTIVE',
      });
      if (!saved.ok) {
        errorEl.textContent = 'وصلت للحد الأقصى (5 خوادم محفوظة).';
        return;
      }
      dismiss();
      await onJoinedActive?.(saved.server);
      return;
    }
    const displayName = reqNameInput.value.trim() || 'عضو جديد';
    const bio = reqBioInput.value.trim();
    const message = reqMessageInput.value.trim();
    const avatarData = /^https:\/\//.test(defaultAvatarUrl) && defaultAvatarUrl.length <= 2048 ? defaultAvatarUrl : undefined;
    // اعتماد خاص بهذا الخادم وحده؛ إعادة الإرسال لنفس الخادم تستعمل الاعتماد نفسه حتى يُحدَّث الطلب المعلّق.
    const serverId = serverIdForUrl(parsed.baseUrl, preview.serverId);
    const credentialKey = deviceCredentialKeyFor(serverId);
    let deviceCredential = credentialFor(serverId, parsed.baseUrl);
    busy = true;
    actionBtn.disabled = true;
    actionBtn.textContent = 'نرسل الطلب…';
    errorEl.textContent = '';
    try {
      // معرّف الجهاز لهذا الخادم وحده: خادم جديد ← معرّف جديد، فلا «عضو بالفعل» بعد مسح البيانات ولا تصادم بين نسختين
      const deviceId = await deviceIdFor(serverId, { known: Boolean(deviceCredential), legacyId: getDeviceId });
      if (!deviceCredential) {
        deviceCredential = newDeviceCredential();
        // بلا حفظ الاعتماد لا يستطيع الجهاز فتح حسابه بعد القبول، فلا نرسل طلبًا لن يُستعمل.
        localStorage.setItem(credentialKey, deviceCredential);
      }
      const ask = (id, credential) => serverFetch(parsed.baseUrl, `/v1/membership/request`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          deviceId: id,
          deviceCredential: credential,
          displayName,
          ...(bio ? { bio } : {}),
          ...(message ? { message } : {}),
          ...(avatarData ? { avatarData } : {}),
          inviteToken: parsed.inviteToken || undefined,
        }),
      }, fetchImpl);
      let res = await ask(deviceId, deviceCredential);
      let body = await res.json().catch(() => ({}));
      // الخادم يعرف هذا المعرّف باعتماد غير اعتماد هذا الجهاز: اعتماده هنا لا يفتح شيئًا، فهو جهاز جديد يطلب كأي جهاز،
      // والقرار للمالك. لا «تعذّر إرسال الطلب» بلا مخرج.
      if (res.status === 409 && (body?.error === 'already_member' || body?.error === 'request_exists')) {
        const freshId = `d-${crypto.randomUUID()}`;
        deviceCredential = newDeviceCredential();
        localStorage.setItem(deviceIdKeyFor(serverId), freshId);
        localStorage.setItem(credentialKey, deviceCredential);
        res = await ask(freshId, deviceCredential);
        body = await res.json().catch(() => ({}));
      }
      if (!res.ok) {
        throw new Error(JOIN_ERRORS[body?.error] ?? 'تعذّر إرسال الطلب.');
      }

      const saved = saveServer({
        id: serverId,
        url: parsed.baseUrl,
        name: preview.name || 'خادم VANTARA',
        avatarKey: resolveServerMediaUrl(preview.avatarKey ?? null, parsed.baseUrl),
        membershipStatus: body.status === 'APPROVED' ? 'ACTIVE' : 'PENDING',
        memberToken: body.memberToken ?? null,
        userId: body.userId ?? null,
        requestId: body.requestId ?? null,
        requestSecret: body.requestSecret ?? null,
      });
      if (!saved.ok) throw new Error('وصلت للحد الأقصى (5 خوادم محفوظة).');

      dismiss();
      if (body.status === 'APPROVED') {
        await onJoinedActive?.(saved.server);
      } else {
        await onSavedPending?.(saved.server);
      }
    } catch (err) {
      busy = false;
      actionBtn.disabled = false;
      actionBtn.textContent = 'إعادة المحاولة';
      errorEl.textContent = /[\u0600-\u06FF]/.test(err?.message ?? '') ? err.message : 'لا يوجد اتصال بالخادم. طلبك لم يُرسل، حاول مجددًا.';
    }
  };

  return { close: dismiss };
}
