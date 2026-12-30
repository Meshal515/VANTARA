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
import { serverFetch } from '../lib/server-api.js';
import { bundleManifest, recordMigrations, serverVarBindings, splitBundleMigrations, sqlStatements } from '../lib/server-update.js';

/** جدول المهام نفسه للخادم الأصلي (services/sync-worker/wrangler.toml)؛ اختبار يُبقيهما واحدًا. */
/**
 * موعد واحد يغطي دقائق wrangler.toml كلها: Cloudflare المجاني يسمح بخمسة مواعيد للحساب كله، وثلاثة لكل خادم كانت تُرفض
 * من الخادم الثاني. ما يعمل في كل مرة يقرره الخادم من وقت الموعد (plannedCollectors).
 */
export const SERVER_CRONS = ['2,6,10,32 * * * *'];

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

/** تقسيم ملف SQL إلى جمل مستقلة آمنة مع احترام التعليقات والنصوص وكتل CREATE TRIGGER ... BEGIN ... END لتنفيذ Idempotent على D1. */
/** مقسّم واحد لجمل SQL (lib/server-update.js): للإنشاء والتحديث معًا. */
export const splitSqlStatements = sqlStatements;

function friendlyCloudflareError(status, rawMsg, context = '') {
  const lower = String(rawMsg || '').toLowerCase();
  if (status === 401 || lower.includes('invalid access token') || lower.includes('authentication error')) {
    return 'الرمز غير صالح أو منتهي الصلاحية. تأكد أنك نسخت API Token (وليس Global API Key).';
  }
  if (status === 403 || lower.includes('unauthorized') || lower.includes('permission')) {
    if (context === 'accounts') return 'الرمز ينقصه صلاحية «Account → Account Settings → Read». عدّل الرمز في Cloudflare وأضفها.';
    if (context === 'd1') return 'الرمز ينقصه صلاحية «Account → D1 → Edit». عدّل الرمز في Cloudflare وأضفها.';
    if (context === 'workers') return 'الرمز ينقصه صلاحية «Account → Workers Scripts → Edit». عدّل الرمز في Cloudflare وأضفها.';
    return 'الرمز ينقصه إحدى الصلاحيات الثلاث المطلوبة (Account Settings: Read، D1: Edit، Workers Scripts: Edit).';
  }
  if (context === 'subdomain') {
    return 'حسابك جديد على Cloudflare ويحتاج تفعيل نطاق workers.dev مرة واحدة: افتح Workers & Pages في Cloudflare ثم اضغط Get Started واختر اسمًا، ثم أعد المحاولة هنا.';
  }
  return rawMsg || `cf_http_${status}`;
}

