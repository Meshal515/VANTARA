import { readFileSync } from 'node:fs';
import { featureSource } from '../test-support/feature-source.js';
import { describe, expect, it } from 'vitest';

// انحدار: ربط CloudStream بالحساب عند الإقلاع قبل قراءة الجلسة كان يفتح مخزن «local» الفارغ،
// فتختفي الإضافات المثبتة من الأقسام حتى تُفتح صفحة الإضافات.
describe('ربط ملف إضافات CloudStream عند الإقلاع', () => {
  it('ينتظر جاهزية الجلسة قبل setProfile', () => {
    const shell = featureSource(new URL('./shell.js', import.meta.url));
    const boot = shell.slice(shell.indexOf('Plugins?.VantaraRuntime)queueMicrotask'));
    const wait = boot.indexOf('await sync.ready');
    const bind = boot.indexOf("registry.setProfile(sync.user?.userId ?? 'local')");
    expect(wait).toBeGreaterThan(0);
    expect(bind).toBeGreaterThan(wait);
  });
});

describe('فتح مدير الإضافات (UX06 وUX10)', () => {
  const body = (() => { const s = featureSource(new URL('./shell.js', import.meta.url)); const i = s.indexOf('async function openAddons()'); return s.slice(i, s.indexOf('async function openNativeAddonSource', i)); })();
  it('لا انتظار بين آخر فحص للجيل ورسم المدير', () => {
    const render = body.indexOf('addonHubView = renderAddonsHub(');
    const lastGuard = body.lastIndexOf('if(run!==addonViewGeneration', render);
    expect(lastGuard).toBeGreaterThan(-1);
    expect(body.slice(lastGuard, render)).not.toMatch(/\bawait\b/);
    // الوسائط نفسها لا تنتظر شيئًا (الانتظار داخل onSourcesChanged لاحق لا يخص الرسم)
    expect(body.slice(render, body.indexOf('\n', render))).not.toMatch(/cloudstreamRepositories: await/);
  });
  it('الفشل يعرض زر إعادة محاولة يعيد فتح المدير', () => {
    const fail = body.slice(body.lastIndexOf('} catch'));
    // الزر صار في لوحة خطأ واحدة لكل شاشات الإضافات (31 ديسمبر 2026): الفشل يسلّمها فتح المدير، وزرها يناديه
    expect(fail).toMatch(/addonProblem\([^\n]*, openAddons\)/);
    const shell = featureSource(new URL('./shell.js', import.meta.url)), i = shell.indexOf('function addonProblem(title, text, retry)'), panel = shell.slice(i, shell.indexOf('\n  }\n', i));
    expect(panel).toContain("'أعد المحاولة'");
    expect(panel).toMatch(/button\.onclick = \(\) => \{ void retry\(\); \}/);
    expect(panel).toMatch(/inner\.append\([^\n]*button\)/);
  });
});
