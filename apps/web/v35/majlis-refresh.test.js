/**
 * المجلس كان يعيد بناء صفحته كاملة كل 25 ثانية (كل الصور والإطارات) ولو كان التطبيق في الخلفية أو لم يتغير الحضور:
 * تقطيع دوري وإعادة تحميل صور (تدقيق الأداء، 4 ديسمبر 2026). يعيد البناء الآن فقط إن تغيّر الحضور وكان ظاهرًا.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseHTML } from 'linkedom';

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('المجلس لا يعيد بناء نفسه بلا داعٍ', () => {
  it('لا يعيد البناء والتطبيق في الخلفية أو الحضور كما هو، ويعيده حين يتغير', async () => {
    const { document } = parseHTML('<html><body><div id="host"></div></body></html>');
    vi.stubGlobal('document', document);
    vi.stubGlobal('IntersectionObserver', class { observe() {} disconnect() {} unobserve() {} });
    vi.useFakeTimers();
    let presence = [{ userId: 'a', state: 'online' }];
    const sync = { rows: () => [], row: () => null, user: { userId: 'me' }, onChange: () => () => {} };
    const host = document.querySelector('#host');
    const { createMajlis } = await import('./majlis.js');
    const majlis = createMajlis({
      sync, host, presence: async () => presence, avatarNode: () => document.createElement('span'), mountImage: async () => {},
      workFromRef: (ref) => ({ id: ref, title: { english: ref } }), openFrame() {}, openProfile() {}, openShare() {},
      openSheet() {}, closeSheet() {}, pageImage: () => null, preview: () => null,
    });
    let rebuilds = 0;
    const replace = host.replaceChildren.bind(host);
    host.replaceChildren = (...a) => { rebuilds += 1; return replace(...a); };
    majlis.show();
    await vi.advanceTimersByTimeAsync(10);
    const afterOpen = rebuilds;
    await vi.advanceTimersByTimeAsync(25_000 * 3);
    expect(rebuilds).toBe(afterOpen); // الحضور نفسه: لا إعادة بناء
    Object.defineProperty(document, 'hidden', { value: true, configurable: true });
    presence = [{ userId: 'a', state: 'away' }];
    await vi.advanceTimersByTimeAsync(25_000 * 2);
    expect(rebuilds).toBe(afterOpen); // في الخلفية: لا شيء
    Object.defineProperty(document, 'hidden', { value: false, configurable: true });
    await vi.advanceTimersByTimeAsync(25_000);
    expect(rebuilds).toBe(afterOpen + 1); // تغيّر وظاهر: مرة واحدة
    majlis.hide();
  });
});
