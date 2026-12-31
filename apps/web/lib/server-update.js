/**
 * تحديث الخادم الشخصي من التطبيق (قرار المالك، 5 ديسمبر 2026: كل إصلاح يصل كل الخوادم، بلا «جاري تحديث الخادم»).
 *
 * التحديث لا يوقف الخادم: Cloudflare يبدّل النسخة في لحظة، والأسرار تبقى (keep_bindings). قاعدة البيانات لا يُعاد عليها
 * إلا ما ينقصها من الهجرات، بسجل في الجدول vantara_migrations. الخادم القديم بلا سجل: يُستنتج ما طُبّق من مخططه (ما
 * أنشأته كل هجرة من جداول وأعمدة وفهارس باقٍ فيه)، والهجرات تُطبّق بترتيبها فما طُبّق بادئة متصلة منها.
 */

const MIGRATIONS_TABLE = 'vantara_migrations';
/** سجل أداة Cloudflare نفسها (wrangler): خادم يُنشر من GitHub أيضًا هجراته مسجّلة فيه. */
const WRANGLER_TABLE = 'd1_migrations';

/** خادم أُنشئ أو حُدّث ورفض Cloudflare موعد مهامه: ماذا يعني ذلك لمالكه، وماذا يفعل. */
export const SCHEDULE_REFUSED = 'رفض Cloudflare موعد المهام المجدولة (الحساب المجاني له خمسة مواعيد لكل خوادمه). خادمك يعمل، لكن إتمام حذف حساب بعد مهلته قد يتأخر. احذف موعدًا من خادم لا تستعمله ثم حدّث الخادم من «إدارة الخادم».';

/** يقسم migrations.sql المجمّعة (tools/build-server-bundle.mjs) إلى ملفاتها بترتيبها. */
export function splitBundleMigrations(sql) {
  const parts = String(sql ?? '').split(/^-- === (.+?) ===$/m);
  const files = [];
  for (let i = 1; i < parts.length; i += 2) files.push({ name: parts[i].trim(), sql: parts[i + 1] ?? '' });
  return files;
}

