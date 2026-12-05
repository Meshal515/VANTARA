/**
 * «تحديث الخادم» لمالك الخادم الشخصي: يرى إن كان خادمه على آخر نسخة، ويحدّثه بمفتاح Cloudflare. إن اختار تذكّر المفتاح
 * على هذا الجهاز تحدّث الخادم بعدها تلقائيًا كلما فُتح التطبيق بنسخة أحدث، بلا شاشة ولا توقف (lib/server-update.js).
 */
import { createLiveCloudflareClient } from './cloudflare-wizard.js';
import { bundledServerVersion, personalServerLink, runningServerVersion, updatePersonalServer } from '../lib/server-update.js';

const TOKEN_KEY = (serverId) => `vantara.server.update-token:${serverId}`;
const LAST_AUTO_KEY = (serverId) => `vantara.server.update-auto:${serverId}`;
const AUTO_EVERY_MS = 6 * 60 * 60 * 1000;

const el = (tag, cls, text) => {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text != null) node.textContent = text;
  return node;
};
const read = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const write = (k, v) => { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* لا تخزين: يبقى يدويًا */ } };

/** حالة الخادم: current | outdated | unknown (لا يرد) | not_personal (الأصلي ينشره CI). */
export async function serverUpdateStatus(server, { fetchImpl = globalThis.fetch } = {}) {
  if (!personalServerLink(server?.url)) return { state: 'not_personal' };
  const [mine, running] = await Promise.all([bundledServerVersion(fetchImpl), runningServerVersion(server.url, fetchImpl)]);
  if (!mine || running === undefined) return { state: 'unknown' };
  return { state: running === mine ? 'current' : 'outdated', running, latest: mine };
}

/**
 * التحديث التلقائي: بمفتاح تذكّره المالك على هذا الجهاز، مرة كل 6 ساعات على الأكثر، وبصمت. لا شيء بلا مفتاح.
 * فشل يُترك كما هو (الخادم يبقى على نسخته العاملة) ويظهر للمالك في «إدارة الخادم».
 */
export async function autoUpdateServer(server, { cfClient = createLiveCloudflareClient(), fetchImpl = globalThis.fetch, now = Date.now() } = {}) {
  const token = read(TOKEN_KEY(server?.id));
  if (!token) return { state: 'manual' };
  const last = Number(read(LAST_AUTO_KEY(server.id)) || 0);
  if (last && now - last < AUTO_EVERY_MS) return { state: 'recent' };
  write(LAST_AUTO_KEY(server.id), String(now));
  const status = await serverUpdateStatus(server, { fetchImpl });
  if (status.state !== 'outdated') return status;
  try {
    const out = await updatePersonalServer({ apiToken: token, server, cfClient, fetchImpl });
    return { state: 'updated', ...out };
  } catch (error) {
    // مفتاح لم يعد صالحًا: يُنسى، فيطلبه الزر في المرة القادمة بدل تكرار فشل صامت
    if (['invalid_api_token', 'not_your_server', 'cloudflare_api_error'].includes(error?.code) && [401, 403, undefined].includes(error?.status)) write(TOKEN_KEY(server.id), null);
    return { state: 'failed', code: error?.code ?? 'error' };
  }
}

/** ورقة التحديث: الحالة، ومفتاح Cloudflare، و«تذكّره ليتحدّث الخادم تلقائيًا». */
export function openServerUpdate({ mount = document.body, server, cfClient = createLiveCloudflareClient(), fetchImpl = globalThis.fetch, onUpdated } = {}) {
  const root = el('div', 'vacct vacct--in');
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  const panel = el('div', 'vacct__panel');
  const head = el('div', 'vacct__head');
  const close = el('button', 'vacct__close', '✕');
  close.type = 'button';
  close.setAttribute('aria-label', 'إغلاق');
  head.append(el('h2', 'vacct__title', `تحديث «${server.name}»`), close);
  const status = el('p', 'vacct__hint', 'نتحقق من نسخة الخادم…');
  const hint = el('p', 'vacct__hint', 'التحديث لا يوقف الخادم ولا يمسّ بياناته: يأخذ آخر الإصلاحات، وما ينقص قاعدته فقط. يحتاج رمز Cloudflare API Token لحسابك الذي أنشأت به الخادم.');
  const field = el('label', 'vacct__field');
  const input = el('input', 'vacct__input');
  input.type = 'password';
  input.dir = 'ltr';
  input.autocomplete = 'off';
  input.placeholder = 'Cloudflare API Token';
  input.value = read(TOKEN_KEY(server.id)) ?? '';
  field.append(el('span', 'vacct__label', 'رمز Cloudflare API Token'), input);
  const remember = el('label', 'vacct__check');
  const box = el('input');
  box.type = 'checkbox';
  box.checked = Boolean(read(TOKEN_KEY(server.id)));
  remember.append(box, el('span', null, 'تذكّر الرمز على هذا الجهاز ليتحدّث الخادم تلقائيًا'));
  const errorEl = el('p', 'vacct__error');
  const submit = el('button', 'vacct__create', 'حدّث الخادم');
  submit.type = 'button';
  const ready = () => { submit.disabled = input.value.trim().length < 16; };
  input.oninput = ready;
  ready();
  const dismiss = () => root.remove();
  close.onclick = dismiss;
  void serverUpdateStatus(server, { fetchImpl }).then((s) => {
    status.textContent = s.state === 'current' ? 'خادمك على آخر نسخة.'
      : s.state === 'outdated' ? 'خادمك على نسخة أقدم من التطبيق. حدّثه ليأخذ آخر الإصلاحات.'
        : 'تعذّر معرفة نسخة الخادم الآن. يمكنك التحديث على أي حال.';
  });
  submit.onclick = async () => {
    submit.disabled = true;
    submit.textContent = 'نحدّث الخادم…';
    errorEl.textContent = '';
    const token = input.value.trim();
    try {
      const out = await updatePersonalServer({ apiToken: token, server, cfClient, fetchImpl });
      write(TOKEN_KEY(server.id), box.checked ? token : null);
      input.value = '';
      status.textContent = 'تحدّث خادمك ✓';
      submit.textContent = 'تم';
      onUpdated?.(out);
      setTimeout(dismiss, 900);
    } catch (err) {
      submit.disabled = false;
      submit.textContent = 'إعادة المحاولة';
      errorEl.textContent = err?.message || 'تعذّر التحديث. خادمك ما زال يعمل بنسخته.';
    }
  };
  panel.append(head, status, hint, field, remember, errorEl, submit);
  root.append(panel);
  mount.append(root);
  return { close: dismiss };
}

