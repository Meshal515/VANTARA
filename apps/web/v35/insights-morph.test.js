import { beforeEach, describe, expect, it, vi } from 'vitest';
import { parseHTML } from 'linkedom';
import { duration } from './insights-model.js';

vi.mock('../lib/follow-time.js', () => ({ flushFollowTime: async () => {} }));

/** الصفحتان كما في القشرة: الدائرة، وصفحة العضو التي تُفتح منها. */
async function stage(data, { me = 'me', capability = { insightViewers: true }, settings = {}, names = {}, local = null } = {}) {
  const { document, window } = parseHTML('<html><body><div id="h"></div><h1 id="t"></h1><div id="p"></div><div id="s"></div></body></html>');
  globalThis.document = document; globalThis.window = window;
  globalThis.getComputedStyle = () => ({ getPropertyValue: () => '' });
  globalThis.requestAnimationFrame = (f) => { f(performance.now() + 1000); return 1; };
  globalThis.cancelAnimationFrame = () => {};
  const store = new Map();
  globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
  const { createInsights } = await import('./insights.js');
  const at = (id) => document.getElementById(id);
  const written = [], opened = [];
  const sync = {
    user: { userId: me }, insights: vi.fn(async (uid) => data[uid] ?? null), privacyCapability: async () => capability,
    ...(local && { localMode: true }),
    rows: (t, pick = () => true) => (t === 'accounts' ? Object.keys(data).map((user_id) => ({ user_id, username: names[user_id] ?? user_id })) : local?.[t] ?? []).filter(pick),
  };
  const sheet = { open: (build) => { at('s').replaceChildren(); build(at('s')); }, close: () => at('s').replaceChildren() };
  const ins = createInsights({
    sync, host: at('h'), personHost: at('p'), personTitle: at('t'), openPage: () => opened.push(at('t').textContent), mountImage: async () => {}, openWork() {}, workFromRef: (r) => ({ id: r, title: {} }), toast() {},
    openSheet: sheet.open, closeSheet: sheet.close, mySettings: () => settings, setMySettings: (f) => { written.push(f); Object.assign(settings, f); },
  });
  await ins.show();
  const tab = (k, box = 'h') => [...at(box).querySelectorAll('.ins-tabs button')].find((b) => b.dataset.k === k).onclick();
  return { ins, sync, host: at('h'), page: at('p'), sheet: at('s'), tab, written, opened, mate: (uid) => [...at('h').querySelectorAll('.ins-legend li')].find((li) => li.dataset.uid === uid) };
}
const slice = (pie, uid) => [...pie.querySelectorAll('circle.ins-sl')].find((c) => c.dataset.uid === uid && c.dataset.gone !== '1');
const lenOf = (c) => Number(c?.getAttribute('stroke-dasharray')?.split(' ')[0] ?? 0);
beforeEach(() => { vi.clearAllMocks(); });

