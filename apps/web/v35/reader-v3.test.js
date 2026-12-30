import { describe, expect, it } from 'vitest';
import { createStallClock, translationReady } from './reader-translate.js';
import { formatReport, readerStall } from '../lib/translate-perf.js';

describe('v3 reader stall clock', () => {
  it('a quarantined partial result is not ready and cannot end reader waiting', () => {
    expect(translationReady({incomplete:true,image:null,translated:0})).toBe(false);
    expect(translationReady(null)).toBe(false);
    expect(translationReady({incomplete:false,image:null,translated:0,regions:[]})).toBe(true);
    expect(translationReady({incomplete:false,image:'arabic.webp',translated:2})).toBe(true);
  });
  it('measures only time spent on a page that was not ready', () => {
    let t = 0;
    const rec = [];
    const clock = createStallClock({ now: () => t, record: e => rec.push(e) });
    clock.view({ chapterKey: 'c', pageIndex: 0, ready: true });
    t = 1000;
    clock.view({ chapterKey: 'c', pageIndex: 1, ready: false });
    t = 3500;
    clock.settled({ chapterKey: 'c', pageIndex: 1 });
    t = 4000;
    clock.view({ chapterKey: 'c', pageIndex: 2, ready: false });
    t = 4200;
    clock.view({ chapterKey: 'c', pageIndex: 3, ready: true }); // left page 2 before it was ready
    clock.settled({ chapterKey: 'c', pageIndex: 2 }); // late result: not a stall anymore
    expect(rec).toEqual([
      expect.objectContaining({ from: 'stall', pageIndex: 1, stallMs: 2500, outcome: 'ready' }),
      expect.objectContaining({ from: 'stall', pageIndex: 2, stallMs: 200, outcome: 'left' }),
    ]);
    expect(readerStall(rec)).toMatchObject({ views: 2, totalMs: 2700, maxMs: 2500 });
    expect(formatReport(rec)).toContain('انتظار القارئ (المعيار الأول، الهدف صفر): 2.70 ث');
  });
});
