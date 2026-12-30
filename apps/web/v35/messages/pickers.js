/** أوراق المحادثات: التحويل، ومحادثة جديدة، ومجموعة جديدة، واختيار عمل. */
import { DUR, EASE, press, run } from '../motion-system.js';
import { el } from '../social-kit.js';
import { button } from './bits.js';
import { sectionOf, summary } from './store.js';

export function createPickers({ ctx, store, kit, bits, openConversation }) {
  const heading = (body, title) => { body.classList.add('ms-sheet'); body.append(el('h3', null, title)); };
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
  const check = () => { const c = el('span', 'ms-check'); c.innerHTML = bits.icon('check', { size: 17 }); return c; };
  /** صف يُختار ويُلغى، والعلامة تقول حاله. */
  function selectable(row, on, onToggle) {
    row.append(check());
    const paint = () => { row.classList.toggle('is-on', on()); row.setAttribute('aria-pressed', String(on())); };
    row.onclick = () => { onToggle(); paint(); if (on()) press(row.querySelector('.ms-check')); };
    paint();
    return row;
  }

  // ───────────────────────── التحويل ─────────────────────────

  /** معاينة ما يُحوَّل: العمل بغلافه، والنص بنصه. */
  function carried(m) {
    const box = el('div', 'ms-carried');
    if (m.work) box.append(bits.cover(m.work, 'ms-carried-cover'));
    else if (m.type === 'image') { const pic = el('span', 'ms-carried-cover is-photo'); const img = new Image(); img.alt = ''; img.src = bits.mediaUrl(m.media.key); pic.append(img); box.append(pic); }
    const copy = el('span', 'ms-person-copy');
    const s = summary(m);
    copy.append(el('bdi', 'ms-carried-text', m.work?.title ?? s.text));
    const sub = m.work ? [m.work.at?.label, m.body].filter(Boolean).join(' · ') : '';
    if (sub) copy.append(el('span', 'ms-person-line', sub));
    box.append(copy);
    return box;
  }
  function forward(m) {
    const from = store.conversations().find((c) => c.id === m.conv);
    const picked = new Set();
    ctx.openSheet((body) => {
      heading(body, 'تحويل إلى');
      body.append(carried(m));
      const box = el('div', 'ms-people');
      const foot = el('div', 'ms-send');
      const note = el('p', 'ms-send-note');
      const input = el('input', 'ms-send-field');
      input.placeholder = 'أضف كلمة';
      input.maxLength = 500;
      input.setAttribute('aria-label', 'أضف كلمة مع التحويل');
      const send = button('ms-primary');
      const all = store.conversations().filter((c) => c.id !== m.conv);
      const known = new Set(all.map((c) => c.with).filter(Boolean));
      // أصدقاء بلا محادثة بعد: وجهة أيضًا، وتُفتح محادثتهم عند الإرسال
      const targets = [...all.map((c) => ({ key: c.id, name: bits.convName(c), c })), ...(store.can.direct ? kit.friendIds().filter((u) => !known.has(u) && u !== from?.with).map((u) => ({ key: `new:${u}`, name: kit.nameOf(u), user: u })) : [])];
      const paintFoot = () => {
        const chosen = targets.filter((t) => picked.has(t.key));
        const people = new Set(chosen.flatMap((t) => (t.c ? t.c.memberIds : [t.user])).filter((u) => u !== kit.me()));
        send.disabled = !chosen.length;
        send.textContent = chosen.length > 1 ? `أرسل إلى ${chosen.length}` : chosen.length ? `أرسل إلى ${chosen[0].name}` : 'اختر وجهة';
        // من الخاص إلى مجموعة: تعرف كم شخصًا سيراها قبل أن ترسل
        note.textContent = from?.kind === 'direct' && chosen.some((t) => t.c && t.c.kind !== 'direct') ? `من محادثة خاصة. سيراها ${people.size} أشخاص، وبلا اسم ${kit.nameOf(from.with)}.` : '';
        note.hidden = !note.textContent;
      };
      const paint = (q = '') => {
        box.replaceChildren(...targets.filter((t) => !q || t.name.toLowerCase().includes(q)).map((t) => {
          const row = button('ms-person');
          const copy = el('span', 'ms-person-copy');
          copy.append(el('bdi', 'ms-person-name', t.name), el('span', 'ms-person-line', t.c && t.c.kind !== 'direct' ? `${t.c.memberIds.length} أعضاء` : 'خاص'));
          row.append(t.c ? bits.convFace(t.c, 48) : bits.face(t.user, 48, { dot: true }), copy);
          return selectable(row, () => picked.has(t.key), () => { if (!picked.delete(t.key)) picked.add(t.key); paintFoot(); });
        }));
        if (!box.childElementCount) box.append(el('p', 'ms-none', 'لا توجد محادثة بهذا الاسم.'));
      };
      send.onclick = () => {
        const chosen = targets.filter((t) => picked.has(t.key));
        store.forward(m, chosen.map((t) => t.c?.id ?? store.direct(t.user)), input.value.trim());
        ctx.closeSheet();
        ctx.toast(chosen.length > 1 ? `حُوّلت إلى ${chosen.length} محادثات` : `حُوّلت إلى ${chosen[0].name}`);
      };
      const row = el('div', 'ms-send-row');
      row.append(input, send);
      foot.append(note, row);
      if (targets.length > 6) body.append(searchField('ابحث عن صديق أو مجموعة', paint));
      body.append(box, foot);
      paint();
      paintFoot();
      [...box.children].slice(0, 8).forEach((n, i) => run(n, [{ opacity: 0, transform: 'translate3d(0, 8px, 0)' }, { opacity: 1, transform: 'none' }], { duration: DUR.enter, easing: EASE.enter, delay: i * 30, fill: 'backwards' }));
    });
  }

  // ───────────────────────── محادثة ومجموعة جديدة ─────────────────────────

  function start() {
    ctx.openSheet((body) => {
      heading(body, 'محادثة جديدة');
      if (store.can.groups) {
        const b = button('ms-choice', bits.icon('users', { size: 24 }), '', () => newGroup());
        const c = el('span', 'ms-person-copy');
        c.append(el('b', 'ms-person-name', 'مجموعة جديدة'), el('span', 'ms-person-line', 'يدخلها أي عضو في الخادم'));
        b.append(c);
        body.append(b);
      }
      const box = el('div', 'ms-people');
      const ids = kit.friendIds().sort((a, b) => kit.nameOf(a).localeCompare(kit.nameOf(b), 'ar'));
      const paint = (q = '') => box.replaceChildren(...ids.filter((u) => !q || kit.nameOf(u).toLowerCase().includes(q)).map((u) => { const row = person(u); row.onclick = () => { ctx.closeSheet(); openConversation(store.direct(u)); }; return row; }));
      if (ids.length > 6) body.append(searchField('ابحث عن صديق', paint));
      body.append(box);
      paint();
      if (!ids.length) box.append(el('p', 'ms-none', 'أصدقاؤك يظهرون هنا أول ما يدخلون الخادم.'));
    });
  }
  function newGroup() {
    const picked = new Set();
    ctx.openSheet((body) => {
      heading(body, 'مجموعة جديدة');
      const name = el('input', 'ms-name-field');
      name.placeholder = 'اسم المجموعة';
      name.maxLength = 40;
      name.setAttribute('aria-label', 'اسم المجموعة');
      const box = el('div', 'ms-people');
      const go = button('ms-primary ms-primary--wide');
      const paint = () => { go.disabled = !name.value.trim(); go.textContent = picked.size ? `أنشئها مع ${picked.size}` : 'أنشئ المجموعة'; };
      name.oninput = paint;
      box.append(...kit.friendIds().map((u) => selectable(person(u), () => picked.has(u), () => { if (!picked.delete(u)) picked.add(u); paint(); })));
      go.onclick = () => { const id = store.createGroup({ name: name.value.trim(), memberIds: [...picked] }); ctx.closeSheet(); openConversation(id); };
      body.append(name, box, go);
      paint();
    });
  }

  // ───────────────────────── عمل من المكتبة ─────────────────────────

  function work(convId, note, done) {
    ctx.openSheet((body) => {
      heading(body, 'أرسل عملًا');
      const box = el('div', 'ms-works');
      const all = ctx.library();
      const paint = (q = '') => {
        box.replaceChildren(...all.filter((w) => !q || String(w.title).toLowerCase().includes(q)).slice(0, 60).map((w) => {
          const at = ctx.placeOf?.(w.ref) ?? null;
          const b = button(`ms-work ms-work--${sectionOf(w.ref)}`);
          b.append(bits.cover({ ref: w.ref, title: w.title, cover: w.cover }, 'ms-work-cover'), el('bdi', 'ms-work-title', w.title));
          if (at?.label) b.append(el('span', 'ms-person-line', at.label));
          b.onclick = () => { store.send(convId, { type: 'work', work: { ref: w.ref, title: w.title, cover: w.cover, at }, body: note }); done?.(); ctx.closeSheet(); };
          return b;
        }));
        if (!box.childElementCount) box.append(el('p', 'ms-none', all.length ? 'لا يوجد عمل بهذا الاسم في مكتبتك.' : 'مكتبتك فارغة. افتح أي عمل واختر «رشّح» من صفحته.'));
      };
      if (note) body.append(el('p', 'ms-send-note', `مع كلامك: «${note.slice(0, 80)}»`));
      if (all.length) body.append(searchField('ابحث في مكتبتك', paint));
      body.append(box);
      paint();
    });
  }

  // ───────────────────────── معلومات المحادثة ─────────────────────────

  const joined = (at) => new Date(at).toLocaleDateString('ar', { day: 'numeric', month: 'long', numberingSystem: 'latn' });
  /** نفس المحتوى: عمود على الكمبيوتر، وورقة على الجوال. */
  function info(c, close) {
    const box = el('div', 'ms-info-body');
    const top = el('div', 'ms-info-top');
    top.append(bits.convFace(c, 112), el('h2', null, bits.convName(c)));
    if (c.kind === 'direct') {
      const now = bits.liveWork(c.with);
      // ما يتابعه يظهر مرة: بطاقته تحت، لا سطرًا فوقها أيضًا
      top.append(el('p', 'ms-info-line', now ? 'متصل' : bits.stateLine(c.with)));
      box.append(top);
      if (now) box.append(section(`${bits.stateOf(c.with).verb} الآن`, bits.workCard(now)));
    } else {
      top.append(el('p', 'ms-info-line', c.about || (c.kind === 'server' ? 'مجموعة الخادم العامة' : 'مجموعة في الخادم')));
      box.append(top);
    }
    const works = [];
    for (const m of [...store.messages(c.id)].reverse()) if (m.work?.ref && !m.deleted && !works.some((w) => w.ref === m.work.ref)) works.push(m.work);
    if (works.length) {
      const grid = el('div', 'ms-shared');
      for (const w of works.slice(0, 6)) { const b = button(`ms-shared-one ms-work--${sectionOf(w.ref)}`, '', w.title, () => ctx.preview(bits.asWork(w))); b.append(bits.cover(w, 'ms-work-cover')); grid.append(b); }
      box.append(section(c.kind === 'direct' ? 'أعمال بينكما' : 'أعمال المجموعة', grid));
    }
    if (c.kind !== 'direct') {
      const people = el('div', 'ms-people');
      for (const m of store.members(c.id)) {
        const line = [m.role === 'owner' ? 'المالك' : '', m.joinedAt && store.can.joinDates ? `انضم ${joined(m.joinedAt)}` : m.userId === kit.me() ? 'أنت' : ''].filter(Boolean).join(' · ');
        const row = person(m.userId, line);
        row.onclick = () => { close?.(); ctx.openProfile(m.userId); };
        people.append(row);
      }
      box.append(section('الأعضاء', people));
    }
    const acts = el('div', 'ms-info-acts');
    const act = (icon, label, fn, danger = false) => { const b = button(`ms-choice ms-choice--line${danger ? ' is-danger' : ''}`, bits.icon(icon, { size: 21 }), '', fn); b.append(el('span', null, label)); acts.append(b); };
    if (c.kind === 'direct') act('user', 'الملف الشخصي', () => { close?.(); ctx.openProfile(c.with); });
    if (c.editable) act('edit', 'الاسم والصورة', () => editGroup(c));
    if (c.kind === 'group' && store.leave) act('logout', 'اخرج من المجموعة', () => { close?.(); store.leave(c.id); }, true);
    if (acts.childElementCount) box.append(acts);
    return box;
  }
  function section(title, content) {
    const s = el('section', 'ms-info-sec');
    s.append(el('h3', null, title), content);
    return s;
  }
  function openInfo(c) {
    ctx.openSheet((body) => { body.classList.add('ms-sheet', 'ms-sheet--info'); body.append(info(c, ctx.closeSheet)); });
  }

  /** اسم المجموعة وصورتها لمالكها وحده، والخادم يرفض غيره. */
  function editGroup(c) {
    ctx.openSheet((body) => {
      heading(body, 'الاسم والصورة');
      const file = el('input');
      file.type = 'file';
      file.accept = 'image/*';
      file.hidden = true;
      const pic = button('ms-edit-pic', '', 'غيّر الصورة', () => file.click());
      pic.append(bits.convFace(c, 96), el('span', null, 'غيّر الصورة'));
      file.onchange = async () => {
        const f = file.files?.[0];
        if (!f) return;
        ctx.toast('نرفع الصورة');
        try { const up = await store.uploadMedia(await ctx.encodeAvatar(f)); store.updateGroup(c.id, { avatarKey: up.hash }); ctx.closeSheet(); ctx.toast('تغيّرت الصورة'); } catch { ctx.toast('لم تُرفع الصورة. تحقق من الاتصال وأعد المحاولة'); }
      };
      const name = el('input', 'ms-name-field');
      name.maxLength = 40;
      name.value = c.name ?? '';
      name.setAttribute('aria-label', 'اسم المجموعة');
      const save = button('ms-primary ms-primary--wide', '', '', () => { const v = name.value.trim(); if (v) store.updateGroup(c.id, { name: v }); ctx.closeSheet(); });
      save.textContent = 'احفظ';
      body.append(pic, file, name, save);
    });
  }

  return { forward, start, work, info, openInfo };
}
