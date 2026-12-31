import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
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

// كان الهيكل ينبض، ثم صار يقف خارج الشاشة، والحركة الموقوفة تبقى طبقة رسوم: 80 من 118 طبقة في الرئيسية (31 ديسمبر 2026).
// ما بقي لا نهائيًا مؤشرات عمل جارٍ، صغيرة ونادرة. القائمة تنقص ولا تزيد
describe('مكان التحميل ساكن', () => {
  const dir = new URL('./', import.meta.url);
  const css = readdirSync(dir).filter((f) => f.endsWith('.css')).concat('../styles.css', '../account.css', '../v35.css').map((f) => [f, readFileSync(new URL(f, dir), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')]);
  const endless = css.flatMap(([f, text]) => [...text.matchAll(/([^{}]+)\{([^{}]*animation[^;}]*infinite[^{}]*)\}/g)].map(([, sel]) => `${f} ${sel.trim().replace(/\s+/g, ' ')}`));
  it('لا هيكل ولا مكان صورة يتحرك بلا نهاية', () => {
    expect(endless.filter((s) => /skel|-sk\b|shim|--wait|poster|cover-img|:empty|pending/i.test(s) && !/\.sel\.loading/.test(s))).toEqual([]);
  });
  it('الحركات اللا نهائية كلها معدودة', () => { expect(endless.length).toBeLessThanOrEqual(22); });
});
