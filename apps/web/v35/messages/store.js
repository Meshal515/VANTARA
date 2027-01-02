/**
 * طبقة بيانات المحادثات: الواجهة (hub.js وthread.js) لا تعرف خادمًا ولا جداول، تعرف هذه الدوال وحدها.
 *
 * العقد (الشرح الكامل في وثيقة MESSAGES-UI.md):
 *
 *   can            ما يستطيعه المصدر الآن. الواجهة لا ترسم زرًا لما هو false: لا وعد بلا خادم.
 *   conversations  كل محادثاتك، الأحدث أولًا، ومجموعة الخادم مثبتة.
 *   messages       رسائل محادثة من الأقدم للأحدث. ما قبل انضمامك لا يصل من المصدر أصلًا.
 *   members        [{ userId, role, joinedAt }]
 *   subscribe      يُنادى بعد أي تغيّر؛ الواجهة تعيد القراءة وترسم ما تغيّر وحده. محوّل الخادم بلا اشتراك: القشرة
 *                  تنادي onChange بأسماء الجداول، و`relevant` يقول ما يعنينا منها (فلا مستمع يبقى بعد تبديل الحساب).
 *
 * هنا محوّل الخادم (`createSyncStore`): المجلس مجموعة الخادم ومقروء له، والخاص والمجموعات مشفرة بين أطرافها يفتحها
 * lib/conversations.js. خادم لا يعلن «conversations» يبقى بالمجلس وحده: `can` تقول ما يستطيعه. والبديل المحلي: local-store.js.
 */
import { itemReaders, timeline } from './timeline.js';
import { parse, people } from '../social-kit.js';
import { refForTitle } from '../work-ref.js';
import { momentOf, splitStars, withStars } from '../../lib/moment.js';
import { createSealedStore } from './sealed-store.js';

export const SERVER_ROOM = 'server';
const TABLES = ['majlis_messages', 'majlis_hidden', 'recommendations', 'frames', 'together_invites', 'majlis_reactions', 'majlis_message_receipts', 'majlis_receipts', 'majlis_reads', 'majlis_meta', 'profiles', 'accounts', 'works'];

/** نص الرسالة كما يظهر في صف المحادثة وفي الرد: سطر واحد يقول ما هي. */
export function summary(m) {
  if (!m) return { text: 'رسالة غير متاحة' };
  if (m.deleted) return { text: 'رسالة محذوفة' };
  const work = m.work?.title || 'عمل';
  switch (m.type) {
    case 'voice': return { icon: 'mic', text: 'رسالة صوتية' };
    case 'image': return { icon: 'image', text: m.body || (m.media?.gif ? 'صورة متحركة' : 'صورة') };
    case 'work': return { icon: sectionOf(m.work?.ref) === 'manga' ? 'book' : 'play', text: m.body || (m.stars ? `${work} ${'★'.repeat(m.stars)}` : momentOf(m) ? `${momentOf(m).kind === 'frame' ? 'فريم' : 'مقطع'} من ${work}` : work) };
    case 'frame': return { icon: 'crop', text: `لقطة من ${work}` };
    case 'together': return { icon: 'room', text: 'غرفة' };
    case 'sealed': return { icon: 'lock', text: m.reason === 'opening' ? 'رسالة' : 'رسالة مقفلة' };
    default: return { text: m.body ?? '' };
  }
}
/** ما أُرسل لك كما يقوله إشعاره، بعد اسم صاحبه: كل نوع بكلمته، ولا «رشّح لك» لكل شيء. */
export function spoken(m) {
  if (!m || m.deleted || m.type === 'sealed') return null;
  const work = m.work?.title || 'عمل', note = m.body ? `: ${m.body}` : '';
  switch (m.type) {
    case 'text': return m.body || null;
    case 'voice': return 'أرسل رسالة صوتية';
    case 'image': return `${m.media?.gif ? 'أرسل صورة متحركة' : 'أرسل صورة'}${note}`;
    case 'frame': return `أرسل لقطة من ${work}${note}`;
    case 'together': return `يدعوك إلى غرفة ${work}`;
    case 'work': { const at = momentOf(m); return `${at ? `أرسل ${at.kind === 'frame' ? 'فريمًا' : 'مقطعًا'} من` : 'رشّح'} ${!at && m.work?.at?.label ? `${m.work.at.label} من ` : ''}${work}${note}`; }
    default: return null;
  }
}
export const sectionOf = (ref) => (/^cinema:/.test(String(ref ?? '')) ? 'cinema' : /^anime:/.test(String(ref ?? '')) ? 'anime' : 'manga');

