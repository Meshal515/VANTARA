import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';
import { ARTISTS, FONTS, LIBRARIES, SERVICES, SOURCE_URL } from './credits.js';
import { MARKS } from '../v35/settings/rights-marks.js';

const ROOT = fileURLToPath(new URL('../../../', import.meta.url)), read = (f) => readFileSync(`${ROOT}${f}`, 'utf8');
const all = [...SERVICES, ...LIBRARIES.flatMap((g) => g.items), ...ARTISTS], said = [...all.map((x) => x.name), ...FONTS, 'comic-text-detector'].join(' ').toLowerCase();

it('كل مكوّن في NOTICE.md مذكور في «الحقوق والتراخيص»', () => {
  const rows = read('NOTICE.md').split('## رسوم المعاينة')[0].split('\n').filter((l) => l.startsWith('| ') && !/^\| (المكوّن|---)/.test(l)).map((l) => l.split(' | ')[0]);
  // ما ليس اسم مكوّن: أسماء ملفات وأوصاف وأرقام نسخ
  const not = /^(VANTARA|Suwayomi-Server\.jar|Apache|BSD|MIT|GPL|MPL|CC0|VT|JVM|JRE|OFL|SHA|AGPL|npm|library-jvm|world\.lock|userData|lama-manga|PP-OCRv\d|ModelStore\.kt|apps|tools|SIL|Suwayomi$|v?[\d.]+$)/i;
  const names = rows.flatMap((r) => r.replace(/`[^`]*`/g, '').match(/[A-Za-z][A-Za-z0-9.+-]*(?: (?:[A-Z][A-Za-z]*|\d+(?= )))*/g) ?? []).filter((n) => n.length > 2 && !not.test(n));
  expect(names.length).toBeGreaterThan(50);
  expect([...new Set(names.map((n) => n.replace(/[.,]+$/, '')))].filter((n) => !not.test(n) && !said.includes(n.toLowerCase())).join(' | ')).toBe('');
});

// لا ندّعي ما لا نستعمله، ولا نستعمل ما لا نذكره: كل خدمة لها أثر في الكود
it('كل خدمة مذكورة مستعملة في الكود فعلًا', () => {
  const trace = { anilist: 'graphql.anilist.co', myanimelist: 'api.jikan.moe', trakt: 'api.trakt.tv', mangadex: 'api.mangadex.org', kitsu: 'kitsu.io', anizip: 'api.ani.zip', aniskip: 'api.aniskip.com', stremio: 'v3-cinemeta.strem.io', imdb: 'imdbRating', tmdb: 'image.tmdb.org', tvdb: 'artworks.thetvdb.com', wikidata: 'query.wikidata.org', opensubtitles: 'opensubtitles-v3.strem.io', openai: 'api.openai.com', deepseek: 'api.deepseek.com', cloudflare: 'api.cloudflare.com' };
  expect(Object.keys(trace).sort()).toEqual(SERVICES.map((s) => s.id).sort());
  for (const [id, mark] of Object.entries(trace)) expect(Number(execFileSync('git', ['grep', '-l', '-F', mark, '--', 'apps/web/lib', 'apps/web/v35', 'apps/web/desktop', 'services'], { cwd: ROOT, encoding: 'utf8' }).split('\n').filter((f) => f && !/test|credits/.test(f)).length), id).toBeGreaterThan(0);
});

it('لكل اسم رابط آمن ووصف أو رخصة، والشعارات لأصحابها، ومصدر الكود مفتوح', () => {
  for (const x of all) { expect(x.url, x.name).toMatch(/^https:\/\//); expect(Boolean(x.use || x.license), x.name).toBe(true); }
  expect(Object.keys(MARKS).filter((k) => !SERVICES.some((s) => s.id === k))).toEqual([]);
  expect(SOURCE_URL).toMatch(/^https:\/\/github\.com\//);
});
