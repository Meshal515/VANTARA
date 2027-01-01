/**
 * أثر الكتابة قبل أن يردّ الخادم.
 *
 * الواجهة كانت تنتظر رحلة كاملة (إرسال ← كتابة ← سحب) قبل أن يتغير القلب أو
 * تختفي نقطة الإشعار: ثانية أو أكثر لكل لمسة. هنا لكل عملية «إسقاط»: ما
 * ستصير إليه صفوف المرآة إن نجحت. الإسقاطات طبقة فوق المرآة لا داخلها:
 *
 *   - المرآة تبقى ما قاله الخادم، والطبقة تُحسب من الطابور نفسه.
 *   - سحبٌ يصل قبل أن تُرسل الكتابة لا يُرجع القلب: الطبقة تُعاد فوقه.
 *   - عملية عُزلت (رفضها الخادم) تخرج من الطابور فتسقط طبقتها وحدها — لا
 *     «تراجع» يُكتب يدويًّا، ولا صفٌّ متفائل يبقى في المرآة إلى الأبد.
 *
 * كل إسقاط دالة نقية: `(op, get, userId) => [{ table, key, row }]`، و`get`
 * يقرأ الصف كما هو حتى الآن (المرآة ثم ما قبله من الطابور).
 */

const now = () => Date.now();

function collection(kind) {
  return (op, get, userId) => {
    const p = op.payload ?? {};
    if (!p.seriesRef) return [];
    const key = `${userId}/${kind}/${p.seriesRef}`;
    const prev = get('collections', key);
    return [
      {
        table: 'collections',
        key,
        row: {
          ...(prev ?? { user_id: userId, kind, series_ref: p.seriesRef }),
          // كالخادم: COALESCE(الموضع الجديد، السابق)
          position: Number.isFinite(p.position) ? p.position : prev?.position ?? null,
          member: p.member === false ? 0 : 1,
          updated_at: pastOrNow(p.at),
        },
      },
    ];
  };
}

/** وقت الحدث الأصلي إن أرسله العميل (استعادة نسخة) بشرط ألا يتجاوز الآن، مثل الخادم (pastOrNow في index.ts). */
const pastOrNow = (at) => { const t = Number(at); const n = now(); return Number.isFinite(t) && t > 0 && t <= n ? Math.floor(t) : n; };

