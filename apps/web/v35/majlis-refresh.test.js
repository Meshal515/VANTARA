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

  const openMajlis = async (presence) => {
    const { document } = parseHTML('<html><body><div id="host"></div></body></html>');
    vi.stubGlobal('document', document);
    vi.stubGlobal('IntersectionObserver', class { observe() {} disconnect() {} unobserve() {} });
    vi.useFakeTimers();
    const host = document.querySelector('#host');
    const { createMajlis } = await import('./majlis.js');
    const accounts = [{ user_id: 'me', username: 'أنا' }, { user_id: 'a', username: 'دحمي' }];
    const majlis = createMajlis({ sync: { rows: (t, f) => (t === 'accounts' ? accounts.filter(f) : []), row: () => null, user: { userId: 'me' } }, host, presence, avatarNode: () => document.createElement('span'), mountImage: async () => {}, workFromRef: (id) => ({ id }), openProfile() {}, openShare() {}, preview() {} });
    let rebuilds = 0;
    const replace = host.replaceChildren.bind(host);
    host.replaceChildren = (...n) => { rebuilds += 1; return replace(...n); };
    majlis.show();
    await vi.advanceTimersByTimeAsync(10);
    return { majlis, host, built: () => rebuilds };
  };

  it('صديق متصل تتجدد نبضته كل سؤال: لا إعادة بناء ما دام ما يُرى هو نفسه', async () => {
    const { majlis, host, built } = await openMajlis(async () => [{ userId: 'a', status: 'ONLINE', lastSeenAt: Date.now() }]);
    const start = built();
    await vi.advanceTimersByTimeAsync(100_000);
    expect(built()).toBe(start);
    expect(host.textContent).toContain('متصل');
    majlis.hide();
  });

  it('انقطاع لحظي (رد فارغ) لا يقلب أصدقاءك «غير متصل»', async () => {
    let online = true;
    const { majlis, host } = await openMajlis(async () => (online ? [{ userId: 'a', status: 'ONLINE', lastSeenAt: Date.now() }] : []));
    online = false;
    await vi.advanceTimersByTimeAsync(30_000);
    expect(host.querySelectorAll('.mj-member--online')).toHaveLength(1);
    majlis.hide();
  });
});
