/**
 * «تحديث الخادم» لمالكه، أي خادم على workers.dev: يرى إن كان على آخر نسخة، ويحدّثه بمفتاح Cloudflare. إن اختار تذكّر المفتاح
 * على هذا الجهاز تحدّث الخادم بعدها تلقائيًا كلما فُتح التطبيق بنسخة أحدث، بلا شاشة ولا توقف (lib/server-update.js).
 */
import { createLiveCloudflareClient } from './cloudflare-wizard.js';
import { button, el, faceNode, openWindow, revealToggle, windowHead } from './entry-ui.js';
import { SCHEDULE_REFUSED, bundleManifest, bundleRelation, runningServerVersion, updatableLink, updateOwnServer } from '../lib/server-update.js';
import { adoptPlain, available, dropSecret, getSecret, putSecret } from '../lib/secret-store.js';

const TOKEN_KEY = (serverId) => `vantara.server.update-token:${serverId}`;
const LAST_AUTO_KEY = (serverId) => `vantara.server.update-auto:${serverId}`;
const AUTO_EVERY_MS = 6 * 60 * 60 * 1000;

const read = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const write = (k, v) => { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* لا تخزين: يبقى يدويًا */ } };
/** الرمز يسكن مخزن الجهاز المشفّر (lib/secret-store.js). ما حفظته نسخة قديمة نصًا ينتقل إليه أول ما يُقرأ. */
const tokenName = (serverId) => `cloudflare:${serverId}`;
async function tokenOf(serverId) {
  await adoptPlain(tokenName(serverId), TOKEN_KEY(serverId));
  return (await getSecret(tokenName(serverId))) ?? read(TOKEN_KEY(serverId));
}
async function forgetToken(serverId) { write(TOKEN_KEY(serverId), null); await dropSecret(tokenName(serverId)); }

/** حالة الخادم: current | outdated | newer (حدّثه تطبيق أحدث من هذا) | unknown (لا يرد) | own_domain (نطاق خاص لا يُعرف حسابه). */
export async function serverUpdateStatus(server, { fetchImpl = globalThis.fetch } = {}) {
  if (!updatableLink(server?.url)) return { state: 'own_domain' };
  const [manifest, running] = await Promise.all([bundleManifest(fetchImpl), runningServerVersion(server.url, fetchImpl)]);
  if (!manifest?.version || running === undefined) return { state: 'unknown' };
  return { state: bundleRelation(manifest, running), running, latest: manifest.version };
}

/**
 * التحديث التلقائي: بمفتاح تذكّره المالك على هذا الجهاز، مرة كل 6 ساعات على الأكثر، وبصمت. لا شيء بلا مفتاح.
 * فشل يُترك كما هو (الخادم يبقى على نسخته العاملة) ويظهر للمالك في «إدارة الخادم».
 */
export async function autoUpdateServer(server, { cfClient = createLiveCloudflareClient(), fetchImpl = globalThis.fetch, now = Date.now() } = {}) {
  const token = await tokenOf(server?.id);
  if (!token) return { state: 'manual' };
  const last = Number(read(LAST_AUTO_KEY(server.id)) || 0);
  if (last && now - last < AUTO_EVERY_MS) return { state: 'recent' };
  write(LAST_AUTO_KEY(server.id), String(now));
  const status = await serverUpdateStatus(server, { fetchImpl });
  if (status.state !== 'outdated') return status;
  try {
    const out = await updateOwnServer({ apiToken: token, server, cfClient, fetchImpl });
    keepRestorePoint(server.id, out);
    return { state: 'updated', ...out };
  } catch (error) {
    // مفتاح لم يعد صالحًا: يُنسى، فيطلبه الزر في المرة القادمة بدل تكرار فشل صامت
    if (['invalid_api_token', 'not_your_server', 'cloudflare_api_error'].includes(error?.code) && [401, 403, undefined].includes(error?.status)) await forgetToken(server.id);
    return { state: 'failed', code: error?.code ?? 'error' };
  }
}

/** نقطة الرجوع التي أعطاها Cloudflare قبل الهجرة: يُرجع إليها من لوحته خلال 7 أيام (الخطة المجانية) إن لزم. */
function keepRestorePoint(serverId, out) { if (out?.restorePoint) write(`vantara.server.restore-point:${serverId}`, JSON.stringify({ ...out.restorePoint, version: out.version })); }

