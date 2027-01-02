// «المشكلة أنها موجودة في التوب 8 حتى في آخر نسخة» (المالك، 2 يناير 2027): البحث حجب العمل، والقائمة المحفوظة على جواله والمدمجة في التطبيق عرضتاه.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CLEAN_RULES, reviewedOut, suggestiveMedia } from './adult-filter.js';
import { FEED_KEY, loadFeed, readyFeed, savedFeed, starterFeed } from './discover-feed.js';
import { savedWall } from './entry-art.js';
import { SEED } from './discover-seed.js';

const VTUBER = 166929;
const memory = (init = {}) => { const m = new Map(Object.entries(init)); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k) }; };
const card = (n) => ({ kind: 'manga', ref: `ext:${n}`, n, title: String(n), cover: `https://x/${n}.jpg`, small: `https://x/${n}.jpg`, genres: [] });
const numbers = (feed) => Object.values(feed).flatMap((l) => (Array.isArray(l) ? l.filter((x) => x.kind === 'manga').map((x) => x.n) : []));
const refused = async () => { throw new Error('offline'); };

describe('قاعدة حجب جديدة تصل إلى ما حُفظ قبلها', () => {
  it('صفحة «اكتشف» محفوظة قبل القاعدة: تُرمى، وما يُعرض مكانها بلا شبكة نظيف', async () => {
    const storage = memory({ [FEED_KEY]: JSON.stringify({ v: 1, at: Date.now(), partial: false, mTrend: [card(1), card(VTUBER)] }) });
    expect(savedFeed(storage)).toBeNull();
    const shown = await readyFeed({ storage, patience: 20, fetchImpl: refused, cinema: refused });
    expect(numbers(shown).length).toBeGreaterThan(40);
    expect(numbers(shown).filter(reviewedOut)).toEqual([]);
  });

  it('محفوظة بالقواعد الحالية تُعرض فورًا كما كانت', () => {
    expect(savedFeed(memory({ [FEED_KEY]: JSON.stringify({ v: 1, rules: CLEAN_RULES, at: 1, mTrend: [card(1)] }) })).mTrend).toHaveLength(1);
  });

  it('القائمة المدمجة في التطبيق بلا محجوب: جهاز جديد بلا AniList لا يبدأ به', async () => {
    expect(numbers(SEED).filter(reviewedOut)).toEqual([]);
    expect(numbers(await starterFeed()).filter(reviewedOut)).toEqual([]);
  });

  it('جدار الدخول المحفوظ قبل القاعدة لا يُعرض', () => {
    const wall = Object.fromEntries(['manga', 'anime', 'cinema'].map((s) => [s, [1, 2, 3, 4].map((i) => `https://x/${s}${i}.jpg`)]));
    expect(savedWall(memory({ 'vantara.entry.art.v1': JSON.stringify(wall) }))).toBeNull();
    expect(savedWall(memory({ 'vantara.entry.art.v1': JSON.stringify({ ...wall, rules: CLEAN_RULES }) }))).not.toBeNull();
  });

  it('ما يحجبه الوسم معروف برقمه أيضًا، فيُحجب ولو جاء بلا وسوم', () => {
    expect([VTUBER, 86303, 112275].map((id) => suggestiveMedia({ id, genres: ['Comedy'], tags: [] }))).toEqual([true, true, true]);
  });

  // كل قائمة محفوظة تُرمى حين يرتفع الرقم. تغيّرت القواعد؟ ارفع CLEAN_RULES ثم اكتب البصمة الجديدة هنا
  it('لا تتغير قواعد الحجب دون رفع رقمها', () => {
    const code = readFileSync(new URL('./adult-filter.js', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/\s+\/\/ .*$/gm, '').replace(/\s+/g, ' ');
    expect({ rules: CLEAN_RULES, digest: createHash('sha256').update(code).digest('hex').slice(0, 16) }).toEqual({ rules: 2, digest: '08c0f59a21a277ca' });
  });
});
