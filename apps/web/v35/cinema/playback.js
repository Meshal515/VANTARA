// Extracted from cinema.js (createCinema) by tools/agent/module-split.mjs factory.
// Closure inputs: stable = destructured once; live = read through ctx getters so reassignments stay visible.
import { displayTitle } from '../../lib/cinema-meta.js';

export function createCinemaPlayback(ctx) {
  const { currentUser, deps, descriptor, me } = ctx;
  // live: state, sync

  const completed = new Set();

  function completeOnce(m, season, n) {
    const k = `${me()}:${m.id}:${season ?? 0}:${n}`;
    if (!me() || completed.has(k)) return;
    completed.add(k);
    ctx.sync?.enqueue('episode.complete', { ...descriptor(m), episode: m.type === 'movie' ? 1 : n, ...(m.type === 'movie' ? { movie: true } : { season }) });
  }

  // الوقت: المشغّل الأصلي الحديث يحتسبه بنفسه للسينما؛ وإلا نحتسبه هنا من التقدّم
  const clock = { pos: null, at: null, acc: 0 };

  function flushWatch() {
    const cur = ctx.state.playing;
    if (!cur || clock.acc < 1000) return;
    if (cur.userId !== currentUser()) {
      clock.acc = 0;
      return;
    }
    const ms = Math.round(clock.acc);
    deps.sync?.enqueue('usage.watch', { section: 'cinema', day: new Date().toISOString().slice(0, 10), activeMs: ms });
    deps.sync?.enqueue('usage.work', { section: 'cinema', seriesRef: `cinema:${cur.key}`, seriesTitle: displayTitle(cur.m), coverUrl: cur.m.poster ?? null, activeMs: ms });
    clock.acc = 0;
  }

  return { clock, completeOnce, flushWatch };
}
