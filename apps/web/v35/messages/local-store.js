/**
 * بديل محلي كامل لطبقة المحادثات: للعرض وللاختبار، ومرجع لما يبنيه الخادم (العقد في store.js وMESSAGES-UI.md).
 * يطبّق القواعد نفسها المطلوبة من الخادم: العضو لا يصله ما قبل انضمامه، والخاص لا يراه إلا طرفاه، والتحويل نسخة
 * جديدة باسم من حوّلها. لا يرسل شيئًا لأحد: كل ما فيه في الذاكرة.
 */
let serial = 0;
const uid = (p) => `${p}:${Date.now().toString(36)}${(serial += 1).toString(36)}`;

/**
 * @param {{ me: string, conversations: object[], messages: object[], hidden?: string[], now?: () => number }} seed
 */
export function createLocalStore({ me, conversations = [], messages = [], hidden = [], now = () => Date.now() }) {
  const convs = new Map(conversations.map((c) => [c.id, { reads: {}, members: [], ...c }]));
  let log = messages.map((m) => ({ reactions: [], deleted: 0, ...m }));
  const gone = new Set(hidden);
  const typing = new Map();
  const listeners = new Set();
  const emit = () => { for (const fn of [...listeners]) fn(); };

  const membership = (c, userId = me) => c?.members.find((m) => m.userId === userId) ?? null;
  const visible = (c) => {
    const mine = membership(c);
    return mine ? log.filter((m) => m.conv === c.id && !gone.has(m.id) && (m.at ?? 0) >= (mine.joinedAt ?? 0)) : [];
  };
  const view = (c) => {
    const all = visible(c);
    const said = all.filter((m) => m.type !== 'system');
    const readAt = c.reads[me] ?? 0;
    const mine = membership(c);
    return {
      id: c.id, kind: c.kind, name: c.name ?? null, avatarKey: c.avatarKey ?? null, about: c.about ?? null,
      with: c.kind === 'direct' ? c.members.find((m) => m.userId !== me)?.userId ?? null : null,
      memberIds: c.members.map((m) => m.userId), last: said.filter((m) => !m.deleted).at(-1) ?? null,
      unread: said.filter((m) => m.from !== me && !m.deleted && m.at > readAt).length,
      // حدّ يظهر في أعلى المحادثة: انضم والمجموعة قائمة قبله
      startsAt: c.kind !== 'direct' && mine && mine.joinedAt > (c.createdAt ?? 0) ? mine.joinedAt : null,
      editable: mine?.role === 'owner',
    };
  };
  const conv = (id) => convs.get(id);
  const system = (c, event, from) => log.push({ id: uid('sys'), conv: c.id, type: 'system', from, at: now(), event, reactions: [], deleted: 0 });

  const store = {
    can: { direct: true, groups: true, forward: true, image: true, typing: true, reactText: true, joinDates: true, rooms: true, privateRec: true },
    conversations: () => [...convs.values()].filter((c) => membership(c)).map(view)
      .sort((a, b) => Number(b.kind === 'server') - Number(a.kind === 'server') || (b.last?.at ?? 0) - (a.last?.at ?? 0)),
    joinable: () => [...convs.values()].filter((c) => c.kind === 'group' && !membership(c)).map((c) => ({ id: c.id, kind: c.kind, name: c.name, avatarKey: c.avatarKey ?? null, about: c.about ?? null, memberIds: c.members.map((m) => m.userId) })),
    messages: (id) => visible(conv(id)).sort((a, b) => a.at - b.at),
    members: (id) => (conv(id)?.members ?? []).map((m) => ({ role: 'member', ...m })),
    readers: (id, m) => (conv(id)?.members ?? []).filter((x) => x.userId !== m.from && (x.joinedAt ?? 0) <= m.at)
      .map((x) => ({ id: x.userId, seen: (conv(id).reads[x.userId] ?? 0) >= m.at, seenAt: null })),
    typing: (id) => [...(typing.get(id) ?? [])].filter((u) => u !== me),
    /** المحادثة الخاصة مع شخص: واحدة لا تتكرر. */
    direct(userId) {
      const old = [...convs.values()].find((c) => c.kind === 'direct' && membership(c) && membership(c, userId));
      if (old) return old.id;
      const id = `dm:${[me, userId].sort().join('+')}`;
      convs.set(id, { id, kind: 'direct', reads: {}, createdAt: now(), members: [me, userId].map((u) => ({ userId: u, joinedAt: now() })) });
      emit();
      return id;
    },
    createGroup({ name, memberIds = [], avatarKey = null }) {
      const id = uid('group');
      const at = now();
      convs.set(id, { id, kind: 'group', name, avatarKey, reads: {}, createdAt: at, members: [{ userId: me, role: 'owner', joinedAt: at }, ...memberIds.filter((u) => u !== me).map((u) => ({ userId: u, role: 'member', joinedAt: at }))] });
      emit();
      return id;
    },
    join(id) {
      const c = conv(id);
      if (!c || c.kind === 'direct' || membership(c)) return;
      c.members.push({ userId: me, role: 'member', joinedAt: now() });
      system(c, 'join', me);
      emit();
    },
    leave(id) {
      const c = conv(id);
      if (!c || c.kind !== 'group') return;
      c.members = c.members.filter((m) => m.userId !== me);
      system(c, 'leave', me);
      emit();
    },
    updateGroup(id, patch) {
      const c = conv(id);
      if (membership(c)?.role !== 'owner') return;
      if (patch.name) c.name = patch.name;
      if (patch.avatarKey) c.avatarKey = patch.avatarKey;
      emit();
    },
    send(id, draft, from = me) {
      const c = conv(id);
      if (!membership(c, from)) return null;
      const m = { id: uid('msg'), conv: id, from, at: now(), type: 'text', reactions: [], deleted: 0, ...draft };
      log.push(m);
      c.reads[from] = m.at;
      typing.get(id)?.delete(from);
      emit();
      return m.id;
    },
    /** ترشيح: رسالة مستقلة في خاص كل شخص، أو رسالة واحدة في المجموعة. */
    recommend({ userIds = null, conv: to = null }, { work, body = '', stars = 0 }) {
      const ids = userIds ? userIds.map((u) => store.direct(u)) : [to];
      for (const id of ids) store.send(id, { type: 'work', work, body, ...(stars ? { stars } : {}) });
      return ids;
    },
    /** دعوة الغرفة رسالة في كل محادثة فُتحت لها. */
    postRoom(ids, { code, media, mode }) {
      for (const id of ids) store.send(id, { type: 'together', work: { ref: media.seriesRef, title: media.title, cover: media.cover ?? null, wide: media.backdrop ?? media.banner ?? null, manga: media.kind === 'manga' }, invite: { code, host_id: me, mode, media_json: JSON.stringify(media) } });
    },
    rooms: () => [...convs.values()].flatMap(visible).filter((m) => m.type === 'together' && !m.deleted),
    /** التحويل نسخة جديدة في كل وجهة: بلا الرد ولا التفاعلات ولا اسم صاحبها الأصلي. */
    forward(message, targets, note = '') {
      for (const id of targets) {
        store.send(id, { type: message.type, body: message.body, work: message.work, media: message.media, pages: message.pages, forwarded: true });
        if (note) store.send(id, { type: 'text', body: note });
      }
    },
    react(_id, message, emoji, from = me) {
      const m = log.find((x) => x.id === message.id);
      if (!m) return;
      m.reactions = [...m.reactions.filter((r) => r.userId !== from), ...(emoji ? [{ userId: from, emoji }] : [])];
      emit();
    },
    canReact: (m) => m.type !== 'system' && !m.deleted,
    canDelete: (m) => m.type !== 'system' && (m.from === me || membership(conv(m.conv))?.role === 'owner'),
    remove(_id, message, scope) {
      if (scope === 'me') gone.add(message.id);
      else log = log.map((m) => (m.id === message.id ? { ...m, deleted: m.from === me ? 1 : 2, body: '', work: null, media: null, reactions: [] } : m));
      emit();
    },
    markRead(id, at, who = me) {
      const c = conv(id);
      if (!c || (c.reads[who] ?? 0) >= at) return;
      c.reads[who] = at;
      emit();
    },
    setTyping(id, on, who = me) {
      const set = typing.get(id) ?? new Set();
      if (set.has(who) === on) return;
      if (on) set.add(who); else set.delete(who);
      typing.set(id, set);
      if (who !== me) emit();
    },
    uploadMedia: async (blob) => ({ hash: URL.createObjectURL(blob) }),
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
  };
  return store;
}