/** عميل Cloudflare REST API الفعلي لإنشاء الخادم الشخصي على الخطة المجانية (عبر جسر نيتف على أندرويد وويندوز لتجاوز CORS). */
export function createLiveCloudflareClient({ fetchImpl = globalThis.fetch } = {}) {
  const useNativeBridge = fetchImpl === globalThis.fetch;

  const cfFetch = async (token, path, { method = 'GET', body = null, multipart = null, context = '' } = {}) => {
    const androidPlugin = useNativeBridge ? globalThis.Capacitor?.Plugins?.CloudflareApi : null;
    const desktopBridge = useNativeBridge ? globalThis.VantaraDesktop?.requestCloudflareApi : null;

    let status = 0;
    let ok = false;
    let text = '';

    try {
      if (androidPlugin && typeof androidPlugin.request === 'function') {
        const out = await androidPlugin.request({
          path,
          method,
          token,
          ...(body != null ? { body: typeof body === 'string' ? body : JSON.stringify(body), contentType: 'application/json' } : {}),
          ...(multipart ? { multipart } : {}),
        });
        status = Number(out?.status ?? 0);
        ok = Boolean(out?.ok ?? (status >= 200 && status < 300));
        text = String(out?.text ?? '');
      } else if (typeof desktopBridge === 'function') {
        const out = await desktopBridge({
          path,
          method,
          token,
          ...(body != null ? { body: typeof body === 'string' ? body : JSON.stringify(body), contentType: 'application/json' } : {}),
          ...(multipart ? { multipart } : {}),
        });
        status = Number(out?.status ?? 0);
        ok = Boolean(out?.ok ?? (status >= 200 && status < 300));
        text = String(out?.text ?? '');
      } else {
        let reqBody = body;
        const headers = { authorization: `Bearer ${token}` };
        if (multipart && Array.isArray(multipart)) {
          const fd = new FormData();
          for (const p of multipart) {
            const blob = new Blob([p.value], { type: p.contentType || 'application/octet-stream' });
            if (p.filename) fd.append(p.name, blob, p.filename);
            else fd.append(p.name, blob);
          }
          reqBody = fd;
        } else if (body != null && typeof body === 'string') {
          headers['content-type'] = 'application/json';
        }
        const res = await fetchImpl(`https://api.cloudflare.com/client/v4${path}`, {
          method,
          headers,
          ...(reqBody != null ? { body: reqBody } : {}),
        });
        status = res.status;
        ok = res.ok;
        text = await res.text().catch(() => '');
      }
    } catch (bridgeErr) {
      const detail = String(bridgeErr?.message || bridgeErr || '').replace(/^Error invoking remote method [^:]+:\s*/i, '');
      throw Object.assign(new Error(`تعذّر الاتصال بـ Cloudflare: ${detail || 'تحقّق من الاتصال بالإنترنت'}`), {
        status: 0,
        rawMessage: detail,
        code: 'cloudflare_network_error',
      });
    }

    let parsed = null;
    try { parsed = text ? JSON.parse(text) : null; } catch {}
    if (!ok || parsed?.success === false) {
      const rawMsg = parsed?.errors?.[0]?.message || `cf_http_${status}`;
      throw Object.assign(new Error(friendlyCloudflareError(status, rawMsg, context)), {
        status,
        rawMessage: rawMsg,
        code: 'cloudflare_api_error',
      });
    }
    return parsed?.result;
  };

  const bundleText = async () => {
    const bundleRes = await fetchImpl('/server-bundle/worker.mjs').catch(() => null);
    if (!bundleRes || !bundleRes.ok) {
      throw Object.assign(new Error('حزمة الخادم غير متوفرة في هذا البناء المحلي'), { code: 'bundle_missing' });
    }
    const scriptText = await bundleRes.text();
    if (!scriptText.trim() || /^\s*<!doctype\s+html|^\s*<html/i.test(scriptText)) {
      throw Object.assign(new Error('ملف حزمة الخادم غير صالح في هذا البناء.'), { code: 'bundle_invalid' });
    }
    return scriptText;
  };
  // المهام المجدولة نفسها التي للخادم الأصلي (wrangler.toml): إتمام الحذف بعد مهلته، وإغلاق نافذة «لست أنا»،
  // وجمع آخر التحديثات. رفضها (حد المواعيد في الحساب) لا يُفشل الإنشاء ولا التحديث، ويرجع `false` ليُقال للمالك.
  const putSchedules = (token, accountId, workerSlug) => cfFetch(token, `/accounts/${accountId}/workers/scripts/${workerSlug}/schedules`, {
    method: 'PUT',
    body: JSON.stringify(SERVER_CRONS.map((cron) => ({ cron }))),
    context: 'workers',
  }).then(() => true, () => false);

  return {
    /**
     * رمزٌ واحد قد يرى أكثر من حساب. `serverUrl` (تحديث خادم قائم أو استرجاع ملكيته): الحساب الذي نطاقه نطاق الخادم،
     * ولا يُنشأ نطاق في أي حساب. بدونه (إنشاء): أول حساب عنده نطاق workers.dev، وإلا يُفعَّل النطاق في الأول.
     */
    async resolveAccount(token, { serverUrl = null } = {}) {
      const accounts = await cfFetch(token, '/accounts?per_page=20', { context: 'accounts' });
      const ids = (Array.isArray(accounts) ? accounts : []).map((a) => a?.id).filter(Boolean);
      if (!ids.length) {
        throw Object.assign(new Error('لم يُعثر على حساب Cloudflare مرتبط بهذا الرمز. تأكد من صلاحية «Account Settings → Read».'), { code: 'no_cf_account' });
      }
      let host = '';
      try { host = new URL(serverUrl).hostname; } catch {}
      let firstError = null;
      let readable = 0;
      for (const accountId of ids) {
        try {
          const sub = await cfFetch(token, `/accounts/${accountId}/workers/subdomain`, { context: 'workers' });
          readable += 1;
          const subdomain = sub?.subdomain ?? null;
          if (subdomain && (!host || host.endsWith(`.${subdomain}.workers.dev`))) return { accountId, subdomain };
        } catch (error) {
          firstError ??= error;
        }
      }
      if (host) {
        if (!readable && firstError) throw firstError;
        return { accountId: ids[0], subdomain: null };
      }
      const accountId = ids[0];
      let subdomain = null;
      try {
        const created = await cfFetch(token, `/accounts/${accountId}/workers/subdomain`, {
          method: 'PUT',
          body: JSON.stringify({ subdomain: `vantara-${accountId.slice(0, 8).toLowerCase()}` }),
          context: 'subdomain',
        });
        subdomain = created?.subdomain ?? null;
      } catch (err) {
        throw Object.assign(new Error(friendlyCloudflareError(err?.status ?? 400, err?.rawMessage, 'subdomain')), { code: 'no_subdomain' });
      }
      if (!subdomain) {
        throw Object.assign(new Error(friendlyCloudflareError(404, '', 'subdomain')), { code: 'no_subdomain' });
      }
      return { accountId, subdomain };
    },
    async ensureD1(token, accountId, d1Name) {
      const list = await cfFetch(token, `/accounts/${accountId}/d1/database?name=${encodeURIComponent(d1Name)}`, { context: 'd1' });
      const found = Array.isArray(list) ? list.find((d) => d.name === d1Name) : null;
      if (found?.uuid) return { id: found.uuid };
      const created = await cfFetch(token, `/accounts/${accountId}/d1/database`, {
        method: 'POST',
        body: JSON.stringify({ name: d1Name }),
        context: 'd1',
      });
      return { id: created.uuid };
    },
    async applyMigrations(token, accountId, d1Id) {
      const res = await fetchImpl('/server-bundle/migrations.sql').catch(() => null);
      if (!res || !res.ok) {
        throw Object.assign(new Error('حزمة تهيئة قاعدة البيانات (migrations.sql) غير متوفرة في هذا البناء.'), { code: 'migrations_missing' });
      }
      const sql = await res.text();
      if (!sql.trim() || /^\s*<!doctype\s+html|^\s*<html/i.test(sql)) {
        throw Object.assign(new Error('ملف تهيئة قاعدة البيانات غير صالح في هذا البناء.'), { code: 'migrations_invalid' });
      }
      const statements = splitSqlStatements(sql);
      // ننفّذ كل جملة بأمان مع تجاهل أخطاء التكرار الحميدة (duplicate column / already exists) ليكون الاستئناف حتميًا 100%
      const BATCH_SIZE = 12;
      for (let i = 0; i < statements.length; i += BATCH_SIZE) {
        const chunk = statements.slice(i, i + BATCH_SIZE);
        const batchSql = chunk.join(';\n') + ';';
        try {
          await cfFetch(token, `/accounts/${accountId}/d1/database/${d1Id}/query`, {
            method: 'POST',
            body: JSON.stringify({ sql: batchSql }),
            context: 'd1',
          });
        } catch {
          // عند فشل دفعة (غالبًا بسبب ALTER TABLE موجود مسبقًا عند الاستئناف) ننفّذها جملة بجملة
          for (const stmt of chunk) {
            try {
              await cfFetch(token, `/accounts/${accountId}/d1/database/${d1Id}/query`, {
                method: 'POST',
                body: JSON.stringify({ sql: `${stmt};` }),
                context: 'd1',
              });
            } catch (stmtErr) {
              const msg = String(stmtErr?.rawMessage || stmtErr?.message || '').toLowerCase();
              const benign = msg.includes('duplicate column')
                || msg.includes('already exists')
                || msg.includes('unique constraint')
                || (msg.includes('no such column') && /\bdrop\s+column\b/i.test(stmt));
              if (!benign) {
                throw Object.assign(new Error(`تعذّرت تهيئة جدول قاعدة البيانات: ${stmtErr?.message || 'sql_error'}`), {
                  status: stmtErr?.status,
                  code: 'migration_failed',
                });
              }
            }
          }
        }
      }
    },
    async deployWorker(token, { accountId, workerSlug, d1Id, secrets }) {
      const scriptText = await bundleText();
      const bindings = [
        ...serverVarBindings(await bundleManifest(fetchImpl)),
        { type: 'd1', name: 'DB', id: d1Id },
        // «نشاهد معًا» يحتاج غرفة Durable Object كما في الخادم الأصلي (wrangler.toml): بدونها يرد الخادم
        // together_unavailable. الخطة المجانية تدعم Durable Objects المبنية على SQLite وحدها.
        { type: 'durable_object_namespace', name: 'TOGETHER', class_name: 'TogetherRoom' },
        ...Object.entries(secrets).map(([name, text]) => ({ type: 'secret_text', name, text })),
      ];
      const upload = (meta) => cfFetch(token, `/accounts/${accountId}/workers/scripts/${workerSlug}`, {
        method: 'PUT',
        multipart: [
          { name: 'metadata', contentType: 'application/json', value: JSON.stringify(meta) },
          { name: 'worker.mjs', filename: 'worker.mjs', contentType: 'application/javascript+module', value: scriptText },
        ],
        context: 'workers',
      });
      const base = { main_module: 'worker.mjs', compatibility_date: '2025-01-01', bindings };
      try {
        await upload({ ...base, migrations: { new_tag: 'together-v1', new_sqlite_classes: ['TogetherRoom'] } });
      } catch (err) {
        // استئناف بعد رفع سابق طُبّق فيه الترحيل نفسه: يُرفع بلا ترحيل، والغرفة قائمة
        if (!/migration|tag/i.test(String(err?.rawMessage ?? err?.message ?? ''))) throw err;
        await upload(base);
      }
      await cfFetch(token, `/accounts/${accountId}/workers/scripts/${workerSlug}/subdomain`, {
        method: 'POST',
        body: JSON.stringify({ enabled: true }),
        context: 'workers',
      }).catch(() => {});
      return { url: null, scheduled: await putSchedules(token, accountId, workerSlug) };
    },
    /** قاعدة الخادم بالاسم، بلا إنشاء (التحديث لا يُنشئ قاعدة فارغة بدل قاعدة ضائعة). */
    async findD1(token, accountId, name) {
      const list = await cfFetch(token, `/accounts/${accountId}/d1/database?name=${encodeURIComponent(name)}`, { context: 'd1' });
      const found = Array.isArray(list) ? list.find((d) => d.name === name) : null;
      return found?.uuid ? { id: found.uuid } : null;
    },
    /** جملة واحدة على قاعدة الخادم؛ يرجع صفوفها. */
    async d1Query(token, accountId, d1Id, sql) {
      const out = await cfFetch(token, `/accounts/${accountId}/d1/database/${d1Id}/query`, {
        method: 'POST',
        body: JSON.stringify({ sql }),
        context: 'd1',
      });
      return Array.isArray(out) ? (out[0]?.results ?? []) : [];
    },
    /** يرفع الكود الجديد فوق الخادم القائم: أسراره باقية (keep_bindings)، والجدول نفسه للأصلي. */
    async updateWorker(token, { accountId, workerSlug, d1Id }) {
      const scriptText = await bundleText();
      const manifest = await bundleManifest(fetchImpl);
      await cfFetch(token, `/accounts/${accountId}/workers/scripts/${workerSlug}`, {
        method: 'PUT',
        multipart: [
          { name: 'metadata', contentType: 'application/json', value: JSON.stringify({
            main_module: 'worker.mjs', compatibility_date: '2025-01-01', keep_bindings: ['secret_text'],
            bindings: [
              { type: 'd1', name: 'DB', id: d1Id },
              { type: 'durable_object_namespace', name: 'TOGETHER', class_name: 'TogetherRoom' },
              ...serverVarBindings(manifest),
            ],
          }) },
          { name: 'worker.mjs', filename: 'worker.mjs', contentType: 'application/javascript+module', value: scriptText },
        ],
        context: 'workers',
      });
      return { scheduled: await putSchedules(token, accountId, workerSlug) };
    },
    async putWorkerSecret(token, { accountId, workerSlug, name, value }) {
      await cfFetch(token, `/accounts/${accountId}/workers/scripts/${workerSlug}/secrets`, {
        method: 'PUT',
        body: JSON.stringify({ name, text: value, type: 'secret_text' }),
        context: 'workers',
      });
    },
    async deleteWorkerSecret(token, { accountId, workerSlug, name }) {
      await cfFetch(token, `/accounts/${accountId}/workers/scripts/${workerSlug}/secrets/${encodeURIComponent(name)}`, {
        method: 'DELETE',
        context: 'workers',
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
  retryDelay,
}) {
  if (typeof apiToken !== 'string' || apiToken.trim().length < 16) {
    throw Object.assign(new Error('invalid_api_token'), { code: 'invalid_api_token' });
  }
  const existingDraft = loadWizardDraft();
  const resumingDeployment = Boolean(existingDraft?.workerDeployed && !existingDraft?.bootstrapped);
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
    // سجل الهجرات: تحديث الخادم لاحقًا لا يعيد إلا ما ينقصه (lib/server-update.js)
    if (typeof cfClient.d1Query === 'function') {
      const sqlRes = await fetchImpl('/server-bundle/migrations.sql').catch(() => null);
      if (sqlRes?.ok) {
        const names = splitBundleMigrations(await sqlRes.text()).map((f) => f.name);
        const query = (sql) => cfClient.d1Query(apiToken, draft.accountId, draft.d1Id, sql);
        await query('CREATE TABLE IF NOT EXISTS vantara_migrations (name TEXT PRIMARY KEY, applied_at INTEGER NOT NULL)');
        await recordMigrations(names, query);
      }
    }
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
    draft = saveWizardDraft({ ...draft, workerDeployed: true, workerUrl, scheduled: deployed.scheduled !== false });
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
    // اعتماد الجهاز لهذا الخادم تحديدًا (مفتاحه باسم الخادم): هو نفسه ما يدخل به التطبيق بعد الإنشاء
    const ownerProof = typeof deviceProof === 'function'
      ? await deviceProof({ serverId: draft.serverId, url: draft.workerUrl })
      : deviceProof;
    if (!ownerProof?.deviceId || !ownerProof?.deviceCredential) {
      throw Object.assign(new Error('تعذّر تجهيز هوية هذا الجهاز لخادمك. أعد المحاولة.'), { code: 'bad_device_proof' });
    }
    const isLiveFetch = fetchImpl === globalThis.fetch;
    if (isLiveFetch && typeof globalThis.VantaraDesktop?.setFirstPartyOrigin === 'function') {
      try {
        await globalThis.VantaraDesktop.setFirstPartyOrigin({ origin: new URL(draft.workerUrl).origin });
      } catch {}
    }
    const sleep = retryDelay ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
    if (isLiveFetch) {
      // انتظار جاهزية نطاق workers.dev الجديد على شبكة Cloudflare (قد يستغرق 2-15 ثانية لأول نشر)
      for (let probe = 0; probe < 8; probe += 1) {
        try {
          const h = await fetchImpl(`${draft.workerUrl}/health`, { method: 'GET' });
          if (h?.ok) break;
        } catch {}
        await sleep(1500 + probe * 350);
      }
    }

    // /health can be ready before a rotated secret has propagated to the Worker.
    // On resume, retry the exact same secret, without changing authorization rules.
    const maxAttempts = isLiveFetch || retryDelay ? (resumingDeployment ? 7 : 4) : 1;
    let res = null;
    let lastBootErr = null;
    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
      try {
        res = await serverFetch(draft.workerUrl, `/v1/server/bootstrap`, {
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
            deviceId: ownerProof.deviceId,
            deviceCredential: ownerProof.deviceCredential,
          }),
        }, fetchImpl);
        if (res.ok) break;
        const secretPropagating = resumingDeployment && res.status === 403
          && typeof res.clone === 'function'
          && (await res.clone().json().catch(() => null))?.error === 'bootstrap_forbidden';
        if (res.status >= 400 && res.status < 500 && res.status !== 404 && !secretPropagating) break;
        lastBootErr = new Error(`bootstrap_${res.status}`);
      } catch (err) {
        lastBootErr = err;
        res = null;
      }
      if (attempt < maxAttempts - 1) {
        await sleep(resumingDeployment ? Math.min(1000 * 2 ** attempt, 8000) : 2000 * (attempt + 1));
      }
    }
    if (!res) {
      throw lastBootErr || Object.assign(new Error('تعذّر الوصول إلى الخادم الجديد بعد رفعه؛ أعد المحاولة خلال ثوانٍ لاستكمال الخطوة الأخيرة.'), { code: 'bootstrap_unreachable' });
    }
    if (!res.ok) {
      const errBody = await res.json().catch(() => ({}));
      const code = errBody?.error || 'bootstrap_failed';
      if (res.status === 409 && code === 'already_bootstrapped') {
        draft = saveWizardDraft({ ...draft, bootstrapped: true });
      } else {
        const msg = code === 'bootstrap_forbidden'
          ? 'لم يتزامن مفتاح التأسيس المؤقت بعد المحاولات المتاحة. بقي إعداد الخادم محفوظًا؛ حاول استئناف الإعداد لاحقًا.'
          : errBody?.error || `bootstrap_${res.status}`;
        throw Object.assign(new Error(msg), { status: res.status, code });
      }
    } else {
      bootstrapPayload = await res.json();
      draft = saveWizardDraft({ ...draft, bootstrapped: true });
    }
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
    /** false: Cloudflare رفض موعد المهام المجدولة؛ الخادم يعمل بلاها. */
    scheduled: draft.scheduled !== false,
  };
}

