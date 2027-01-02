// Extracted from shell.js (mountV35) by tools/agent/module-split.mjs factory.
// Closure inputs: stable = destructured once; live = read through ctx getters so reassignments stay visible.
import { describeNotification, notificationData, recommendationWords } from '../../lib/notifications.js';
import { frameIdFromLink } from '../../lib/frame.js';
import { countLabel } from '../plural.js';
import { openReceivedReport } from '../problem-report.js';

export function createNotifications(ctx) {
  const { deps, openWork, sync, workFromRef } = ctx;
  // live: closeSheet, currentPage, el, openSheet, room, state, toast, together

  // ───────────────────────── الإشعارات ─────────────────────────
  // سطرٌ واحد لكل إشعار: وجه المرسل، «مشعل أرسل لك فريم»، ومتى. والغلاف في
  // الطرف الآخر يقول عن أي عمل بلا كلام زائد.

  const nameOf = (userId) =>
    sync.rows('profiles', (p) => p.user_id === userId)[0]?.display_name ||
    sync.rows('accounts', (a) => a.user_id === userId)[0]?.username ||
    'صديق';

  const personOf = (userId) => ({
    userId,
    displayName: nameOf(userId),
    avatarKey: sync.rows('profiles', (p) => p.user_id === userId)[0]?.avatar_key ?? null,
  });

  const KIND_ICON = { MESSAGE: 'send', NEW_UNIT: 'book', FRAME: 'camera', RECOMMENDATION: 'spark', COMMENT_REPLY: 'edit', REACTION: 'heart', FRIEND_ACTIVITY: 'activity', SYSTEM: 'info', TOGETHER: 'users' };

  /** رابط رسالة: `vantara://chat/<محادثة>` ومعه `/<رسالة>` أحيانًا (الخادم لا يذكرها في الخاص: كان الرابط بلاها يفتح المجلس)، وقديم المجلس `vantara://majlis/<نوع>/<معرّف>`. */
  function openChat(link) {
    const chat = /^vantara:\/\/chat\/([^/?#]+)(?:\/([^?#]+))?/.exec(String(link ?? ''));
    const old = /^vantara:\/\/majlis\/(msg|rec|frame)\/(.+)$/.exec(String(link ?? ''));
    if (chat) ctx.room.openAtMessage(chat[2] ? decodeURIComponent(chat[2]) : null, decodeURIComponent(chat[1]));
    else ctx.room.openAtMessage(old ? `${old[1]}:${old[2]}` : null);
  }

  /** «أرسل لك فريمًا من» ثم العمل بخطه. في المجلس «رشّح للمجلس». */
  function words(group, title, label) {
    const said = recommendationWords({ t: 'x', l: label }).replace(/x$/, '').trim();
    return { text: group ? said.replace('لك', 'للمجلس') : said, title };
  }

  function notificationCopy(row) {
    const frameId = frameIdFromLink(row.link);
    const frame = frameId ? sync.rows('frames', (f) => f.id === frameId)[0] : null;
    const work = row.series_ref ? sync.rows('works', (x) => x.series_ref === row.series_ref)[0] : null;
    switch (row.kind) {
      case 'MESSAGE': {
        const told = describeNotification(row, nameOf(row.actor_id));
        const n = Number(notificationData(row)?.n) || 1;
        // الخاص: الخادم لا يعرف ما كُتب، وجملته تقول ذلك كاملة
        const secret = String(row.link ?? '').startsWith('vantara://chat/');
        return { text: n > 1 ? (secret ? `أرسل لك ${countLabel(n, 'message')}` : `أرسل ${countLabel(n, 'message')}: ${told.body}`) : secret ? told.body : `كتب: ${told.body}`, cover: null, open: () => openChat(row.link) };
      }
      case 'NEW_UNIT': {
        const told = describeNotification(row);
        return {
          system: true,
          face: told.image,
          text: `${told.body} من`,
          title: told.title,
          cover: null,
          open: () => row.series_ref && void openWork(workFromRef(row.series_ref, told.title, told.image)),
        };
      }
      case 'FRAME':
        return {
          text: frame?.broadcast ? 'شارك فريمًا مع الجميع' : 'أرسل لك فريم',
          cover: frame?.cover_url ?? null,
          open: () => void deps.go({ name: 'frame', id: frameId }),
        };
      case 'RECOMMENDATION': {
        const id = String(row.id).split(':')[0];
        const rec = sync.rows('recommendations', (r) => r.id === id)[0];
        // لشخص أو لمجموعة: كلمتان لا واحدة. ويفتح الترشيح في محادثته، والعمل من بطاقته
        const group = rec ? !rec.to_id : false;
        return {
          group,
          ...words(group, work?.title ?? rec?.series_title ?? row.body ?? null, rec?.chapter_label),
          cover: work?.cover_url ?? rec?.cover_url ?? null,
          open: () => { if (rec) ctx.room.openAtMessage(`rec:${id}`); else if (row.series_ref) void openWork(workFromRef(row.series_ref, work?.title ?? row.body, work?.cover_url)); },
        };
      }
      case 'REACTION':
        if (String(row.link ?? '').startsWith('vantara://majlis/')) {
          const kind = row.link.split('/')[3];
          const noun = { frame: 'فريمك', rec: 'ترشيحك', activity: 'نشاطك' }[kind] ?? 'رسالتك';
          return { text: `تفاعل ${row.body ?? ''} مع ${noun}`, cover: null, open: () => openChat(row.link) };
        }
        return { text: 'تفاعل مع تعليقك', cover: work?.cover_url ?? null };
      case 'COMMENT_REPLY':
        return { text: 'ردّ على تعليقك', cover: work?.cover_url ?? null };
      case 'TOGETHER': {
        const code = /#together=([A-Z0-9]{6})/.exec(row.link ?? '')?.[1] ?? null;
        const invite = code ? sync.rows('together_invites', (x) => x.code === code)[0] : null;
        // الدعوة قد تصل قبل صفها بالمزامنة: نوعها من مرجع العمل (الأنمي والسينما لهما بادئة)
        const reading = invite ? invite.kind === 'manga' : !/^(anime|cinema):/.test(row.series_ref ?? '');
        return {
          room: code,
          text: `فتح غرفة ${reading ? 'قراءة' : 'مشاهدة'} ويدعوك`,
          title: String(row.body ?? '').split(' — ')[0] || null,
          place: String(row.body ?? '').split(' — ').slice(1).join(' — ') || null,
          cover: work?.cover_url ?? null,
          open: () => code && ctx.together.joinByCode(code, invite),
        };
      }
      case 'FRIEND_ACTIVITY':
        return { text: row.body || 'عنده جديد', cover: work?.cover_url ?? null };
      case 'SYSTEM': {
        if (!notificationData(row)?.r) return { text: row.body || 'تنبيه', cover: null, system: true };
        const text = String(row.body ?? '');
        return {
          text: `أبلغ عن مشكلة: ${text.length > 140 ? `${text.slice(0, 140)}…` : text}`,
          cover: null,
          open: () => openReceivedReport({ row, from: nameOf(row.actor_id), openSheet: ctx.openSheet, closeSheet: ctx.closeSheet, el: ctx.el, toast: ctx.toast }),
        };
      }
      default:
        return { text: row.body || 'تنبيه', cover: null, system: true };
    }
  }

  // ‹2› stateful statements in between stay in shell.js
  const notificationsVisible = () => ctx.currentPage() === 'notifications' || (ctx.currentPage() === 'majlis' && ctx.state.socialTab === 'notifications');

  return { KIND_ICON, nameOf, notificationCopy, notificationsVisible, personOf };
}
