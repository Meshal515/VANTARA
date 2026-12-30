// حالات كان التطبيق يقول فيها سببًا غير صحيح، أو يعرض مدخلًا لا يصل (فحص 30 ديسمبر 2026).
import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { sourceCountOf } from './works.js';
import { visibleCategories } from './settings-center.js';
import { createMarkChapters } from './shell/mark-chapters.js';

const shell = readFileSync(new URL('./shell.js', import.meta.url), 'utf8');

describe('حساب محلي بلا مصادر', () => {
  // playableSources كما هي في القشرة، بقرار ملكية وقائمة مصادر بديلين
  const load = (decision, sources) => {
    const from = shell.indexOf('  async function playableSources(section) {');
    const text = shell.slice(from, shell.indexOf('\n  }\n', from) + 4);
    return new Function('entitlement', 'engine', `${text}\nreturn playableSources;`)(() => decision, { sources: async () => sources });
  };

  it('يُعرف أنه بلا مصادر (صفر)، فيُقال له «أضف مصدرًا» لا «ما وصلنا للمصادر»', async () => {
    expect(await load({ state: 'unknown', standalone: true }, [])('manga')).toBe(0);
    expect(await load({ state: 'unknown', standalone: true }, [{ id: 'a' }])('manga')).toBe(1);
  });

  it('حساب خادم لم يصل صفّه بعد يبقى «غير معروف»', async () => {
    expect(await load({ state: 'unknown', standalone: false }, [])('manga')).toBeNull();
  });

  it('«مع أصدقائك» تقول ما تحتاجه بدل أن تختار فصلًا ثم تقف بلا أحد تدعوه', () => {
    const toast = vi.fn(), openSheet = vi.fn();
    const make = (localMode) => createMarkChapters({ sync: { localMode }, toast, el: () => ({ append() {}, classList: { add() {} } }), openSheet, together: {}, state: { current: { id: 'ext:x', _chapters: [{ number: 1 }] } } });
    make(true).readTogetherCurrent();
    expect(openSheet).not.toHaveBeenCalled();
    expect(toast.mock.calls[0][0]).toContain('خادم');
    make(false).readTogetherCurrent();
    expect(openSheet).toHaveBeenCalledTimes(1);
  });
});

describe('الإعدادات', () => {
  it('لا فئة تفتح صفحة بلا خيارات', () => {
    const ids = (o) => visibleCategories(o).map((c) => c.id);
    expect(ids({ localMode: true, translation: false })).not.toContain('playback');
    expect(ids({ localMode: true, translation: false })).not.toContain('sync');
    expect(ids({ localMode: false, translation: true })).toEqual(expect.arrayContaining(['playback', 'sync']));
  });

  it('PIN وكلمة المرور وVANTARA Trust داخل صفحة «الحساب والأمان» قبل نهايتها', () => {
    const from = shell.indexOf("    if (on('accounts')) {");
    const pane = shell.slice(from, shell.indexOf('\n    }\n', from));
    expect(pane).toMatch(/\n {6}return;$/);
    for (const entry of ['رمز PIN اليومي', "openSettingsPane('trust')", 'openPasswordSheet']) expect(pane, entry).toContain(entry);
    expect(shell.split("if (on('accounts'))")).toHaveLength(2);
  });
});

it('مصدر تعذّر وفصوله المحفوظة معروضة يُعدّ مرة واحدة', () => {
  const s = (sourceId) => ({ sourceId });
  expect(sourceCountOf({ _sources: [s('a'), s('b')], _failedSources: [s('a'), s('b')] })).toBe(2);
  expect(sourceCountOf({ _sources: [s('a')], _failedSources: [s('c')] })).toBe(2);
  expect(sourceCountOf({})).toBe(0);
});

// خادم المحتوى أُرشف، وعنوانه فارغ في كل نسخة: النداء النسبي يعيد داخل الـAPK صفحة index.html بـ200، فكان المستخدم يقرأ
// «وصل البلاغ، شكرًا» ولم يُرسل شيء. البلاغ اليوم عملية مزامنة يقرّها خادم المستخدم (problem-report.test.js).
it('لا نداء لخادم المحتوى المؤرشف، ولا «وصل البلاغ» بلا إقرار', () => {
  const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
  for (const file of ['../app.js', './shell.js', './shell/owner-panel.js', './shell/personal-rating.js', './reader/menu.js', './work-menu.js', './problem-report.js']) {
    expect(read(file), file).not.toMatch(/وصل البلاغ|requestContent|\/v1\/reports/);
  }
});
