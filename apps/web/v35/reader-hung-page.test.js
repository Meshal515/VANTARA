import { expect, it, vi } from 'vitest';
import { createScheduler } from './reader-core.js';

it('page requests that never answer give their slots back, so the reader keeps loading', async () => {
  vi.useFakeTimers();
  try {
    const scheduler = createScheduler({ run: (key) => (key.startsWith('hung') ? new Promise(() => {}) : Promise.resolve(key)), concurrency: 3 });
    const hung = [1, 2, 3].map((n) => scheduler.request(`hung${n}`, {}).catch((error) => error.code));
    const next = scheduler.request('page', {});
    let loaded = null;
    void next.then((value) => { loaded = value; });
    await vi.advanceTimersByTimeAsync(60_001);
    expect(await Promise.all(hung)).toEqual(['timeout', 'timeout', 'timeout']);
    expect(loaded).toBe('page');
  } finally {
    vi.useRealTimers();
  }
});
