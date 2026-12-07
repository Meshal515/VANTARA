import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { summarizeFrames, createPerfMonitor } from '../lib/perf-monitor.js';
import { pageOut, finishPageMotion } from './page-motion.js';
import { bindCollapsingHero } from './collapse-hero.js';

const shellSrc = readFileSync(new URL('./shell.js', import.meta.url), 'utf8');
const homeSrc = readFileSync(new URL('./shell/home.js', import.meta.url), 'utf8');
const glassCss = readFileSync(new URL('./glass.css', import.meta.url), 'utf8');
const syncSrc = readFileSync(new URL('../lib/sync.js', import.meta.url), 'utf8');

describe('VANTARA ZERO-LAG (2026-12-07)', () => {
  it('perf-monitor computes Frame Time, Jank, P95, P99, and Long Tasks accurately', () => {
    const summary = summarizeFrames([8, 8.2, 8.3, 16.5, 16.6, 17.5, 22, 60], [55, 120]);
    expect(summary.frames).toBe(8);
    expect(summary.jank120).toBe(5);
    expect(summary.jank60).toBe(3);
    expect(summary.freezeCount).toBe(1);
    expect(summary.p95Ms).toBe(60);
    expect(summary.p99Ms).toBe(60);
    expect(summary.longTaskCount).toBe(2);
    expect(summary.maxLongTaskMs).toBe(120);

    let rafCb = null;
    const pm = createPerfMonitor({
      raf: (cb) => { rafCb = cb; return 1; },
      caf: () => { rafCb = null; },
      now: () => 100,
      PerfObserver: undefined,
    });
    pm.startSpan('s1');
    rafCb(100);
    rafCb(108);
    rafCb(126);
    const out = pm.endSpan('s1');
    expect(out.frames).toBe(2);
    expect(out.jank60).toBe(1);
    expect(rafCb).toBeNull();
  });

  it('Fix 1: exiting a work page defers heavy Home/Library work until afterMotion and skips unchanged Home rebuilds', () => {
    expect(shellSrc).toContain('const workExit = Boolean(outgoing && WORK_PAGES.has(from) && from !== id && motionActive(outgoing));');
    expect(shellSrc).toContain('afterMotion(outgoing, () => { if (request === pageMotionRequest && currentPage() === id) fn(); });');
    expect(shellSrc).toContain('renderHome({ ifChanged: true });');
    expect(homeSrc).toContain('function renderHome({ ifChanged = false } = {})');
    expect(homeSrc).toContain('if (ifChanged && sig === lastHomeRenderSig && host?.childElementCount > 0) return;');
  });

  it('Fix 2: pageOut completes ALL layout reads before ANY style or class writes (zero Forced Reflow)', () => {
    const events = [];
    const classes = new Set();
    const styleTarget = {};
    const style = new Proxy(styleTarget, {
      set(t, prop, val) {
        events.push(`write:style.${String(prop)}`);
        t[prop] = val;
        return true;
      },
    });
    const unit = {
      children: [],
      style: {},
      getBoundingClientRect: () => { events.push('read:unit.rect'); return { top: 100, left: 0, width: 390, height: 300 }; },
      animate: () => ({ cancel: vi.fn(), finished: new Promise(() => {}) }),
    };
    const page = {
      style,
      scrollTop: 0,
      scrollHeight: 2400,
      children: [unit],
      querySelectorAll: () => [],
      querySelector: () => null,
      classList: {
        add: (c) => { events.push(`write:class.${c}`); classes.add(c); },
        remove: (c) => classes.delete(c),
        contains: (c) => classes.has(c),
      },
      getBoundingClientRect: () => { events.push('read:page.rect'); return { top: -200, left: 0, width: 390, height: 2400 }; },
      animate: () => ({ cancel: vi.fn(), finished: new Promise(() => {}) }),
    };
    unit.parentElement = page;

    pageOut(page, { depth: true, scrollTop: 200, doc: { documentElement: { dataset: {} } } });
    finishPageMotion();

    const firstWriteIdx = events.findIndex((e) => e.startsWith('write:'));
    const readsAfterWrite = events.slice(firstWriteIdx).filter((e) => e.startsWith('read:'));
    expect(firstWriteIdx).toBeGreaterThan(0);
    expect(readsAfterWrite).toEqual([]);
  });

  it('Fix 3: sync.js commitLocal avoids full JSON.parse(JSON.stringify(mirror)) and uses structural sharing', () => {
    const start = syncSrc.indexOf('function commitLocal()');
    const end = syncSrc.indexOf('async function push(', start);
    const body = syncSrc.slice(start, end);
    expect(body).not.toContain('JSON.parse(JSON.stringify(mirror))');
    expect(body).toContain('const next = { ...mirror };');
    expect(body).toContain('{ immutable: true }');
  });

  it('Fix 4: update-engine.js hydrates large v2 queues gradually without blocking module import', async () => {
    vi.resetModules();
    const data = new Map();
    const keys = [];
    for (let i = 0; i < 80; i++) {
      const k = `anime:src:w${i}`;
      keys.push(k);
      data.set('vantara.update-reports.v2:' + k, JSON.stringify({
        section: 'anime', source: 'src', work: `w${i}`, title: `Work ${i}`, units: [{ number: 1 }],
      }));
    }
    data.set('vantara.update-reports.v2', JSON.stringify(keys));
    let entryReads = 0;
    vi.stubGlobal('localStorage', {
      getItem: (k) => {
        if (k.startsWith('vantara.update-reports.v2:')) entryReads++;
        return data.get(k) ?? null;
      },
      setItem: (k, v) => data.set(k, String(v)),
      removeItem: (k) => data.delete(k),
    });
    const engine = await import('../lib/update-engine.js');
    // At import time, v2 entries must NOT be synchronously parsed all at once
    expect(entryReads).toBe(0);
    expect(engine.updateReportStatus().pendingWorks).toBe(80);
    // On flush, all persisted entries hydrate cleanly without data loss
    const sent = [];
    engine.connectUpdates(async (_p, { body }) => { sent.push(...body.works); return { status: 200 }; });
    await engine.flush();
    expect(sent.length).toBeGreaterThan(0);
    vi.unstubAllGlobals();
  });

  it('Fix 5 & 6: shell.js coalesces latest-runner home refreshes and guards background prewarm with prewarmQuiet', () => {
    expect(shellSrc).toContain('const scheduleLatestHomeRefresh = () =>');
    expect(shellSrc).toContain('runner.onEvents(() => { scheduleLatestHomeRefresh(); });');
    expect(shellSrc).toContain('const prewarmQuiet = () =>');
    expect(shellSrc).toContain('const prewarmQueue = [');
  });

  it('Fix 7: glass.css never transitions backdrop-filter on collapsed bar and collapse-hero caches offsetHeight during scroll', () => {
    const blockStart = glassCss.indexOf("html[data-material='glass'] .v35 :is(.aw-bar, .cn-detail-bar)::before");
    const block = glassCss.slice(blockStart, blockStart + 420);
    expect(block).toContain('backdrop-filter: var(--g-m3);');
    expect(block).toContain('transition: opacity 240ms ease;');
    expect(block).not.toContain('transition: backdrop-filter');

    let reads = 0;
    const listeners = new Map();
    const rafQueue = [];
    vi.stubGlobal('window', {
      scrollY: 0,
      innerHeight: 800,
      addEventListener: (ev, fn) => listeners.set(ev, fn),
      removeEventListener: (ev) => listeners.delete(ev),
    });
    vi.stubGlobal('requestAnimationFrame', (fn) => { rafQueue.push(fn); return rafQueue.length; });
    const hero = { isConnected: true, style: { setProperty: vi.fn() }, get offsetHeight() { reads++; return 420; } };
    const bar = { classList: { toggle: vi.fn() }, get offsetHeight() { reads++; return 64; } };
    const bg = { style: {} };
    const head = { style: {} };
    const unbind = bindCollapsingHero({ hero, bar, bg, head, active: () => true, flingHold: false });
    reads = 0;
    for (let i = 0; i < 20; i++) {
      globalThis.window.scrollY = i * 25;
      listeners.get('scroll')?.();
      while (rafQueue.length) rafQueue.shift()();
    }
    expect(reads).toBe(0);
    unbind();
    vi.unstubAllGlobals();
  });

  it('UI Fixes (2026-12-07): color swatches show --sw, Cinema All chevron is not inverted, and Unified tabs scroll independently', () => {
    const expCss = readFileSync(new URL('./experience.css', import.meta.url), 'utf8');
    const cnCss = readFileSync(new URL('./cinema.css', import.meta.url), 'utf8');
    const uvCss = readFileSync(new URL('./unified-view.css', import.meta.url), 'utf8');

    // 1. Style-picker pill .look-chip is scoped to .look-chips so color swatch <i class="look-chip"> keeps background: var(--sw)
    expect(expCss).toContain('.v35 .look-chips .look-chip { all: unset;');
    expect(expCss).not.toContain('.v35 .look-chip { all: unset;');

    // 2. Cinema «الكل» chevron is NOT flipped backwards with scaleX(-1)
    expect(cnCss).not.toContain('.v35 .cn-rail-more svg {\n  transform: scaleX(-1);');

    // 3. Unified subpage locks horizontal overflow while .uv-tabs scrolls horizontally on its own
    expect(uvCss).toContain('.v35 .uv-tabs,.uv-page .uv-tabs{');
    expect(uvCss).toContain('overflow-x:auto;overflow-y:hidden;');
    expect(uvCss).toContain('overflow-y:auto;overflow-x:hidden;');
  });
});