describe('دائرة السيرفر: تبديل القسم لا يهدم الصفحة', () => {
  it('الصفحة والدائرة نفسها تبقى، والشرائح تتحوّل، والمجموع يتحدّث', async () => {
    const { host, tab } = await stage({
      a: { timeShared: true, totalMs: 7_200_000, content: [{ section: 'manga', seriesRef: 'al:1', activeMs: 3_600_000 }, { section: 'anime', seriesRef: 'anime:2', activeMs: 3_600_000 }] },
      b: { timeShared: true, totalMs: 3_600_000, content: [{ section: 'manga', seriesRef: 'al:3', activeMs: 600_000 }, { section: 'anime', seriesRef: 'anime:4', activeMs: 3_000_000 }] },
    }, { me: 'a' });
    const box = host.querySelector('.ins'), pie = host.querySelector('.ins-pie');
    const dash = () => [...pie.querySelectorAll('circle.ins-sl')].map((c) => c.getAttribute('stroke-dasharray')), before = dash();
    expect(host.querySelector('.ins-head').textContent).toBe('مجموع وقت السيرفر3 س 00 د');
    tab('anime');
    expect(host.querySelector('.ins')).toBe(box);
    expect(host.querySelector('.ins-pie')).toBe(pie);
    expect(dash()).not.toEqual(before);
    expect(host.querySelector('.ins-head .ins-total').textContent).toBe('1 س 50 د');
    expect(box.dataset.kind).toBe('anime');
  });
  it('أول الصفحة للسيرفر: الرقم والأقسام والدائرة والأعضاء، ثم أعمال المختار، ولا أيام ولا أسبوع هنا', async () => {
    const { host } = await stage({ me: { timeShared: true, totalMs: 36e6, content: [{ section: 'anime', seriesRef: 'anime:1', activeMs: 36e6 }] } });
    expect(host.querySelector('.ins-star, .ins-when, .ins-cal, .ins-viewers')).toBeNull();
    expect([...host.querySelector('.ins-server').children].map((n) => n.className)).toEqual(['ins-head', 'ins-tabs', 'ins-pies', 'ins-legend']);
    expect(host.querySelector('.ins-server').nextElementSibling.querySelector('h2').textContent).toBe('أعمالك');
  });
  it('خمسة في دائرة، وستة إلى عشرة في دائرتين، وسيرفر معدّل بأكثر: أكبر عشرة فيهما والبقية في القائمة', async () => {
    const server = (n) => Object.fromEntries([['me', 1], ...Array.from({ length: n - 1 }, (_, i) => [`m${i}`, i + 2])].map(([uid, h]) => [uid, { timeShared: true, totalMs: h * 3.6e6, content: [] }]));
    for (const [n, rings] of [[1, 1], [5, 1], [6, 2], [10, 2], [13, 2]]) {
      const { host } = await stage(server(n));
      expect(host.querySelectorAll('.ins-pie')).toHaveLength(rings);
      expect(host.querySelectorAll('.ins-pav')).toHaveLength(Math.min(n, 10));
      expect(host.querySelectorAll('.ins-legend li')).toHaveLength(n);
      expect(host.querySelector('.ins-head .ins-total').textContent).toBe(duration(((n * (n + 1)) / 2) * 3.6e6)); // المجموع للكل لا للعشرة
    }
  });
});

describe('كل عضو في مكانه (9 نوفمبر: «دحمي يختفي»، «منصور المقفل بلا ساعات»)', () => {
  const data = () => ({
    me: { timeShared: true, totalMs: 36e6, content: [{ section: 'anime', seriesRef: 'anime:1', activeMs: 18e6 }, { section: 'cinema', seriesRef: 'cinema:tt1', activeMs: 18e6 }] },
    dahmi: { timeShared: true, totalMs: 30000, content: [{ section: 'anime', seriesRef: 'anime:2', activeMs: 30000 }] },
    mansour: { locked: true, totalMs: 7.2e6, sections: { manga: 0, anime: 7.2e6, cinema: 0 }, content: [] },
    khalid: { locked: true, hidden: true, totalMs: 0, sections: { manga: 0, anime: 0, cinema: 0 }, content: [] },
  });
  it('من تابع أقل من دقيقة يبقى بشريحة ووجه، والصفوف نفسها بلا هدم', async () => {
    const { host, tab, mate } = await stage(data());
    const pie = host.querySelector('.ins-pie'), first = [...host.querySelectorAll('.ins-legend li')];
    tab('cinema');
    expect(slice(pie, 'dahmi')).toBeUndefined(); // ما تابع سينما
    expect(mate('dahmi').querySelector('.ins-h').textContent).toBe('—');
    tab('anime');
    expect(host.querySelector('.ins-pie')).toBe(pie);
    expect(lenOf(slice(pie, 'dahmi'))).toBeGreaterThan(20); // شريحة مرئية لا صفر
    expect([...pie.querySelectorAll('.ins-pav')].some((a) => a.dataset.uid === 'dahmi' && !a.classList.contains('ins-pav--gone'))).toBe(true);
    for (const li of first) expect(li.isConnected).toBe(true);
  });
  it('ضغطة السطر أو الوجه تختار ولا تفتح صفحة: الدائرة إليه، والقائمة في مكانها، وأعماله تحتها', async () => {
    const data2 = { ...data(), sara: { timeShared: true, progressShared: true, totalMs: 9e6, content: [{ section: 'anime', seriesRef: 'anime:5', title: 'Bleach', activeMs: 9e6, completed: 6 }] } };
    const { host, mate, opened } = await stage(data2);
    const pie = host.querySelector('.ins-pie'), order = () => [...host.querySelectorAll('.ins-legend li')].map((li) => li.dataset.uid), before = order();
    expect(host.querySelector('.ins-mid').textContent).toBe('10 س 00 دأنت');
    mate('sara').querySelector('.ins-mate').onclick();
    expect(opened).toEqual([]);
    expect(host.querySelector('.ins-pie')).toBe(pie);
    expect(order()).toEqual(before);
    expect(host.querySelector('.ins-mid').textContent).toBe('2 س 30 دsara');
    expect(slice(pie, 'sara').classList.contains('on')).toBe(true);
    expect(mate('sara').className).toBe('on');
    expect(host.querySelector('.ins-works').textContent).toBe('أعمال saraBleach2 س 30 د · 6 حلقات');
    pie.querySelector('.ins-pav').onclick(); // وجهك على الدائرة
    expect(mate('me').className).toBe('on');
    expect(host.querySelector('.ins-works h2').textContent).toBe('أعمالك');
  });
  it('من أقفل أعماله في الدائرة بساعاته وقفل مكان الباب، ومن أقفل مجموعه اسمه بقفل بلا رقم ولا اختيار', async () => {
    const { host, tab, mate } = await stage(data());
    tab('anime');
    const pie = host.querySelector('.ins-pie'), of = (uid) => { const li = mate(uid); return { door: li.querySelector('.ins-door').hidden, lock: li.querySelector('.ins-lock').hidden, says: li.querySelector('.ins-h').textContent }; };
    expect(of('mansour')).toEqual({ door: true, lock: false, says: '2 س 00 د' });
    expect(of('me')).toEqual({ door: false, lock: true, says: '5 س 00 د' });
    expect(lenOf(slice(pie, 'mansour'))).toBeGreaterThan(20);
    expect(of('khalid')).toEqual({ door: true, lock: false, says: '' });
    expect(mate('khalid').className).toBe('shut');
    expect(mate('khalid').querySelector('.ins-mate').disabled).toBe(true);
    expect(slice(pie, 'khalid')).toBeUndefined();
    mate('mansour').querySelector('.ins-mate').onclick();
    expect(host.querySelector('.ins-works').textContent).toBe('أعمال mansourخاصة بصاحبها.');
  });
  it('خادم أقدم لا يقول hidden: صفر مقفل يبقى قفلًا لا «—»', async () => {
    const old = data(); delete old.khalid.hidden;
    const { mate } = await stage(old, { capability: {} });
    expect(mate('khalid').className).toBe('shut');
  });
});

