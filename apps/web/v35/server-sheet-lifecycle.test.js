import { parseHTML } from 'linkedom';
import { afterEach, expect, it, vi } from 'vitest';
import { createServerSheet } from './server-sheet.js';

afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); vi.unstubAllGlobals(); });
it('destroys scheduled measurements, fling timers, media-query listeners and future callbacks', () => {
  vi.useFakeTimers();
  const { document, Event } = parseHTML('<html><body><main></main></body></html>');
  const listeners = new Set();
  const mq = { matches: false, addEventListener: (_event, fn) => listeners.add(fn), removeEventListener: (_event, fn) => listeners.delete(fn) };
  vi.stubGlobal('matchMedia', () => mq);
  vi.stubGlobal('requestAnimationFrame', fn => setTimeout(fn, 0));
  vi.stubGlobal('cancelAnimationFrame', clearTimeout);
  const body = document.querySelector('main');
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
  const picked = vi.fn();
  const ui = createServerSheet(body, { el, onPick: picked, media: { title: 'A', description: 'Description', backdrop: 'https://example.test/a.jpg' } });
  ui.update({ routes: [{ id: 'r', sourceId: 'wit', state: 'READY', probed: true, quality: 1080 }], settled: true });
  ui.scroll.dispatchEvent(new Event('scroll'));
  ui.scroll.dispatchEvent(new Event('touchend'));
  expect(vi.getTimerCount()).toBeGreaterThan(0); expect(listeners.size).toBe(2);
  expect(typeof ui.destroy).toBe('function'); ui.destroy(); ui.destroy();
  expect(vi.getTimerCount()).toBe(0); expect(listeners.size).toBe(0);
  const text = body.textContent;
  ui.scroll.dispatchEvent(new Event('scroll')); ui.scroll.dispatchEvent(new Event('touchend'));
  ui.best.click(); ui.update({ routes: [], settled: true }); vi.runAllTimers();
  expect(body.textContent).toBe(text); expect(picked).not.toHaveBeenCalled();
  expect(vi.getTimerCount()).toBe(0);
  for (const img of body.querySelectorAll('img')) { expect(img.onload).toBeNull(); expect(img.onerror).toBeNull(); }
});

// قراءة الكود (1 يناير 2027): قيم التمرير كانت على الورقة كلها، فكل إطار تمرير يعيد أسلوب كل صف سيرفر تحتها
const sheetIn = (ua, supports) => {
  vi.useFakeTimers();
  const { document, Event } = parseHTML('<html><body><main></main></body></html>');
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal('requestAnimationFrame', fn => setTimeout(fn, 0)); vi.stubGlobal('cancelAnimationFrame', clearTimeout);
  vi.stubGlobal('navigator', { userAgent: ua }); vi.stubGlobal('CSS', { supports: () => supports });
  const body = document.querySelector('main');
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
  const ui = createServerSheet(body, { el, onPick() {}, media: { title: 'A', backdrop: 'https://example.test/a.jpg' } });
  const said = []; const set = body.style.setProperty.bind(body.style);
  body.style.setProperty = (k, v) => { said.push(k); set(k, v); };
  const scrollTo = (y) => { ui.scroll.scrollTop = y; ui.scroll.dispatchEvent(new Event('scroll')); vi.runOnlyPendingTimers(); };
  return { body, scrollTo, said, art: body.querySelector('.ss-art'), ui, Event };
};
const webview = (n) => `Mozilla/5.0 (Linux; Android 16; wv) Chrome/${n}.0.0.0 Mobile Safari/537.36`;
it('التمرير لا يكتب شيئًا على الورقة نفسها، وحيث يحرّك CSS البطاقة لا يكتب الكود قيمها', () => {
  const s = sheetIn(webview(160), true);
  for (const y of [10, 200, 900]) s.scrollTo(y);
  expect(s.said).toEqual([]);
  expect(s.body.classList.contains('ss-written')).toBe(false);
  expect(s.art.style.getPropertyValue('--ss-p')).toBe('0');
  s.ui.scroll.dispatchEvent(new s.Event('touchstart')); s.ui.scroll.dispatchEvent(new s.Event('touchend')); vi.runOnlyPendingTimers();
  expect(s.body.className).not.toContain('ss-written');
});
it('WebView يحبس به التمرير، أو محرك بلا خط زمني: المتغيرات وحدها من أول إطار، ولا حركة مربوطة في أي لحظة', () => {
  for (const [ua, supports] of [[webview(155), true], [webview(112), false]]) {
    const s = sheetIn(ua, supports);
    expect(s.body.classList.contains('ss-written')).toBe(true);
    s.scrollTo(5000);
    expect(s.art.style.getPropertyValue('--ss-p')).toBe('1.000');
    expect(s.said).toEqual([]);
    s.ui.scroll.dispatchEvent(new s.Event('touchstart'));
    expect(s.body.classList.contains('ss-written')).toBe(true);
    s.ui.destroy();
  }
});
