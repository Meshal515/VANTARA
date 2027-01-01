// «قراءة معًا» داخل WebView الحقيقي (1 يناير 2027): عميل الغرفة وجسر القارئ كما هما، والخادم وحده بديل يجيب بعد لحظة
// كالشبكة. المضيف فتح الغرفة وهو على صفحته ولم يمرّر، ودخل اثنان في اللحظة نفسها.

export async function mountRoom() {
  const { createTogether, readerBridge } = await import('/v35/together.js');
  const { joinRoom } = await import('/lib/together/room.js');
  const heard = [];
  const room = { code: 'ABCDEF', hostUserId: 'me', cap: 10, mode: 'sync', control: 'host', invited: '*' };
  const media = { key: 'manga:stage#1', kind: 'manga', label: 'الفصل 1' };
  const face = (userId, name, host = false) => ({ userId, name, avatarKey: null, host, joinedAt: 1, state: 'preparing', pos: null });
  let wire = null;
  class Wire {
    constructor() { wire = this; this.readyState = 0; setTimeout(() => { this.readyState = 1; this.onopen?.(); this.say({ t: 'welcome', you: 'me', now: Date.now(), proto: 2, room, state: { media, started: true, playing: true, pos: 2, at: Date.now(), rate: 1, seq: 1 }, roster: [face('me', 'أنا', true)] }); }, 400); }
    say(m) { this.onmessage?.({ data: JSON.stringify(m) }); }
    send(raw) { const m = JSON.parse(raw); if (m.t === 'ping') this.say({ t: 'pong', t0: m.t0, ts: Date.now() }); else heard.push(m); }
    close() { this.readyState = 3; }
  }
  const avatarNode = (p, size = 24) => { const n = document.createElement('span'); n.className = 'avatar-letter'; n.style.cssText = `width:${size}px;height:${size}px;border-radius:50%`; n.textContent = [...p.displayName][0]; return n; };
  const hub = createTogether({ sync: {}, baseUrl: () => 'https://room.invalid', joinRoomImpl: (o) => joinRoom({ ...o, WebSocketImpl: Wire }), openMedia() {}, toast() {}, avatarNode });
  await hub.joinByCode('ABCDEF', { media_json: JSON.stringify({ ...media, seriesRef: 'stage' }), mode: 'sync' });
  const bridge = readerBridge(hub.session, { seriesRef: 'stage', onFollow() {} });
  bridge.page({ chapter: 1, label: 'الفصل 1', index: 2, pages: 8, source: 's' });
  await new Promise((r) => setTimeout(r, 1200));
  for (const [id, name] of [['a', 'سلطان'], ['b', 'خالد']]) wire.say({ t: 'joined', userId: id, name, avatarKey: null });
  window.__roomStage = { hub, bridge, heard };
}

/** ما سمعه أصدقاء المضيف عنه، وما يظهر على الشاشة من تنبيهات الدخول: كلٌّ في سطره ومقروء فعلًا في نقطته. */
export function readRoom() {
  const pops = [...document.querySelectorAll('.tg-pop.is-in')].map((n) => {
    const r = n.getBoundingClientRect(); const c = getComputedStyle(n);
    return { text: n.textContent, top: Math.round(r.top), bottom: Math.round(r.bottom), left: Math.round(r.left), right: Math.round(r.right), opacity: Number(c.opacity) };
  }).sort((a, b) => a.top - b.top);
  return { host: window.__roomStage.heard.filter((m) => m.t === 'report').at(-1) ?? null, pops, width: innerWidth };
}

export function unmountRoom() {
  window.__roomStage?.bridge.destroy(); window.__roomStage?.hub.leave();
  for (const n of document.querySelectorAll('.tg-pop')) n.remove();
  delete window.__roomStage;
}