export function createSyncStore(sync, { engine, publicUrl } = {}) {
  const kit = people(sync);
  const me = kit.me;
  const meta = () => sync.rows('majlis_meta', (m) => m.id === 'main')[0] ?? null;
  /** فهرس لكل حساب للرسائل: البحث في كل الأعمال وكل التفاعلات مع كل رسالة كان يجمّد الدخول إلى مجموعة طويلة. */
  let works = new Map(), hearts = new Map();
  function index() {
    works = new Map(sync.rows('works').map((w) => [w.series_ref, w]));
    hearts = new Map();
    for (const x of sync.rows('majlis_reactions')) {
      if (!x.emoji) continue;
      const key = `${x.target_kind}:${x.target_id}`;
      if (!hearts.has(key)) hearts.set(key, []);
      hearts.get(key).push({ userId: x.user_id, emoji: x.emoji });
    }
  }
  const known = (ref, title, cover) => {
    const id = ref ?? refForTitle(title) ?? null;
    const w = id ? works.get(id) : null;
    return { ref: id, title: w?.title ?? title ?? 'عمل', cover: w?.cover_url ?? cover ?? null };
  };
  const place = (r) => (r.chapter_label ? { label: r.chapter_label, number: r.chapter_number ?? null } : null);
  const reactions = (kind, id) => hearts.get(`${kind}:${id}`) ?? [];

  // ترشيح لشخص أُخفي عن كل من عداه وقت إرساله (recommend أسفل): بين اثنين
  const privateRec = (r) => { if (r.audience === 'PRIVATE') return true; const hidden = new Set(parse(r.hidden_json, [])); return kit.memberIds().every((u) => u === r.from_id || u === r.to_id || hidden.has(u)); };
  // النجوم أول الكلمة نصًا (lib/moment.js): الخادم والإصدارات الحالية تحملها وتعرضها كما هي
  const said = (text) => { const { stars, note } = splitStars(text); return { body: note, ...(stars ? { stars } : {}) }; };
  const recommendOp = (work, body, stars, extra = {}) => sync.enqueue('recommendation.send', {
    seriesRef: work.ref, seriesTitle: work.title, coverUrl: work.cover ?? null, ...(withStars(stars, body) ? { message: withStars(stars, body) } : {}),
    ...(work.at?.label ? { chapterLabel: work.at.label, chapterNumber: work.at.number ?? null } : {}), ...extra,
  });

  function shape(it) {
    const r = it.row;
    const base = { id: it.key, conv: SERVER_ROOM, from: it.from, at: it.at, pending: Boolean(r._pending), deleted: r.deleted ?? 0, reactions: [], raw: it };
    if (it.type === 'msg') {
      const m = parse(r.meta_json, {});
      return r.kind === 'voice'
        ? { ...base, type: 'voice', replyTo: r.reply_to ?? null, media: { key: r.media_key, durationMs: m.durationMs ?? 0, waveform: m.waveform ?? [] } }
        : r.kind === 'image' && r.media_key ? { ...base, type: 'image', body: r.body ?? '', replyTo: r.reply_to ?? null, media: { key: r.media_key, width: m.width, height: m.height, gif: m.gif } }
          : { ...base, type: 'text', body: r.body ?? '', replyTo: r.reply_to ?? null };
    }
    if (it.type === 'rec') return { ...base, type: 'work', to: r.to_id ?? null, onlyUs: Boolean(r.to_id) && privateRec(r), ...said(r.message), work: { ...known(r.series_ref, r.series_title, r.cover_url), at: place(r) }, reactions: reactions('rec', r.id) };
    if (it.type === 'frame') return { ...base, type: 'frame', onlyUs: Boolean(r.to_id) && !r.broadcast && r.to_id !== r.from_id && privateRec(r), to: r.broadcast ? null : r.to_id, ...said(r.message), work: { ...known(null, r.series_title, r.cover_url), at: place(r) }, pages: parse(r.pages_json, []), reactions: reactions('frame', r.id) };
    const media = parse(r.media_json, {});
    return { ...base, type: 'together', work: { ref: media.seriesRef ?? null, title: media.title ?? media.label ?? 'عمل', cover: media.cover ?? null, wide: media.backdrop ?? media.banner ?? null, manga: media.kind === 'manga' }, invite: it.row };
  }
  /** تُحسب مرة لكل تغيّر في البيانات. الشاشة تسأل عنها عشرات المرات في الرسمة الواحدة. */
  let held = null;
  const messages = () => {
    const at = sync.snapshot?.();
    if (at && held?.at === at && held.me === me()) return held.list;
    index();
    const list = timeline(sync, me()).map(shape);
    held = at ? { at, me: me(), list } : null;
    return list;
  };
  const readAt = () => sync.rows('majlis_reads', (r) => r.user_id === me())[0]?.read_at ?? 0;

  const room = {
    // الصورة حين يعرفها خادمه («majlis-image»): خادم أقدم يرفضها، فلا يُعرض زرها عليه
    can: { direct: false, groups: false, forward: false, get image() { return Boolean(sync.supports?.('majlis-image')); }, typing: false, reactText: false, joinDates: false, rooms: false, privateRec: true },
    conversations(all = messages()) {
      const at = readAt();
      const last = all.filter((m) => !m.deleted).at(-1) ?? null;
      return [{
        id: SERVER_ROOM, kind: 'server', name: meta()?.name || 'المجلس', avatarKey: meta()?.avatar_key ?? null, with: null,
        memberIds: kit.memberIds(), last, unread: all.filter((m) => m.from !== me() && !m.deleted && (m.at ?? 0) > at).length, startsAt: null,
        editable: kit.isOwner(me()),
      }];
    },
    joinable: () => [],
    messages: () => messages(),
    members: () => kit.memberIds().map((userId) => ({ userId, role: kit.isOwner(userId) ? 'owner' : 'member', joinedAt: null })),
    readers: (_conv, m) => (m?.raw ? itemReaders(sync, m.raw, kit.memberIds()) : []),
    typing: () => [],
    send(_conv, draft) {
      if (draft.type === 'work') return recommendOp(draft.work, draft.body, draft.stars);
      return sync.enqueue('majlis.send', {
        ...(draft.type === 'voice' ? { kind: 'voice', mediaKey: draft.media.key, meta: { durationMs: draft.media.durationMs, waveform: draft.media.waveform } }
          : draft.type === 'image' ? { kind: 'image', mediaKey: draft.media.key, ...(draft.body ? { body: draft.body } : {}), meta: { width: draft.media.width, height: draft.media.height, ...(draft.media.gif ? { gif: true } : {}) } } : { kind: 'text', body: draft.body }),
        ...(draft.replyTo ? { replyTo: draft.replyTo } : {}),
      });
    },
    /** لشخص: مخفي عن كل من عداه، فلا يراه المجلس. لمجموعة الخادم: للكل. */
    recommend({ userIds = null }, { work, body = '', stars = 0 }) {
      if (!userIds) return recommendOp(work, body, stars);
      for (const toId of userIds) recommendOp(work, body, stars, { toId, hiddenFrom: kit.friendIds().filter((u) => u !== toId) });
    },
    rooms: () => messages().filter((m) => m.type === 'together'),
    react(_conv, m, emoji) {
      const [kind, ...rest] = m.id.split(':');
      return sync.enqueue('majlis.react', { targetKind: kind, targetId: rest.join(':'), emoji });
    },
    canReact: (m) => m.type === 'work' || m.type === 'frame',
    canDelete: (m) => (m.from === me() || kit.isOwner(me())) && m.type !== 'together',
    remove: (_conv, m, scope) => sync.enqueue('majlis.delete', { target: m.id, scope }),
    markRead(_conv, at) {
      if (at > readAt()) sync.enqueue('majlis.read', { at });
    },
    setTyping() {},
    updateGroup: (_conv, patch) => sync.enqueue('majlis.meta', patch),
    uploadMedia: (blob) => sync.uploadMedia(blob),
    relevant: (tables) => tables.some((t) => TABLES.includes(t)),
  };
  return createSealedStore({ sync, kit, room, engine, known, publicUrl });
}
