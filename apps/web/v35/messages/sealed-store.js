/**
 * الخاص والمجموعات فوق مجموعة الخادم: يجمعهما في العقد نفسه (store.js)، فلا تعرف الشاشة أيهما مشفر.
 * كل صديق له سطر ولو لم تبدأ معه كلامًا. والرسالة التي لم تصل الخادم تظهر من صندوق الصادر في مكانها.
 */
import { createConversations, directId } from '../../lib/conversations.js';
import { withStars } from '../../lib/moment.js';
import { parse } from '../social-kit.js';
import { SERVER_ROOM } from './store.js';

/** ما يُقال بدل نص الرسالة حين لا يُفتح. */
export const SEALED_REASON = {
  opening: '', locked: 'رسالة مقفلة على هذا الجهاز', no_key: 'كُتبت قبل أن يكون لهذا الجهاز مفتاحها', no_author: 'تعذّر التحقق من كاتبها',
  forged: 'رسالة لم يثبت كاتبها', corrupt: 'رسالة تالفة', unsupported: 'كتبها إصدار أحدث من فانتارا. حدّث التطبيق لتقرأها',
};
const tables = ['conversations', 'conversation_members', 'conversation_messages', 'conversation_keys', 'conversation_reactions', 'conversation_reads', 'message_identities'];

