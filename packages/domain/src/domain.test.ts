import { describe, expect, it } from 'vitest';
import { redactForViewers, statusFor } from './index.ts';

describe('presence status', () => {
  it('reports READING only while a work is open', () => {
    expect(statusFor(1_000, { reading: true })).toBe('READING');
    expect(statusFor(1_000, { reading: false })).toBe('ONLINE');
  });

  it('decays to IDLE then OFFLINE', () => {
    expect(statusFor(59_999, { reading: true })).toBe('READING');
    expect(statusFor(60_000, { reading: true })).toBe('IDLE');
    expect(statusFor(89_999, { reading: true })).toBe('IDLE');
    expect(statusFor(90_000, { reading: true })).toBe('OFFLINE');
  });

  it('hides the work but keeps presence while incognito', () => {
    const redacted = redactForViewers(
      {
        userId: 'u1',
        username: 'mansour',
        status: 'READING',
        seriesTitle: 'Nano Machine',
        chapterLabel: '184',
        progress: 0.63,
      },
      { incognito: true },
    );
    expect(redacted).toEqual({ userId: 'u1', username: 'mansour', status: 'ONLINE' });
  });

  it('leaves presence untouched when not incognito', () => {
    const full = {
      userId: 'u1',
      username: 'mansour',
      status: 'READING' as const,
      seriesTitle: 'Nano Machine',
    };
    expect(redactForViewers(full, { incognito: false })).toEqual(full);
  });
});
