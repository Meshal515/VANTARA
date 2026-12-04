import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// M06 (نظام الحركة): تصغير الشريط بالتمرير على الـcompositor وحده. القياس (Chromium، معالج ×4): كان كل تصغير
// 27 إعادة تخطيط (إطار بإطار، height/bottom/flex/max-height/inset)، وصار 1. الشكل عند السكون مطابق بالبكسل
// (الحالة العادية صفر بكسل مختلف، والمصغّرة نفس مواضع الأيقونات وحواف الأيقونات فقط بفرق نصف بكسل).
const css = readFileSync(new URL('./core.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const rules = [...css.matchAll(/([^{}@]+)\{([^{}]*)\}/g)].map(([, sel, body]) => ({ sel: sel.trim(), body }));
const LAYOUT = /(^|;|\s)(height|min-height|max-height|width|bottom|top|left|right|inset|flex|gap|margin|padding)\s*:/;

describe('the bottom bar compacts with transform and opacity only', () => {
  it('no compact state of the bar changes a size or a position', () => {
    const compact = rules.filter((r) => /brand-dock[^,{]*\.d-compact|d-compact[^,{]*brand-dock/.test(r.sel));
    expect(compact.length).toBeGreaterThan(0);
    for (const r of compact) expect(r.body, r.sel).not.toMatch(LAYOUT);
  });
  it('nothing in the bar transitions a layout property', () => {
    for (const r of rules.filter((x) => /brand-dock/.test(x.sel))) {
      const t = r.body.match(/transition\s*:([^;]*)/)?.[1] ?? '';
      expect(t, r.sel).not.toMatch(/\b(height|max-height|bottom|inset|width)\b/);
    }
  });
  it('the surface shrinks from the bottom and its corners stay round all the way', () => {
    const c = rules.find((r) => r.sel === '.v35 .dock.brand-dock.d-compact::before')?.body ?? '';
    // scaleY(.75) مع قطر 27/36: بعد المقياس 27×27
    expect(c).toMatch(/scaleY\(\.75\)/);
    expect(c).toMatch(/border-radius:\s*27px\s*\/\s*36px/);
  });
});
