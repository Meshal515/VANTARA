/**
 * VANTARA — معالج إنشاء الخادم الشخصي على Cloudflare Free Tier (UI + Engine).
 *
 * يجمع بين:
 * 1) `runCloudflareWizard` — محرك الإعداد الحتمي القابل للاستئناف (الأسرار في RAM فقط).
 * 2) `openCreateServerWizard` — واجهة المستخدم المتكاملة خطوة بخطوة المتناسقة مع
 *    تصميم إنشاء الحساب الجديد (الاسم والصورة ← إرشاد Cloudflare الواضح ← التقدم والاستئناف ← إنشاء حساب المالك).
 */

import { DUR, EASE, run } from '../v35/motion-system.js';
import { ICON, button, createGlow, el, faceNode, openWindow, revealToggle, windowHead } from './entry-ui.js';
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
    /** القاعدة المربوطة بخادم قائم (DB)، من إعداداته نفسها في Cloudflare. */
    async workerDatabase(token, accountId, workerSlug) {
      const list = await cfFetch(token, `/accounts/${accountId}/workers/scripts/${workerSlug}/settings`, { context: 'workers' });
      const db = (list?.bindings ?? []).find((b) => b.type === 'd1' && b.name === 'DB');
      const id = db?.id ?? db?.database_id ?? null;
      return id ? { id } : null;
    },
    /** نقطة رجوع لقاعدة الخادم الآن (D1 Time Travel). */
    async d1Bookmark(token, accountId, d1Id) {
      const out = await cfFetch(token, `/accounts/${accountId}/d1/database/${d1Id}/time_travel/bookmark`, { context: 'd1' });
      return typeof out?.bookmark === 'string' && out.bookmark.length > 10 ? { bookmark: out.bookmark, at: Date.now() } : null;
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

/**
 * «ارجع لخادمك»: رمز الحساب أولًا (كلمة المرور أو PIN)، ثم Cloudflare لمن نسيهما وليس عنده جهاز آخر. ثم
 * `onRecovered({ userId })` ليدخل التطبيق الحساب.
 */
export function openOwnerRecovery({ mount = document.body, server, deviceProof, cfClient = createLiveCloudflareClient(), fetchImpl = globalThis.fetch, onRecovered, onClose, onAskInstead = null } = {}) {
  let working = false;
  const w = openWindow({ label: `الرجوع إلى ${server.name}`, mount, canClose: () => !working, onClose });
  const { panel } = w;
  const dismiss = () => w.dismiss(true);
  const head = windowHead(`ارجع إلى «${server.name}»`, null, w.close, faceNode(server, { place: true, className: 'vacct__user-av' }));
  // رمز الحساب أولًا (قرار المالك، 30 ديسمبر 2026)، وCloudflare لمن نسيه وليس عنده جهاز آخر
  const hint = el('p', 'vacct__subtitle vacct__lead');
  const secretField = el('label', 'vacct__field');
  const secretWrap = el('div', 'vacct__pw-field');
  const secretInput = el('input', 'vacct__input');
  secretInput.type = 'password';
  secretInput.dir = 'ltr';
  secretInput.autocomplete = 'current-password';
  secretWrap.append(secretInput, revealToggle(secretInput, 'الرمز'));
  secretField.append(el('span', 'vacct__label', 'كلمة المرور أو PIN'), secretWrap);
  const secretError = el('p', 'vacct__error');
  secretError.setAttribute('role', 'alert');
  const enter = button('vacct__create', 'ارجع لخادمي');
  enter.disabled = true;
  secretInput.oninput = () => { enter.disabled = secretInput.value.length < 4; };
  const forgot = button('vacct__text', 'نسيتهما');
  const byCloudflare = (show) => {
    for (const node of [secretField, secretError, enter, forgot]) node.hidden = show;
    for (const node of [guide, field, effect, errorEl, submit]) node.hidden = !show;
    hint.textContent = show
      ? 'هل لك جهاز آخر داخل الخادم بحسابك؟ هذا أسهل: أغلق هذه النافذة، واطلب الانضمام من هنا، واقبل الطلب من ذلك الجهاز.'
      : 'اكتب كلمة مرور حسابك أو رمز PIN، وترجع لخادمك من هذا الجهاز.';
  };
  forgot.onclick = () => byCloudflare(true);
  /** خادم لا يعرف مالكًا: لا رمز هنا ولا في Cloudflare يفتحه. الطريق الوحيد يُفتح بضغطة بدل خطأ يوقف صاحبه. */
  const askInstead = (into, action) => {
    hint.hidden = true;
    into.textContent = 'هذا الخادم لم يُسجَّل له مالك، فلا يُسترجع من هنا. اطلب الانضمام، واقبله من جهازك الداخل.';
    action.disabled = false;
    action.textContent = 'اطلب الانضمام';
    action.onclick = () => { dismiss(); (onAskInstead ?? onClose)?.(); };
  };
  enter.onclick = async () => {
    working = true;
    enter.disabled = true;
    enter.textContent = 'لحظة…';
    secretError.textContent = '';
    try {
      const out = await returnAsOwner({ secret: secretInput.value, server, deviceProof, fetchImpl });
      working = false;
      secretInput.value = '';
      dismiss();
      await onRecovered?.(out);
    } catch (err) {
      working = false;
      enter.textContent = 'ارجع لخادمي';
      enter.disabled = false;
      if (err?.code === 'not_bootstrapped') { forgot.hidden = true; secretField.hidden = true; return askInstead(secretError, enter); }
      secretError.textContent = err?.message || 'تعذّر الرجوع.';
      // لا طريق بالرمز هنا: يُفتح الطريق الآخر والسبب ظاهر
      if (['no_owner_secret', 'return_closed', 'server_outdated'].includes(err?.code)) { byCloudflare(true); errorEl.textContent = err.message; }
    }
  };
  // الرمز لا يُحفظ عندنا ولا يُتذكر: من نسيه ينشئ غيره من الحساب نفسه، وصلاحيتان تكفيان
  const guide = el('div', 'vacct__sec-item');
  const copy = el('div', 'vacct__sec-copy');
  copy.append(
    el('strong', null, 'لا جهاز آخر لك؟ أثبت ملكيتك من Cloudflare'),
    el('small', null, 'الرمز القديم لا تحتاجه: أنشئ رمزًا جديدًا من حساب Cloudflare الذي أنشأت به الخادم.'),
  );
  const perms = el('div', 'vacct__perm-box');
  const code = el('div', 'vacct__perm-code');
  code.append('1) Account → ', el('b', null, 'Account Settings'), ' → ', el('b', null, 'Read'), el('br'), '2) Account → ', el('b', null, 'Workers Scripts'), ' → ', el('b', null, 'Edit'));
  const steps = el('div', 'vacct__perm-note');
  steps.append(el('bdi', null, 'Create Token'), ' ← ', el('bdi', null, 'Create Custom Token'), '، ثم هاتان الصلاحيتان، ثم ', el('bdi', null, 'Copy'), '.');
  perms.append(steps, code);
  const openToken = button('vacct__upload-pill', 'افتح صفحة الرموز', () => { try { window.open(CF_TOKEN_URL, '_blank', 'noopener,noreferrer'); } catch { /* */ } });
  guide.append(copy, perms, openToken);
  const effect = el('p', 'vacct__hint', 'لا يُحذف شيء من بياناتك ولا يُحفظ الرمز. تُمسح كلمة مرور حسابك ورمز PIN، فضع غيرهما بعد الدخول.');
  const field = el('label', 'vacct__field');
  const input = el('input', 'vacct__input');
  input.type = 'password';
  input.dir = 'ltr';
  input.autocomplete = 'off';
  field.append(el('span', 'vacct__label', 'الصق رمز Cloudflare'), input);
  const errorEl = el('p', 'vacct__error');
  errorEl.setAttribute('role', 'alert');
  const submit = button('vacct__create', 'استرجع خادمي');
  submit.disabled = true;
  input.oninput = () => { submit.disabled = input.value.trim().length < 16; };
  submit.onclick = async () => {
    working = true;
    submit.disabled = true;
    submit.textContent = 'نسترجع…';
    errorEl.textContent = '';
    try {
      const out = await recoverServerOwnership({ apiToken: input.value.trim(), server, deviceProof, cfClient, fetchImpl });
      working = false;
      input.value = '';
      dismiss();
      await onRecovered?.(out);
    } catch (err) {
      working = false;
      if (err?.code === 'not_bootstrapped') { for (const node of [guide, field, effect]) node.hidden = true; return askInstead(errorEl, submit); }
      submit.disabled = false;
      submit.textContent = 'حاول من جديد';
      errorEl.textContent = err?.message || 'تعذّر الاسترجاع.';
    }
  };
  panel.append(head, hint, secretField, guide, field, effect, secretError, errorEl, enter, forgot, submit);
  byCloudflare(false);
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
  /** الخطوات الثلاث في Cloudflare، واحدة مفتوحة في كل مرة. من يستأنف عنده الحساب: يبدأ من الرمز. */
  let part = existingDraft ? 2 : 0;
  let serverName = existingDraft?.serverName || '';
  let serverAvatar = existingDraft?.serverAvatar || null;
  let ownerSpec = existingDraft?.username
    ? { username: existingDraft.username, displayName: existingDraft.displayName, password: null, pin: null }
    : null;
  let apiToken = '';
  let running = false;
  let progressInfo = null;
  let lastError = '';
  let avatarFile = null;
  let avatarUrl = null;
  let building = null;

  const w = openWindow({ kind: 'page', label: 'إنشاء خادم شخصي', mount, canClose: () => !running, onClose });
  const { panel } = w;
  const glow = createGlow();

  const openExternal = (url) => { try { window.open(url, '_blank', 'noopener,noreferrer'); } catch { /* نافذة محجوبة: الرابط يُفتح من المتصفح */ } };

  /** الخادم يُرى وهو يُبنى: صورته أو حرفه، ثابت في كل الخطوات. */
  function placeHero(editable) {
    const hero = el('div', `vacct__hero vacct__hero--place${editable ? '' : ' vacct__hero--row vacct__hero--step'}`);
    const wrap = el('div', 'vacct__face-wrap');
    let face = faceNode({ avatarKey: serverAvatar, name: serverName.trim() || 'خ' }, { place: true });
    if (editable) {
      const file = el('input');
      file.type = 'file';
      file.accept = 'image/*';
      file.hidden = true;
      const pick = button('vacct__face vacct__face--place', undefined, () => file.click());
      pick.setAttribute('aria-label', 'اختر صورة للخادم، اختياري');
      pick.append(face);
      const cam = el('span', 'vacct__cam');
      cam.setAttribute('aria-hidden', 'true');
      cam.innerHTML = ICON.camera;
      file.onchange = () => {
        const f = file.files?.[0];
        if (!f) return;
        // الملف يبقى في الذاكرة ويُرفع بعد إنشاء الخادم: localStorage لا يتسع لصورة
        avatarFile = f;
        if (avatarUrl) URL.revokeObjectURL(avatarUrl);
        serverAvatar = avatarUrl = URL.createObjectURL(f);
        render();
      };
      wrap.append(glow.node, pick, cam, file);
    } else wrap.append(glow.node, face);
    const name = el('strong', 'vacct__hero-name', editable ? '' : serverName);
    name.dir = 'auto';
    hero.append(wrap, name);
    if (running) hero.classList.add('vacct__hero--building');
    glow.set(serverAvatar);
    return { hero, rename(next) { if (serverAvatar) return; const fresh = faceNode({ name: next.trim() || 'خ' }, { place: true }); face.replaceWith(fresh); face = fresh; } };
  }

  function render() {
    const badge = step === 1 ? 'الخطوة 1 من 3 · الاسم والصورة' : step === 2 ? 'الخطوة 2 من 3 · اربط Cloudflare' : 'الخطوة 3 من 3 · نبني خادمك';
    const head = windowHead(existingDraft && step === 2 ? 'أكمل إعداد خادمك' : 'أنشئ خادمك', badge, w.close);
    w.close.disabled = running;
    const bar = el('div', 'vacct__progress');
    bar.setAttribute('aria-hidden', 'true');
    for (let s = 1; s <= 3; s += 1) bar.append(el('span', s <= step ? 'on' : ''));
    // وهو يُبنى: وجهه نفسه مع كل تقدم، فلا تختفي صورته وتظهر
    building = running ? building ?? placeHero(false) : null;
    const { hero, rename } = building ?? placeHero(step === 1);
    const main = el('div', 'vacct__main');
    const foot = el('div', 'vacct__foot');
    const errEl = el('p', 'vacct__error', lastError);
    errEl.setAttribute('role', 'alert');
    panel.replaceChildren(head, bar, hero, main);

    // ── 1: اسم الخادم وصورته ──
    if (step === 1) {
      const nameField = el('label', 'vacct__field');
      const nameInput = el('input', 'vacct__input');
      nameInput.dir = 'auto';
      nameInput.maxLength = 48;
      nameInput.placeholder = 'مثال: مجلس الأصدقاء';
      nameInput.value = serverName;
      nameField.append(el('span', 'vacct__label', 'اسم الخادم'), nameInput);
      const nextBtn = button('vacct__create', 'التالي', () => {
        openAddAccount({
          mode: 'bootstrap-owner',
          onCreated: (spec) => {
            ownerSpec = spec;
            step = 2;
            render();
          },
        });
      });
      nextBtn.disabled = !serverName.trim();
      nameInput.oninput = () => {
        serverName = nameInput.value;
        rename(serverName);
        nextBtn.disabled = !serverName.trim();
      };
      foot.append(nextBtn);
      main.append(nameField, el('p', 'vacct__hint', 'مجاني، ويعمل على حسابك أنت في Cloudflare. يتسع لعشرة، وتقدر تغيّر اسمه وصورته متى شئت.'), foot);
      return;
    }

    // ── 2: ثلاث خطوات في موقع Cloudflare، بأسماء أزراره الحرفية ──
    if (step === 2) {
      if (existingDraft) {
        const resume = el('div', 'vacct__sec-item');
        const copy = el('div', 'vacct__sec-copy');
        copy.append(el('strong', null, 'نكمل من حيث توقفت'), el('small', null, 'ما أنجزناه محفوظ. الرمز وحده لا يُحفظ، فالصقه من جديد.'));
        resume.append(copy, button('vacct__quiet', 'ألغِ هذا الخادم وابدأ من جديد', () => {
          clearWizardDraft();
          step = 1;
          part = 0;
          render();
        }));
        main.append(resume);
      }

      const parts = [
        {
          title: 'افتح حسابًا في Cloudflare',
          body: () => {
            const text = el('p', 'vacct__guide-text');
            text.append('سجّل ببريدك، مجانًا. ثم افتح ', el('bdi', null, 'Workers & Pages'), ' واضغط ', el('bdi', null, 'Get started'), '.');
            return [text, button('vacct__upload-pill', 'افتح التسجيل', () => openExternal(CF_SIGNUP_URL))];
          },
          next: 'عندي حساب، التالي',
        },
        {
          title: 'أنشئ رمزًا بثلاث صلاحيات',
          body: () => {
            const text = el('p', 'vacct__guide-text');
            text.append('من صفحة الرموز: ', el('bdi', null, 'Create Token'), ' ثم ', el('bdi', null, 'Create Custom Token'), '. أضف هذه الثلاث تحت ', el('bdi', null, 'Permissions'), ' كما تراها:');
            // صورة ما ستراه في الصفحة: ثلاثة صفوف بثلاث قوائم، بأسمائها
            const table = el('div', 'vacct__perm-table');
            table.dir = 'ltr';
            for (const [what, level] of [['Account Settings', 'Read'], ['D1', 'Edit'], ['Workers Scripts', 'Edit']]) {
              const row = el('div', 'vacct__perm-row');
              row.append(el('span', null, 'Account'), el('span', null, what), el('span', null, level));
              table.append(row);
            }
            // كل اسم إنجليزي معزول: بلا عزل ينقلب ترتيب الأزرار الثلاثة داخل السطر العربي
            const note = el('div', 'vacct__perm-note');
            note.append('ثم اضغط ', el('bdi', null, 'Continue to summary'), ' ← ', el('bdi', null, 'Create Token'), ' ← ', el('bdi', null, 'Copy'), '.');
            return [text, table, note, button('vacct__upload-pill', 'افتح صفحة الرموز', () => openExternal(CF_TOKEN_URL))];
          },
          next: 'نسخت الرمز، التالي',
        },
        { title: 'الصق الرمز هنا', body: () => [tokField] },
      ];

      const tokField = el('label', 'vacct__field');
      const tokWrap = el('div', 'vacct__pw-field');
      const tokInput = el('input', 'vacct__input');
      tokInput.type = 'password';
      tokInput.dir = 'ltr';
      tokInput.autocomplete = 'off';
      tokInput.spellcheck = false;
      tokInput.setAttribute('aria-label', 'رمز Cloudflare');
      tokInput.value = apiToken;
      tokWrap.append(tokInput, revealToggle(tokInput, 'الرمز'));
      tokField.append(tokWrap, el('small', 'vacct__hint', 'يُستعمل لبناء الخادم الآن، ويُمسح من الذاكرة بعده. لا يُحفظ على جهازك.'));

      const list = el('ol', 'vacct__guide');
      const cards = parts.map((p, i) => {
        const li = el('li', 'vacct__guide-step');
        const title = button('vacct__guide-head', undefined, () => { part = i; open(); });
        title.append(el('span', 'vacct__guide-no', String(i + 1)), el('strong', null, p.title));
        const body = el('div', 'vacct__guide-body');
        body.append(...p.body());
        li.append(title, body);
        list.append(li);
        return { li, title, body };
      });

      const startBtn = button('vacct__create', existingDraft ? 'أكمل الإعداد' : 'أنشئ خادمي');
      const nextBtn = button('vacct__create', 'التالي', () => { part += 1; lastError = ''; errEl.textContent = ''; open(true); });
      const backBtn = button('vacct__text', 'رجوع', () => {
        if (part > 0) { part -= 1; open(true); return; }
        step = 1;
        render();
      });

      function open(focus = false) {
        cards.forEach(({ li, title, body }, i) => {
          li.classList.toggle('is-open', i === part);
          li.classList.toggle('is-done', i < part);
          title.setAttribute('aria-expanded', String(i === part));
          title.firstElementChild.innerHTML = i < part ? ICON.check : String(i + 1);
          body.hidden = i !== part;
          if (i === part && focus) run(body, [{ opacity: 0, transform: 'translate3d(0, 10px, 0)' }, { opacity: 1, transform: 'none' }], { duration: DUR.enter, easing: EASE.enter, fill: 'backwards' });
        });
        const last = part === parts.length - 1;
        nextBtn.hidden = last;
        startBtn.hidden = !last;
        nextBtn.textContent = parts[part].next ?? 'التالي';
        backBtn.hidden = Boolean(existingDraft) && part === 0;
        if (last && focus) tokInput.focus?.();
      }

      startBtn.disabled = tokInput.value.trim().length < 16;
      tokInput.oninput = () => {
        apiToken = tokInput.value.trim();
        startBtn.disabled = apiToken.length < 16;
      };

      startBtn.onclick = async () => {
        step = 3;
        running = true;
        lastError = '';
        progressInfo = null;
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
          w.dismiss();
          try {
            await onCompleted?.({ ...result, ownerSpec, serverAvatarFile: avatarFile });
          } catch (postErr) {
            console.error('completeServerCreation failed', postErr);
          }
        } catch (err) {
          running = false;
          step = 2;
          part = 2;
          lastError = wizardErrorText(err);
          render();
        }
      };

      foot.append(errEl, startBtn, nextBtn, backBtn);
      main.append(list, foot);
      open();
      return;
    }

    // ── 3: خط زمني واحد: ما تم، وما يجري الآن، وما بقي ──
    const now = progressInfo?.step ?? 1;
    const line = el('ol', 'vacct__timeline');
    ['نتحقق من حسابك في Cloudflare', 'نجهّز قاعدة البيانات', 'نهيّئ جداول المزامنة', 'نرفع الخادم ونشفّر مفاتيحه', 'نسجّله باسمك وننشئ حسابك'].forEach((label, idx) => {
      const n = idx + 1;
      const li = el('li', n < now ? 'is-done' : n === now ? 'is-now' : '');
      const dot = el('span', 'vacct__timeline-dot');
      if (n < now) dot.innerHTML = ICON.check;
      li.append(dot, el('strong', null, label));
      if (n === now) li.setAttribute('aria-current', 'step');
      line.append(li);
    });
    line.setAttribute('aria-live', 'polite');
    main.append(line, el('p', 'vacct__hint', 'أبقِ التطبيق مفتوحًا. وإن انقطع الاتصال نكمل من النقطة نفسها.'));
  }

  render();
  return { close: w.dismiss };
}
