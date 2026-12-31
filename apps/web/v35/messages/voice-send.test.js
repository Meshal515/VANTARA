/** الرسائل الصوتية: لا ميكروفون يبقى مفتوحًا، ولا صوت لم يُرسل يضيع (قراءة الكود، 31 ديسمبر 2026). */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseHTML } from 'linkedom';

const mic = vi.hoisted(() => ({ opened: [], gate: null }));
vi.mock('../voice.js', async (orig) => ({
  ...await orig(),
  startRecording: async () => {
    await mic.gate;
    const n = mic.opened.length;
    const rec = { n, cancel: vi.fn(), stop: async () => ({ blob: { n }, durationMs: 2000 + n * 1000, waveform: [0.5] }) };
    mic.opened.push(rec);
    return rec;
  },
}));
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); mic.opened = []; mic.gate = null; });

async function mount(upload = async () => ({ hash: 'h' })) {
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
    accounts: [{ user_id: 'me' }, { user_id: 'a' }],
    profiles: [{ user_id: 'a', display_name: 'نواف' }],
    majlis_meta: [{ id: 'main', name: 'المجلس' }],
    majlis_messages: [{ id: '1', sender_id: 'a', kind: 'text', body: 'هلا', created_at: 1_000_000 }],
  };
  const sync = {
    user: { userId: 'me' }, rows: (t, p) => (data[t] ?? []).filter(p ?? (() => true)),
    row: () => null, enqueue() {}, uploadMedia: upload, onChange: () => () => {},
  };
  const hub = createMessages({
    sync, store: null, presence: async () => [], host: document.querySelector('#host'), activityHost: document.querySelector('#act'), page: document.querySelector('#page'), mount: document.body,
    tab: () => 'friends', active: () => true, avatarNode: () => document.createElement('i'), mountImage: async () => {}, workFromRef: (id) => ({ id }), mediaUrl: String,
    openSheet() {}, closeSheet: () => false, toast() {}, markSeen() {}, openProfile() {}, openFrame() {}, openAt() {}, preview() {},
    library: () => [], roomStatus: async () => null, describeNotice: (r) => ({ text: r.body }), noticeIcon: () => 'bell', noticesVisible: () => true, goChats() {}, together: null,
  });
  hub.show();
  hub.open();
  return { $: (s) => document.querySelector(s), $$: (s) => [...document.querySelectorAll(s)] };
}
const settle = () => vi.advanceTimersByTimeAsync(50);

describe('الرسالة الصوتية', () => {
  it('لمستان سريعتان على المايك تفتحان تسجيلًا واحدًا', async () => {
    let allow;
    mic.gate = new Promise((r) => { allow = r; });
    const { $ } = await mount();
    $('.mt-act').click();
    $('.mt-act').click();
    allow();
    await settle();
    expect(mic.opened).toHaveLength(1);
  });

  it('صوت فشل رفعه يبقى له «أعد الإرسال» بعد أن ينجح صوت بعده', async () => {
    const upload = vi.fn(async (blob) => { if (blob.n === 0) throw new Error('offline'); return { hash: 'h' }; });
    const { $, $$ } = await mount(upload);
    const say = async () => {
      $$('.mt-act').find((b) => !b.classList.contains('is-send')).click();
      await settle();
      $('.mt-act.is-send').click();
      await settle();
    };
    await say();
    expect($('.mt-failed')?.textContent).toContain('لم تُرسل');
    await say();
    expect(upload).toHaveBeenCalledTimes(2);
    expect($('.mt-failed-go')).not.toBe(null);
  });
});
