/**
 * أربعة أفعال لا تختلط (قرار المالك، 30 ديسمبر 2026):
 *
 *   ترشيح لشخص     يصل محادثته الخاصة وحدها. وجوه مستديرة، وأكثر من واحد = رسالة مستقلة لكل واحد.
 *   ترشيح لمجموعة  رسالة واحدة يراها كل أعضائها، والزر يقول كم هم.
 *   غرفة معًا      جلسة حية الآن لعمل واحد، تنتهي حين يخرج من فيها. لا رسالة باقية ولا مجموعة.
 *   مجموعة جديدة   محادثة دائمة يدخلها أي عضو في الخادم.
 *
 * لكل فعل كلمته وأيقونته (ACTION_ICON) وشكل وجهته، ومن أي باب دخلت (صفحة العمل، المحادثة، «جديد») تصل الورقة نفسها.
 */
import { countLabel } from '../plural.js';
import { DUR, EASE, press, run } from '../motion-system.js';
import { el } from '../social-kit.js';
import { ACTION_ICON, button, li, shortTitle, toPeople } from './bits.js';
import { sectionOf, summary } from './store.js';
import { starPicker } from '../moment/stars.js';

const readingOf = (ref) => sectionOf(ref) === 'manga';
/** «نواف»، «نواف وريم»، «3 أشخاص». */
export const names = (list) => (list.length > 2 ? toPeople(list.length) : list.join(' و'));

/** وسائط الغرفة من عمل ومكان: نفس شكل ما تبنيه صفحات العمل (anime.js وcinema.js والقارئ). */
export function roomMedia(work) {
  const kind = sectionOf(work.ref);
  const n = Number.isFinite(work.at?.number) ? work.at.number : 1;
  const [base, id, inRef] = String(work.ref).split(':');
  const season = kind === 'cinema' ? Number(inRef) || work.at?.playAt?.season || null : null;
  const ref = kind === 'cinema' ? `${base}:${id}${season ? `:${season}` : ''}` : work.ref;
  const film = kind === 'cinema' && !season;
  const unit = kind === 'manga' ? `الفصل ${n}` : film ? '' : season ? `الموسم ${season} · الحلقة ${n}` : `الحلقة ${n}`;
  return {
    kind, key: `${kind === 'manga' ? `manga:${work.ref}` : ref}#${film ? 1 : n}`, label: [work.title, unit].filter(Boolean).join(' — '), seriesRef: ref, title: work.title,
    cover: work.cover ?? null, banner: work.wide ?? null, unit,
    ...(kind === 'manga' ? { chapter: n } : { episode: film ? 1 : n }), ...(season ? { season, format: 'series' } : film ? { format: 'movie' } : {}),
  };
}

