import { afterEach, expect, it, vi } from 'vitest';

afterEach(() => { vi.unstubAllGlobals(); vi.resetModules(); });

it('picture colours are remembered for real addresses only, and the memory stays small', async () => {
  const m = new Map();
  vi.stubGlobal('localStorage', { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v) });
  vi.stubGlobal('Image', class { addEventListener(type, fn) { if (type === 'load') this.done = fn; } set src(v) { queueMicrotask(() => this.done()); } });
  const pixels = new Uint8ClampedArray(28 * 28 * 4).fill(200);
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => ({ drawImage() {}, getImageData: () => ({ data: pixels }) }) }) });
  let { silkPaletteForSrc } = await import('./silk.js');
  for (let i = 0; i < 50; i++) await silkPaletteForSrc(`blob:https://localhost/${i}`);
  expect(await silkPaletteForSrc(`data:image/gif;base64,${'A'.repeat(500_000)}`)).toHaveLength(4);
  for (let i = 0; i < 100; i++) await silkPaletteForSrc(`https://x.example/${i}.webp`);
  const text = [...m.values()].join('');
  expect(text).not.toMatch(/blob:|data:/);
  expect(text.length).toBeLessThan(8_000);
  // بعد إعادة الفتح: لون آخر صورة حاضر بلا تحليل
  vi.resetModules();
  ({ silkPaletteForSrc } = await import('./silk.js'));
  vi.stubGlobal('Image', class { constructor() { throw new Error('analysed again'); } });
  expect(await silkPaletteForSrc('https://x.example/99.webp')).toHaveLength(4);
});
