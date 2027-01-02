// الخاص المشفّر داخل WebView الحقيقي (1 يناير 2027): التشفير وحفظ المفاتيح والرقم السري من الجهاز نفسه، بشخصين في صفحة واحدة.
// الخادم هنا ذاكرة تحفظ الصفوف كما أُرسلت (قواعده كلها تُثبت على الخادم الحقيقي في lib/conversations.test.js)؛
// ما يثبته المحاكي: WebCrypto وIndexedDB في هذا الـWebView، وما يراه الشخص تحت إصبعه ولوحة مفاتيحه.

/** `fresh`: جهاز جديد للحساب نفسه (مفاتيح هذا الجهاز تُمحى أولًا). */
export async function mountSealed({ fresh = false } = {}) {
  const [{ createMessages }, { createConversations }, { createSyncStore }, { createMessageKeys }] = await Promise.all([
    import('/v35/messages/hub.js'), import('/lib/conversations.js'), import('/v35/messages/store.js'), import('/lib/message-keys.js')]);
  const { createMoments } = await import('/v35/moment/moments.js');
  const el = (t, c) => { const n = document.createElement(t); if (c) n.className = c; return n; };
  const server = window.__sealedServer ??= { rev: 1, tables: { accounts: ['me', 'sara'].map((user_id) => ({ user_id })), profiles: [{ user_id: 'me', display_name: 'أنا' }, { user_id: 'sara', display_name: 'سارة' }] }, vaults: {}, heard: new Set() };
  const table = (t) => (server.tables[t] ??= []);
  function apply(me, kind, p) {
    const rev = server.rev += 1, now = Date.now();
    if (kind === 'message.identity') { table('message_identities').push({ user_id: me, version: p.version, public_json: JSON.stringify(p.public), proof: p.proof ?? null, rev }); for (const c of table('conversations')) c.members_rev = rev; }
    if (kind === 'conv.open') { const id = `dm:${[me, p.userId].sort().join('+')}`; if (!table('conversations').some((c) => c.id === id)) { table('conversations').push({ id, kind: 'direct', created_at: now, members_rev: rev, rev }); for (const u of [me, p.userId]) table('conversation_members').push({ conv_id: id, user_id: u, role: 'member', joined_at: now, left_at: null, rev }); } }
    if (kind === 'conv.key') table('conversation_keys').push({ conv_id: p.convId, key_id: p.key.id, by_user: me, sealed: JSON.stringify(p.key), rev });
    if (kind === 'conv.send') table('conversation_messages').push({ id: p.id, conv_id: p.convId, sender_id: me, kind: 'sealed', box: JSON.stringify(p.box), media_id: p.mediaId ?? null, created_at: now, deleted: 0, rev });
    if (kind === 'conv.react') { const row = { message_id: p.messageId, user_id: me, box: p.box ? JSON.stringify(p.box) : null, rev }, at = table('conversation_reactions').findIndex((r) => r.message_id === p.messageId && r.user_id === me); if (at < 0) table('conversation_reactions').push(row); else server.tables.conversation_reactions[at] = row; }
    if (kind === 'conv.read') { const old = table('conversation_reads').find((r) => r.conv_id === p.convId && r.user_id === me); if (old) Object.assign(old, { read_at: p.at, rev }); else table('conversation_reads').push({ conv_id: p.convId, user_id: me, read_at: p.at, rev }); }
    for (const fn of server.heard) fn();
  }
  const keyOf = { conversations: (r) => r.id, conversation_messages: (r) => r.id, conversation_members: (r) => `${r.conv_id}/${r.user_id}`, conversation_keys: (r) => `${r.conv_id}/${r.key_id}`, conversation_reads: (r) => `${r.conv_id}/${r.user_id}` };
  const syncFor = (me) => {
    const listeners = new Set(); let serial = 0;
    server.heard.add(() => setTimeout(() => { for (const fn of listeners) fn(['conversations', 'conversation_members', 'conversation_messages', 'conversation_keys', 'conversation_reactions', 'conversation_reads', 'message_identities']); }, 30));
    const vault = (kind) => server.vaults[`${me}|${kind}`];
    return {
      user: { userId: me }, supports: () => true, opState: () => 'committed', push: async () => {}, rows: (t, p) => table(t).filter(p ?? (() => true)), row: (t, k) => table(t).find((r) => keyOf[t]?.(r) === k) ?? null,
      enqueue: (kind, p) => { apply(me, kind, JSON.parse(JSON.stringify(p))); return `${me}-${serial += 1}`; }, onChange: (fn) => { listeners.add(fn); return () => listeners.delete(fn); },
      conversations: {
        owner: me, scope: `srv:stage:${me}`, whole: true, pulledAt: Infinity, takeUnsettled: () => [], upload: async (_conv, bytes) => { const id = `md${Object.keys(server.media ??= {}).length + 1}`.padEnd(36, '0'); server.media[id] = bytes; return { id }; }, download: async (id) => server.media[id],
        vault: {
          status: async () => ({ pin: vault('pin') ? { salt: vault('pin').salt, rounds: vault('pin').rounds, left: 10, lockedUntil: null } : null, pair: null }),
          save: async (kind, sealed) => { server.vaults[`${me}|${kind}`] = sealed; }, remove: async (kind) => { delete server.vaults[`${me}|${kind}`]; },
          open: async (kind, proof) => { if (proof !== vault(kind).proof) throw Object.assign(new Error('403'), { status: 403, payload: { error: 'bad_code', left: 9 } }); return { vault: vault(kind).vault }; },
        },
      },
    };
  };
  const drop = (name) => new Promise((done) => { const r = indexedDB.deleteDatabase(name); r.onsuccess = r.onerror = r.onblocked = () => done(); });
  window.__sealed?.stop();
  const device = fresh ? `sealed-stage-${Date.now()}` : 'sealed-stage-me';
  if (!window.__sealedSara) { await drop('sealed-stage-me'); await drop('sealed-stage-sara'); const hers = syncFor('sara'), chat = createConversations({ sync: hers, keys: createMessageKeys({ name: 'sealed-stage-sara' }) }); window.__sealedSara = { chat, store: createSyncStore(hers, { engine: chat }) }; }
  const sync = syncFor('me'), chat = createConversations({ sync, keys: createMessageKeys({ name: device }) });
  document.getElementById('sealedStage')?.remove();
  const stage = el('div', 'v35'); stage.id = 'sealedStage'; stage.dir = 'rtl'; stage.dataset.section = 'anime';
  stage.style.cssText = 'position:fixed;inset:0;z-index:2147483000;overflow:auto;background:#000';
  stage.innerHTML = '<section class="page active" id="ssPage" style="display:block"><button class="ms-new" type="button"></button><div class="page-body social-friends" id="ssList"></div><div id="ssActivity" hidden></div></section><div class="sheet-backdrop show" id="ssSheet" hidden><div class="sheet" id="ssBody"></div></div>';
  document.body.append(stage);
  const sheet = stage.querySelector('#ssSheet'), body = stage.querySelector('#ssBody');
  const hub = createMessages({
    sync, store: createSyncStore(sync, { engine: chat }), presence: async () => [], host: stage.querySelector('#ssList'), activityHost: stage.querySelector('#ssActivity'), page: stage.querySelector('#ssPage'), mount: stage,
    tab: () => 'friends', active: () => true, avatarNode: (p, size = 44) => { const n = el('span', 'avatar-letter'); n.textContent = [...p.displayName][0]; n.style.cssText = `width:${size}px;height:${size}px;border-radius:99px;flex:none;font-size:${Math.round(size * 0.5)}px;display:grid;place-items:center;background:#8a5a2b;color:#fff`; return n; }, mountImage: async () => {}, workFromRef: (id) => ({ id }), mediaUrl: String,
    openSheet: (fill) => { body.className = 'sheet'; body.replaceChildren(); sheet.hidden = false; fill(body); }, closeSheet: () => { sheet.hidden = true; }, toast() {}, preview() {}, openAt() {}, library: () => [], roomStatus: async () => null,
    describeNotice: (r) => ({ text: r.body }), noticeIcon: () => 'bell', noticesVisible: () => true, goChats() {}, together: { session: null, openInvite() {} },
    moments: createMoments({ engine: { available: () => false, inline: () => false, on: () => () => {} }, network: () => ({}), playing: () => false, visible: () => true, cellular: () => false, removed: () => false, openWork() {} }), placeMoment() {},
  });
  sync.onChange((names) => hub.onChange(names)); // كما تفعل القشرة
  window.__sealed = { chat, hub, server, stop: () => { chat.stop(); hub.hide(); } };
  hub.show();
  for (let i = 0; i < 200 && (chat.status === 'off' || window.__sealedSara.chat.status !== 'ready'); i += 1) await new Promise((r) => setTimeout(r, 50));
  hub.render();
  await new Promise((r) => setTimeout(r, 400));
  return { mine: chat.status, sara: window.__sealedSara.chat.status };
}
/** سارة تكتب من جهازها، وتقرأ ما وصلها. */
export async function saraSays(text) {
  const { chat } = window.__sealedSara, conv = 'dm:me+sara';
  chat.send(conv, { t: 'text', body: text });
  for (let i = 0; i < 100 && !window.__sealed.server.tables.conversation_messages?.some((m) => m.sender_id === 'sara'); i += 1) await new Promise((r) => setTimeout(r, 50));
  await new Promise((r) => setTimeout(r, 700));
  const got = [];
  for (const m of window.__sealed.server.tables.conversation_messages.filter((x) => x.sender_id === 'me')) { chat.content(m); await chat.settled(); got.push(chat.content(m).content?.body ?? chat.content(m).reason); }
  return got;
}
/** سارة تفتح المحادثة: تقرأ آخر ما وصلها. */
export async function saraReads() {
  const { store, chat } = window.__sealedSara, conv = 'dm:me+sara';
  store.messages(conv); await chat.settled();
  const last = store.messages(conv).filter((m) => m.from === 'me').at(-1);
  store.markRead(conv, last.at);
  await new Promise((r) => setTimeout(r, 900));
  return store.messages(conv).filter((m) => m.from === 'me').length;
}
/** سارة ترسل فريمًا من مشغّلها: الإطار الذي رأته مرسومًا هنا (أربعة ألوان معروفة)، بالطريق نفسه الذي يسلكه المشغّل. */
export async function saraSendsFrame() {
  const canvas = document.createElement('canvas'); canvas.width = 1280; canvas.height = 720;
  const g = canvas.getContext('2d');
  ['#b3202a', '#1f6f54', '#1d4f91', '#c98a1b'].forEach((c, i) => { g.fillStyle = c; g.fillRect((i % 2) * 640, Math.floor(i / 2) * 360, 640, 360); });
  const blob = await new Promise((done) => { canvas.toBlob(done, 'image/webp', 0.9); });
  const at = Date.now();
  window.__sealedSara.store.recommend({ userIds: ['me'] }, { work: { ref: 'anime:16498', title: 'Attack on Titan', cover: null, at: { label: 'الحلقة 5 · 14:20–14:20', number: 5, start: 860_417, end: 860_417 } }, body: '', still: { bytes: new Uint8Array(await blob.arrayBuffer()), type: blob.type, width: 1280, height: 720 } });
  let img = null;
  for (let i = 0; i < 200 && !(img = [...document.querySelectorAll('#sealedStage .mo-still.is-on')].find((n) => n.naturalWidth)); i += 1) await new Promise((r) => setTimeout(r, 50));
  const ms = Date.now() - at;
  await new Promise((r) => setTimeout(r, 900));
  if (!img) return { ms, img: null };
  // ما يراه: الصورة نفسها في مكانها، فوقها لا شيء، وألوانها الأربعة
  const r = img.getBoundingClientRect(), c = document.createElement('canvas'); c.width = 64; c.height = 36; const d = c.getContext('2d', { willReadFrequently: true }); d.drawImage(img, 0, 0, 64, 36);
  const hit = document.elementFromPoint(r.left + r.width * 0.25, r.top + r.height * 0.7);
  return { ms, width: img.naturalWidth, shown: r.width > 100 && r.height > 60 && Number(getComputedStyle(img).opacity) > 0.95 && Boolean(hit && img.closest('.mo').contains(hit)), colors: [0, 1, 2, 3].map((i) => [...d.getImageData(16 + 32 * (i % 2), 9 + 18 * Math.floor(i / 2), 1, 1).data].slice(0, 3)),
    words: img.closest('.mt-item').innerText, legacy: (window.__sealed.server.tables.recommendations ?? []).length };
}
export function readSealed() {
  const stage = document.getElementById('sealedStage');
  const box = (n) => { const r = n?.getBoundingClientRect(); return r && r.width ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null; };
  const seen = (n) => { const b = box(n), top = b && document.elementFromPoint(b.x, b.y); return Boolean(top && (top === n || n.contains(top) || top.contains(n))); };
  const button = (label) => [...stage.querySelectorAll('button')].find((b) => b.textContent.trim() === label && b.getBoundingClientRect().width);
  const text = (n) => (n && n.getBoundingClientRect().width ? n.textContent.trim() : null);
  const fields = [...stage.querySelectorAll('.sl-field input, .mt textarea')].filter((n) => n.getBoundingClientRect().width);
  return {
    dpr: devicePixelRatio, inset: Math.max(0, screen.height - innerHeight), status: window.__sealed.chat.status, pinned: window.__sealed.chat.pinned,
    row: box([...stage.querySelectorAll('.ms-row')].find((r) => r.textContent.includes('سارة'))),
    said: [...stage.querySelectorAll('.mt-text')].filter(seen).map((n) => n.textContent), line: text(stage.querySelector('.sl-line')), locked: text(stage.querySelector('.sl-lock b')), note: text(stage.querySelector('.sl-note:not([hidden])')),
    remind: text(stage.querySelector('.sl-pin b')), add: box(button('أضف رقمًا سريًا')), save: box(button('احفظ الرقم')), open: box(button('افتح')), fields: fields.map(box),
    send: box([...stage.querySelectorAll('.mt button')].find((b) => b.getAttribute('aria-label') === 'أرسل' && b.getBoundingClientRect().width)), sheet: !stage.querySelector('#ssSheet').hidden,
    plain: JSON.stringify(window.__sealed.server.tables.conversation_messages ?? []),
    // وجه من قرأ: تحت أي رسالة، وما تقوله ورقته
    faces: [...stage.querySelectorAll('.mt-seen')].filter(seen).map((n) => ({ at: box(n), under: n.closest('.mt-item').querySelector('.mt-text')?.textContent ?? null, n: n.querySelectorAll('.ms-face').length })),
    readers: [...stage.querySelectorAll('#ssBody .ms-person')].filter((n) => n.getBoundingClientRect().width).map((n) => `${n.querySelector('.ms-person-name').textContent} ${n.querySelector('.ms-person-line').textContent}`),
  };
}
export function unmountSealed() { window.__sealed?.stop(); window.__sealedSara?.chat.stop(); document.getElementById('sealedStage')?.remove(); delete window.__sealed; delete window.__sealedSara; delete window.__sealedServer; }
