// متغيرات CSS تفشل بصمت: دائرة بين متغيّرين، أو متغيّر لا يعرّفه أحد، تُسقط السطر كله بلا خطأ. ضاع هامش «اكتشف» على الكمبيوتر
// هكذا ونُشر على ويندوز (31 ديسمبر 2026): ‎--gutter ← --dw-g ← --gutter.
import { readFileSync, readdirSync } from 'node:fs';
import { expect, it } from 'vitest';

const WEB = new URL('../', import.meta.url);
const files = readdirSync(WEB, { recursive: true }).map(String).filter((f) => !/server-bundle|node_modules|\.test\./.test(f));
const read = (f) => readFileSync(new URL(f, WEB), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const css = files.filter((f) => f.endsWith('.css')).map((f) => [f, read(f)]);
const code = files.filter((f) => /\.(?:m?js|html)$/.test(f)).map((f) => read(f)).join('\n');

it('لا متغيّران يعرّف كل منهما الآخر', () => {
  const uses = new Map();
  for (const [f, s] of css) for (const [, body] of s.matchAll(/\{([^{}]*)\}/g)) for (const [, name, value] of body.matchAll(/(--[\w-]+)\s*:\s*([^;]+)/g)) for (const [, other] of value.matchAll(/var\((--[\w-]+)/g)) uses.set(`${name} ${other}`, f);
  const loops = [...uses.keys()].filter((k) => { const [a, b] = k.split(' '); return a <= b && uses.has(`${b} ${a}`); }).map((k) => `${k}: ${uses.get(k)}`);
  expect(loops).toEqual([]);
});
it('كل متغيّر يُستعمل بلا بديل معرّف في مكان ما', () => {
  const known = new Set([...css.map(([, s]) => s), code].flatMap((s) => [...s.matchAll(/(--[\w-]+)['"`]?\s*[:,\]]/g)].map((m) => m[1])));
  for (const [, s] of css) for (const [, name] of s.matchAll(/@property\s+(--[\w-]+)/g)) known.add(name);
  const lost = new Map();
  for (const [f, s] of css) for (const [, name] of s.matchAll(/var\((--[\w-]+)\)/g)) if (!known.has(name)) lost.set(name, f);
  expect([...lost]).toEqual([]);
});
