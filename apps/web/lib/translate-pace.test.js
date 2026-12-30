import { afterEach, describe, expect, it, vi } from 'vitest';
import { simulate, virtualClock } from '../../../tools/ui-qa/translate-sim.mjs';

// فصل كامل بأزمنة جوال المالك وبساعة وهمية: خط الصفحة والطابور حقيقيان. الأرقام لأزمنة مفروضة، والمُثبت هو الترتيب والوتيرة.
let clock;
const chapter = (options) => simulate({ ...options, clock: (clock = virtualClock()) });
vi.stubGlobal('localStorage', { getItem: () => null, setItem() {}, removeItem() {} });
afterEach(() => clock.restore());

describe('the phone works for the pages you read, not for the whole chapter at once', () => {
  it('leaving a long chapter early costs what was read and a little more, and never made you wait', async () => {
    const left = await chapter({ pages: 200, read: 6, leave: 30 });
    expect(left.device.quick + left.device.render).toBeLessThan(130); // كان 259
    expect(left.stalls.every(([page]) => page === 0)).toBe(true);
  });

  it('a fast reader never catches up with the text, cool or warm', async () => {
    for (const heat of [0, 1]) {
      const read = await chapter({ pages: 100, read: 1.6, art: 0, heat });
      expect(read.stalls.every(([page]) => page === 0)).toBe(true);
      clock.restore();
    }
  });

  it('on a warm phone nothing far is read until you come near it', async () => {
    const waiting = await chapter({ pages: 100, heat: 1, copy: 120 });
    expect(waiting.quick).toBeLessThanOrEqual(21);
  });

  it('a chapter you asked to prepare still runs at full speed, and on a hot phone it creeps instead of stopping for good', async () => {
    expect((await chapter({ pages: 100, via: 'job' })).chapter).toBeLessThan(75);
    clock.restore();
    const hot = await chapter({ pages: 6, via: 'job', heat: 2 });
    expect(hot.quick).toBe(6);
  });
});

it('warmth does not slow Luna: as many requests are on their way at thermal 2 as on a cool phone', async () => {
  const cool = await chapter({ pages: 20 });
  clock.restore();
  const warm = await chapter({ pages: 20, heat: 1 });
  expect(warm.most).toBe(cool.most);
  expect(warm.chapter).toBeLessThan(cool.chapter + 1);
});

describe('the review of what was missed never slows a page', () => {
  it('first Arabic, last Arabic, readable page and finished picture come at the same moment with it and without it, on any reader', async () => {
    for (const drops of [0.2, 1]) for (const read of [null, 1.6, 4]) {
      const runs = [];
      for (const review of [false, true]) { runs.push(await chapter({ pages: 60, drops, read, review })); clock.restore(); }
      const [without, withIt] = runs;
      const moments = (run) => run.seen.map(({ first, text, ready, final, fail }) => ({ first, text, ready, final, fail }));
      expect(moments(withIt)).toEqual(moments(without));
      expect(withIt.stalls).toEqual(without.stalls);
      // النداءات نفسها بترتيبها ووقتها؛ وما زاد كله من المراجعة: مقصوصات، ورسم ثانٍ لصفحة رُسمت
      const drawn = new Set();
      const own = ({ events }) => events.filter(([kind, page]) => kind !== 'review' && !(kind === 'render' && (drawn.has(page) || !drawn.add(page))));
      const before = own(without);
      drawn.clear();
      expect(own(withIt)).toEqual(before);
      expect(without.reviewCalls).toBe(0);
      if (read) expect([withIt.reviewCalls > 0, withIt.stillForeign]).toEqual([true, 0]);
    }
  });
});
