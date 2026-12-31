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

describe('the home page sleeps behind other pages instead of being thrown away (M04)', () => {
  // القياس (Chromium، معالج ×4): الرجوع من عمل كان يعيد حساب أسلوب 1684 عنصرًا من الصفر (172ms، والضغطة كلها 313ms)؛
  // بعد النوم لا مهمة طويلة في الرجوع في الأقسام الثلاثة. الإثبات بعين المستخدم: tools/ui-qa/motion-stress.mjs.
  // واكتشف ومكتبتي والبحث: يُرجع إليها من العمل مثل الرئيسية (مهمة الرجوع 160 ← 85ms بمعالج ×6، 31 ديسمبر 2026)
  it('the home, discover, library and search pages out of view keep their styles and layout, are not painted, and add no scroll', () => {
    for (const id of ['home', 'discover', 'library', 'search']) {
      // وهي تغادر مع تبديل القسم طبقة تتحرك (dock.js: page-leaving)، لا صفحة نائمة: كانت تختفي في أول إطار
      const body = block(`.v35 #${id}.page:not(.active):not(.page-out)${id === 'home' ? '' : ':not(.page-leaving):not(.section-page-layer)'}`);
      expect(body).toMatch(/content-visibility:\s*hidden/);
      expect(body).toMatch(/display:\s*block/);
      expect(body).toMatch(/position:\s*absolute/);
      expect(body).toMatch(/height:\s*100vh/);
      expect(body).toMatch(/overflow:\s*hidden/);
      expect(body).not.toMatch(/(^|[\s;])(visibility|pointer-events)\s*:/);
    }
  });
});

describe('الصفوف البعيدة عن الشاشة تنام على الجوال (ذاكرة رسم WebView محدودة)', () => {
  it('كل صفوف الأنمي والسينما واكتشف، بلا البنر، وبمقاسها المحفوظ، وعلى اللمس وحده', () => {
    const at = css.indexOf('@media (hover: none) {\n  .v35 #animeHome section:not(.ah-hero)');
    expect(at).toBeGreaterThan(0);
    const rule = css.slice(at, css.indexOf('\n}', at));
    for (const id of ['#animeHome section:not(.ah-hero)', '#cinemaHome section:not(.cn-bill)', '#worldDiscover section:not(.dw-scene)']) expect(rule).toContain(id);
    expect(rule).toMatch(/content-visibility:\s*auto/);
    // بلا «auto» في المقاس يتحرك موضع القارئ حين يرجع الصف إلى النوم
    expect(rule).toMatch(/contain-intrinsic-size:\s*auto\s+\d+px/);
  });
});
