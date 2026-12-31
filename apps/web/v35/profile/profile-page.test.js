// صفحة الملف (profile.js): لا تُبنى مرتين، والقفل والعين لصاحبها وحده.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setCardMarks } from '../card-life.js';
import { parseHTML } from 'linkedom';

vi.mock('../../lib/silk.js', () => ({ createSilk: () => ({ setPalette() {}, destroy() {} }), followImage: () => () => {}, silkPaletteForSrc: async () => null }));
vi.mock('../profile-contrast.js', () => ({ observeProfileContrast: () => ({ update() {}, destroy() {} }) }));
const { createProfile } = await import('../profile.js');

let tables, settings, profile, listeners;
const ref = (id, user = 'me') => ({ user_id: user, series_ref: id, series_title: id, cover_url: `/${id}.webp`, viewed_at: 5, removed: 0, chapter_number: 3 });
beforeEach(() => {
  const { document } = parseHTML('<html dir="rtl"><body><section id="profile"><div id="profileBody"></div></section></body></html>');
  vi.stubGlobal('document', document);
  vi.stubGlobal('innerHeight', 800);
  vi.stubGlobal('scrollY', 0);
  vi.stubGlobal('scrollTo', vi.fn());
  vi.stubGlobal('addEventListener', vi.fn());
  vi.stubGlobal('removeEventListener', vi.fn());
  vi.stubGlobal('requestIdleCallback', () => 0);
  vi.stubGlobal('getComputedStyle', () => ({ getPropertyValue: () => '', color: '', backgroundColor: '', opacity: '1' }));
  vi.stubGlobal('location', { href: 'https://app.test/', origin: 'https://app.test' });
  settings = {};
  listeners = [];
  tables = {
    accounts: [{ user_id: 'me', username: 'me' }, { user_id: 'fr', username: 'fr' }], profiles: [{ user_id: 'me', display_name: 'أنا' }, { user_id: 'fr', display_name: 'ليان' }],
    work_views: [ref('ext:a'), ref('ext:b'), ref('ext:a', 'fr')], library: [ref('ext:b'), ref('ext:b', 'fr')], collections: [], completions: [], works: [],
  };
  const sync = {
    user: { userId: 'me' }, localMode: false, rows: (t, p) => (tables[t] ?? []).filter(p ?? (() => true)), supports: (f) => f === 'private-sections',
    stats: async () => ({ followedWorks: 1, uniqueChapters: 2, totalReads: 3 }), topWorks: async () => [], privacyCapability: async () => ({ recentViewsRevocable: true }),
  };
  profile = createProfile({
    sync, host: document.getElementById('profileBody'), section: () => 'manga', presence: async () => [], icons: { message: '', person: '', room: '' }, workCard: () => document.createElement('div'),
    mountImage: async (c, w) => { const i = document.createElement('img'); i.src = w.coverImage?.large ?? ''; c.replaceChildren(i); }, workFromRef: (id, title, cover) => ({ id, title: { english: title }, coverImage: { large: cover } }),
    openWork: vi.fn(), openSheet: vi.fn(), back: vi.fn(), edit: vi.fn(), topSlots: () => [null, null, null, null, null], settings: () => settings, setSettings: (f) => { Object.assign(settings, f); profile.onChange(['settings']); }, openPrivacy: vi.fn(), canMessage: () => false,
  });
});
afterEach(() => { profile.destroy(); vi.unstubAllGlobals(); });
const all = (sel) => [...document.querySelectorAll(sel)];

describe('الملف الشخصي', () => {
  it('ملفك: قفل أو عين على كل قسم له خصوصية. ملف غيرك: لا شيء منها', async () => {
    await profile.show('me');
    expect(all('.pf-tab-box > .pf-seal')).toHaveLength(2);
    expect(all('.pf-stats-box > .pf-seal, .section-head > .pf-seal')).toHaveLength(2);
    await profile.show('fr');
    expect(all('.pf-tab')).toHaveLength(2);
    expect(all('.pf-seal')).toEqual([]);
  });
  it('الرجوع إلى الملف نفسه لا يمسح عقدة: الصور والبانر والبطاقات كما هي', async () => {
    await profile.show('me');
    const before = all('#profileBody img, .pf-banner, .pf-card, .pf-top5, .pf-stats');
    profile.hide();
    await profile.show('me');
    expect(all('#profileBody img, .pf-banner, .pf-card, .pf-top5, .pf-stats')).toEqual(before);
  });
  // صورة المالك (31 ديسمبر 2026): أغلفة «أكملتها» كلها فارغة وتحتها اسم فقط. رمز «شوهد» كان أول ما يُضاف إلى البطاقة، فيُكتب الاسم مكان الغلاف
  it('عمل عليه رمز حالته: غلافه في إطاره، واسمه وتفاصيله في مكانهما', async () => {
    setCardMarks(() => { const mark = document.createElement('i'); mark.className = 'cl-mark'; return mark; });
    try {
      await profile.show('me');
      const card = document.querySelector('.pf-pane:not(.pf-off) .pf-card');
      expect(card.querySelectorAll('.cl-mark')).toHaveLength(1);
      expect(card.querySelector('.pf-card-frame img')).not.toBeNull();
      expect(card.querySelector('.pf-card-title').textContent).toBe('A');
    } finally { setCardMarks(null); }
  });
  it('عمل جديد في السجل يدخل وحده، بلا إعادة بناء الصفحة', async () => {
    vi.useFakeTimers();
    await profile.show('me');
    const cards = all('.pf-card'), banner = document.querySelector('.pf-banner');
    tables.work_views.push({ ...ref('ext:new'), viewed_at: 9 });
    profile.onChange(['work_views']);
    vi.advanceTimersByTime(450);
    expect(all('.pf-pane:not(.pf-off) .pf-card-title').map((n) => n.textContent)).toEqual(['New', 'A', 'B']);
    for (const c of cards) expect(c.isConnected).toBe(true);
    expect(document.querySelector('.pf-banner')).toBe(banner);
    vi.useRealTimers();
  });
  it('القفل يتبع الإعداد نفسه الذي في «الخصوصية»، من هنا أو من هناك', async () => {
    await profile.show('me');
    const seal = document.querySelector('.pf-tab[data-kind="list"]').parentElement.querySelector('.pf-seal');
    expect(seal.dataset.state).toBe('open');
    settings.shareLibrary = false;
    profile.onChange(['settings']);
    expect(seal.dataset.state).toBe('shut');
  });
});
