import { afterEach, beforeEach, expect, it, vi } from 'vitest';

let healImage, online;
beforeEach(async () => {
  vi.useFakeTimers(); vi.resetModules();
  vi.stubGlobal('addEventListener', (type, fn) => { if (type === 'online') online = fn; });
  vi.stubGlobal('navigator', { onLine: true });
  ({ healImage } = await import('./image-heal.js'));
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
/** صورة تفشل كل مرة تُطلب حتى يُسمح لها. */
const image = (sources, state = { up: false }) => { const seen = []; const img = { isConnected: true, seen, state, gone: false, set src(v) { seen.push(v); if (!state.up) { if (!healImage(img, sources)) img.gone = true; } } }; return img; };

it('انقطاع لحظي: الصورة تُطلب من جديد وحدها وتصل', () => {
  const img = image(['https://a/1.jpg', 'https://a/2.jpg']);
  img.src = 'https://a/1.jpg';
  vi.advanceTimersByTime(4_000);
  img.state.up = true;
  vi.advanceTimersByTime(60_000);
  expect(img.seen).toEqual(['https://a/1.jpg', 'https://a/1.jpg', 'https://a/2.jpg']);
  expect(img.gone).toBe(false);
});
it('رابط ميت: ثلاث محاولات ثم تنتهي، لا طلب بلا نهاية', () => {
  const img = image(['https://a/404.jpg']);
  img.src = 'https://a/404.jpg';
  vi.advanceTimersByTime(3_600_000);
  expect(img.seen).toHaveLength(4);
  expect(img.gone).toBe(true);
});
it('بلا شبكة: لا تُحرق المحاولات، وتُطلب لحظة عودتها', () => {
  vi.stubGlobal('navigator', { onLine: false });
  const img = image(['https://a/1.jpg']);
  img.src = 'https://a/1.jpg';
  vi.advanceTimersByTime(600_000);
  expect(img.seen).toHaveLength(1);
  img.state.up = true; online();
  expect(img.seen).toHaveLength(2);
});
it('صورة غادرت الشاشة لا يُطلب لها شيء، وصورة محلية لا تُعاد', () => {
  const img = image(['https://a/1.jpg']);
  img.src = 'https://a/1.jpg';
  img.isConnected = false;
  vi.advanceTimersByTime(600_000);
  expect(img.seen).toHaveLength(1);
  expect(healImage({ isConnected: true }, ['data:image/png;base64,x', null])).toBe(false);
});
