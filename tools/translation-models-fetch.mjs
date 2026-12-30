/** ينزّل نماذج الترجمة كما يطلبها التطبيق نفسه (ModelStore.kt) ويتحقق من بصمة كل ملف: `node tools/translation-models-fetch.mjs <dir>` */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const out = process.argv[2];
if (!out) throw new Error('usage: translation-models-fetch.mjs <dir>');
const kotlin = readFileSync(new URL('../android/app/src/main/kotlin/com/vantara/plugins/translation/ModelStore.kt', import.meta.url), 'utf8');
const host = /const val HF = "([^"]+)"/.exec(kotlin)[1];
const specs = [...kotlin.matchAll(/Spec\("(\w+)",\s*"([^"]+)",\s*"([0-9a-f]{64})",\s*"([^"]+)"/g)].map(([, name, url, sha256, file]) => ({ name, url: url.replace('$HF', host), sha256, file }));
if (specs.length < 5) throw new Error(`read only ${specs.length} models from ModelStore.kt`);
mkdirSync(out, { recursive: true });
await Promise.all(specs.map(async ({ name, url, sha256, file }) => {
  let bytes;
  for (let attempt = 1; !bytes; attempt += 1) {
    try {
      const response = await fetch(url);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      bytes = Buffer.from(await response.arrayBuffer());
    } catch (error) {
      if (attempt === 4) throw new Error(`${name}: ${error.message}`);
      await new Promise((resolve) => { setTimeout(resolve, 2000 * 2 ** attempt); });
    }
  }
  if (createHash('sha256').update(bytes).digest('hex') !== sha256) throw new Error(`${name}: sha256 mismatch`);
  writeFileSync(join(out, file), bytes);
  console.log(`${name} ${bytes.length}`);
}));