/** `publicUrl`: رابط ملف المجلس (غير مشفر)، لتحويله منه إلى محادثة. */
export function createSealedStore({ sync, kit, room, engine = null, known, publicUrl = (key) => key }) {
  if (!sync.conversations) return room;
  const chat = engine ?? createConversations({ sync });
  const me = kit.me;
  const on = () => chat.status !== 'off';
  const sealed = (conv) => conv && conv !== SERVER_ROOM;
  const active = (conv) => sync.rows('conversation_members', (m) => m.conv_id === conv && !m.left_at);
  const mine = (conv) => { const m = sync.row('conversation_members', `${conv}/${me()}`); return m && !m.left_at ? m : null; };
  const peerOf = (conv) => conv.slice(3).split('+').find((u) => u !== me()) ?? null;
  const readAt = (conv, who = me()) => sync.row('conversation_reads', `${conv}/${who}`)?.read_at ?? 0;

  /** محتوى الرسالة المفتوح إلى شكل الواجهة. `t` نوعها؛ ونوع لا نعرفه إصدار أحدث. */
  function dress(base, c) {
    const work = c.work ? { ...known(c.work.ref, c.work.title, c.work.cover), at: c.work.at ?? null } : null;
    const extra = { body: c.body ?? '', replyTo: c.replyTo ?? null, ...(c.forwarded ? { forwarded: true } : {}) };
    switch (c.t) {
      case 'text': return { ...base, ...extra, type: 'text' };
      case 'voice': return { ...base, ...extra, type: 'voice', media: c.media };
      case 'image': return { ...base, ...extra, type: 'image', media: c.media };
      case 'work': return { ...base, ...extra, type: 'work', work, ...(c.stars ? { stars: c.stars } : {}), ...(c.media ? { media: c.media } : {}) };
      case 'frame': return { ...base, ...extra, type: 'frame', work, pages: c.pages ?? [], ...(c.stars ? { stars: c.stars } : {}), raw: { type: 'frame', row: { ...c.row, id: base.id, from_id: base.from } } };
      case 'together': return { ...base, ...extra, type: 'together', work: { ...c.work }, invite: c.invite };
      default: return { ...base, type: 'sealed', reason: 'unsupported', body: SEALED_REASON.unsupported };
    }
  }
  function shape(r) {
    const base = { id: r.id, conv: r.conv_id, from: r.sender_id, at: r.created_at, pending: false, deleted: r.deleted ?? 0, reactions: [], raw: null };
    if (r.kind === 'join' || r.kind === 'leave') return { ...base, type: 'system', event: r.kind };
    if (r.deleted) return { ...base, type: 'text', body: '' };
    base.reactions = (hearts.get(r.id) ?? []).map((x) => ({ userId: x.user_id, emoji: chat.reaction(x) })).filter((x) => x.emoji);
    const { content, reason } = chat.content(r);
    if (!content) return { ...base, type: 'sealed', reason, body: SEALED_REASON[reason] ?? SEALED_REASON.corrupt };
    const m = dress(base, content);
    if (m.media) m.media = { ...m.media, key: `sealed:${r.media_id}`, sealed: { id: r.media_id, k: content.media.k, n: content.media.n, type: content.media.type } };
    return m;
  }
  const waitingShape = (e) => {
    const m = dress({ id: e.id, conv: e.conv, from: me(), at: e.at, pending: true, deleted: 0, reactions: [], raw: null, failed: e.failed ?? null, waiting: e.waiting ?? null }, e.content);
    if (m.media) m.media = { ...m.media, key: `out:${e.id}` };
    return m;
  };

  // يُحسب مرة لكل تغيّر (كما في store.js): الشاشة تسأل عن المحادثة نفسها عشرات المرات في الرسمة الواحدة
  let hearts = new Map(), held = { at: null, lists: new Map() };
  const stale = () => { held = { at: null, lists: new Map() }; };
  chat.subscribe(stale);
  function fresh() {
    const at = sync.snapshot?.() ?? null;
    if (at && held.at === at) return;
    held = { at, lists: new Map() };
    hearts = new Map();
    for (const x of sync.rows('conversation_reactions', (r) => r.box)) { if (!hearts.has(x.message_id)) hearts.set(x.message_id, []); hearts.get(x.message_id).push(x); }
  }
  /** صفوف المحادثة بلا فتحها: القائمة تحتاج آخرها وعدد غير المقروء، لا نصوص عام كامل. */
  function rowsOf(conv) {
    fresh();
    const key = `rows:${conv}`;
    if (!held.lists.has(key)) {
      const hidden = new Set(sync.rows('majlis_hidden', (h) => h.user_id === me()).map((h) => h.target));
      held.lists.set(key, sync.rows('conversation_messages', (r) => r.conv_id === conv && !hidden.has(`conv:${r.id}`)).sort((a, b) => a.created_at - b.created_at || a.rev - b.rev));
    }
    return held.lists.get(key);
  }
  function messages(conv) {
    const list = rowsOf(conv);
    if (!held.lists.has(conv)) {
      const landed = new Set(list.map((r) => r.id));
      // جهاز بلا مفتاح: سطر واحد بعددها، لا فقاعة مقفلة لكل رسالة
      const locked = chat.status === 'locked', here = (locked ? list.filter((r) => r.kind !== 'sealed' || r.deleted) : list).map(shape), shut = list.length - here.length;
      const handedOver = handed(conv);
      const sealedOnes = [...(shut ? [{ id: `locked:${conv}`, conv, type: 'system', event: 'locked', count: shut, from: null, at: list.filter((r) => r.kind === 'sealed').at(-1).created_at, reactions: [], deleted: 0 }] : []), ...here, ...chat.pending(conv).filter((e) => !landed.has(e.id)).map(waitingShape)];
      held.lists.set(conv, handedOver.length ? [...sealedOnes, ...handedOver].sort((a, b) => a.at - b.at) : sealedOnes);
    }
    return held.lists.get(conv);
  }

  function view(c, self) {
    const list = rowsOf(c.id), waiting = chat.pending(c.id).at(-1), at = readAt(c.id);
    const last = waiting ? waitingShape(waiting) : (() => { const r = list.filter((x) => x.kind === 'sealed' && !x.deleted).at(-1); return r ? shape(r) : null; })();
    return {
      id: c.id, kind: c.kind, name: c.name ?? null, about: c.about ?? null, avatarKey: c.avatar_key ?? null,
      with: c.kind === 'direct' ? peerOf(c.id) : null, memberIds: active(c.id).map((m) => m.user_id), last,
      unread: list.filter((r) => r.kind === 'sealed' && r.sender_id !== me() && !r.deleted && r.created_at > at).length,
      startsAt: c.kind === 'group' && self.joined_at > (c.created_at ?? 0) ? self.joined_at : null,
      editable: self.role === 'owner', sealed: true,
    };
  }
  /** صديق لم تبدأ معه كلامًا: سطره موجود، والمحادثة تُنشأ مع أول رسالة. */
  /**
   * ما أُرسل لشخص بعينه بطريق الخادم (لقطات المانجا، وترشيح لمن لا مفتاح له بعد): خاص بينكما هناك أصلًا، فمكانه محادثتكما لا المجلس (المالك،
   * 2 يناير 2027). `viaRoom`: تفاعله وحذفه وقراءته من محوّل المجلس.
   */
  function byPeer() {
    fresh();
    if (!held.lists.has('peers')) {
      const peers = new Map(), rest = [];
      for (const m of room.messages()) {
        const peer = m.onlyUs ? (m.from === me() ? m.to : m.to === me() ? m.from : null) : null;
        if (!peer) { rest.push(m); continue; }
        if (!peers.has(peer)) peers.set(peer, []);
        peers.get(peer).push({ ...m, conv: directId(me(), peer), onlyUs: false, viaRoom: true });
      }
      held.lists.set('peers', { peers, rest });
    }
    return held.lists.get('peers');
  }
  const handed = (conv) => (conv.startsWith('dm:') ? byPeer().peers.get(peerOf(conv)) ?? [] : []);
  const unseen = (m) => m.from !== me() && !m.deleted && !room.readers(SERVER_ROOM, m).some((r) => r.id === me() && r.seen);
  /** سطر الصديق بكل ما بينكما: المشفر وما جاء بطريق الخادم. */
  function whole(c) {
    const more = handed(c.id);
    if (!more.length) return c;
    const last = more.filter((m) => !m.deleted).at(-1) ?? null;
    return { ...c, last: !c.last || (last && last.at > c.last.at) ? last ?? c.last : c.last, unread: c.unread + more.filter(unseen).length };
  }
  /** من قرأ ومتى: أول قراءة وصلت إلى هذه الرسالة أو ما بعدها. */
  function stamps(conv) {
    const list = rowsOf(conv), key = `seen:${conv}`;
    if (!held.lists.has(key)) {
      const by = new Map();
      for (const r of [...list].reverse()) for (const x of hearts.get(r.id) ?? []) {
        const at = chat.seenAt?.(x);
        if (at) by.set(x.user_id, [{ upTo: r.created_at, at: Math.max(at, r.created_at) }, ...(by.get(x.user_id) ?? [])]);
      }
      held.lists.set(key, by);
    }
    return held.lists.get(key);
  }
  const blank = (userId) => ({ id: directId(me(), userId), kind: 'direct', name: null, about: null, avatarKey: null, with: userId, memberIds: [me(), userId], last: null, unread: 0, startsAt: null, editable: false, sealed: true });

  const send = (conv, draft) => {
    const { media, file, preview, type, ...rest } = draft;
    const content = { t: type, ...rest, ...(media ? { media: { ...media, key: undefined } } : {}) };
    return chat.send(conv, JSON.parse(JSON.stringify(content)), { file: file ?? null, preview: preview ?? null });
  };
  function hand(to, { work, body = '', stars = 0, still = null }) {
    const draft = () => ({ type: 'work', work: carried(work), body, ...(stars ? { stars } : {}), ...(still ? { file: still.bytes, preview: URL.createObjectURL(new Blob([still.bytes], { type: still.type })), media: { type: still.type, width: still.width, height: still.height } } : {}) });
    if (to.conv && sealed(to.conv)) return send(to.conv, draft());
    const sure = chat.status === 'ready' ? (to.userIds ?? []).filter((u) => chat.hears(u)) : [];
    for (const u of sure) send(directId(me(), u), draft());
    const rest = to.userIds?.filter((u) => !sure.includes(u));
    if (!to.userIds || rest.length) room.recommend(to.userIds ? { ...to, userIds: rest } : to, { work, body, stars });
  }
  /** ما تحتاجه اللقطة لتُفتح من مصدرها عند من وصلته محوّلة: صفها في الخادم لا يصله. */
  const frameRow = (r) => (r ? Object.fromEntries(['source_id', 'series_title', 'chapter_label', 'cover_url', 'work_json', 'chapter_json', 'pages_json'].map((k) => [k, r[k] ?? null])) : undefined);
  const carried = (work) => ({ ref: work.ref, title: work.title, cover: work.cover ?? null, ...(work.at?.label ? { at: work.at } : {}) });

  const store = {
    ...room,
    can: {
      get direct() { return on(); }, get groups() { return on(); }, get forward() { return on(); }, get image() { return room.can.image; }, typing: false,
      get reactText() { return on(); }, get joinDates() { return on(); }, get rooms() { return on(); }, privateRec: true,
    },
    /** ما يخص التشفير وحده: البطاقات في sealed-ui.js. null حين لا تعرف هذه المحادثة تشفيرًا. */
    get sealed() { return on() ? chat : null; },
    conversations() {
      if (!on()) return room.conversations();
      const server = room.conversations(byPeer().rest);
      const friends = new Set(kit.friendIds());
      const own = sync.rows('conversations').map((c) => [c, mine(c.id)]).filter(([c, self]) => self && (c.kind === 'group' || friends.has(peerOf(c.id)))).map(([c, self]) => whole(view(c, self)));
      const started = new Set(own.map((c) => c.with));
      for (const u of friends) if (!started.has(u)) { const c = blank(u), e = chat.pending(c.id).at(-1); own.push(whole(e ? { ...c, last: waitingShape(e) } : c)); }
      // من كلّمته آخرًا أولًا، ومن لم تكلّمه بعدهم باسمه
      return [...server, ...own.sort((a, b) => (b.last?.at ?? 0) - (a.last?.at ?? 0) || String(kit.nameOf(a.with)).localeCompare(String(kit.nameOf(b.with)), 'ar'))];
    },
    joinable: () => (on() ? sync.rows('conversations', (c) => c.kind === 'group' && !mine(c.id)).map((c) => ({ id: c.id, kind: 'group', name: c.name, about: c.about ?? null, avatarKey: c.avatar_key ?? null, memberIds: active(c.id).map((m) => m.user_id) })).filter((c) => c.memberIds.length) : []),
    messages: (conv) => (sealed(conv) ? messages(conv) : on() ? byPeer().rest : room.messages(conv)),
    /** محادثة ما وصل بطريق الخادم (إشعار بمعرّفه): بينكما إن كان لك وحدك، وإلا المجلس. */
    homeOf: (id) => { if (!on()) return SERVER_ROOM; for (const [peer, list] of byPeer().peers) if (list.some((m) => m.id === id)) return directId(me(), peer); return SERVER_ROOM; },
    members: (conv) => (sealed(conv) ? (active(conv).length ? active(conv) : [me(), peerOf(conv)].map((u) => ({ user_id: u, role: 'member', joined_at: null }))).map((m) => ({ userId: m.user_id, role: m.role, joinedAt: m.joined_at })) : room.members(conv)),
    readers(conv, m) {
      if (!sealed(conv) || m?.viaRoom) return room.readers(SERVER_ROOM, m);
      if (!m || m.pending) return [];
      const when = stamps(conv);
      return active(conv).filter((x) => x.user_id !== m.from && (x.joined_at ?? 0) <= m.at).map((x) => { const at = readAt(conv, x.user_id); return { id: x.user_id, seen: at >= m.at, seenAt: at >= m.at ? when.get(x.user_id)?.find((s) => s.upTo >= m.at)?.at ?? null : null }; });
    },
    direct: (userId) => directId(me(), userId),
    createGroup({ name, memberIds = [], avatarKey = null }) { return `grp:${sync.enqueue('conv.create', { name, memberIds: memberIds.filter((u) => u !== me()), ...(avatarKey ? { avatarKey } : {}) })}`; },
    join: (conv) => sync.enqueue('conv.join', { convId: conv }),
    leave: (conv) => sync.enqueue('conv.leave', { convId: conv }),
    updateGroup: (conv, patch) => (sealed(conv) ? sync.enqueue('conv.update', { convId: conv, ...patch }) : room.updateGroup(conv, patch)),
    send(conv, draft) {
      if (!sealed(conv)) return room.send(conv, draft);
      return send(conv, draft.type === 'work' ? { ...draft, work: carried(draft.work) } : draft);
    },
    /**
     * لشخص: في محادثتكما المشفرة، ومعه صورة الفريم نفسها (`still`). ومن لم يفتح فانتارا منذ بدأ الخاص يصله بطريق الخادم، فلا ينتظر دخوله،
     * ويظهر لكما في المحادثة نفسها. التطبيق يقوم الآن ومفاتيحه لم تُقرأ بعد: ينتظرها لحظة بدل أن يسلك الطريق الثاني بلا داعٍ.
     */
    recommend(to, payload) {
      if (chat.status === 'off' && chat.settled && sync.supports?.('conversations')) return chat.settled().then(() => hand(to, payload), () => hand(to, payload));
      return hand(to, payload);
    },
    /** دعوة الغرفة رسالة في كل محادثة فُتحت لها. */
    postRoom(ids, { code, media, mode }) {
      for (const id of ids.filter(sealed)) send(id, { type: 'together', body: '', work: { ref: media.seriesRef ?? null, title: media.title ?? 'عمل', cover: media.cover ?? null, wide: media.backdrop ?? media.banner ?? null, manga: media.kind === 'manga' }, invite: { code, media, mode } });
    },
    rooms: () => [...room.rooms(), ...(on() ? sync.rows('conversations').filter((c) => mine(c.id)).flatMap((c) => messages(c.id)).filter((m) => m.type === 'together' && !m.deleted) : [])],
    /** نسخة جديدة في كل وجهة: بلا الرد ولا التفاعلات ولا اسم صاحبها. الملف المشفر يُفتح ثم يُقفل لوجهته. */
    async forward(m, targets, note = '') {
      const file = m.media ? await store.bytesOf(m) : null;
      for (const id of targets) {
        if (sealed(id)) send(id, { type: m.type, body: m.body, work: m.work ? (m.type === 'together' ? m.work : carried(m.work)) : undefined, invite: m.invite, pages: m.pages, ...(m.type === 'frame' ? { row: frameRow(m.raw?.row) } : {}), stars: m.stars, media: m.media ? { ...m.media, sealed: undefined, type: file.type || m.media.type } : undefined, file: file ? new Uint8Array(await file.arrayBuffer()) : null, forwarded: true });
        else if (m.type === 'work') room.recommend({}, { work: m.work, body: m.body, stars: m.stars });
        else if (m.type === 'voice' || m.type === 'image') room.send(id, { type: m.type, body: m.body, media: { ...m.media, key: (await sync.uploadMedia(file)).hash } });
        else room.send(id, { type: 'text', body: withStars(m.stars ?? 0, m.body) || m.body });
        if (note) store.send(id, { type: 'text', body: note });
      }
    },
    react(conv, m, emoji) { return sealed(conv) && !m.viaRoom ? chat.react(conv, m.id, emoji) : room.react(conv, m, emoji); },
    canReact: (m) => (sealed(m.conv) && !m.viaRoom ? !m.deleted && !m.pending && m.type !== 'system' && m.type !== 'sealed' : room.canReact(m)),
    canDelete: (m) => (sealed(m.conv) && !m.viaRoom ? m.type !== 'system' && (m.from === me() || mine(m.conv)?.role === 'owner') : room.canDelete(m)),
    remove(conv, m, scope) {
      if (!sealed(conv) || m.viaRoom) return room.remove(conv, m, scope);
      if (m.pending) return chat.discard(m.id);
      return sync.enqueue('conv.delete', { id: m.id, scope });
    },
    markRead(conv, at) {
      if (!sealed(conv)) return room.markRead(conv, at);
      if (!mine(conv) || at <= readAt(conv)) return;
      sync.enqueue('conv.read', { convId: conv, at });
      const newest = rowsOf(conv).filter((r) => r.kind === 'sealed' && !r.deleted && r.sender_id !== me() && r.created_at <= at).at(-1);
      if (newest) void chat.seen?.(conv, newest.id);
    },
    /** رابط الملف: فورًا لما أرسلته الآن، وبعد فتحه لما وصل (وتُنادى الواجهة حين يجهز). غيره ليس من هنا. */
    mediaUrl(media) {
      if (media?.key?.startsWith('out:')) return chat.previewOf(media.key.slice(4)) ?? '';
      return media?.sealed ? chat.fileUrl(media.sealed.id, media.sealed, media.sealed.type) ?? '' : null;
    },
    async bytesOf(m) {
      if (m.media.sealed) return chat.file(m.media.sealed.id, m.media.sealed, m.media.sealed.type);
      return (await fetch(publicUrl(m.media.key))).blob();
    },
    subscribe: (fn) => chat.subscribe(fn),
    stop: () => chat.stop(),
    relevant: (names) => room.relevant(names) || names.some((t) => tables.includes(t)),
  };
  return store;
}