const RECOVERY_ERRORS = {
  not_your_server: 'هذا الخادم ليس في حساب Cloudflare المرتبط بهذا الرمز. استعمل رمز الحساب الذي أنشأت به الخادم.',
  server_outdated: 'خادمك بنسخة أقدم من ميزة الاسترجاع. يلزم تحديث الخادم أولًا.',
  not_bootstrapped: 'هذا الخادم بلا مالك مسجّل، فلا ملكية تُسترجع فيه.',
};

/**
 * استرجاع ملكية خادم بمفتاح Cloudflare نفسه الذي أُنشئ به: للمالك الوحيد الذي لا يملك رمزًا، أو أضاع جهازه اعتماده
 * (لا يرجع بطلب، فهو من يوافق على الطلبات). يضع سرًا عشوائيًا جديدًا في الخادم، يثبت به هذا الجهاز لحساب المالك
 * (/v1/server/recover-owner)، ثم يحذف السر في كل الأحوال. الرمز لا يُحفظ.
 */
export async function recoverServerOwnership({ apiToken, server, deviceProof, cfClient, fetchImpl = globalThis.fetch, retryDelay }) {
  if (typeof apiToken !== 'string' || apiToken.trim().length < 16) {
    throw Object.assign(new Error('invalid_api_token'), { code: 'invalid_api_token' });
  }
  const fail = (code) => Object.assign(new Error(RECOVERY_ERRORS[code] ?? code), { code });
  let host = '';
  try { host = new URL(server.url).hostname; } catch { throw fail('not_your_server'); }
  const info = await cfClient.resolveAccount(apiToken, { serverUrl: server.url });
  const suffix = `.${info.subdomain}.workers.dev`;
  const workerSlug = host.endsWith(suffix) ? host.slice(0, -suffix.length) : '';
  if (!workerSlug || workerSlug.includes('.')) throw fail('not_your_server');

  const secret = randomHex(32);
  const target = { accountId: info.accountId, workerSlug, name: 'VANTARA_BOOTSTRAP_SECRET' };
  await cfClient.putWorkerSecret(apiToken, { ...target, value: secret });
  try {
    const proof = await deviceProof({ serverId: server.id, url: server.url });
    const sleep = retryDelay ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
    let res = null;
    let body = null;
    // السر الجديد يصل الخادم بعد ثوانٍ: 403 في البداية انتظار انتشار، لا رفض
    for (let attempt = 0; attempt < 6; attempt += 1) {
      res = await serverFetch(server.url, '/v1/server/recover-owner', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-vantara-bootstrap-secret': secret },
        body: JSON.stringify({ deviceId: proof.deviceId, deviceCredential: proof.deviceCredential }),
      }, fetchImpl);
      body = await res.json().catch(() => null);
      if (res.status !== 403) break;
      if (attempt < 5) await sleep(1500 * (attempt + 1));
    }
    if (res.ok && body?.recovered) {
      saveServer({ id: server.id, url: server.url, name: server.name, membershipStatus: 'ACTIVE', memberToken: body.memberToken ?? null, requestId: null, requestSecret: null });
      return { userId: body.user?.userId ?? null };
    }
    if (body?.error === 'not_bootstrapped') throw fail('not_bootstrapped');
    if (res.status === 404 || res.status === 401 || res.status === 405) throw fail('server_outdated');
    throw fail(body?.error || `recover_${res.status}`);
  } finally {
    await cfClient.deleteWorkerSecret?.(apiToken, target).catch(() => {});
  }
}

