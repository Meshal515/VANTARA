// «الأصدقاء» داخل WebView الحقيقي (30 ديسمبر): الصفحة بوحدتها وأساليبها على مزامنة بشكل خادم اليوم: صديقان ومجلس الخادم.
// اللمس والكتابة من النظام نفسه (input)، ولوحة المفاتيح لوحة الجهاز.

export async function mountFriends() {
  const { createMessages } = await import('/v35/messages/hub.js');
  document.getElementById('friendsStage')?.remove();
  const el = (t, c) => { const n = document.createElement(t); if (c) n.className = c; return n; };
  const stage = el('div', 'v35');
  stage.id = 'friendsStage';
  stage.dir = 'rtl';
  stage.dataset.section = 'anime';
  stage.style.cssText = 'position:fixed;inset:0;z-index:2147483000;overflow:auto;background:#000';
  stage.innerHTML = '<section class="page active" id="fsPage" style="display:block"><button class="ms-new" type="button"></button><div class="page-body social-friends" id="fsList"></div><div id="fsActivity" hidden></div></section>';
  document.body.append(stage);
  const now = Date.now();
  const tables = {
    accounts: ['me', 'a', 'b'].map((user_id) => ({ user_id })),
    profiles: [{ user_id: 'me', display_name: 'أنا' }, { user_id: 'a', display_name: 'نواف' }, { user_id: 'b', display_name: 'Abdulrahman Al-Mutairi The Third' }],
    majlis_messages: Array.from({ length: 24 }, (_, i) => ({ id: `m${i}`, sender_id: i % 3 ? 'a' : 'b', kind: 'text', body: i === 23 ? 'آخر رسالة هنا' : `رسالة رقم ${i}`, created_at: now - (24 - i) * 60_000 })),
  };
  const ops = [];
  const sync = { user: { userId: 'me' }, rows: (t, p) => (tables[t] ?? []).filter(p ?? (() => true)), row: () => null, enqueue: (kind, payload) => ops.push([kind, payload]) };
  const hub = createMessages({
    sync, presence: async () => [{ userId: 'a', status: 'READING', seriesRef: 'anime:1', seriesTitle: 'Frieren', screen: 'ANIME', lastSeenAt: now }],
    host: stage.querySelector('#fsList'), activityHost: stage.querySelector('#fsActivity'), page: stage.querySelector('#fsPage'), mount: stage,
    tab: () => 'friends', active: () => true, avatarNode: () => el('i'), mountImage: async () => {}, workFromRef: (id) => ({ id }), mediaUrl: String,
    openSheet: () => {}, closeSheet: () => {}, toast() {}, preview() {}, openAt() {}, library: () => [], roomStatus: async () => null,
    describeNotice: (r) => ({ text: r.body }), noticeIcon: () => 'bell', noticesVisible: () => true, goChats() {}, together: { session: null, openInvite() {} },
  });
  window.__friends = { hub, ops };
  hub.show();
  await new Promise((r) => setTimeout(r, 700));
}

export function readFriends() {
  const stage = document.getElementById('friendsStage');
  const box = (n) => { const r = n?.getBoundingClientRect(); return r && r.width ? { x: r.left + r.width / 2, y: r.top + r.height / 2, top: Math.round(r.top), bottom: Math.round(r.bottom), left: Math.round(r.left), right: Math.round(r.right) } : null; };
  /** ظاهر حقًا: وسطه لا يغطيه غيره. */
  const seen = (n) => { const b = box(n); const top = b && document.elementFromPoint(b.x, b.y); return Boolean(top && (top === n || n.contains(top) || top.contains(n))); };
  const thread = stage.querySelector('.mt');
  const last = thread && [...thread.querySelectorAll('.mt-text')].find((n) => n.textContent === 'آخر رسالة هنا');
  const field = thread?.querySelector('textarea, [contenteditable="true"], input[type="text"]');
  return {
    height: Math.round(window.visualViewport?.height ?? innerHeight), width: innerWidth, dpr: devicePixelRatio, inset: Math.max(0, screen.height - innerHeight),
    rows: stage.querySelectorAll('.ms-row').length, now: stage.querySelectorAll('.ms-now-card').length, row: box(stage.querySelector('.ms-row')), rowSeen: seen(stage.querySelector('.ms-row')),
    wide: [...stage.querySelectorAll('*')].filter((n) => { const r = n.getBoundingClientRect(); return r.width > 0 && r.right > innerWidth + 1 && !n.closest('.ms-now'); }).length,
    open: Boolean(thread), last: box(last), lastSeen: last ? seen(last) : false, field: box(field), fieldSeen: field ? seen(field) : false, value: field ? (field.value ?? field.textContent) : null,
    send: box([...(thread?.querySelectorAll('button') ?? [])].find((b) => b.getAttribute('aria-label') === 'أرسل' && b.getBoundingClientRect().width)),
    sent: window.__friends.ops.filter(([k]) => k === 'majlis.send').length,
  };
}

export function closeFriends() {
  window.__friends.hub.hide?.();
  document.getElementById('friendsStage').remove();
}
