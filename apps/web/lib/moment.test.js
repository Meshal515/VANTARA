import { describe, expect, it } from 'vitest';
import { momentRange, momentStart } from './anime-engine.js';
import { CLIP, initialRange, momentOf, moveEdge, placeLabel, prepBlocked, splitStars, unitOf, withStars } from './moment.js';

const rec = (label, extra = {}) => ({ id: 'rec:1', type: 'work', at: 5, work: { ref: 'anime:154587', title: 'Frieren', at: { label, number: 12 } }, ...extra });

describe('عقد اللحظة', () => {
  it('النجوم تُكتب نصًا مقروءًا لمن لم يحدّث، وترجع كما كُتبت', () => {
    expect(withStars(4, 'شف هذا المشهد')).toBe('★★★★☆ شف هذا المشهد');
    expect(splitStars('★★★★☆ شف هذا المشهد')).toEqual({ stars: 4, note: 'شف هذا المشهد' });
    expect(splitStars(withStars(5))).toEqual({ stars: 5, note: '' });
    expect(withStars(0, ' كلمة ')).toBe('كلمة');
  });
  it('كلام فيه نجمة وليس تقييمًا يبقى كلامًا', () => {
    for (const s of ['★ أهم مشهد', '★★ ثنائي', 'خمس ★★★★★', '★★★★★جيد', null]) expect(splitStars(s)).toEqual({ stars: 0, note: s ?? '' });
  });
  it('مدى المقطع يقرؤه الإصدار الحالي نفسه', () => {
    const label = placeLabel({ episode: 12 }, 860_000, 878_000);
    expect(label).toBe('الحلقة 12 · 14:20–14:38');
    expect(momentRange(label)).toEqual({ startMs: 860_000, endMs: 878_000 });
    expect(momentRange(placeLabel({ season: 2, episode: 9 }, 3_730_000, 3_750_000))).toEqual({ startMs: 3_730_000, endMs: 3_750_000 });
    expect(unitOf(label)).toBe('الحلقة 12');
  });
  it('الفريم يفتحه الإصدار القديم من ثانيته، ولا يحسبه مقطعًا طوله صفر', () => {
    const label = placeLabel({ episode: 12 }, 860_000);
    expect(momentStart(label)).toBe(860_000);
    expect(momentRange(label)).toBeNull();
    expect(momentOf(rec(label))).toMatchObject({ kind: 'frame', startMs: 860_000, endMs: 860_000 });
  });
  it('الترشيح العادي ليس لحظة، والمانجا لها قارئها', () => {
    expect(momentOf(rec('الحلقة 12'))).toBeNull();
    expect(momentOf({ ...rec('الفصل 3 · 1:00–1:10'), work: { ref: 'ext:berserk', at: { label: 'الفصل 3 · 1:00–1:10' } } })).toBeNull();
    expect(momentOf({ type: 'text' })).toBeNull();
  });
  it('الموسم من مرجع السينما', () => {
    expect(momentOf(rec('الموسم 2 · الحلقة 9 · 1:00–1:12', { work: { ref: 'cinema:tt0903747:2', at: { label: 'الموسم 2 · الحلقة 9 · 1:00–1:12', number: 9 } } }))).toMatchObject({ section: 'cinema', workId: 'tt0903747', season: 2, episode: 9, kind: 'clip' });
  });
});

describe('أطراف المقطع', () => {
  const D = 1_440_000;
  it('يبدأ بما حدث للتو، داخل الحلقة', () => {
    expect(initialRange(600_000, D)).toEqual({ startMs: 591_000, endMs: 603_000 });
    expect(initialRange(1_000, D)).toEqual({ startMs: 0, endMs: 4_000 });
    expect(initialRange(D, D).endMs).toBe(D);
  });
  it('لا يتعدى 20 ثانية: الطرف الثاني يتبع', () => {
    const r = moveEdge({ startMs: 100_000, endMs: 115_000 }, 'start', 80_000, D);
    expect(r).toEqual({ startMs: 80_000, endMs: 100_000 });
    expect(moveEdge({ startMs: 100_000, endMs: 115_000 }, 'end', 140_000, D)).toEqual({ startMs: 120_000, endMs: 140_000 });
  });
  it('لا يقل عن ثانيتين ولا ينقلب', () => {
    expect(moveEdge({ startMs: 100_000, endMs: 110_000 }, 'end', 90_000, D)).toEqual({ startMs: 88_000, endMs: 90_000 });
    const r = moveEdge({ startMs: 100_000, endMs: 110_000 }, 'start', D + 5_000, D);
    expect(r.endMs - r.startMs).toBe(CLIP.min);
    expect(r.endMs).toBe(D);
  });
});

describe('متى يتجهز وحده', () => {
  const ok = { visible: true, playing: false, network: { online: true, kind: 'unmetered' } };
  it('واي فاي، والتطبيق ظاهر، ولا شيء يعمل', () => { expect(prepBlocked(ok)).toBeNull(); });
  it('لا يزاحم تشغيلًا ولا يعمل في الخلفية ولا بلا شبكة', () => {
    expect(prepBlocked({ ...ok, playing: true })).toBe('playing');
    expect(prepBlocked({ ...ok, visible: false })).toBe('hidden');
    expect(prepBlocked({ ...ok, network: { online: false } })).toBe('offline');
  });
  it('بيانات الجوال: لا، إلا إن سمح بها', () => {
    const cell = { ...ok, network: { online: true, kind: 'metered' } };
    expect(prepBlocked(cell)).toBe('metered');
    expect(prepBlocked({ ...cell, cellular: true })).toBeNull();
    expect(prepBlocked({ ...ok, network: { online: true, kind: 'unmetered', saveData: true } })).toBe('metered');
  });
});