const RETURN_ERRORS = {
  no_owner_secret: 'حساب المالك بلا كلمة مرور ولا PIN. ارجع من جهاز آخر داخل الخادم، أو من Cloudflare.',
  return_closed: 'انتهت المحاولات من هنا حفاظًا على خادمك. ارجع من جهاز آخر داخل الخادم، أو من Cloudflare.',
  not_bootstrapped: RECOVERY_ERRORS.not_bootstrapped,
  server_outdated: 'خادمك بنسخة أقدم من الرجوع بالـPIN. ارجع هذه المرة من جهاز آخر أو من Cloudflare.',
};
/** المالك يرجع لخادمه من هذا الجهاز بكلمة مرور حسابه أو PIN (/v1/server/owner-return). المحاولات محدودة عند الخادم. */
export async function returnAsOwner({ secret, server, deviceProof, fetchImpl = globalThis.fetch }) {
  const proof = await deviceProof({ serverId: server.id, url: server.url });
  const res = await serverFetch(server.url, '/v1/server/owner-return', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ deviceId: proof.deviceId, deviceCredential: proof.deviceCredential, secret }),
  }, fetchImpl);
  const body = await res.json().catch(() => null);
  if (res.ok && body?.recovered) {
    saveServer({ id: server.id, url: server.url, name: server.name, membershipStatus: 'ACTIVE', memberToken: body.memberToken ?? null, requestId: null, requestSecret: null });
    return { userId: body.user?.userId ?? null };
  }
  const code = body?.error === 'secret_wrong' || RETURN_ERRORS[body?.error] ? body.error : [401, 404, 405].includes(res.status) ? 'server_outdated' : 'return_failed';
  const text = code === 'secret_wrong' ? `الرمز غير صحيح. بقي ${body.left} من المحاولات.` : RETURN_ERRORS[code] ?? 'تعذّر الوصول إلى الخادم. تأكد من الاتصال وحاول مجددًا.';
  throw Object.assign(new Error(text), { code });
}

