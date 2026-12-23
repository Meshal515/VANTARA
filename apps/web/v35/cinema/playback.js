// Extracted from cinema.js (createCinema) by tools/agent/module-split.mjs factory.
// Closure inputs: stable = destructured once; live = read through ctx getters so reassignments stay visible.
import { displayTitle } from '../../lib/cinema-meta.js';
import { createUsageLedger } from '../usage-ledger.js';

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

  let ledger = null;
  const ledgerOf = () => {
    if (!ledger) { ledger = createUsageLedger({ sync: deps.sync, account: currentUser(), scope: 'cinema' }); ledger.recover(); }
    return ledger;
  };
  /** `final`: أُغلق المشغّل أو بدأ غيره، فيُرسل ما جُمع. */
  function flushWatch({ final = false } = {}) {
    if (!deps.sync) return;
    const cur = ctx.state.playing;
    if (cur && cur.userId === currentUser() && clock.acc >= 1000) {
      const ms = Math.round(clock.acc);
      const day = new Date().toISOString().slice(0, 10);
      const seriesRef = `cinema:${cur.key}`;
      ledgerOf().add(`day:${day}`, 'usage.watch', { section: 'cinema', day }, ms);
      ledgerOf().add(seriesRef, 'usage.work', { section: 'cinema', seriesRef, seriesTitle: displayTitle(cur.m), coverUrl: cur.m.poster ?? null }, ms);
      clock.acc = 0;
    } else if (cur && cur.userId !== currentUser()) clock.acc = 0;
    if (final) ledger?.leave();
  }

  return { clock, completeOnce, flushWatch };
}
