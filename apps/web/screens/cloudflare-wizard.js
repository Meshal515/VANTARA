/**
 * VANTARA — معالج إنشاء الخادم الشخصي على Cloudflare Free Tier (UI + Engine).
 *
 * يجمع بين:
 * 1) `runCloudflareWizard` — محرك الإعداد الحتمي القابل للاستئناف (الأسرار في RAM فقط).
 * 2) `openCreateServerWizard` — واجهة المستخدم المتكاملة خطوة بخطوة المتناسقة مع
 *    تصميم إنشاء الحساب الجديد (الاسم والصورة ← إرشاد Cloudflare الواضح ← التقدم والاستئناف ← إنشاء حساب المالك).
 */

import { isValidUsername, normalizeUsername, saveServer } from '../lib/residency.js';
import { openAddAccount } from './add-account.js';

export const WIZARD_DRAFT_KEY = 'vantara.wizard.draft.v1';

const CF_SIGNUP_URL = 'https://dash.cloudflare.com/sign-up/workers-and-pages';
const CF_TOKEN_URL = 'https://dash.cloudflare.com/profile/api-tokens';

function randomHex(bytes = 24) {
  const buf = new Uint8Array(bytes);
  crypto.getRandomValues(buf);
  return [...buf].map((b) => b.toString(16).padStart(2, '0')).join('');
}

const el = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
};