/** نافذة «استرجاع ملكية الخادم»: رمز الحساب أولًا، وإلا رمز Cloudflare ثم الاسترجاع، ثم `onRecovered({ userId })` ليدخل التطبيق الحساب. */
export function openOwnerRecovery({ mount = document.body, server, deviceProof, cfClient = createLiveCloudflareClient(), fetchImpl = globalThis.fetch, onRecovered, onClose } = {}) {
  const root = el('div', 'vacct vacct--in');
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  const panel = el('div', 'vacct__panel');
  const head = el('div', 'vacct__head');
  const close = el('button', 'vacct__close', '✕');
  close.type = 'button';
  close.setAttribute('aria-label', 'إغلاق');
  head.append(el('h2', 'vacct__title', `استرجاع ملكية «${server.name}»`), close);
  // رمز الحساب أولًا (قرار المالك، 30 ديسمبر 2026)، وCloudflare لمن نسيه وليس عنده جهاز آخر
  const hint = el('p', 'vacct__hint', 'اكتب كلمة مرور حسابك أو رمز PIN، وترجع لخادمك من هذا الجهاز.');
  const secretField = el('label', 'vacct__field');
  const secretInput = el('input', 'vacct__input');
  secretInput.type = 'password';
  secretInput.autocomplete = 'current-password';
  secretField.append(el('span', 'vacct__label', 'كلمة المرور أو PIN'), secretInput);
  const secretError = el('p', 'vacct__error');
  secretError.setAttribute('role', 'alert');
  const enter = el('button', 'vacct__create', 'ارجع لخادمي');
  enter.type = 'button';
  enter.disabled = true;
  secretInput.oninput = () => { enter.disabled = secretInput.value.length < 4; };
  const forgot = el('button', 'gate__subbtn', 'نسيتهما');
  forgot.type = 'button';
  const byCloudflare = (show) => {
    for (const node of [secretField, secretError, enter, forgot]) node.hidden = show;
    for (const node of [guide, field, effect, errorEl, submit]) node.hidden = !show;
    hint.textContent = show
      ? 'عندك جهاز آخر داخل الخادم بحسابك؟ هذا أسهل: أغلق هذه النافذة، واطلب الانضمام من هنا، واقبل الطلب من ذاك الجهاز.'
      : 'اكتب كلمة مرور حسابك أو رمز PIN، وترجع لخادمك من هذا الجهاز.';
  };
  forgot.onclick = () => byCloudflare(true);
  enter.onclick = async () => {
    enter.disabled = true;
    enter.textContent = 'لحظة…';
    secretError.textContent = '';
    try {
      const out = await returnAsOwner({ secret: secretInput.value, server, deviceProof, fetchImpl });
      secretInput.value = '';
      dismiss();
      await onRecovered?.(out);
    } catch (err) {
      enter.textContent = 'ارجع لخادمي';
      enter.disabled = false;
      secretError.textContent = err?.message || 'تعذّر الرجوع.';
      // لا طريق بالرمز هنا: يُفتح الطريق الآخر والسبب ظاهر
      if (['no_owner_secret', 'return_closed', 'server_outdated'].includes(err?.code)) { byCloudflare(true); errorEl.textContent = err.message; }
    }
  };
  // الرمز لا يُحفظ عندنا ولا يُتذكر: من نسيه ينشئ غيره من الحساب نفسه، وصلاحيتان تكفيان
  const guide = el('div', 'vacct__sec-item');
  const copy = el('div', 'vacct__sec-copy');
  copy.append(
    el('strong', null, 'ما عندك جهاز آخر؟ أثبت ملكيتك من Cloudflare'),
    el('small', null, 'الرمز القديم لا تحتاجه: أنشئ رمزًا جديدًا من حساب Cloudflare الذي أنشأت به الخادم.'),
  );
  const perms = el('div', 'vacct__perm-box');
  const code = el('div', 'vacct__perm-code');
  code.append('1) Account → ', el('b', null, 'Account Settings'), ' → ', el('b', null, 'Read'), el('br'), '2) Account → ', el('b', null, 'Workers Scripts'), ' → ', el('b', null, 'Edit'));
  const steps = el('div', 'vacct__perm-note');
  steps.append(el('bdi', null, 'Create Token'), ' ← ', el('bdi', null, 'Create Custom Token'), '، ثم هاتان الصلاحيتان، ثم ', el('bdi', null, 'Copy'), '.');
  perms.append(steps, code);
  const openToken = el('button', 'vacct__upload-pill', 'فتح صفحة إنشاء الرمز');
  openToken.type = 'button';
  openToken.onclick = () => { try { window.open(CF_TOKEN_URL, '_blank', 'noopener,noreferrer'); } catch { /* */ } };
  guide.append(copy, perms, openToken);
  const effect = el('p', 'vacct__hint', 'لا يُحذف شيء من بياناتك ولا يُحفظ الرمز. تُمسح كلمة مرور حسابك ورمز PIN، فضع غيرهما بعد الدخول.');
  const field = el('label', 'vacct__field');
  const input = el('input', 'vacct__input');
  input.type = 'password';
  input.dir = 'ltr';
  input.autocomplete = 'off';
  input.placeholder = 'Cloudflare API Token';
  field.append(el('span', 'vacct__label', 'رمز Cloudflare API Token'), input);
  const errorEl = el('p', 'vacct__error');
  const submit = el('button', 'vacct__create', 'استرجاع الملكية');
  submit.type = 'button';
  submit.disabled = true;
  input.oninput = () => { submit.disabled = input.value.trim().length < 16; };
  const dismiss = () => root.remove();
  close.onclick = () => { dismiss(); onClose?.(); };
  submit.onclick = async () => {
    submit.disabled = true;
    submit.textContent = 'نسترجع…';
    errorEl.textContent = '';
    try {
      const out = await recoverServerOwnership({ apiToken: input.value.trim(), server, deviceProof, cfClient, fetchImpl });
      input.value = '';
      dismiss();
      await onRecovered?.(out);
    } catch (err) {
      submit.disabled = false;
      submit.textContent = 'إعادة المحاولة';
      errorEl.textContent = err?.message || 'تعذّر الاسترجاع.';
    }
  };
  panel.append(head, hint, secretField, secretError, enter, forgot, guide, field, effect, errorEl, submit);
  byCloudflare(false);
  root.append(panel);
  mount.append(root);
  secretInput.focus?.();
  return { close: dismiss };
}