describe('صفحة العضو', () => {
  const data = () => ({
    me: { timeShared: true, progressShared: true, totalMs: 36e6, content: [{ section: 'anime', seriesRef: 'anime:1', title: 'Frieren', activeMs: 18e6, completed: 3 }, { section: 'cinema', seriesRef: 'cinema:tt1', title: 'Dune', activeMs: 9e6 }, { section: 'anime', seriesRef: 'anime:2', title: 'Monster', activeMs: 8e6, completed: 1 }] },
    sara: { timeShared: true, progressShared: true, totalMs: 9e6, content: [{ section: 'anime', seriesRef: 'anime:5', title: 'Bleach', activeMs: 9e6, completed: 6 }] },
  });
  it('باب السطر يفتحها، وصف العمل نفسه يبقى بين تبويباتها، والرجوع خلال دقيقة بلا طلب', async () => {
    const { ins, sync, host, page, tab, mate, opened } = await stage(data());
    mate('me').querySelector('.ins-door').onclick();
    expect(opened).toEqual(['إحصائياتك']);
    expect(page.querySelector('.ins-star strong').textContent).toBe('Frieren');
    const kept = page.querySelector('.ins-row[data-ref="anime:2"]');
    expect(kept).not.toBeNull();
    tab('anime', 'p');
    expect(page.querySelector('.ins-row[data-ref="anime:2"]')).toBe(kept);
    expect(page.querySelector('.ins-row[data-ref="cinema:tt1"]')).toBeNull();
    const asked = sync.insights.mock.calls.length, ring = host.querySelector('.ins-pie');
    await ins.show();
    expect(sync.insights.mock.calls.length).toBe(asked);
    expect(host.querySelector('.ins-pie')).toBe(ring);
  });
  it('صديق شاركك: أعماله وعددها، بلا أيام ولا خيارات إخفاء ولا سطر من يراها', async () => {
    const { page, mate } = await stage(data());
    mate('sara').querySelector('.ins-door').onclick();
    expect(page.querySelector('.ins-star strong').textContent).toBe('Bleach');
    expect(page.textContent).toContain('6 حلقات');
    expect(page.querySelector('.cw-more, .ins-viewers, .ins-cal, .ins-when')).toBeNull();
  });
  const openSheet = async (o) => { const s = await stage(data(), o); s.mate('me').querySelector('.ins-door').onclick(); return s; };
  const pick = (s, id) => [...s.sheet.querySelectorAll('.st-option')].find((b) => b.dataset.value === id).onclick();
  it('من يراها: أنت فقط حتى تختار، والاسم والمفتاح لكل صديق، والمجموع مفتاحه وحده', async () => {
    const s = await openSheet();
    expect(s.page.querySelector('.ins-viewers').textContent).toBe('يراها: أنت فقط');
    s.page.querySelector('.ins-viewers').onclick();
    expect([...s.sheet.querySelectorAll('.st-option strong')].map((n) => n.textContent)).toEqual(['أنت فقط', 'أصدقاء تختارهم', 'كل أصدقائك']);
    pick(s, 'some');
    expect(s.written.at(-1)).toEqual({ insightAudience: 'some', shareInsights: false, insightViewers: [] });
    expect(s.page.querySelector('.ins-viewers').textContent).toBe('يراها: أنت فقط'); // لم يختر أحدًا بعد
    const [sara] = s.sheet.querySelectorAll('.st-list .switch-input');
    sara.checked = true; sara.onchange();
    expect(s.written.at(-1).insightViewers).toEqual(['sara']);
    expect(s.page.querySelector('.ins-viewers').textContent).toBe('يراها: sara');
    const total = s.sheet.querySelector('.ins-total-switch .switch-input');
    total.checked = false; total.onchange();
    expect(s.written.at(-1)).toEqual({ insightTotal: false });
  });
  it('خادم لا يعرف «أصدقاء تختارهم» ولا إقفال المجموع: لا يُعرض ما لا يعمل', async () => {
    const s = await openSheet({ capability: {} });
    s.page.querySelector('.ins-viewers').onclick();
    expect([...s.sheet.querySelectorAll('.st-option')].map((b) => b.dataset.value)).toEqual(['none', 'all']);
    expect(s.sheet.querySelector('.ins-total-switch')).toBeNull();
  });
  it('إخفاء العمل يسأل أولًا، ثم يغيب هو وحده والوقت كما هو', async () => {
    const s = await openSheet();
    s.sync.hideInsight = vi.fn(async () => true);
    s.page.querySelector('.ins-row[data-ref="anime:2"] .cw-more').onclick({ stopPropagation() {}, preventDefault() {} });
    s.sheet.querySelector('[data-key="hide"]').onclick();
    expect(s.sync.hideInsight).not.toHaveBeenCalled();
    s.sheet.querySelector('.btn-danger').onclick();
    expect(s.sync.hideInsight).toHaveBeenCalledWith('anime:2');
    expect(s.page.querySelector('.ins-row[data-ref="anime:2"]')).toBeNull();
    expect(s.page.querySelector('.ins-total').textContent).toBe('10 س 00 د');
    expect(s.host.querySelector('.ins-works').textContent).not.toContain('Monster'); // ومن تحت الدائرة أيضًا
  });
});

