import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import v8 from 'node:v8';
import vm from 'node:vm';
import { expect, it } from 'vitest';
import { releaseRemovedListeners } from './native-listeners.js';

// ملف الجسر الذي يُحقن في الـAPK نفسه، وأندرويد بديل يجيب كما يجيب Bridge.java: المستمع يُحفظ، والإزالة لا رد لها
const android = dirname(createRequire(import.meta.url).resolve('@capacitor/android/package.json'));
const source = readFileSync(join(android, 'capacitor/src/main/assets/native-bridge.js'), 'utf8');
v8.setFlagsFromString('--expose_gc');
const gc = vm.runInNewContext('gc');

function bridge() {
  const sent = [];
  class Page { get cookie() { return ''; } set cookie(_) {} }
  class Request { open() {} send() {} abort() {} setRequestHeader() {} getAllResponseHeaders() {} getResponseHeader() {} }
  const win = {
    console: { debug() {}, warn() {}, error() {}, log() {} }, document: new Page(), XMLHttpRequest: Request, fetch: async () => {}, location: { href: 'https://localhost/' },
    androidBridge: { postMessage: (text) => sent.push(JSON.parse(text)) },
  };
  win.window = win;
  new Function('globalThis', 'self', 'window', 'global', 'document', 'Document', 'HTMLDocument', source)(win, win, win, win, win.document, Page, Page);
  const emit = (data) => { for (const c of sent.filter((x) => x.methodName === 'addListener')) win.androidBridge.onmessage({ data: JSON.stringify({ callbackId: c.callbackId, pluginId: c.pluginId, methodName: 'addListener', success: true, save: true, data }) }); };
  return { cap: win.Capacitor, sent, emit };
}

/** قشرة كبيرة يمسكها مستمع، ثم يُزال: هل تحررت؟ */
async function shellAfterRemoval(cap) {
  const mount = () => {
    const shell = { nodes: new Array(1000).fill('x') };
    const handle = cap.addListener('AnimeEngine', 'playback', () => shell.nodes.length);
    return { ref: new WeakRef(shell), handle };
  };
  const { ref, handle } = mount();
  await handle.remove();
  for (let i = 0; i < 5; i += 1) { await new Promise((r) => setTimeout(r, 0)); gc(); }
  return ref.deref();
}

it('مستمع أُزيل لا يُبقي ما كان يمسكه في الذاكرة، والجسر وحده كان يبقيه', async () => {
  const plain = bridge();
  expect(await shellAfterRemoval(plain.cap)).toBeDefined();
  const fixed = bridge();
  releaseRemovedListeners(fixed.cap);
  expect(await shellAfterRemoval(fixed.cap)).toBeUndefined();
  expect(fixed.sent.map((x) => x.methodName)).toEqual(['addListener', 'removeListener']);
  expect(fixed.sent[1].options.callbackId).toBe(fixed.sent[0].callbackId);
});

it('الأحداث تصل كما هي حتى الإزالة، ولا يصل بعدها شيء، والتركيب مرتين لا يغلّف مرتين', async () => {
  const { cap, emit } = bridge();
  releaseRemovedListeners(cap);
  const once = cap.addListener;
  releaseRemovedListeners(cap);
  expect(cap.addListener).toBe(once);
  const a = [], b = [];
  const first = cap.addListener('P', 'e', (x) => a.push(x));
  cap.addListener('P', 'e', (x) => b.push(x));
  emit({ n: 1 });
  await first.remove();
  emit({ n: 2 });
  expect(a).toEqual([{ n: 1 }]);
  expect(b).toEqual([{ n: 1 }, { n: 2 }]);
  expect(() => releaseRemovedListeners(undefined)).not.toThrow();
});
