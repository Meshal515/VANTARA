import { describe, it, expect } from 'vitest';
import { titleScore, judgeCopy, pickCopies } from './cinema-match.js';

describe('Unit 3 RED/GREEN: cinema-match.js — Arabic+digit identity & seriesYearFits namesake guard', () => {
  it('never matches two different Arabic movies merely because both contain the digit "2"', () => {
    expect(titleScore('الفيل الأزرق 2', 'عنوان مختلف تمامًا 2')).toBeLessThan(0.5);
    expect(titleScore('الفيل الأزرق 2', 'فيلم عنوان مختلف تمامًا 2 مترجم')).toBeLessThan(0.5);
    expect(titleScore('الفيل الأزرق 2', 'فيلم الفيل الأزرق 2 2019 مترجم')).toBe(1);
    expect(titleScore('الفيل الأزرق 2', 'فيلم الفيل الأزرق 2014 مترجم')).toBeLessThan(0.85);
    // Pure year title (no Arabic content words) still matches cleanly
    expect(titleScore('1917', 'فيلم 1917 2019 مترجم')).toBe(1);
    // Latin title with digit still matches cleanly
    expect(titleScore('Dune 2', 'فيلم Dune 2 2024 مترجم')).toBe(1);
  });

  it('rejects a namesake series start year that only happens to be within ±1 of another season air year', () => {
    const shamelessUsS7 = {
      title: 'Shameless',
      type: 'series',
      year: 2011,
      endYear: 2021,
      season: 7,
      seasonYears: { 7: 2016, 8: 2017 },
      namesakeYears: [2004, 2017],
      primary: true,
      sharedNames: ['Shameless'],
    };
    const ruRemakeCopy = { sourceId: 'x', url: '/ru-s7', title: 'مسلسل Shameless 2017 الموسم السابع' };
    const verdictS7 = judgeCopy(ruRemakeCopy, shamelessUsS7);
    expect(verdictS7.ok).toBe(false);
    expect(verdictS7.reason).toBe('year');

    // Exact season 8 air year (2017) for Season 8 still matches as required by cinema-identity.test.js!
    const shamelessUsS8 = { ...shamelessUsS7, season: 8 };
    const usS8Copy = { sourceId: 'z', url: '/us-s8', title: 'مسلسل Shameless 2017 الموسم الثامن' };
    expect(judgeCopy(usS8Copy, shamelessUsS8).ok).toBe(true);

    // Season 1 NEVER accepts a namesake remake starting ±1 year away
    const seriesS1 = {
      title: 'Echoes',
      type: 'series',
      year: 2005,
      endYear: 2009,
      season: 1,
      seasonYears: { 1: 2005 },
      namesakeYears: [2006],
      primary: true,
      sharedNames: ['Echoes'],
    };
    const remakeCopy = { sourceId: 'y', url: '/remake', title: 'مسلسل Echoes 2006 الموسم الاول' };
    expect(pickCopies([remakeCopy], seriesS1)).toEqual([]);
  });

  it('rejects mixed Arabic+Latin title collisions ("ABC الفيل الأزرق" vs "ABC عنوان مختلف") and duplicate-word score inflation', () => {
    expect(titleScore('ABC الفيل الأزرق', 'ABC عنوان مختلف')).toBeLessThan(0.5);
    expect(titleScore('ABC الفيل الأزرق', 'فيلم ABC عنوان مختلف 2024 مترجم')).toBeLessThan(0.5);
    expect(titleScore('ABC الفيل الأزرق', 'فيلم ABC الفيل الأزرق 2024 مترجم')).toBe(1);
    expect(titleScore('VR لعبة الحبار 2', 'VR قصة أخرى 2')).toBeLessThanOrEqual(0.5);
    // Pure Latin title still matches Arabic-wrapped source titles cleanly
    expect(titleScore('Inception', 'فيلم Inception 2010 مترجم')).toBe(1);
    // Duplicate word overcounting must not inflate 1/3 overlap to 1.0
    expect(titleScore('Echo Echo Echo', 'Echo Dark Night')).toBeLessThan(0.5);
  });
});
