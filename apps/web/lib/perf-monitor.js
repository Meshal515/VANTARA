/**
 * VANTARA Debug Performance Monitor (ZERO-LAG).
 * Measures real Frame Time (avg / P50 / P95 / P99 / max), Jank (>8.33ms for 120Hz, >16.67ms for 60Hz, >50ms freeze),
 * and Long Tasks (PerformanceObserver 'longtask'). Zero overhead when idle (no rAF loop until started).
 */

function percentile(sorted, p) {
  if (!sorted.length) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx];
}

function round2(n) {
  return Math.round(n * 100) / 100;
}

export function summarizeFrames(deltas, longTasks = []) {
  const sorted = [...deltas].sort((a, b) => a - b);
  const count = sorted.length;
  const total = sorted.reduce((acc, v) => acc + v, 0);
  const avgMs = count ? total / count : 0;
  const p50Ms = percentile(sorted, 50);
  const p95Ms = percentile(sorted, 95);
  const p99Ms = percentile(sorted, 99);
  const maxMs = count ? sorted[count - 1] : 0;
  let jank120 = 0;
  let jank60 = 0;
  let freezeCount = 0;
  for (const d of deltas) {
    if (d > 8.34) jank120 += 1;
    if (d > 16.67) jank60 += 1;
    if (d > 50) freezeCount += 1;
  }
  const longTaskCount = longTasks.length;
  const longTaskTotalMs = longTasks.reduce((acc, v) => acc + v, 0);
  const maxLongTaskMs = longTasks.length ? Math.max(...longTasks) : 0;
  return {
    frames: count,
    avgMs: round2(avgMs),
    p50Ms: round2(p50Ms),
    p95Ms: round2(p95Ms),
    p99Ms: round2(p99Ms),
    maxMs: round2(maxMs),
    jank120,
    jank60,
    freezeCount,
    longTaskCount,
    longTaskTotalMs: round2(longTaskTotalMs),
    maxLongTaskMs: round2(maxLongTaskMs),
  };
}

export function createPerfMonitor({
  raf = globalThis.requestAnimationFrame?.bind(globalThis),
  caf = globalThis.cancelAnimationFrame?.bind(globalThis),
  now = () => globalThis.performance?.now?.() ?? Date.now(),
  PerfObserver = globalThis.PerformanceObserver,
} = {}) {
  let running = false;
  let rafId = null;
  let lastTs = 0;
  let deltas = [];
  let longTasks = [];
  let observer = null;
  const spans = new Map();
  let hudEl = null;
  let hudTimer = null;

  const ensureObserver = () => {
    if (observer || typeof PerfObserver !== 'function') return;
    try {
      observer = new PerfObserver((list) => {
        for (const entry of list.getEntries()) {
          const dur = Number(entry.duration) || 0;
          if (running) longTasks.push(dur);
          for (const sp of spans.values()) sp.longTasks.push(dur);
        }
      });
      observer.observe({ entryTypes: ['longtask'] });
    } catch {
      observer = null;
    }
  };

  const stopObserverIfIdle = () => {
    if (running || spans.size > 0 || !observer) return;
    try { observer.disconnect(); } catch {}
    observer = null;
  };

  const tick = (ts) => {
    rafId = null;
    if (!running && spans.size === 0) return;
    const t = typeof ts === 'number' ? ts : now();
    if (lastTs > 0) {
      const dt = Math.max(0, t - lastTs);
      if (running) deltas.push(dt);
      for (const sp of spans.values()) sp.deltas.push(dt);
    }
    lastTs = t;
    if (typeof raf === 'function') rafId = raf(tick);
  };

  const ensureLoop = () => {
    ensureObserver();
    if (rafId != null || typeof raf !== 'function') return;
    lastTs = 0;
    rafId = raf(tick);
  };

  const stopLoopIfIdle = () => {
    if (running || spans.size > 0) return;
    if (rafId != null && typeof caf === 'function') caf(rafId);
    rafId = null;
    lastTs = 0;
    stopObserverIfIdle();
  };

  const reset = () => {
    deltas = [];
    longTasks = [];
  };

  const start = () => {
    reset();
    running = true;
    ensureLoop();
  };

  const stop = () => {
    running = false;
    stopLoopIfIdle();
    return summarizeFrames(deltas, longTasks);
  };

  const snapshot = () => summarizeFrames(deltas, longTasks);

  const startSpan = (label) => {
    const key = String(label || 'default');
    spans.set(key, { startedAt: now(), deltas: [], longTasks: [] });
    ensureLoop();
    return key;
  };

  const endSpan = (label) => {
    const key = String(label || 'default');
    const sp = spans.get(key);
    if (!sp) return null;
    spans.delete(key);
    stopLoopIfIdle();
    const durationMs = round2(Math.max(0, now() - sp.startedAt));
    return { label: key, durationMs, ...summarizeFrames(sp.deltas, sp.longTasks) };
  };

  const showHud = () => {
    const doc = globalThis.document;
    if (!doc?.body) return;
    if (!hudEl) {
      hudEl = doc.createElement('div');
      hudEl.id = 'vantara-perf-hud';
      Object.assign(hudEl.style, {
        position: 'fixed',
        top: 'env(safe-area-inset-top, 8px)',
        left: '8px',
        zIndex: '2147483646',
        padding: '6px 10px',
        borderRadius: '10px',
        background: 'rgba(10, 10, 14, 0.82)',
        color: '#e8ffe8',
        fontFamily: 'ui-monospace, monospace',
        fontSize: '11px',
        lineHeight: '1.35',
        pointerEvents: 'none',
        direction: 'ltr',
        whiteSpace: 'pre',
      });
      doc.body.appendChild(hudEl);
    }
    if (!running) start();
    if (hudTimer) clearInterval(hudTimer);
    hudTimer = setInterval(() => {
      if (!hudEl) return;
      const s = snapshot();
      hudEl.textContent = `FT avg:${s.avgMs}ms P95:${s.p95Ms} P99:${s.p99Ms}\nJank60:${s.jank60} Frz:${s.freezeCount} LT:${s.longTaskCount}(${s.maxLongTaskMs}ms)`;
    }, 350);
  };

  const hideHud = () => {
    if (hudTimer) { clearInterval(hudTimer); hudTimer = null; }
    if (hudEl) { hudEl.remove(); hudEl = null; }
  };

  return { start, stop, reset, snapshot, startSpan, endSpan, showHud, hideHud };
}

export const perfMonitor = createPerfMonitor();

if (typeof globalThis !== 'undefined' && !globalThis.__vantaraPerf) {
  globalThis.__vantaraPerf = perfMonitor;
}
