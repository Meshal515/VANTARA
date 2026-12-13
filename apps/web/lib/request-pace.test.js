import { describe, expect, it, vi } from 'vitest';
import { createShortCache, pulseInterval } from './request-pace.js';

describe('pulse pace', () => {
  it('slows down when nobody touches the screen, and is fast again on a touch', () => {
    expect(pulseInterval({ hot: false, idleMs: 0 })).toBe(15_000);
    expect(pulseInterval({ hot: false, idleMs: 3 * 60_000 })).toBe(60_000);
    expect(pulseInterval({ hot: true, idleMs: 60_000 })).toBe(4_000);
    expect(pulseInterval({ hot: true, idleMs: 6 * 60_000 })).toBe(30_000);
  });
});

describe('short cache', () => {
  it('several screens asking within the window make one request; a new account or a failure asks again', async () => {
    let time = 0;
    const read = createShortCache({ ttlMs: 10_000, now: () => time });
    const load = vi.fn(async () => load.mock.calls.length);
    expect(await Promise.all([read('a', load), read('a', load)])).toEqual([1, 1]);
    time = 9_000;
    expect(await read('a', load)).toBe(1);
    expect(await read('b', load)).toBe(2);
    time = 30_000;
    expect(await read('b', load)).toBe(3);
    const failing = vi.fn(async () => { throw new Error('offline'); });
    time = 60_000;
    await expect(read('b', failing)).rejects.toThrow('offline');
    expect(await read('b', load)).toBe(4);
  });
});