/** المفاتيح الاختيارية التي للخادم الأصلي (sync-worker.yml): الترجمة ورفيق. نفسها لكل خادم، يضعها مالكه. */
export const FEATURE_KEYS = [
  { name: 'OPENAI_API_KEY', label: 'مفتاح الترجمة (OpenAI)', placeholder: 'sk-…' },
  { name: 'DEEPSEEK_API_KEY', label: 'مفتاح رفيق (DeepSeek)', placeholder: 'sk-…' },
];

/** يضع مفاتيح الميزات أسرارًا على الخادم الشخصي (لا تُحفظ على الجهاز). المفتاح الفارغ لا يُلمس. */
export async function setServerFeatureKeys({ apiToken, server, keys, cfClient = createLiveCloudflareClient() }) {
  const info = await cfClient.resolveAccount(apiToken);
  const { personalServerTarget } = await import('../lib/server-update.js');
  const target = personalServerTarget(server.url, info.subdomain);
  if (!target) throw Object.assign(new Error('هذا المفتاح ليس لحساب Cloudflare الذي عليه هذا الخادم.'), { code: 'not_your_server' });
  const set = [];
  for (const { name } of FEATURE_KEYS) {
    const value = String(keys?.[name] ?? '').trim();
    if (!value) continue;
    await cfClient.putWorkerSecret(apiToken, { accountId: info.accountId, workerSlug: target.workerSlug, name, value });
    set.push(name);
  }
  return set;
}

export function openServerFeatureKeys({ mount = document.body, server, cfClient = createLiveCloudflareClient(), onSaved } = {}) {
  const root = el('div', 'vacct vacct--in');
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  const panel = el('div', 'vacct__panel');
  const head = el('div', 'vacct__head');
  const close = el('button', 'vacct__close', '✕');
  close.type = 'button';
  close.setAttribute('aria-label', 'إغلاق');
  head.append(el('h2', 'vacct__title', 'مفاتيح الترجمة ورفيق'), close);
  const hint = el('p', 'vacct__hint', 'كما في الخادم الأصلي: ترجمة الفصول ورفيق يعملان بمفاتيحك أنت، وتُحفظ أسرارًا على خادمك فقط لا على الجهاز. اترك الحقل فارغًا ليبقى كما هو.');
  const input = (labelText, placeholder, type = 'password') => {
    const field = el('label', 'vacct__field');
    const node = el('input', 'vacct__input');
    node.type = type;
    node.dir = 'ltr';
    node.autocomplete = 'off';
    node.placeholder = placeholder;
    field.append(el('span', 'vacct__label', labelText), node);
    return { field, node };
  };
  const token = input('رمز Cloudflare API Token', 'Cloudflare API Token');
  const keyInputs = FEATURE_KEYS.map((k) => ({ ...k, ...input(k.label, k.placeholder) }));
  const errorEl = el('p', 'vacct__error');
  const submit = el('button', 'vacct__create', 'احفظ المفاتيح');
  submit.type = 'button';
  const ready = () => { submit.disabled = token.node.value.trim().length < 16 || !keyInputs.some((k) => k.node.value.trim()); };
  for (const n of [token.node, ...keyInputs.map((k) => k.node)]) n.oninput = ready;
  ready();
  const dismiss = () => root.remove();
  close.onclick = dismiss;
  submit.onclick = async () => {
    submit.disabled = true;
    submit.textContent = 'نحفظ…';
    errorEl.textContent = '';
    try {
      const set = await setServerFeatureKeys({ apiToken: token.node.value.trim(), server, cfClient, keys: Object.fromEntries(keyInputs.map((k) => [k.name, k.node.value])) });
      for (const n of [token.node, ...keyInputs.map((k) => k.node)]) n.value = '';
      onSaved?.(set);
      dismiss();
    } catch (err) {
      submit.disabled = false;
      submit.textContent = 'إعادة المحاولة';
      errorEl.textContent = err?.message || 'تعذّر حفظ المفاتيح.';
    }
  };
  panel.append(head, hint, token.field, ...keyInputs.map((k) => k.field), errorEl, submit);
  root.append(panel);
  mount.append(root);
  return { close: dismiss };
}
