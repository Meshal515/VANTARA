// Source-text view for tests that inspect production code by text (slices, greps, new Function).
//
// tools/agent/module-split.mjs moves closure sections into section modules and leaves a
// lazy wrapper behind. featureSource() reads the real files and re-inlines every moved
// section at its wrapper, undoing only the mechanical rewrites (`ctx.name` → `name`,
// `section().value` → `value`). Tests therefore keep asserting on the exact production
// text; nothing here is a copy that could drift from the shipped code.
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const WRAPPER = /^([ \t]*)\/\/ Moved to (\S+) \(\d+ declarations;[^\n]*\n\1var (\w+)\$;\n\1function \3\(\) \{\n[\s\S]*?\n\1\}\n((?:\1function \w+\(\) \{ return \3\(\)\.\w+\.apply\(this, arguments\); \}\n)*)/gm;

function sectionBody(text) {
  const ctxName = /read through (\S+) getters/.exec(text)?.[1] ?? 'ctx';
  const open = text.indexOf('\nexport function ');
  const start = text.indexOf('\n', text.indexOf('{\n', open) + 1);
  let body = text.slice(start + 1, text.lastIndexOf('\n  return {'));
  body = body.replace(/^  const \{[^\n]*\} = [^\n]*;\n/, '').replace(/^  \/\/ live: [^\n]*\n/, '').replace(/^\n/, '');
  const esc = ctxName.replace(/\$/g, '\\$');
  body = body.replace(new RegExp(`\\b(\\w+): ${esc}\\.\\1\\b(?![\\w$(.\\[])`, 'g'), '$1');
  body = body.replace(new RegExp(`(?<![\\w$])(?<!(?<!\\.\\.)\\.)${esc}\\.(\\w+)`, 'g'), '$1');
  const imports = text.split('\n').filter((l) => l.startsWith('import ')).join('\n');
  return { body: body.trimEnd() + '\n', imports };
}

export function featureSource(url) {
  const file = url instanceof URL ? fileURLToPath(url) : String(url);
  let text = readFileSync(file, 'utf8');
  const imports = [];
  const later = [];
  text = text.replace(WRAPPER, (_all, indent, rel, inst) => {
    const section = sectionBody(readFileSync(resolve(dirname(file), rel), 'utf8'));
    imports.push(section.imports);
    // Runs 2…n go back to their order markers (`// ‹n› rel: …`) further down the closure.
    const runs = section.body.split(/^  \/\/ ‹(\d+)› [^\n]*\n/m);
    for (let i = 1; i < runs.length; i += 2) later.push({ rel, run: runs[i], body: runs[i + 1] });
    return runs[0];
  });
  for (const { rel, run, body } of later) {
    const marker = new RegExp(`\\n[ \\t]*// ‹${run}› ${rel.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')}: [^\\n]*`);
    if (!marker.test(text)) throw Error(`order marker ‹${run}› for ${rel} missing in ${file}`);
    text = text.replace(marker, () => '\n' + body.trimEnd());
  }
  for (const m of text.matchAll(/^[ \t]*\/\/ Moved to (\S+) /gm)) throw Error(`unparsed section wrapper for ${m[1]} in ${file}`);
  // Value exports read through the section accessor anywhere in the file.
  text = text.replace(/\b(\w+Section)\(\)\.(\w+)/g, '$2');
  return imports.filter(Boolean).join('\n') + (imports.length ? '\n' : '') + text;
}
