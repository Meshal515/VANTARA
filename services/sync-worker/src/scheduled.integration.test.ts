/**
 * المهام المجدولة على خادم شخصي (أسراره الثلاثة فقط، بلا مفاتيح الخادم الأصلي): تعمل ولا تنهار، وتُتم ما ينتظرها.
 * المعالج يضبط جدولها نفسه (cloudflare-wizard.js: SERVER_CRONS). بدونها لا يكتمل حذف بعد مهلته على خادم شخصي.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import worker from './secure-index.ts';
import { sqliteEnv } from './test-d1.ts';

afterEach(() => vi.unstubAllGlobals());

describe('scheduled jobs on a personal server', () => {
  it('finish an account deletion whose grace ended, and never crash without the original server’s keys or network', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('offline'); })); // لا شبكة خارجية في الاختبار
    const t = sqliteEnv({
      VANTARA_SESSION_SECRET: 'session-secret-that-is-at-least-32-characters',
      VANTARA_IDENTITY_SECRET: 'identity-secret-for-tests-only-32-chars',
      VANTARA_DEVICE_PEPPER: 'device-pepper-for-tests-only-32-chars-x',
    });
    const now = Date.now();
    t.db.prepare("INSERT INTO accounts (user_id, username, created_at, rev, lifecycle, delete_requested_at, purge_after) VALUES ('gone-1', 'gone_one', 1, 0, 'PENDING_DELETE', ?, ?)")
      .run(now - 2 * 3_600_000, now - 60_000);
    const jobs: Promise<unknown>[] = [];
    await worker.scheduled({ scheduledTime: now }, t.env, { waitUntil: (p: Promise<unknown>) => { jobs.push(p); }, passThroughOnException: () => {} } as never);
    const settled = await Promise.allSettled(jobs);
    expect(settled.filter((r) => r.status === 'rejected').map((r) => String((r as PromiseRejectedResult).reason))).toEqual([]);
    expect((t.db.prepare("SELECT lifecycle FROM accounts WHERE user_id = 'gone-1'").get() as { lifecycle: string }).lifecycle).toBe('DELETED');
  });
});
