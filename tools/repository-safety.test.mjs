import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve, relative, sep } from 'node:path';
import test from 'node:test';

/**
 * B4 — تجميد ملكية البيانات.
 *
 * الجدول المتقاعد موجود فيزيائيًا حتى يُسقطه باتش الـmigrations، فلا شيء يمنع
 * كودًا جديدًا من الكتابة فيه وإعادة خلق مالك ثانٍ بهدوء. هذا الحرس يقرأ قائمة
 * المتقاعد من `packages/domain/src/ownership.ts` نفسها — لا نسخة ثانية منها —
 * ويفشل عند أول إشارة SQL إليها.
 */

/**
 * B4 أُغلق فعليًا: الجداول الاجتماعية المتقاعدة أُسقطت من PostgreSQL،
 * لذلك لا يوجد أي ملف مسموح له بقراءتها أو الكتابة فيها بعد الآن.
 */
const RETIRED_TABLE_EXCEPTIONS = Object.freeze({});

function retiredTablesFromMatrix() {
  const source = read('packages/domain/src/ownership.ts');
  const tables = new Set();
  // retired: { POSTGRES: ['a', 'b'] }
  for (const block of source.matchAll(/retired:\s*\{([^}]*)\}/g)) {
    for (const name of block[1].matchAll(/'([a-z0-9_]+)'/g)) tables.add(name[1]);
  }
  return [...tables];
}

/**
 * يسقط التعليقات قبل الفحص.
 *
 * الحرس يفحص الكود لا النثر: تعليق يقول «لا FCM ولا Firebase» هو تمامًا ما
 * نريده مكتوبًا، وكان يُسقط الفحص على نفسه.
 */
function stripComments(source) {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/(^|[^:])\/\/[^\n]*/g, '$1')
    .replace(/^\s*--[^\n]*/gm, ' ')
    .replace(/^\s*<!--[\s\S]*?-->/gm, ' ');
}

function sqlReferences(source, table) {
  // الكتابة والقراءة معًا: قراءة جدول متقاعد مسار حقيقة ثانية أيضًا
  const pattern = new RegExp(
    String.raw`(INSERT\s+INTO|UPDATE|DELETE\s+FROM|FROM|JOIN)\s+${table}\b`,
    'i',
  );
  return pattern.test(source);
}

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function read(path) {
  return readFileSync(resolve(ROOT, path), 'utf8');
}

function trackedFiles() {
  const output = execFileSync('git', ['ls-files'], { cwd: ROOT, encoding: 'utf8' }).trim();
  return output ? output.split('\n') : [];
}

function isForbiddenEnv(path) {
  const base = path.split('/').at(-1) ?? '';
  return base.startsWith('.env') && !base.endsWith('.example');
}

