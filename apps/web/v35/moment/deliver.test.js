import { describe, expect, it, vi } from 'vitest';
import { momentOf } from '../../lib/moment.js';
import { createSyncStore } from '../messages/store.js';
import { deliverMoment } from '../anime/playback.js';

/** مزامنة بديلة: ما يُكتب في الطابور يرجع صفًا كما يعيده الخادم الحالي (recommendations)، فيُقرأ من الجهة الأخرى. */
function server() {
  const ops = [];
  const tables = { accounts: [{ user_id: 'me' }, { user_id: 'nawaf' }, { user_id: 'reem' }], profiles: [], recommendations: [], majlis_meta: [{ id: 'main', name: 'المجلس' }] };
  const as = (userId) => createSyncStore({
    user: { userId }, rows: (t, p = () => true) => (tables[t] ?? []).filter(p), row: () => null,
    enqueue: vi.fn((kind, p) => {
      ops.push({ kind, payload: p });
      if (kind === 'recommendation.send') tables.recommendations.push({ id: `r${tables.recommendations.length + 1}`, from_id: userId, to_id: p.toId ?? null, series_ref: p.seriesRef, series_title: p.seriesTitle, cover_url: p.coverUrl ?? null, message: p.message ?? null, chapter_label: p.chapterLabel ?? null, chapter_number: p.chapterNumber ?? null, hidden_json: JSON.stringify(p.hiddenFrom ?? []), created_at: tables.recommendations.length + 1, state: 'SENT', deleted: 0 });
    }),
  });
  return { ops, as };
}
const item = (o = {}) => ({ type: 'moment', kind: 'clip', section: 'anime', animeId: '154587', title: 'Frieren', poster: null, episode: 12, startMs: 860_000, endMs: 876_000, stars: 5, note: 'شف هذا المشهد', toIds: ['nawaf'], conv: null, userId: 'me', ...o });

describe('من المشغّل إلى الصديق على خادم اليوم', () => {
  it('المقطع بنجومه وكلمته يصل صديقًا واحدًا، ويُقرأ عنده لحظة كاملة', () => {
    const s = server();
    const mine = s.as('me');
    deliverMoment(item(), (to, p) => mine.recommend(to, p));
    expect(s.ops).toHaveLength(1);
    // العقد كما يعرفه الخادم الحالي: لا حقل جديد
    expect(s.ops[0]).toEqual({ kind: 'recommendation.send', payload: { seriesRef: 'anime:154587', seriesTitle: 'Frieren', coverUrl: null, message: '★★★★★ شف هذا المشهد', chapterLabel: 'الحلقة 12 · 14:20–14:36', chapterNumber: 12, toId: 'nawaf', hiddenFrom: ['reem'] } });
    const got = s.as('nawaf').messages().at(-1);
    expect(got).toMatchObject({ type: 'work', stars: 5, body: 'شف هذا المشهد' });
    expect(momentOf(got)).toMatchObject({ kind: 'clip', ref: 'anime:154587', episode: 12, startMs: 860_000, endMs: 876_000 });
  });
  it('لأكثر من شخص رسالة لكل واحد، ولمجموعة رسالة واحدة', () => {
    const s = server();
    const mine = s.as('me');
    deliverMoment(item({ toIds: ['nawaf', 'reem'] }), (to, p) => mine.recommend(to, p));
    expect(s.ops.map((o) => o.payload.toId)).toEqual(['nawaf', 'reem']);
    deliverMoment(item({ toIds: [], conv: 'server' }), (to, p) => mine.recommend(to, p));
    expect(s.ops).toHaveLength(3);
    expect(s.ops[2].payload.toId).toBeUndefined();
  });
  it('السينما بمرجعها وموسمها (كان يُكتب «anime:tt…» فلا يُفتح)', () => {
    const s = server();
    deliverMoment(item({ section: 'cinema', animeId: 'tt0903747:2', title: 'Breaking Bad', episode: 9, kind: 'frame' }), (to, p) => s.as('me').recommend(to, p));
    expect(s.ops[0].payload).toMatchObject({ seriesRef: 'cinema:tt0903747:2', chapterLabel: 'الموسم 2 · الحلقة 9 · 14:20–14:20' });
    expect(momentOf(s.as('nawaf').messages().at(-1))).toMatchObject({ kind: 'frame', section: 'cinema', season: 2, episode: 9 });
    deliverMoment(item({ section: 'cinema', animeId: 'tt15239678', title: 'Dune', movie: true, episode: 1 }), (to, p) => s.as('me').recommend(to, p));
    expect(s.ops[1].payload).toMatchObject({ seriesRef: 'cinema:tt15239678', chapterLabel: 'الفيلم · 14:20–14:36' });
  });
  it('الحلقة كلها ترشيح بنجومه بلا زمن، والفيلم بلا مكان', () => {
    const s = server();
    deliverMoment(item({ kind: 'whole', stars: 4, note: '' }), (to, p) => s.as('me').recommend(to, p));
    expect(s.ops[0].payload).toMatchObject({ message: '★★★★☆', chapterLabel: 'الحلقة 12' });
    expect(momentOf(s.as('nawaf').messages().at(-1))).toBeNull();
    deliverMoment(item({ kind: 'whole', section: 'cinema', animeId: 'tt1', movie: true }), (to, p) => s.as('me').recommend(to, p));
    expect(s.ops[1].payload.chapterLabel).toBeUndefined();
  });
});