const clean = (sql) => String(sql).replace(/--[^\n]*/g, ' ').replace(/\/\*[\s\S]*?\*\//g, ' ');
const ident = (s) => String(s).replace(/["`[\]]/g, '').trim().toLowerCase();

/** ما تتركه الهجرة في المخطط: جداول وفهارس ومشغلات تنشئها، وأعمدة تضيفها، وما تحذفه أو تعيد تسميته. */
function effectsOf(sql) {
  const text = clean(sql);
  const made = [];
  const gone = [];
  for (const [, kind, name] of text.matchAll(/create\s+(?:unique\s+)?(table|index|trigger|view)\s+(?:if\s+not\s+exists\s+)?([\w"`[\]]+)/gi)) made.push(`${kind.toLowerCase() === 'table' ? 'table' : 'object'}:${ident(name)}`);
  for (const [, table, column] of text.matchAll(/alter\s+table\s+([\w"`[\]]+)\s+add\s+(?:column\s+)?([\w"`[\]]+)/gi)) made.push(`column:${ident(table)}.${ident(column)}`);
  for (const [, kind, name] of text.matchAll(/drop\s+(table|index|trigger|view)\s+(?:if\s+exists\s+)?([\w"`[\]]+)/gi)) gone.push(`${kind.toLowerCase() === 'table' ? 'table' : 'object'}:${ident(name)}`);
  for (const [, table, column] of text.matchAll(/alter\s+table\s+([\w"`[\]]+)\s+drop\s+(?:column\s+)?([\w"`[\]]+)/gi)) gone.push(`column:${ident(table)}.${ident(column)}`);
  for (const [, from] of text.matchAll(/alter\s+table\s+([\w"`[\]]+)\s+rename\s+to\s+/gi)) gone.push(`table:${ident(from)}`);
  return { made, gone };
}

/**
 * كم هجرة من أولها طُبّقت على خادم لا سجل له. `schema`: مجموعة عناصر بصيغة effectsOf (table:x، object:x، column:t.c).
 * دليل كل هجرة = ما أنشأته ولم تحذفه هجرة بعدها. أكبر هجرة دليلها كله موجود = آخر ما طُبّق.
 */
export function appliedPrefix(files, schema) {
  const effects = files.map((f) => effectsOf(f.sql));
  let prefix = 0;
  effects.forEach((e, i) => {
    const later = new Set(effects.slice(i + 1).flatMap((x) => x.gone));
    const evidence = e.made.filter((item) => !later.has(item) && !(item.startsWith('column:') && later.has(`table:${item.slice(7).split('.')[0]}`)));
    if (evidence.length && evidence.every((item) => schema.has(item))) prefix = i + 1;
  });
  return prefix;
}

/** يقرأ مخطط قاعدة D1 بصيغة appliedPrefix. */
async function readSchema(query) {
  const objects = await query(`SELECT type, name FROM sqlite_master WHERE type IN ('table', 'index', 'trigger', 'view')`);
  const schema = new Set();
  const tables = [];
  for (const row of objects) {
    const name = ident(row.name);
    if (row.type === 'table') { schema.add(`table:${name}`); tables.push(row.name); } else schema.add(`object:${name}`);
  }
  for (const table of tables) {
    if (/^(sqlite_|_cf_|d1_)/i.test(table)) continue;
    for (const col of await query(`SELECT name FROM pragma_table_info('${String(table).replace(/'/g, "''")}')`)) schema.add(`column:${ident(table)}.${ident(col.name)}`);
  }
  return schema;
}

const BENIGN = (message, stmt) => {
  const msg = String(message ?? '').toLowerCase();
  return msg.includes('duplicate column') || msg.includes('already exists') || msg.includes('unique constraint')
    || (msg.includes('no such column') && /\bdrop\s+column\b/i.test(stmt));
};

/** يجزّئ ملف SQL إلى جمل: يحترم النصوص والتعليقات وأجسام المشغلات (BEGIN … END). */
export function sqlStatements(sql) {
  const stmts = [];
  let cur = '';
  let inSingle = false;
  let inDouble = false;
  let inLineComment = false;
  let inBlockComment = false;
  let triggerDepth = 0;
  let caseDepth = 0; // CASE … END داخل جسم المشغل: نهايتها ليست نهاية المشغل

  const isWordChar = (c) => Boolean(c) && /[A-Za-z0-9_]/.test(c);
  const keywordAt = (idx, kw) => {
    const end = idx + kw.length;
    if (sql.slice(idx, end).toUpperCase() !== kw) return false;
    if (isWordChar(sql[idx - 1]) || isWordChar(sql[end])) return false;
    return true;
  };

  for (let i = 0; i < sql.length; i++) {
    const ch = sql[i];
    const next = sql[i + 1];
    if (inLineComment) {
      if (ch === '\n') inLineComment = false;
      continue;
    }
    if (inBlockComment) {
      if (ch === '*' && next === '/') { inBlockComment = false; i += 1; }
      continue;
    }
    if (!inSingle && !inDouble && ch === '-' && next === '-') {
      inLineComment = true;
      i += 1;
      continue;
    }
    if (!inSingle && !inDouble && ch === '/' && next === '*') {
      inBlockComment = true;
      i += 1;
      continue;
    }
    if (ch === "'" && !inDouble) {
      if (inSingle && next === "'") { cur += "''"; i += 1; continue; }
      inSingle = !inSingle;
      cur += ch;
      continue;
    }
    if (ch === '"' && !inSingle) {
      inDouble = !inDouble;
      cur += ch;
      continue;
    }
    if (!inSingle && !inDouble) {
      if (keywordAt(i, 'BEGIN') && /\bCREATE\s+(?:TEMP\s+|TEMPORARY\s+)?TRIGGER\b/i.test(cur)) {
        triggerDepth += 1;
      } else if (triggerDepth > 0 && keywordAt(i, 'CASE')) {
        caseDepth += 1;
      } else if (triggerDepth > 0 && keywordAt(i, 'END')) {
        if (caseDepth > 0) caseDepth -= 1;
        else triggerDepth -= 1;
      }
      if (ch === ';' && triggerDepth === 0) {
        const trimmed = cur.trim();
        if (trimmed) stmts.push(trimmed);
        cur = '';
        continue;
      }
    }
    cur += ch;
  }
  const tail = cur.trim();
  if (tail) stmts.push(tail);
  return stmts;
}

/**
 * يطبّق ما ينقص قاعدة الخادم من الهجرات ويسجّله. `query(sql)` ينفّذ جملة ويرجع صفوفها. يرجع أسماء ما طُبّق الآن.
 * هجرة تفشل بخطأ غير حميد توقف التحديث قبل رفع الكود الجديد (الخادم يبقى على نسخته العاملة).
 */
export async function applyMissingMigrations(files, query, { before = null } = {}) {
  await query(`CREATE TABLE IF NOT EXISTS ${MIGRATIONS_TABLE} (name TEXT PRIMARY KEY, applied_at INTEGER NOT NULL)`);
  let done = new Set((await query(`SELECT name FROM ${MIGRATIONS_TABLE}`)).map((r) => r.name));
  // خادم يُنشر من مكانين: كلٌ يقرأ سجل الآخر ويكتب فيه، فلا تُعاد هجرة من أيهما
  const shared = (await query(`SELECT name FROM sqlite_master WHERE type = 'table' AND name = '${WRANGLER_TABLE}'`)).length > 0;
  if (shared) {
    const theirs = (await query(`SELECT name FROM ${WRANGLER_TABLE}`)).map((r) => r.name).filter((name) => files.some((f) => f.name === name));
    await recordMigrations(theirs.filter((name) => !done.has(name)), query);
    for (const name of theirs) done.add(name);
  }
  if (!done.size) {
    const prefix = appliedPrefix(files, await readSchema(query));
    done = new Set(files.slice(0, prefix).map((f) => f.name));
    await recordMigrations([...done], query);
  } else if (files.some((f) => !done.has(f.name))) {
    // سجل توقف قبل ما طُبّق فعلًا (نسخة أقدم انقطعت أثناء كتابته): آخر هجرة تظهر كل جداولها وفهارسها في القاعدة تثبت أن
    // ما قبلها اكتمل، فالهجرات بالترتيب. هي نفسها تُعاد: قد تكون توقفت قبل آخر جملها.
    const seen = new Set((await query(`SELECT type, name FROM sqlite_master WHERE type IN ('table', 'index', 'trigger', 'view')`))
      .map((r) => `${r.type === 'table' ? 'table' : 'object'}:${ident(r.name)}`));
    const missed = files.slice(0, Math.max(0, appliedPrefix(files, seen) - 1)).map((f) => f.name).filter((name) => !done.has(name));
    await recordMigrations(missed, query);
    for (const name of missed) done.add(name);
  }
  const applied = [];
  if (before && files.some((f) => !done.has(f.name))) await before();
  for (const file of files) {
    if (done.has(file.name)) continue;
    for (const stmt of sqlStatements(file.sql)) {
      try { await query(stmt); } catch (err) {
        if (!BENIGN(err?.rawMessage || err?.message, stmt)) {
          throw Object.assign(new Error(`تعذّر تحديث قاعدة بيانات الخادم (${file.name}).`), { code: 'migration_failed', cause: err });
        }
      }
    }
    await recordMigrations([file.name], query);
    if (shared) await query(`INSERT OR IGNORE INTO ${WRANGLER_TABLE} (name) VALUES ('${file.name.replace(/'/g, "''")}')`);
    applied.push(file.name);
  }
  return applied;
}

/**
 * يسجّل هجرات طُبّقت (عند الإنشاء كلها، وعند التحديث ما طُبّق). جملة واحدة: السجل يُكتب كله أو لا يُكتب. كان على دفعات
 * من 40، فانقطاع بينها يترك سجلًا ناقصًا يعيد التحديث التالي هجراته، ومنها تحويلات بيانات.
 */
export async function recordMigrations(names, query) {
  if (!names.length) return;
  const now = Date.now();
  await query(`INSERT OR IGNORE INTO ${MIGRATIONS_TABLE} (name, applied_at) VALUES ${names.map((n) => `('${String(n).replace(/'/g, "''")}', ${now})`).join(', ')}`);
}

/** ‹slug›.‹subdomain›.workers.dev ← رابط الخادم؛ والمعرّف القصير يعطي اسم قاعدته (cloudflare-wizard: vantara-‹id›). */
export function personalServerTarget(url, subdomain) {
  let host = '';
  try { host = new URL(url).hostname; } catch { return null; }
  const suffix = `.${subdomain}.workers.dev`;
  const workerSlug = host.endsWith(suffix) ? host.slice(0, -suffix.length) : '';
  const shortId = workerSlug.match(/^vantara-sync-([a-z0-9]+)$/)?.[1];
  if (!shortId) return null;
  return { workerSlug, d1Name: `vantara-${shortId}` };
}

/**
 * أي خادم VANTARA على حساب صاحبه: اسمه من رابطه، وقاعدته من ربطه نفسه في Cloudflare لا من تخمين اسمها. به يُحدَّث الخادم
 * الذي لم يُنشأ من التطبيق (ينشره GitHub) كغيره: لا خادم مميز.
 */
export function serverTarget(url, subdomain) {
  const own = personalServerTarget(url, subdomain);
  if (own) return own;
  let host = '';
  try { host = new URL(url).hostname; } catch { return null; }
  const suffix = `.${subdomain}.workers.dev`;
  const workerSlug = subdomain && host.endsWith(suffix) ? host.slice(0, -suffix.length) : '';
  return /^[a-z0-9][a-z0-9-]{0,62}$/.test(workerSlug) ? { workerSlug, d1Name: null } : null;
}

/** رابط على workers.dev: صاحبه يحدّثه من التطبيق. خادم على نطاق خاص لا يُعرف حسابه من رابطه. */
export function updatableLink(url) {
  try { return /^[a-z0-9][a-z0-9-]*\.[a-z0-9-]+\.workers\.dev$/.test(new URL(url).hostname); } catch { return false; }
}

/** وصف الحزمة التي يحملها هذا البناء: نسختها، وهجراتها، وإعدادات الخادم الأصلي نفسها. */
export async function bundleManifest(fetchImpl = globalThis.fetch) {
  const res = await fetchImpl('/server-bundle/version.json').catch(() => null);
  if (!res?.ok) return null;
  return res.json().catch(() => null);
}

/** نسخة الحزمة التي يحملها هذا البناء من التطبيق. */
export async function bundledServerVersion(fetchImpl = globalThis.fetch) {
  return (await bundleManifest(fetchImpl))?.version ?? null;
}

/**
 * نسخة الخادم الآن مقابل حزمة هذا التطبيق: current | outdated (نعرف أنها سبقتها) | newer (لا نعرفها: رفعها تطبيق أحدث).
 * خادم قبل ميزة النسخ (null) أقدم دائمًا. حزمة بلا سجل نسخ (بناء قديم): كل اختلاف أقدم، كما كان.
 */
export function bundleRelation(manifest, running) {
  if (running === manifest.version) return 'current';
  if (running == null || !Array.isArray(manifest.previous)) return 'outdated';
  return manifest.previous.includes(running) ? 'outdated' : 'newer';
}

/** إعدادات الخادم (plain_text) كما في الخادم الأصلي، ومعها نسخة الحزمة. */
export function serverVarBindings(manifest) {
  const vars = { ...(manifest?.vars ?? {}), ...(manifest?.version ? { VANTARA_BUNDLE_VERSION: manifest.version } : {}) };
  return Object.entries(vars).map(([name, text]) => ({ type: 'plain_text', name, text: String(text) }));
}

/** النسخة التي يعمل بها الخادم الآن (null لخادم قبل هذه الميزة). */
export async function runningServerVersion(url, fetchImpl = globalThis.fetch) {
  const res = await fetchImpl(`${String(url).replace(/\/+$/, '')}/health`, { cache: 'no-store' }).catch(() => null);
  if (!res?.ok) return undefined;
  const body = await res.json().catch(() => null);
  return body?.bundle ?? null;
}

/**
 * يحدّث خادم المالك إلى الحزمة التي مع التطبيق: الهجرات الناقصة أولًا، ثم الكود (الأسرار باقية)، ثم الجدول، ثم يتأكد
 * أن الخادم يعمل بالنسخة الجديدة. المفتاح يجب أن يكون لحساب Cloudflare الذي عليه الخادم.
 */
export async function updateOwnServer({ apiToken, server, cfClient, fetchImpl = globalThis.fetch, retryDelay }) {
  if (typeof apiToken !== 'string' || apiToken.trim().length < 16) throw Object.assign(new Error('مفتاح Cloudflare غير صالح.'), { code: 'invalid_api_token' });
  const info = await cfClient.resolveAccount(apiToken, { serverUrl: server.url });
  const target = serverTarget(server.url, info.subdomain);
  if (!target) throw Object.assign(new Error('هذا المفتاح ليس لحساب Cloudflare الذي عليه هذا الخادم.'), { code: 'not_your_server' });
  const d1 = target.d1Name ? await cfClient.findD1(apiToken, info.accountId, target.d1Name) : await cfClient.workerDatabase(apiToken, info.accountId, target.workerSlug);
  if (!d1?.id) throw Object.assign(new Error('لم نجد قاعدة بيانات هذا الخادم في حساب Cloudflare.'), { code: 'd1_missing' });
  const [sqlRes, manifest, running] = await Promise.all([fetchImpl('/server-bundle/migrations.sql').catch(() => null), bundleManifest(fetchImpl), runningServerVersion(server.url, fetchImpl)]);
  const version = manifest?.version;
  if (!sqlRes?.ok || !version) throw Object.assign(new Error('حزمة الخادم غير متوفرة في هذا البناء.'), { code: 'bundle_missing' });
  // قبل أي هجرة أو رفع: الرجوع بالكود فوق قاعدة أحدث منه يعطل الخادم
  if (running !== undefined && bundleRelation(manifest, running) === 'newer') throw Object.assign(new Error('خادمك على نسخة أحدث من هذا التطبيق. حدّث التطبيق أولًا.'), { code: 'newer_server' });
  const files = splitBundleMigrations(await sqlRes.text());
  const query = (sql) => cfClient.d1Query(apiToken, info.accountId, d1.id, sql);
  // خادم لم ننشئه: يُتأكد أنه VANTARA قبل أن يُكتب فيه حرف
  if (!target.d1Name) {
    const known = await query("SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('accounts', 'sync_state', 'majlis_messages', 'trusted_devices')");
    if (known.length !== 4) throw Object.assign(new Error('هذا الرابط ليس خادم VANTARA. لم يُغيَّر فيه شيء.'), { code: 'not_vantara' });
  }
  // نقطة رجوع من Cloudflare قبل أي هجرة. خادم أساسي بلا نقطة رجوع لا يُلمس
  let restorePoint = null;
  const before = async () => {
    restorePoint = await cfClient.d1Bookmark?.(apiToken, info.accountId, d1.id).catch(() => null) ?? null;
    if (!restorePoint && !target.d1Name) throw Object.assign(new Error('تعذّر أخذ نقطة رجوع لقاعدة البيانات، فلم يُغيَّر شيء. أعد المحاولة بعد قليل.'), { code: 'no_restore_point' });
  };
  const migrated = await applyMissingMigrations(files, query, { before });
  const updated = await cfClient.updateWorker(apiToken, { accountId: info.accountId, workerSlug: target.workerSlug, d1Id: d1.id, version });
  const sleep = retryDelay ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  for (let attempt = 0; attempt < 8; attempt += 1) {
    if ((await runningServerVersion(server.url, fetchImpl)) === version) return { version, migrated, restorePoint, scheduled: updated?.scheduled !== false };
    await sleep(1500);
  }
  throw Object.assign(new Error('رُفع التحديث ولم يظهر على الخادم بعد. حاول بعد دقيقة.'), { code: 'not_live_yet', version, migrated, restorePoint });
}
