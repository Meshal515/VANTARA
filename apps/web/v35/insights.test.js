import { describe, expect, it } from 'vitest';
import { pieGroups, pieSlices } from './insights.js';
import { bigCover, splitShort, viewersLabel } from './insights-person.js';
import { countsOf, dayKey, daysOf, duration, hiddenRefs, lastWeek, monthOf, rhythmOf, streakOf, tally, unitsOf, worksOf } from './insights-model.js';

const day = (n, h = 21) => { const d = new Date(2026, 11, 31 - n, h, 5); return d.getTime(); };
const NOW = new Date(2026, 11, 31, 23, 0).getTime();
const db = (tables) => (table, pick = () => true) => (tables[table] ?? []).map((r) => ({ user_id: 'me', ...r })).filter(pick);

describe('إحصائيات المتابعة: الدائرة', () => {
  it('خمسة أشخاص كحد أقصى في الدائرة: عشرة = دائرتان، وأربعة = دائرة', () => {
    const p = Array.from({ length: 10 }, (_, i) => ({ uid: String(i), ms: i + 1 }));
    expect(pieGroups(p).map((g) => g.length)).toEqual([5, 5]);
    expect(pieGroups(p.slice(0, 4)).length).toBe(1);
  });
  it('الشرائح تغطي الدائرة بنسبها، والأفاتار بين 22 و34', () => {
    const s = pieSlices([{ uid: 'a', ms: 300 }, { uid: 'b', ms: 100 }]);
    expect(s[0].frac).toBeCloseTo(0.75);
    expect(s[1].start).toBeCloseTo(270);
    for (const x of s) { expect(x.avatar).toBeGreaterThanOrEqual(22); expect(x.avatar).toBeLessThanOrEqual(34); }
    expect(pieSlices([{ uid: 'a', ms: 0 }])[0].frac).toBe(1);
  });
});

