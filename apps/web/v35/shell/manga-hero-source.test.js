import { parseHTML } from 'linkedom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { patchHomeLayout } from '../../lib/home-layout.js';
import { createHome } from './home.js';

/** البلاغ (المالك، 31 ديسمبر 2026): «ما يقرؤه أصدقائي يجي مرة وما يجي مرة، وآخر التحديثات والأكثر قراءة كذلك». */
let doc, disk;
const el = (t, c, v) => { const n = doc.createElement(t); if (c) n.className = c; if (v != null) n.textContent = v; return n; };
const work = (name) => ({ id: `ext:${name}`, title: { english: name }, coverImage: { large: `https://c.test/${name}.jpg` }, genres: [], status: 'RELEASING' });
const names = (ctx) => ctx.state.heroItems.map((w) => w.title.english);
beforeEach(() => {
  doc = parseHTML('<html><body><div id="root"></div></body></html>').document;
  disk = new Map();
  vi.stubGlobal('document', doc);
  vi.stubGlobal('localStorage', { getItem: (k) => disk.get(k) ?? null, setItem: (k, v) => void disk.set(k, v), removeItem: (k) => void disk.delete(k) });
});
/** فتح التطبيق: لا شيء وصل بعد. */
function open({ views = [] } = {}) {
  const rows = { work_views: views }, renders = [];
  const ctx = {
    el, titleOf: (w) => w.title.english, workFromRef: (ref, title, cover) => ({ id: ref, title: { english: title }, coverImage: { large: cover }, genres: [] }), genreAr: (g) => g, GENRES: [],
    sync: { localMode: false, user: { userId: 'me' }, rows: (t) => rows[t] ?? [] }, deps: { friends: () => [{ userId: 'f1', displayName: 'فهد' }] }, me: () => 'me',
    state: { home: { trending: [], updates: [] }, heroItems: [], heroIndex: 0 }, root: doc.getElementById('root'), listen: () => {}, renderHero: () => renders.push(names(ctx)), historyWorks: () => [], libraryWorks: () => [],
    q: () => null, currentPage: () => 'home',
  };
  return { ctx, rows, renders, home: createHome(ctx) };
}
const read = (name, at = Date.now()) => ({ user_id: 'f1', series_ref: `ext:${name}`, series_title: name, cover_url: `https://c.test/${name}.jpg`, chapter_label: 'الفصل 3', viewed_at: at });
const TREND = ['T1', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'].map(work), NEW = ['U1', 'U2', 'U3', 'U4', 'U5'].map(work);

describe('بنر المانجا من المصدر الذي اختاره صاحبه، في كل فتح', () => {
  it('الرائج وصل أولًا ثم ما يقرؤه أصدقاؤه: أصدقاؤه يحلون محله. كان يبقى على الرائج', () => {
    const a = open();
    a.ctx.state.home.trending = TREND; a.home.refreshFriendsHero();
    expect(names(a.ctx)[0]).toBe('T1');
    a.rows.work_views = ['F1', 'F2', 'F3', 'F4'].map((n) => read(n)); a.home.refreshFriendsHero();
    expect([...names(a.ctx)].sort()).toEqual(['F1', 'F2', 'F3', 'F4']);
    expect(a.ctx.state.heroItems[0]._heroNote).toBe('يقرؤه فهد');
  });
  it('اختار «آخر التحديثات»: لا يظهر غيرها بعد أن تصل، مهما تأخرت', () => {
    patchHomeLayout('manga', 'me', () => ({ hero: 'recent' }), localStorage);
    const a = open({ views: ['F1', 'F2', 'F3', 'F4'].map((n) => read(n)) });
    a.ctx.state.home.trending = TREND; a.home.refreshFriendsHero();
    expect(names(a.ctx)).not.toContain('F1'); // مصدر لم يختره لا يحل محله
    a.ctx.state.home.updates = NEW; a.home.refreshFriendsHero();
    expect(names(a.ctx)).toEqual(['U1', 'U2', 'U3', 'U4', 'U5']);
  });
  it('الفتح التالي يبدأ بمصدره نفسه قبل أن يصل أي شيء، فلا يُرى بديل', () => {
    patchHomeLayout('manga', 'me', () => ({ hero: 'recent' }), localStorage);
    const first = open(); first.ctx.state.home.updates = NEW; first.home.refreshFriendsHero();
    const next = open(); next.ctx.state.home.trending = TREND; next.home.refreshFriendsHero();
    expect(names(next.ctx)).toEqual(['U1', 'U2', 'U3', 'U4', 'U5']);
    // وغيّر المصدر: المحفوظ لغيره لا يُعرض
    patchHomeLayout('manga', 'me', () => ({ hero: 'trending' }), localStorage);
    const other = open(); other.home.refreshFriendsHero();
    expect(names(other.ctx)).toEqual([]);
  });
  it('صديق قرأ عملًا واحدًا: هو أول البنر والرائج يكمله، ولا يعاد الرسم إن لم يتغير شيء', () => {
    const a = open({ views: [read('F1')] }); a.ctx.state.home.trending = TREND;
    a.home.refreshFriendsHero(); a.home.refreshFriendsHero();
    expect(names(a.ctx)).toEqual(['F1', 'T1', 'T2', 'T3', 'T4']);
    expect(a.renders).toHaveLength(1);
  });
});
