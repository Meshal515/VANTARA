// الخاص المشفّر داخل WebView الحقيقي (1 يناير 2027): التشفير وحفظ المفاتيح والرقم السري من الجهاز نفسه، بشخصين في صفحة واحدة.
// الخادم هنا ذاكرة تحفظ الصفوف كما أُرسلت (قواعده كلها تُثبت على الخادم الحقيقي في lib/conversations.test.js)؛
// ما يثبته المحاكي: WebCrypto وIndexedDB في هذا الـWebView، وما يراه الشخص تحت إصبعه ولوحة مفاتيحه.

/** `fresh`: جهاز جديد للحساب نفسه (مفاتيح هذا الجهاز تُمحى أولًا). */
export async function mountSealed({ fresh = false } = {}) {
  const [{ createMessages }, { createConversations }, { createSyncStore }, { createMessageKeys }] = await Promise.all([
    import('/v35/messages/hub.js'), import('/lib/conversations.js'), import('/v35/messages/store.js'), import('/lib/message-keys.js')]);
  const el = (t, c) => { const n = document.createElement(t); if (c) n.className = c; return n; };
  const server = window.__sealedServer ??= { rev: 1, tables: { accounts: ['me', 'sara'].map((user_id) => ({ user_id })), profiles: [{ user_id: 'me', display_name: 'أنا' }, { user_id: 'sara', display_name: 'سارة' }] }, vaults: {}, heard: new Set() };
  const table = (t) => (server.tables[t] ??= []);
  function apply(me, kind, p) {
    const rev = server.rev += 1, now = Date.now();
    if (kind === 'message.identity') { table('message_identities').push({ user_id: me, version: p.version, public_json: JSON.stringify(p.public), proof: p.proof ?? null, rev }); for (const c of table('conversations')) c.members_rev = rev; }
    if (kind === 'conv.open') { const id = `dm:${[me, p.userId].sort().join('+')}`; if (!table('conversations').some((c) => c.id === id)) { table('conversations').push({ id, kind: 'direct', created_at: now, members_rev: rev, rev }); for (const u of [me, p.userId]) table('conversation_members').push({ conv_id: id, user_id: u, role: 'member', joined_at: now, left_at: null, rev }); } }
    if (kind === 'conv.key') table('conversation_keys').push({ conv_id: p.convId, key_id: p.key.id, by_user: me, sealed: JSON.stringify(p.key), rev });
    if (kind === 'conv.send') table('conversation_messages').push({ id: p.id, conv_id: p.convId, sender_id: me, kind: 'sealed', box: JSON.stringify(p.box), media_id: null, created_at: now, deleted: 0, rev });
    for (const fn of server.heard) fn();
  }
  const keyOf = { conversations: (r) => r.id, conversation_messages: (r) => r.id, conversation_members: (r) => `${r.conv_id}/${r.user_id}`, conversation_keys: (r) => `${r.conv_id}/${r.key_id}`, conversation_reads: (r) => `${r.conv_id}/${r.user_id}` };
  const syncFor = (me) => {
    const listeners = new Set(); let serial = 0;
    server.heard.add(() => setTimeout(() => { for (const fn of listeners) fn(['conversations', 'conversation_members', 'conversation_messages', 'conversation_keys', 'message_identities']); }, 30));
    const vault = (kind) => server.vaults[`${me}|${kind}`];
    return {
      user: { userId: me }, supports: () => true, opState: () => 'committed', push: async () => {}, rows: (t, p) => table(t).filter(p ?? (() => true)), row: (t, k) => table(t).find((r) => keyOf[t]?.(r) === k) ?? null,
      enqueue: (kind, p) => { apply(me, kind, JSON.parse(JSON.stringify(p))); return `${me}-${serial += 1}`; }, onChange: (fn) => { listeners.add(fn); return () => listeners.delete(fn); },
      conversations: {
        owner: me, scope: `srv:stage:${me}`, whole: true, pulledAt: Infinity, takeUnsettled: () => [], upload: async () => ({}), download: async () => new Uint8Array(),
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
  if (!window.__sealedSara) { await drop('sealed-stage-me'); await drop('sealed-stage-sara'); window.__sealedSara = { chat: createConversations({ sync: syncFor('sara'), keys: createMessageKeys({ name: 'sealed-stage-sara' }) }) }; }
  const sync = syncFor('me'), chat = createConversations({ sync, keys: createMessageKeys({ name: device }) });
  document.getElementById('sealedStage')?.remove();
  const stage = el('div', 'v35'); stage.id = 'sealedStage'; stage.dir = 'rtl'; stage.dataset.section = 'anime';
  stage.style.cssText = 'position:fixed;inset:0;z-index:2147483000;overflow:auto;background:#000';
  stage.innerHTML = '<section class="page active" id="ssPage" style="display:block"><button class="ms-new" type="button"></button><div class="page-body social-friends" id="ssList"></div><div id="ssActivity" hidden></div></section><div class="sheet-backdrop show" id="ssSheet" hidden><div class="sheet" id="ssBody"></div></div>';
  document.body.append(stage);
  const sheet = stage.querySelector('#ssSheet'), body = stage.querySelector('#ssBody');
  const hub = createMessages({
    sync, store: createSyncStore(sync, { engine: chat }), presence: async () => [], host: stage.querySelector('#ssList'), activityHost: stage.querySelector('#ssActivity'), page: stage.querySelector('#ssPage'), mount: stage,
    tab: () => 'friends', active: () => true, avatarNode: () => el('i'), mountImage: async () => {}, workFromRef: (id) => ({ id }), mediaUrl: String,
    openSheet: (fill) => { body.className = 'sheet'; body.replaceChildren(); sheet.hidden = false; fill(body); }, closeSheet: () => { sheet.hidden = true; }, toast() {}, preview() {}, openAt() {}, library: () => [], roomStatus: async () => null,
    describeNotice: (r) => ({ text: r.body }), noticeIcon: () => 'bell', noticesVisible: () => true, goChats() {}, together: { session: null, openInvite() {} },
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
  };
}
export function unmountSealed() { window.__sealed?.stop(); window.__sealedSara?.chat.stop(); document.getElementById('sealedStage')?.remove(); delete window.__sealed; delete window.__sealedSara; delete window.__sealedServer; }
