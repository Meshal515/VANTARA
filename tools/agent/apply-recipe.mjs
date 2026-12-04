#!/usr/bin/env node
/**
 * Apply a module-extraction recipe to the current checkout.
 *
 *   node tools/agent/apply-recipe.mjs tools/agent/recipes/foundation.json [--dry]
 *
 * Sections are located by banner text (`// ── title ──`), never by line number,
 * so one recipe organizes Stable, Android Debug and Windows Debug from each
 * channel's own code. A step whose banner is missing or whose move is not
 * mechanical on this channel is skipped and reported; nothing is forced.
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { extract, factory } from './module-split.mjs';

const [recipePath, ...flags] = process.argv.slice(2);
const dry = flags.includes('--dry');
const recipe = JSON.parse(fs.readFileSync(recipePath, 'utf8'));
const BANNER = /^\s*\/\/ ─/;
const report = { applied: [], skipped: [] };

function sectionLines(file, fn, start, end) {
  const lines = fs.readFileSync(file, 'utf8').split('\n');
  const fnLine = lines.findIndex((l) => new RegExp(`^export (async )?function ${fn}\\b|^function ${fn}\\b`).test(l));
  if (fnLine < 0) throw Error(`function ${fn} not found`);
  const a = lines.findIndex((l, i) => i > fnLine && BANNER.test(l) && l.includes(start));
  if (a < 0) throw Error(`banner «${start}» not found`);
  let b = lines.findIndex((l, i) => i > a && BANNER.test(l) && (end ? l.includes(end) : true));
  if (b < 0) b = lines.findIndex((l, i) => i > a && l === '}');
  if (b < 0) throw Error('section end not found');
  return [a + 1, b + 1];
}

for (const step of recipe.steps) {
  const label = `${step.op} ${step.file} → ${step.out ?? step.to}`;
  try {
    if (!fs.existsSync(step.file)) throw Error('file missing on this channel');
    const out = step.out ?? step.to;
    if (fs.existsSync(out)) throw Error('target exists (already applied)');
    fs.mkdirSync(path.dirname(out), { recursive: true });
    let result;
    if (step.op === 'factory') {
      const [a, b] = sectionLines(step.file, step.fn, step.start, step.end);
      result = factory(step.file, step.fn, a, b, step.name, out, { dry });
    } else if (step.op === 'extract') {
      result = extract(step.file, out, step.names, { closure: !!step.closure, dry });
    } else throw Error(`unknown op ${step.op}`);
    report.applied.push({ step: label, ...result });
  } catch (e) {
    report.skipped.push({ step: label, reason: String(e.message).split('\n').slice(0, 3).join(' | ') });
  }
}

if (!dry && report.applied.length) {
  const swShell = fs.readFileSync('apps/web/sw.js', 'utf8');
  const addArgs = [];
  for (const step of recipe.steps) {
    const out = step.out ?? step.to;
    if (!report.applied.some((r) => r.step.endsWith(out))) continue;
    const web = (p) => '/' + path.relative('apps/web', p).split(path.sep).join('/');
    if (out.startsWith('apps/web/') && swShell.includes(`'${web(step.file)}',`)) addArgs.push('--add', `${web(out)}@${web(step.file)}`);
  }
  const changed = execFileSync('git', ['status', '--porcelain', '--untracked-files=all'], { encoding: 'utf8' })
    .split('\n').filter(Boolean).map((l) => l.slice(3)).filter((p) => !p.endsWith('/'));
  execFileSync('node', ['tools/agent/shell-sync.mjs', ...addArgs, '--guard', changed.join(',')], { stdio: 'inherit' });
}
console.log(JSON.stringify(report, null, 2));