function assertCiGatedProductionWorkflow(path) {
  const workflow = read(path);
  assert.match(workflow, /workflow_run\s*:/m, `${path} must be triggered by completed CI, not directly by a branch push`);
  assert.match(workflow, /workflows:\s*\[['"]VANTARA CI['"]\]/m, `${path} must depend on the VANTARA CI workflow`);
  assert.match(workflow, /types:\s*\[completed\]/m, `${path} must wait for CI completion`);
  assert.match(workflow, /workflow_run\.conclusion\s*==\s*['"]success['"]/m, `${path} must require successful CI`);
  assert.match(workflow, /workflow_run\.head_branch\s*==\s*['"]main['"]/m, `${path} must only deploy a main CI run`);
  assert.match(workflow, /workflow_run\.head_sha/m, `${path} must deploy the exact commit that CI tested`);
  assert.doesNotMatch(workflow, /^\s*push\s*:/m, `${path} must not deploy directly on push`);
  assert.doesNotMatch(workflow, /workflow_dispatch\s*:/m, `${path} must not allow a feature-branch copy to be manually dispatched with production secrets`);
}

function assertCommitHasSuccessfulCi(workflow, commitExpression, label) {
  assert.match(workflow, /gh run list --workflow ['"]VANTARA CI['"]/m, `${label} must inspect VANTARA CI runs before privileged release work`);
  assert.match(workflow, new RegExp(`--commit ['"]?${commitExpression.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}['"]?`), `${label} must verify CI for the exact commit being released`);
  assert.match(workflow, /select\(\.conclusion == ['"]success['"]\)/m, `${label} must require a successful CI conclusion`);
}

test('tracked repository contains no local env files or Python caches', () => {
  const tracked = trackedFiles();
  const forbidden = tracked.filter(
    (path) => isForbiddenEnv(path) || /(^|\/)__pycache__(\/|$)/.test(path) || /\.py[co]$/.test(path),
  );
  assert.deepEqual(forbidden, [], `forbidden tracked files:\n${forbidden.join('\n')}`);
});

test('root ignore rules prevent local env and Python cache files from returning', () => {
  const ignore = read('.gitignore');
  assert.match(ignore, /^\.env$/m, 'root .gitignore must ignore .env');
  assert.match(ignore, /^\.env\.\*$/m, 'root .gitignore must ignore .env.* variants');
  assert.match(ignore, /^!\.env\.example$/m, 'root .gitignore must keep .env.example trackable');
  assert.match(ignore, /^\*\.py\[cod\]$/m, 'root .gitignore must ignore compiled Python files');
  assert.match(ignore, /^\*\*\/__pycache__\/$/m, 'root .gitignore must ignore Python cache directories');
});

test('sync worker production deploy is CI-gated and main-only', () => {
  assertCiGatedProductionWorkflow('.github/workflows/sync-worker.yml');
});

test('sync worker production deploy provisions every runtime authentication secret in the deployed version', () => {
  const workflow = read('.github/workflows/sync-worker.yml');
  const wrangler = read('services/sync-worker/wrangler.toml');
  const aliases = new Map([
    ['VANTARA_SESSION_SECRET', 'session'],
    ['VANTARA_IDENTITY_SECRET', 'identity'],
    ['VANTARA_DEVICE_PEPPER', 'pepper'],
  ]);

  for (const [secret, alias] of aliases) {
    assert.ok(
      workflow.includes('${{ secrets.' + secret + ' }}'),
      `sync-worker deploy must read GitHub secret ${secret}`,
    );
    assert.ok(
      workflow.includes('--arg ' + alias + ' "$' + secret + '"'),
      `the one-version secrets file must source ${secret} from its environment binding`,
    );
    assert.ok(
      workflow.includes(secret + ': $' + alias),
      `the one-version JSON must include the ${secret} key`,
    );
    assert.ok(
      wrangler.includes(secret),
      `wrangler must declare ${secret} as a required binding`,
    );
  }
  assert.match(
    workflow,
    /wrangler@4 deploy --secrets-file/,
    'code and authentication secrets must be uploaded as the same Worker version',
  );
  assert.doesNotMatch(
    workflow,
    /wrangler@4 secret put/,
    'ordinary deploy must not create extra live Worker versions while rotating secrets',
  );
});

test('live D1 verification receives the device pepper required for trusted-device pairing', () => {
  const workflow = read('.github/workflows/sync-worker.yml');
  const start = workflow.indexOf('- name: Verify sync invariants against live D1');
  assert.ok(start >= 0, 'sync-worker workflow must keep the live D1 verification step');
  const block = workflow.slice(start, start + 700);
  assert.match(
    block,
    /VANTARA_DEVICE_PEPPER:\s*\$\{\{\s*secrets\.VANTARA_DEVICE_PEPPER\s*\}\}/,
    'live D1 verifier must receive the same device pepper used by the deployed Worker',
  );
});

test('Cloudflare Pages production deploy is CI-gated and main-only', () => {
  const workflow = read('.github/workflows/cloudflare-pages.yml');
  assertCiGatedProductionWorkflow('.github/workflows/cloudflare-pages.yml');
  assert.match(workflow, /^\s*CF_PRODUCTION_BRANCH:\s*main\s*$/m, 'Pages production branch must be explicit');
  assert.match(workflow, /--branch="\$CF_PRODUCTION_BRANCH"/m, 'Pages deploy must always identify the production branch explicitly');
  assert.doesNotMatch(workflow, /GITHUB_REF_NAME[^\n]*CF_PRODUCTION_BRANCH|branch="\$\{GITHUB_REF_NAME\}"/m, 'Pages deploy must not derive its deployment branch from an arbitrary pushed branch');
  assert.match(workflow, /^\s*actions:\s*read\s*$/m, 'Pages release verification needs read access to Actions results');
  assertCommitHasSuccessfulCi(workflow, '$MAIN_SHA', 'Pages release path');
});

test('no code writes or reads a retired table', () => {
  const retired = retiredTablesFromMatrix();
  assert.ok(
    retired.length >= 8,
    `ownership matrix parse failed — expected the retired Postgres tables, got ${JSON.stringify(retired)}`,
  );

  const sources = trackedFiles().filter(
    (path) =>
      /^(apps|services|packages|tools|infra)\//.test(path) &&
      /\.(ts|mts|mjs|js|sql)$/.test(path) &&
      // المصفوفة تسمّيها، والحرس نفسه يذكرها
      path !== 'packages/domain/src/ownership.ts' &&
      path !== 'tools/repository-safety.test.mjs',
  );

  const offenders = [];
  for (const path of sources) {
    const source = read(path);
    for (const table of retired) {
      if (!sqlReferences(source, table)) continue;
      if ((RETIRED_TABLE_EXCEPTIONS[path] ?? []).includes(table)) continue;
      offenders.push(`${path} → ${table}`);
    }
  }

  assert.deepEqual(
    offenders,
    [],
    `retired tables must have no live SQL path:\n${offenders.join('\n')}`,
  );
});

test('the ownership document matches the executable matrix', () => {
  // الوثيقة تتعفّن بهدوء إذا لم يُقارنها شيء بالكود. المصفوفة هي الحقيقة،
  // والوثيقة شرحها — فاختلافهما خطأ، وليس مسألة تحديث لاحق.
  const code = read('packages/domain/src/ownership.ts');
  const inCode = new Map();
  for (const entry of code.matchAll(
    /key:\s*'([a-z0-9_.]+)',\s*\n\s*owner:\s*'([A-Z0-9]+)',\s*\n\s*mirrors:\s*\[([^\]]*)\]/g,
  )) {
    const mirrors = [...entry[3].matchAll(/'([A-Z0-9]+)'/g)].map((m) => m[1]);
    inCode.set(entry[1], { owner: entry[2], mirrors });
  }
  assert.ok(inCode.size >= 15, `matrix parse failed — found ${inCode.size} domains`);

  const doc = read('docs/VANTARA_DATA_OWNERSHIP.md');
  const inDoc = new Map();
  for (const row of doc.matchAll(/^\|\s*`([a-z0-9_.]+)`\s*\|\s*([A-Z0-9]+)\s*\|\s*([^|]*)\|/gm)) {
    const mirrors = row[3].trim() === '—' ? [] : row[3].trim().split(/[,\s]+/).filter(Boolean);
    inDoc.set(row[1], { owner: row[2], mirrors });
  }

  assert.deepEqual(
    [...inDoc.keys()].sort(),
    [...inCode.keys()].sort(),
    'the document and the matrix must list the same data domains',
  );
  for (const [key, spec] of inCode) {
    assert.deepEqual(inDoc.get(key), spec, `ownership of ${key} differs between doc and code`);
  }
});

test('B8 social migration defines recipient state and per-viewer receipts', () => {
  const migrationPath = 'services/sync-worker/migrations/0008_social_receipts_and_recommendation_states.sql';
  assert.ok(
    trackedFiles().includes(migrationPath),
    `${migrationPath} must exist; B2 already owns migration 0007`,
  );
  const migration = read(migrationPath);

  assert.match(migration, /CREATE TABLE IF NOT EXISTS recommendation_recipients/i);
  assert.match(migration, /PRIMARY KEY\s*\(recommendation_id,\s*user_id\)/i);
  assert.match(migration, /state\s+TEXT\s+NOT NULL(?:\s+DEFAULT\s+'PENDING')?\s+CHECK\s*\(state IN \('PENDING', 'ACCEPTED', 'REJECTED'\)\)/i);
  assert.match(migration, /intent\s+TEXT\s+CHECK\s*\(\s*intent IS NULL OR\s*intent IN \('WATCH_NOW', 'WATCH_LATER', 'ADD_TO_LIBRARY'\)\s*\)/i);
  assert.doesNotMatch(
    migration,
    /state\s*=\s*'ACCEPTED'\s+AND\s+intent\s+IS\s+NOT\s+NULL/i,
    'acceptance must be storable before the recipient chooses an intent',
  );
  assert.match(migration, /REFERENCES recommendations\s*\(id\)/i);
  assert.match(migration, /REFERENCES accounts\s*\(user_id\)/i);

  assert.match(migration, /CREATE TABLE IF NOT EXISTS activity_receipts/i);
  assert.match(migration, /PRIMARY KEY\s*\(event_id,\s*user_id\)/i);
  assert.match(migration, /ALTER TABLE activity ADD COLUMN target_user_id TEXT/i);
  assert.match(migration, /ALTER TABLE activity ADD COLUMN link TEXT/i);

  assert.match(migration, /CREATE INDEX IF NOT EXISTS recommendation_recipients_user/i);
  assert.match(migration, /CREATE INDEX IF NOT EXISTS activity_receipts_user/i);
});

test('the client and the domain agree on the notification kinds', () => {
  // الواجهة JS خالص بلا bundler فلا تستورد حزمة المجال، فقائمة الأنواع مكرّرة.
  // التكرار مقبول إن كان مكشوفًا: نوع يُضاف في مكان وينسى في الآخر يعني إشعارًا
  // لا يستطيع المستخدم إطفاؤه، أو مفتاحًا لا يتحكم بشيء.
  const domain = read('packages/domain/src/notifications.ts');
  const block = domain.match(/export const NOTIFICATION_KINDS = \[([^\]]*)\]/);
  assert.ok(block, 'could not find NOTIFICATION_KINDS in the domain');
  const inDomain = [...block[1].matchAll(/'([A-Z_]+)'/g)].map((entry) => entry[1]).sort();
  assert.ok(inDomain.length >= 4, `domain kinds parse failed: ${JSON.stringify(inDomain)}`);

  const client = read('apps/web/lib/notifications.js');
  const labels = client.match(/export const NOTIFICATION_LABELS = \{([^}]*)\}/);
  assert.ok(labels, 'could not find NOTIFICATION_LABELS in the client');
  const inClient = [...labels[1].matchAll(/([A-Z_]+):/g)].map((entry) => entry[1]).sort();

  assert.deepEqual(inClient, inDomain, 'notification kinds differ between the client and the domain');
});

test('nothing reaches for an operating-system push channel', () => {
  // B9 كان: لا إشعار من النظام أبدًا. قرار المالك (16 نوفمبر 2026) عدّله: إشعار الجوال
  // والمتصفح مسموح لكنه محلي فقط — الجهاز يسأل خادم VANTARA ويعرض بنفسه
  // (com.vantara.notify، lib/phone-notify.js). الممنوع باقٍ: أي خدمة دفع خارجية تمرّ بها
  // الإشعارات (Firebase/FCM وOneSignal وWeb Push بـPushManager).
  // الحرس على المستودع لا على الوثيقة: إضافة SDK لاحقًا تُسقط CI لا تمرّ بهدوء.
  const forbidden = /firebase|firebase-messaging|\bFCM\b|onesignal|PushManager|pushManager/i;
  const offenders = trackedFiles()
    .filter(
      (path) =>
        /^(apps|services|packages|android|tools)\//.test(path) &&
        /\.(ts|tsx|mts|mjs|js|json|gradle|xml|kt|java)$/.test(path) &&
        path !== 'tools/repository-safety.test.mjs',
    )
    .filter((path) => forbidden.test(stripComments(read(path))));

  assert.deepEqual(offenders, [], `in-app notifications only:\n${offenders.join('\n')}`);
});

test('every failure scenario has a status and deferred ones say what they need', () => {
  // مصفوفة الفشل تفقد قيمتها إذا احتوت صفًّا بلا حالة أو تأجيلًا بلا سبب:
  // «سنغطيه لاحقًا» ليس تغطية ولا تأجيلًا معلنًا.
  const doc = read('docs/VANTARA_FAILURE_MATRIX.md');
  const rows = [...doc.matchAll(/^\|\s*(\d+)\s*\|([^|]+)\|\s*`(COVERED|DEFERRED)`\s*\|([^|]*)\|/gm)];
  assert.ok(rows.length >= 15, `failure matrix parse failed — found ${rows.length} rows`);

  const malformed = [...doc.matchAll(/^\|\s*(\d+)\s*\|([^|]+)\|\s*([^|`]+)\|/gm)].map(
    (row) => row[1],
  );
  assert.deepEqual(malformed, [], `every scenario needs a COVERED/DEFERRED status: ${malformed}`);

  for (const [, number, , status, evidence] of rows) {
    assert.ok(
      evidence.trim().length > 20,
      `scenario ${number} (${status}) needs real evidence, not a placeholder`,
    );
    if (status === 'DEFERRED') {
      assert.match(
        evidence,
        /يحتاج|ملك|مكتوب/,
        `deferred scenario ${number} must say what it needs or who owns it`,
      );
    }
  }
});

test('the retired-table exception list stays empty after B4 physical retirement', () => {
  assert.deepEqual(
    Object.keys(RETIRED_TABLE_EXCEPTIONS),
    [],
    'a new exception means a retired PostgreSQL social owner came back',
  );
});

test('signed Android release workflow is tag-only, main-only, and CI-verified', () => {
  const workflow = read('.github/workflows/android-release.yml');
  assert.match(workflow, /push:\s*\n\s+tags:\s*\n\s+- ['"]v\*['"]/m, 'Android release must be tag-triggered');
  assert.doesNotMatch(workflow, /workflow_dispatch\s*:/m, 'signed release must not be manually dispatchable from a feature branch');
  assert.match(workflow, /git merge-base --is-ancestor "\$GITHUB_SHA" origin\/main/m, 'release must prove its tagged commit belongs to main before reading signing secrets');
  assert.match(workflow, /^\s*actions:\s*read\s*$/m, 'Android release verification needs read access to Actions results');
  assertCommitHasSuccessfulCi(workflow, '$GITHUB_SHA', 'Android release path');
});

test('stable Android main APK workflow is CI-gated and release-signed', () => {
  const workflow = read('.github/workflows/android-stable.yml');
  assertCiGatedProductionWorkflow('.github/workflows/android-stable.yml');
  assert.match(workflow, /ANDROID_KEYSTORE_BASE64:\s*\$\{\{ secrets\.ANDROID_KEYSTORE_BASE64 \}\}/m);
  assert.match(workflow, /ANDROID_KEYSTORE_PASSWORD:\s*\$\{\{ secrets\.ANDROID_KEYSTORE_PASSWORD \}\}/m);
  assert.match(workflow, /:app:assembleRelease|assembleRelease/m, 'stable main APK must be a release build');
  assert.match(workflow, /apksigner.*verify|apksigner" verify/m, 'stable main APK must verify the produced signature');
  assert.match(workflow, /actions\/upload-artifact@v4/m, 'stable main APK must be downloadable as an artifact');
});

test('Android recovery id is sourced from Settings.Secure.ANDROID_ID in the registered native bridge', () => {
  const plugin = read('android/app/src/main/kotlin/com/vantara/plugins/SystemUiPlugin.kt');
  assert.match(plugin, /Settings\.Secure\.ANDROID_ID/);
  assert.match(plugin, /fun\s+deviceId\s*\(/);
  assert.match(plugin, /ret\.put\(["']identifier["']/);
});

test('every module the app imports at boot is precached by the service worker', () => {
  // وحدة يستوردها `app.js` ثابتًا وليست في `SHELL` تعني أن أول إقلاع بعد
  // تحديث يذهب للشبكة ليجلبها، وأن الإقلاع دون اتصال قد يفشل كليًا — وهذا
  // بالضبط ما وجدته مراجعة B13: أربع وحدات ناقصة.
  const worker = read('apps/web/sw.js');
  const shell = new Set([...worker.matchAll(/^\s*'(\/[^']+)',$/gm)].map((match) => match[1]));

  const roots = ['apps/web/app.js', 'apps/web/v35/reader.js', 'apps/web/screens/accounts.js'];
  const missing = [];

  // كل شجرة الاستيراد الثابت لا المستوى الأول وحده (#323 U-01/U-11): shell.js يستورد source-home.js
  // ولم يكن في القائمة، فلا يقلع التطبيق بلا شبكة والحارس أخضر لأنه لا يرى إلا استيرادات الجذور.
  const seen = new Set();
  const visit = (file) => {
    if (seen.has(file)) return;
    seen.add(file);
    const source = read(file);
    const dir = file.slice(0, file.lastIndexOf('/'));
    // المسار كما يراه المتصفح: `apps/web` هو جذر الموقع لا جزء من العنوان
    const webDir = dir === 'apps/web' ? '' : `${dir.slice('apps/web/'.length)}/`;
    for (const match of source.matchAll(/^\s*(?:import|export)\b[^'"]*?\bfrom\s*['"](\.[^'"]+)['"]|^\s*import\s*['"](\.[^'"]+)['"]/gm)) {
      const specifier = match[1] ?? match[2];
      const resolved = new URL(specifier, `https://x/${webDir}`).pathname;
      if (!shell.has(resolved)) missing.push(`${file} → ${resolved}`);
      visit(`apps/web${resolved}`);
    }
    // و`import()` الكسول (توصية U-11 الثانية): ميزة تُحمَّل عند الطلب يكفيها كاش وقت التشغيل
    // (isShellRequest)، لكن مسارًا خارجه (مثل /v35/) لا يُحفظ أبدًا فيسقط دون اتصال؛ وشجرتها تُتبع كذلك.
    for (const match of source.matchAll(/\bimport\(\s*['"](\.[^'"]+)['"]\s*\)/g)) {
      const resolved = new URL(match[1], `https://x/${webDir}`).pathname;
      if (!shell.has(resolved) && !runtimeCached(resolved)) missing.push(`${file} → import(${resolved})`);
      lazy(`apps/web${resolved}`);
    }
  };
  // ما يحفظه العامل وقت التشغيل: نفس بادئات isShellRequest في sw.js (تُقرأ منه لا تُنسخ)
  const prefixes = [...(worker.match(/const isShellRequest = [\s\S]*?;\n/)?.[0] ?? '').matchAll(/startsWith\('([^']+)'\)/g)].map((m) => m[1]);
  assert.ok(prefixes.includes('/lib/'), 'isShellRequest prefixes must be readable from sw.js');
  const runtimeCached = (path) => prefixes.some((prefix) => path.startsWith(prefix));
  // شجرة الوحدة الكسولة: استيراداتها الثابتة تُحمَّل معها فتخضع لقاعدتها هي لا لقاعدة الإقلاع
  const lazySeen = new Set();
  const lazy = (file) => {
    if (seen.has(file) || lazySeen.has(file)) return;
    lazySeen.add(file);
    const source = read(file);
    const dir = file.slice(0, file.lastIndexOf('/'));
    const webDir = dir === 'apps/web' ? '' : `${dir.slice('apps/web/'.length)}/`;
    for (const match of source.matchAll(/^\s*(?:import|export)\b[^'"]*?\bfrom\s*['"](\.[^'"]+)['"]|^\s*import\s*['"](\.[^'"]+)['"]|\bimport\(\s*['"](\.[^'"]+)['"]\s*\)/gm)) {
      const resolved = new URL(match[1] ?? match[2] ?? match[3], `https://x/${webDir}`).pathname;
      if (!shell.has(resolved) && !runtimeCached(resolved)) missing.push(`${file} → ${resolved} (lazy)`);
      lazy(`apps/web${resolved}`);
    }
  };
  for (const root of roots) visit(root);

  assert.deepEqual(missing, [], `modules imported but not precached:\n${missing.join('\n')}`);
});

test('the service worker cache name changes whenever the shell changes', () => {
  // أغلى عطل في هذا المشروع لم يكن في الكود بل في وصوله: القشرة تُخدم من
  // الكاش قبل الشبكة، واسم الكاش كان رقمًا يُرفع باليد. نُسي مرة، فبقي APK
  // جديد يعرض جافاسكربت النسخة السابقة — كودٌ صحيح داخل الحزمة لا يصل
  // الشاشة، وعطلٌ «لم يُصلَح» وهو مُصلَح.
  //
  // فالاسم صار مشتقًّا من بصمة المحتوى، وهذا الحارس يمنع البصمة من التعفّن.
  const worker = read('apps/web/sw.js');
  const shell = [...worker.matchAll(/^\s*'(\/[^']+)',$/gm)].map((match) => match[1]);
  assert.ok(shell.length > 0, 'the shell list must be readable');

  const declared = worker.match(/^const SHELL_DIGEST = '([^']+)';$/m)?.[1];
  assert.ok(declared, 'sw.js must declare SHELL_DIGEST');
  assert.match(
    worker,
    /^const VERSION = `vantara-shell-\$\{SHELL_DIGEST\.slice\(0, 16\)\}`;$/m,
    'the cache name must be derived from SHELL_DIGEST, never written by hand',
  );

  const hash = createHash('sha256');
  for (const path of shell) {
    // `/` هو المستند نفسه؛ وبقية المسارات كما يراها المتصفح من جذر `apps/web`
    hash.update(path);
    hash.update(readFileSync(resolve(ROOT, 'apps/web', path === '/' ? 'index.html' : path.slice(1))));
  }
  const actual = hash.digest('hex');

  assert.equal(
    declared,
    actual,
    `a shell file changed but the service worker would keep serving the old one.\n` +
      `Set SHELL_DIGEST in apps/web/sw.js to:\n\n  ${actual}\n`,
  );
});

test('the sync contract declares every op the worker actually handles', () => {
  // العقد في `packages/domain` هو ما يبني عليه العميل والخادم معًا. وقد
  // انحرف بهدوء: الـWorker كان يعالج اثنتين وعشرين عملية والعقد يعلن أربع
  // عشرة. والعميل جافاسكربت بلا فحص أنواع، فلم يسقط بناءٌ ولم يُرَ شيء —
  // بينما `recommendation.respond` و`activity.add` و`progress.confirm`
  // تعبر الجسر يوميًّا خارج العقد.
  const worker = read('services/sync-worker/src/index.ts');
  const handled = new Set([...worker.matchAll(/^\s*case '([a-zA-Z]+\.[a-zA-Z]+)':/gm)].map((m) => m[1]));
  // `profile.patch` و`settings.patch` تُطبَّقان قبل الـswitch عبر دمج حقول
  for (const match of worker.matchAll(/FIELD_MERGE_KINDS = new Set\(\[([^\]]+)\]/g)) {
    for (const kind of match[1].matchAll(/'([a-zA-Z]+\.[a-zA-Z]+)'/g)) handled.add(kind[1]);
  }
  assert.ok(handled.size > 10, 'could not read the worker op kinds');

  const contract = read('packages/domain/src/sync.ts');
  const union = contract.slice(contract.indexOf('export type OpKind'));
  const declared = new Set(
    [...union.slice(0, union.indexOf(';')).matchAll(/'([a-zA-Z]+\.[a-zA-Z]+)'/g)].map((m) => m[1]),
  );

  const undeclared = [...handled].filter((kind) => !declared.has(kind)).sort();
  const unhandled = [...declared].filter((kind) => !handled.has(kind)).sort();

  assert.deepEqual(
    { undeclared, unhandled },
    { undeclared: [], unhandled: [] },
    'packages/domain OpKind and the worker must describe the same set of operations',
  );
});

test('the APK never serves its shell from a cache an update cannot clear', () => {
  // أصول الـAPK ملفاتٌ على قرص الجهاز يخدمها خادم Capacitor المحلي: قراءتها
  // فورية وهي دائمًا التي شُحنت. وتخزينها في كاش الـservice worker لا يشتري
  // شيئًا، ويشتري عطلًا: الكاش لا يُمسح بتحديث التطبيق، فتبقى حزمةٌ جديدة
  // تعرض جافاسكربت السابقة إلى أن تُمسح بيانات التطبيق يدويًّا.
  //
  // وهذا يناقض الغرض من توقيع الإصدارات بمفتاح ثابت: أن تُثبَّت فوق سابقتها.
  const worker = read('apps/web/sw.js');

  assert.match(
    worker,
    /^const BUNDLED = self\.location\.hostname === 'localhost';$/m,
    'sw.js must know when it runs inside the Capacitor bundle',
  );
  assert.match(
    worker,
    /if \(BUNDLED\) return;/,
    'the fetch handler must let bundled assets through untouched',
  );
  assert.match(
    worker,
    /BUNDLED \? names :/,
    'activate must drop every cache inside the APK, including ones an older worker left behind',
  );
});

test('the app shell is served from cache before the network', () => {
  // شبكة أولًا على مستند التنقّل تعني شاشة بيضاء بطول زمن الشبكة عند كل
  // إقلاع بارد. والتحديث لا يضيع: `lib/updater.js` يعرضه صراحةً.
  const worker = read('apps/web/sw.js');
  const navigate = worker.slice(worker.indexOf("request.mode === 'navigate'"));
  const cacheAt = navigate.indexOf('cache.match');
  const fetchAt = navigate.indexOf('fetch(request)');

  assert.ok(cacheAt > 0, 'the navigate handler must consult the cache');
  assert.ok(
    cacheAt < fetchAt,
    'the navigate handler must read the cache before it reaches for the network',
  );
});

test('a build with no endpoint baked still offers a way in', () => {
  // كانت شاشة «عنوان المزامنة غير مضبوط» طريقًا مسدودًا: الإعدادات لا تُفتح
  // إلا من داخل تطبيق لم يُقلع. فأي APK بلا عناوين مخبوزة يصل ميتًا، وكل
  // تغيير لعنوان النفق يفرض إعادة بناء وتثبيت على ثلاثة أجهزة.
  const app = read('apps/web/app.js');
  const start = app.indexOf('if (!syncConfigured())');
  assert.ok(start > 0, 'boot must still handle a missing sync endpoint');

  const branch = app.slice(start, start + 1200);
  assert.match(
    branch,
    /go\(\{\s*name:\s*'settings'\s*\}\)/,
    'the unconfigured screen must lead to settings, not dead-end on a message',
  );
});

test('Android pairing links are wired from Capacitor into the trusted-device client', () => {
  const pkg = JSON.parse(read('package.json'));
  assert.match(
    String(pkg.dependencies?.['@capacitor/app'] ?? ''),
    /^\^?6\./,
    'Capacitor 6 builds must install the matching @capacitor/app native plugin',
  );

  const app = read('apps/web/app.js');
  assert.match(
    app,
    /attachNativeLinkBridge\s*\(/,
    'the web shell must attach the native URL bridge',
  );
  assert.match(
    app,
    /Capacitor\?\.Plugins\?\.App|Capacitor\.Plugins\.App/,
    'the bridge must receive Capacitor\'s native App plugin without a browser bare import',
  );
  assert.match(
    app,
    /await\s+nativeLinksReady\.catch\s*\(/,
    'boot must await native pairing without letting a stale link block startup',
  );
});

test('local worker secrets and local D1 state can never be committed', () => {
  // `wrangler dev` يحتاج `.dev.vars`، وفيه نفس الأسرار الثلاثة التي يمنع
  // نشرها. بلا سطر في `.gitignore` يظهر الملف كملف جديد فيسحبه أي
  // `git add -A` إلى المستودع. وحالة D1 المحلية قاعدة كاملة، ومنها
  // توكنات الأجهزة المقترنة.
  const ignore = read('.gitignore');
  assert.match(ignore, /^\.dev\.vars$/m, '.gitignore must ignore wrangler local secrets');
  assert.match(ignore, /\.wrangler\//, '.gitignore must ignore local D1 state');
});

test('the server never acknowledges a write it did not apply', () => {
  // العميل يعزل ما لا تذكره الاستجابة، لكنه يُفرّغ طابوره من كل ما تُقرّه.
  // فإقرار عملية بلا جملة = ضياع صامت: APK أحدث من الـWorker المنشور يرسل
  // `kind` مجهولًا، فيُقَرّ ولا يُكتب ولا يُعاد أبدًا.
  const worker = read('services/sync-worker/src/index.ts');
  assert.match(
    worker,
    /unapplied\.add\(op\.opId\)/,
    'ops that build no statement must be collected, not acknowledged',
  );
  assert.match(
    worker,
    /applied:\s*ops[\s\S]*acknowledged\.has\(op\.opId\)/,
    'the response must list only ops acknowledged by the atomic commit path',
  );
  assert.match(
    worker,
    /commitAtNextRevision\([\s\S]*commitCandidates\.map\(\(op\)\s*=>\s*op\.opId\)/,
    'known writes must pass through the atomic revision/op-claim commit gate',
  );
  assert.match(
    worker,
    /if\s*\(commitCandidates\.length\s*===\s*0\)\s*break/,
    'an all-unknown batch must not call D1 with an empty write transaction',
  );

  const queue = read('apps/web/lib/sync.js');
  assert.match(
    queue,
    /quarantineOp\(op,\s*422,\s*'not_settled'\)/,
    'the client half of the contract must keep quarantining unsettled ops',
  );
});

test('a capped sync page can never strand rows behind the cursor', () => {
  // السقف يُطبَّق لكل جدول والمؤشر واحد مشترك. حساب المؤشر من أعلى rev في
  // الدفعة يسحبه فوق ما لم يُسلَّم من جدول مقطوع، فتُتخطّى صفوفه للأبد
  // والعميل يسمع «أنت محدَّث» وهو ناقص. أُثبت على D1 حقيقية: ضاعت 100 من 600.
  const worker = read('services/sync-worker/src/index.ts');
  assert.match(
    worker,
    /nextDeltaCursor\(pages,/,
    'the sync handler must derive its cursor from the per-table pages',
  );
  assert.doesNotMatch(
    worker,
    /cursor:\s*truncated\s*\?\s*maxRev/,
    'the cursor must never be the highest rev across all tables',
  );

  const rule = read('packages/domain/src/sync.ts');
  assert.match(
    rule,
    /for \(const page of capped\) if \(page\.maxRev < safe\) safe = page\.maxRev/,
    'the safe cursor is the earliest capped table, not the furthest',
  );

  // صفحة كاملة على rev واحد لا يمكن تجاوزها بـ`rev >`: تقدّمٌ يفقد، وثباتٌ
  // يعلّق العميل في حلقة. الجدول يُستنزف عند ذلك الـrev مرة واحدة.
  assert.match(
    worker,
    /WHERE rev = \?\$\{scope\.sql\} ORDER BY rev/,
    'a page whose rows share one rev must be drained at that rev',
  );
});

test('every growing sync table has the index its delta query needs', () => {
  // `/v1/sync` يشغّل `WHERE rev > ? ORDER BY rev` على كل جدول فروقات. وبلا
  // فهرس على `rev` يجيب المحرّك `SCAN` كاملًا + `TEMP B-TREE` للترتيب، في
  // كل مزامنة لا في الأولى. سقط جدولا B8 من هذا لأن الأقدم كلها أخذت
  // فهرسها؛ هذا الحارس يمنع الباتش القادم من تكرارها.
  const worker = read('services/sync-worker/src/index.ts');
  const block = worker.slice(
    worker.indexOf('const DELTA_TABLES'),
    worker.indexOf('] as const', worker.indexOf('const DELTA_TABLES')),
  );
  const tables = [...block.matchAll(/^\s*\['([a-z_]+)'/gm)].map((match) => match[1]);
  assert.ok(tables.length > 10, 'the delta table list must have been parsed');

  const migrations = readdirSync(resolve(ROOT, 'services/sync-worker/migrations'))
    .filter((name) => name.endsWith('.sql'))
    .map((name) => read(`services/sync-worker/migrations/${name}`))
    .join('\n');

  // `accounts` مستثنى بقصد: ثلاثة صفوف ثابتة بحكم §2، فالفهرس كلفة بلا مقابل
  for (const table of tables.filter((name) => name !== 'accounts')) {
    const indexed = new RegExp(`CREATE INDEX[^;]*ON\\s+${table}\\s*\\([^)]*\\brev\\b`, 'i');
    assert.match(
      migrations,
      indexed,
      `${table} is pulled by every sync and needs an index on rev`,
    );
  }
});

test('a spoiler comment never leaks into a surface with no reveal control', () => {
  // الحرق يدويّ من الكاتب (§27)، والقارئ يكشفه بنفسه. أما الإشعار وسجل
  // النشاط فلا زرّ كشف فيهما، فالحرق يقع هناك بمجرد العرض. وكان الإشعار
  // يحمل نصّ التعليق كاملًا: ردٌّ فيه حرق يصل صاحبه بنصّه.
  const worker = read('services/sync-worker/src/index.ts');
  assert.match(
    worker,
    /body: fanoutBody\(\{ body, spoiler \}\)/,
    'the reply notification must pass the body through the fan-out filter',
  );
  assert.doesNotMatch(
    worker,
    /spoiler_after/,
    'the progress-based spoiler model is gone and must not come back',
  );

  const rule = read('packages/domain/src/spoilers.ts');
  assert.match(
    rule,
    /return comment\.spoiler \? null : comment\.body/,
    'a spoiler body must resolve to nothing for notifications and activity',
  );
  // `'true'` نصٌّ لا علامة: قبولُه يجعل الحرق يُفعَّل بالخطأ أو يُلتفّ عليه
  assert.match(
    rule,
    /value === 1 \|\| value === true/,
    'the spoiler flag must be read strictly, not by truthiness',
  );
});

test('every table the server sends is mirrored by the client', () => {
  // حلقة السحب تتخطّى أي جدول بلا مفتاح (`if (!keyOf) continue`) ثم يعبر
  // المؤشر فوقه: الصفوف لا تتأخر، بل تضيع للأبد. وقد سقطت ثلاثة جداول من
  // خريطة العميل — `works` و`recommendation_recipients` و`activity_receipts` —
  // فكان الخادم يرسلها والعميل يلقيها بلا أثر ولا خطأ.
  const worker = read('services/sync-worker/src/index.ts');
  const deltaBlock = worker.slice(
    worker.indexOf('const DELTA_TABLES'),
    worker.indexOf('] as const', worker.indexOf('const DELTA_TABLES')),
  );
  const sent = [...deltaBlock.matchAll(/^\s*\['([a-z_]+)'/gm)].map((match) => match[1]);

  const client = read('apps/web/lib/sync.js');
  const keysBlock = client.slice(
    client.indexOf('const KEYS'),
    client.indexOf('};', client.indexOf('const KEYS')),
  );
  const mirrored = new Set([...keysBlock.matchAll(/^\s{2}([a-z_]+):/gm)].map((match) => match[1]));

  assert.ok(sent.length > 10, 'the delta table list must have been parsed');
  for (const table of sent) {
    assert.ok(
      mirrored.has(table),
      `the server sends ${table} but the client mirror has no key for it, so its rows are dropped`,
    );
  }
});

test('a sync that stopped at the round cap does not report itself as done', () => {
  // `pending` طابور الكتابة وحده، فكانت الحالة `ok` ورسالتها «مُزامَن» بينما
  // القراءة متأخرة بآلاف الصفوف.
  const client = read('apps/web/lib/sync.js');
  assert.match(client, /backlog = true/, 'an early exit must raise the backlog flag');
  assert.match(
    client,
    /setTimeout\(\(\) => void pull\(\), 0\)/,
    'a capped pull must resume at once instead of waiting for the next cycle',
  );

  const health = read('apps/web/lib/queue.js');
  assert.match(
    health,
    /if \(backlog\) \{[\s\S]*?state: 'syncing'/,
    'health must not say synced while a read backlog is pending',
  );
});

test('the settings screen does not crash before it renders', () => {
  // `screenSettings` كانت تكتب `state.screen` في أول سطر ثم تُعلن
  // `const state = sync.health()` في نفس الجسم. الاسم محجوز للجسم كله من
  // بدايته (TDZ)، فالسطر الأول يرمي `Cannot access 'state' before
  // initialization` — والشاشة لا تُفتح أبدًا.
  //
  // وهذا يقتل الدخول على APK جديد: بلا عنوان مخبوز، الإعدادات هي الطريق
  // الوحيد لضبط الخادمين.
  const app = read('apps/web/app.js');
  const start = app.indexOf('async function screenSettings()');
  assert.ok(start > 0, 'the settings screen must exist');
  const body = app.slice(start, app.indexOf('\n}\n', start));

  assert.doesNotMatch(
    body,
    /^\s*(?:const|let) state\b/m,
    'the settings screen must not shadow the app state object',
  );
  assert.match(
    body,
    /const health = sync\.health\(\)/,
    'sync health must be read into its own name',
  );
});

test('every XML the Android builds depend on actually parses', () => {
  // دامج الـmanifest يسقط على XML غير صالح، والسقوط يأتي من CI بعد دقائق
  // ومع أثرٍ طويل لا يسمّي الملف. وقد حدث فعلًا: تعليقٌ وُضع **بين خصائص**
  // وسم `<application>` — وهذا غير صالح، والتعليق الصحيح يكون فوق الوسم.
  //
  // الفحص هنا محلي وفوري، فلا تُصرف لفّة CI على غلطةٍ يكشفها محلّل XML.
  const targets = [
    ...trackedFiles().filter((path) => path.startsWith('spike/') && path.endsWith('.xml')),
    ...trackedFiles().filter((path) => path.startsWith('android/') && path.endsWith('.xml')),
  ];

  for (const path of targets) {
    const source = read(path);
    // تعليق داخل وسم: `<` ثم اسم ثم خصائص ثم `<!--` قبل أن يُغلق الوسم
    const insideTag = /<[A-Za-z][^>]*?<!--/s;
    assert.doesNotMatch(
      source,
      insideTag,
      `${path} puts an XML comment inside a tag, which the manifest merger rejects`,
    );
  }
});

function isBackwardCompatibleD1Migration(sql) {
  const source = stripComments(sql);
  const statements = source
    .split(';')
    .map((statement) => statement.trim())
    .filter(Boolean);

  for (const statement of statements) {
    // Fail closed. Migration-first is safe only for a small set of operations
    // whose effect cannot make the still-serving old Worker reject writes.
    if (/^CREATE\s+TABLE\b/i.test(statement)) continue;
    if (/^CREATE\s+INDEX\b/i.test(statement)) continue;

    if (/^ALTER\s+TABLE\b[\s\S]*\bADD\s+COLUMN\b/i.test(statement)) {
      // A new column is compatible only when old INSERTs can omit it and when
      // the column itself does not impose a new validation/reference contract.
      if (/\b(?:CHECK|REFERENCES|UNIQUE|PRIMARY\s+KEY|GENERATED)\b/i.test(statement)) {
        return false;
      }
      if (/\bNOT\s+NULL\b/i.test(statement) && !/\bDEFAULT\b/i.test(statement)) {
        return false;
      }
      continue;
    }

    // DROP/RENAME/ALTER existing columns, constraints, triggers, unique indexes,
    // data rewrites, and unknown SQL all require an explicit staged rollout.
    return false;
  }

  return true;
}

test('D1 rollout classifier rejects write-incompatible changes disguised as expansions', () => {
  const unsafe = [
    'ALTER TABLE comments ADD COLUMN required_text TEXT NOT NULL;',
    'ALTER TABLE comments ADD CONSTRAINT comments_body_nonempty CHECK (length(body) > 0);',
    'CREATE UNIQUE INDEX comments_one_body ON comments(body);',
    'ALTER TABLE comments ALTER COLUMN body SET NOT NULL;',
    "ALTER TABLE comments ADD COLUMN mood TEXT CHECK (mood = 'ok') DEFAULT 'bad';",
    "CREATE TRIGGER reject_old_write BEFORE INSERT ON comments BEGIN SELECT RAISE(FAIL, 'blocked'); END;",
  ];
  for (const sql of unsafe) {
    assert.equal(
      isBackwardCompatibleD1Migration(sql),
      false,
      `old Worker writes may fail after this migration is applied first: ${sql}`,
    );
  }

  const safe = [
    'ALTER TABLE comments ADD COLUMN optional_text TEXT;',
    'ALTER TABLE comments ADD COLUMN enabled INTEGER NOT NULL DEFAULT 0;',
    'CREATE INDEX comments_rev_extra ON comments(rev);',
    'CREATE TABLE extra_metadata (id TEXT PRIMARY KEY, note TEXT);',
  ];
  for (const sql of safe) {
    assert.equal(
      isBackwardCompatibleD1Migration(sql),
      true,
      `expand-only rollout should allow: ${sql}`,
    );
  }
});

test('D1 rollout migrations after the adversarial baseline are backward-compatible expansions', () => {
  const dir = resolve(ROOT, 'services/sync-worker/migrations');
  const migrations = readdirSync(dir)
    .filter((name) => /^\d+_.*\.sql$/.test(name))
    .filter((name) => Number(name.slice(0, 4)) >= 12);

  const bad = [];
  for (const name of migrations) {
    const sql = read(`services/sync-worker/migrations/${name}`);
    // 0035 initializes a *new* rollup and maintains it via a trigger that
    // only writes to that new table. The old Worker can still insert/repair
    // translation_pages while the new Worker is rolling out. This exception
    // is limited to the reviewed statements; all other migrations stay gated.
    if (name === '0035_d1_read_paths.sql') {
      const body = stripComments(sql);
      const withoutRollup = body
        .replace(/INSERT INTO translation_creator_totals \(created_by, page_count, first_at\)\s*SELECT created_by, COUNT\(\*\), MIN\(created_at\) FROM translation_pages GROUP BY created_by;/i, '')
        .replace(/CREATE TRIGGER translation_creator_totals_insert AFTER INSERT ON translation_pages\s*BEGIN\s*INSERT INTO translation_creator_totals \(created_by, page_count, first_at\)\s*VALUES \(NEW.created_by, 1, NEW.created_at\)\s*ON CONFLICT \(created_by\) DO UPDATE SET\s*page_count = page_count \+ 1,\s*first_at = MIN\(first_at, excluded.first_at\);\s*END;/i, '');
      if (withoutRollup !== body && isBackwardCompatibleD1Migration(withoutRollup)) continue;
    }
    // 0056 backfills the *new* timeline_visible column, initializes the *new*
    // latest_backup_counts rollup + triggers, and switches collector_policy
    // from hybrid to manga-local. Every statement is backward-compatible with
    // the old Worker during rollout (no dropped/altered existing columns).
    if (name === '0056_d1_zero_read_optimization.sql') {
      const body = stripComments(sql);
      const withoutReviewed = body
        .replace(/UPDATE update_events\s+SET timeline_visible = 1[\s\S]*?;\s*/gi, '')
        .replace(/CREATE TRIGGER IF NOT EXISTS update_events_visible_after_insert[\s\S]*?END;\s*/i, '')
        .replace(/CREATE TRIGGER IF NOT EXISTS update_events_visible_after_update[\s\S]*?END;\s*/i, '')
        .replace(/INSERT OR REPLACE INTO latest_backup_counts[\s\S]*?GROUP BY user_id;\s*/i, '')
        .replace(/CREATE TRIGGER IF NOT EXISTS latest_backup_counts_insert[\s\S]*?END;\s*/i, '')
        .replace(/CREATE TRIGGER IF NOT EXISTS latest_backup_counts_delete[\s\S]*?END;\s*/i, '')
        .replace(/INSERT INTO collector_policy \(id, mode, updated_at\)[\s\S]*?WHERE collector_policy\.mode = 'hybrid';\s*/i, '');
      if (withoutReviewed !== body && isBackwardCompatibleD1Migration(withoutReviewed)) continue;
    }
    // 0062 creates the *new* server_profile table and seeds its single row
    // from majlis_meta with INSERT OR IGNORE. The old Worker never reads or
    // writes server_profile, and majlis_meta is only read, so the rollout is
    // backward-compatible. Exception limited to that one seeding statement.
    if (name === '0062_server_profile.sql') {
      const body = stripComments(sql);
      const withoutSeed = body.replace(
        /INSERT OR IGNORE INTO server_profile \(id, name, avatar_key, updated_by, updated_at\)\s*SELECT 1, name, avatar_key, updated_by, updated_at FROM majlis_meta WHERE id = 'main';\s*/i,
        '',
      );
      if (withoutSeed !== body && isBackwardCompatibleD1Migration(withoutSeed)) continue;
    }
    if (!isBackwardCompatibleD1Migration(sql)) bad.push(name);
  }
  assert.deepEqual(
    bad,
    [],
    'D1 migrations applied before Worker deploy must use expand/contract; destructive steps belong in a later release',
  );
});


test('live D1 verifier cleans durable fixture op claims between runs', () => {
  const verifier = read('services/sync-worker/verify.mjs');
  const start = verifier.indexOf('async function cleanup()');
  const end = verifier.indexOf('function rowsOf', start);
  assert.ok(start >= 0 && end > start, 'verify.mjs must keep an explicit cleanup function');

  const cleanup = verifier.slice(start, end);
  assert.match(
    cleanup,
    /DELETE FROM op_claims WHERE op_id >= '__verify__' AND op_id < '__verify_`'/,
    're-running live verification must not collide with durable op_claims left by the previous run',
  );
});

test('the reader app keeps the engine invariants the spike proved on device', () => {
  // The app once kept an older copy of the spike engine: no per-source repairs and
  // `first()` source selection that could hand MangaDex's English catalogue to an
  // Arabic reader. The spike prototype is retired; the app's own engine keeps these.
  const plugin = read('android/app/src/main/kotlin/com/vantara/plugins/ExtensionEnginePlugin.kt');
  assert.match(plugin, /selectArabicSources\(spec, all\)/);
  assert.doesNotMatch(plugin, /filterIsInstance<CatalogueSource>\(\)\.firstOrNull\(\)/);
  assert.match(plugin, /SourceCompatRepairs\.loadSeries\(/);
  assert.match(plugin, /SourceCompatRepairs\.loadPages\(/);
  assert.doesNotMatch(plugin, /source\.getPageList\(/, 'pages must go through the per-source repairs');
  // Background requests never open verification UI; only explicit coordinator begin can.
  assert.match(plugin, /CloudflareInteractionMode\.batchProbe = true/);
  const cloudflare = read('android/app/src/main/kotlin/eu/kanade/tachiyomi/network/interceptor/CloudflareInterceptor.kt');
  assert.doesNotMatch(cloudflare, /Toast\.makeText|showInteractive|cookieManager\.remove\(/);
  assert.match(cloudflare, /SourceVerificationRequests\.require\(/);
  assert.match(read('android/app/src/main/kotlin/com/vantara/verification/VerificationPlugin.kt'), /fun begin\(call: PluginCall\)/);
  // Explore browses the full catalogue, never a ranking or an all-language feed.
  assert.match(plugin, /fun catalogue\(call: PluginCall\)/);
  assert.match(plugin, /CatalogueFilterPolicy\.catalogueFilters\(source\)/);
  const explore = read('apps/web/screens/sources.js');
  assert.match(explore, /engine\.catalogue\(source\.id, page\)/);
  assert.doesNotMatch(explore, /engine\.popular\(/);
});

test('every former built-in keeps its pinned identity and loads without a bundled copy', () => {
  // فصل Stable بأمر المالك (16 نوفمبر 2026): لا نسخة مضمّنة في أي قناة. الهوية (اسم الحزمة وبصمتها) تبقى مثبّتة في
  // GeneratedSources.kt وFillerSources.kt، فمعرّفات المصادر وحسابات من أضافها لا تتغير. keiyoushi يحذف إصداراته
  // القديمة، فالسلسلة بلا نسخة مضمّنة: المخزن ← الرابط المثبّت ← آخر سليم ← الإصدار الرسمي الموقّع.
  const pinned = (file) => [...read(file).matchAll(/pkg = "([^"]+)",[\s\S]*?sha256 = "([0-9a-f]{64})"/g)].map((m) => ({ pkg: m[1], sha: m[2] }));
  assert.ok(pinned('android/app/src/main/kotlin/dev/vantara/spike/GeneratedSources.kt').length >= 10, 'GeneratedSources.kt must keep the Arabic identities');
  assert.ok(pinned('android/app/src/main/kotlin/com/vantara/plugins/FillerSources.kt').length >= 5, 'FillerSources.kt must keep the English identities');
  const plugin = read('android/app/src/main/kotlin/com/vantara/plugins/ExtensionEnginePlugin.kt');
  assert.match(plugin, /readVerifiedCache\(spec\)[\s\S]*?download\(spec\)/, 'the device vault is read before any download');
});

test('Debug is separated from the bundled manga sources while keeping their recovery chain', () => {
  // فصل المدمجة في Debug بأمر المالك (31 أكتوبر 2026): النسخ داخل بناء Stable وحده (src/release)،
  // وDebug يحمّلها كأي إضافة: مخزن الجهاز ← الرابط المثبّت بالبصمة ← آخر سليم ← Keiyoushi الرسمي بمفتاحه
  const onDisk = (dir) => { try { return readdirSync(resolve(ROOT, dir)).filter((n) => n.endsWith('.apk')); } catch { return []; } };
  assert.equal(onDisk('android/app/src/main/assets/extensions').length, 0, 'the shared source set must not bundle manga extensions');
  assert.equal(onDisk('android/app/src/debug/assets/extensions').length, 0, 'Debug must not bundle manga extensions');
  assert.equal(onDisk('android/app/src/release/assets/extensions').length, 0, 'Stable is separated too (owner, 16 Nov 2026): no bundled manga extensions');
  const plugin = read('android/app/src/main/kotlin/com/vantara/plugins/ExtensionEnginePlugin.kt');
  const chain = plugin.slice(plugin.indexOf('private suspend fun loadPackage'), plugin.indexOf('private fun readBundled'));
  assert.match(chain, /readVerifiedCache\(spec\)[\s\S]*?download\(spec\)[\s\S]*?previousOf[\s\S]*?fromRepository\(base, repoClient\)/,
    'without a bundled copy a built-in still loads from the device vault, its pinned URL, its last good version, then the signed official release');
  assert.match(read('android/app/src/main/kotlin/com/vantara/plugins/BuiltinSourceRefresh.kt'), /require\(meta\.fingerprint == KEIYOUSHI_KEY\)/,
    'the official release is accepted only under the pinned Keiyoushi key');
  // المصادر الظاهرة للحساب تُجهَّز في الخلفية عند الإقلاع (تُنزّل إلى المخزن مرة)، والتحديث اليومي والذاتي باقيان
  // EE1: قبل أول تبليغ من الواجهة لا تحميل مسبق (حساب جديد = صفر)، والاختيار يُقرأ حيًّا في كل نداء
  // المرحلة 2 (صفر مصادر مدمجة): الحزمة المرحّلة أو المحذوفة كإضافة مسارها المدمج مغلق، فلا تُحمَّل مدمجة ولا تعود وحدها
  assert.match(plugin, /fun eager\(pkg: String\) = !builtinClosed\(pkg\) && \(builtinVisibility\.read\(\)\?\.contains\(pkg\) \?: false\)/);
  assert.match(plugin, /if \(builtinClosed\(pkg\)\) error\(NOT_INSTALLED\)/);
  assert.match(plugin, /refreshBuiltinsDaily\(::eager\)/);
  assert.match(plugin, /refreshBuiltin\(call\.getString\("sourceId"\)\)/);
});

test('anime/cinema built-in sources are removed by owner decision (30 Oct 2026)', () => {
  // المالك: لا مصادر أنمي أو سينما مدمجة؛ المستخدم يضيف إضافاته (والتورنت محرك مستقل لا يمسّه هذا)
  const manifest = JSON.parse(read('apps/web/anime/sources.json'));
  assert.deepEqual(manifest.sources, [], 'the anime/cinema manifest ships no built-in sources');
  assert.ok(!existsSync(resolve(ROOT, 'android/app/src/main/assets/anime-extensions')), 'no bundled anime extension APKs');
  const defs = JSON.parse(read('apps/web/pwa/sources/defs.json'));
  const list = Array.isArray(defs) ? defs : defs.sources;
  assert.ok(!list.some((d) => String(d.engine).endsWith('-site')), 'no built-in video site definitions on the web');
});

test('hybrid updates: web bundles only on matching native code, APKs only if official and newer', async () => {
  const { nativeInputs, capacitorVersions } = await import('./native-fingerprint.mjs');
  const { buildManifest, changelogFrom } = await import('./update-manifest.mjs');

  // البصمة تغطي الكود الأصلي كله ولا تلمس الواجهة: تعديل واجهة لا يطلب APK،
  // وتعديل أصلي لا يُطبَّق كواجهة فوق كود لا يعرفه
  const inputs = nativeInputs();
  for (const path of [
    'android/app/src/main/AndroidManifest.xml',
    'android/app/build.gradle',
    'android/app/src/main/kotlin/com/vantara/plugins/ExtensionEnginePlugin.kt',
    'capacitor.config.ts',
  ]) {
    assert.ok(inputs.includes(path), `native fingerprint must cover ${path}`);
  }
  assert.ok(!inputs.some((p) => p.startsWith('apps/') || p.includes('assets/public/')), 'web files must not change the native fingerprint');
  assert.ok(capacitorVersions(read('pnpm-lock.yaml')).length >= 3, 'installed @capacitor versions are part of the fingerprint');

  const plugin = read('android/app/src/main/kotlin/com/vantara/plugins/AppUpdatePlugin.kt');
  assert.match(plugin, /BuildConfig\.VANTARA_NATIVE/, 'the APK must know its own native fingerprint');
  assert.match(plugin, /bundle built for other native code/, 'a web bundle for other native code must be refused');
  assert.match(plugin, /sha256 mismatch/, 'every download must be checksum-verified');
  assert.match(plugin, /canonicalPath\.startsWith\(base\)/, 'web bundles must be unzipped without zip-slip');
  assert.match(plugin, /ApkCheck\.verify/, 'an APK must pass the package/key/version check before the installer opens');
  assert.match(plugin, /PackageInstaller\.SessionParams/, 'APKs install through a PackageInstaller session');
  assert.match(plugin, /USER_ACTION_REQUIRED/, 'never a silent install');
  assert.doesNotMatch(plugin, /FileProvider/, 'the installer reads the session, not a shared file');
  assert.match(read('android/app/build.gradle'), /buildConfigField "String", "VANTARA_NATIVE"/);
  assert.match(read('android/app/src/main/AndroidManifest.xml'), /InstallResultReceiver"\s+android:exported="false"/);
  assert.doesNotMatch(read('android/app/src/main/res/xml/file_paths.xml'), /name="updates"/);
  assert.match(read('android/app/src/main/java/com/vantara/app/MainActivity.java'), /registerPlugin\(AppUpdatePlugin\.class\)/);

  // CI: نفس المفتاح المثبّت في التطبيق، ونفس البصمة في الـAPK وحزمة الواجهة
  const pinned = read('android/app/src/main/kotlin/com/vantara/plugins/update/ApkCheck.kt').match(/STABLE_CERT_SHA256 = "([0-9a-f]{64})"/)?.[1];
  assert.ok(pinned, 'the official signing certificate must be pinned');
  const workflow = read('.github/workflows/android-stable.yml');
  assert.match(workflow, /STABLE_CERT_SHA256 = /, 'the stable build must refuse any other signing key');
  assert.match(workflow, /VANTARA_NATIVE: \$\{\{ steps\.native\.outputs\.fingerprint \}\}/);
  assert.match(workflow, /vantara-bundle\.json/, 'the web bundle carries its version and native fingerprint');
  assert.match(workflow, /node tools\/update-manifest\.mjs/);
  assert.match(workflow, /--latest/, 'the manifest must be reachable at releases/latest');
  assert.ok(workflow.indexOf('node tools/native-fingerprint.mjs') < workflow.indexOf('npx cap sync android'), 'fingerprint the committed files, before cap sync rewrites any');
  assert.match(read('apps/web/lib/updater.js'), /releases\/latest\/download\/vantara-update\.json/);

  assert.deepEqual(
    changelogFrom('Merge pull request #40 from x/y\x1fFaster reader\n\nbody\x1e\nFix typo\x1f\x1e\nMerge branch main\x1f\x1e'),
    ['Faster reader', 'Fix typo'],
  );
  const manifest = buildManifest({
    version: '0.0.9', code: '9', native: 'a'.repeat(24), base: 'https://github.com/Meshal515/VANTARA/releases/download/stable-9',
    apk: 'tools/update-policy.json', web: 'tools/update-policy.json', changelog: ['x'], policy: { minimumSupportedVersionCode: 4 },
  });
  for (const key of ['versionName', 'versionCode', 'native', 'minimumSupportedVersionCode', 'changelog', 'apk', 'web']) {
    assert.ok(key in manifest, `manifest needs ${key}`);
  }
  assert.equal(manifest.nativeApi, 2, '0.0.3 reads nativeApi: anything but 1 sends it to the APK');
  assert.throws(() => buildManifest({ ...manifest, native: 'dev' }), /native fingerprint/);
});


test('optional follow-time accounting can never precede critical rendering', () => {
  const shell = read('apps/web/v35/shell.js');
  const mount = shell.indexOf('deps.mount(root)');
  const collector = shell.indexOf('collectFollowTime(sync)');
  assert.ok(mount >= 0 && collector >= 0, 'shell must keep both mount and follow-time collector');
  assert.ok(
    mount < collector,
    'follow-time is non-critical accounting and must never run before the shell mounts',
  );

  const reader = read('apps/web/v35/reader.js');
  const chapterStart = reader.indexOf('void openChapter(ctx.row)');
  const lifecycle = reader.indexOf('listenFollowForeground((e)');
  assert.ok(chapterStart >= 0 && lifecycle >= 0, 'reader must start the chapter and register optional lifecycle accounting');
  assert.ok(
    chapterStart < lifecycle,
    'the first chapter must start loading before optional native lifecycle accounting',
  );
  assert.doesNotMatch(
    reader,
    /Capacitor\?\.Plugins\?\.FollowTime\?\.addListener/,
    'reader must not call the native FollowTime listener bridge directly',
  );

  const follow = read('apps/web/lib/follow-time.js');
  assert.match(
    follow,
    /export function listenFollowForeground[\s\S]*?try\s*\{[\s\S]*?native\.addListener\('foreground'/,
    'native listener registration must stay behind the shared synchronous error boundary',
  );
});

/**
 * كل استيراد مسمّى في الواجهة يجد تصديره. استيراد ناقص يُسقط وحدة القشرة كلها
 * فيبقى التطبيق على شاشة البداية بلا رسالة.
 */
test('every named import in apps/web resolves to an export', () => {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '../apps/web');
  const walk = (dir) =>
    readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
      e.isDirectory() ? (e.name === 'node_modules' ? [] : walk(resolve(dir, e.name))) : [resolve(dir, e.name)],
    );
  const exportsOf = (file) => {
    const src = readFileSync(file, 'utf8');
    const names = new Set([...src.matchAll(/export\s+(?:async\s+)?(?:function\*?|const|let|class|var)\s+(\w+)/g)].map((m) => m[1]));
    for (const [, list] of src.matchAll(/export\s*\{([^}]*)\}/g)) {
      for (const part of list.split(',')) if (part.trim()) names.add(part.split(' as ').pop().trim());
    }
    if (/export\s+default/.test(src)) names.add('default');
    return names;
  };
  const missing = [];
  for (const file of walk(root).filter((f) => f.endsWith('.js') && !f.includes('.test.'))) {
    for (const [, list, spec] of readFileSync(file, 'utf8').matchAll(/import\s*\{([^}]*)\}\s*from\s*['"](\.[^'"]+)['"]/g)) {
      const target = resolve(dirname(file), spec);
      let available;
      try {
        available = exportsOf(target);
      } catch {
        missing.push(`${file}: ${spec} (file)`);
        continue;
      }
      for (const name of list.split(',').map((n) => n.trim().split(' as ')[0].trim()).filter(Boolean)) {
        if (!available.has(name)) missing.push(`${file}: ${name} from ${spec}`);
      }
    }
  }
  assert.deepEqual(missing, []);
});

// ───────────────────────── PWA: لا تلمس الـAPK ─────────────────────────
//
// نسخة الويب (apps/web/pwa + services/web-fetcher) إضافية فقط. القاعدة:
// الـAPK لا يعرف جالب الويب ولا يحمّل محركات الويب، وكل وحدة pwa/ تمرّ من
// بوابة واحدة جوابها داخل الـAPK «لا». docs/PWA.md يشرح لماذا.

function webFiles(dir = resolve(ROOT, 'apps/web')) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? (['node_modules', 'vendor'].includes(e.name) ? [] : webFiles(resolve(dir, e.name))) : [resolve(dir, e.name)],
  );
}

test('the native app never references the web fetcher or the PWA engines', () => {
  const native = execFileSync('git', ['ls-files', '-z', '--', 'android', 'capacitor.config.ts'], { cwd: ROOT })
    .toString()
    .split('\0')
    .filter((p) => p && !p.startsWith('android/app/src/main/assets/public/') && /\.(kt|java|xml|gradle|kts|ts|json|pro)$/.test(p));
  const offenders = native.filter((p) => /web-fetcher|vantara-fetch|\/pwa\//.test(readFileSync(resolve(ROOT, p), 'utf8')));
  assert.deepEqual(offenders, []);
});

test('PWA modules are reached only through the platform gate', () => {
  // update.js: تحديث الويب، يُستورد خلف supports('webUpdate') فلا يُحمَّل في الـAPK
  const allowed = new Set(['pwa/platform.js', 'pwa/boot.js', 'pwa/update.js']);
  const outside = webFiles().filter((f) => f.endsWith('.js') && !f.includes('.test.') && !f.includes('/apps/web/pwa/'));
  const leaks = [];
  for (const file of outside) {
    for (const [, spec] of readFileSync(file, 'utf8').matchAll(/(?:import|from)\s*\(?\s*['"]([^'"]*pwa\/[^'"]+)['"]/g)) {
      const target = relative(resolve(ROOT, 'apps/web'), resolve(dirname(file), spec)).split(sep).join('/');
      if (!allowed.has(target)) leaks.push(`${relative(resolve(ROOT, 'apps/web'), file).split(sep).join('/')} → ${target}`);
    }
  }
  assert.deepEqual(leaks, [], 'only pwa/platform.js (gate) and pwa/boot.js (inert in the APK) may be imported outside pwa/');
});

test('every web bridge yields to the native plugin first', () => {
  const ext = read('apps/web/lib/extension-engine.js');
  assert.match(ext, /globalThis\.Capacitor\?\.Plugins\?\.ExtensionEngine \?\? webPlugin\('ExtensionEngine'\)/);
  const anime = read('apps/web/lib/anime-engine.js');
  assert.match(anime, /globalThis\.Capacitor\?\.Plugins\?\.AnimeEngine(?: \?\? webPlugin\('AnimeEngine'\))?/);
  const platform = read('apps/web/pwa/platform.js');
  assert.match(platform, /export function webPlugin\(name, g = globalThis\) \{\n  if \(isNative\(g\)\) return null;/, 'webPlugin must return null inside the native app');
  assert.match(read('apps/web/pwa/boot.js'), /if \(isNative\(g\) \|\| g\.VantaraWeb\) return/, 'boot must do nothing inside the native app');
});

test('every PWA module is precached by the service worker', () => {
  const worker = read('apps/web/sw.js');
  const shell = new Set([...worker.matchAll(/^\s*'(\/[^']+)',$/gm)].map((m) => m[1]));
  const missing = webFiles(resolve(ROOT, 'apps/web/pwa'))
    .filter((f) => !f.includes('.test.') && !f.endsWith('/allow.json'))
    .map((f) => `/${relative(resolve(ROOT, 'apps/web'), f).split(sep).join('/')}`)
    .filter((p) => !shell.has(p));
  assert.deepEqual(missing, [], 'a PWA module missing from SHELL breaks the app offline');
});

test('the web fetcher may reach every host the web sources use, and nothing it does not need', () => {
  const allow = JSON.parse(read('apps/web/pwa/sources/allow.json')).hosts;
  const defs = JSON.parse(read('apps/web/pwa/sources/defs.json')).sources;
  const covered = (host) => allow.some((e) => host === e || host.endsWith(`.${e}`));
  const uncovered = defs.flatMap((d) => [d.domain, ...(d.hosts ?? [])]).filter((h) => !covered(h));
  assert.deepEqual(uncovered, [], 'add these hosts to apps/web/pwa/sources/allow.json');
  for (const host of allow) assert.match(host, /^(?!-)[a-z0-9.-]+\.[a-z]{2,}$/, `bad allowlist entry: ${host}`);
});

test('the web fetcher deploy is CI-gated, main-only and never ships the APK secrets', () => {
  const workflow = read('.github/workflows/web-fetcher.yml');
  assert.match(workflow, /workflows: \['VANTARA CI'\]/);
  assert.match(workflow, /branches: \[main\]/);
  assert.match(workflow, /conclusion == 'success' && github\.event\.workflow_run\.head_branch == 'main'/);
  assert.doesNotMatch(workflow, /VANTARA_DEVICE_PEPPER|VANTARA_SESSION_SECRET|OPENAI|DEEPSEEK/);
});

test('no channel prints the arguments of plugin calls (keys, credentials) to the device log', () => {
  assert.match(read('capacitor.config.ts'), /^\s*loggingBehavior: 'none',$/m);
});

test('لغة تصميم واحدة: لا لون ولا سطح يُكتب بيده خارج tokens.css (أمر المالك، 31 ديسمبر 2026)', async () => {
  const { check, transformCss } = await import('./agent/design-language.mjs');
  const { over, counts, budget } = check();
  assert.deepEqual(over, [], `زاد عن الميزانية: ${over.map((k) => `${k} ${counts[k]} > ${budget[k] ?? 0}`).join('، ')}. شغّل node tools/agent/design-language.mjs --fix`);
  assert.equal(counts.purple, 0, 'لا بنفسجي في الواجهة');
  // كل ملف كما تتركه الأداة: ما يُدمج بعدها يُحوَّل قبل أن يُنشر
  for (const file of ['v35/core.css', 'v35/home-look.css', 'account.css']) { const css = readFileSync(resolve(ROOT, 'apps/web', file), 'utf8'); assert.equal(transformCss(css, file), css, `${file}: فيه قيمة لها رمز`); }
  // والقواعد: السياق يحدد الرمز، والقناع يُترك، والتشغيل الثاني لا يغيّر شيئًا
  const t = (css) => { const once = transformCss(css, 'x.css'); assert.equal(transformCss(once, 'x.css'), once); return once; };
  assert.equal(t('.a { color: #fff; background: #08070c; }'), '.a { color: var(--text-1); background: var(--bg); }');
  assert.equal(t('.a { background: linear-gradient(to top, #000, rgba(8, 7, 12, 0.5), transparent); }'), '.a { background: linear-gradient(to top, var(--bg), rgb(var(--ink) / 0.5), transparent); }');
  assert.equal(t('.a { mask-image: linear-gradient(#000, transparent); }'), '.a { mask-image: linear-gradient(#000, transparent); }');
  assert.equal(t('.a { background: #8f5cff; color: #fff; }'), '.a { background: var(--accent); color: var(--on-accent); }');
  assert.equal(t('.a { background: #fff; color: #000; }'), '.a { background: var(--paint); color: var(--on-paint); }');
  assert.equal(t('.a { border: 3px solid #0b0a0f; box-shadow: 0 18px 40px rgba(0,0,0,.6); }'), '.a { border: 3px solid var(--bg); box-shadow: var(--shadow-3); }');
  // المقاسات: السلّم من tokens.css، والزر كبسولة خارج السينما، والشريط السفلي المعتمد لا يُمس، والحساب المرتبط لا يُغيَّر طرف منه
  assert.equal(t('.a { font-size: 13.5px; font-weight: 750; padding: 10px 14px; border-radius: 13px; line-height: 1.5; }'), '.a { font-size: var(--fs-meta); font-weight: var(--fw-strong); padding: var(--sp-12) var(--sp-12); border-radius: var(--r-md); line-height: var(--lh-body); }');
  assert.equal(t('.v35 .btn { height: 48px; border-radius: 14px; }'), '.v35 .btn { height: 48px; border-radius: var(--r-pill); }');
  assert.equal(t('.v35 .cn-btn { height: 46px; border-radius: 6px; }'), '.v35 .cn-btn { height: 46px; border-radius: var(--r-cinema); }');
  assert.equal(t('.v35 .dock-cap { border-radius: 27px / 36px; padding: 7px; }'), '.v35 .dock-cap { border-radius: 27px / 36px; padding: 7px; }');
  assert.equal(t('.a { width: calc(100% - 13px); font-size: 96px; }'), '.a { width: calc(100% - 13px); font-size: 96px; }');
  assert.equal(t('.v35 .x { --text-1: var(--pf-card-text, #f2f2f2); }'), '.v35 .x { --text-1: var(--pf-card-text, #f2f2f2); }');
});

test('لا بنفسجي في شيء يُشحن: الويب وويندوز وأندرويد والخادم وبكسلات الصور (أمر المالك، 31 ديسمبر 2026)', async () => {
  const { purpleText, purpleImages, isPurpleTone, parseColor } = await import('./agent/design-language.mjs');
  assert.deepEqual(purpleText(), [], 'لون بنفسجي مكتوب. البديل من لغتنا: أبيض أو رمادي، والذهبي للتقييم، والأحمر للخطر، والكهرماني للانتباه');
  assert.deepEqual(purpleImages(), [], 'صورة مشحونة بنفسجية أو لم تُقس');
  // العيار يعرف ما كان، ولا يمس المحايد ولا ألوان المعاني
  for (const c of ['#8f5cff', '#8B3FEF', '#15121c', '#2a2635', '#bba2ff', 'rgba(143, 92, 255, 0.4)', '#a956be']) assert.ok(isPurpleTone(parseColor(c)), c);
  for (const c of ['#f2f2f2', '#121212', '#ff6b70', '#f5c451', '#4cd293', '#f2b75b', '#c1121f']) assert.ok(!isPurpleTone(parseColor(c)), c);
});

test('أيقونة واحدة لكل معنى ومن مصدر واحد: لا رسم رمز خارج v35/icons.js، وكل اسم يُطلب موجود (أمر المالك: «SVG موحدة»)', async () => {
  const { drawnOutside, webFiles } = await import('./agent/design-language.mjs');
  const { GLYPH_NAMES, glyph } = await import('../apps/web/v35/icons.js');
  assert.deepEqual(drawnOutside(), [], 'رمز مرسوم خارج العائلة: ارسمه في docs/brand/icons/unify.py ثم --write');
  const known = new Set(GLYPH_NAMES); const missing = [];
  for (const file of webFiles('.js')) {
    const code = readFileSync(resolve(ROOT, 'apps/web', file), 'utf8'); const own = /function iconButton|const iconButton/.test(code) && file !== 'v35/icons.js'; // زر المشغّل بأسماء أفعاله
    for (const m of code.matchAll(/\b(glyph|appGlyph|glyphNode|iconButton)\(\s*'([\w-]+)'/g)) if (!known.has(m[2]) && !(own && m[1] === 'iconButton')) missing.push(`${file}: ${m[2]}`);
  }
  assert.deepEqual(missing, [], 'اسم رمز غير موجود يُرسم «معلومات»');
  for (const name of known) { const svg = glyph(name, { solid: true }); assert.match(svg, /viewBox="0 0 24 24"/, name); assert.doesNotMatch(svg, /NaN|undefined/, name); }
});
