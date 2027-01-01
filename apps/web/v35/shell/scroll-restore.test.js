// الرجوع إلى صفحة تُرسم من جديد: الموضع يعود حين تطول، وإن رجعت أقصر مما كانت فأقرب موضع لها.
// كان الشرط «طولها كما كان بالضبط»: صفحة أقصر 12px تترك القارئ عند الموضع الذي قصّها الطول الأول (1126 بدل 2349).
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createAccountSecurity } from './account-security.js';

let page, grow;
const HIGH = 844;
beforeEach(() => {
  vi.useFakeTimers();
  page = { height: 2006, y: 0 };
  const win = { get scrollY() { return page.y; }, scrollTo: ({ top }) => { page.y = Math.max(0, Math.min(top, page.height - HIGH)); } };
  vi.stubGlobal('window', win);
  vi.stubGlobal('innerHeight', HIGH);
  vi.stubGlobal('document', { documentElement: { get scrollHeight() { return page.height; } } });
  vi.stubGlobal('addEventListener', vi.fn());
  vi.stubGlobal('removeEventListener', vi.fn());
  vi.stubGlobal('ResizeObserver', class { constructor(fn) { grow = (height) => { page.height = height; page.y = Math.min(page.y, height - HIGH); fn([]); }; } observe() {} disconnect() {} });
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
const restore = (top) => createAccountSecurity({ scrollRestore: 0, scrollRestoreCleanup: null }).restoreScroll(top);

it('الفصول وصلت بعد الهيكل: الموضع نفسه تمامًا', () => {
  restore(2349);
  expect(page.y).toBe(2006 - HIGH);
  grow(3193);
  expect(page.y).toBe(2349);
});
it('رجعت أقصر قليلًا مما كانت: آخرها، لا حيث قصّها الهيكل', () => {
  restore(2349);
  grow(3181);
  expect(page.y).toBe(3181 - HIGH);
});
it('محتوى يصل على دفعات: لا قفز مع كل دفعة، ثم أقرب موضع حين لا تطول أكثر', () => {
  restore(2349);
  const first = page.y;
  grow(2400);
  expect(page.y).toBe(first);
  vi.advanceTimersByTime(1000);
  expect(page.y).toBe(2400 - HIGH);
});
// الكمبيوتر: رجع من عمل وضغط قسمًا آخر بالماوس، فدخله من نصفه (لا لمس ولا عجلة توقف الاستعادة)
it('أي يد توقف الاستعادة: لمس، أو ضغطة ماوس، أو عجلة، أو مفتاح', () => {
  for (const type of ['touchstart', 'pointerdown', 'wheel', 'keydown']) {
    const on = {}; vi.stubGlobal('addEventListener', (t, fn) => { on[t] = fn; });
    page.height = 2006; page.y = 0;
    restore(600);
    expect(page.y, type).toBe(600);
    on[type](); page.y = 0; // صعد أو دخل قسمًا آخر
    grow(3193); vi.advanceTimersByTime(3100);
    expect(page.y, type).toBe(0);
  }
});
