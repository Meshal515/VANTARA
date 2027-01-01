/**
 * الإشعارات: من، وماذا، ومتى، وغلاف العمل في الطرف. غير المقروء نقطة بيضاء لا مستطيل. وكل فعل بكلمته وأيقونته:
 * ترشيح لك، وترشيح للمجموعة، وغرفة مفتوحة الآن (وحدها لها زر «ادخل»، ما دامت حية).
 */
import { dayLabel, el } from '../social-kit.js';
import { ACTION_ICON, agoWords, button, everyone, shortTitle } from './bits.js';
import { pendingUpdate, sawUpdate, updateMark } from '../../lib/update-mark.js';

export function createNotices({ ctx, kit, bits }) {
  const { sync } = ctx;
  let fresh = new Set();
  let timer = 0;
  const cache = new Map();
  const rows = () => sync.rows('notifications', (r) => r.user_id === kit.me()).sort((a, b) => (b.created_at ?? 0) - (a.created_at ?? 0));

  function row(r) {
    const copy = ctx.describeNotice(r);
    const isNew = fresh.has(r.id);
    const b = button(`nt${isNew ? ' is-new' : ''}`, '', '', () => { if (!r.read) sync.enqueue('notification.read', { id: r.id }); copy.open?.(); });
    const face = el('span', 'nt-face');
    if (copy.face) { const img = new Image(); img.alt = ''; img.src = copy.face; img.onerror = () => img.replaceWith(everyone(52)); face.append(img); }
    else face.append(copy.system ? everyone(52) : bits.face(r.actor_id, 52));
    const kind = el('span', 'nt-kind');
    kind.innerHTML = r.kind === 'TOGETHER' ? ACTION_ICON.room : r.kind === 'RECOMMENDATION' ? (copy.group ? ACTION_ICON.group : ACTION_ICON.person) : r.kind === 'MESSAGE' ? ACTION_ICON.message : bits.icon(ctx.noticeIcon(r.kind), { size: 14 });
    face.append(kind);
    const text = el('span', 'nt-copy');
    const line = el('span', 'nt-line');
    if (!copy.system) line.append(el('bdi', 'fd-name', kit.nameOf(r.actor_id)), document.createTextNode(' '));
    line.append(document.createTextNode(copy.text));
    text.append(line);
    if (copy.title) text.append(el('bdi', 'nt-title', shortTitle(copy.title)));
    if (copy.place) text.append(el('span', 'nt-line', copy.place));
    text.append(el('time', null, agoWords(r.created_at ?? Date.now())));
    b.append(face, text);
    if (copy.cover) { const c = el('span', 'nt-cover'); const img = new Image(); img.alt = ''; img.src = copy.cover; img.onerror = () => c.remove(); c.append(img); b.append(c); }
    if (copy.room) {
      const box = el('div', 'nt-room');
      const join = button('ms-join', '', `ادخل غرفة ${kit.nameOf(r.actor_id)}`, () => copy.open?.());
      join.textContent = 'ادخل';
      join.hidden = true;
      box.append(b, join);
      void ctx.roomStatus(copy.room).then((info) => { join.hidden = !info; text.querySelector('time').textContent = info ? 'مباشر الآن' : `انتهت · ${agoWords(r.created_at)}`; box.classList.toggle('is-live', Boolean(info)); }).catch(() => {});
      return box;
    }
    return b;
  }

  /** «يوجد تحديث جديد» أول القائمة، وعلامته «!» كما في الإعدادات. تبقى حتى يُثبَّت: ليست إشعارًا من أحد. */
  function updateRow(version) {
    const b = button('nt nt--update is-new', '', '', () => ctx.openUpdate?.());
    const face = el('span', 'nt-face'), text = el('span', 'nt-copy');
    face.append(updateMark());
    text.append(el('span', 'nt-line', 'يوجد تحديث جديد'), el('bdi', 'nt-title', `فانتارا ${version}`));
    b.append(face, text);
    return b;
  }

  function render(host) {
    const all = rows(), update = ctx.openUpdate ? pendingUpdate() : null;
    // جديد هذه الزيارة يبقى مميزًا حتى تغادر، ولو صار مقروءًا في الخادم
    for (const r of all) if (!r.read) fresh.add(r.id);
    const nodes = update ? [updateRow(update)] : [];
    let day = null;
    const alive = new Set();
    for (const r of all) {
      const d = dayLabel(r.created_at ?? 0);
      if (d !== day) { day = d; nodes.push(el('h3', 'fd-day', d)); }
      const sig = JSON.stringify([r.body, r.meta, fresh.has(r.id), kit.nameOf(r.actor_id), r.created_at]);
      const old = cache.get(r.id);
      const n = old?.sig === sig ? old.node : row(r);
      if (old?.node !== n) cache.set(r.id, { sig, node: n });
      alive.add(r.id);
      nodes.push(n);
    }
    for (const k of cache.keys()) if (!alive.has(k)) cache.delete(k);
    if (!all.length && !update) { const e = el('div', 'ms-empty'); e.append(el('b', null, 'لا إشعارات'), el('p', null, 'ترشيح من صديق، أو غرفة تُفتح، أو رد عليك: يصلك هنا.')); nodes.push(e); }
    host.classList.add('nt-list');
    host.replaceChildren(...nodes);
    // رأيتها = قرأتها، بعد لحظة تكفي لتعرف الجديد منها
    clearTimeout(timer);
    timer = setTimeout(() => { if (ctx.noticesVisible()) sawUpdate(); if (ctx.noticesVisible()) for (const r of all) if (!r.read) sync.enqueue('notification.read', { id: r.id }); }, 900);
    return all.some((r) => !r.read);
  }
  return { render, leave() { fresh = new Set(); cache.clear(); } };
}