// ═════════════════════════════════════════════════════════════════════════════
// واجهة معالج إنشاء الخادم خطوة بخطوة (`openCreateServerWizard`)
// ═════════════════════════════════════════════════════════════════════════════

const WIZARD_ERRORS = {
  invalid_api_token: 'رمز Cloudflare غير صالح. انسخه كاملًا ثم حاول مجددًا.',
  bad_username: 'اسم المستخدم غير صالح. ارجع خطوة وعدّله.',
  bad_name: 'اكتب اسمك الظاهر أولًا. ارجع خطوة وأضفه.',
  server_limit_reached: 'خادمك جاهز، لكن هذا الجوال فيه 5 خوادم محفوظة. أزل واحدًا ثم اضغط «استئناف».',
};
/** ما يُعرض للمستخدم: لا رمز داخليًا («bootstrap_503») ولا نص متصفح إنجليزيًا. الإعداد محفوظ في كل الأحوال. */
export function wizardErrorText(err) {
  if (WIZARD_ERRORS[err?.code]) return WIZARD_ERRORS[err.code];
  return /[\u0600-\u06FF]/.test(err?.message ?? '') ? err.message : 'لم يردّ الخادم الجديد بعد. ما أنجزناه محفوظ؛ انتظر دقيقة ثم أكمل من نفس النقطة.';
}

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
      let serverAvatarFile = null;
      let serverAvatarPreviewUrl = null;
      file.onchange = () => {
        const f = file.files?.[0];
        if (!f) return;
        serverAvatarFile = f;
        if (serverAvatarPreviewUrl) URL.revokeObjectURL(serverAvatarPreviewUrl);
        serverAvatarPreviewUrl = URL.createObjectURL(f);
        serverAvatar = serverAvatarPreviewUrl;
        // نحتفظ بالملف في الذاكرة للرفع عبر /v1/media بعد إنشاء الخادم بدل تضخيم localStorage
        root._serverAvatarFile = f;
        render();
      };
      hero.append(faceWrap, file, uploadPill);

      const nameField = el('label', 'vacct__field');
      nameField.append(el('span', 'vacct__label', 'اسم الخادم'));
      const nameInput = el('input', 'vacct__input');
      nameInput.dir = 'auto';
      nameInput.maxLength = 48;
      nameInput.placeholder = 'مثال: مجلس الأصدقاء';
      nameInput.value = serverName;
      nameField.append(nameInput);

      const note = el('p', 'vacct__hint', 'خادمك الشخصي يعمل مجانًا تحت حسابك على Cloudflare ويتسع حتى 10 أعضاء. يمكنك تعديل اسمه وصورته أو ترحيله لخادم جديد لاحقًا.');

      const nextBtn = el('button', 'vacct__create', 'المتابعة لإعداد حساب المالك');
      nextBtn.type = 'button';
      nextBtn.disabled = !serverName.trim();
      nameInput.oninput = () => {
        serverName = nameInput.value;
        if (!serverAvatar) initial.textContent = [...(serverName.trim() || 'خ')][0];
        nextBtn.disabled = !serverName.trim();
      };
      nextBtn.onclick = () => {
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

    // ── الخطوة 2: إرشاد Cloudflare الواضح خطوة بخطوة بأسماء الأزرار الحرفية ──
    if (step === 2) {
      if (existingDraft) {
        const resumeBox = el('div', 'vacct__sec-item');
        const copy = el('div', 'vacct__sec-copy');
        copy.append(
          el('strong', null, `استكمال إعداد خادم «${existingDraft.serverName}»`),
          el('small', null, 'لا يُحفظ رمز Cloudflare على القرص؛ الصق الرمز المؤقت أدناه لاستكمال نفس الخادم دون تكرار قاعدة البيانات.'),
        );
        const discardBtn = el('button', 'vacct__quiet', 'إلغاء المسودة والبدء من جديد');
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

      const s1 = el('div', 'vacct__sec-item');
      const s1Copy = el('div', 'vacct__sec-copy');
      s1Copy.append(
        el('strong', null, '1. حساب Cloudflare المجاني'),
        el('small', null, 'إن لم يكن لديك حساب، سجّل مجانًا بالبريد فقط ثم افتح «Workers & Pages» واضغط «Get Started» لتفعيل نطاقك.'),
      );
      const s1Btn = el('button', 'vacct__upload-pill', 'فتح التسجيل في Cloudflare');
      s1Btn.type = 'button';
      s1Btn.onclick = () => openExternal(CF_SIGNUP_URL);
      s1.append(s1Copy, s1Btn);

      const s2 = el('div', 'vacct__sec-item');
      const s2Copy = el('div', 'vacct__sec-copy');
      s2Copy.append(
        el('strong', null, '2. إنشاء Custom API Token مؤقت'),
        el('small', null, 'افتح صفحة الرموز ← «Create Token» ← من الأسفل «Create Custom Token» (لا تستخدم Global API Key).'),
      );
      const permBox = el('div', 'vacct__perm-box');
      const permTitle = el('strong', null, 'الصلاحيات الثلاث المطلوبة تحت Permissions:');
      const permCode = el('div', 'vacct__perm-code');
      permCode.innerHTML =
        '1) Account → <b>Account Settings</b> → <b>Read</b><br>' +
        '2) Account → <b>D1</b> → <b>Edit</b><br>' +
        '3) Account → <b>Workers Scripts</b> → <b>Edit</b>';
      // كل اسم إنجليزي معزول: بلا عزل ينقلب ترتيب الأزرار الثلاثة داخل السطر العربي
      const permNote = el('div', 'vacct__perm-note');
      permNote.append('ثم اضغط ', el('bdi', null, 'Continue to summary'), ' ← ', el('bdi', null, 'Create Token'), ' ← ', el('bdi', null, 'Copy'), '.');
      permBox.append(permTitle, permCode, permNote);
      const s2Btn = el('button', 'vacct__upload-pill', 'فتح صفحة إنشاء الرمز');
      s2Btn.type = 'button';
      s2Btn.onclick = () => openExternal(CF_TOKEN_URL);
      s2.append(s2Copy, permBox, s2Btn);

      guideList.append(s1, s2);

      const tokField = el('label', 'vacct__field');
      tokField.append(
        el('span', 'vacct__label', '3. رمز Cloudflare API Token (يُمسح من الذاكرة فورًا بعد البناء)'),
      );
      const tokWrap = el('div', 'vacct__pw-field');
      const tokInput = el('input', 'vacct__input');
      tokInput.type = 'password';
      tokInput.dir = 'ltr';
      tokInput.autocomplete = 'off';
      tokInput.spellcheck = false;
      tokInput.placeholder = '\u200Fالصق الرمز المنسوخ…\u200F';
      tokInput.value = apiToken;
      const eyeSvg = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.8 12S6.2 5.8 12 5.8s9.2 6.2 9.2 6.2-3.4 6.2-9.2 6.2S2.8 12 2.8 12Z"/><circle cx="12" cy="12" r="2.7"/></svg>';
      const eyeOffSvg = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.5 3.5l17 17"/><path d="M10.4 6.1A9.8 9.8 0 0 1 12 5.8c5.8 0 9.2 6.2 9.2 6.2a16.4 16.4 0 0 1-3.3 4.1"/><path d="M6.4 8A16.5 16.5 0 0 0 2.8 12s3.4 6.2 9.2 6.2c1.4 0 2.7-.3 3.9-.9"/></svg>';
      const tokEye = el('button', 'vacct__pw-toggle');
      tokEye.type = 'button';
      tokEye.setAttribute('aria-label', 'إظهار أو إخفاء الرمز');
      tokEye.innerHTML = eyeSvg;
      tokEye.onclick = () => {
        const show = tokInput.type === 'password';
        tokInput.type = show ? 'text' : 'password';
        tokEye.innerHTML = show ? eyeOffSvg : eyeSvg;
      };
      tokWrap.append(tokInput, tokEye);
      tokField.append(tokWrap);

      const errEl = el('p', 'vacct__error', lastError);
      const actions = el('div', 'vacct__foot');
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
          const result = await runCloudflareWizard({
            apiToken,
            serverName,
            serverAvatar: null,
            username: ownerSpec?.username || existingDraft?.username,
            displayName: ownerSpec?.displayName || existingDraft?.displayName,
            deviceProof: (target) => getDeviceProof(target),
            cfClient,
            fetchImpl,
            onProgress: (info) => {
              progressInfo = info;
              render();
            },
          });
          apiToken = '';
          running = false;
          dismiss();
          try {
            await onCompleted?.({ ...result, ownerSpec, serverAvatarFile: root._serverAvatarFile ?? null });
          } catch (postErr) {
            console.error('completeServerCreation failed', postErr);
          }
        } catch (err) {
          running = false;
          step = 2;
          lastError = wizardErrorText(err);
          render();
        }
      };

      const backBtn = el('button', 'vacct__btn-ghost', 'رجوع');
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
      const stateIcon = n < currentStep ? 'تم' : n === currentStep ? 'جارٍ…' : 'انتظار';
      const row = el('div', 'vacct__step-row');
      row.append(el('strong', null, lbl), el('span', n <= currentStep ? 'vacct__status vacct__status--ok' : 'vacct__status', stateIcon));
      item.append(row);
      progWrap.append(item);
    });
    panel.append(progWrap, el('p', 'vacct__hint', 'أبقِ التطبيق مفتوحًا حتى تكتمل الخطوات الخمس؛ إن انقطع الاتصال يمكنك الاستئناف من نفس النقطة.'));
  }

  render();
  return { close: dismiss };
}
