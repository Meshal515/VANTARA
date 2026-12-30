import { describe, expect, it } from 'vitest';
import { plannedCollectors } from './collector-policy.ts';

describe('94% global collector scheduling', () => {
  it('has exactly 48 anime, 12 series and 4 movie runs per UTC day', () => {
    const jobs = Array.from({length:1440}, (_, i) => plannedCollectors('manga-local', i * 60_000)).flat();
    expect(jobs.filter(j=>j==='anilist')).toHaveLength(48);
    expect(jobs.filter(j=>j==='cinemeta-series')).toHaveLength(12);
    expect(jobs.filter(j=>j==='cinemeta-movies')).toHaveLength(4);
    expect(jobs).toHaveLength(64);
  });
  it('keeps the legacy manga cadence in hybrid and never overlaps global jobs', () => {
    const slots = Array.from({length:1440}, (_, i) => plannedCollectors('hybrid', i * 60_000));
    const jobs=slots.flat();
    expect(jobs.filter(j=>j==='teamx')).toHaveLength(360);
    expect(jobs.filter(j=>j==='mangadex-ar')).toHaveLength(360);
    expect(jobs.filter(j=>j==='manga-sites')).toHaveLength(720);
    expect(slots.every(s=>s.filter(j=>j==='anilist'||j.startsWith('cinemeta')).length<=1)).toBe(true);
  });
  it('disables every collector including manual collection in exclusive mode', () => {
    for(let i=0;i<1440;i++) expect(plannedCollectors('exclusive',i*60_000)).toEqual([]);
    expect(plannedCollectors('exclusive',0,false)).toEqual([]);
    expect(plannedCollectors('manga-local',0,false)).toEqual(['anilist','cinemeta-series','cinemeta-movies']);
  });
});

it('the single hourly schedule of a personal server runs the same jobs as the three schedules of the original', () => {
  const start = Date.UTC(2026, 11, 30);
  const jobs = (fires: (minute: number) => boolean) => Array.from({ length: 24 * 60 }, (_, minute) => (fires(minute) ? plannedCollectors('manga-local', start + minute * 60_000).map((job) => `${minute}:${job}`) : [])).flat();
  const original = (m: number) => [2, 32].includes(m % 60) || (m % 60 === 6 && Math.floor(m / 60) % 2 === 0) || (m % 60 === 10 && Math.floor(m / 60) % 6 === 0);
  expect(jobs((m) => [2, 6, 10, 32].includes(m % 60))).toEqual(jobs(original));
  expect(jobs(original).length).toBe(48 + 12 + 4);
});
