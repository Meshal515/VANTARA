import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const kv = new Map();
vi.mock('./chapter-store.js', () => ({ readKv: async (k) => kv.get(k) ?? null, writeKv: async (k, value) => { kv.set(k, { value }); return k; } }));
const KEY = ['sk', 'proj', 'abcdefghijklmnopqrstuvwxyz0123456789'].join('-');
const page = { pageHash: 'a'.repeat(64), pageIndex: 0, seriesRef: 'ext:w', chapterKey: 'c', sourceLang: 'en', regions: [{ id: 'r1', source: 'HELLO', kind: 'speech', box: [0, 0, 1, 1] }], image: { mediaType: 'image/jpeg', data: '', width: 10, height: 10 } };
let set;
let native;
beforeEach(() => {
  vi.resetModules();
  kv.clear();
  set = false;
  native = { translationKey: async () => ({ set, last4: '6789' }), saveTranslationKey: async () => { set = true; return { set, last4: '6789' }; }, removeTranslationKey: async () => { set = false; return { set }; }, addListener: async () => ({ remove() {} }), deviceTranslate: vi.fn(async () => ({ status: 401 })) };
  vi.stubGlobal('Capacitor', { Plugins: { Translation: native } });
});
afterEach(() => vi.unstubAllGlobals());

it('with a key on this device nothing goes to the server; without one, and after deleting it, the server is used', async () => {
  const { streamText } = await import('./translate.js');
  const { removeDeviceKey, saveDeviceKey } = await import('./translate-key.js');
  const stream = vi.fn(async () => ({ status: 200 }));
  const send = () => streamText({ stream }, '/v1/translate/text-batch', { stream: true, pages: [page] }, {});
  await send();
  expect(stream).toHaveBeenCalledTimes(1);
  await saveDeviceKey(KEY);
  const answer = await send();
  await answer.response.text();
  expect(stream).toHaveBeenCalledTimes(1);
  expect(native.deviceTranslate).toHaveBeenCalled();
  expect(JSON.stringify(native.deviceTranslate.mock.calls)).not.toContain(KEY);
  expect(JSON.stringify([...kv])).not.toContain(KEY);
  await removeDeviceKey();
  await send();
  expect(stream).toHaveBeenCalledTimes(2);
});

it('the debug bridge does not print the call that carries the key', async () => {
  const { saveDeviceKey } = await import('./translate-key.js');
  const printed = [];
  const cap = globalThis.Capacitor;
  cap.isLoggingEnabled = true;
  native.saveTranslationKey = (args) => { if (cap.isLoggingEnabled) printed.push(args); return Promise.resolve({ set: true, last4: '6789' }); };
  await saveDeviceKey(KEY);
  expect(printed).toEqual([]);
  expect(cap.isLoggingEnabled).toBe(true);
});

it('a local account without a key on the device is told so, without a request', async () => {
  const { streamText } = await import('./translate.js');
  const stream = vi.fn();
  expect(await streamText({ localMode: true, stream }, '/x', {}, {})).toEqual({ status: 503, error: 'translation_not_configured' });
  expect(stream).not.toHaveBeenCalled();
});
