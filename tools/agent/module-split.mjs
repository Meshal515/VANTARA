#!/usr/bin/env node
/**
 * Mechanical, behavior-preserving module extraction for ES modules.
 *
 *   node tools/agent/module-split.mjs analyze <file>
 *   node tools/agent/module-split.mjs extract <file> --to <new-file> --names a,b,c [--closure] [--dry]
 *
 * extract moves the named top-level declarations (with their leading comments)
 * into <new-file>, copies only the imports they use, exports them from the new
 * module and imports them back into <file>. Names that <file> exported stay
 * exported through a re-export, so every caller keeps working.
 *
 * Refuses (no write) when the move is not mechanical:
 *   - a moved declaration needs a top-level local that is not moved
 *     (pass --closure to move that dependency too);
 *   - a moved let/var is reassigned outside the moved set (ESM imports are read-only);
 *   - a moved statement is not a declaration (side effects keep their order);
 *   - the new module would import <file> back (cycle).
 * Dependencies are discovered from the code itself, never from a hard-coded list,
 * so the same command is safe on Stable, Android Debug and Windows Debug.
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ts = require('typescript');

function parse(file, text) {
  return ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
}

function declaredNames(stmt) {
  if (ts.isFunctionDeclaration(stmt) || ts.isClassDeclaration(stmt)) return stmt.name ? [stmt.name.text] : [];
  if (ts.isVariableStatement(stmt)) {
    const out = [];
    const visit = (n) => {
      if (ts.isIdentifier(n)) out.push(n.text);
      else if (ts.isObjectBindingPattern(n) || ts.isArrayBindingPattern(n)) n.elements.forEach((e) => !ts.isOmittedExpression(e) && visit(e.name));
    };
    stmt.declarationList.declarations.forEach((d) => visit(d.name));
    return out;
  }
  return [];
}

const isExported = (stmt) => !!stmt.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword);
const isMutable = (stmt) => ts.isVariableStatement(stmt) && !(stmt.declarationList.flags & ts.NodeFlags.Const);

/** Identifier references (conservative: shadowed locals count as references). */
function references(node) {
  const out = new Set();
  const walk = (n) => {
    if (ts.isIdentifier(n)) {
      const p = n.parent;
      const isKey = p && ((ts.isPropertyAccessExpression(p) && p.name === n)
        || (ts.isPropertyAssignment(p) && p.name === n)
        || (ts.isMethodDeclaration(p) && p.name === n)
        || (ts.isPropertyDeclaration(p) && p.name === n)
        || ((ts.isGetAccessor(p) || ts.isSetAccessor(p)) && p.name === n)
        || (ts.isLabeledStatement(p) && p.label === n)
        || ((ts.isBreakStatement(p) || ts.isContinueStatement(p)) && p.label === n));
      if (!isKey) out.add(n.text);
    }
    ts.forEachChild(n, walk);
  };
  walk(node);
  return out;
}

/** Names assigned (x = …, x += …, x++ …) anywhere inside node. */
function assignments(node) {
  const out = new Set();
  const walk = (n) => {
    if (ts.isBinaryExpression(n) && n.operatorToken.kind >= ts.SyntaxKind.FirstAssignment
      && n.operatorToken.kind <= ts.SyntaxKind.LastAssignment && ts.isIdentifier(n.left)) out.add(n.left.text);
    if ((ts.isPrefixUnaryExpression(n) || ts.isPostfixUnaryExpression(n)) && ts.isIdentifier(n.operand)
      && (n.operator === ts.SyntaxKind.PlusPlusToken || n.operator === ts.SyntaxKind.MinusMinusToken)) out.add(n.operand.text);
    ts.forEachChild(n, walk);
  };
  walk(node);
  return out;
}

function model(file) {
  const text = fs.readFileSync(file, 'utf8');
  const sf = parse(file, text);
  const imports = []; // { stmt, names:[{local, text}] }
  const decls = []; // { stmt, names, start, end }
  const byName = new Map();
  for (const stmt of sf.statements) {
    if (ts.isImportDeclaration(stmt)) {
      const names = [];
      const clause = stmt.importClause;
      if (clause?.name) names.push({ local: clause.name.text, kind: 'default' });
      const nb = clause?.namedBindings;
      if (nb && ts.isNamespaceImport(nb)) names.push({ local: nb.name.text, kind: 'ns' });
      if (nb && ts.isNamedImports(nb)) nb.elements.forEach((e) => names.push({ local: e.name.text, kind: 'named', imported: (e.propertyName || e.name).text }));
      imports.push({ stmt, names, spec: stmt.moduleSpecifier.text });
      continue;
    }
    const names = declaredNames(stmt);
    const d = { stmt, names, start: ownStart(sf, stmt), end: ownEnd(sf, stmt), line: sf.getLineAndCharacterOfPosition(stmt.getStart()).line + 1 };
    d.endLine = sf.getLineAndCharacterOfPosition(stmt.getEnd()).line + 1;
    d.refs = references(stmt);
    d.assigns = assignments(stmt);
    decls.push(d);
    names.forEach((n) => byName.set(n, d));
  }
  const importLocal = new Map();
  imports.forEach((imp) => imp.names.forEach((n) => importLocal.set(n.local, imp)));
  for (const d of decls) {
    d.deps = new Set([...d.refs].filter((r) => byName.has(r) && byName.get(r) !== d).map((r) => byName.get(r)));
  }
  return { text, sf, imports, decls, byName, importLocal };
}

