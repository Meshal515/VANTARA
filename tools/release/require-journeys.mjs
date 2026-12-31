/**
 * شرط المالك (31 ديسمبر 2026): لا خادم ولا Stable قبل أن ينجح محاكي أندرويد كاملًا على النسخة نفسها.
 * يقرأ فحص «APK journeys gate» لهذا الـSHA، وينتظره إن كان يعمل. أي سقوط يوقف النشر، وغيابه يوقفه أيضًا.
 * التشخيص والتشغيل الجزئي لا يكتبان هذا الفحص (apk-journeys.yml)، فلا يُحسب نجاح ناقص نجاحًا.
 */
import { pathToFileURL } from 'node:url';

export const GATE = 'APK journeys gate';

/**
 * حكم واحد من فحوص الـSHA. آخر تشغيل هو الذي يُحكم به: إعادة ناجحة لسقوط سابق تُقبل، وسقوط بعد نجاح يوقف. وتشغيل كامل بدأ بعد
 * آخر حكم (مثلًا على main) يُنتظر: فحص القفل لا يظهر في GitHub قبل أن تنتهي أجزاؤه.
 */
export function verdict(runs) {
  const ours = runs.filter((r) => r.app?.slug === 'github-actions');
  const own = ours.filter((r) => r.name === GATE).sort((a, b) => b.id - a.id);
  const newer = ours.filter((r) => /^journeys \(\d+\/3\)$/.test(r.name) && r.id > (own[0]?.id ?? 0));
  if (newer.length) return newer.some((r) => r.status === 'completed' && r.conclusion !== 'success') ? 'failed' : 'running';
  if (!own.length) return 'missing';
  if (own[0].status !== 'completed') return 'running';
  return own[0].conclusion === 'success' ? 'passed' : 'failed';
}

/** @returns {Promise<'passed'>} وإلا يرمي بالسبب. */
export async function requireJourneys({ read, minutes = 50, everyMs = 30_000, missingMinutes = 12, now = Date.now, wait = (ms) => new Promise((r) => setTimeout(r, ms)), log = console.log }) {
  const started = now();
  let last = '';
  for (;;) {
    const state = verdict(await read());
    if (state !== last) log(`المحاكي على هذه النسخة: ${state}`);
    last = state;
    if (state === 'passed') return state;
    if (state === 'failed') throw new Error('سقطت رحلات المحاكي على هذه النسخة: النشر موقوف');
    const spent = (now() - started) / 60_000;
    if (state === 'missing' && spent >= missingMinutes) throw new Error('لا تشغيل كامل للمحاكي على هذه النسخة: النشر موقوف');
    if (spent >= minutes) throw new Error('لم ينته المحاكي في وقته: النشر موقوف');
    await wait(everyMs);
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { GITHUB_REPOSITORY: repo, GH_TOKEN: token } = process.env, sha = process.argv[2];
  if (!/^[0-9a-f]{40}$/.test(sha ?? '') || !repo || !token) { console.error('usage: GH_TOKEN GITHUB_REPOSITORY require-journeys.mjs <sha>'); process.exit(2); }
  const readPage = async (page) => {
    const res = await fetch(`https://api.github.com/repos/${repo}/commits/${sha}/check-runs?per_page=100&filter=all&page=${page}`, { headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json' } });
    if (!res.ok) throw new Error(`GitHub ${res.status}`);
    return (await res.json()).check_runs ?? [];
  };
  const read = async () => { const out = []; for (let page = 1; page <= 10; page++) { const some = await readPage(page); out.push(...some); if (some.length < 100) break; } return out; };
  await requireJourneys({ read }).catch((e) => { console.error(String(e?.message ?? e)); process.exit(1); });
}
