import { describe, expect, it } from 'vitest';
import { effectivePrivacy, insightsFor } from '../../../services/sync-worker/src/privacy-policy.ts';
import { insightChoice, insightFields, withInsightAudience } from './insight-privacy.js';

const seen = (settings, viewer = 'b') => insightsFor(effectivePrivacy(JSON.stringify(settings)), viewer, 'a').time;

describe('من يرى إحصائياتك: ما تقوله الواجهة هو ما يحكم به الخادم', () => {
  it('الأصل أنت فقط، وكل اختيار يصل للخادم كما هو، والأسماء تبقى حين يغلقها', () => {
    let mine = {};
    expect([insightChoice(mine).audience, seen(mine)]).toEqual(['none', false]);
    mine = { ...mine, ...insightFields('some', ['b', 'b', 5, '']) };
    expect([insightChoice(mine), seen(mine, 'b'), seen(mine, 'c')]).toEqual([{ audience: 'some', viewers: ['b'] }, true, false]);
    mine = { ...mine, ...insightFields('none') };
    expect([insightChoice(mine), seen(mine, 'b')]).toEqual([{ audience: 'none', viewers: ['b'] }, false]);
    mine = { ...mine, ...insightFields('all') };
    expect([seen(mine, 'b'), seen(mine, 'c')]).toEqual([true, true]);
  });
  it('«أصدقاء تختارهم» على خادم لم يُحدَّث لا تفتح للكل: الإعداد الذي يعرفه مغلق', () => {
    expect(insightFields('some', ['b']).shareInsights).toBe(false);
  });
  it('المفتاح الأقدم يفتح ويغلق فعلًا بعد أن اختار من الجديد', () => {
    let mine = insightFields('none');
    mine = { ...mine, ...withInsightAudience({ shareInsights: true }) };
    expect([insightChoice(mine).audience, seen(mine)]).toEqual(['all', true]);
    mine = { ...mine, ...withInsightAudience({ shareInsights: false }) };
    expect([insightChoice(mine).audience, seen(mine)]).toEqual(['none', false]);
    expect(withInsightAudience({ shareTop: true })).toEqual({ shareTop: true });
    expect(() => insightFields('friends')).toThrow();
  });
});
