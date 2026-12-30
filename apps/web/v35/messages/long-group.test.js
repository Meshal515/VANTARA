/** المجموعة الطويلة، والرجوع إليها، وصورها: شكاوى المالك في 30 ديسمبر، كل واحدة باختبارها. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseHTML } from 'linkedom';

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

async function mount(tables) {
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
  const data = {
    accounts: [{ user_id: 'me' }, { user_id: 'a' }, { user_id: 'b' }],
    profiles: [{ user_id: 'a', display_name: 'نواف' }, { user_id: 'b', display_name: 'فهد' }],
    majlis_meta: [{ id: 'main', name: 'المجلس' }],
    ...tables,
  };
  let scans = 0;
  const sync = {
    user: { userId: 'me' },
    rows: (t, p) => { if (t === 'majlis_messages') scans += 1; return (data[t] ?? []).filter(p ?? (() => true)); },
    row: () => null, enqueue() {}, onChange: () => () => {},
  };
  const hub = createMessages({
    sync, store: null, presence: async () => [], host: document.querySelector('#host'), activityHost: document.querySelector('#act'), page: document.querySelector('#page'), mount: document.body,
    tab: () => 'friends', active: () => true, avatarNode: () => document.createElement('i'), mountImage: async () => {}, workFromRef: (id) => ({ id }), mediaUrl: String,
    openSheet() {}, closeSheet: () => false, toast() {}, markSeen() {}, openProfile() {}, openFrame() {}, openAt() {}, preview() {},
    library: () => [], roomStatus: async () => null, describeNotice: (r) => ({ text: r.body }), noticeIcon: () => 'bell', noticesVisible: () => true, goChats() {}, together: null,
  });
  return { hub, document, data, scans: () => scans, $: (s) => document.querySelector(s), $$: (s) => [...document.querySelectorAll(s)] };
}
const text = (id, body, at, from = 'a') => ({ id, sender_id: from, kind: 'text', body, created_at: at });
const long = (n) => Array.from({ length: n }, (_, i) => text(String(i), `رسالة ${i}`, 1_000_000 + i * 600_000, i % 2 ? 'a' : 'b'));

describe('مجموعة طويلة', () => {
  // كانت ترسم التاريخ كله وتعيد حسابه مع كل رسالة: 300 رسالة جمّدت جوالًا بطيئًا 17 ثانية
  it('يُرسم آخرها وحده، والأقدم حين يصعد إليه، ولا تُقرأ الرسائل كلها مع كل رسالة', async () => {
    const { hub, $, $$, scans } = await mount({ majlis_messages: long(300) });
    hub.show();
    const before = scans();
    hub.open();
    expect($$('.mt-item')).toHaveLength(24);
    expect($('[data-key="msg:299"]')).not.toBe(null);
    expect($('.mt-start')).toBe(null);
    expect(scans() - before).toBeLessThan(20);
    const last = $('[data-key="msg:299"]');
    const scroller = $('.mt-scroll');
    scroller.scrollTop = 100;
    scroller.dispatchEvent(new window.Event('scroll'));
    expect($$('.mt-item')).toHaveLength(64);
    expect($('[data-key="msg:299"]')).toBe(last);
    hub.hide();
  });

  it('إشعار أو رد على رسالة قديمة يصل إليها ولو لم تكن مرسومة', async () => {
    const { hub, $, document } = await mount({ majlis_messages: long(120) });
    const reached = [];
    const make = document.createElement.bind(document);
    vi.spyOn(document, 'createElement').mockImplementation((tag) => { const n = make(tag); n.scrollIntoView = () => reached.push(n.dataset.key); return n; });
    hub.show();
    hub.open('msg:5');
    await vi.advanceTimersByTimeAsync(20);
    expect($('[data-key="msg:5"]')).not.toBe(null);
    expect(reached).toEqual(['msg:5']);
    hub.hide();
  });

  it('رسالة جديدة لا تُسقط ما كان مرسومًا فوق', async () => {
    const { hub, $, data } = await mount({ majlis_messages: long(60) });
    hub.show();
    hub.open();
    const top = $('.mt-item');
    data.majlis_messages.push(text('new', 'جديدة', 99_000_000));
    hub.show();
    expect($('.mt-item')).toBe(top);
    expect($('[data-key="msg:new"]')).not.toBe(null);
    hub.hide();
  });
});

describe('الرجوع إلى المحادثة', () => {
  // المالك: «أخش على فريم وأرجع، يطلعني من الجروب كامل، ما يرجعني عند الشات»
  it('فُتح منها فريم أو عمل: تنام، والرجوع يوقظها هي نفسها، ولا تبتلع ضغطة رجوع وهي نائمة', async () => {
    const { hub, $ } = await mount({ majlis_messages: [text('1', 'هلا', 5)] });
    hub.show();
    hub.open();
    const thread = $('.mt');
    const message = $('[data-key="msg:1"]');
    hub.sleep();
    expect(thread.inert).toBe(true);
    expect(hub.close()).toBe(false);
    hub.show();
    await vi.advanceTimersByTimeAsync(20);
    expect($('.mt')).toBe(thread);
    expect(thread.inert).toBe(false);
    expect(thread.classList.contains('is-asleep')).toBe(false);
    expect($('[data-key="msg:1"]')).toBe(message);
    expect(hub.close()).toBe(true);
    hub.hide();
  });

  it('فُتحت صفحة لا يُرجع منها إليها: تُغلق', async () => {
    const { hub, $ } = await mount({ majlis_messages: [text('1', 'هلا', 5)] });
    hub.show();
    hub.open();
    hub.sleep();
    hub.hide();
    expect($('.mt')).toBe(null);
  });
});

describe('الصورة في المجموعة', () => {
  it('تظهر صورة بأبعادها، وكلامها تحتها', async () => {
    const photo = { id: 'p', sender_id: 'a', kind: 'image', body: 'شوف', media_key: 'f'.repeat(64), meta_json: JSON.stringify({ width: 800, height: 600 }), created_at: 9 };
    const { hub, $ } = await mount({ majlis_messages: [photo] });
    hub.show();
    hub.open();
    expect($('.mt-photo')).not.toBe(null);
    expect($('[data-key="msg:p"]').textContent).toContain('شوف');
    hub.hide();
  });

  it('زرها حيث يقبلها الخادم وحده، وكلامها يُرسل معها', async () => {
    const { createSyncStore } = await import('./store.js');
    const ops = [];
    const sync = (known) => ({ user: { userId: 'me' }, rows: () => [], enqueue: (k, p) => ops.push([k, p]), supports: (f) => known && f === 'majlis-image' });
    expect(createSyncStore(sync(false)).can.image).toBe(false);
    const store = createSyncStore(sync(true));
    expect(store.can.image).toBe(true);
    store.send('majlis', { type: 'image', body: 'شوف', media: { key: 'k', width: 10, height: 20, gif: true } });
    expect(ops[0]).toEqual(['majlis.send', { kind: 'image', mediaKey: 'k', body: 'شوف', meta: { width: 10, height: 20, gif: true } }]);
  });
});
