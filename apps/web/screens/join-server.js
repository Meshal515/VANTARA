/**
 * VANTARA — ادخل خادمًا (`openJoinServer`): صفحة واحدة بخطوتين.
 *
 * 1) الرابط: لصق بضغطة، أو صورة رمز QR. يُفحص وحده.
 * 2) الخادم أمامك بصورته، وسؤال واحد وحده: لك حساب هنا أم أنت جديد؟
 * 3) ما يلزم جوابه فقط: ما سيحدث، واسمك، والزر. ويُحفظ الجواب مع الطلب فلا يُسأل بعد القبول مرة ثانية.
 * الدعوة الفورية تُدخل مباشرة، وغيرها طلب يُحفظ خادمه «بانتظار الموافقة» دون إخراجك من جلستك.
 */

import { MAX_SAVED_SERVERS, listSavedServers, resolveServerMediaUrl, saveServer, serverIdForUrl, updateServerSnapshot } from '../lib/residency.js';
import { deviceCredentialKeyFor, deviceIdFor, deviceIdKeyFor, newDeviceCredential, credentialFor } from '../lib/session-store.js';
import { serverFetch } from '../lib/server-api.js';

import { DUR, EASE, run } from '../v35/motion-system.js';
import { countLabel } from '../v35/plural.js';
import { ICON, button, choiceRow, createGlow, el, faceNode, openWindow, windowHead } from './entry-ui.js';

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
  limit_reached: 'الخادم ممتلئ: 10 حسابات.',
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
    const full = openWindow({ label: 'اكتملت الخوادم المحفوظة', mount, onClose });
    full.panel.append(
      windowHead('اكتملت الخوادم المحفوظة', `على هذا الجهاز ${MAX_SAVED_SERVERS} خوادم، وهو الحد. أزل واحدًا من شاشة الخوادم ثم ارجع هنا.`, full.close),
      button('vacct__create', 'فهمت', full.cancel),
    );
    return { close: full.dismiss };
  }

  let preview = null;
  let parsed = null;
  let busy = false;

  const w = openWindow({ kind: 'page', label: 'الانضمام إلى خادم', mount, onClose });
  const { panel } = w;
  const dismiss = w.dismiss;
  const head = windowHead('ادخل خادمًا', 'الصق رابط الخادم أو الدعوة.', w.close);
  const title = head.querySelector('.vacct__title');
  const subtitle = head.querySelector('.vacct__subtitle');

  // ── جهة الصورة: مكان فارغ ينتظر، ثم صورة الخادم نفسه ──
  const hero = el('div', 'vacct__hero vacct__hero--place vacct__hero--row is-empty');
  const glow = createGlow();
  const faceWrap = el('div', 'vacct__face-wrap');
  const placeholder = el('span', 'eface eface--place eface--ghost');
  placeholder.innerHTML = ICON.link;
  faceWrap.append(glow.node, placeholder);
  const heroName = el('strong', 'vacct__hero-name', '');
  heroName.dir = 'auto';
  const heroNote = el('p', 'vacct__hero-note', '');
  const otherLink = button('vacct__text', 'رابط آخر', () => { preview = null; urlInput.value = ''; showLinkStep(); actionBtn.textContent = 'التالي'; actionBtn.disabled = true; errorEl.textContent = ''; urlInput.focus?.(); });
  otherLink.hidden = true;
  const heroLine = el('div', 'vacct__hero-line');
  heroLine.append(heroNote, otherLink);
  hero.append(faceWrap, heroName, heroLine);

  // ── الخطوة 1: الرابط ──
  const linkField = el('div', 'vacct__fields');
  const qrInput = el('input');
  qrInput.type = 'file';
  qrInput.accept = 'image/*';
  qrInput.capture = 'environment';
  qrInput.hidden = true;
  // يُعرض حين يستطيع هذا الجهاز قراءة الرمز فعلًا، لا زر يفشل بعد التصوير
  const qrBtn = button('vacct__text vacct__text--start', 'عندي رمز QR، صوّره');
  qrBtn.hidden = typeof globalThis.BarcodeDetector !== 'function';

  const urlField = el('label', 'vacct__field');
  const urlInput = el('input', 'vacct__input');
  urlInput.dir = 'ltr';
  urlInput.type = 'url';
  urlInput.inputMode = 'url';
  urlInput.autocomplete = 'off';
  urlInput.autocapitalize = 'none';
  urlInput.spellcheck = false;
  urlInput.placeholder = 'https://';
  if (initialUrl) urlInput.value = initialUrl;
  const urlWrap = el('span', 'vacct__paste-field');
  urlWrap.append(urlInput);
  // اللصق بضغطة. المتصفح قد يرفض القراءة: حينها تُفتح الخانة للصق المعتاد
  if (typeof globalThis.navigator?.clipboard?.readText === 'function') {
    const paste = button('vacct__paste', 'الصق', async () => {
      const copied = await navigator.clipboard.readText().catch(() => '');
      urlInput.focus?.();
      if (!copied.trim()) return;
      urlInput.value = copied.trim();
      urlInput.oninput();
      if (!parsed) errorEl.textContent = 'المنسوخ ليس رابط خادم. انسخ الرابط من جديد.';
    });
    urlWrap.append(paste);
  }
  urlField.append(el('span', 'vacct__label', 'الرابط'), urlWrap);
  const where = el('p', 'vacct__hint');
  where.append('أين أجده؟ من جهاز داخل الخادم: ', el('b', null, 'الإعدادات'), ' ثم ', el('b', null, 'إدارة الخادم'), ' ثم ', el('b', null, 'روابط الدعوة'), '، أو اطلبه من مالكه.');
  linkField.append(urlField, where, qrBtn, qrInput);

  // ── الخطوة 2: من أنت في هذا الخادم؟ ──
  const askField = el('div', 'vacct__fields');
  askField.hidden = true;
  let intent = null;
  // السؤال وحده في الشاشة؛ والجواب يفتح ما بعده (`stage`)
  const intents = el('div', 'vacct__intents');
  intents.setAttribute('role', 'radiogroup');
  intents.setAttribute('aria-label', 'لك حساب في هذا الخادم؟');
  const option = (key, icon, name, sub) => {
    const b = choiceRow(icon, name, sub, () => { setIntent(key); setStage('answer'); });
    b.classList.add('vacct__intent');
    b.setAttribute('role', 'radio');
    b.dataset.intent = key;
    intents.append(b);
    return b;
  };
  const options = [
    option('returning', ICON.person, 'لي حساب هنا', 'مفتوح على جهاز ثانٍ، أو كان لي من قبل'),
    option('new', ICON.plus, 'أنا جديد', 'أنشئ حسابي بعد أن أدخل'),
  ];
  // جوابك في سطر، وتغييره بضغطة
  const answer = button('vacct__answer', undefined, () => setStage('ask'));
  const answerText = el('strong', null, '');
  answer.append(answerText, el('span', null, 'غيّر جوابك'));
  const next = el('ol', 'vacct__next');

  // الطلب يحمل ما يعرّف صاحبه للمالك: الاسم، ومن أراد فنبذة ورسالة.
  const reqNameField = el('div', 'vacct__fields');
  const more = el('div', 'vacct__fields');
  more.hidden = true;
  const field = (host, label, placeholder, maxLength, value = '') => {
    const wrap = el('label', 'vacct__field');
    const input = el('input', 'vacct__input');
    input.maxLength = maxLength;
    input.value = value;
    input.placeholder = placeholder;
    input.dir = 'auto';
    wrap.append(el('span', 'vacct__label', label), input);
    host.append(wrap);
    return input;
  };
  const reqNameInput = field(reqNameField, 'اسمك', 'كما يعرفك مالك الخادم', 32, defaultDisplayName);
  const reqMessageHost = el('div', 'vacct__fields');
  const reqBioInput = field(more, 'نبذة', 'جملة تعرّف بك', 160);
  const reqMessageInput = field(reqMessageHost, 'رسالة للمالك', 'من أنت، ومن دعاك', 280);
  more.append(...reqMessageHost.childNodes);
  const moreBtn = button('vacct__text vacct__text--start', 'أضف رسالة للمالك', () => {
    more.hidden = false;
    moreBtn.hidden = true;
    reqMessageInput.focus?.();
  });
  reqNameField.append(moreBtn, more);
  askField.append(intents, answer, next, reqNameField);

  const errorEl = el('p', 'vacct__error');
  errorEl.setAttribute('role', 'alert');
  const actionBtn = button('vacct__create', 'التالي');
  actionBtn.disabled = true;

  // مالك أعاد التثبيت أو ضاعت كل أجهزته: لا أحد يقبل طلبه غيره. مخرج أخير بسطر صغير، والطريق المعتاد فوقه أوضح:
  // من عنده جهاز داخل يرسل الطلب ويقبله منه (كان «هذا خادمي» زرًا فوق الأساسي فضغطه المالك وطُلب منه Cloudflare)
  const ownerRecoveryBtn = button('vacct__text', 'هذا خادمي، ولا جهاز لي داخله');
  ownerRecoveryBtn.hidden = true;
  const foot = el('div', 'vacct__foot');
  foot.append(errorEl, actionBtn, ownerRecoveryBtn);
  const main = el('div', 'vacct__main');
  main.append(linkField, askField, foot);
  panel.append(head, hero, main);
  if (globalThis.matchMedia?.('(hover: hover) and (pointer: fine)')?.matches && !initialUrl) setTimeout(() => urlInput.focus?.(), DUR.exit);

  /** `ask`: السؤال وحده. `answer`: ما يلزم جوابه. */
  function setStage(next) {
    const was = askField.dataset.stage;
    askField.dataset.stage = next;
    main.classList.toggle('is-asking', next === 'ask' && !askField.hidden);
    title.textContent = next === 'ask' ? 'لك حساب هنا؟' : intent === 'new' ? 'عرّف بنفسك' : 'ارجع إلى حسابك';
    if (was && was !== next) run(main, [{ opacity: 0, transform: 'translate3d(0, 10px, 0)' }, { opacity: 1, transform: 'none' }], { duration: DUR.enter, easing: EASE.enter, fill: 'backwards' });
    if (was && next === 'answer' && globalThis.matchMedia?.('(hover: hover) and (pointer: fine)')?.matches) reqNameInput.focus?.();
  }

  /** ما سيحدث بعد الضغط، بترتيبه. */
  function setIntent(key) {
    intent = key;
    main.dataset.who = key;
    answerText.textContent = key === 'new' ? 'أنا جديد' : 'لي حساب هنا';
    for (const b of options) b.setAttribute('aria-checked', String(b.dataset.intent === key));
    if (!preview) return;
    const instant = preview.joinPolicy === 'invite_auto' && preview.inviteValid;
    const steps = instant
      ? [key === 'new' ? 'تدخل الآن وتنشئ حسابك' : 'تدخل الآن وتختار حسابك']
      : key === 'new'
        ? ['يصل طلبك إلى مالك الخادم', 'بعد قبوله تنشئ حسابك']
        : ['الخادم لك؟ اقبل الطلب من جهازك الداخل. لغيرك؟ يقبله مالكه', 'ثم تختار وجهك من هنا'];
    next.replaceChildren(...steps.map((t) => el('li', null, t)));
  }

  function showLinkStep() {
    linkField.hidden = false;
    main.classList.remove('is-asking');
    delete askField.dataset.stage;
    otherLink.hidden = true;
    hero.classList.add('is-empty');
    askField.hidden = true;
    ownerRecoveryBtn.hidden = true;
    title.textContent = 'ادخل خادمًا';
    subtitle.textContent = 'الصق رابط الخادم أو الدعوة.';
    heroName.textContent = '';
    heroNote.textContent = '';
    glow.set(null);
    faceWrap.lastElementChild.replaceWith(placeholder);
  }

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
    errorEl.textContent = 'ما قرأنا الرمز من الصورة. صوّره أقرب، أو الصق الرابط.';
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
        onAskInstead: () => { setIntent('returning'); actionBtn.focus?.(); },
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
    errorEl.textContent = '';
    if (!parsed) {
      actionBtn.textContent = 'التالي';
      actionBtn.disabled = true;
      return;
    }
    busy = true;
    actionBtn.disabled = true;
    actionBtn.textContent = 'نبحث عنه…';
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
      showServer();
    } catch {
      errorEl.textContent = 'تعذّر الوصول إلى هذا الخادم. راجع الرابط واتصالك.';
      actionBtn.textContent = 'حاول من جديد';
      actionBtn.disabled = false;
    } finally {
      busy = false;
    }
  }

  /** الرابط صحيح: يختفي، ويظهر الخادم نفسه وسؤال واحد. */
  function showServer() {
    const name = preview.name || 'خادم VANTARA';
    const avatarKey = resolveServerMediaUrl(preview.avatarKey, parsed.baseUrl);
    const instant = preview.legacy || (preview.joinPolicy === 'invite_auto' && preview.inviteValid);
    const closed = !preview.legacy && preview.joinPolicy === 'closed';
    const full = !preview.legacy && preview.spotsLeft <= 0;
    const face = faceNode({ avatarKey, name }, { place: true });
    faceWrap.lastElementChild.replaceWith(face);
    glow.set(avatarKey);
    run(face, [{ opacity: 0, transform: 'scale(0.86)' }, { opacity: 1, transform: 'none' }], { duration: DUR.big, easing: EASE.spring, fill: 'backwards' });
    heroName.textContent = name;
    heroNote.textContent = Number.isFinite(preview.accountsCount) && preview.accountsCount > 0 ? countLabel(preview.accountsCount, 'member') : '';
    title.textContent = closed ? 'الانضمام مقفول' : preview.legacy ? 'جاهز للدخول' : 'لك حساب هنا؟';
    subtitle.textContent = closed ? 'من له حساب هنا يدخله من جهازه المقبول.'
      : full ? 'المقاعد ممتلئة: يدخل الآن من له حساب فقط.'
        : preview.legacy ? 'تختار حسابك بعد الدخول.' : '';
    linkField.hidden = true;
    otherLink.hidden = false;
    hero.classList.remove('is-empty');
    askField.hidden = Boolean(preview.legacy) || closed;
    // الرابط وحده يعرفه من في الخادم؛ والدعوة تُرسل لمن هو جديد
    setIntent(parsed.inviteToken && !full ? 'new' : 'returning');
    // الدعوة تُرسل لمن هو جديد: جوابه معروف، ويغيّره بضغطة
    if (!askField.hidden) setStage(intent === 'new' ? 'answer' : 'ask');
    if (!preview.legacy) offerOwnerRecovery();
    actionBtn.disabled = closed;
    actionBtn.textContent = closed ? 'الانضمام مقفول' : preview.legacy || instant ? 'ادخل الخادم' : 'أرسل الطلب';
    if (closed) errorEl.textContent = JOIN_ERRORS.join_closed;
  }

  let debounceTimer = 0;
  urlInput.oninput = () => {
    clearTimeout(debounceTimer);
    parsed = parseServerInviteInput(urlInput.value);
    preview = null;
    errorEl.textContent = '';
    actionBtn.textContent = 'التالي';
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
        errorEl.textContent = 'على هذا الجهاز 5 خوادم، وهو الحد.';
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
    actionBtn.textContent = 'نرسل…';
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
      if (!saved.ok) throw new Error('على هذا الجهاز 5 خوادم، وهو الحد.');

      updateServerSnapshot(saved.server.id, { joinIntent: intent, lastSnapshotAt: 0 });

      dismiss();
      if (body.status === 'APPROVED') {
        await onJoinedActive?.(saved.server);
      } else {
        await onSavedPending?.(saved.server);
      }
    } catch (err) {
      busy = false;
      actionBtn.disabled = false;
      actionBtn.textContent = 'حاول من جديد';
      errorEl.textContent = /[\u0600-\u06FF]/.test(err?.message ?? '') ? err.message : 'لا يوجد اتصال بالخادم. طلبك لم يُرسل، حاول مجددًا.';
    }
  };

  // خادم معروف (إعادة طلب، أو الانتقال لعنوانه الجديد): لا يُطلب منه أن يضغط ليرى ما يعرفه التطبيق
  if (initialUrl) setTimeout(() => { if (!preview && !busy) void inspectUrl(); }, 30);
  return { close: dismiss };
}
