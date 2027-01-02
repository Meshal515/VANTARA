import { describe, expect, it } from 'vitest';
import { stateCopy } from './card.js';

const clip = { kind: 'clip', startMs: 60_000, endMs: 78_000 };
const frame = { kind: 'frame', startMs: 60_000, endMs: 60_000 };
describe('كلام البطاقة', () => {
  it('ما يتجهز لا يُسمّى جاهزًا، والضغطة قبل الجاهزية تُقال', () => {
    expect(stateCopy(clip, { phase: 'finding' }).place).toBe('يتجهز لك');
    expect(stateCopy(clip, { phase: 'loading', waiting: true }).place).toBe('يبدأ حين يجهز');
    expect(stateCopy(clip, { phase: 'ready' }).place).toBe('جاهز');
  });
  it('بلا مصدر: الجملة والزر على البطاقة نفسها', () => {
    const c = stateCopy(clip, { phase: 'nosource' });
    expect(c.text).toBe('لا مصدر لديك لهذا العمل');
    expect(c.acts).toEqual([['source', 'أضف مصدرًا']]);
  });
  it('نهاية المقطع: «أكمل الحلقة» و«أعد المقطع»، والفيلم فيلم', () => {
    expect(stateCopy(clip, { phase: 'ended' }).acts.map((a) => a[1])).toEqual(['أكمل الحلقة', 'أعد المقطع']);
    expect(stateCopy(clip, { phase: 'ended' }, { movie: true }).acts[0][1]).toBe('أكمل الفيلم');
  });
  it('وهو يعمل: الوقت من المقطع لا من الحلقة', () => {
    expect(stateCopy(clip, { phase: 'playing', position: 65_400 }).now).toBe('0:05 من 0:18');
  });
  it('بيانات الجوال وانقطاع الشبكة لا يختلطان بالخطأ', () => {
    expect(stateCopy(clip, { phase: 'idle', why: 'metered' }).text).toContain('بيانات الجوال');
    expect(stateCopy(clip, { phase: 'idle', why: 'offline' }).text).toContain('بلا شبكة');
    expect(stateCopy(frame, { phase: 'failed' }).text).toBe('لم يعمل الفريم');
    expect(stateCopy(clip, { phase: 'idle' })).toEqual({});
  });
  it('فريم وصل بصورته: لا «يتجهز» ولا خطأ عن تسخين لم يطلبه، وضغطته تقول ما حدث', () => {
    const says = (s) => stateCopy(frame, s, { pictured: true });
    for (const s of [{ phase: 'finding' }, { phase: 'loading' }, { phase: 'ready' }]) expect(says(s).place ?? null).toBe(null);
    for (const phase of ['missing', 'failed', 'nosource']) expect(says({ phase, auto: true })).toEqual({});
    expect(says({ phase: 'finding', waiting: true }).place).toBe('يُفتح من هنا');
    expect(says({ phase: 'missing', auto: false }).acts[0][1]).toBe('ابحث من جديد');
    expect(stateCopy(frame, { phase: 'finding' }).place).toBe('يتجهز لك'); // بلا صورة: كما كان
  });
});
