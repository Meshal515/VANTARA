import type { Env } from './types.ts';

export const COLLECTOR_MODES = ['hybrid', 'manga-local', 'exclusive'] as const;
export type CollectorMode = typeof COLLECTOR_MODES[number];
export type CollectorJob = 'teamx' | 'mangadex-ar' | 'manga-sites' | 'anilist' | 'cinemeta-series' | 'cinemeta-movies';
export function isCollectorMode(value: unknown): value is CollectorMode {
  return COLLECTOR_MODES.some(mode => mode === value);
}
export async function collectorPolicy(env: Env): Promise<{ mode: CollectorMode; updatedAt: number }> {
  const row = await env.DB.prepare('SELECT mode, updated_at FROM collector_policy WHERE id = 1').first<{ mode: unknown; updated_at: number }>();
  if (!row) return { mode: 'manga-local', updatedAt: 0 };
  if (!isCollectorMode(row.mode)) throw new Error('collector_policy_unavailable');
  return { mode: row.mode, updatedAt: row.updated_at };
}
/** مجمّع يعمل فعلًا: نجح ضمن ثلاث من دوراته تقريبًا. خادم بلا مهام مجدولة (أو فشل ضبطها) لا يحمل صفًا أصلًا. */
const ALIVE_MS: Record<'anime' | 'cinema', number> = { anime: 2 * 3_600_000, cinema: 8 * 3_600_000 };
/** السياسة ومعها: هل يجمع هذا الخادم الأنمي والسينما الآن؟ ما لا يجمعه يكتشفه الجهاز بنفسه ويشاركه. */
export async function collectorStatus(env: Env, now: number) {
  const policy = await collectorPolicy(env);
  const { results } = await env.DB.prepare("SELECT source, last_success_at FROM collector_state WHERE source IN ('anilist', 'cinemeta-series')").all<{ source: string; last_success_at: number }>();
  const last = new Map((results ?? []).map((r) => [r.source, Number(r.last_success_at)]));
  const alive = (source: string, section: 'anime' | 'cinema') => policy.mode !== 'exclusive' && now - (last.get(source) ?? 0) <= ALIVE_MS[section];
  return { ...policy, active: { anime: alive('anilist', 'anime'), cinema: alive('cinemeta-series', 'cinema') } };
}
export async function setCollectorPolicy(env: Env, mode: CollectorMode, now: number) {
  await env.DB.prepare('INSERT INTO collector_policy (id, mode, updated_at) VALUES (1, ?, ?) ON CONFLICT(id) DO UPDATE SET mode = excluded.mode, updated_at = excluded.updated_at').bind(mode, now).run();
  return collectorPolicy(env);
}
export function plannedCollectors(mode: CollectorMode, now: number, scheduled = true): CollectorJob[] {
  if (mode === 'exclusive') return [];
  const minute = Math.floor(now / 60_000);
  const jobs: CollectorJob[] = [];
  if (mode === 'hybrid') {
    if (!scheduled || minute % 4 === 0) jobs.push('teamx', 'mangadex-ar');
    if (!scheduled || minute % 2 === 1) jobs.push('manga-sites');
  }
  // Offset independent jobs to match wrangler.toml crons (2,32 / 6 / 10),
  // so global collectors never collide with each other or hybrid slots.
  if (!scheduled || minute % 30 === 2) jobs.push('anilist');
  if (!scheduled || minute % 120 === 6) jobs.push('cinemeta-series');
  if (!scheduled || minute % 360 === 10) jobs.push('cinemeta-movies');
  return jobs;
}