/** ورقة التحديث: الحالة، ومفتاح Cloudflare، و«تذكّره ليتحدّث الخادم تلقائيًا». */
export function openServerUpdate({ mount = document.body, server, cfClient = createLiveCloudflareClient(), fetchImpl = globalThis.fetch, onUpdated } = {}) {
  let working = false;
  const w = openWindow({ label: `تحديث ${server.name}`, mount, canClose: () => !working });
  const { panel } = w;
  const head = windowHead(`تحديث «${server.name}»`, 'لا يوقف الخادم ولا يمس بياناته.', w.close, faceNode(server, { place: true, className: 'vacct__user-av' }));
  const status = el('p', 'vacct__note', 'نتحقق من نسخة الخادم…');
  const hint = el('p', 'vacct__hint', 'يحتاج رمزًا من حساب Cloudflare الذي أنشأت به الخادم.');
  const field = el('label', 'vacct__field');
  const input = el('input', 'vacct__input');
  input.type = 'password';
  input.dir = 'ltr';
  input.autocomplete = 'off';
  const wrap = el('div', 'vacct__pw-field');
  wrap.append(input, revealToggle(input, 'الرمز'));
  field.append(el('span', 'vacct__label', 'رمز Cloudflare'), wrap);
  const remember = el('label', 'vacct__sec-row');
  const box = el('input', 'switch-input');
  box.type = 'checkbox';
  box.setAttribute('role', 'switch');
  const copy = el('div', 'vacct__sec-copy');
  copy.append(el('strong', null, 'حدّثه وحده بعد اليوم'), el('small', null, 'يُحفظ الرمز مشفّرًا على هذا الجهاز وحده'));
  remember.append(copy, box);
  // جهاز لا يقدر يشفّره: لا يُعرض حفظه
  remember.hidden = true;
  void available().then((ok) => { remember.hidden = !ok; });
  void tokenOf(server.id).then((token) => { if (!token || input.value) return; input.value = token; box.checked = true; ready(); });
  const errorEl = el('p', 'vacct__error');
  errorEl.setAttribute('role', 'alert');
  const submit = button('vacct__create', 'حدّث الخادم');
  const ready = () => { submit.disabled = input.value.trim().length < 16; };
  input.oninput = ready;
  ready();
  const dismiss = () => w.dismiss();
  void serverUpdateStatus(server, { fetchImpl }).then((s) => {
    // على آخر نسخة: لا رمز ولا زر، وإلا بقيت النافذة تطلب تحديثًا تم. من أراد إعادة تثبيته يطلبها بنفسه
    if (s.state === 'current' && !working) {
      const parts = [hint, field, remember, errorEl, submit];
      for (const node of parts) node.remove();
      const again = button('vacct__quiet', 'أعد تثبيت النسخة نفسها');
      again.onclick = () => { again.remove(); panel.append(...parts); };
      panel.append(again);
    }
    if (s.state === 'newer' || s.state === 'own_domain') for (const node of [hint, field, remember, submit]) node.remove();
    status.textContent = s.state === 'current' ? 'خادمك على آخر نسخة.'
      : s.state === 'outdated' ? 'خادمك على نسخة أقدم من التطبيق. حدّثه ليأخذ آخر الإصلاحات.'
        : s.state === 'newer' ? 'خادمك على نسخة أحدث من هذا التطبيق. لا يحتاج شيئًا؛ حدّث التطبيق.'
        : s.state === 'own_domain' ? 'خادمك على نطاق خاص. حدّثه من حيث نشرته.'
        : 'تعذّر معرفة نسخة الخادم الآن. يمكنك التحديث على أي حال.';
  });
  submit.onclick = async () => {
    working = true;
    submit.disabled = true;
    submit.textContent = 'نحدّث الخادم…';
    errorEl.textContent = '';
    const token = input.value.trim();
    try {
      const out = await updateOwnServer({ apiToken: token, server, cfClient, fetchImpl });
      keepRestorePoint(server.id, out);
      if (!box.checked) await forgetToken(server.id);
      else if (!(await putSecret(tokenName(server.id), token))) box.checked = false;
      input.value = '';
      status.textContent = 'تحدّث خادمك ✓';
      if (!out.scheduled) hint.textContent = SCHEDULE_REFUSED;
      submit.textContent = 'تم';
      onUpdated?.(out);
      if (out.scheduled) setTimeout(dismiss, 900);
    } catch (err) {
      submit.disabled = false;
      submit.textContent = 'حاول من جديد';
      errorEl.textContent = err?.message || 'تعذّر التحديث. خادمك ما زال يعمل بنسخته.';
    } finally {
      working = false;
    }
  };
  panel.append(head, status, hint, field, remember, errorEl, submit);
  return { close: dismiss };
}

