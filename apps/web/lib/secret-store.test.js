import { afterEach, describe, expect, it, vi } from 'vitest';
import { adoptPlain, available, dropSecret, getSecret, putSecret } from './secret-store.js';

afterEach(() => vi.unstubAllGlobals());

const FAKE = 'cf-fake-token-for-tests-0001';
function android(over = {}) {
  const kept = new Map();
  const plugin = { put: async ({ name, value }) => { kept.set(name, value); return { ok: true }; }, get: async ({ name }) => (kept.has(name) ? { value: kept.get(name) } : {}), remove: async ({ name }) => { kept.delete(name); return { ok: true }; }, ...over };
  vi.stubGlobal('Capacitor', { Plugins: { SecretStore: plugin } });
  return kept;
}
const page = (rows = {}) => { const m = new Map(Object.entries(rows)); return { m, getItem: (k) => m.get(k) ?? null, removeItem: (k) => m.delete(k) }; };

describe('سر الجهاز', () => {
  it('يُحفظ في مخزن الجهاز ويعود كما هو ويُمحى', async () => {
    android();
    expect(await available()).toBe(true);
    expect(await putSecret('cloudflare:a', FAKE)).toBe(true);
    expect(await getSecret('cloudflare:a')).toBe(FAKE);
    await dropSecret('cloudflare:a');
    expect(await getSecret('cloudflare:a')).toBe(null);
  });

  it('منصة بلا مخزن مشفّر لا تحفظ شيئًا ولا تدّعي', async () => {
    vi.stubGlobal('Capacitor', undefined);
    vi.stubGlobal('VantaraDesktop', { secretStore: async ({ op }) => ({ ok: false, op }) });
    expect(await available()).toBe(false);
    expect(await putSecret('a', FAKE)).toBe(false);
    vi.stubGlobal('VantaraDesktop', undefined);
    expect([await available(), await putSecret('a', FAKE), await getSecret('a')]).toEqual([false, false, null]);
  });

  it('النص القديم في تخزين الصفحة ينتقل ثم يُمحى منها', async () => {
    const kept = android();
    const storage = page({ old: FAKE });
    await adoptPlain('cloudflare:a', 'old', storage);
    expect([kept.get('cloudflare:a'), storage.m.has('old')]).toEqual([FAKE, false]);
  });

  it('لا يُمحى القديم قبل أن يُقرأ من مكانه الجديد كما هو', async () => {
    for (const over of [{ put: async () => { throw new Error('keystore'); } }, { get: async () => ({ value: 'something else' }) }, { get: async () => { throw new Error('locked'); } }]) {
      android(over);
      const storage = page({ old: FAKE });
      await adoptPlain('cloudflare:a', 'old', storage);
      expect(storage.m.get('old')).toBe(FAKE);
    }
  });
});
