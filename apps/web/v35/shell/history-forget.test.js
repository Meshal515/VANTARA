import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../lib/manga-alias-store.js', () => ({ canonicalRefOf: (r) => ({ 'ext:berserk-old': 'ext:berserk' })[r] ?? r, refsOf: (r) => [r] }));
const { createSavedWorksSection } = await import('./saved-works.js');

let views, sent, said, redrawn, watch;
/** القسم يحذف سجله بصمت، والرسالة من forgetWork وحدها: كانت كل شاشة تحذف بطريقتها وتقولها بنفسها (1 يناير 2027). */
const section = () => {
  const side = (kind) => ({ watchOf: (id) => watch[kind][id] ?? null, forget: vi.fn((id) => { delete watch[kind][id]; sync.enqueue('view.remove', { seriesRef: `${kind}:${id}` }); }) });
  const sync = { rows: (table, ok) => (table === 'work_views' ? views : []).filter(ok), enqueue: (kind, d) => { sent.push([kind, d.seriesRef]); const v = views.find((x) => x.series_ref === d.seriesRef); if (v) v.removed = 1; } };
  return createSavedWorksSection({ sync, me: () => 'me', titleOf: (w) => w.title, workFromRef: (r) => ({ id: r }), anime: side('anime'), cinema: side('cinema'), toast: (t) => said.push(t), historyChanged: () => { redrawn += 1; }, savedWorks: {} });
};
const view = (series_ref, user_id = 'me') => ({ series_ref, user_id, removed: 0, viewed_at: 1 });
beforeEach(() => { views = []; sent = []; said = []; redrawn = 0; watch = { anime: {}, cinema: {} }; });

// «أبي أحذف شيء في آخر المشاهدات، كيف؟ ماني قادر» (المالك، 31 ديسمبر 2026)
describe('حذف عمل من آخر المشاهدات', () => {
  it('المانجا بمرجعين قبل الدمج وبعده: يُحذف السجلان، فلا يرجع العمل من مرجعه الآخر', () => {
    views = [view('ext:berserk'), view('ext:berserk-old'), view('ext:vagabond'), view('ext:berserk', 'friend')];
    const s = section();
    expect(s.inHistory('ext:berserk')).toBe(true);
    expect(s.forgetWork('ext:berserk')).toBe(true);
    expect(sent).toEqual([['view.remove', 'ext:berserk'], ['view.remove', 'ext:berserk-old']]);
    expect([s.inHistory('ext:berserk'), s.inHistory('ext:vagabond'), said, redrawn]).toEqual([false, true, ['حُذف من آخر المشاهدات'], 1]);
  });
  it('الأنمي والسينما: سجل الجهاز والحساب معًا وبحلقاته، ورسالة واحدة', () => {
    views = [view('anime:21'), view('anime:21:5'), view('anime:210'), view('cinema:tt1')];
    watch = { anime: { 21: { id: 21 } }, cinema: {} };
    const s = section();
    s.forgetWork('anime:21');
    expect(sent.map(([, r]) => r).sort()).toEqual(['anime:21', 'anime:21:5']);
    expect([s.inHistory('anime:21'), s.inHistory('anime:210'), said.length]).toEqual([false, true, 1]);
    s.forgetWork('cinema:tt1');
    expect(s.inHistory('cinema:tt1')).toBe(false);
  });
  it('سجل على هذا الجهاز وحده (بلا حساب) يُحذف، وما ليس في السجل لا يُقال عنه حُذف', () => {
    watch.cinema.tt9 = { id: 'tt9' };
    const s = section();
    expect([s.inHistory('cinema:tt9'), s.forgetWork('cinema:tt9'), s.inHistory('cinema:tt9')]).toEqual([true, true, false]);
    said = [];
    expect([s.forgetWork('ext:never'), said, s.inHistory(null)]).toEqual([false, [], false]);
  });
});
