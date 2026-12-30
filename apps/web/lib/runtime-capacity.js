const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, Number(n) || 0));
const ewma = (prev, next, alpha = 0.22) => next > 0 ? (prev > 0 ? prev * (1 - alpha) + next * alpha : next) : prev;
const hasNumber = value => value !== null && value !== undefined && Number.isFinite(Number(value));

export const S23_SAFE_OPERATING_ENVELOPE = Object.freeze({
  thermal: Object.freeze({ coolMax: 1, warm: 2, severe: 3, critical: 4 }),
  heap: Object.freeze({ softFallbackMb: 160, hardFallbackMb: 220, softRatio: 0.55, hardRatio: 0.72 }),
  networkMax: 6,
});

export function createRuntimeCapacityController({ now = () => Date.now(), envelope = S23_SAFE_OPERATING_ENVELOPE } = {}) {
  const listeners = new Set();
  const networkWaiters = [];
  const heapSamples = [];
  const decisions = [];
  const state = {
    thermal: 0, heapMb: 0, heapLimitMb: 0, nativeHeapMb: 0, availMemMb: 0, totalMemMb: 0, lowMemoryThresholdMb: 0, lowMemory: false,
    gcCount: 0, gcTimeMs: 0, blockingGcCount: 0, blockingGcTimeMs: 0, blockingGcDelta: 0, blockingGcTimeDeltaMs: 0,
    lunaMs: 12_700, analyzeMs: 4_000, renderMs: 5_100, networkActive: 0, networkPending: 0,
    grade: 0, healthySamples: 0, lastGradeChange: now(), sequence: 0,
    reason: 'startup', limits: null,
  };

  const heapThresholds = () => {
    const limit = Number(state.heapLimitMb) || 0;
    const soft = limit > 0 ? Math.max(144, limit * envelope.heap.softRatio) : envelope.heap.softFallbackMb;
    const hard = limit > 0 ? Math.max(184, limit * envelope.heap.hardRatio) : envelope.heap.hardFallbackMb;
    return { soft, hard };
  };

  const heapSlope = () => heapSamples.length < 3 ? 0 : (heapSamples.at(-1) - heapSamples[0]) / Math.max(1, heapSamples.length - 1);

  function rawGrade() {
    const { soft, hard } = heapThresholds();
    const ramRatio = state.totalMemMb > 0 ? state.availMemMb / state.totalMemMb : 1;
    const thresholdRatio = state.lowMemoryThresholdMb > 0 ? state.availMemMb / state.lowMemoryThresholdMb : Infinity;
    let grade = 0;
    if (state.thermal >= envelope.thermal.warm || state.heapMb >= soft || thresholdRatio <= 1.5 || ramRatio < 0.08 || state.blockingGcDelta >= 2 || state.blockingGcTimeDeltaMs >= 100) grade = 1;
    if (state.thermal >= envelope.thermal.severe || state.heapMb >= hard * 0.9 || thresholdRatio <= 1.15 || ramRatio < 0.04) grade = 2;
    if (state.thermal >= envelope.thermal.critical || state.lowMemory || state.heapMb >= hard) grade = 3;
    if (heapSlope() >= 6 && state.heapMb >= soft * 0.8) grade = Math.max(grade, 1);
    return grade;
  }

  function reasonFor(grade) {
    const { soft, hard } = heapThresholds();
    const reasons = [];
    if (state.thermal >= 2) reasons.push(`thermal:${state.thermal}`);
    if (state.lowMemory) reasons.push('lowMemory');
    if (state.heapMb >= hard) reasons.push(`heap-hard:${Math.round(state.heapMb)}MB`);
    else if (state.heapMb >= soft) reasons.push(`heap-soft:${Math.round(state.heapMb)}MB`);
    if (heapSlope() >= 6) reasons.push(`heap-rise:${heapSlope().toFixed(1)}MB/sample`);
    const ramRatio = state.totalMemMb > 0 ? state.availMemMb / state.totalMemMb : 1;
    const thresholdRatio = state.lowMemoryThresholdMb > 0 ? state.availMemMb / state.lowMemoryThresholdMb : Infinity;
    if (thresholdRatio <= 1.5) reasons.push(`ram-threshold:${thresholdRatio.toFixed(2)}x`);
    else if (ramRatio < 0.08) reasons.push(`ram-headroom:${Math.round(ramRatio * 100)}%`);
    if (state.blockingGcDelta >= 2 || state.blockingGcTimeDeltaMs >= 100) reasons.push(`blocking-gc:+${state.blockingGcDelta}/${Math.round(state.blockingGcTimeDeltaMs)}ms`);
    if (!reasons.length && state.lunaMs >= 15_000) reasons.push(`luna-slow:${Math.round(state.lunaMs)}ms`);
    return reasons.length ? reasons.join(',') : (grade ? `pressure:${grade}` : 'green');
  }

  /** نداءات Luna معًا. الدفء لا يخفضها: الشبكة لا تسخّن الجهاز كالكشف، والمخفوض وقت لا حرارة. */
  const policyFor = () => ({ network: state.thermal >= 5 ? 1 : [envelope.networkMax, envelope.networkMax, 3, 2][state.grade] });

  function emitDecision(force = false) {
    const limits = policyFor();
    const reason = reasonFor(state.grade);
    const key = JSON.stringify([state.grade, limits, reason]);
    const prev = decisions.at(-1)?.key;
    state.limits = limits;
    state.reason = reason;
    if (force || key !== prev) {
      state.sequence += 1;
      decisions.push({ key, at: now(), sequence: state.sequence, grade: state.grade, reason, limits: { ...limits } });
      if (decisions.length > 64) decisions.shift();
      for (const fn of listeners) { try { fn(); } catch {} }
      pumpNetwork();
    }
  }

  function updateGrade({ healthyObservation = false } = {}) {
    const wanted = rawGrade();
    if (wanted > state.grade) {
      state.grade = wanted; state.healthySamples = 0; state.lastGradeChange = now(); emitDecision(true); return;
    }
    if (wanted < state.grade && healthyObservation) {
      state.healthySamples += 1;
      if (state.healthySamples >= 3 && now() - state.lastGradeChange >= 1_500) {
        state.grade -= 1; state.healthySamples = 0; state.lastGradeChange = now(); emitDecision(true); return;
      }
    } else if (wanted >= state.grade) state.healthySamples = 0;
    emitDecision();
  }

  function observePerf(perf, stage = 'native') {
    if (!perf || typeof perf !== 'object') return;
    if (hasNumber(perf.thermal)) state.thermal = Number(perf.thermal);
    if (hasNumber(perf.heapMb)) state.heapMb = Number(perf.heapMb);
    if (hasNumber(perf.heapLimitMb)) state.heapLimitMb = Number(perf.heapLimitMb);
    if (hasNumber(perf.nativeHeapMb)) state.nativeHeapMb = Number(perf.nativeHeapMb);
    if (hasNumber(perf.availMemMb)) state.availMemMb = Number(perf.availMemMb);
    if (hasNumber(perf.totalMemMb)) state.totalMemMb = Number(perf.totalMemMb);
    if (hasNumber(perf.lowMemoryThresholdMb)) state.lowMemoryThresholdMb = Number(perf.lowMemoryThresholdMb);
    if (typeof perf.lowMemory === 'boolean') state.lowMemory = perf.lowMemory;
    const nextGcCount = hasNumber(perf.gcCount) ? Number(perf.gcCount) : NaN;
    const nextGcTime = hasNumber(perf.gcTimeMs) ? Number(perf.gcTimeMs) : NaN;
    const nextBlockingCount = hasNumber(perf.blockingGcCount) ? Number(perf.blockingGcCount) : NaN;
    const nextBlockingTime = hasNumber(perf.blockingGcTimeMs) ? Number(perf.blockingGcTimeMs) : NaN;
    state.blockingGcDelta = Number.isFinite(nextBlockingCount) && state.blockingGcCount > 0 ? Math.max(0, nextBlockingCount - state.blockingGcCount) : 0;
    state.blockingGcTimeDeltaMs = Number.isFinite(nextBlockingTime) && state.blockingGcTimeMs > 0 ? Math.max(0, nextBlockingTime - state.blockingGcTimeMs) : 0;
    if (Number.isFinite(nextGcCount)) state.gcCount = nextGcCount;
    if (Number.isFinite(nextGcTime)) state.gcTimeMs = nextGcTime;
    if (Number.isFinite(nextBlockingCount)) state.blockingGcCount = nextBlockingCount;
    if (Number.isFinite(nextBlockingTime)) state.blockingGcTimeMs = nextBlockingTime;
    if (state.heapMb > 0) { heapSamples.push(state.heapMb); if (heapSamples.length > 8) heapSamples.shift(); }
    const stages = perf.stages ?? {};
    const total = Object.values(stages).reduce((a, b) => a + (Number(b) || 0), 0);
    if (stage === 'analyze' && total > 0) state.analyzeMs = ewma(state.analyzeMs, total);
    if (stage === 'render' && total > 0) state.renderMs = ewma(state.renderMs, total);
    updateGrade({ healthyObservation: true });
  }

  function observeLuna({ latencyMs = 0, status = 200 } = {}) {
    if (latencyMs > 0 && status !== 409) state.lunaMs = ewma(state.lunaMs, latencyMs, 0.25);
    if (status === 429 || status === 503) {
      state.grade = Math.max(state.grade, 1);
      state.healthySamples = 0;
      state.lastGradeChange = now();
    }
    updateGrade({ healthyObservation: status >= 200 && status < 400 });
  }

  /** 0 بارد، 1 دافئ (thermal 2)، 2 ساخن أو ذاكرة ضاغطة. وتيرة عمل الجهاز على كل درجة في translate-line.js. */
  const heat = () => (state.grade >= 2 || state.thermal >= 3 || state.lowMemory ? 2 : state.thermal >= envelope.thermal.warm ? 1 : 0);

  function networkLimit() { return policyFor().network; }

  function pumpNetwork() {
    if (!networkWaiters.length) return;
    networkWaiters.sort((a, b) => Number(b.interactive) - Number(a.interactive) || a.seq - b.seq);
    for (let i = 0; i < networkWaiters.length;) {
      const item = networkWaiters[i];
      const cap = networkLimit() + (item.interactive ? 1 : 0);
      if (state.networkActive >= cap) { i++; continue; }
      networkWaiters.splice(i, 1);
      state.networkPending = networkWaiters.length;
      state.networkActive += 1;
      item.resolve();
    }
  }

  let networkSeq = 0;
  async function withNetworkAdmission(fn, { interactive = false, kind = 'luna' } = {}) {
    await new Promise(resolve => {
      networkWaiters.push({ resolve, interactive: Boolean(interactive), seq: networkSeq++ });
      state.networkPending = networkWaiters.length;
      pumpNetwork();
    });
    const began = now();
    let status = 0;
    try {
      const result = await fn();
      status = Number(result?.status ?? 0);
      return result;
    } finally {
      const latencyMs = Math.max(0, now() - began);
      state.networkActive = Math.max(0, state.networkActive - 1);
      state.networkPending = networkWaiters.length;
      if (kind === 'luna') observeLuna({ latencyMs, status }); else emitDecision();
      pumpNetwork();
    }
  }

  function telemetry() {
    const { soft, hard } = heapThresholds();
    return {
      sequence: state.sequence,
      grade: state.grade,
      reason: state.reason,
      thermal: state.thermal,
      heapMb: Math.round(state.heapMb * 10) / 10,
      heapLimitMb: Math.round(state.heapLimitMb * 10) / 10,
      nativeHeapMb: Math.round(state.nativeHeapMb * 10) / 10,
      heapSoftMb: Math.round(soft),
      heapHardMb: Math.round(hard),
      heapSlopeMb: Math.round(heapSlope() * 10) / 10,
      lowMemory: state.lowMemory,
      availMemMb: Math.round(state.availMemMb),
      totalMemMb: Math.round(state.totalMemMb),
      lowMemoryThresholdMb: Math.round(state.lowMemoryThresholdMb),
      gcCount: state.gcCount,
      gcTimeMs: state.gcTimeMs,
      blockingGcCount: state.blockingGcCount,
      blockingGcTimeMs: state.blockingGcTimeMs,
      blockingGcDelta: state.blockingGcDelta,
      blockingGcTimeDeltaMs: Math.round(state.blockingGcTimeDeltaMs),
      lunaMs: Math.round(state.lunaMs),
      analyzeMs: Math.round(state.analyzeMs),
      renderMs: Math.round(state.renderMs),
      networkActive: state.networkActive,
      networkPending: state.networkPending,
      limits: { ...policyFor() },
      recentDecisions: decisions.slice(-8).map(({ key, ...d }) => d),
    };
  }

  function compactTelemetry() {
    const t = telemetry();
    return {
      sequence: t.sequence, grade: t.grade, reason: t.reason,
      thermal: t.thermal, heapMb: t.heapMb, heapLimitMb: t.heapLimitMb, nativeHeapMb: t.nativeHeapMb,
      heapSoftMb: t.heapSoftMb, heapHardMb: t.heapHardMb, heapSlopeMb: t.heapSlopeMb,
      lowMemory: t.lowMemory, availMemMb: t.availMemMb, totalMemMb: t.totalMemMb, lowMemoryThresholdMb: t.lowMemoryThresholdMb,
      gcCount: t.gcCount, gcTimeMs: t.gcTimeMs,
      blockingGcCount: t.blockingGcCount, blockingGcTimeMs: t.blockingGcTimeMs,
      blockingGcDelta: t.blockingGcDelta, blockingGcTimeDeltaMs: t.blockingGcTimeDeltaMs,
      lunaMs: t.lunaMs, analyzeMs: t.analyzeMs, renderMs: t.renderMs,
      networkActive: t.networkActive, networkPending: t.networkPending,
      limits: t.limits,
    };
  }

  function subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); }
  emitDecision(true);
  return { heat, observePerf, observeLuna, withNetworkAdmission, networkLimit, telemetry, compactTelemetry, subscribe };
}

export const runtimeCapacity = createRuntimeCapacityController();
