#!/usr/bin/env node
/**
 * Register new web modules everywhere the repository requires, then refresh the shell digest.
 *
 *   node tools/agent/shell-sync.mjs [--add /v35/new.js@/v35/sibling.js]... [--guard path,path]
 *
 * - apps/web/sw.js: inserts each module into SHELL right after its sibling and
 *   recomputes SHELL_DIGEST with the exact algorithm of tools/repository-safety.test.mjs.
 * - tools/repository-compat/scope-guard.mjs (Debug channels): records added or
 *   modified paths in one FOUNDATION seam list, never widening a prefix.
 */
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';

const ROOT = process.cwd();
const args = process.argv.slice(2);
const adds = [];
const guard = [];
const removedPaths = [];
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--add') { const [p, after] = args[++i].split('@'); adds.push({ path: p, after }); }
  else if (args[i] === '--guard') guard.push(...args[++i].split(',').filter(Boolean));
  else if (args[i] === '--removed') removedPaths.push(...args[++i].split(',').filter(Boolean));
}

const swPath = path.join(ROOT, 'apps/web/sw.js');
let sw = fs.readFileSync(swPath, 'utf8');
for (const { path: p, after } of adds) {
  if (sw.includes(`'${p}',`)) continue;
  const anchor = `  '${after}',\n`;
  if (!sw.includes(anchor)) throw Error(`sibling ${after} is not in SHELL`);
  sw = sw.replace(anchor, `${anchor}  '${p}',\n`);
}
const shell = [...sw.matchAll(/^\s*'(\/[^']+)',$/gm)].map((m) => m[1]);
const hash = createHash('sha256');
for (const p of shell) {
  hash.update(p);
  hash.update(fs.readFileSync(path.join(ROOT, 'apps/web', p === '/' ? 'index.html' : p.slice(1))));
}
const digest = hash.digest('hex');
sw = sw.replace(/^const SHELL_DIGEST = '[^']+';$/m, `const SHELL_DIGEST = '${digest}';`);
fs.writeFileSync(swPath, sw);
console.log(`SHELL: ${shell.length} entries, SHELL_DIGEST ${digest.slice(0, 16)}…`);

const guardPath = path.join(ROOT, 'tools/repository-compat/scope-guard.mjs');
if (removedPaths.length && fs.existsSync(guardPath)) {
  let g = fs.readFileSync(guardPath, 'utf8');
  const head = '// FOUNDATION removals (owner, 3 Dec 2026): proven-dead files; exact paths only.\n';
  const re = /\/\/ FOUNDATION removals[^\n]*\nfor\(const path of (\[[^\]]*\])\) removed\.add\(path\);\n/;
  const existing = re.exec(g);
  const list = new Set(existing ? JSON.parse(existing[1].replace(/'/g, '"')) : []);
  removedPaths.forEach((p) => list.add(p));
  const block = `${head}for(const path of ${JSON.stringify([...list].sort()).replace(/"/g, "'")}) removed.add(path);\n`;
  if (existing) g = g.replace(re, block);
  else {
    const loop = g.indexOf('for(const row of lines)');
    if (loop < 0 || !/\bremoved\b/.test(g)) throw Error('scope-guard has no removed set; register by hand');
    g = g.slice(0, loop) + block + g.slice(loop);
  }
  fs.writeFileSync(guardPath, g);
  console.log(`scope-guard: ${list.size} FOUNDATION removals`);
}
if (guard.length && fs.existsSync(guardPath)) {
  let g = fs.readFileSync(guardPath, 'utf8');
  const start = '// FOUNDATION seams (owner, 3 Dec 2026): mechanical module extraction; exact paths only.\n';
  const re = /\/\/ FOUNDATION seams[^\n]*\nfor\(const path of (\[[^\]]*\])\) seams\.add\(path\);\n/;
  const existing = re.exec(g);
  const list = new Set(existing ? JSON.parse(existing[1].replace(/'/g, '"')) : []);
  guard.forEach((p) => list.add(p));
  const block = `${start}for(const path of ${JSON.stringify([...list].sort()).replace(/"/g, "'")}) seams.add(path);\n`;
  if (existing) g = g.replace(re, block);
  else {
    const loop = g.indexOf('for(const row of lines)');
    if (loop < 0) throw Error('scope-guard layout changed; register paths by hand');
    g = g.slice(0, loop) + block + g.slice(loop);
  }
  fs.writeFileSync(guardPath, g);
  console.log(`scope-guard: ${list.size} FOUNDATION seams`);
}
