// قراءة الكود (31 ديسمبر 2026): «تراجع» والشبكة تتعثر لحظة كان يذهب إلى الحذف النهائي
import { parseHTML } from 'linkedom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createAccountSecurity } from './account-security.js';

let sync, left, toasts;
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance', 'Date'] });
  const { document } = parseHTML('<body></body>');
  vi.stubGlobal('document', document);
  let id = 0; const frames = new Map();
  vi.stubGlobal('requestAnimationFrame', (fn) => { id += 1; frames.set(id, setTimeout(fn, 16)); return id; });
  vi.stubGlobal('cancelAnimationFrame', (i) => clearTimeout(frames.get(i)));
  left = 0; toasts = [];
  sync = { commitDeletion: vi.fn(async () => {}), restoreAccount: vi.fn() };
  const el = (t, c, v) => { const n = document.createElement(t); if (c) n.className = c; if (v != null) n.textContent = v; n.style.setProperty ??= () => {}; return n; };
  const section = createAccountSecurity({ el, sync, toast: (t) => toasts.push(t), deps: { switchAccount: () => { left += 1; } }, q: () => null, root: document.body, state: {} });
  section.showDeleting(10_000);
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
const undo = () => document.querySelector('.vdel__undo').onclick();

it('تعثرت الشبكة مرتين ثم عادت: الحساب يرجع، ولا يُطلب حذفه أبدًا', async () => {
  sync.restoreAccount.mockRejectedValueOnce(new TypeError('net')).mockResolvedValueOnce({ ok: false, status: 0 }).mockResolvedValue({ ok: true, data: { restored: true } });
  await vi.advanceTimersByTimeAsync(2000);
  void undo();
  await vi.advanceTimersByTimeAsync(3000);
  expect(sync.restoreAccount).toHaveBeenCalledTimes(3);
  await vi.advanceTimersByTimeAsync(60_000);
  expect([sync.commitDeletion.mock.calls.length, left, toasts, document.querySelector('.vdel')]).toEqual([0, 0, ['رجع حسابك كما كان'], null]);
});
it('الشبكة لا تعود: يبقى الزر له، ولا يُطلب الحذف من جهازه', async () => {
  sync.restoreAccount.mockRejectedValue(new TypeError('net'));
  void undo();
  await vi.advanceTimersByTimeAsync(45_000);
  const b = document.querySelector('.vdel__undo');
  expect([sync.commitDeletion.mock.calls.length, left, b.disabled, b.textContent]).toEqual([0, 0, false, 'أعد المحاولة']);
});
it('بلا تراجع: العدّ ينتهي ويُحذف كما كان، والخادم قال انتهت المهلة: يُقال له ثم يخرج', async () => {
  await vi.advanceTimersByTimeAsync(10_500);
  expect([sync.commitDeletion.mock.calls.length, left]).toEqual([1, 1]);
});
