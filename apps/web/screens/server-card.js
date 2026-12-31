/**
 * بطاقة الخادم: الشكل الثاني لاختيار الخادم، يجرّبه المالك في Debug وحدها (accounts.js: SERVERS_LOOK_KEY).
 *
 * صورته كاملة بلا قص تذوب في البطاقة، وفوقها حالتك فيه بكلمة، وأسفلها اسمه ومالكه ومن فيه. بلا صورة: غلافه من أعمال على
 * جهازك، يختارها اسمه فلا تتبدل، وحرفه كاملًا فوقها.
 * الفعل ليس فيها: زر أبيض واحد تحتها في كل حال.
 */
import { getSavedServer, updateServerSnapshot } from '../lib/residency.js';
import { requestNumber } from '../lib/request-number.js';
import { savedWall } from '../lib/entry-art.js';
import { countLabel } from '../v35/plural.js';
import { el, faceNode, initialOf } from './entry-ui.js';

/** ما حدث لطلب لم يُقبل، على البطاقة. ومن رُفض طلبه لم يكن عضوًا قط، فلا يُقال له «انتهت عضويتك». */
const OUTCOME = { REJECTED: 'لم يُقبل طلبك', EXPIRED: 'انتهت مهلة طلبك', CANCELLED: 'ألغيت طلبك' };

export const isAway = (srv) => srv.membershipStatus === 'ACTIVE' && Boolean(srv.stale || srv.online === false);

/** حالتك في الخادم: كلمة واحدة لكل حالة في كل الشاشات. */
export function serverState(srv, activeServerId = null) {
  if (srv.membershipStatus === 'PENDING') return { tone: 'wait', label: 'بانتظار الموافقة' };
  if (srv.membershipStatus === 'ENDED') return { tone: 'ended', label: OUTCOME[srv.requestOutcome] ?? 'انتهت عضويتك' };
  if (srv.migratedToUrl) return { tone: 'away', label: 'انتقل إلى عنوان جديد' };
  if (isAway(srv)) return { tone: 'away', label: 'غير متاح الآن' };
  return { tone: 'live', label: srv.id && srv.id === activeServerId ? 'أنت فيه الآن' : 'متاح' };
}

/** أربعة أغلفة ثابتة لكل خادم، من جدار الدخول المحفوظ على الجهاز. بلا جدار محفوظ: سطح هادئ وحده. */
function mosaicOf(seed) {
  const box = el('span', 'scard__mosaic');
  const wall = savedWall();
  if (!wall) return box;
  const pools = Object.values(wall);
  const n = [...String(seed)].reduce((sum, c) => (sum * 31 + c.codePointAt(0)) >>> 0, 7);
  for (let i = 0; i < 4; i += 1) {
    const pool = pools[i % pools.length];
    const img = el('img');
    img.alt = '';
    img.decoding = 'async';
    img.draggable = false;
    img.src = pool[(n + i * 5) % pool.length];
    img.addEventListener('error', () => img.remove(), { once: true });
    box.append(img);
  }
  return box;
}

/** مالك الخادم مما زامنه الجهاز أصلًا، يُحفظ مع الخادم فتقوله بطاقته بلا طلب جديد. */
export function rememberServerOwner(sync) {
  if (!sync?.signedIn || sync.localMode || !sync.serverId || typeof sync.rows !== 'function') return;
  const owner = sync.rows('accounts', (row) => row.badge === 'owner')[0];
  if (!owner) return;
  const name = sync.rows('profiles', (row) => row.user_id === owner.user_id)[0]?.display_name || owner.username || '';
  const mine = owner.user_id === sync.user?.userId;
  const saved = getSavedServer(sync.serverId);
  if (!saved) return;
  const known = saved.owner;
  if (known?.name === name && known?.mine === mine) return;
  updateServerSnapshot(sync.serverId, { owner: { name, mine }, lastSnapshotAt: saved.lastSnapshotAt ?? 0 });
}

/**
 * @param {object} srv خادم محفوظ، أو ما ردّه الفحص قبل الانضمام.
 * @param {{ state?: { tone: string, label: string }|null }} [o]
 */
export function serverCard(srv, { state = null } = {}) {
  const node = el('div', `scard${state ? ` is-${state.tone}` : ''}`);
  const art = el('span', 'scard__art');
  const name = el('strong', 'scard__name', srv.name || '');
  name.dir = 'auto';
  const letter = () => {
    node.classList.add('scard--bare');
    const old = art.querySelector('.scard__mosaic');
    art.replaceChildren(old ?? mosaicOf(srv.id || srv.name || ''), el('b', 'scard__letter', initialOf(name.textContent)));
  };
  const setArt = (src) => {
    if (!src) return letter();
    const img = el('img');
    img.alt = '';
    img.decoding = 'async';
    img.draggable = false;
    img.addEventListener('error', letter, { once: true });
    img.src = src;
    node.classList.remove('scard--bare');
    art.replaceChildren(img);
  };
  setArt(srv.avatarKey);
  node.append(art);

  const body = el('span', 'scard__body');
  if (state?.label) {
    const pill = el('span', 'scard__state');
    pill.append(el('i'), el('span', null, state.label));
    node.append(pill);
  }
  body.append(name);

  const people = Array.isArray(srv.membersPreview) ? srv.membersPreview : [];
  const total = Number(srv.memberCount || people.length) || 0;
  const words = [srv.owner?.mine ? 'خادمك' : srv.owner?.name ? `مالكه ${srv.owner.name}` : '', total && srv.membershipStatus !== 'PENDING' && srv.membershipStatus !== 'ENDED' ? countLabel(total, 'member') : ''].filter(Boolean);
  const number = srv.membershipStatus === 'PENDING' ? requestNumber(srv.requestId) : null;
  if (number) {
    // سطر وحده تحت الاسم: الرقم نفسه في «طلبات الانضمام» عند المالك
    const bar = el('span', 'scard__number gate__wait-number');
    bar.append(el('small', null, 'رقم طلبك'), el('b', null, number));
    node.append(body, bar);
  } else if (words.length) {
    const meta = el('span', 'scard__meta');
    if (people.length && words.length > (srv.owner ? 1 : 0)) {
      const stack = el('span', 'scard__faces');
      for (const m of people.slice(0, 3)) stack.append(faceNode({ avatarKey: m.avatarKey, name: m.displayName }));
      meta.append(stack);
    }
    const text = el('span', 'scard__words');
    text.dir = 'auto';
    text.textContent = words.join(' · ');
    meta.append(text);
    body.append(meta);
  }
  if (!number) node.append(body);

  return Object.assign(node, {
    /** بطاقة حلّت محل أخرى للخادم نفسه: الصورة المرسومة تنتقل إليها ولا تُفك من جديد. */
    keepArt(old) { const kept = old?.querySelector?.('.scard__art'); const src = kept?.querySelector('img')?.src; if (src && src === art.querySelector('img')?.src && kept.textContent === art.textContent) art.replaceWith(kept); },
  });
}

/** مكان لخادم لم يأتِ بعد: البطاقة نفسها فارغة. */
export function emptyServerCard(icon, title, note) {
  const node = el('div', 'scard scard--ghost');
  const mark = el('span', 'scard__mark');
  mark.innerHTML = icon;
  const body = el('span', 'scard__body');
  body.append(el('strong', 'scard__name', title));
  if (note) { const meta = el('span', 'scard__meta'); meta.append(el('span', 'scard__words', note)); body.append(meta); }
  node.append(mark, body);
  return node;
}
