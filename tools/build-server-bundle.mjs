#!/usr/bin/env node
/**
 * يجمع حزمة الخادم الشخصي لـ VANTARA (`apps/web/server-bundle/worker.mjs` و`migrations.sql`)
 * حتى يتمكن معالج «إنشاء خادم» داخل التطبيق من نشر خادم كامل على Cloudflare Free بلا CLI.
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const ROOT = path.resolve(import.meta.dirname, '..');
const OUT_DIR = path.join(ROOT, 'apps/web/server-bundle');
const MIGRATIONS_DIR = path.join(ROOT, 'services/sync-worker/migrations');
const ENTRY = path.join(ROOT, 'services/sync-worker/src/secure-index.ts');

fs.mkdirSync(OUT_DIR, { recursive: true });

// 1) تجميع ملفات الهجرة بترتيبها الرسمي
const sqlFiles = fs
  .readdirSync(MIGRATIONS_DIR)
  .filter((f) => f.endsWith('.sql'))
  .sort();

const migrations = sqlFiles
  .map((file) => `-- === ${file} ===\n${fs.readFileSync(path.join(MIGRATIONS_DIR, file), 'utf8').trim()}\n`)
  .join('\n');
fs.writeFileSync(path.join(OUT_DIR, 'migrations.sql'), migrations, 'utf8');

// 2) حزم Worker بصيغة ESM مستقلة عبر esbuild الموجود في pnpm
const pnpmDir = path.join(ROOT, 'node_modules/.pnpm');
const esbuildPkg = fs.readdirSync(pnpmDir).find((d) => d.startsWith('esbuild@'));
if (!esbuildPkg) throw new Error('esbuild package not found under node_modules/.pnpm');
const esbuildBin = path.join(pnpmDir, esbuildPkg, 'node_modules/esbuild/bin/esbuild');

execFileSync(
  esbuildBin,
  [
    ENTRY,
    '--bundle',
    '--format=esm',
    '--platform=neutral',
    '--main-fields=module,main',
    '--target=es2022',
    '--minify',
    `--outfile=${path.join(OUT_DIR, 'worker.mjs')}`,
  ],
  { stdio: 'inherit', cwd: ROOT },
);

const workerSize = fs.statSync(path.join(OUT_DIR, 'worker.mjs')).size;
const sqlSize = fs.statSync(path.join(OUT_DIR, 'migrations.sql')).size;
console.log(`Built server bundle: worker.mjs (${Math.round(workerSize / 1024)} KB), migrations.sql (${Math.round(sqlSize / 1024)} KB, ${sqlFiles.length} files)`);
