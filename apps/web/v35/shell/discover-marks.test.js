import { describe, expect, it } from 'vitest';
import { askedMarks } from './discover.js';

describe('علامة «في مكتبتي» في اكتشف', () => {
  it('تظهر من اللمسة قبل أن يصل صف الحساب، ثم تتبعه: أُزيل بعدها من صفحة العمل فلا تبقى ✓', () => {
    const m = askedMarks();
    m.set('anime:1', true);
    expect(m.shows('anime:1', false)).toBe(true); // الصف لم يصل بعد
    expect(m.shows('anime:1', true)).toBe(true); // وصل
    expect(m.shows('anime:1', false)).toBe(false); // أُزيل من مكان آخر
  });
});
