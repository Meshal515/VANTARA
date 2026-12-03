#!/usr/bin/env node
/**
 * Proof that a module split moved code without changing it.
 *
 *   node tools/agent/verify-split.mjs <git-ref> <file>...
 *
 * Re-inlines every extracted section (apps/web/test-support/feature-source.js) and compares
 * the result, line by line and in order, with <file> at <git-ref>. Import declarations,
 * relative import() specifiers (rebased on purpose) and order markers are normalized; every
 * other line must be identical. Exit 1 on any difference.
 */
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const require = createRequire(import.meta.url);
const ts = require('typescript');
const { featureSource } = await import(pathToFileURL(path.resolve('apps/web/test-support/feature-source.js')).href);

function normalize(text) {
  const sf = ts.createSourceFile('x.js', text, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  let out = text;
  for (const st of [...sf.statements].reverse()) {
    if (ts.isImportDeclaration(st) || (ts.isExportDeclaration(st) && st.moduleSpecifier)) out = out.slice(0, st.getStart(sf)) + out.slice(st.getEnd());
  }
  return out.replace(/import\(\s*'\.[^']*'\s*\)/g, "import('<relative>')")
    .split('\n').map((l) => l.trim()).filter((l) => l && !/^\/\/ ‹\d+›/.test(l));
}

const [ref, ...files] = process.argv.slice(2);
let failed = 0;
for (const f of files) {
  const before = normalize(execFileSync('git', ['show', `${ref}:${f}`], { encoding: 'utf8' }));
  const after = normalize(featureSource(pathToFileURL(path.resolve(f))));
  let i = 0;
  while (i < before.length && before[i] === after[i]) i++;
  const same = i === before.length && before.length === after.length;
  console.log(`${same ? 'identical' : 'DIFFERENT'}  ${f}  (${before.length} code lines)`);
  if (!same) { failed++; console.log(`  first difference at code line ${i + 1}:\n  - ${before[i]}\n  + ${after[i]}`); }
}
process.exit(failed ? 1 : 0);
