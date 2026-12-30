/** رسائل خادم اليوم كما هي في جداوله: ترتيبها وتجميعها ومن قرأها. الشاشات تقرؤها عبر store.js وحده. */
import { dayLabel, parse } from '../social-kit.js';

/** الستة السريعة. الخادم يقبل أي رمز واحد (`isMajlisReaction`)، والبقية من emoji.js. */
export const REACTIONS = ['❤️', '🔥', '😂', '😮', '😢', '👏'];
const GROUP_GAP_MS = 5 * 60_000;
const MAX_ITEMS = 400;

/**
 * الخط الزمني: رسائل وترشيحات وفريمات، بلا ما أخفيته لديك وبلا المحذوف من
 * الترشيحات والفريمات. الرسالة المحذوفة تبقى مكانها بسطر «حُذفت».
 */
export function timeline(sync, me) {
  const hidden = new Set(sync.rows('majlis_hidden', (h) => h.user_id === me).map((h) => h.target));
  const items = [
    ...sync.rows('majlis_messages', (m) => !hidden.has(`msg:${m.id}`)).map((m) => ({ key: `msg:${m.id}`, type: 'msg', at: m.created_at, from: m.sender_id, row: m })),
    ...sync.rows('recommendations', (r) => !r.removed && !hidden.has(`rec:${r.id}`)).map((r) => ({ key: `rec:${r.id}`, type: 'rec', at: r.created_at, from: r.from_id, row: r })),
    ...sync.rows('frames', (f) => !f.removed && !hidden.has(`frame:${f.id}`)).map((f) => ({ key: `frame:${f.id}`, type: 'frame', at: f.created_at, from: f.from_id, row: f })),
    // دعوة Together: الخادم لا يرسلها إلا للمضيف ومن دُعي
    ...sync.rows('together_invites', () => true).map((t) => ({ key: `together:${t.code}`, type: 'together', at: t.created_at, from: t.host_id, row: t })),
  ];
  items.sort((a, b) => (a.at ?? 0) - (b.at ?? 0) || String(a.key).localeCompare(String(b.key)));
  const out = items.slice(-MAX_ITEMS);
  // التجميع: نفس المرسل خلال خمس دقائق في نفس اليوم = مجموعة واحدة
  for (let i = 0; i < out.length; i++) {
    const prev = out[i - 1];
    const next = out[i + 1];
    const same = (a, b) => a && b && a.from === b.from && Math.abs((b.at ?? 0) - (a.at ?? 0)) < GROUP_GAP_MS && dayLabel(a.at) === dayLabel(b.at);
    out[i].first = !same(prev, out[i]);
    out[i].last = !same(out[i], next);
  }
  return out;
}

/** The old room watermark proves a read, but cannot supply its exact time. */
function receiptState(sync) {
  return {
    receipts: new Map(sync.rows('majlis_message_receipts').map((r) => [`${r.message_id}/${r.user_id}`, r])),
    social: new Map(sync.rows('majlis_receipts').map((r) => [`${r.target_kind}/${r.target_id}/${r.user_id}`, r])),
    watermarks: new Map(sync.rows('majlis_reads').map((r) => [r.user_id, r.read_at])),
  };
}

export function messageReaders(sync, message, members, state = receiptState(sync)) {
  return members.filter((id) => id !== message.sender_id).map((id) => {
    const receipt = state.receipts.get(`${message.id}/${id}`);
    const watermark = state.watermarks.get(id) ?? 0;
    return { id, seen: Boolean(receipt?.seen_at || watermark >= message.created_at), seenAt: receipt?.seen_at ?? null };
  });
}

/** الترشيح والفريم لهما إيصالات سابقة؛ لا نعرض من أُخفي عنه أو لم يُرسل له. */
export function itemReaders(sync, item, members, state = receiptState(sync)) {
  if (item.type === 'msg') return messageReaders(sync, item.row, members, state);
  if (item.type === 'together') return [];
  const row = item.row;
  const hiddenIds = parse(row.hidden_json, []);
  const hidden = new Set(Array.isArray(hiddenIds) ? hiddenIds : []);
  const directed = row.to_id && !row.broadcast && row.to_id !== row.from_id;
  const audience = directed ? members.filter((id) => id === row.to_id) : members.filter((id) => id !== row.from_id && !hidden.has(id));
  return audience.map((id) => {
    const receipt = state.social.get(`${item.type}/${row.id}/${id}`);
    return { id, seen: Boolean(receipt?.seen_at), seenAt: receipt?.seen_at ?? null };
  });
}

/** القائمة العائمة تبقى داخل مساحة المجلس حتى عند أطراف الشاشة. */
export function actionPosition(anchor, viewport, menu) {
  const left = Math.max(12, Math.min(viewport.width - menu.width - 12, anchor.left + anchor.width / 2 - menu.width / 2));
  const above = anchor.top - menu.height - 10;
  const top = above >= 12 ? above : Math.max(12, Math.min(viewport.height - menu.height - 12, anchor.top + anchor.height + 10));
  return { left, top };
}