export function createSend({ ctx, store, kit, bits, openConversation }) {
  const heading = (body, title, line, icon) => {
    body.classList.add('ms-sheet');
    const head = el('header', 'ms-head');
    if (icon) { const i = el('span', 'ms-head-icon'); i.innerHTML = icon; head.append(i); }
    const copy = el('div', 'ms-head-copy');
    copy.append(el('h3', null, title));
    if (line) copy.append(el('p', null, line));
    head.append(copy);
    body.append(head);
    return copy;
  };
  const enter = (box) => [...box.children].slice(0, 8).forEach((n, i) => run(n, [{ opacity: 0, transform: 'translate3d(0, 8px, 0)' }, { opacity: 1, transform: 'none' }], { duration: DUR.enter, easing: EASE.enter, delay: i * 30, fill: 'backwards' }));
  function searchField(placeholder, onInput) {
    const wrap = el('label', 'ms-search');
    wrap.innerHTML = bits.icon('search', { size: 19 });
    const input = el('input');
    input.type = 'search';
    input.placeholder = placeholder;
    input.setAttribute('aria-label', placeholder);
    input.oninput = () => onInput(input.value.trim().toLowerCase());
    wrap.append(input);
    return wrap;
  }
  function person(id, line) {
    const row = button('ms-person');
    const copy = el('span', 'ms-person-copy');
    copy.append(el('bdi', 'ms-person-name', kit.nameOf(id)), line ? el('span', 'ms-person-line', line) : bits.stateNode(id, 'ms-person-line'));
    row.append(bits.face(id, 48, { dot: true }), copy);
    return row;
  }
  function group(c) {
    const row = button('ms-person');
    const copy = el('span', 'ms-person-copy');
    copy.append(el('bdi', 'ms-person-name', bits.convName(c)), el('span', 'ms-person-line', countLabel(c.memberIds.length, 'member')));
    row.append(bits.convFace(c, 48), copy);
    return row;
  }
  /** صف يُختار ويُلغى. المربع للأشخاص (أكثر من واحد)، والدائرة للمجموعة (واحدة). */
  function selectable(row, on, onToggle, single = false) {
    const mark = el('span', `ms-check${single ? ' ms-check--one' : ''}`);
    mark.innerHTML = bits.icon('check', { size: 17 });
    row.append(mark);
    row._paint = () => { row.classList.toggle('is-on', on()); row.setAttribute('aria-pressed', String(on())); };
    row.onclick = () => { onToggle(); for (const r of row.parentElement?.children ?? [row]) r._paint?.(); if (on()) press(mark); };
    row._paint();
    return row;
  }
  /** ما يُرسل: الغلاف والاسم والمكان. */
  function carried(work, text = '', photo = null) {
    const box = el('div', 'ms-carried');
    if (work) box.append(bits.cover(work, 'ms-carried-cover'));
    else if (photo) { const pic = el('span', 'ms-carried-cover is-photo'); const img = new Image(); img.alt = ''; img.src = bits.mediaUrl(photo.key); pic.append(img); box.append(pic); }
    const copy = el('span', 'ms-person-copy');
    copy.append(el('bdi', 'ms-carried-text', work ? work.title : text));
    const sub = work ? [work.at?.label, text].filter(Boolean).join(' · ') : '';
    if (sub) copy.append(el('span', 'ms-person-line', sub));
    box.append(copy);
    return box;
  }
  function footer(placeholder) {
    const foot = el('div', 'ms-send');
    const note = el('p', 'ms-send-note');
    note.hidden = true;
    const input = el('input', 'ms-send-field');
    input.placeholder = placeholder;
    input.maxLength = 500;
    input.setAttribute('aria-label', placeholder);
    const go = button('ms-primary');
    const row = el('div', 'ms-send-row');
    row.append(input, go);
    foot.append(note, row);
    return { foot, note, input, go };
  }
  const primary = (go, icon, text) => { go.innerHTML = icon; go.append(el('span', null, text)); };
  const groups = () => store.conversations().filter((c) => c.kind !== 'direct');
  const others = (c) => c.memberIds.filter((u) => u !== kit.me());

  // ───────────────────────── الترشيح ─────────────────────────

  /** من صفحة العمل أو القارئ أو المشغّل: العمل معروف، والوجهة تُختار. */
  function recommend(work, { surface = ctx } = {}) {
    surface.openSheet((body) => {
      heading(body, 'رشّح', '');
      const withPlace = { on: Boolean(work.at?.label) };
      const carry = el('div');
      const paintCarry = () => {
        carry.replaceChildren(carried(withPlace.on ? work : { ...work, at: null }));
        if (!work.at?.label) return;
        const t = button('ms-place', bits.icon('check', { size: 15 }), '', () => { withPlace.on = !withPlace.on; paintCarry(); });
        t.setAttribute('aria-pressed', String(withPlace.on));
        t.append(el('span', null, `يفتحه من ${work.at.label}`));
        carry.append(t);
      };
      paintCarry();
      const tabs = el('div', 'ms-kinds');
      tabs.setAttribute('role', 'tablist');
      tabs.dataset.tabMotion = 'self';
      const rule = el('p', 'ms-rule');
      const box = el('div', 'ms-people');
      const f = footer('أضف كلمة');
      const rate = starPicker({ label: 'تقييمك' });
      let kind = 'person';
      const people = new Set();
      let to = null;
      const count = () => (kind === 'person' ? people.size : to ? 1 : 0);
      const paintGo = () => {
        f.go.disabled = !count();
        const c = groups().find((x) => x.id === to);
        if (kind === 'person') primary(f.go, ACTION_ICON.person, people.size ? `رشّح ${li(names([...people].map(kit.nameOf)))}` : 'اختر شخصًا');
        else primary(f.go, ACTION_ICON.group, c ? `رشّح ${li(toPeople(others(c).length))}` : 'اختر مجموعة');
      };
      const paint = () => {
        for (const b of tabs.children) { const on = b.dataset.kind === kind; b.classList.toggle('is-on', on); b.setAttribute('aria-selected', String(on)); }
        rule.textContent = kind === 'person' ? onlyTwo() : 'رسالة واحدة يراها كل من في المجموعة.';
        const list = kind === 'person'
          ? kit.friendIds().sort((a, b) => kit.nameOf(a).localeCompare(kit.nameOf(b), 'ar')).map((u) => selectable(person(u), () => people.has(u), () => { if (!people.delete(u)) people.add(u); paintGo(); }))
          : groups().map((c) => selectable(group(c), () => to === c.id, () => { to = to === c.id ? null : c.id; paintGo(); }, true));
        box.replaceChildren(...list);
        if (!list.length) box.append(el('p', 'ms-none', 'أصدقاؤك يظهرون هنا أول ما يدخلون خادمك.'));
        paintGo();
      };
      for (const [k, label, icon] of [['person', 'لشخص', ACTION_ICON.person], ['group', 'لمجموعة', ACTION_ICON.group]]) {
        const b = button('ms-kind', icon, '', () => { if (kind === k) return; kind = k; paint(); enter(box); });
        b.setAttribute('role', 'tab');
        b.dataset.kind = k;
        b.append(el('span', null, label));
        tabs.append(b);
      }
      f.go.onclick = () => {
        const what = withPlace.on ? work : { ...work, at: null };
        const note = f.input.value.trim();
        const label = kind === 'person' ? names([...people].map(kit.nameOf)) : bits.convName(groups().find((c) => c.id === to));
        store.recommend(kind === 'person' ? { userIds: [...people] } : { conv: to }, { work: what, body: note, stars: rate.value() });
        surface.closeSheet();
        surface.toast(kind === 'person' ? `رشّحته ${li(label)}. تجده في ${people.size > 1 ? 'محادثاتكم' : 'محادثتكما'}` : `رشّحته في ${label}`);
      };
      body.append(carry, rate.node, tabs, rule, box, f.foot);
      paint();
      enter(box);
    }, surface === ctx ? {} : undefined);
  }

  /** من داخل محادثة: الوجهة معروفة، والعمل يُختار ثم يُرسل بزر. لمسة خاطئة لا ترسل شيئًا. */
  /** ما يصح قوله عن الترشيح لشخص: «لا يراه غيركما» وعد يفي به خادم المحادثات الخاصة وحده. */
  function onlyTwo() { return store.can.direct ? 'يصل محادثتكما وحدها. لا يراه غيركما.' : 'يصله هو، ولا يظهر لبقية الأعضاء الآن.'; }

  function pickWork(convId, { note = '', done = null, room = false, user = null } = {}) {
    // خادم بلا محادثات خاصة: الوجهة شخص من ملفه، والورقة نفسها
    const c = user ? { id: null, kind: 'direct', with: user, memberIds: [kit.me(), user] } : store.conversations().find((x) => x.id === convId) ?? null;
    const direct = c?.kind === 'direct';
    ctx.openSheet((body) => {
      if (room) heading(body, 'غرفة معًا', c ? `تبدأ الآن مع ${direct ? bits.convName(c) : toPeople(others(c).length)}، وتنتهي حين تخرجون.` : 'تبدأ الآن لعمل واحد، وتنتهي حين تخرجون.', ACTION_ICON.room);
      else heading(body, direct ? `رشّح ${li(bits.convName(c))}` : `رشّح في ${bits.convName(c)}`, direct ? onlyTwo() : `يراه ${countLabel(others(c).length, 'person')}.`, direct ? ACTION_ICON.person : ACTION_ICON.group);
      const box = el('div', 'ms-works');
      const f = footer('أضف كلمة');
      f.input.value = note;
      f.input.hidden = room;
      const rate = starPicker({ label: 'تقييمك' });
      rate.node.hidden = true;
      f.foot.querySelector('.ms-send-row').before(rate.node);
      const all = ctx.library();
      let chosen = null;
      const paintGo = () => {
        f.go.disabled = !chosen;
        rate.node.hidden = room || !chosen;
        if (room) primary(f.go, ACTION_ICON.room, chosen ? 'التالي' : 'اختر عملًا');
        else primary(f.go, direct ? ACTION_ICON.person : ACTION_ICON.group, chosen ? `رشّح ${shortTitle(chosen.title)}` : 'اختر عملًا');
      };
      const paint = (q = '') => {
        box.replaceChildren(...all.filter((w) => !q || String(w.title).toLowerCase().includes(q)).slice(0, 60).map((w) => {
          const at = ctx.placeOf?.(w.ref) ?? null;
          const b = button(`ms-work ms-work--${sectionOf(w.ref)}`);
          const art = bits.cover(w, 'ms-work-cover');
          const mark = el('span', 'ms-check');
          mark.innerHTML = bits.icon('check', { size: 17 });
          const frame = el('span', 'ms-work-frame');
          frame.append(art, mark);
          b.append(frame, el('bdi', 'ms-work-title', shortTitle(w.title)));
          if (at?.label) b.append(el('span', 'ms-person-line', at.label));
          b._paint = () => { const on = chosen?.ref === w.ref; b.classList.toggle('is-on', on); b.setAttribute('aria-pressed', String(on)); };
          b.onclick = () => { chosen = chosen?.ref === w.ref ? null : { ref: w.ref, title: w.title, cover: w.cover, wide: w.wide ?? null, at }; for (const n of box.children) n._paint?.(); if (chosen) press(mark); paintGo(); };
          b._paint();
          return b;
        }));
        if (!box.childElementCount) box.append(el('p', 'ms-none', all.length ? 'لا يوجد عمل بهذا الاسم في مكتبتك.' : 'مكتبتك فارغة. افتح أي عمل، ومنه رشّحه أو افتح له غرفة.'));
      };
      f.go.onclick = () => {
        if (room) return openRoom(chosen, c);
        store.recommend(user ? { userIds: [user] } : { conv: convId }, { work: chosen, body: f.input.value.trim(), stars: rate.value() });
        done?.();
        ctx.closeSheet();
        if (user) ctx.toast(`رشّحته ${li(kit.nameOf(user))}`);
      };
      if (all.length > 6) body.append(searchField('ابحث في مكتبتك', paint));
      body.append(box, f.foot);
      paint();
      paintGo();
    });
  }

  // ───────────────────────── الغرفة ─────────────────────────

  /** العمل والمكان معروفان: ورقة الغرفة نفسها (together.js)، والدعوة تُكتب في محادثتها. */
  function openRoom(work, c = null) {
    if (ctx.together?.session) return ctx.toast('أنت في غرفة الآن. اخرج منها أولًا');
    const invited = c ? others(c) : null;
    ctx.together.openInvite(roomMedia(work), {
      adjust: true, scene: bits.scene(work), ...(invited ? { invited, invitedLabel: bits.convName(c), everyone: c.kind === 'server' } : {}),
      onInvited: ({ code, media, mode, invitees }) => {
        if (!store.can.rooms) return;
        const ids = c?.id ? [c.id] : (invitees === '*' ? kit.friendIds() : invitees).map((u) => store.direct(u));
        store.postRoom(ids, { code, media, mode });
      },
    });
  }

  // ───────────────────────── جديد ─────────────────────────

  function start() {
    ctx.openSheet((body) => {
      heading(body, 'جديد', '');
      const tiles = el('div', 'ms-tiles');
      const tile = (icon, title, line, fn, live = false) => {
        const b = button(`ms-tile${live ? ' ms-tile--live' : ''}`, icon, '', fn);
        const copy = el('span', 'ms-person-copy');
        copy.append(el('b', 'ms-person-name', title), el('span', 'ms-tile-line', line));
        b.append(copy);
        tiles.append(b);
      };
      tile(ACTION_ICON.room, 'غرفة معًا', 'تشاهدون الآن، وتنتهي بخروجكم', () => pickWork(null, { room: true }), true);
      if (store.can.groups) tile(ACTION_ICON.chat, 'مجموعة', 'محادثة تبقى، يدخلها أي عضو', newGroup);
      body.append(tiles);
      if (!store.can.direct) return;
      const box = el('div', 'ms-people');
      const ids = kit.friendIds().sort((a, b) => kit.nameOf(a).localeCompare(kit.nameOf(b), 'ar'));
      const paint = (q = '') => {
        box.replaceChildren(...ids.filter((u) => !q || kit.nameOf(u).toLowerCase().includes(q)).map((u) => { const row = person(u); row.onclick = () => { ctx.closeSheet(); openConversation(store.direct(u)); }; return row; }));
        if (!box.childElementCount) box.append(el('p', 'ms-none', ids.length ? 'لا يوجد صديق بهذا الاسم.' : 'أصدقاؤك يظهرون هنا أول ما يدخلون خادمك.'));
      };
      body.append(el('h4', 'ms-sub', 'محادثة خاصة'));
      if (ids.length > 6) body.append(searchField('ابحث عن صديق', paint));
      body.append(box);
      paint();
    });
  }
  function newGroup() {
    const picked = new Set();
    ctx.openSheet((body) => {
      heading(body, 'مجموعة جديدة', 'محادثة تبقى. يدخلها أي عضو في خادمك متى أراد.', ACTION_ICON.chat);
      const name = el('input', 'ms-name-field');
      name.placeholder = 'اسم المجموعة';
      name.maxLength = 40;
      name.setAttribute('aria-label', 'اسم المجموعة');
      const box = el('div', 'ms-people');
      const f = el('div', 'ms-send');
      const go = button('ms-primary ms-primary--wide');
      const paint = () => { go.disabled = !name.value.trim(); primary(go, ACTION_ICON.chat, !name.value.trim() ? 'اكتب اسمها أولًا' : picked.size ? `أنشئها مع ${names([...picked].map(kit.nameOf))}` : 'أنشئ المجموعة'); };
      name.oninput = paint;
      box.append(...kit.friendIds().map((u) => selectable(person(u), () => picked.has(u), () => { if (!picked.delete(u)) picked.add(u); paint(); })));
      go.onclick = () => { const id = store.createGroup({ name: name.value.trim(), memberIds: [...picked] }); ctx.closeSheet(); openConversation(id); };
      f.append(go);
      body.append(name, el('h4', 'ms-sub', 'أضف من الآن'), box, f);
      paint();
    });
  }

  // ───────────────────────── التحويل ─────────────────────────

  function forward(m) {
    const from = store.conversations().find((c) => c.id === m.conv);
    const picked = new Set();
    ctx.openSheet((body) => {
      heading(body, 'تحويل إلى', '', bits.icon('share', { size: 22 }));
      body.append(carried(m.work ?? null, m.work ? m.body : summary(m).text, m.type === 'image' ? m.media : null));
      const box = el('div', 'ms-people');
      const f = footer('أضف كلمة');
      const all = store.conversations().filter((c) => c.id !== m.conv);
      const known = new Set(all.map((c) => c.with).filter(Boolean));
      // أصدقاء بلا محادثة بعد: وجهة أيضًا، وتُفتح محادثتهم عند الإرسال
      const targets = [...all.map((c) => ({ key: c.id, name: bits.convName(c), c })), ...(store.can.direct ? kit.friendIds().filter((u) => !known.has(u) && u !== from?.with).map((u) => ({ key: `new:${u}`, name: kit.nameOf(u), user: u })) : [])];
      const chosen = () => targets.filter((t) => picked.has(t.key));
      const paintGo = () => {
        const to = chosen();
        const people = new Set(to.flatMap((t) => (t.c ? t.c.memberIds : [t.user])).filter((u) => u !== kit.me()));
        f.go.disabled = !to.length;
        primary(f.go, bits.icon('share', { size: 21 }), to.length > 1 ? `حوّل إلى ${to.length}` : to.length ? `حوّل إلى ${to[0].name}` : 'اختر وجهة');
        // من الخاص إلى مجموعة: تعرف كم شخصًا سيراها قبل أن ترسل
        f.note.textContent = from?.kind === 'direct' && to.some((t) => t.c && t.c.kind !== 'direct') ? `من محادثة خاصة. سيراها ${countLabel(people.size, 'person')}، وبلا اسم ${kit.nameOf(from.with)}.` : '';
        f.note.hidden = !f.note.textContent;
      };
      const paint = (q = '') => {
        box.replaceChildren(...targets.filter((t) => !q || t.name.toLowerCase().includes(q)).map((t) => selectable(t.c && t.c.kind !== 'direct' ? group(t.c) : person(t.user ?? t.c.with, 'خاص'), () => picked.has(t.key), () => { if (!picked.delete(t.key)) picked.add(t.key); paintGo(); })));
        if (!box.childElementCount) box.append(el('p', 'ms-none', 'لا توجد محادثة بهذا الاسم.'));
      };
      f.go.onclick = () => {
        const to = chosen();
        store.forward(m, to.map((t) => t.c?.id ?? store.direct(t.user)), f.input.value.trim());
        ctx.closeSheet();
        ctx.toast(to.length > 1 ? `حُوّلت إلى ${countLabel(to.length, 'chat')}` : `حُوّلت إلى ${to[0].name}`);
      };
      if (targets.length > 6) body.append(searchField('ابحث عن صديق أو مجموعة', paint));
      body.append(box, f.foot);
      paint();
      paintGo();
      enter(box);
    });
  }

  return { recommend, pickWork, openRoom, start, forward, person };
}
