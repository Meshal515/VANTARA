/** نصوص التطبيق بفصحى سهلة (أمر المالك، 30 ديسمبر 2026): كلمة عامية في نص يراه المستخدم تُسقط هذا الاختبار باسمها ومكانها. */
import { readFileSync, readdirSync } from 'node:fs';
import { expect, it } from 'vitest';

const WORDS = 'وين|اللي|تحط|نحط|حطه|ليش|وش|ايش|إيش|شلون|تقدر|نقدر|يقدر|بعدين|الحين|دحين|كذا|عشان|علشان|مب|مو|مافيه|(?<!بكل )ما فيه|ما عندك|ما عندي|ما لقينا|ما لقيت|ما وصلنا|ما قدرنا|ما قدرت|يرجّع|شوف|تشوف|تبي|تبغى|لسا|لسه|برضو|كمان|يله|يلا|زي|هذي|ذاك|النت|إيميل|انشال|انفتح|ينفتح|تسوي|نسوي|شوي|شي|[لبعو]?هال[\\u0621-\\u064a]{3,}|الجاي|الجاية|خلص|خلّص|خلصت|خلّصت|ما قدر|ما تقدر|مرة وحدة|وحدة وحدة|أبغى|ابغى|كيفك|توّه|توها|بس|حق|حقك|حقي|جوا|برا|طلعت|طاح|طاحت|دوّر|لقينا|لقيت';
const DIALECT = new RegExp(`(?<![\\u0621-\\u0652])(?:${WORDS})(?![\\u0621-\\u0652])`, 'u');
/** تعليمات للنموذج تذكر العامية لتمنعها. */
const PROMPTS = new Set(['lib/luna-core.js']);

it('لا عامية في نصوص الواجهة', () => {
  const root = new URL('../', import.meta.url).pathname;
  const files = readdirSync(root, { recursive: true }).map(String).filter((f) => f.endsWith('.js') && !/\.test\.|server-bundle|node_modules|test-support/.test(f) && !PROMPTS.has(f));
  expect(files.length).toBeGreaterThan(300);
  const found = [];
  for (const f of files) {
    const code = readFileSync(root + f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' ')).replace(/(^|[\s;{}(,])\/\/[^\n]*/g, '$1');
    code.split('\n').forEach((line, i) => { for (const [text] of line.matchAll(/'(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"|`[^`]*`|>[^<]+</g)) if (DIALECT.test(text)) found.push(`${f}:${i + 1} ${text.slice(0, 80)}`); });
  }
  expect(found).toEqual([]);
});