function analyze(file) {
  const m = model(file);
  const rows = m.decls.filter((d) => d.names.length).map((d) => {
    const deps = [...d.deps].flatMap((x) => x.names);
    return `${String(d.line).padStart(5)}-${String(d.endLine).padEnd(5)} ${String(d.endLine - d.line + 1).padStart(4)}L ${isExported(d.stmt) ? 'export ' : ''}${d.names.join(',')}${deps.length ? '  <- ' + deps.join(',') : ''}`;
  });
  const effects = m.decls.filter((d) => !d.names.length).map((d) => `${d.line}-${d.endLine}`);
  console.log(rows.join('\n'));
  if (effects.length) console.log(`\nside-effect statements (stay in place): ${effects.join(' ')}`);
}

function relSpec(fromFile, spec, toFile) {
  if (!spec.startsWith('.')) return spec;
  const abs = path.resolve(path.dirname(fromFile), spec);
  let r = path.relative(path.dirname(toFile), abs).split(path.sep).join('/');
  if (!r.startsWith('.')) r = './' + r;
  return r;
}

/** Relative specifiers inside moved code (import(), new URL(…, import.meta.url)) rebased to the new file. */
function relocationEdits(node, sf, fromFile, toFile) {
  const edits = [];
  const walk = (n) => {
    const lit = (e) => e && (ts.isStringLiteral(e) || ts.isNoSubstitutionTemplateLiteral(e)) && e.text.startsWith('.') ? e : null;
    if (ts.isCallExpression(n) && n.expression.kind === ts.SyntaxKind.ImportKeyword && lit(n.arguments[0])) {
      const e = n.arguments[0]; edits.push([e.getStart(sf), e.getEnd(), `'${relSpec(fromFile, e.text, toFile)}'`]);
    }
    if (ts.isNewExpression(n) && ts.isIdentifier(n.expression) && n.expression.text === 'URL' && lit(n.arguments?.[0])
      && n.arguments[1] && n.arguments[1].getText(sf) === 'import.meta.url') {
      const e = n.arguments[0]; edits.push([e.getStart(sf), e.getEnd(), `'${relSpec(fromFile, e.text, toFile)}'`]);
    }
    ts.forEachChild(n, walk);
  };
  walk(node);
  return edits;
}

