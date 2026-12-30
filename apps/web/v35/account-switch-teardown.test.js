// تبديل الحساب يبني قشرة جديدة: ما اشتركت فيه القديمة خارجها (window، ومدير التنزيلات الواحد) يُفك، وإلا بقيت كلها في
// الذاكرة وكررت رسائلها. القياس على التطبيق كاملًا: tools/ui-qa/leaks.mjs account.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { parseHTML } from 'linkedom';

const listeners = new Set();
const item = { id: 'a', kind: 'manga', state: 'ready', work: { title: 'Work 1', ref: 'x' }, number: 1 };
vi.mock('../lib/downloads/index.js', () => ({ downloads: async () => ({ manager: { list: () => [], get: () => null, subscribe: (fn) => { listeners.add(fn); return () => listeners.delete(fn); } }, store: {}, caps: { manga: true } }), nativeDownloads: () => null }));

let doc, live;
beforeEach(() => {
  listeners.clear(); live = 0;
  const { window, document } = parseHTML('<html><body><div id="host"></div></body></html>');
  doc = document;
  const add = window.addEventListener, remove = window.removeEventListener;
  vi.stubGlobal('document', document);
  vi.stubGlobal('window', Object.assign(window, { addEventListener(...a) { live += 1; return add.apply(window, a); }, removeEventListener(...a) { live -= 1; return remove.apply(window, a); } }));
  class Observer { observe() { live += 1; this.on = true; } disconnect() { if (this.on) live -= 1; this.on = false; } }
  vi.stubGlobal('ResizeObserver', class extends Observer { observe() { if (!this.on) super.observe(); } });
  vi.stubGlobal('MutationObserver', Observer);
  vi.stubGlobal('requestAnimationFrame', () => 1);
  vi.stubGlobal('cancelAnimationFrame', () => {});
});
afterEach(() => vi.unstubAllGlobals());

it('التنزيلات: رسالة «على الجهاز» مرة واحدة بعد ثلاثة تبديلات', async () => {
  const { createDownloadsUI } = await import('./downloads.js');
  const toast = vi.fn();
  const make = () => createDownloadsUI({ q: () => null, el: (t) => doc.createElement(t), toast, openSheet() {}, closeSheet() {}, showPage() {}, root: doc.body, currentPage: () => 'home' });
  let ui = make();
  await vi.waitFor(() => expect(listeners.size).toBe(1));
  for (let i = 0; i < 3; i += 1) { ui.destroy?.(); ui = make(); await new Promise((r) => { setTimeout(r, 0); }); }
  for (const fn of listeners) fn({ type: 'completed', item });
  expect(toast).toHaveBeenCalledTimes(1);
  // قشرة ذهبت قبل أن يجهز المدير لا تشترك بعده
  ui.destroy?.();
  make().destroy?.();
  await new Promise((r) => { setTimeout(r, 0); });
  expect(listeners.size).toBe(0);
});

it('الملف الشخصي: لا مراقب ولا مستمع على window بعد الفك', async () => {
  const { createProfile } = await import('./profile.js');
  const profile = createProfile({ host: doc.getElementById('host'), me: () => 'u1', sync: { rows: () => [], user: null }, q: () => null });
  expect(live).toBeGreaterThan(0);
  profile.destroy?.();
  expect(live).toBe(0);
});

it('الحركة: قشرة تُفك لا تبقى فيها حركة تمسكها، موقوفة كانت أو في قسم نائم أو من خارج النظام', async () => {
  const { releaseMotion } = await import('./motion-system.js');
  const motion = () => ({ onfinish: () => {}, oncancel: () => {}, cancel: vi.fn() });
  const alive = [motion(), motion(), { ...motion(), cancel: vi.fn(() => { throw new Error('InvalidStateError'); }) }, motion()];
  const root = { getAnimations: vi.fn(() => alive) };
  releaseMotion(root);
  expect(root.getAnimations).toHaveBeenCalledWith({ subtree: true });
  for (const a of alive) { expect(a.cancel).toHaveBeenCalledTimes(1); expect([a.onfinish, a.oncancel]).toEqual([null, null]); }
  expect(() => { releaseMotion(null); releaseMotion({}); }).not.toThrow();
  // صورة ما زالت تُحمَّل تُوقف، والجاهزة لا تُمس
  const img = (complete) => ({ complete, onload: () => {}, onerror: () => {}, removeAttribute: vi.fn() });
  const loading = img(false), ready = img(true);
  releaseMotion({ querySelectorAll: () => [loading, ready] });
  expect([loading.onload, loading.onerror]).toEqual([null, null]);
  expect(loading.removeAttribute).toHaveBeenCalledWith('src');
  expect(ready.removeAttribute).not.toHaveBeenCalled();
});

it('لا كود يطلب `finished` من حركة: WebView 113 وأقدم لا يحرر بعده حركة أُلغيت، فتبقى الصفحة والقشرة في الذاكرة', async () => {
  const { readdirSync, readFileSync } = await import('node:fs');
  const { join } = await import('node:path');
  const web = join(import.meta.dirname, '..');
  const files = readdirSync(web, { recursive: true }).map(String).filter((f) => f.endsWith('.js') && !/test|node_modules|server-bundle|vendor/.test(f));
  const asks = files.filter((f) => /\.finished\s*(\?\.|\.)\s*(then|catch|finally)/.test(readFileSync(join(web, f), 'utf8').replace(/startViewTransition\([^)]*\)\.finished/g, '')));
  expect(asks).toEqual([]);
});
