/** من أين يبدأ الفصل حين يختلف موضع هذا الجهاز وتقدّم الحساب (قراءة الكود، 31 ديسمبر 2026). */
import { describe, expect, it } from 'vitest';
import { readElsewhere } from './chapter.js';

const T = 1_800_000_000_000, MIN = 60_000;
describe('موضع الفصل بين جهازين', () => {
  it('قرأ أبعد على جهاز آخر بعدها: الحساب يغلب موضع هذا الجهاز القديم', () => {
    expect(readElsewhere({ page: 4, ratio: 0.2, at: T }, { ratio: 1, updated_at: T + 90 * MIN })).toBe(true);
  });
  it('يعيد قراءة فصل أنهاه: نسبة الحساب كاملة لا تنقص، وموضعه هنا أحدث، فيرجع إلى صفحته', () => {
    expect(readElsewhere({ page: 4, ratio: 0.2, at: T + 90 * MIN }, { ratio: 1, updated_at: T })).toBe(false);
  });
  it('الجهاز نفسه: ثوانٍ بين الحفظين أو نسبة واحدة لا تُحسب جهازًا آخر', () => {
    expect(readElsewhere({ page: 4, ratio: 0.2, at: T }, { ratio: 0.3, updated_at: T + 5_000 })).toBe(false);
    expect(readElsewhere({ page: 4, ratio: 0.2, at: T }, { ratio: 0.2, updated_at: T + 90 * MIN })).toBe(false);
  });
  it('لا موضع هنا أو لا صف في الحساب: لا خطأ', () => {
    expect(readElsewhere(null, null)).toBe(false);
    expect(readElsewhere({ ratio: 0.5, at: T }, null)).toBe(false);
  });
});
