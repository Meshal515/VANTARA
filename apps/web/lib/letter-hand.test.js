import { describe, expect, it } from 'vitest';
import { createHand } from './letter-hand.js';

const said = (o = {}) => ({ role: 'speech', heft: 0.17, beat: 2.2, slant: 0, rotate: 0, ...o });
const many = (n, o) => Array.from({ length: n }, (_, i) => said({ heft: 0.16 + (i % 3) * 0.01, ...o }));

describe('يد خطّاط الموقع', () => {
  it('تعرف خطه العادي، فتعرف متى غيّره: أثقل، أو أضيق، أو مائل', () => {
    const hand = createHand(); hand.add(many(30));
    expect(hand.odd(said())).toBe(false); expect([said({ heft: 0.3 }), said({ beat: 3.6 }), said({ slant: 8 })].map((s) => hand.odd(s))).toEqual([true, true, true]);
  });
  it('خطّاط يغيّر بقدر يُؤخذ برأيه، ومن يغيّر في نصف كلامه لا، ومن لا يغيّر أبدًا لم يقل شيئًا', () => {
    const good = createHand(); good.add([...many(40), ...many(5, { heft: 0.3 })]); expect(good.kind).toBe('good');
    const poor = createHand(); poor.add([...many(20), ...many(9, { heft: 0.3 }), ...many(9, { beat: 4 }), ...many(9, { slant: 8 })]); expect(poor.kind).toBe('poor');
    const flat = createHand(); flat.add(many(40)); expect(flat.kind).toBe('flat');
  });
  it('قبل أن تكفي الصفحات: رأي الصفحة وحدها، ولا حكم على الخطّاط', () => {
    const hand = createHand(); hand.add(many(4)); expect(hand.kind).toBe('flat'); expect(hand.odd(said({ odd: true }))).toBe(true); expect(hand.odd(said({ heft: 0.4 }))).toBe(false);
  });
  it('محرك أقدم بلا قياس، ولافتة، ونص مائل: لا تدخل في العادي، ولا تكسر شيئًا', () => {
    const hand = createHand(); hand.add([{ role: 'speech' }, said({ role: 'sign' }), said({ rotate: 12 }), null].filter(Boolean)); expect(hand.saved()).toEqual([]); expect(hand.odd({ role: 'speech' })).toBe(false); expect(hand.odd(null)).toBe(false);
  });
  it('يُحفظ ويعود بحكمه نفسه، ولا يكبر بلا حد', () => {
    const hand = createHand(); hand.add([...many(300), ...many(12, { heft: 0.3 })]); expect(hand.saved().length).toBe(240);
    const back = createHand(JSON.parse(JSON.stringify(hand.saved()))); expect([back.kind, back.odd(said({ heft: 0.3 }))]).toEqual([hand.kind, true]);
  });
});