it('بلا شبكة: يُقال ذلك مع إعادة المحاولة، ولا رقم مخترع', async () => {
  const { host } = await stage({ me: null, b: null });
  expect(host.querySelector('.ins-pie--none').textContent).toBe('لم نصل إلى السيرفرأعد المحاولة');
  expect([...host.querySelectorAll('.ins-h')].map((n) => n.textContent)).toEqual(['', '']);
  expect(host.querySelector('.ins-sl')).toBeNull();
  expect(host.querySelector('.ins-head .ins-total').hidden).toBe(true);
});

it('حساب على الجهاز بلا سيرفر: تفاصيله من دفتره وحده، بلا دائرة ولا طلب ولا سطر مشاركة', async () => {
  const at = Date.now(), day = new Date(at).toISOString().slice(0, 10);
  const { host, sync, mate } = await stage({ me: null }, { local: {
    usage_daily: [{ user_id: 'me', day, active_ms: 5_400_000 }], usage_sections: [{ user_id: 'me', day, section: 'anime', active_ms: 3_600_000 }],
    chapter_marks: [{ user_id: 'me', chapter_key: 'anime:4#ep:1', series_ref: 'anime:4', read: 1, updated_at: at }],
  } });
  expect(sync.insights).not.toHaveBeenCalled();
  expect(host.querySelector('.ins-pie, .ins-legend')).toBeNull();
  expect(mate('me')).toBeUndefined();
  expect(host.querySelector('.ins-total').textContent).toBe('1 س 30 د');
  expect(host.querySelector('.ins-viewers').textContent).toBe('على هذا الجهاز وحده');
  expect(host.querySelector('.ins-figs').textContent).toContain('حلقة واحدة');
});
