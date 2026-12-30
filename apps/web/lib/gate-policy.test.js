import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { rememberGateAccount, rememberedGateAccount } from './gate-policy.js';

/** الحساب الذي دخله هذا الجهاز آخر مرة، ويبقى بعد الخروج. قفل «مستخدم الآن» أُزيل: accounts-return.test.js. */
function memoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => void map.set(k, String(v)),
    removeItem: (k) => void map.delete(k),
    clear: () => map.clear(),
  };
}

describe('remembered gate account', () => {
  beforeEach(() => vi.stubGlobal('localStorage', memoryStorage()));
  afterEach(() => vi.unstubAllGlobals());

  it('the remembered account survives sign out', () => {
    // signOut يمحو vantara.user؛ هذا مفتاحٌ آخر بقصد
    rememberGateAccount('a');
    localStorage.removeItem('vantara.user');
    expect(rememberedGateAccount()).toBe('a');
  });

  it('blocked storage reads as no remembered account instead of throwing', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => {
        throw new Error('SecurityError');
      },
    });
    expect(rememberedGateAccount()).toBe(null);
  });
});
