import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// M01 (نظام الحركة): القسم غير الظاهر في الرئيسية ينام بتخطيطه (content-visibility) ولا يُرمى بـdisplay:none.
// القياس (Chromium، معالج ×4): كل فتح للمبدّل بعد الأول كان مهمة 119–217ms لإعادة تخطيط قسمين كاملين؛ بعد النوم ≤53ms.
// هندسة النوم هي هندسة التجهيز نفسها (layer-standby)، فالتجهيز لا يغيّر إلا content-visibility.
const css = readFileSync(new URL('./core.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const block = (selector) => {
  const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter(([, sel]) => sel.split(',').map((s) => s.trim()).includes(selector));
  return rules.map(([, , body]) => body).join(';');
};

describe('sections on the home page sleep with their layout, never thrown away', () => {
  it('a hidden section stays laid out (display:block), asleep (content-visibility:hidden), transparent and shielded, with no inherited property to flip', () => {
    expect(block('.v35 #home > .home-view[hidden]')).toMatch(/display:\s*block\s*!important/);
    expect(block('.v35 #home > .home-view[hidden]:not(.layer-standby)')).toMatch(/content-visibility:\s*hidden/);
    const geometry = block('.v35 #home > .home-view[hidden]');
    for (const rule of [/position:\s*absolute/, /opacity:\s*0/, /max-height:\s*100vh/, /overflow:\s*hidden/]) expect(geometry).toMatch(rule);
    // لا خاصية موروثة تنقلب عند دخول القسم: visibility وpointer-events كانتا تعيدان حساب كل عنصر فيه
    expect(geometry).not.toMatch(/visibility\s*:|pointer-events\s*:/);
    expect(block('.v35 #home > .home-view.layer-standby::after')).toMatch(/inset:\s*0/);
  });
  it('asleep and standby share one geometry, so preparing a section does not re-lay it out', () => {
    // قاعدة واحدة تجمع الحالتين (لا نسختان قد تفترقان)
    const shared = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].find(([, sel]) => {
      const list = sel.split(',').map((x) => x.trim());
      return list.includes('.v35 #home > .home-view[hidden]') && list.includes('.v35 #home > .home-view.layer-standby');
    });
    expect(shared?.[2]).toMatch(/transform:\s*translate3d\(-100%/);
    expect(block('.v35 #home')).toMatch(/position:\s*relative/);
  });
});
