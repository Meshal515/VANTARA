import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { withDeadline } from './deadline.js';
import { answerWithin, serverFetch } from './server-api.js';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());
/** شبكة متصلة ولا يصل منها شيء: لا ترد أبدًا، وتسمع الإلغاء كما يفعل fetch. */
const silent = vi.fn((_url, { signal }) => new Promise((_, no) => signal.addEventListener('abort', () => no(signal.reason))));

it('خادم لا يرد: النداء ينتهي بخطأ شبكة، لا ينتظر إلى الأبد', async () => {
  const seen = serverFetch('https://s.test', '/v1/accounts', {}, silent).catch((e) => e);
  await vi.advanceTimersByTimeAsync(19_000);
  expect(await Promise.race([seen, Promise.resolve('ينتظر')])).toBe('ينتظر');
  await vi.advanceTimersByTimeAsync(2000);
  expect(await seen).toMatchObject({ code: 'network_timeout' });
  expect(await seen).toBeInstanceOf(TypeError);
  expect(silent.mock.calls[0][1].signal.aborted).toBe(true);
});
it('الأعمال الطويلة تأخذ وقتها، والكتابة أكثر من القراءة', () => {
  expect(answerWithin('/v1/translate/text-batch', 'POST')).toBeGreaterThan(100_000);
  expect(answerWithin('/v1/media', 'POST')).toBeGreaterThan(100_000);
  expect(answerWithin('/v1/membership/request', 'POST')).toBeGreaterThan(answerWithin('/v1/accounts'));
});
it('إلغاء المنادي يبقى إلغاءه هو، وبعد أول رد لا تقطع المهلة ما يصل بعده', async () => {
  const mine = new AbortController();
  const gone = withDeadline((signal) => silent('u', { signal }), 5000, mine.signal).catch((e) => e);
  mine.abort(new DOMException('left', 'AbortError'));
  expect((await gone).name).toBe('AbortError');
  let kept;
  expect(await withDeadline(async (signal) => { kept = signal; return 'headers'; }, 5000)).toBe('headers');
  await vi.advanceTimersByTimeAsync(60_000);
  expect(kept.aborted).toBe(false);
});
