import { parseHTML } from 'linkedom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { workOptionEntries } from './work-menu.js';
import { openSure } from './sure.js';

let doc, sheet, off;
const el = (tag, cls, text) => { const n = doc.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
beforeEach(() => { vi.useFakeTimers(); doc = parseHTML('<html><body></body></html>').document; vi.stubGlobal('document', doc); });
afterEach(() => vi.useRealTimers());
const open = (o) => openSure({ openSheet: (build) => { sheet = el('div'); off = build(sheet); }, closeSheet: () => { off?.(); sheet = null; }, el, title: 'تحذفه من الخادم للجميع؟', about: 'Naruto', lines: ['يختفي عن كل الأعضاء.'], yes: 'احذفه للجميع', ...o });
const button = (t) => [...sheet.querySelectorAll('button')].find((b) => b.textContent.includes(t));

it('ضغطتان متتاليتان بالغلط لا تحذفان عملًا من الخادم، والتأكيد يقول ماذا ولمن', () => {
  const run = vi.fn();
  open({ run });
  expect([button('احذفه للجميع').disabled, sheet.textContent.includes('Naruto'), sheet.textContent.includes('كل الأعضاء')]).toEqual([true, true, true]);
  vi.advanceTimersByTime(499); expect(button('احذفه للجميع').disabled).toBe(true);
  vi.advanceTimersByTime(1); button('احذفه للجميع').onclick();
  expect([run.mock.calls.length, sheet]).toEqual([1, null]);
});
it('ما يقصده أكثر الناس (إزالته من مكتبته) أول زر، والرجوع لا يفعل شيئًا', () => {
  const run = vi.fn(), mine = vi.fn();
  open({ run, instead: { label: 'أزله من مكتبتي فقط', run: mine } });
  expect([...sheet.querySelectorAll('button')].map((b) => b.textContent)).toEqual(['أزله من مكتبتي فقط', expect.stringContaining('احذفه للجميع'), 'رجوع']);
  button('أزله من مكتبتي فقط').onclick();
  open({ run }); button('رجوع').onclick();
  expect([run.mock.calls.length, mine.mock.calls.length]).toEqual([0, 1]);
});
it('الغلاف يُرسم بطريق أغلفة التطبيق لا بوسم صورة مباشر', () => {
  const cover = vi.fn();
  open({ run: vi.fn(), cover });
  expect(cover).toHaveBeenCalledWith(sheet.querySelector('.sure-cover'));
  expect(sheet.querySelector('img')).toBeNull();
});
it('خيار الحذف في قائمة العمل يقول إنه من الخادم وللجميع، ولا يراه غير المالك', () => {
  expect(workOptionEntries({ rating: 0, completed: false, canDelete: true }).at(-1).label).toContain('من الخادم للجميع');
  expect(workOptionEntries({ rating: 0, completed: false, canDelete: false }).some((x) => x.id === 'delete')).toBe(false);
});