export function loadWizardDraft() {
  try {
    const raw = localStorage.getItem(WIZARD_DRAFT_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function saveWizardDraft(draft) {
  const safe = {
    serverId: draft.serverId,
    serverName: draft.serverName,
    serverAvatar: draft.serverAvatar ?? null,
    username: draft.username,
    displayName: draft.displayName,
    accountId: draft.accountId ?? null,
    subdomain: draft.subdomain ?? null,
    d1Id: draft.d1Id ?? null,
    d1Name: draft.d1Name,
    workerSlug: draft.workerSlug,
    workerUrl: draft.workerUrl ?? null,
    migrationsApplied: Boolean(draft.migrationsApplied),
    workerDeployed: Boolean(draft.workerDeployed),
    bootstrapped: Boolean(draft.bootstrapped),
    updatedAt: Date.now(),
  };
  try {
    localStorage.setItem(WIZARD_DRAFT_KEY, JSON.stringify(safe));
  } catch {}
  return safe;
}

export function clearWizardDraft() {
  try {
    localStorage.removeItem(WIZARD_DRAFT_KEY);
  } catch {}
}

/** عميل Cloudflare REST API الفعلي لإنشاء الخادم الشخصي على الخطة المجانية. */
export function createLiveCloudflareClient({ fetchImpl = globalThis.fetch } = {}) {
  const cfFetch = async (token, path, init = {}) => {
    const res = await fetchImpl(`https://api.cloudflare.com/client/v4${path}`, {
      ...init,
      headers: {
        authorization: `Bearer ${token}`,
        ...(init.body && typeof init.body === 'string' ? { 'content-type': 'application/json' } : {}),
        ...(init.headers ?? {}),
      },
    });
    const body = await res.json().catch(() => null);
    if (!res.ok || body?.success === false) {
      const msg = body?.errors?.[0]?.message || `cf_http_${res.status}`;
      throw Object.assign(new Error(msg), { status: res.status, code: 'cloudflare_api_error' });
    }
    return body?.result;
  };

  return {
    async resolveAccount(token) {
      const accounts = await cfFetch(token, '/accounts?per_page=5');
      const accountId = accounts?.[0]?.id;
      if (!accountId) throw Object.assign(new Error('لم يُعثر على حساب Cloudflare مرتبط بهذا الرمز'), { code: 'no_cf_account' });
      let subdomain = null;
      try {
        const sub = await cfFetch(token, `/accounts/${accountId}/workers/subdomain`);
        subdomain = sub?.subdomain ?? null;
      } catch {
        const created = await cfFetch(token, `/accounts/${accountId}/workers/subdomain`, {
          method: 'PUT',
          body: JSON.stringify({ subdomain: `vantara-${accountId.slice(0, 8).toLowerCase()}` }),
        });
        subdomain = created?.subdomain;
      }
      return { accountId, subdomain };
    },
    async ensureD1(token, accountId, d1Name) {
      const list = await cfFetch(token, `/accounts/${accountId}/d1/database?name=${encodeURIComponent(d1Name)}`);
      const found = Array.isArray(list) ? list.find((d) => d.name === d1Name) : null;
      if (found?.uuid) return { id: found.uuid };
      const created = await cfFetch(token, `/accounts/${accountId}/d1/database`, {
        method: 'POST',
        body: JSON.stringify({ name: d1Name }),
      });
      return { id: created.uuid };
    },
    async applyMigrations(token, accountId, d1Id) {
      // يجلب حزمة الهجرات المجمعة من التطبيق إن وُجدت ويطبقها حتميًا
      const res = await fetchImpl('/server-bundle/migrations.sql').catch(() => null);
      if (!res || !res.ok) return;
      const sql = await res.text();
      if (!sql.trim()) return;
      await cfFetch(token, `/accounts/${accountId}/d1/database/${d1Id}/query`, {
        method: 'POST',
        body: JSON.stringify({ sql }),
      });
    },
    async deployWorker(token, { accountId, workerSlug, d1Id, secrets }) {
      const bundleRes = await fetchImpl('/server-bundle/worker.mjs').catch(() => null);
      if (!bundleRes || !bundleRes.ok) {
        throw Object.assign(new Error('حزمة الخادم غير متوفرة في هذا البناء المحلي'), { code: 'bundle_missing' });
      }
      const scriptText = await bundleRes.text();
      const form = new FormData();
      const bindings = [
        { type: 'd1', name: 'DB', id: d1Id },
        ...Object.entries(secrets).map(([name, text]) => ({ type: 'secret_text', name, text })),
      ];
      form.append(
        'metadata',
        new Blob(
          [
            JSON.stringify({
              main_module: 'worker.mjs',
              compatibility_date: '2025-01-01',
              bindings,
            }),
          ],
          { type: 'application/json' },
        ),
      );
      form.append('worker.mjs', new Blob([scriptText], { type: 'application/javascript+module' }), 'worker.mjs');
      await cfFetch(token, `/accounts/${accountId}/workers/scripts/${workerSlug}`, {
        method: 'PUT',
        body: form,
      });
      await cfFetch(token, `/accounts/${accountId}/workers/scripts/${workerSlug}/subdomain`, {
        method: 'POST',
        body: JSON.stringify({ enabled: true }),
      }).catch(() => {});
      return { url: null };
    },
    async putWorkerSecret(token, { accountId, workerSlug, name, value }) {
      await cfFetch(token, `/accounts/${accountId}/workers/scripts/${workerSlug}/secrets`, {
        method: 'PUT',
        body: JSON.stringify({ name, text: value, type: 'secret_text' }),
      });
    },
    async deleteWorkerSecret(token, { accountId, workerSlug, name }) {
      await cfFetch(token, `/accounts/${accountId}/workers/scripts/${workerSlug}/secrets/${encodeURIComponent(name)}`, {
        method: 'DELETE',
      });
    },
  };
}

export async function runCloudflareWizard({
  apiToken,
  serverName,
  serverAvatar = null,
  username,
  displayName,
  deviceProof,
  cfClient,
  fetchImpl = globalThis.fetch,
  onProgress = () => {},
}) {
  if (typeof apiToken !== 'string' || apiToken.trim().length < 16) {
    throw Object.assign(new Error('invalid_api_token'), { code: 'invalid_api_token' });
  }
  const existingDraft = loadWizardDraft();
  const normalizedUser = normalizeUsername(username ?? existingDraft?.username);
  if (!normalizedUser || !isValidUsername(normalizedUser)) {
    throw Object.assign(new Error('bad_username'), { code: 'bad_username' });
  }
  const cleanDisplay = String(displayName ?? existingDraft?.displayName ?? '').trim();
  if (!cleanDisplay) {
    throw Object.assign(new Error('bad_name'), { code: 'bad_name' });
  }

  const shortId = existingDraft?.serverId?.replace(/^srv-/, '') || randomHex(4);
  let draft = saveWizardDraft({
    ...(existingDraft ?? {}),
    serverId: existingDraft?.serverId || `srv-${shortId}`,
    serverName: String(serverName ?? existingDraft?.serverName ?? 'خادمي').trim().slice(0, 48) || 'خادمي',
    serverAvatar: serverAvatar ?? existingDraft?.serverAvatar ?? null,
    username: normalizedUser,
    displayName: cleanDisplay,
    d1Name: existingDraft?.d1Name || `vantara-${shortId}`,
    workerSlug: existingDraft?.workerSlug || `vantara-sync-${shortId}`,
  });

  onProgress({ step: 1, total: 5, label: 'التحقق من حساب Cloudflare وتفعيل النطاق المجاني' });
  if (!draft.accountId || !draft.subdomain) {
    const info = await cfClient.resolveAccount(apiToken);
    draft = saveWizardDraft({ ...draft, accountId: info.accountId, subdomain: info.subdomain });
  }

  onProgress({ step: 2, total: 5, label: 'تجهيز قاعدة البيانات الخاصة بخادمك' });
  if (!draft.d1Id) {
    const d1 = await cfClient.ensureD1(apiToken, draft.accountId, draft.d1Name);
    draft = saveWizardDraft({ ...draft, d1Id: d1.id });
  }

  onProgress({ step: 3, total: 5, label: 'تهيئة جداول المزامنة والخصوصية' });
  if (!draft.migrationsApplied) {
    await cfClient.applyMigrations(apiToken, draft.accountId, draft.d1Id);
    draft = saveWizardDraft({ ...draft, migrationsApplied: true });
  }

  const bootstrapSecret = randomHex(32);
  onProgress({ step: 4, total: 5, label: 'رفع الخادم وتشفير مفاتيح الأمان' });
  if (!draft.workerDeployed) {
    const secrets = {
      VANTARA_SESSION_SECRET: randomHex(32),
      VANTARA_IDENTITY_SECRET: randomHex(32),
      VANTARA_DEVICE_PEPPER: randomHex(32),
      VANTARA_BOOTSTRAP_SECRET: bootstrapSecret,
    };
    const deployed = await cfClient.deployWorker(apiToken, {
      accountId: draft.accountId,
      workerSlug: draft.workerSlug,
      d1Id: draft.d1Id,
      secrets,
    });
    const workerUrl = deployed.url || `https://${draft.workerSlug}.${draft.subdomain}.workers.dev`;
    draft = saveWizardDraft({ ...draft, workerDeployed: true, workerUrl });
  } else if (!draft.bootstrapped) {
    await cfClient.putWorkerSecret(apiToken, {
      accountId: draft.accountId,
      workerSlug: draft.workerSlug,
      name: 'VANTARA_BOOTSTRAP_SECRET',
      value: bootstrapSecret,
    });
  }

  onProgress({ step: 5, total: 5, label: 'تسجيل ملكية الخادم وإنشاء حسابك الأول' });
  let bootstrapPayload = null;
  if (!draft.bootstrapped) {
    const res = await fetchImpl(`${draft.workerUrl}/v1/server/bootstrap`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-vantara-bootstrap-secret': bootstrapSecret,
      },
      body: JSON.stringify({
        serverId: draft.serverId,
        serverName: draft.serverName,
        serverAvatar: draft.serverAvatar,
        username: draft.username,
        displayName: draft.displayName,
        deviceId: deviceProof.deviceId,
        deviceCredential: deviceProof.deviceCredential,
      }),
    });
    if (!res.ok) {
      const errBody = await res.json().catch(() => ({}));
      throw Object.assign(new Error(errBody?.error || `bootstrap_${res.status}`), {
        status: res.status,
        code: errBody?.error || 'bootstrap_failed',
      });
    }
    bootstrapPayload = await res.json();
    draft = saveWizardDraft({ ...draft, bootstrapped: true });
    await cfClient.deleteWorkerSecret?.(apiToken, {
      accountId: draft.accountId,
      workerSlug: draft.workerSlug,
      name: 'VANTARA_BOOTSTRAP_SECRET',
    }).catch(() => {});
  }

  const saved = saveServer({
    id: draft.serverId,
    url: draft.workerUrl,
    name: draft.serverName,
    avatarKey: draft.serverAvatar,
    membershipStatus: 'ACTIVE',
    memberToken: bootstrapPayload?.memberToken ?? null,
    memberCount: 1,
    membersPreview: [{ userId: bootstrapPayload?.user?.userId || 'owner', displayName: draft.displayName, avatarKey: null }],
  });
  if (!saved.ok) {
    throw Object.assign(new Error(saved.error), { code: saved.error });
  }

  clearWizardDraft();
  return {
    server: saved.server,
    bootstrap: bootstrapPayload,
  };
}

// ═════════════════════════════════════════════════════════════════════════════
// واجهة معالج إنشاء الخادم خطوة بخطوة (`openCreateServerWizard`)
// ═════════════════════════════════════════════════════════════════════════════

export function openCreateServerWizard({
  mount = document.body,
  getDeviceProof,
  cfClient = createLiveCloudflareClient(),
  fetchImpl = globalThis.fetch,
  onCompleted,
  onClose,
} = {}) {
  const existingDraft = loadWizardDraft();
  let step = existingDraft ? 2 : 1;
  let serverName = existingDraft?.serverName || '';
  let serverAvatar = existingDraft?.serverAvatar || null;
  let ownerSpec = existingDraft?.username
    ? { username: existingDraft.username, displayName: existingDraft.displayName, password: null, pin: null }
    : null;
  let apiToken = '';
  let running = false;
  let progressInfo = null;
  let lastError = '';

  const root = el('div', 'vacct');
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  root.setAttribute('aria-label', 'إنشاء خادم شخصي');

  const panel = el('div', 'vacct__panel');
  root.append(panel);
  mount.append(root);
  requestAnimationFrame(() => root.classList.add('vacct--in'));

  function dismiss() {
    root.classList.remove('vacct--in');
    setTimeout(() => root.remove(), 200);
  }

  function openExternal(url) {
    try {
      window.open(url, '_blank', 'noopener,noreferrer');
    } catch {}
  }

  function render() {
    panel.replaceChildren();

    const head = el('div', 'vacct__head');
    const headText = el('div', 'vacct__head-text');
    const stepBadge = step === 1 ? 'الخطوة 1 من 3 · هوية الخادم' : step === 2 ? 'الخطوة 2 من 3 · ربط Cloudflare المجاني' : 'الخطوة 3 من 3 · الإعداد الآلي';
    headText.append(
      el('h2', 'vacct__title', existingDraft && step === 2 ? 'استئناف إعداد خادمك' : 'إنشاء خادمك الشخصي'),
      el('p', 'vacct__subtitle', stepBadge),
    );
    const close = el('button', 'vacct__close', '✕');
    close.type = 'button';
    close.disabled = running;
    close.onclick = () => {
      if (running) return;
      dismiss();
      onClose?.();
    };
    head.append(headText, close);
    const progressBar = el('div', 'vacct__progress');
    progressBar.setAttribute('aria-hidden', 'true');
    for (let s = 1; s <= 3; s += 1) {
      progressBar.append(el('span', s <= step ? 'on' : ''));
    }
    panel.append(progressBar, head);

    // ── الخطوة 1: اسم الخادم وصورته ──
    if (step === 1) {
      const hero = el('div', 'vacct__hero');
      const faceWrap = el('div', 'vacct__face-wrap');
      const face = el('button', 'vacct__face');
      face.type = 'button';
      const initial = el('span', 'vacct__initial', [...(serverName.trim() || 'خ')][0]);
      if (serverAvatar) {
        face.style.background = `center / cover no-repeat url("${serverAvatar}")`;
      } else {
        face.style.background = 'linear-gradient(150deg, #2b2248, #120e20)';
        face.append(initial);
      }
      const cam = el('button', 'vacct__cam');
      cam.type = 'button';
      cam.setAttribute('aria-label', 'اختيار صورة للخادم');
      cam.innerHTML =
        '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.9" ' +
        'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
        '<path d="M4 8a2 2 0 0 1 2-2h2l1.5-2h5L16 6h2a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z"/>' +
        '<circle cx="12" cy="13" r="3.2"/></svg>';
      faceWrap.append(face, cam);

      const file = el('input');
      file.type = 'file';
      file.accept = 'image/*';
      file.hidden = true;
      const uploadPill = el('button', 'vacct__upload-pill', 'اختر صورة للخادم · اختياري');
      uploadPill.type = 'button';
      face.onclick = () => file.click();
      cam.onclick = () => file.click();
      uploadPill.onclick = () => file.click();
      file.onchange = () => {
        const f = file.files?.[0];
        if (!f) return;
        const reader = new FileReader();
        reader.onload = () => {
          serverAvatar = typeof reader.result === 'string' ? reader.result : null;
          render();
        };
        reader.readAsDataURL(f);
      };
      hero.append(faceWrap, file, uploadPill);

      const nameField = el('label', 'vacct__field');
      nameField.append(el('span', 'vacct__label', 'اسم الخادم'));
      const nameInput = el('input', 'vacct__input');
      nameInput.maxLength = 48;
      nameInput.placeholder = 'مثال: مجلس الأصدقاء';
      nameInput.value = serverName;
      nameField.append(nameInput);

      const note = el('p', 'vacct__hint', 'خادمك مجاني 100% ومستقل بالكامل تحت حسابك على Cloudflare، ويتسع حتى 10 أعضاء.');

      const nextBtn = el('button', 'vacct__create', 'المتابعة لإعداد حساب المالك');
      nextBtn.type = 'button';
      nextBtn.disabled = !serverName.trim();
      nameInput.oninput = () => {
        serverName = nameInput.value;
        if (!serverAvatar) initial.textContent = [...(serverName.trim() || 'خ')][0];
        nextBtn.disabled = !serverName.trim();
      };
      nextBtn.onclick = () => {
        // نفتح واجهة إنشاء الحساب الراقية نفسها لتهيئة بيانات المالك الأول قبل الربط
        openAddAccount({
          mode: 'bootstrap-owner',
          title: 'بيانات حسابك كمالك للخادم',
          submitLabel: 'حفظ والمتابعة لربط الخادم',
          onCreated: (spec) => {
            ownerSpec = spec;
            step = 2;
            render();
          },
        });
      };

      panel.append(hero, nameField, note, nextBtn);
      return;
    }

    // ── الخطوة 2: إرشاد Cloudflare خطوة بخطوة + استئناف إن وجد ──
    if (step === 2) {
      if (existingDraft) {
        const resumeBox = el('div', 'vacct__sec-item');
        const copy = el('div', 'vacct__sec-copy');
        copy.append(
          el('strong', null, `لديك إعداد غير مكتمل لخادم «${existingDraft.serverName}»`),
          el('small', null, 'بما أن VANTARA لا يحفظ رمز Cloudflare على القرص لحمايتك، الصق الرمز المؤقت أدناه لاستكمال نفس الخادم دون تكرار أي قاعدة بيانات.'),
        );
        const discardBtn = el('button', 'gate__subbtn gate__subbtn--danger', 'البدء من الصفر');
        discardBtn.type = 'button';
        discardBtn.onclick = () => {
          clearWizardDraft();
          step = 1;
          render();
        };
        resumeBox.append(copy, discardBtn);
        panel.append(resumeBox);
      }

      const guideList = el('div', 'vacct__fields');
      const stepsGuide = [
        ['1. حساب Cloudflare المجاني', 'إذا لم يكن لديك حساب، افتح صفحة التسجيل المجانية (لا تحتاج بطاقة بنكية). بريدك هناك يخص Cloudflare وحده.', 'فتح التسجيل المجاني', () => openExternal(CF_SIGNUP_URL)],
        ['2. إصدار تصريح الإعداد المؤقت', 'اضغط «Create Token» واختر قالب «Edit Cloudflare Workers» وصلاحية «D1 Edit»، ثم انسخ الرمز وارجع إلى VANTARA.', 'فتح صفحة الرمز المؤقت', () => openExternal(CF_TOKEN_URL)],
      ];
      for (const [stTitle, stDesc, btnLabel, btnRun] of stepsGuide) {
        const item = el('div', 'vacct__sec-item');
        const copy = el('div', 'vacct__sec-copy');
        copy.append(el('strong', null, stTitle), el('small', null, stDesc));
        const linkBtn = el('button', 'vacct__upload-pill', btnLabel);
        linkBtn.type = 'button';
        linkBtn.style.justifySelf = 'start';
        linkBtn.onclick = btnRun;
        item.append(copy, linkBtn);
        guideList.append(item);
      }

      const tokField = el('label', 'vacct__field');
      tokField.append(
        el('span', 'vacct__label', 'الصق رمز Cloudflare المؤقت (يبقى في الذاكرة فقط ويُمسح فور الانتهاء)'),
      );
      const tokInput = el('input', 'vacct__input');
      tokInput.type = 'password';
      tokInput.dir = 'ltr';
      tokInput.placeholder = 'Cloudflare API Token';
      tokInput.value = apiToken;
      tokField.append(tokInput);

      const errEl = el('p', 'vacct__error', lastError);
      const actions = el('div', 'vacct__fields');
      const startBtn = el('button', 'vacct__create', existingDraft ? 'استئناف الإعداد الآن' : 'إنشاء الخادم تلقائيًا');
      startBtn.type = 'button';
      startBtn.disabled = tokInput.value.trim().length < 16;

      tokInput.oninput = () => {
        apiToken = tokInput.value.trim();
        startBtn.disabled = apiToken.length < 16;
      };

      startBtn.onclick = async () => {
        step = 3;
        running = true;
        lastError = '';
        render();
        try {
          const proof = await getDeviceProof();
          const result = await runCloudflareWizard({
            apiToken,
            serverName,
            serverAvatar,
            username: ownerSpec?.username || existingDraft?.username,
            displayName: ownerSpec?.displayName || existingDraft?.displayName,
            deviceProof: proof,
            cfClient,
            fetchImpl,
            onProgress: (info) => {
              progressInfo = info;
              render();
            },
          });
          apiToken = ''; // مسح فوري من الذاكرة
          running = false;
          dismiss();
          await onCompleted?.({ ...result, ownerSpec });
        } catch (err) {
          running = false;
          step = 2;
          lastError = err?.message || 'تعذّر إكمال الإعداد. يمكنك إعادة المحاولة بأمان من نفس النقطة.';
          render();
        }
      };

      const backBtn = el('button', 'gate__subbtn', 'رجوع للخطوة السابقة');
      backBtn.type = 'button';
      backBtn.onclick = () => {
        step = 1;
        render();
      };

      actions.append(startBtn, backBtn);
      panel.append(guideList, tokField, errEl, actions);
      return;
    }

    // ── الخطوة 3: شاشة التقدم الواضحة لحظة بلحظة ──
    const progWrap = el('div', 'vacct__fields');
    const currentStep = progressInfo?.step ?? 1;
    const labels = [
      'التحقق من حساب Cloudflare وتفعيل النطاق المجاني',
      'تجهيز قاعدة البيانات الخاصة بخادمك (D1)',
      'تهيئة جداول المزامنة والخصوصية',
      'رفع الخادم وتشفير مفاتيح الأمان',
      'تسجيل ملكية الخادم وإنشاء حسابك الأول',
    ];
    labels.forEach((lbl, idx) => {
      const n = idx + 1;
      const item = el('div', 'vacct__sec-item');
      const stateIcon = n < currentStep ? '✓' : n === currentStep ? '⋯' : '○';
      const row = el('div', 'vacct__sec-row');
      row.append(el('strong', null, lbl), el('span', n <= currentStep ? 'vacct__status vacct__status--ok' : 'vacct__status', stateIcon));
      item.append(row);
      progWrap.append(item);
    });
    panel.append(progWrap, el('p', 'vacct__hint', 'لا تغلق التطبيق حتى تكتمل الخطوات الخمس (لو انقطع الاتصال ستتمكن من الاستئناف فورًا).'));
  }

  render();
  return { close: dismiss };
}
