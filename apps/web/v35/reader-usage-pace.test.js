import { expect, it, vi } from 'vitest';
import { createReaderScroll } from './reader/scroll-progress.js';

it('زمن القراءة على ويندوز: دقيقة كاملة في كل كتابة على الخادم، والباقي عند الخروج، ولا يضيع شيء', () => {
  const sent = [];
  const seg = { id: 's', pages: [], slots: [], activeMs: 0, row: { number: 1 } };
  const reader = createReaderScroll(new Proxy({ keyOf: () => 'k', writePosition() {}, ctx: { title: 'W' }, ref: 'w', nativeTime: false, sync: { user: { userId: 'u' }, enqueue: (op, p) => sent.push([op, p.activeMs]) }, readerTogetherSection: () => ({ segs: [seg], state: { seg: null } }) }, { get: (t, k) => t[k] }));
  // ساعة قراءة: القارئ يفرّغ كل 5 ثوانٍ
  for (let t = 5; t <= 3600; t += 5) { seg.activeMs = t * 1000; reader.flushProgress(); }
  expect(sent.every(([op]) => op === 'usage.work')).toBe(true);
  expect(sent).toHaveLength(60);
  seg.activeMs += 12_000;
  reader.flushProgress();
  expect(sent).toHaveLength(60);
  reader.flushProgress({ final: true });
  expect(sent.reduce((n, [, ms]) => n + ms, 0)).toBe(3_612_000);
  vi.restoreAllMocks();
});
