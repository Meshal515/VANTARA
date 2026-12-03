#!/usr/bin/env node
/**
 * Provably dead code inside modules, found with TypeScript scope resolution.
 *
 *   node tools/agent/dead-code.mjs <file|dir>... [--fix] [--json]
 *
 * Reports, per file:
 *   import  — an imported binding that nothing in the file references;
 *   decl    — a non-exported declaration (module level or inside a function) that nothing references.
 *
 * --fix removes only what cannot change behavior:
 *   - unused import specifiers (a side-effect import `import './x.js'` is kept when every name goes);
 *   - unused function declarations and unused const/let whose initializer is side-effect free.
 * It never removes a name that a test mentions by text (tests may slice source by name),
 * an exported name, or anything in a file that uses eval/new Function/with.
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';

const require = createRequire(import.meta.url);
const ts = require('typescript');

const args = process.argv.slice(2);
const fix = args.includes('--fix');
const asJson = args.includes('--json');
const targets = args.filter((a) => !a.startsWith('--'));
const SKIP = /(^|\/)(node_modules|vendor|dist|build|generated|fixtures)(\/|$)|\.min\.|\.test\.|\.spec\.|test-support/;

const files = targets.flatMap((t) => (fs.statSync(t).isDirectory()
  ? execFileSync('git', ['ls-files', t], { encoding: 'utf8' }).split('\n').filter((f) => /\.(m?js|ts)$/.test(f) && !f.endsWith('.d.ts'))
  : [t])).filter((f) => !SKIP.test(f));

// Names that tests mention by text: never auto-remove those.
const testText = execFileSync('git', ['ls-files'], { encoding: 'utf8' }).split('\n')
  .filter((f) => /\.test\.(m?js|ts)$|tools\/(ui-qa|repository-compat)\//.test(f))
  .map((f) => { try { return fs.readFileSync(f, 'utf8'); } catch { return ''; } }).join('\n');
const mentionedInTests = (name) => new RegExp(`\\b${name.replace(/\$/g, '\\$')}\\b`).test(testText);

function pure(e) {
  if (!e) return true;
  if (ts.isParenthesizedExpression(e)) return pure(e.expression);
  if (ts.isArrowFunction(e) || ts.isFunctionExpression(e) || ts.isLiteralExpression(e) || ts.isNoSubstitutionTemplateLiteral(e) || ts.isIdentifier(e)) return true;
  if ([ts.SyntaxKind.TrueKeyword, ts.SyntaxKind.FalseKeyword, ts.SyntaxKind.NullKeyword].includes(e.kind)) return true;
  if (ts.isPrefixUnaryExpression(e)) return pure(e.operand);
  if (ts.isArrayLiteralExpression(e)) return e.elements.every((x) => !ts.isSpreadElement(x) && pure(x));
  if (ts.isObjectLiteralExpression(e)) return e.properties.every((p) => (ts.isPropertyAssignment(p) && !ts.isComputedPropertyName(p.name) && pure(p.initializer)) || ts.isShorthandPropertyAssignment(p) || ts.isMethodDeclaration(p));
  if (ts.isNewExpression(e) && ts.isIdentifier(e.expression) && ['Map', 'Set', 'WeakMap', 'WeakSet'].includes(e.expression.text)) return !e.arguments?.length;
  return false;
}

const results = [];
for (const file of files) {
  const abs = path.resolve(file);
  const prog = ts.createProgram([abs], { allowJs: true, noLib: true, noResolve: true, target: ts.ScriptTarget.Latest, module: ts.ModuleKind.ESNext });
  const sf = prog.getSourceFile(abs);
  if (!sf) continue;
  const checker = prog.getTypeChecker();
  if (/\beval\(|new Function\(|\bwith\s*\(/.test(sf.text)) continue;
  const refs = new Map(); // symbol -> count of non-declaration references
  const visit = (n) => {
    if (ts.isIdentifier(n)) {
      const p = n.parent;
      const sym = ts.isShorthandPropertyAssignment(p) && p.name === n ? checker.getShorthandAssignmentValueSymbol(p)
        : ts.isExportSpecifier(p) ? checker.getExportSpecifierLocalTargetSymbol(p) : checker.getSymbolAtLocation(n);
      if (sym) {
        const decl = sym.valueDeclaration || sym.declarations?.[0];
        const isSite = decl && 'name' in decl && decl.name === n;
        if (!isSite) refs.set(sym, (refs.get(sym) || 0) + 1);
      }
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  // Order markers (tools/agent/module-split.mjs) live in leading trivia and must survive removals.
  const markersOf = (st) => (sf.text.slice(st.getFullStart(), st.getStart(sf)).match(/\n[ \t]*\/\/ ‹\d+› [^\n]*/g) || []).join('');
  const exported = (node) => node.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword);
  const findings = [];
  const edits = [];
  const used = (nameNode) => (refs.get(checker.getSymbolAtLocation(nameNode)) || 0) > 0;
  const line = (n) => sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1;
  // Imports.
  for (const st of sf.statements) {
    if (!ts.isImportDeclaration(st) || !st.importClause) continue;
    const c = st.importClause; const nb = c.namedBindings;
    const names = [];
    if (c.name) names.push({ node: c.name, kind: 'default' });
    if (nb && ts.isNamespaceImport(nb)) names.push({ node: nb.name, kind: 'ns' });
    if (nb && ts.isNamedImports(nb)) nb.elements.forEach((e) => names.push({ node: e.name, kind: 'named', el: e }));
    const dead = names.filter((x) => !used(x.node));
    if (!dead.length) continue;
    dead.forEach((x) => findings.push({ kind: 'import', name: x.node.text, line: line(st) }));
    const keep = names.filter((x) => used(x.node));
    if (!keep.length) { edits.push([st.getStart(sf), st.getEnd(), `import ${st.moduleSpecifier.getText(sf)};`]); continue; }
    // Remove only the dead specifiers, keeping the author's formatting.
    for (const x of dead) {
      if (x.kind === 'named') {
        const el = x.el; const list = nb.elements; const i = list.indexOf(el);
        const from = i > 0 ? list[i - 1].getEnd() : el.getStart(sf);
        const to = i > 0 ? el.getEnd() : (list[i + 1] ? list[i + 1].getStart(sf) : el.getEnd());
        edits.push([from, to, '']);
      } else if (x.kind === 'default') edits.push([c.name.getStart(sf), nb ? nb.getStart(sf) : c.name.getEnd(), '']);
      else edits.push([c.name ? c.name.getEnd() : nb.getStart(sf), nb.getEnd(), '']);
    }
  }
  // Declarations at any depth (statements in blocks), never exported ones.
  const scan = (stmts) => {
    for (const st of stmts) {
      if (ts.isFunctionDeclaration(st) && st.name && !exported(st) && !used(st.name)) {
        findings.push({ kind: 'decl', name: st.name.text, line: line(st), lines: sf.getLineAndCharacterOfPosition(st.getEnd()).line + 2 - line(st), removable: !mentionedInTests(st.name.text) });
        if (!mentionedInTests(st.name.text)) edits.push([st.getFullStart(), st.getEnd(), markersOf(st)]);
        continue;
      }
      if (ts.isVariableStatement(st) && !exported(st) && st.declarationList.declarations.length === 1) {
        const d = st.declarationList.declarations[0];
        if (ts.isIdentifier(d.name) && !used(d.name)) {
          const ok = pure(d.initializer) && !mentionedInTests(d.name.text);
          findings.push({ kind: 'decl', name: d.name.text, line: line(st), lines: sf.getLineAndCharacterOfPosition(st.getEnd()).line + 2 - line(st), removable: ok });
          if (ok) edits.push([st.getFullStart(), st.getEnd(), markersOf(st)]);
        }
      }
    }
  };
  const lists = [];
  const collect = (n) => {
    if (ts.isSourceFile(n) || ts.isBlock(n) || ts.isModuleBlock(n) || ts.isCaseClause(n) || ts.isDefaultClause(n)) lists.push(n.statements);
    ts.forEachChild(n, collect);
  };
  collect(sf);
  lists.forEach(scan);

  if (!findings.length) continue;
  results.push({ file, findings });
  if (fix && edits.length) {
    // Apply non-overlapping edits from the end.
    let text = sf.text; let last = Infinity;
    for (const [a, b, r] of edits.sort((x, y) => y[0] - x[0])) { if (b > last) continue; text = text.slice(0, a) + r + text.slice(b); last = a; }
    const diag = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, file.endsWith('.ts') ? ts.ScriptKind.TS : ts.ScriptKind.JS).parseDiagnostics;
    if (diag.length) { console.error(`skip ${file}: fix would not parse`); continue; }
    fs.writeFileSync(file, text);
  }
}
if (asJson) console.log(JSON.stringify(results, null, 1));
else for (const r of results) for (const f of r.findings) console.log(`${r.file}:${f.line}  ${f.kind}  ${f.name}${f.lines ? ` (${f.lines} lines)` : ''}${f.removable === false ? '  [kept: side effects or named by a test]' : ''}`);
const total = results.reduce((n, r) => n + r.findings.length, 0);
console.error(`${total} findings in ${results.length} files${fix ? ' (fixed where provably safe)' : ''}`);