describe('أرقام العضو من بياناته وحدها', () => {
  it('ما عُلّم دفعة واحدة يُعدّ مكتملًا ولا يُنسب إلى يوم، والحلقة المفردة تُنسب', () => {
    const marks = [1, 2, 3, 4].map((n) => ({ chapter_key: `anime:9#ep:${n}`, series_ref: 'anime:9', read: 1, updated_at: day(2) }));
    const units = unitsOf(db({ chapter_marks: [...marks, { chapter_key: 'anime:7#ep:1', series_ref: 'anime:7', read: 1, updated_at: day(1) }] }), 'me');
    expect(countsOf(units).episodes).toBe(5);
    const days = daysOf(units);
    expect([...days.keys()]).toEqual([dayKey(day(1))]);
    expect(days.get(dayKey(day(1))).works.map((w) => w.ref)).toEqual(['anime:7']);
  });
  it('الموضع والعلامة للحلقة نفسها وحدة واحدة، والفيلم فيلم لا «حلقة 1»', () => {
    const units = unitsOf(db({
      chapter_marks: [{ chapter_key: 'cinema:tt1#ep:1:4', series_ref: 'cinema:tt1', read: 1, updated_at: day(0) }, { chapter_key: 'cinema:tt2#ep:0:1', series_ref: 'cinema:tt2', read: 1, updated_at: day(0) }],
      playback_positions: [{ media_key: 'cinema:tt1#s:1#e:4', series_ref: 'cinema:tt1', watched_at: day(1) }, { media_key: 'cinema:tt2#s:0#e:0', series_ref: 'cinema:tt2', watched_at: day(0, 20) }],
    }), 'me');
    expect(units).toHaveLength(2);
    expect(countsOf(units)).toEqual({ chapters: 0, episodes: 1, films: 1 });
    expect(units.find((u) => u.ref === 'cinema:tt1').label).toBe('الموسم 1 · الحلقة 4');
  });
  it('فيلم عُدت إليه في يومين واحد لا اثنان، وما لم يكتمل لا يزيد عدّ الأسبوع على المجموع', () => {
    const units = unitsOf(db({
      chapter_marks: [{ chapter_key: 'cinema:tt2#ep:0:1', series_ref: 'cinema:tt2', read: 1, updated_at: day(0) }],
      playback_positions: [{ media_key: 'cinema:tt2#s:0#e:0', series_ref: 'cinema:tt2', watched_at: day(1) }, { media_key: 'cinema:tt3#s:0#e:0', series_ref: 'cinema:tt3', watched_at: day(1) }],
    }), 'me');
    const days = daysOf(units);
    expect(days.size).toBe(2);
    expect(tally([...days.values()]).films).toBe(countsOf(units).films);
  });
  it('ما أُخفي على جهاز آخر لا يظهر هنا: له قراءة عندك ولا يرجع في رد الخادم', () => {
    const units = unitsOf(db({ chapter_reads: [{ chapter_key: 'a#n:1', series_ref: 'ext:a', read_count: 1, first_read_at: day(3), last_read_at: day(3) }, { chapter_key: 'b#n:1', series_ref: 'ext:b', read_count: 1, first_read_at: day(3), last_read_at: day(3) }] }), 'me');
    const hidden = hiddenRefs(units, [{ seriesRef: 'ext:a', section: 'manga', activeMs: 60_000, completed: 1 }]);
    expect([...hidden]).toEqual(['ext:b']);
    expect(daysOf(units, { hidden }).get(dayKey(day(3))).works.map((w) => w.ref)).toEqual(['ext:a']);
    expect(countsOf(units).chapters).toBe(2); // المجموع كما هو
  });
  it('حذفته من آخر المشاهدات: لا يظهر في أيامك', () => {
    const units = unitsOf(db({ work_views: [{ series_ref: 'anime:3', viewed_at: day(1), removed: 1, chapter_label: 'الحلقة 1' }], playback_positions: [{ media_key: 'anime:3#ep:1', series_ref: 'anime:3', watched_at: day(1) }] }), 'me');
    expect(daysOf(units).size).toBe(0);
  });
  it('الأعمال بالوقت، وبلا خادم بالعدد من سجل الجهاز', () => {
    const content = [{ seriesRef: 'anime:1', section: 'anime', activeMs: 5e6, completed: 2 }, { seriesRef: 'cinema:tt5', section: 'cinema', activeMs: 9e6, completed: 0 }, { seriesRef: 'ext:z', section: 'manga', activeMs: 0, completed: 0 }];
    expect(worksOf({ content }).map((w) => w.ref)).toEqual(['cinema:tt5', 'anime:1']);
    const units = unitsOf(db({ chapter_marks: [1, 2, 3].map((n) => ({ chapter_key: `anime:8#ep:${n}`, series_ref: 'anime:8', read: 1, updated_at: day(n) })) }), 'me');
    expect(worksOf({ units }).map((w) => [w.ref, w.completed, w.activeMs])).toEqual([['anime:8', 3, 0]]);
  });
  it('الأسبوع سبعة أيام واليوم آخرها، والسلسلة متصلة حتى أمس', () => {
    const units = unitsOf(db({ playback_positions: [1, 2, 3, 6].map((n) => ({ media_key: `anime:1#ep:${n}`, series_ref: 'anime:1', watched_at: day(n) })) }), 'me');
    const days = daysOf(units);
    expect(lastWeek(days, NOW).map((d) => d.n)).toEqual([1, 0, 0, 1, 1, 1, 0]);
    expect(streakOf(days, NOW)).toEqual({ days: 4, best: 3, current: 3 });
  });
  it('شبكة الشهر سبعة أعمدة، وكل يوم تحت حرفه', () => {
    const { cells } = monthOf(NOW);
    expect(cells.length % 7).toBe(0);
    cells.forEach((c, i) => { if (c) expect(new Date(c.at).getDay()).toBe(i % 7); });
    expect(cells.filter(Boolean)).toHaveLength(31);
  });
  it('«تتابع غالبًا ليلًا» لا تُقال حتى يكفي ما تُبنى عليه', () => {
    const few = unitsOf(db({ playback_positions: [1, 2, 3].map((n) => ({ media_key: `anime:1#ep:${n}`, series_ref: 'anime:1', watched_at: day(n) })) }), 'me');
    expect(rhythmOf(few)).toEqual({ day: null, part: null });
    const many = unitsOf(db({ playback_positions: Array.from({ length: 24 }, (_, n) => ({ media_key: `anime:1#ep:${n + 1}`, series_ref: 'anime:1', watched_at: day(n, 22) })) }), 'me');
    expect(rhythmOf(many).part).toBe('ليلًا');
  });
  it('الأقل من عشر دقائق آخر القائمة، وعمل بلا وقت له حلقات مكتملة ليس قصيرًا', () => {
    const { main, short } = splitShort([{ activeMs: 11 * 60_000 }, { activeMs: 9 * 60_000 }, { activeMs: 0, completed: 24 }]);
    expect(main).toHaveLength(2);
    expect(short).toHaveLength(1);
  });
  it('الأسماء والمدد وملصق أكبر من الرابط نفسه', () => {
    expect([viewersLabel([]), viewersLabel(['سارة']), viewersLabel(['سارة', 'فهد']), viewersLabel(['أ', 'ب', 'ج'])]).toEqual(['أنت فقط', 'سارة', 'سارة وفهد', '3 أصدقاء']);
    expect([duration(0), duration(30_000), duration(7.5e6)]).toEqual(['0 د', 'أقل من دقيقة', '2 س 05 د']);
    expect(bigCover('https://s4.anilist.co/file/anilistcdn/media/anime/cover/medium/bx1.jpg')).toBe('https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx1.jpg');
    expect(bigCover('https://src/x.jpg')).toBe('https://src/x.jpg');
  });
});
