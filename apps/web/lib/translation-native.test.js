import { afterEach, describe, expect, it, vi } from 'vitest';

const KEY = ['sk', 'test', '0000000000000000WXYZ'].join('-'); // وهمي

async function withPlugin(Translation, extra = {}) {
  vi.resetModules();
  globalThis.Capacitor = { Plugins: { Translation }, ...extra };
  return import('./translation-native.js');
}
afterEach(() => { delete globalThis.Capacitor; });

describe('مفتاح هذا الجهاز', () => {
  it('لا يُعرض لتطبيق لا يملك الحفظ الأصلي', async () => {
    const api = await withPlugin({ models() {} });
    expect(api.deviceKeyAvailable()).toBe(false);
    expect(await api.deviceKeyStatus()).toEqual({ set: false });
    await expect(api.saveDeviceKey(KEY)).rejects.toThrow('native_unavailable');
  });

  it('لا يظهر في سجل الجسر: نسخة Debug تطبع وسائط كل نداء', async () => {
    const log = [];
    const cap = { isLoggingEnabled: true };
    // كما يفعل native-bridge.js: يطبع الوسائط متزامنًا إن كان السجل مفعّلًا
    const saveTranslationKey = (options) => { if (globalThis.Capacitor.isLoggingEnabled) log.push(JSON.stringify(options)); return Promise.resolve({ set: true, last4: 'WXYZ', savedAt: 1 }); };
    const api = await withPlugin({ saveTranslationKey }, cap);
    expect(await api.saveDeviceKey(KEY)).toEqual({ set: true, last4: 'WXYZ', savedAt: 1 });
    expect(log).toEqual([]);
    expect(globalThis.Capacitor.isLoggingEnabled).toBe(true);
  });

  it('يعيد السجل كما كان ولو رمى النداء', async () => {
    const api = await withPlugin({ saveTranslationKey() { throw new Error('boom'); } }, { isLoggingEnabled: true });
    await expect(api.saveDeviceKey(KEY)).rejects.toThrow('boom');
    expect(globalThis.Capacitor.isLoggingEnabled).toBe(true);
  });
});

describe('Luna من الجهاز', () => {
  function device() {
    let emit; const done = new Map(); const cancelled = [];
    return {
      listeners: 0, cancelled, done,
      emit: (streamId, text) => emit({ streamId, text }),
      saveTranslationKey() {},
      addListener(name, cb) { this.listeners++; emit = cb; return { remove() {} }; },
      deviceTranslate({ streamId }) { return new Promise((resolve) => done.set(streamId, resolve)); },
      async cancelDeviceTranslate({ streamId }) { cancelled.push(streamId); done.get(streamId)({ status: 0 }); },
    };
  }

  it('كل بث يأخذ نصه وحده وبترتيبه، بمستمع واحد', async () => {
    const d = device(); const api = await withPlugin(d);
    const a = []; const b = [];
    const pa = api.deviceTranslate({}, { onChunk: (t) => a.push(t) }); const pb = api.deviceTranslate({}, { onChunk: (t) => b.push(t) });
    await vi.waitFor(() => expect(d.done.size).toBe(2));
    const [ia, ib] = [...d.done.keys()];
    d.emit(ia, 'أ'); d.emit(ib, '1'); d.emit(ia, 'ب'); d.emit('غريب', 'x');
    d.done.get(ia)({ status: 200 }); d.done.get(ib)({ status: 200 });
    expect(await pa).toEqual({ status: 200 }); await pb;
    expect([a, b]).toEqual([['أ', 'ب'], ['1']]);
    d.emit(ia, 'متأخر');
    expect(a).toEqual(['أ', 'ب']);
    expect(d.listeners).toBe(1);
  });

  it('الإلغاء يوقف النداء الأصلي نفسه', async () => {
    const d = device(); const api = await withPlugin(d); const c = new AbortController();
    const p = api.deviceTranslate({}, { signal: c.signal });
    await vi.waitFor(() => expect(d.done.size).toBe(1));
    c.abort();
    await expect(p).rejects.toThrow();
    expect(d.cancelled).toEqual([...d.done.keys()]);
  });
});

describe('الصفحة السريعة', () => {
  it('null لتطبيق أقدم، وتمرر موضع الصفحة لمن يملكها', async () => {
    const old = await withPlugin({ analyzePage() {} });
    expect(await old.quickPage({ path: '/p' })).toBeNull();
    const calls = []; const api = await withPlugin({ async quickPage(o) { calls.push(o); return { textless: true }; } });
    expect(await api.quickPage({ path: '/p', chapterKey: 'c', pageIndex: 3, thumbnail: false })).toEqual({ textless: true });
    expect(calls[0]).toMatchObject({ path: '/p', chapterKey: 'c', pageIndex: 3, thumbnail: false });
  });
});
