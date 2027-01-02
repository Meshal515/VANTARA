/**
 * الشاشة كما يستعملها صاحبها: تُركّب بخادم اليوم أو بالمخزن المحلي، وتُفحص بما يظهر فيها.
 * يحل محل friends-render.test.js وmajlis-refresh.test.js: ما أثبتاه (الحضور في 5 ثوان، لا إعادة بناء بلا داعٍ، انقطاع
 * لحظي لا يقلب الحضور، قائمة الرسالة تبقى تحت الإصبع) مثبت هنا على الشاشة الجديدة.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseHTML } from 'linkedom';

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

async function mount({ tables = {}, presence = async () => [], store = null, tab = 'friends', library = [] } = {}) {
  const { document, window } = parseHTML('<html><body><section id="page"><button class="ms-new"></button><div id="host"></div><div id="act"></div></section></body></html>');
  vi.stubGlobal('document', document);
  vi.stubGlobal('window', window);
  vi.stubGlobal('CSS', { escape: (x) => x });
  vi.stubGlobal('Image', function Image() { return document.createElement('img'); });
  vi.stubGlobal('IntersectionObserver', undefined);
  vi.stubGlobal('requestAnimationFrame', (f) => setTimeout(f, 0));
  vi.stubGlobal('navigator', { onLine: true });
  vi.useFakeTimers();
  const { createMessages } = await import('./hub.js');
  const data = { accounts: [{ user_id: 'me' }, { user_id: 'a' }, { user_id: 'b' }], profiles: [{ user_id: 'a', display_name: 'نواف' }, { user_id: 'b', display_name: 'ريم' }], ...tables };
  const ops = [];
  const sheets = [];
  const sync = { user: { userId: 'me' }, rows: (t, p) => (data[t] ?? []).filter(p ?? (() => true)), row: () => null, enqueue: (kind, payload) => ops.push([kind, payload]) };
  const state = { tab };
  const hub = createMessages({
    sync, store, presence, host: document.querySelector('#host'), activityHost: document.querySelector('#act'), page: document.querySelector('#page'), mount: document.body,
    tab: () => state.tab, active: () => true, avatarNode: () => document.createElement('i'), mountImage: async () => {}, workFromRef: (id) => ({ id }), mediaUrl: String,
    openSheet: (build) => { const body = document.createElement('div'); document.body.append(body); build(body); sheets.push(body); }, closeSheet: () => { sheets.pop()?.remove(); }, toast() {}, preview() {}, openAt() {}, openProfile() {}, markSeen() {},
    library: () => library, roomStatus: async () => null, describeNotice: (r) => ({ text: r.body }), noticeIcon: () => 'bell', noticesVisible: () => true, goChats() {}, together: { session: null, openInvite: vi.fn(), card: () => document.createElement('div') },
  });
  return { hub, document, data, ops, sheets, $: (s) => document.querySelector(s), $$: (s) => [...document.querySelectorAll(s)] };
}
const text = (id, body, at, from = 'a') => ({ id, sender_id: from, kind: 'text', body, created_at: at });

describe('الحضور', () => {
  it('يتحدث الظاهر خلال خمس ثوان، ويقف حين تُترك الصفحة', async () => {
    let watching = false;
    const presence = vi.fn(async () => [{ userId: 'a', status: watching ? 'READING' : 'ONLINE', seriesRef: 'anime:1', seriesTitle: 'Frieren', screen: 'ANIME', lastSeenAt: Date.now() }]);
    const { hub, $$ } = await mount({ presence });
    hub.show();
    await vi.advanceTimersByTimeAsync(10);
    expect($$('.ms-now-card')).toHaveLength(0);
    watching = true;
    await vi.advanceTimersByTimeAsync(5_000);
    expect($$('.ms-now-card').map((n) => n.textContent)[0]).toContain('Frieren');
    hub.hide();
    const asked = presence.mock.calls.length;
    await vi.advanceTimersByTimeAsync(20_000);
    expect(presence.mock.calls.length).toBe(asked);
  });
  it('نبضة لا تغيّر ما يُرى لا تعيد بناء شيء، وانقطاع لحظي لا يخفي أحدًا', async () => {
    let online = true;
    const { hub, $ } = await mount({ presence: async () => (online ? [{ userId: 'a', status: 'READING', seriesRef: 'anime:1', seriesTitle: 'Frieren', lastSeenAt: Date.now() }] : []) });
    hub.show();
    await vi.advanceTimersByTimeAsync(10);
    const card = $('.ms-now-card');
    const row = $('.ms-row');
    await vi.advanceTimersByTimeAsync(15_000);
    expect($('.ms-now-card')).toBe(card);
    expect($('.ms-row')).toBe(row);
    online = false;
    await vi.advanceTimersByTimeAsync(10_000);
    expect($('.ms-now-card')).toBe(card);
    hub.hide();
  });
});

describe('المحادثة', () => {
  it('رسالة جديدة أو مشاهدة صديق لا تعيد بناء ما لم يتغير، ولا تغلق قائمة تحت الإصبع', async () => {
    const { hub, data, document, $, $$ } = await mount({ tables: { majlis_messages: [text('1', 'هلا', 5), text('2', 'كيفك', 6)] } });
    hub.show();
    hub.open();
    const first = $('[data-key="msg:1"]');
    first.querySelector('.mt-body').dispatchEvent(new document.defaultView.Event('contextmenu', { bubbles: true, cancelable: true }));
    await vi.advanceTimersByTimeAsync(100);
    expect($$('.mt-menu')).toHaveLength(1);
    data.majlis_messages.push(text('3', 'وصلت', 7));
    data.works = [{ series_ref: 'ext:x', title: 'X' }];
    hub.onChange(['majlis_messages', 'works']);
    expect($('[data-key="msg:1"]')).toBe(first);
    expect($$('.mt-item')).toHaveLength(3);
    expect($$('.mt-menu')).toHaveLength(1);
    data.majlis_messages.splice(0, 1);
    hub.onChange(['majlis_messages']);
    await vi.advanceTimersByTimeAsync(1_000);
    expect($$('.mt-menu')).toHaveLength(0);
    hub.hide();
    expect($$('.mt')).toHaveLength(0);
  });
});

describe('لوحة معلومات المحادثة على الكمبيوتر', () => {
  it('تُخفى وتعود بمحتواها كل مرة، لا عمودًا فارغًا', async () => {
    const screen = { matches: true, addEventListener() {}, removeEventListener() {} };
    vi.stubGlobal('matchMedia', () => screen);
    const { hub, document, $ } = await mount({ tables: { majlis_messages: [text('1', 'هلا', 5)] } });
    hub.show();
    hub.open();
    await vi.advanceTimersByTimeAsync(100);
    const press = () => $('.mt-info-btn').dispatchEvent(new document.defaultView.Event('click', { bubbles: true }));
    const full = $('.ms-info').textContent;
    expect(full).toContain('نواف');
    for (let i = 0; i < 2; i += 1) {
      press();
      expect($('.ms-info').hidden).toBe(true);
      press();
      expect($('.ms-info').hidden).toBe(false);
      expect($('.ms-info').textContent).toBe(full);
    }
    hub.hide();
  });
});

describe('الخروج من مجموعة', () => {
  it('محادثتها تُغلق حالًا، وتظهر فيما تقدر تدخله', async () => {
    const { createLocalStore } = await import('./local-store.js');
    const store = createLocalStore({ me: 'me', conversations: [{ id: 'g', kind: 'group', name: 'فيلم الجمعة', createdAt: 0, members: [{ userId: 'me', joinedAt: 0 }, { userId: 'a', role: 'owner', joinedAt: 0 }] }] });
    const { hub, $, $$ } = await mount({ store });
    hub.show();
    $('[data-conv="g"]').onclick();
    expect($$('.mt')).toHaveLength(1);
    store.leave('g');
    expect($$('.mt')).toHaveLength(0);
    expect($('.ms-row--open').textContent).toContain('فيلم الجمعة');
    hub.hide();
  });
});

describe('أربعة أفعال لا تختلط', () => {
  const work = { ref: 'anime:1', title: 'Frieren', cover: null, at: { label: 'الحلقة 12', number: 12 } };
  it('ترشيح لشخص: يصله وحده، ومخفي عن كل من عداه على خادم اليوم', async () => {
    const { hub, ops, sheets } = await mount();
    hub.show();
    hub.recommend(work);
    const sheet = sheets[0];
    // خادم بلا محادثات خاصة لا يفي بـ«لا يراه غيركما»، فلا تُكتب
    expect(sheet.querySelector('.ms-rule').textContent).toBe('يصله هو، ولا يظهر لبقية الأعضاء الآن.');
    [...sheet.querySelectorAll('.ms-person')].find((n) => n.textContent.includes('نواف')).onclick();
    expect(sheet.querySelector('.ms-primary').textContent).toBe('رشّح لنواف');
    sheet.querySelector('.ms-primary').onclick();
    expect(ops.at(-1)).toEqual(['recommendation.send', { seriesRef: 'anime:1', seriesTitle: 'Frieren', coverUrl: null, chapterLabel: 'الحلقة 12', chapterNumber: 12, toId: 'a', hiddenFrom: ['b'] }]);
  });
  it('ترشيح لمجموعة: رسالة واحدة، والزر يقول كم يراها', async () => {
    const { hub, ops, sheets } = await mount();
    hub.show();
    hub.recommend(work);
    const sheet = sheets[0];
    sheet.querySelectorAll('.ms-kind')[1].onclick();
    expect(sheet.querySelector('.ms-rule').textContent).toContain('كل من في المجموعة');
    sheet.querySelector('.ms-person').onclick();
    expect(sheet.querySelector('.ms-primary').textContent).toBe('رشّح لشخصين');
    sheet.querySelector('.ms-primary').onclick();
    expect(ops.at(-1)[1].toId).toBeUndefined();
    expect(ops.at(-1)[1].hiddenFrom).toBeUndefined();
  });
  it('الغرفة ليست رسالة: تفتح ورقة الغرفة بالعمل ومكانه ومن في المحادثة', async () => {
    const { roomMedia } = await import('./send.js');
    expect(roomMedia(work)).toMatchObject({ kind: 'anime', key: 'anime:1#12', label: 'Frieren — الحلقة 12', episode: 12 });
    expect(roomMedia({ ref: 'cinema:tt1:2', title: 'BB', at: { number: 9 } })).toMatchObject({ key: 'cinema:tt1:2#9', season: 2, format: 'series' });
    expect(roomMedia({ ref: 'cinema:tt2', title: 'Dune' })).toMatchObject({ key: 'cinema:tt2#1', label: 'Dune', format: 'movie' });
    expect(roomMedia({ ref: 'ext:x', title: 'X', at: { number: 94 } })).toMatchObject({ kind: 'manga', key: 'manga:ext:x#94', chapter: 94 });
  });
});

describe('حالات', () => {
  it('بلا أصدقاء: يقول ماذا تفعل، لا قائمة فارغة', async () => {
    const { hub, $ } = await mount({ tables: { accounts: [{ user_id: 'me' }] } });
    hub.show();
    expect($('.ms-side').textContent).toContain('لا أصدقاء هنا بعد');
    hub.hide();
  });
  // كان يقول «تحتاج تحديث خادمك» والميزة ليست في حزمة الخادم: حدّثه المالك وبقيت (31 ديسمبر 2026). لا يُطلب من أحد ما لا ينفعه
  it('خادم بلا خاص ولا مجموعات: لا يعد بهما ولا يطلب تحديثًا لا يأتي بهما', async () => {
    const { hub, $, sheets } = await mount();
    hub.show();
    expect($('.ms-side').textContent).not.toMatch(/تحديث|حدّث/);
    $('.ms-new').onclick();
    expect(sheets[0].textContent).not.toContain('مجموعة');
    expect(sheets[0].textContent).toContain('غرفة معًا');
    hub.hide();
  });
});

describe('من شافها (المالك، 2 يناير 2027)', () => {
  const people = ['a', 'b', 'c', 'd', 'e'];
  const members = { accounts: [{ user_id: 'me' }, ...people.map((user_id) => ({ user_id }))], profiles: people.map((user_id, i) => ({ user_id, display_name: ['نواف', 'ريم', 'سعد', 'هند', 'فهد'][i] })) };
  it('وجهه تحت الرسالة إذا قرأها فقط، وفي المجموعة ثلاثة وجوه ثم «+2»، والضغطة تقول متى قرأها كل واحد', async () => {
    const at = Date.now() - 60_000, seenAt = new Date().setHours(15, 41, 0, 0);
    const tables = { ...members, majlis_messages: [text('m1', 'ألو', at, 'me')], majlis_message_receipts: [], majlis_reads: [] };
    const { hub, data, $, $$, sheets } = await mount({ tables });
    hub.show(); hub.open(); await vi.advanceTimersByTimeAsync(50);
    expect($('.mt-item')).toBeTruthy();
    expect($('.mt-seen')).toBe(null);
    data.majlis_message_receipts = people.map((user_id) => ({ message_id: 'm1', user_id, seen_at: seenAt }));
    hub.onChange(['majlis_message_receipts']); await vi.advanceTimersByTimeAsync(50);
    expect($$('.mt-seen .ms-face')).toHaveLength(3);
    expect($('.mt-seen').textContent).toBe('+2');
    $('.mt-seen').onclick?.({ stopPropagation() {} });
    const lines = [...sheets.at(-1).querySelectorAll('.ms-person-line')].map((n) => n.textContent);
    expect(lines).toHaveLength(5);
    expect(lines[0]).toMatch(/^اليوم .*3:41/);
  });
});
