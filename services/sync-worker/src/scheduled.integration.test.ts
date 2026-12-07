/**
 * المهام المجدولة على خادم شخصي (أسراره الثلاثة فقط، بلا مفاتيح الخادم الأصلي): تعمل ولا تنهار، وتُتم ما ينتظرها.
 * المعالج يضبط جدولها نفسه (cloudflare-wizard.js: SERVER_CRONS). بدونها لا يكتمل حذف بعد مهلته على خادم شخصي.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import worker from './secure-index.ts';
import { sqliteEnv } from './test-d1.ts';
import { handleUpdatesList } from './updates.ts';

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
  it('the anime slot of the schedule fills anime latest updates on a personal server (it never ran without a schedule)', async () => {
    const t = sqliteEnv({
      VANTARA_SESSION_SECRET: 'session-secret-that-is-at-least-32-characters',
      VANTARA_IDENTITY_SECRET: 'identity-secret-for-tests-only-32-chars',
      VANTARA_DEVICE_PEPPER: 'device-pepper-for-tests-only-32-chars-x',
    });
    // الدقيقة 32 من الساعة: موعد AniList في الجدول ('2,32 * * * *')
    const now = Math.floor(Date.now() / 3_600_000) * 3_600_000 + 32 * 60_000;
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).includes('anilist')) return Response.json({ data: { Page: { airingSchedules: [{ episode: 12, airingAt: (now - 10 * 60_000) / 1000, media: { id: 21, title: { english: 'One Piece' }, coverImage: { large: 'https://c/anime.jpg' } } }] } } });
      return Response.json({ data: [], metas: [] });
    }));
    const before = await (await handleUpdatesList(new URL('https://x/v1/updates?section=anime'), t.env as never)).json() as { events: unknown[] };
    expect(before.events).toEqual([]);
    const jobs: Promise<unknown>[] = [];
    await worker.scheduled({ scheduledTime: now }, t.env, { waitUntil: (p: Promise<unknown>) => { jobs.push(p); }, passThroughOnException: () => {} } as never);
    await Promise.allSettled(jobs);
    const after = await (await handleUpdatesList(new URL('https://x/v1/updates?section=anime'), t.env as never)).json() as { events: Array<{ at: number }> };
    expect(after.events[0]?.at).toBe(now - 10 * 60_000);
  });
});