function extract(file, to, names, { closure = false, dry = false } = {}) {
  const m = model(file);
  const chosen = new Set();
  for (const n of names) {
    const d = m.byName.get(n);
    if (!d) throw Error(`not a top-level declaration in ${file}: ${n}`);
    chosen.add(d);
  }
  // Dependency closure.
  let grew = true;
  while (grew) {
    grew = false;
    for (const d of [...chosen]) for (const dep of d.deps) if (!chosen.has(dep)) {
      if (!closure) throw Error(`${d.names.join(',')} (line ${d.line}) needs ${dep.names.join(',')} (line ${dep.line}); add it or pass --closure`);
      chosen.add(dep); grew = true;
    }
  }
  const moved = [...chosen].sort((a, b) => a.start - b.start);
  const movedNames = new Set(moved.flatMap((d) => d.names));
  for (const d of moved) if (!d.names.length) throw Error(`line ${d.line} is not a declaration`);
  // Mutable bindings must not be reassigned by code that stays behind.
  const stay = m.decls.filter((d) => !chosen.has(d));
  for (const d of moved) if (isMutable(d.stmt)) for (const s of stay) for (const n of d.names) if (s.assigns.has(n))
    throw Error(`${n} is reassigned at line ${s.line}; ESM import bindings are read-only`);
  const toAbs = path.resolve(to);
  for (const imp of m.imports) if (imp.spec.startsWith('.') && path.resolve(path.dirname(file), imp.spec) === toAbs)
    throw Error(`${file} already imports ${to}`);

  // Imports needed by the moved code.
  const used = new Set(moved.flatMap((d) => [...d.refs]));
  const importLines = [];
  for (const imp of m.imports) {
    const keep = imp.names.filter((n) => used.has(n.local));
    if (!keep.length) continue;
    const spec = relSpec(file, imp.spec, to);
    if (path.resolve(path.dirname(to), spec) === path.resolve(file)) throw Error('cycle: moved code imports the source module');
    const def = keep.find((n) => n.kind === 'default');
    const ns = keep.find((n) => n.kind === 'ns');
    const named = keep.filter((n) => n.kind === 'named').map((n) => (n.imported === n.local ? n.local : `${n.imported} as ${n.local}`));
    const parts = [];
    if (def) parts.push(def.local);
    if (ns) parts.push(`* as ${ns.local}`);
    if (named.length) parts.push(`{ ${named.join(', ')} }`);
    importLines.push(`import ${parts.join(', ')} from '${spec}';`);
  }
  // Text of the moved declarations, each exported.
  const body = moved.map((d) => {
    let t = m.text.slice(d.start, d.end);
    for (const [a, b, r] of relocationEdits(d.stmt, m.sf, file, to).sort((x, y) => y[0] - x[0])) t = t.slice(0, a - d.start) + r + t.slice(b - d.start);
    if (!isExported(d.stmt)) {
      const at = d.stmt.getStart() - d.start;
      t = t.slice(0, at) + 'export ' + t.slice(at);
    }
    return t.replace(/^\s*\n/, '').trimEnd();
  }).join('\n\n');
  const header = `// Extracted mechanically from ${path.basename(file)} (tools/agent/module-split.mjs).\n`;
  const out = header + (importLines.length ? importLines.join('\n') + '\n\n' : '\n') + body + '\n';

  // Rewrite the source: drop moved ranges, import what remaining code uses, re-export exported names.
  let src = m.text;
  for (const d of [...moved].reverse()) src = src.slice(0, d.start) + src.slice(d.end);
  const stillUsed = new Set(stay.flatMap((d) => [...d.refs]));
  const needed = [...movedNames].filter((n) => stillUsed.has(n));
  const reexport = moved.filter((d) => isExported(d.stmt)).flatMap((d) => d.names);
  const spec = relSpec(to, './' + path.basename(to), file).replace(/^\.\/\.\//, './');
  const toSpec = relSpec(file, './' + path.relative(path.dirname(file), to).split(path.sep).join('/'), file);
  const added = [];
  if (needed.length) added.push(`import { ${needed.join(', ')} } from '${toSpec}';`);
  if (reexport.length) added.push(`export { ${reexport.join(', ')} } from '${toSpec}';`);
  // Drop imports the source no longer uses.
  const srcSf = parse(file, src);
  const remainingRefs = new Set();
  for (const st of srcSf.statements) if (!ts.isImportDeclaration(st)) references(st).forEach((r) => remainingRefs.add(r));
  const edits = [];
  for (const st of srcSf.statements) {
    if (!ts.isImportDeclaration(st) || !st.importClause) continue;
    const c = st.importClause;
    const locals = [];
    if (c.name) locals.push(c.name.text);
    const nb = c.namedBindings;
    if (nb && ts.isNamespaceImport(nb)) locals.push(nb.name.text);
    if (nb && ts.isNamedImports(nb)) nb.elements.forEach((e) => locals.push(e.name.text));
    const drop = (l) => used.has(l) && !remainingRefs.has(l);
    if (locals.every(drop)) { edits.push([st.getStart(srcSf), st.getEnd() + (src[st.getEnd()] === '\n' ? 1 : 0), '']); continue; }
    if (nb && ts.isNamedImports(nb) && nb.elements.some((e) => drop(e.name.text))) {
      edits.push([nb.getStart(srcSf), nb.getEnd(), `{ ${nb.elements.filter((e) => !drop(e.name.text)).map((e) => e.getText(srcSf)).join(', ')} }`]);
    }
  }
  for (const [a, b, s] of edits.sort((x, y) => y[0] - x[0])) src = src.slice(0, a) + s + src.slice(b);
  // Insert after the last import.
  const sf2 = parse(file, src);
  const lastImport = [...sf2.statements].filter(ts.isImportDeclaration).pop();
  const at = lastImport ? lastImport.getEnd() : 0;
  src = src.slice(0, at) + (at ? '\n' : '') + added.join('\n') + (at ? '' : '\n') + src.slice(at);
  src = src.replace(/\n{3,}/g, '\n\n');
  for (const [p, t] of [[to, out], [file, src]]) {
    const diag = parse(p, t).parseDiagnostics;
    if (diag.length) throw Error(`parse error in ${p}: ${diag[0].messageText}`);
  }
  void spec;
  if (!dry) { fs.writeFileSync(to, out); fs.writeFileSync(file, src); }
  console.log(`${dry ? '[dry] ' : ''}${file}: moved ${moved.length} declarations (${movedNames.size} names, ${out.split('\n').length - 1} lines) -> ${to}`);
  return { moved: [...movedNames], lines: out.split('\n').length - 1 };
}

/** Names a nested function could see from the closure: params, body-level declarations, function-scoped vars. */
function closureNames(fn) {
  const out = new Set();
  const bind = (n) => {
    if (ts.isIdentifier(n)) out.add(n.text);
    else if (ts.isObjectBindingPattern(n) || ts.isArrayBindingPattern(n)) n.elements.forEach((e) => !ts.isOmittedExpression(e) && bind(e.name));
  };
  fn.parameters.forEach((p) => bind(p.name));
  for (const st of fn.body.statements) declaredNames(st).forEach((n) => out.add(n));
  const walk = (n) => {
    if (n !== fn && ts.isFunctionLike(n)) return;
    if (ts.isVariableDeclarationList(n) && !(n.flags & (ts.NodeFlags.Let | ts.NodeFlags.Const))) n.declarations.forEach((d) => bind(d.name));
    if (ts.isClassDeclaration(n) && n.name) out.add(n.name.text);
    ts.forEachChild(n, walk);
  };
  ts.forEachChild(fn.body, walk);
  return out;
}

function usesOuterThis(node) {
  let hit = false;
  const walk = (n) => {
    if (hit) return;
    if ((ts.isFunctionDeclaration(n) || ts.isFunctionExpression(n) || ts.isClassLike(n)) && n !== node) return;
    if (n.kind === ts.SyntaxKind.ThisKeyword || (ts.isIdentifier(n) && n.text === 'arguments')) { hit = true; return; }
    ts.forEachChild(n, walk);
  };
  ts.forEachChild(node, walk);
  return hit;
}

/** Only declarations whose hoisting cannot change shared state or evaluation order. */
function hoistable(st) {
  if (ts.isFunctionDeclaration(st)) return !!st.name && !!st.body;
  if (!ts.isVariableStatement(st) || !(st.declarationList.flags & ts.NodeFlags.Const)) return false;
  return st.declarationList.declarations.every((d) => ts.isIdentifier(d.name) && d.initializer && (
    ts.isArrowFunction(d.initializer) || ts.isFunctionExpression(d.initializer)
    || ts.isStringLiteral(d.initializer) || ts.isNumericLiteral(d.initializer) || ts.isNoSubstitutionTemplateLiteral(d.initializer)
    || (ts.isPrefixUnaryExpression(d.initializer) && ts.isNumericLiteral(d.initializer.operand))
    || ts.isRegularExpressionLiteral(d.initializer)
    || d.initializer.kind === ts.SyntaxKind.TrueKeyword || d.initializer.kind === ts.SyntaxKind.FalseKeyword))
    && !usesOuterThis(st);
}

/** Remove `indent` leading spaces from every line that does not start inside a template literal. */
function dedent(text, sf, from, indent) {
  const literal = [];
  const walk = (n) => {
    if (ts.isTemplateExpression(n) || ts.isNoSubstitutionTemplateLiteral(n)) literal.push([n.getStart(sf) - from, n.getEnd() - from]);
    ts.forEachChild(n, walk);
  };
  return { literal, walk, apply() {
    let pos = 0;
    return text.split('\n').map((line, i) => {
      const start = pos; pos += line.length + 1;
      if (i === 0) return line;
      if (literal.some(([a, b]) => start > a && start < b)) return line;
      return line.startsWith(indent) ? line.slice(indent.length) : line;
    }).join('\n');
  } };
}

function hoist(file, fnName, { dry = false } = {}) {
  const m = model(file);
  const outer = m.byName.get(fnName);
  if (!outer || !ts.isFunctionDeclaration(outer.stmt)) throw Error(`${fnName} is not a top-level function in ${file}`);
  const fn = outer.stmt;
  const local = closureNames(fn);
  const moduleNames = new Set([...m.byName.keys(), ...m.importLocal.keys()]);
  const body = fn.body.statements;
  const assignedInClosure = assignments(fn.body);
  let cands = new Map();
  for (const st of body) {
    if (!hoistable(st)) continue;
    const names = declaredNames(st);
    if (names.some((n) => moduleNames.has(n) || assignedInClosure.has(n))) continue;
    cands.set(st, { names, refs: references(st) });
  }
  // Fixpoint: a candidate may only see closure names that are themselves hoisted.
  let changed = true;
  while (changed) {
    changed = false;
    const hoistedNames = new Set([...cands.values()].flatMap((c) => c.names));
    for (const [st, c] of cands) {
      const own = new Set(c.names);
      const bad = [...c.refs].find((r) => local.has(r) && !own.has(r) && !hoistedNames.has(r));
      if (bad) { cands.delete(st); changed = true; }
    }
  }
  if (!cands.size) { console.log(`${file}: nothing hoistable in ${fnName}`); return 0; }
  const ordered = body.filter((st) => cands.has(st));
  const sf = m.sf;
  const firstLine = sf.text.slice(sf.getLineStarts()[sf.getLineAndCharacterOfPosition(ordered[0].getStart()).line], ordered[0].getStart());
  const indent = /^\s*/.exec(firstLine)[0];
  const blocks = ordered.map((st) => {
    const from = st.getFullStart();
    let text = sf.text.slice(from, st.getEnd());
    const d = dedent(text, sf, from, indent);
    d.walk(st);
    text = d.apply().replace(/^\s*\n/, '');
    const lead = /^\s*/.exec(text)[0];
    return lead.length >= indent.length && lead.endsWith(indent) ? text.replace(new RegExp('^' + lead), lead.slice(0, lead.length - indent.length)) : text;
  });
  let src = sf.text;
  for (const st of [...ordered].reverse()) src = src.slice(0, st.getFullStart()) + src.slice(st.getEnd());
  const insertAt = outer.start;
  const lead = /^\s*/.exec(src.slice(insertAt))[0];
  src = src.slice(0, insertAt) + lead + blocks.map((b) => b.trimEnd()).join('\n\n') + '\n\n' + src.slice(insertAt + lead.length).replace(/^\s*\n/, '');
  src = src.replace(/\n{3,}/g, '\n\n');
  const diag = parse(file, src).parseDiagnostics;
  if (diag.length) throw Error(`parse error after hoist: ${diag[0].messageText}`);
  if (!dry) fs.writeFileSync(file, src);
  const lines = blocks.reduce((n, b) => n + b.split('\n').length, 0);
  console.log(`${dry ? '[dry] ' : ''}${file}: hoisted ${ordered.length} closure-free declarations (${lines} lines) out of ${fnName}`);
  return ordered.length;
}

// ───────────── factory: closure section -> createX(ctx) module ─────────────

function program(file) {
  const abs = path.resolve(file);
  const prog = ts.createProgram([abs], { allowJs: true, checkJs: false, noLib: true, noResolve: true, target: ts.ScriptTarget.Latest, module: ts.ModuleKind.ESNext });
  return { sf: prog.getSourceFile(abs), checker: prog.getTypeChecker() };
}

function isAssignTarget(id) {
  let n = id;
  let p = n.parent;
  // Climb destructuring-assignment patterns: [a, b] = …, ({ a } = …)
  while (p && (ts.isArrayLiteralExpression(p) || ts.isShorthandPropertyAssignment(p) || ts.isPropertyAssignment(p) && p.initializer === n
    || ts.isObjectLiteralExpression(p) || ts.isSpreadElement(p) || ts.isSpreadAssignment(p) || ts.isParenthesizedExpression(p))) { n = p; p = p.parent; }
  if (!p) return false;
  if (ts.isBinaryExpression(p) && p.left === n && p.operatorToken.kind >= ts.SyntaxKind.FirstAssignment && p.operatorToken.kind <= ts.SyntaxKind.LastAssignment) return true;
  if ((ts.isPrefixUnaryExpression(p) || ts.isPostfixUnaryExpression(p)) && p.operand === n
    && (p.operator === ts.SyntaxKind.PlusPlusToken || p.operator === ts.SyntaxKind.MinusMinusToken)) return true;
  if ((ts.isForInStatement(p) || ts.isForOfStatement(p)) && p.initializer === n) return true;
  return false;
}

function pureInit(e) {
  if (!e) return true;
  if (ts.isParenthesizedExpression(e)) return pureInit(e.expression);
  if (ts.isArrowFunction(e) || ts.isFunctionExpression(e) || ts.isStringLiteral(e) || ts.isNumericLiteral(e)
    || ts.isNoSubstitutionTemplateLiteral(e) || ts.isRegularExpressionLiteral(e) || ts.isBigIntLiteral(e)) return true;
  if ([ts.SyntaxKind.TrueKeyword, ts.SyntaxKind.FalseKeyword, ts.SyntaxKind.NullKeyword].includes(e.kind)) return true;
  if (ts.isIdentifier(e) && e.text === 'undefined') return true;
  if (ts.isPrefixUnaryExpression(e)) return pureInit(e.operand);
  if (ts.isArrayLiteralExpression(e)) return e.elements.every((x) => !ts.isSpreadElement(x) && pureInit(x));
  if (ts.isObjectLiteralExpression(e)) return e.properties.every((p) => (ts.isPropertyAssignment(p) && !ts.isComputedPropertyName(p.name) && pureInit(p.initializer)) || ts.isMethodDeclaration(p));
  if (ts.isNewExpression(e) && ts.isIdentifier(e.expression) && ['Map', 'Set', 'WeakMap', 'WeakSet'].includes(e.expression.text)) return !e.arguments?.length;
  return false;
}

/** Where a moved statement really begins: after the previous line's trailing comment, if any. */
function ownStart(sf, st) {
  const full = st.getFullStart();
  const trivia = sf.text.slice(full, st.getStart());
  const nl = trivia.indexOf('\n');
  return nl < 0 ? full : full + nl;
}

/** Where a moved statement really ends: including a trailing comment on its last line. */
function ownEnd(sf, st) {
  const end = st.getEnd();
  const m = /^(?:[ \t]*(?:\/\/[^\n]*|\/\*(?:(?!\*\/)[^\n])*\*\/))*/.exec(sf.text.slice(end));
  return end + (m ? m[0].length : 0);
}

const ORDER_MARKER = /^[ \t]*\/\/ ‹\d+› \S+: [^\n]*\n?/gm;
/** Order markers left by earlier extractions belong to the closure, never to the moved code. */
function splitMarkers(sf, st) {
  const trivia = sf.text.slice(st.getFullStart(), st.getStart());
  const markers = trivia.match(ORDER_MARKER) || [];
  return { markers: markers.map((m) => m.replace(/\n$/, '')), trivia: trivia.replace(ORDER_MARKER, '') };
}

function factory(file, fnName, fromLine, toLine, name, out, { dry = false } = {}) {
  const { sf, checker } = program(file);
  const outerStmt = sf.statements.find((s) => ts.isFunctionDeclaration(s) && s.name?.text === fnName);
  if (!outerStmt) throw Error(`${fnName} not found`);
  const lineOf = (pos) => sf.getLineAndCharacterOfPosition(pos).line + 1;
  const inRange = outerStmt.body.statements.filter((s) => lineOf(s.getStart()) >= fromLine && lineOf(s.getStart()) < toLine);
  if (!inRange.length) throw Error('empty range');
  const fnStart = outerStmt.body.getStart(); const fnEnd = outerStmt.body.getEnd();
  // 1. Candidates: function declarations and declarations whose initializers are pure.
  //    Everything else (side effects, listeners, sub-component construction) stays in place, in order.
  let moved = inRange.filter((st) => {
    if (ts.isFunctionDeclaration(st)) return !!st.name && !!st.body;
    if (!ts.isVariableStatement(st)) return false;
    return st.declarationList.declarations.every((d) => ts.isIdentifier(d.name) && pureInit(d.initializer)
      && !(d.initializer && ts.isArrowFunction(d.initializer) && usesOuterThis(d.initializer)));
  });
  const declOf = (sym) => sym?.valueDeclaration || sym?.declarations?.[0];
  const ids = [];
  const visit = (n) => { if (ts.isIdentifier(n)) ids.push(n); ts.forEachChild(n, visit); };
  visit(sf);
  const symbolOf = (id) => {
    if (ts.isShorthandPropertyAssignment(id.parent) && id.parent.name === id) return checker.getShorthandAssignmentValueSymbol(id.parent);
    return checker.getSymbolAtLocation(id);
  };
  const declSiteOf = (decl) => (decl && (ts.isParameter(decl) || ts.isVariableDeclaration(decl) || ts.isFunctionDeclaration(decl) || ts.isBindingElement(decl) || ts.isClassDeclaration(decl)) ? decl.name : null);
  // Only lexical bindings: never property names, keys, labels or member symbols.
  const VALUE = ts.SymbolFlags.Variable | ts.SymbolFlags.Function | ts.SymbolFlags.Class | ts.SymbolFlags.Alias;
  const isNameSlot = (id) => {
    const p = id.parent;
    return (ts.isPropertyAccessExpression(p) && p.name === id) || (ts.isPropertyAssignment(p) && p.name === id)
      || (ts.isMethodDeclaration(p) && p.name === id) || (ts.isPropertyDeclaration(p) && p.name === id)
      || ((ts.isGetAccessor(p) || ts.isSetAccessor(p)) && p.name === id) || (ts.isBindingElement(p) && p.propertyName === id)
      || (ts.isLabeledStatement(p) && p.label === id) || ((ts.isBreakStatement(p) || ts.isContinueStatement(p)) && p.label === id)
      || (ts.isImportSpecifier(p) && p.propertyName === id) || (ts.isExportSpecifier(p) && p.propertyName === id);
  };
  const resolved = ids.filter((id) => !isNameSlot(id)).map((id) => {
    const sym = symbolOf(id);
    const ok = sym && (sym.flags & VALUE) && !(sym.flags & ts.SymbolFlags.Property);
    const decl = ok ? declOf(sym) : undefined;
    return { id, sym: ok ? sym : undefined, decl, site: declSiteOf(decl) === id };
  });
  const stmtOf = (node) => { let n = node; while (n && n.parent !== outerStmt.body) n = n.parent; return n; };
  // 2. A mutable or non-function binding that other code reads or writes stays in the closure.
  const kept = new Set();
  const isFnBinding = (decl) => ts.isFunctionDeclaration(decl) || (ts.isVariableDeclaration(decl) && (decl.parent.flags & ts.NodeFlags.Const)
    && decl.initializer && (ts.isArrowFunction(decl.initializer) || ts.isFunctionExpression(decl.initializer)));
  const isCallee = (id) => (ts.isCallExpression(id.parent) || ts.isNewExpression(id.parent)) && id.parent.expression === id;
  const candidates = new Set(moved);
  let changed = true;
  while (changed) {
    changed = false;
    const live = (st) => candidates.has(st) && !kept.has(st);
    for (const r of resolved) {
      if (!r.decl || r.site) continue;
      const owner = stmtOf(r.decl);
      if (!live(owner)) continue;
      const user = stmtOf(r.id);
      if (user === owner) continue;
      const outside = !live(user);
      const isConst = ts.isVariableDeclaration(r.decl) && (r.decl.parent.flags & ts.NodeFlags.Const);
      let keep = false;
      if (isAssignTarget(r.id)) keep = outside;
      else if (outside && !isFnBinding(r.decl) && !isConst) keep = true;
      // Function identity: a value reference from outside (listener, callback, map key) keeps the original function.
      else if (outside && isFnBinding(r.decl) && !isCallee(r.id)) keep = true;
      if (keep) { kept.add(owner); changed = true; }
    }
  }
  moved = moved.filter((st) => !kept.has(st));
  if (!moved.length) throw Error(`refusing ${file}:${fromLine}-${toLine}: nothing movable`);
  const movedSet = new Set(moved);
  // Runs of moved statements separated by statements that stay; order markers keep both files aligned.
  const runOf = new Map();
  { let run = 0; let prevMoved = false;
    for (const st of inRange) { const m = movedSet.has(st); if (m && !prevMoved) run++; if (m) runOf.set(st, run); prevMoved = m; } }
  const ranges = moved.map((st) => [st.getFullStart(), st.getEnd()]);
  const inG = (pos) => ranges.some(([a, b]) => pos >= a && pos < b);
  const keptInRange = inRange.length - moved.length;
  const problems = [];
  const assignedOutside = new Set(); const assignedInside = new Set();
  const info = new Map();
  const where = (decl) => {
    if (!decl) return 'global';
    if (ts.isImportSpecifier(decl) || ts.isImportClause(decl) || ts.isNamespaceImport(decl)) return 'import';
    if (decl.getSourceFile() !== sf) return 'global';
    if (movedSet.has(stmtOf(decl)) && inG(decl.getStart())) return 'group';
    const pos = decl.getStart();
    if (pos >= fnStart && pos < fnEnd) return 'closure';
    if (decl === outerStmt || (ts.isParameter(decl) && decl.parent === outerStmt)) return 'closure';
    return 'module';
  };
  const refs = [];
  const exportedUses = new Set();
  const outsideUses = [];
  for (const { id, sym, decl, site } of resolved) {
    if (!sym || !decl) continue;
    const w = where(decl);
    if (w === 'global') continue;
    if (!info.has(sym)) info.set(sym, { name: id.text, decl, w });
    if (!site && isAssignTarget(id)) (inG(id.getStart()) ? assignedInside : assignedOutside).add(sym);
    if (site) continue;
    if (inG(id.getStart())) { if (w !== 'group') refs.push({ id, sym, w }); }
    else if (w === 'group') { exportedUses.add(sym); outsideUses.push({ id, sym }); }
  }
  const exportsList = [];
  const valueExports = new Set();
  for (const sym of exportedUses) {
    const { name: n, decl } = info.get(sym);
    if (assignedOutside.has(sym)) problems.push(`${n} is reassigned outside the section`);
    if (!isFnBinding(decl)) {
      if (!(ts.isVariableDeclaration(decl) && (decl.parent.flags & ts.NodeFlags.Const))) problems.push(`${n} (mutable binding) is used outside the section`);
      else valueExports.add(n);
    }
    exportsList.push(n);
  }
  if (problems.length) throw Error(`refusing ${file}:${fromLine}-${toLine}:\n  - ${[...new Set(problems)].join('\n  - ')}`);
  // Closure constants declared before the first statement that can run code are always
  // initialized by the time any wrapper can be called, so they are passed directly.
  const quiet = (e) => !e || pureInit(e) || ts.isIdentifier(e)
    || (ts.isPropertyAccessExpression(e) && quiet(e.expression))
    || (ts.isObjectLiteralExpression(e) && e.properties.every((p) => (ts.isPropertyAssignment(p) && !ts.isComputedPropertyName(p.name) && quiet(p.initializer)) || ts.isShorthandPropertyAssignment(p) || ts.isMethodDeclaration(p)))
    || (ts.isArrayLiteralExpression(e) && e.elements.every((x) => !ts.isSpreadElement(x) && quiet(x)));
  const bodyStmts = outerStmt.body.statements;
  // A statement can reach a section wrapper only by referencing a closure function
  // (directly, or through a callback it hands to a call that may run it synchronously).
  const closureFns = new Set();
  for (const st of bodyStmts) {
    if (ts.isFunctionDeclaration(st) && st.name) closureFns.add(checker.getSymbolAtLocation(st.name));
    if (ts.isVariableStatement(st)) for (const d of st.declarationList.declarations)
      if (ts.isIdentifier(d.name) && d.initializer && (ts.isArrowFunction(d.initializer) || ts.isFunctionExpression(d.initializer))) closureFns.add(checker.getSymbolAtLocation(d.name));
  }
  const deferred = (fnNode) => {
    const p = fnNode.parent;
    return ts.isVariableDeclaration(p) || ts.isMethodDeclaration(fnNode) || ts.isGetAccessor(fnNode) || ts.isSetAccessor(fnNode)
      || (ts.isPropertyAssignment(p) && ts.isObjectLiteralExpression(p.parent));
  };
  const canCallClosure = (st) => {
    if (ts.isFunctionDeclaration(st)) return false;
    let hit = false;
    const walk = (n) => {
      if (hit) return;
      if (ts.isFunctionLike(n) && deferred(n)) return;
      if (ts.isIdentifier(n) && !isNameSlot(n)) {
        const sym = ts.isShorthandPropertyAssignment(n.parent) ? checker.getShorthandAssignmentValueSymbol(n.parent) : checker.getSymbolAtLocation(n);
        if (sym && closureFns.has(sym) && declSiteOf(declOf(sym)) !== n) { hit = true; return; }
      }
      ts.forEachChild(n, walk);
    };
    walk(st);
    return hit;
  };
  let prefixEnd = bodyStmts.findIndex(canCallClosure);
  if (prefixEnd < 0) prefixEnd = bodyStmts.length;
  if (process.env.SPLIT_DEBUG) console.error(`prefix ends at line ${lineOf(bodyStmts[prefixEnd]?.getStart() ?? 0)}`);
  const earlyConst = (decl) => {
    const st = stmtOf(decl);
    const i = bodyStmts.indexOf(st);
    if (i < 0 || i >= prefixEnd || !ts.isVariableStatement(st)) return false;
    return !!(st.declarationList.flags & ts.NodeFlags.Const);
  };
  // Free names and their access mode.
  const free = new Map(); // name -> {mode:'stable'|'live', setter}
  const importsUsed = new Set();
  for (const { id, sym, w } of refs) {
    const { name: n, decl } = info.get(sym);
    if (w === 'import') { importsUsed.add(n); continue; }
    const reassigned = assignedOutside.has(sym) || assignedInside.has(sym);
    const stable = !reassigned && (ts.isFunctionDeclaration(decl) || ts.isParameter(decl) || (ts.isBindingElement(decl) && ts.isParameter(ts.walkUpBindingElementsAndPatterns(decl)))
      || (w === 'module' && ts.isVariableDeclaration(decl) && (decl.parent.flags & ts.NodeFlags.Const))
      || (w === 'closure' && earlyConst(decl)));
    const prev = free.get(n);
    if (prev && prev.sym !== sym) throw Error(`ambiguous free name ${n}`);
    free.set(n, { sym, mode: stable ? 'stable' : 'live', setter: (prev?.setter) || assignedInside.has(sym) });
    void id;
  }
  const allText = new Set(ids.map((i) => i.text));
  const ctxName = allText.has('ctx') ? (allText.has('$ctx') ? '__ctx' : '$ctx') : 'ctx';
  const edits = [];
  for (const { id, sym } of refs) {
    const n = info.get(sym).name;
    const f = free.get(n);
    if (!f || f.mode !== 'live') continue;
    if (ts.isShorthandPropertyAssignment(id.parent) && id.parent.name === id) edits.push([id.getStart(), id.getEnd(), `${n}: ${ctxName}.${n}`]);
    else edits.push([id.getStart(), id.getEnd(), `${ctxName}.${n}`]);
  }
  if (path.dirname(path.resolve(out)) !== path.dirname(path.resolve(file))) for (const st of moved) edits.push(...relocationEdits(st, sf, file, out));
  const srcBase = path.basename(file);
  const gText = moved.map((st, i) => {
    const a0 = ownStart(sf, st); let t = sf.text.slice(a0, ownEnd(sf, st));
    for (const [a, b, r] of edits.filter(([a]) => a >= a0 && a < st.getEnd()).sort((x, y) => y[0] - x[0])) t = t.slice(0, a - a0) + r + t.slice(b - a0);
    t = t.replace(ORDER_MARKER, '');
    t = t.replace(/^\s*\n/, '').trimEnd();
    const run = runOf.get(st);
    if (i > 0 && run !== runOf.get(moved[i - 1])) t = `  // ‹${run}› stateful statements in between stay in ${srcBase}\n` + t;
    return t;
  }).join('\n\n');
  // Imports for the new module.
  const imports = sf.statements.filter(ts.isImportDeclaration);
  const importLines = [];
  for (const imp of imports) {
    const c = imp.importClause; if (!c) continue;
    const parts = []; const named = [];
    if (c.name && importsUsed.has(c.name.text)) parts.push(c.name.text);
    const nb = c.namedBindings;
    if (nb && ts.isNamespaceImport(nb) && importsUsed.has(nb.name.text)) parts.push(`* as ${nb.name.text}`);
    if (nb && ts.isNamedImports(nb)) nb.elements.forEach((e) => importsUsed.has(e.name.text) && named.push(e.getText(sf)));
    if (named.length) parts.push(`{ ${named.join(', ')} }`);
    if (parts.length) importLines.push(`import ${parts.join(', ')} from '${relSpec(file, imp.moduleSpecifier.text, out)}';`);
  }
  const stableNames = [...free].filter(([, f]) => f.mode === 'stable').map(([n]) => n).sort();
  const liveNames = [...free].filter(([, f]) => f.mode === 'live').map(([n]) => n).sort();
  const banner = `// Extracted from ${path.basename(file)} (${fnName}) by tools/agent/module-split.mjs factory.\n`
    + `// Closure inputs: stable = destructured once; live = read through ${ctxName} getters so reassignments stay visible.\n`;
  const moduleText = banner + (importLines.length ? importLines.join('\n') + '\n' : '') + '\n'
    + `export function ${name}(${ctxName}) {\n`
    + (stableNames.length ? `  const { ${stableNames.join(', ')} } = ${ctxName};\n` : '')
    + (liveNames.length ? `  // live: ${liveNames.join(', ')}\n` : '')
    + '\n' + gText.trimEnd() + '\n\n'
    + `  return { ${exportsList.sort().join(', ')} };\n}\n`;
  // Replacement inside the closure.
  const inst = `${name.replace(/^create/, '').replace(/^./, (c) => c.toLowerCase())}Section`;
  const getters = [...free].map(([n, f]) => `get ${n}() { return ${n}; }` + (f.setter ? `, set ${n}(v) { ${n} = v; }` : ''));
  const first = moved[0];
  const ind = /[ \t]*$/.exec(sf.text.slice(0, first.getStart()))[0];
  const lead = /^\s*/.exec(sf.text.slice(ownStart(sf, first), first.getStart()))[0];
  let repl = `${lead}// Moved to ${path.relative(path.dirname(file), out).split(path.sep).join('/')} (${moved.length} declarations; ${keptInRange} stateful statements stay here in order). Created lazily.\n`
    + `${ind}var ${inst}$;\n`
    + `${ind}function ${inst}() {\n${ind}  return (${inst}$ ??= ${name}({\n`
    + getters.map((g) => `${ind}    ${g},\n`).join('')
    + `${ind}  }));\n${ind}}\n`
    + exportsList.filter((e) => !valueExports.has(e)).sort().map((e) => `${ind}function ${e}() { return ${inst}().${e}.apply(this, arguments); }\n`).join('');
  repl = repl.trimEnd();
  const relOut = path.relative(path.dirname(file), out).split(path.sep).join('/');
  const outerEdits = moved.map((st, i) => {
    const run = runOf.get(st);
    const keep = splitMarkers(sf, st).markers.map((m) => '\n' + m).join('');
    const a0 = ownStart(sf, st);
    if (i === 0) return [a0, ownEnd(sf, st), keep + repl];
    if (run !== runOf.get(moved[i - 1])) return [a0, ownEnd(sf, st), `${keep}\n${ind}// ‹${run}› ${relOut}: declarations that were here moved with the section above`];
    return [a0, ownEnd(sf, st), keep];
  });
  for (const { id, sym } of outsideUses) {
    const n = info.get(sym).name;
    if (!valueExports.has(n)) continue;
    const shorthand = ts.isShorthandPropertyAssignment(id.parent) && id.parent.name === id;
    outerEdits.push([id.getStart(), id.getEnd(), shorthand ? `${n}: ${inst}().${n}` : `${inst}().${n}`]);
  }
  let src = sf.text;
  for (const [a, b, s] of outerEdits.sort((x, y) => y[0] - x[0])) src = src.slice(0, a) + s + src.slice(b);
  // Import the factory and drop imports the source no longer needs.
  const outSpec = relSpec(file, './' + path.relative(path.dirname(file), out).split(path.sep).join('/'), file);
  let s2 = parse(file, src);
  const remaining = new Set();
  for (const st of s2.statements) if (!ts.isImportDeclaration(st)) references(st).forEach((r) => remaining.add(r));
  const iedits = [];
  for (const st of s2.statements) {
    if (!ts.isImportDeclaration(st) || !st.importClause) continue;
    const c = st.importClause; const nb = c.namedBindings;
    const locals = [];
    if (c.name) locals.push(c.name.text);
    if (nb && ts.isNamespaceImport(nb)) locals.push(nb.name.text);
    if (nb && ts.isNamedImports(nb)) nb.elements.forEach((e) => locals.push(e.name.text));
    const drop = (l) => importsUsed.has(l) && !remaining.has(l);
    if (locals.every(drop)) { iedits.push([st.getStart(s2), st.getEnd() + (src[st.getEnd()] === '\n' ? 1 : 0), '']); continue; }
    if (nb && ts.isNamedImports(nb) && nb.elements.some((e) => drop(e.name.text))) {
      iedits.push([nb.getStart(s2), nb.getEnd(), `{ ${nb.elements.filter((e) => !drop(e.name.text)).map((e) => e.getText(s2)).join(', ')} }`]);
    }
  }
  for (const [a, b, s] of iedits.sort((x, y) => y[0] - x[0])) src = src.slice(0, a) + s + src.slice(b);
  s2 = parse(file, src);
  const last = [...s2.statements].filter(ts.isImportDeclaration).pop();
  const at = last ? last.getEnd() : 0;
  src = src.slice(0, at) + `\nimport { ${name} } from '${outSpec}';` + src.slice(at);
  for (const [p, t] of [[out, moduleText], [file, src]]) {
    const diag = parse(p, t).parseDiagnostics;
    if (diag.length) {
      const at = diag[0].start;
      throw Error(`parse error in ${p}: ${diag[0].messageText} near «${t.slice(Math.max(0, at - 80), at + 40).replace(/\n/g, '⏎')}»`);
    }
  }
  if (!dry) { fs.writeFileSync(out, moduleText); fs.writeFileSync(file, src); }
  console.log(`${dry ? '[dry] ' : ''}${file}:${fromLine}-${toLine} -> ${out} (${moduleText.split('\n').length - 1} lines; exports ${exportsList.length}; stable ${stableNames.length}; live ${liveNames.length})`);
  return { out, lines: moduleText.split('\n').length - 1, exports: exportsList.length, kept: keptInRange };
}

export { analyze, extract, factory, hoist };

const isMain = process.argv[1] && path.resolve(process.argv[1]) === new URL(import.meta.url).pathname;
const [cmd, file, ...rest] = isMain ? process.argv.slice(2) : [];
const opt = (k) => { const i = rest.indexOf(k); return i < 0 ? undefined : rest[i + 1]; };
if (cmd === 'analyze' && file) analyze(file);
else if (cmd === 'factory' && file && opt('--fn') && opt('--lines') && opt('--name') && opt('--out')) {
  const [a, b] = opt('--lines').split('-').map(Number);
  factory(file, opt('--fn'), a, b, opt('--name'), opt('--out'), { dry: rest.includes('--dry') });
} else if (cmd === 'hoist' && file && opt('--fn'))hoist(file, opt('--fn'), { dry: rest.includes('--dry') });
else if (cmd === 'extract' && file && opt('--to') && opt('--names')) {
  extract(file, opt('--to'), opt('--names').split(',').map((s) => s.trim()).filter(Boolean), { closure: rest.includes('--closure'), dry: rest.includes('--dry') });
} else if (isMain) {
  console.error('usage: module-split.mjs analyze <file> | extract <file> --to <new> --names a,b [--closure] [--dry]');
  process.exit(2);
}
