import { expect, it, vi } from 'vitest';
import { createLocalAccount } from './residency.js';

// قراءة الكود (31 ديسمبر 2026): تخزين ممتلئ كان يقول «تم» والحساب لا يوجد عند الفتح التالي
it('a full storage never claims that a local account or a server was saved', () => {
  const real = globalThis.localStorage;
  vi.stubGlobal('localStorage', { getItem: () => null, setItem() { throw new DOMException('full', 'QuotaExceededError'); }, removeItem() {}, key: () => null, length: 0 });
  try {
    expect(createLocalAccount({ displayName: 'سارة' })).toEqual({ ok: false, error: 'storage_full' });
  } finally { vi.stubGlobal('localStorage', real); }
});
