// Extracted from cinema.js (createCinema) by tools/agent/module-split.mjs factory.
// Closure inputs: stable = destructured once; live = read through ctx getters so reassignments stay visible.
import { report as reportUpdate } from '../../lib/update-engine.js';

export function createCinemaUpdateProbes(ctx) {

  // ───────────── مجسّات Update Engine ─────────────
  // المسلسل: حلقاته التي عُرضت (بتاريخ عرضها). الفيلم: «توفّر» حين نجده في
  // المصادر العربية وهو حديث. والخادم يقرّر: أول مرة خط أساس بلا أحداث.

  function senseSeries(m) {
    if (m.type !== 'series' || !m.seasons) return;
    const now = Date.now();
    const units = m.seasons
      .filter((s) => s.n > 0)
      .flatMap((s) => s.episodes.filter((e) => e.released && e.released <= now).map((e) => ({ season: s.n, number: e.n, publishedAt: e.released })))
      .sort((a, b) => b.season - a.season || b.number - a.number)
      .slice(0, 40);
    if (units.length) reportUpdate({ work: `cinema:${m.id}`, section: 'cinema', kind: 'episode', title: m.title, cover: m.poster ?? null, source: { s: 'cinemeta' }, units });
  }

  // ‹2› stateful statements in between stay in cinema.js
  // ذاكرة السيرفرات على الجهاز: ما فشل مؤخرًا يُجرَّب أخيرًا (سبعة أيام)
  const FAIL_KEY = 'vantara.cinema.serverFails.v1';

  const serverKey = (r) => `${r.sourceId}|${r.server ?? r.code}`;

  return { FAIL_KEY, senseSeries, serverKey };
}
