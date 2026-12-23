import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createPresencePace, presenceGap } from './presence-pace.js';

let listeners;
beforeEach(() => { vi.useFakeTimers(); listeners = new Map(); vi.stubGlobal('document', { addEventListener: (t, f) => listeners.set(t, f), removeEventListener: (t) => listeners.delete(t) }); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

it('شاشة متروكة ساعة تسأل الخادم نحو 80 مرة لا 720، وأول لمسة تسأل فورًا', async () => {
  let asked = 0;
  const pace = createPresencePace({ every: 5_000, ask: () => { asked += 1; } });
  pace.start();
  await vi.advanceTimersByTimeAsync(55_000);
  expect(asked).toBe(11); // وأنت حاضر: كل 5 ث كما كان
  await vi.advanceTimersByTimeAsync(3_600_000 - 55_000);
  expect(asked).toBeLessThan(85);
  const idle = asked;
  listeners.get('pointerdown')();
  expect(asked).toBe(idle + 1);
  await vi.advanceTimersByTimeAsync(5_000);
  expect(asked).toBe(idle + 2);
  pace.stop();
  await vi.advanceTimersByTimeAsync(120_000);
  expect(asked).toBe(idle + 2);
  expect(listeners.size).toBe(0);
});

it('المجلس لا يصير أسرع من إيقاعه، ويهدأ إلى دقيقة', () => {
  expect([0, 90_000, 400_000].map((idle) => presenceGap(25_000, idle))).toEqual([25_000, 25_000, 60_000]);
});
