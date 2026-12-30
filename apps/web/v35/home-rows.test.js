// الرئيسية كاملة (المالك، 30 ديسمبر: «اشتغلوا على كل جزء في الرئيسية»). كل اختبار هنا عيب ظهر في صور حساب ممتلئ.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { catalog } from '../lib/cinema-meta.js';
import { rankFriendsReading } from './friends-reading.js';
import { readersLabel } from './shell/home.js';
import { LINEUP_MIN, withUpcoming } from './anime-today.js';

const H = 3_600_000;
const NOW = Date.UTC(2026, 11, 30, 18);

describe('أعلى الأعمال تقييمًا', () => {
  const page = (rows) => ({ ok: true, status: 200, json: async () => ({ metas: rows.map(([n, name, imdbRating]) => ({ id: `tt${n}`, type: 'movie', name, imdbRating })) }) });
  it('رقم 1 هو الأعلى تقييمًا، ولا يدخل القائمة عمل بلا تقييم', async () => {
    const pages = { 0: [[1, 'بلا تقييم', undefined], [2, 'جيد', '7.7']], 50: [[3, 'الأعلى', '9.3'], [2, 'جيد', '7.7']], 100: [[4, 'ثانٍ', '9.2']] };
    const fetchImpl = async (url) => page(pages[/skip=(\d+)/.exec(String(url))?.[1] ?? 0]);
    expect((await catalog('movie', 'rated', { fetchImpl })).map((m) => m.title)).toEqual(['الأعلى', 'ثانٍ', 'جيد']);
    expect(await catalog('movie', 'rated', { skip: 50, fetchImpl })).toEqual([]);
  });
});

describe('يقرأها أصدقاؤك', () => {
  it('تقول من، والأقرب عهدًا أولًا', () => {
    const row = (user_id, ago) => ({ user_id, series_ref: 'ext:one', series_title: 'One', chapter_label: 'الفصل 1', viewed_at: NOW - ago * H });
    const [work] = rankFriendsReading([row('a', 9), row('b', 1), row('c', 30)], { me: 'me', friendIds: ['a', 'b', 'c'], now: NOW });
    expect(work.readerIds).toEqual(['b', 'a', 'c']);
    expect([[], ['فهد'], ['فهد', 'نورة'], ['فهد', 'نورة', 'سارة']].map(readersLabel)).toEqual(['', 'فهد', 'فهد ونورة', 'فهد و2 غيره']);
  });
});

describe('تشكيلة اليوم في الأنمي', () => {
  const m = (id, hours) => ({ id, airingAt: NOW + hours * H });
  it('يوم بحلقتين يكمله أقرب القادم، بلا تكرار وبلا ما فات', () => {
    const today = [m(1, -3), m(2, -1)];
    const week = [...today, m(9, 90), m(3, 20), m(4, 22), m(7, -40)];
    expect(withUpcoming(week, today, NOW).map((x) => x.id)).toEqual([1, 2, 3, 4, 9]);
  });
  it('يوم ممتلئ يبقى كما هو', () => {
    const today = Array.from({ length: LINEUP_MIN + 3 }, (_, i) => m(i, i));
    expect(withUpcoming([...today, m(99, 30)], today, NOW)).toEqual(today);
  });
});

it('أزرار القشرة تأخذ خط فانتارا، ولا نافذة «أكبر تحديث»', () => {
  const at = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
  expect(at('./core.css')).toMatch(/:where\(\.v35\) :where\(button, input, select, textarea\) \{\s*font-family: inherit;/);
  expect(at('../app.js')).not.toMatch(/elebrat/);
});
