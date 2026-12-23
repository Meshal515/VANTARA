import { describe, expect, it } from 'vitest';
import { createUsageMeter, USAGE_FLUSH_MS } from './usage-meter.js';

function setup({ at = Date.parse('2026-12-23T10:00:00Z') } = {}) {
  const data = new Map(), sent = [], state = { at, who: 'srv:me' };
  const storage = { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v), removeItem: (k) => void data.delete(k) };
  const make = () => createUsageMeter({ enqueue: (x) => sent.push({ who: state.who, ...x }), scope: () => state.who, storage, now: () => state.at });
  const run = (meter, minutes) => { for (let i = 0; i < minutes * 2; i++) { state.at += 30_000; meter.add(30_000); } };
  return { data, sent, state, make, run };
}
const total = (sent) => sent.reduce((n, x) => n + x.activeMs, 0);

describe('وقت الاستخدام', () => {
  it('ساعة استخدام = ست عمليات لا ثلاثون، ولا يضيع منها شيء، ولا تتجاوز عملية سقف الخادم', () => {
    const t = setup(), meter = t.make();
    t.run(meter, 60); meter.flush();
    expect(t.sent).toHaveLength(6);
    expect(total(t.sent)).toBe(3_600_000);
    expect(Math.max(...t.sent.map((x) => x.activeMs))).toBeLessThanOrEqual(15 * 60_000);
    expect(USAGE_FLUSH_MS).toBeLessThan(15 * 60_000);
  });
  it('إغلاق قسري: ما جُمع يُرسل في الفتح القادم مرة واحدة', () => {
    const t = setup();
    t.run(t.make(), 5);
    expect(t.sent).toEqual([]);
    const again = t.make();
    again.add(1); again.flush();
    expect(total(t.sent)).toBe(300_001);
    const third = t.make(); third.add(1); third.flush();
    expect(total(t.sent)).toBe(300_001);
  });
  it('وقت حساب لا يُحسب لحساب آخر على الجهاز نفسه', () => {
    const t = setup(), meter = t.make();
    t.run(meter, 3);
    t.state.who = 'srv:brother'; t.run(meter, 2); meter.flush();
    t.state.who = 'srv:me'; meter.add(1); meter.flush();
    expect(t.sent.map((x) => [x.who, x.activeMs])).toEqual([['srv:brother', 120_000], ['srv:me', 180_001]]);
  });
  it('بعد منتصف الليل: وقت أمس لأمس', () => {
    const t = setup({ at: Date.parse('2026-12-23T23:57:00Z') }), meter = t.make();
    t.run(meter, 6); meter.flush();
    expect(t.sent.map((x) => x.day)).toEqual(['2026-12-23', '2026-12-24']);
    expect(total(t.sent)).toBe(360_000);
  });
});
