// بذرة «اكتشف»: قوائم حقيقية من AniList وCinemeta وقت البناء، تُشحن مع التطبيق وتُعرض حين يرفض المصدر قبل أول فتح ناجح.
// بلا صور ولا وصف: روابط الأغلفة وحدها. مشهد السينما يُبنى من رقم العمل عند القراءة (official-art.js). تُحدَّث بتشغيلها: NODE_USE_ENV_PROXY=1 node tools/build-discover-seed.mjs
import { writeFile } from 'node:fs/promises';
import { loadFeed } from '../apps/web/lib/discover-feed.js';

const feed = await loadFeed({ storage: null, force: true });
if (feed.partial) throw new Error('مصدر لم يرد: البذرة لا تُكتب ناقصة');
const slim = ({ kind, ref, n, type, title, cover, small, wide, logo, genres, score, year, form, count, popularity }) =>
  Object.fromEntries(Object.entries({ kind, ref, n, type, title, cover, small: small === cover ? undefined : small, wide: kind === 'cinema' ? undefined : wide, logo, genres: (genres ?? []).slice(0, 3), score, year, form, count, popularity }).filter(([, v]) => v != null));
const lists = Object.fromEntries(Object.entries(feed).filter(([k, v]) => Array.isArray(v) && k !== 'aired').map(([k, v]) => [k, v.slice(0, 12).map(slim)]));
const day = new Date(feed.at).toISOString().slice(0, 10);
await writeFile(new URL('../apps/web/lib/discover-seed.js', import.meta.url), `/** مولّد في ${day} بأداة tools/build-discover-seed.mjs: لا يُعدَّل بيد. */\nexport const SEED = ${JSON.stringify({ v: 1, at: 0, partial: true, faces: feed.faces, ...lists })};\n`);
console.log(Object.entries(lists).map(([k, v]) => `${k} ${v.length}`).join(' · '), '· مشاهد', Object.keys(feed.faces ?? {}).length);
