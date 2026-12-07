import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { observeProfileContrast } from './profile-contrast.js';

// PERF3 (تشخيص 7 ديسمبر): التباين يُعاد مع كل إطار تمرير في ملف شخصي بخلفية ملوّنة. كان يكتب لون نصٍّ ثم يقيس
// التالي، فكل قياس بعد كتابة يجبر المتصفح على إعادة الأنماط في منتصف الإطار (layout thrashing).
describe('profile text contrast on a coloured background', () => {
  let log, frames;
  const saved = {};
  beforeEach(() => {
    log = []; frames = [];
    for (const k of ['requestAnimationFrame', 'cancelAnimationFrame', 'ResizeObserver', 'MutationObserver', 'window', 'getComputedStyle', 'document']) saved[k] = globalThis[k];
    globalThis.requestAnimationFrame = (fn) => { frames.push(fn); return frames.length; };
    globalThis.cancelAnimationFrame = () => {};
    globalThis.ResizeObserver = class { observe() {} disconnect() {} };
    globalThis.MutationObserver = class { observe() {} disconnect() {} };
    globalThis.window = { addEventListener() {}, removeEventListener() {} };
    globalThis.getComputedStyle = () => { log.push('read'); return { getPropertyValue: () => '' }; };
    globalThis.document = { createRange: () => ({ selectNodeContents() {}, getBoundingClientRect: () => { log.push('read'); return { width: 0, height: 0 }; } }) };
  });
  afterEach(() => { for (const [k, v] of Object.entries(saved)) globalThis[k] = v; });

  const box = (top) => ({ left: 20, top, width: 200, height: 20, right: 220, bottom: top + 20, toJSON() { return { ...this }; } });
  const textNode = (top) => {
    const props = new Map();
    let guard = false;
    return {
      childNodes: [{ nodeType: 3 }],
      closest: () => null, matches: () => false, getClientRects: () => [1],
      getBoundingClientRect: () => { log.push('read'); return box(top); },
      style: {
        getPropertyValue: (k) => props.get(k) ?? '',
        setProperty: (k, v) => { log.push('write'); props.set(k, v); },
        removeProperty: (k) => { log.push('write'); props.delete(k); },
      },
      classList: {
        contains: () => guard,
        toggle: (_, on) => { log.push('write'); guard = Boolean(on); },
        remove: () => { log.push('write'); guard = false; },
      },
    };
  };
  const mount = () => {
    const texts = [textNode(100), textNode(300), textNode(500)];
    const root = {
      isConnected: true, scrollTop: 0,
      querySelectorAll: (sel) => (sel.includes('.pf-name') ? texts : []),
      querySelector: () => null,
      getBoundingClientRect: () => { log.push('read'); return box(0); },
      addEventListener() {}, removeEventListener() {},
    };
    const watch = observeProfileContrast(root, { backgroundColor: '#f4e04d', backgroundGradient: '#1b1464', backgroundAngle: 180 });
    return { watch, texts };
  };
  const flush = () => { const queued = frames.splice(0); queued.forEach((fn) => fn(0)); };

  it('measures every line before it writes any colour (no forced style recalculation mid-frame)', () => {
    mount();
    flush();
    const firstWrite = log.indexOf('write');
    expect(firstWrite).toBeGreaterThan(0);
    expect(log.slice(firstWrite)).not.toContain('read');
  });

  it('a scroll frame that changes nothing writes nothing', () => {
    const { watch } = mount();
    flush();
    log.length = 0;
    watch.refresh();
    flush();
    expect(log).not.toContain('write');
  });
});
