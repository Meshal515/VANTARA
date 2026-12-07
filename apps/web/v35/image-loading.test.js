import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { imageLoadingNode, imageFallbackNode } from './image-loading.js';

describe('uncached cover inside a static image host', () => {
  it('keeps the loading skeleton in the host box rather than .app', () => {
    const host = { position: 'static', width: 34, height: 48 };
    const node = imageLoadingNode({ createElement: () => ({ style: {} }) });
    expect(host.position).toBe('static'); // The caller need not opt into positioning.
    expect(node.className).toBe('skeleton');
    expect(node.style).toMatchObject({
      position: 'relative', inset: 'auto', width: '100%', height: '100%',
    });
  });
});

describe('failed cover inside a static image host', () => {
  it('keeps the fallback in the host box rather than covering .app', () => {
    const doc = { createElement: () => ({ style: {}, append(child) { this.child = child; } }) };
    const node = imageFallbackNode('—', doc);
    expect(node.className).toBe('image-fallback');
    expect(node.style).toMatchObject({ position: 'relative', inset: 'auto', width: '100%', height: '100%' });
    expect(node.child.textContent).toBe('—');
  });
});

describe('PERF1: a loading skeleton pulses only while it is on screen', () => {
  const fakeDoc = () => ({
    createElement: () => {
      const attrs = {};
      return { nodeType: 1, isConnected: true, style: {}, setAttribute(k, v) { attrs[k] = String(v); }, getAttribute: (k) => attrs[k] ?? null };
    },
  });
  // One shared observer serves every skeleton: install the stand-in once, before the first skeleton exists.
  const seen = { callback: null, observed: [], unobserved: [] };
  let prev;
  beforeAll(() => {
    prev = globalThis.IntersectionObserver;
    globalThis.IntersectionObserver = class {
      constructor(cb) { seen.callback = cb; }
      observe(n) { seen.observed.push(n); }
      unobserve(n) { seen.unobserved.push(n); }
    };
  });
  afterAll(() => { globalThis.IntersectionObserver = prev; });
  const withObserver = (run) => run(seen);

  it('is born paused (off screen covers waiting for nearViewport never animate)', () => withObserver((seen) => {
    const node = imageLoadingNode(fakeDoc(), { fill: true });
    expect(node.getAttribute('data-pulse')).toBe('off');
    expect(seen.observed).toContain(node);
  }));

  it('pulses when it enters the screen, pauses when it leaves, and is dropped once removed', () => withObserver((seen) => {
    const node = imageLoadingNode(fakeDoc());
    seen.callback([{ target: node, isIntersecting: true }]);
    expect(node.getAttribute('data-pulse')).toBe('on');
    seen.callback([{ target: node, isIntersecting: false }]);
    expect(node.getAttribute('data-pulse')).toBe('off');
    node.isConnected = false;
    seen.callback([{ target: node, isIntersecting: false }]);
    expect(seen.unobserved).toContain(node);
  }));

  it('the paused state beats every rule that restarts the pulse', () => {
    const css = readFileSync(new URL('./core.css', import.meta.url), 'utf8');
    expect(css).toMatch(/\.v35 \.skeleton\[data-pulse='off'\]\s*\{\s*animation-play-state: paused !important;\s*\}/);
  });
});