export const PROJECTIONS = {
  // التقدم لا يرجع (mergeProgress في الخادم: MAX للصفحة والنسبة)، و«آخر قراءة» لا يرجع للخلف بوقت مستعاد
  'progress.set': (op, get, userId) => {
    const p = op.payload ?? {};
    if (!p.chapterKey || !p.seriesRef) return [];
    const key = `${userId}/${p.chapterKey}`;
    const prev = get('progress', key);
    const page = Math.max(0, Number(p.page) || 0);
    const ratio = Math.min(1, Math.max(0, Number(p.ratio) || 0));
    if (prev && page <= (Number(prev.page) || 0) && ratio <= (Number(prev.ratio) || 0)) return [];
    return [{
      table: 'progress', key,
      row: {
        ...(prev ?? {}), user_id: userId, chapter_key: p.chapterKey, series_ref: prev?.series_ref ?? p.seriesRef,
        page: Math.max(page, Number(prev?.page) || 0), ratio: Math.max(ratio, Number(prev?.ratio) || 0),
        updated_at: Math.max(Number(prev?.updated_at) || 0, pastOrNow(p.at)),
      },
    }];
  },
  // موضع المشاهدة: الأحدث يفوز (الخادم: WHERE excluded.watched_at > watched_at)
  'position.set': (op, get, userId) => {
    const p = op.payload ?? {};
    if (!p.mediaKey || !p.seriesRef || !(Number(p.durationMs) > 0) || !(Number(p.positionMs) >= 0)) return [];
    const key = `${userId}/${p.mediaKey}`;
    const prev = get('playback_positions', key);
    const at = pastOrNow(p.at);
    if (prev && (Number(prev.watched_at) || 0) >= at) return [];
    return [{
      table: 'playback_positions', key,
      row: { ...(prev ?? {}), user_id: userId, media_key: p.mediaKey, series_ref: p.seriesRef, position_ms: Math.round(Number(p.positionMs)), duration_ms: Math.round(Number(p.durationMs)), watched_at: at },
    }];
  },
  // وصف عمل (اسمه وغلافه) بلا إضافته للمكتبة
  'work.describe': (op, get) => {
    const p = op.payload ?? {};
    if (!p.seriesRef || (!p.title && !p.coverUrl)) return [];
    const prev = get('works', p.seriesRef);
    return [{ table: 'works', key: p.seriesRef, row: { ...(prev ?? {}), series_ref: p.seriesRef, title: p.title ?? prev?.title ?? null, cover_url: p.coverUrl ?? prev?.cover_url ?? null } }];
  },
  'notification.read': (op, get) => {
    const prev = get('notifications', op.payload?.id);
    return prev ? [{ table: 'notifications', key: prev.id, row: { ...prev, read: 1, seen: 1 } }] : [];
  },
  'notification.seen': (op, get) => {
    const prev = get('notifications', op.payload?.id);
    return prev ? [{ table: 'notifications', key: prev.id, row: { ...prev, seen: 1 } }] : [];
  },
  'favorite.set': collection('favorite'),
  'readLater.set': collection('read_later'),
  'top.set': collection('top'),
  'completed.set': (op, get, userId) => {
    const p = op.payload ?? {};
    if (!p.seriesRef) return [];
    const key = `${userId}/${p.seriesRef}`;
    return [{ table: 'completions', key, row: { user_id: userId, series_ref: p.seriesRef, member: p.member === false ? 0 : 1, updated_at: pastOrNow(p.at) } }];
  },
  'library.add': (op, get, userId) => {
    const p = op.payload ?? {};
    if (!p.seriesRef) return [];
    const key = `${userId}/${p.seriesRef}`;
    const prev = get('library', key);
    return [
      {
        table: 'library',
        key,
        row: {
          ...(prev ?? { user_id: userId, series_ref: p.seriesRef, added_at: pastOrNow(p.at) }),
          series_title: p.seriesTitle ?? prev?.series_title ?? null,
          cover_url: p.coverUrl ?? prev?.cover_url ?? null,
          source_id: p.sourceId ?? prev?.source_id ?? null,
          removed: 0,
        },
      },
    ];
  },
  'library.remove': (op, get, userId) => {
    const ref = op.payload?.seriesRef;
    if (!ref) return [];
    const key = `${userId}/${ref}`;
    const prev = get('library', key);
    return prev ? [{ table: 'library', key, row: { ...prev, removed: 1 } }] : [];
  },
  'chapter.mark': (op, get, userId) => {
    const p = op.payload ?? {};
    if (!p.chapterKey) return [];
    const key = `${userId}/${p.chapterKey}`;
    return [
      {
        table: 'chapter_marks',
        key,
        row: { ...(get('chapter_marks', key) ?? {}), user_id: userId, chapter_key: p.chapterKey, series_ref: p.seriesRef, read: p.read ? 1 : 0, updated_at: now() },
      },
    ];
  },
  'chapter.markMany': (op, get, userId, table) => {
    const p = op.payload ?? {};
    const t = pastOrNow(p.at);
    if (p.all && p.read === false) {
      if (!p.seriesRef) return [];
      // المرآة وما قبله في الطابور: فصول عُلّمت قبل قليل ولم تُرسل بعد يشملها «ألغِ الكل»
      return Object.values(table('chapter_marks'))
        .filter((r) => r.user_id === userId && r.series_ref === p.seriesRef && r.read)
        .map((r) => ({ table: 'chapter_marks', key: `${userId}/${r.chapter_key}`, row: { ...r, read: 0, updated_at: t } }));
    }
    return (p.keys ?? []).filter((k) => typeof k === 'string' && k.length > 0).map((key) => ({
      table: 'chapter_marks',
      key: `${userId}/${key}`,
      row: { user_id: userId, chapter_key: key, series_ref: p.seriesRef, read: p.read ? 1 : 0, updated_at: t },
    }));
  },
  'rating.set': (op, get, userId) => {
    const p = op.payload ?? {};
    const score = Number(p.score);
    if (!p.seriesRef || !Number.isFinite(score) || score < 0 || score > 10) return [];
    const key = `${userId}/${p.seriesRef}`;
    return [{ table: 'ratings', key, row: { ...(get('ratings', key) ?? {}), user_id: userId, series_ref: p.seriesRef, score, updated_at: pastOrNow(p.at) } }];
  },
  'usage.add': (op, get, userId) => {
    const p = op.payload ?? {};
    const ms = Math.max(0, Number(p.activeMs ?? p.ms ?? 0));
    if (!ms) return [];
    const day = typeof p.day === 'string' && p.day ? p.day : new Date(op.at ?? now()).toISOString().slice(0, 10);
    const dKey = `${userId}/${day}`;
    const prevD = get('usage_daily', dKey);
    const out = [{ table: 'usage_daily', key: dKey, row: { user_id: userId, day, active_ms: Number(prevD?.active_ms ?? 0) + ms } }];
    if (typeof p.section === 'string' && p.section) {
      const sKey = `${userId}/${day}/${p.section}`;
      const prevS = get('usage_sections', sKey);
      out.push({ table: 'usage_sections', key: sKey, row: { user_id: userId, day, section: p.section, active_ms: Number(prevS?.active_ms ?? 0) + ms } });
    }
    return out;
  },
  'usage.watch': (op, get, userId) => PROJECTIONS['usage.add'](op, get, userId),
  // وقت العمل الواحد إحصاء عند الخادم (work_insights). الدقائق نفسها تصل بـusage.watch، فعدّها هنا أيضًا كان يضاعفها
  'usage.work': () => [],
  'chapter.complete': (op, get, userId) => {
    const p = op.payload ?? {};
    const chKey = p.chapterKey ?? p.chapterRef ?? (p.seriesRef != null && p.number != null ? `${p.seriesRef}:${p.number}` : null);
    if (!chKey || !p.seriesRef) return [];
    const t = p.at ?? op.at ?? now();
    const key = `${userId}/${chKey}`;
    const prevRead = get('chapter_reads', key);
    return [
      { table: 'chapter_marks', key, row: { user_id: userId, chapter_key: chKey, series_ref: p.seriesRef, read: 1, updated_at: t } },
      { table: 'chapter_reads', key, row: { user_id: userId, chapter_key: chKey, series_ref: p.seriesRef, read_count: Number(prevRead?.read_count ?? 0) + 1, last_read_at: t } },
    ];
  },
  'episode.complete': (op, get, userId) => PROJECTIONS['chapter.complete'](op, get, userId),
  'majlis.react': (op, get, userId) => {
    const p = op.payload ?? {};
    if (!p.targetKind || !p.targetId) return [];
    const key = `${p.targetKind}/${p.targetId}/${userId}`;
    return [
      {
        table: 'majlis_reactions',
        key,
        row: { target_kind: p.targetKind, target_id: p.targetId, user_id: userId, emoji: p.emoji ?? null, updated_at: now() },
      },
    ];
  },
  'majlis.receipt': (op, get, userId) => {
    const p = op.payload ?? {};
    if (!p.targetKind || !p.targetId) return [];
    const key = `${p.targetKind}/${p.targetId}/${userId}`;
    const prev = get('majlis_receipts', key);
    const t = now();
    return [
      {
        table: 'majlis_receipts',
        key,
        row: {
          target_kind: p.targetKind,
          target_id: p.targetId,
          user_id: userId,
          delivered_at: prev?.delivered_at ?? t,
          seen_at: prev?.seen_at ?? (p.seen ? t : null),
        },
      },
    ];
  },
  'view.add': (op, get, userId) => {
    const p = op.payload ?? {};
    if (!p.seriesRef) return [];
    const key = `${userId}/${p.seriesRef}`;
    const prev = get('work_views', key);
    const at = p.at ?? now();
    return [
      {
        table: 'work_views',
        key,
        row: {
          ...(prev ?? {}),
          user_id: userId,
          series_ref: p.seriesRef,
          series_title: p.seriesTitle ?? prev?.series_title ?? null,
          cover_url: p.coverUrl ?? prev?.cover_url ?? null,
          chapter_label: p.chapterLabel ?? prev?.chapter_label ?? null,
          chapter_number: p.chapterNumber ?? prev?.chapter_number ?? null,
          viewed_at: Math.max(prev?.viewed_at ?? 0, at),
          removed: prev && prev.removed && at <= prev.viewed_at ? 1 : 0,
        },
      },
    ];
  },
  'view.remove': (op, get, userId) => {
    const ref = op.payload?.seriesRef;
    if (!ref) return [];
    const key = `${userId}/${ref}`;
    const prev = get('work_views', key);
    return prev ? [{ table: 'work_views', key, row: { ...prev, removed: 1 } }] : [];
  },
  // رسالتك تظهر في المجلس لحظة الإرسال بـ«يُرسَل…»، ثم يحلّ صفّ الخادم محلها
  // بنفس المعرّف (op_id هو معرّف الفريم والترشيح عند الخادم)
  // رسالتك تظهر فورًا بحالة «يُرسل»؛ الخادم يثبتها بنفس المعرّف (opId) فلا تتكرر
  'majlis.send': (op, get, userId) => {
    const p = op.payload ?? {};
    return [
      {
        table: 'majlis_messages',
        key: op.opId,
        row: {
          id: op.opId,
          sender_id: userId,
          kind: p.kind,
          body: p.kind === 'voice' ? null : String(p.body ?? '').trim() || null,
          reply_to: p.replyTo ?? null,
          media_key: p.mediaKey ?? null,
          meta_json: JSON.stringify(p.meta ?? {}),
          created_at: op.at ?? now(),
          deleted: 0,
          _pending: true,
        },
      },
    ];
  },
  // الحذف: «لدي» صفٌّ لي، و«للجميع» يفرّغ الشيء عندي فورًا والخادم يقرّر للبقية
  'majlis.delete': (op, get, userId) => {
    const p = op.payload ?? {};
    const [kind, ...rest] = String(p.target ?? '').split(':');
    const id = rest.join(':');
    if (p.scope === 'me') return [{ table: 'majlis_hidden', key: `${userId}/${p.target}`, row: { user_id: userId, target: p.target, hidden_at: now() } }];
    if (kind === 'msg') {
      const prev = get('majlis_messages', id);
      return prev ? [{ table: 'majlis_messages', key: id, row: { ...prev, deleted: prev.sender_id === userId ? 1 : 2, body: null, media_key: null, meta_json: '{}' } }] : [];
    }
    const table = { frame: 'frames', rec: 'recommendations', activity: 'activity' }[kind];
    const prev = table ? get(table, id) : null;
    return prev ? [{ table, key: id, row: { ...prev, removed: 1 } }] : [];
  },
  'majlis.read': (op, get, userId) => {
    const prev = get('majlis_reads', userId);
    const at = op.payload?.at ?? now();
    return prev && prev.read_at >= at ? [] : [{ table: 'majlis_reads', key: userId, row: { user_id: userId, read_at: at } }];
  },
  // ── المحادثات ── الرسالة نفسها يعرضها محركها من صندوق الصادر (lib/conversations.js): صفها هنا مقفل لا يُقرأ.
  // `members_rev: -1` محادثة لم يعرفها الخادم بعد: مفتاحها يُرسل معها في المعاملة نفسها.
  'conv.open': (op, get, userId) => {
    const peer = op.payload?.userId, id = `dm:${[userId, peer].sort().join('+')}`;
    if (!peer || get('conversations', id)) return [];
    const at = op.at ?? now();
    return [
      { table: 'conversations', key: id, row: { id, kind: 'direct', name: null, about: null, avatar_key: null, created_at: at, members_rev: -1 } },
      ...[userId, peer].map((who) => ({ table: 'conversation_members', key: `${id}/${who}`, row: { conv_id: id, user_id: who, role: 'member', joined_at: at, left_at: null } })),
    ];
  },
  'conv.create': (op, get, userId) => {
    const p = op.payload ?? {}, id = `grp:${op.opId}`, at = op.at ?? now();
    if (!p.name || get('conversations', id)) return [];
    return [
      { table: 'conversations', key: id, row: { id, kind: 'group', name: p.name, about: p.about ?? null, avatar_key: p.avatarKey ?? null, created_at: at, members_rev: -1 } },
      ...[userId, ...(p.memberIds ?? []).filter((u) => u !== userId)].map((who, i) => ({ table: 'conversation_members', key: `${id}/${who}`, row: { conv_id: id, user_id: who, role: i ? 'member' : 'owner', joined_at: at, left_at: null } })),
    ];
  },
  'conv.join': (op, get, userId) => {
    const conv = op.payload?.convId, key = `${conv}/${userId}`, prev = get('conversation_members', key);
    return !get('conversations', conv) || (prev && !prev.left_at) ? [] : [{ table: 'conversation_members', key, row: { conv_id: conv, user_id: userId, role: 'member', joined_at: op.at ?? now(), left_at: null } }];
  },
  'conv.leave': (op, get, userId) => {
    const key = `${op.payload?.convId}/${userId}`, prev = get('conversation_members', key);
    return prev && !prev.left_at ? [{ table: 'conversation_members', key, row: { ...prev, role: 'member', left_at: op.at ?? now() } }] : [];
  },
  'conv.update': (op, get) => {
    const p = op.payload ?? {}, prev = get('conversations', p.convId);
    return prev ? [{ table: 'conversations', key: p.convId, row: { ...prev, ...(p.name ? { name: p.name } : {}), ...(p.avatarKey ? { avatar_key: p.avatarKey } : {}) } }] : [];
  },
  'conv.read': (op, get, userId) => {
    const conv = op.payload?.convId, key = `${conv}/${userId}`, prev = get('conversation_reads', key), at = op.payload?.at ?? now();
    return prev && prev.read_at >= at ? [] : [{ table: 'conversation_reads', key, row: { conv_id: conv, user_id: userId, read_at: at } }];
  },
  'conv.react': (op, get, userId) => {
    const p = op.payload ?? {};
    return [{ table: 'conversation_reactions', key: `${p.messageId}/${userId}`, row: { message_id: p.messageId, user_id: userId, box: p.box ? JSON.stringify(p.box) : null, updated_at: op.at ?? now() } }];
  },
  'conv.delete': (op, get, userId) => {
    const p = op.payload ?? {}, target = `conv:${p.id}`;
    if (p.scope === 'me') return [{ table: 'majlis_hidden', key: `${userId}/${target}`, row: { user_id: userId, target, hidden_at: now() } }];
    const prev = get('conversation_messages', p.id);
    return prev ? [{ table: 'conversation_messages', key: p.id, row: { ...prev, deleted: prev.sender_id === userId ? 1 : 2, box: null, media_id: null } }] : [];
  },
  'frame.send': (op, get, userId) => {
    const p = op.payload ?? {};
    if (!p.work || !p.chapter) return [];
    return [
      {
        table: 'frames',
        key: op.opId,
        row: {
          id: op.opId,
          from_id: userId,
          to_id: p.toId ?? userId,
          broadcast: p.toId ? 0 : 1,
          source_id: p.sourceId,
          series_title: p.work.title ?? '',
          chapter_label: p.chapter.name ?? '',
          cover_url: p.work.thumbnailUrl ?? null,
          work_json: JSON.stringify(p.work),
          chapter_json: JSON.stringify(p.chapter),
          pages_json: JSON.stringify(p.pages ?? []),
          message: p.message ?? null,
          hidden_json: JSON.stringify(p.hiddenFrom ?? []),
          audience: 'MAJLIS',
          created_at: op.at ?? now(),
          _pending: true,
        },
      },
    ];
  },
  'recommendation.send': (op, get, userId) => {
    const p = op.payload ?? {};
    if (!p.seriesRef) return [];
    return [
      {
        table: 'recommendations',
        key: op.opId,
        row: {
          id: op.opId,
          from_id: userId,
          to_id: p.toId ?? null,
          series_ref: p.seriesRef,
          series_title: p.seriesTitle ?? null,
          cover_url: p.coverUrl ?? null,
          message: p.message ?? null,
          chapter_label: p.chapterLabel ?? null,
          chapter_number: p.chapterNumber ?? null,
          hidden_json: JSON.stringify(p.hiddenFrom ?? []),
          audience: 'MAJLIS',
          state: 'SENT',
          created_at: op.at ?? now(),
          _pending: true,
        },
      },
    ];
  },
  // الإعدادات (منها الخصوصية): تظهر في جهازك فورًا، والخادم يدمجها حقلًا حقلًا
  'settings.patch': (op, get, userId) => {
    const prev = get('settings', userId);
    let data = {};
    try {
      data = JSON.parse(prev?.data ?? '{}') ?? {};
    } catch {
      data = {};
    }
    return [{ table: 'settings', key: userId, row: { ...(prev ?? {}), user_id: userId, data: JSON.stringify({ ...data, ...(op.payload?.fields ?? {}) }) } }];
  },
  'profile.patch': (op, get, userId) => {
    const fields = op.payload?.fields ?? {};
    const column = { displayName: 'display_name', bio: 'bio', avatarKey: 'avatar_key', bannerKey: 'banner_key', accent: 'accent', backgroundColor: 'background_color', backgroundGradient: 'background_gradient', backgroundAngle: 'background_angle', cardColor: 'card_color' };
    const prev = get('profiles', userId) ?? { user_id: userId };
    const row = { ...prev };
    for (const [k, v] of Object.entries(fields)) if (column[k]) row[column[k]] = v;
    return [{ table: 'profiles', key: userId, row }];
  },
};

/**
 * الطبقة كلها من الطابور بترتيبه: عمليتان على نفس الصف، الأخيرة تفوز.
 * @returns {Record<string, Record<string, object>>}
 */
export function projectQueue(queue, mirror, userId) {
  const overlay = {};
  if (!userId) return overlay;
  const get = (table, key) => (key == null ? null : overlay[table]?.[key] ?? mirror[table]?.[key] ?? null);
  const table = (name) => ({ ...(mirror?.[name] ?? {}), ...(overlay[name] ?? {}) });
  for (const op of queue) {
    const project = PROJECTIONS[op?.kind];
    if (!project) continue;
    let changes = [];
    try {
      changes = project(op, get, userId, table) ?? [];
    } catch {
      changes = [];
    }
    for (const { table, key, row } of changes) {
      if (key == null || !row) continue;
      (overlay[table] ??= {})[key] = row;
    }
  }
  return overlay;
}
