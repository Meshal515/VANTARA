/**
 * الأصدقاء: المحادثات كلها في مكان واحد.
 *
 * الجوال: قائمة، والمحادثة شاشة كاملة فوقها يطير إليها وجه صاحبها. من 700px: القائمة عمود والمحادثة بجانبها.
 * ومن 1360px: ومعها عمود ثالث لصاحب المحادثة أو أعضائها. القائمة والمحادثة تقرآن من طبقة البيانات (store.js)
 * وحدها، ولا تُعاد إلا عقدة تغيّر ما فيها.
 */
import { momentOf } from '../../lib/moment.js';
import { createPresencePace } from '../presence-pace.js';
import { DUR, EASE, reduced, reveal, run } from '../motion-system.js';
import { dayLabel, clockTime, el, people, shortAgo } from '../social-kit.js';
import { ACTION_ICON, button, createBits, goMark, shortTitle } from './bits.js';
import { countLabel } from '../plural.js';
import { createActivity } from './activity.js';
import { createInfo } from './info.js';
import { createNotices } from './notices.js';
import { createSend } from './send.js';
import { SERVER_ROOM, createSyncStore, summary } from './store.js';
import { createThread } from './thread.js';

const media = (q) => globalThis.matchMedia?.(q) ?? { matches: false };

/**
 * @param {{
 *   sync: any, store?: object, host: HTMLElement, mount: HTMLElement, page: HTMLElement,
 *   presence: () => Promise<any[]>, avatarNode: Function, mountImage: Function, workFromRef: Function,
 *   preview: Function, openAt: Function, openProfile: (id: string) => void, openFrame: (id: string) => void,
 *   openSheet: Function, closeSheet: Function, toast: Function, mediaUrl: Function, markSeen: Function,
 *   wideArt?: Function, knownWork?: Function, placeOf?: Function, library: () => object[], encodeAvatar: Function,
 *   pageImage?: Function | null, together?: object, active: () => boolean, visible: () => boolean,
 * }} ctx
 */
export function createMessages(ctx) {
  const { sync, host } = ctx;
  const store = ctx.store ?? createSyncStore(sync);
  const kit = people(sync);
  const wideMq = media('(min-width: 700px) and (min-height: 480px)');
  const infoMq = media('(min-width: 1360px)');
  let presence = [];
  let presenceKey = null;
  let request = null;
  let thread = null;
  let current = null;
  let infoOpen = true;
  let built = null;
  const rowCache = new Map();
  const drafts = new Map();
  const bits = createBits({ ctx, kit, presence: () => presence });
  const send = createSend({ ctx, store, kit, bits, openConversation: (id) => select(id) });
  const { info, openInfo } = createInfo({ ctx, store, kit, bits, person: send.person });
  const activity = createActivity({ ctx, kit, bits, host: ctx.activityHost, active: () => ctx.tab() === 'activity' });
  const notices = createNotices({ ctx, kit, bits });
  /** غرف مفتوحة دُعيت إليها: رمز الغرفة ← حالتها (null انتهت، غير موجود لم يُعرف بعد). */
  const rooms = new Map();
  const ROOM_LIFE = 12 * 3_600_000;
  function refreshRooms() {
    for (const m of store.rooms().filter((x) => x.invite && Date.now() - x.at < ROOM_LIFE)) {
      void ctx.roomStatus(m.invite.code).then((info) => {
        const sig = JSON.stringify(info && [info.people?.map((p) => p.name), info.state?.started]);
        if (rooms.has(m.invite.code) && rooms.get(m.invite.code).sig === sig) return;
        rooms.set(m.invite.code, { sig, info });
        if (ctx.active()) render();
      }).catch(() => {});
    }
  }
  const liveRooms = () => [...new Map(store.rooms().filter((m) => rooms.get(m.invite?.code)?.info).map((m) => [m.invite.code, m])).values()];
  const wide = () => wideMq.matches;

  // ───────────────────────── القائمة ─────────────────────────

  /** ما يشاهده ويقرؤه أصدقاؤك الآن: المشهد نفسه، ووجه صاحبه يطل منه. */
  function roomCard(m) {
    const { info: state } = rooms.get(m.invite.code);
    const people = (state.people ?? []).map((p) => p.name);
    const card = button('ms-now-card ms-now-card--room', '', `ادخل غرفة ${m.work.title}`, () => ctx.joinRoom(m.invite));
    const stage = el('span', 'ms-now-stage');
    stage.append(bits.scene(m.work), el('span', 'ms-live', state.state?.started ? 'مباشر' : 'يتجهّزون'));
    const foot = el('span', 'ms-now-foot');
    const copy = el('span', 'ms-person-copy');
    copy.append(el('bdi', 'ms-now-title', shortTitle(m.work.title)), el('span', 'ms-now-line', people.length ? `غرفة · ${people.slice(0, 2).join(' و')}${people.length > 2 ? ` و${people.length - 2} معهم` : ''}` : `غرفة ${kit.nameOf(m.from)}`));
    const icon = el('span', 'ms-now-join');
    icon.innerHTML = ACTION_ICON.room;
    stage.append(icon);
    foot.append(bits.face(m.from, 48), copy);
    card.append(stage, foot);
    return card;
  }
  function nowRail() {
    const open = liveRooms();
    const live = presence.filter((p) => p.userId !== kit.me() && p.status === 'READING').map((p) => [p, bits.liveWork(p.userId)]).filter(([, w]) => w);
    if (!live.length && !open.length) return null;
    const rail = el('div', `ms-now${live.length + open.length === 1 ? ' is-one' : ''}`);
    rail.setAttribute('aria-label', 'الآن');
    rail.append(...open.map(roomCard));
    for (const [p, w] of live) {
      const card = button('ms-now-card', '', `${kit.nameOf(p.userId)} ${bits.stateOf(p.userId).verb} ${w.title}`, () => ctx.preview(bits.asWork(w), w.at ? { chapter: { label: w.at.label, number: w.at.number } } : {}));
      const stage = el('span', 'ms-now-stage');
      stage.append(bits.scene(w), goMark(w.ref));
      const foot = el('span', 'ms-now-foot');
      const copy = el('span', 'ms-person-copy');
      copy.append(el('bdi', 'ms-now-title', shortTitle(w.title)), el('span', 'ms-now-line', [`${kit.nameOf(p.userId)} ${bits.stateOf(p.userId).verb}`, w.at?.label].filter(Boolean).join(' · ')));
      foot.append(bits.face(p.userId, 48), copy);
      card.append(stage, foot);
      rail.append(card);
    }
    return rail;
  }

  /** اليوم ساعته، والأسبوع باسم يومه، وما قبله بتاريخه. */
  const when = (at) => {
    if (dayLabel(at) === 'اليوم') return clockTime(at);
    const days = (Date.now() - at) / 86_400_000;
    return days > 1.5 && days < 7 ? new Date(at).toLocaleDateString('ar', { weekday: 'long' }) : shortAgo(at);
  };
  function row(c) {
    const b = button(`ms-row${c.id === current && wide() ? ' is-current' : ''}${c.unread ? ' is-unread' : ''}`, '', '', () => select(c.id, { from: b }));
    b.dataset.conv = c.id;
    const copy = el('span', 'ms-row-copy');
    const top = el('span', 'ms-row-top');
    top.append(el('bdi', 'ms-row-name', bits.convName(c)));
    if (c.last) top.append(el('time', 'ms-row-time', when(c.last.at)));
    const bottom = el('span', 'ms-row-bottom');
    const line = el('span', 'ms-row-line');
    const typists = store.typing(c.id);
    const draft = c.id !== current ? drafts.get(c.id)?.trim() : '';
    if (typists.length) { line.classList.add('is-typing'); line.textContent = c.kind === 'direct' ? 'يكتب' : `${kit.nameOf(typists[0])} يكتب`; }
    else if (draft) { line.append(el('span', 'ms-row-draft', 'مسودة'), el('bdi', null, draft)); }
    else if (c.last) {
      const s = summary(c.last);
      const mine = c.last.from === kit.me();
      if (mine || c.kind !== 'direct') line.append(el('span', 'ms-row-who', `${mine ? 'أنت' : kit.nameOf(c.last.from)}:`));
      if (s.icon) line.insertAdjacentHTML('beforeend', s.icon === 'room' ? ACTION_ICON.room : bits.icon(s.icon, { size: 15 }));
      // غرفة حية: «مباشر» بجانبها تقولها، فلا كلمة ثانية تُقص
      if (!(c.last.type === 'together' && roomIn(c.id))) line.append(el('bdi', null, s.text));
    } else line.textContent = c.kind === 'direct' ? 'ابدأ الكلام' : countLabel(c.memberIds.length, 'member');
    bottom.append(line);
    if (roomIn(c.id)) bottom.append(el('span', 'ms-live-tag', 'مباشر'));
    if (c.unread) { const n = el('span', 'ms-unread', c.unread > 99 ? '99+' : String(c.unread)); n.setAttribute('aria-label', `${c.unread} غير مقروءة`); bottom.append(n); }
    copy.append(top, bottom);
    b.append(bits.convFace(c, 56), copy);
    // آخر ما وصل عمل أو صورة: يظهر نفسه لا اسمه وحده
    if (c.last?.work && !typists.length) b.append(bits.cover(c.last.work, `ms-row-art ms-row-art--${/^cinema:/.test(c.last.work.ref ?? '') ? 'cinema' : 'soft'}`));
    return b;
  }
  const roomIn = (id) => liveRooms().some((m) => m.conv === id);
  const rowSig = (c) => JSON.stringify([roomIn(c.id), bits.convName(c), c.avatarKey, c.unread, c.last?.id, c.last?.body, c.last?.deleted, c.last && when(c.last.at), store.typing(c.id), c.id === current && wide(), c.id !== current && drafts.get(c.id), c.kind === 'direct' ? bits.stateOf(c.with).tone : c.memberIds.length]);

  function cached(key, sig, make) {
    const old = rowCache.get(key);
    if (old?.sig === sig) return old.node;
    const n = make();
    rowCache.set(key, { sig, node: n });
    return n;
  }
  /** يُدرج الجديد ويُزال الغائب، والباقي عقدته نفسها: لا وميض ولا تمرير يضيع. */
  function place(box, nodes) {
    nodes.forEach((n, i) => { if (box.children[i] !== n) box.insertBefore(n, box.children[i] ?? null); });
    while (box.children.length > nodes.length) box.lastElementChild.remove();
  }

  function build() {
    if (built) return;
    const root = el('div', 'ms');
    const side = el('div', 'ms-side');
    const stage = el('div', 'ms-stage');
    const info = el('aside', 'ms-info');
    info.setAttribute('aria-label', 'معلومات المحادثة');
    root.append(side, stage, info);
    host.replaceChildren(root);
    built = { root, side, stage, info };
    const start = ctx.page?.querySelector('.ms-new');
    if (start) { start.hidden = false; start.onclick = () => send.start(); }
  }

  function state(title, text, act = null) {
    const box = el('div', 'ms-empty');
    box.append(el('b', null, title), el('p', null, text));
    if (act) { const b = button('ms-primary', '', '', act[1]); b.textContent = act[0]; box.append(b); }
    return box;
  }

  function renderSide() {
    const list = store.conversations();
    const nodes = [];
    const rail = cached('now', JSON.stringify(presence.filter((p) => p.status === 'READING').map((p) => [p.userId, p.seriesRef, p.seriesTitle, p.chapterLabel, p.workHidden, kit.nameOf(p.userId)]).concat(liveRooms().map((m) => [m.invite.code, rooms.get(m.invite.code).sig]))), () => nowRail() ?? el('div', 'ms-now-none'));
    nodes.push(rail);
    if (navigator.onLine === false) nodes.unshift(cached('offline', '1', () => { const p = el('p', 'ms-offline', 'لا اتصال. ما تكتبه يُحفظ ويُرسل حين يعود.'); p.setAttribute('role', 'status'); return p; }));
    for (const c of list) nodes.push(cached(c.id, rowSig(c), () => row(c)));
    if (!kit.friendIds().length) nodes.push(cached('alone', '1', () => state('لا أصدقاء هنا بعد', 'أرسل رابط خادمك لمن تحب. حين يدخل يظهر هنا، ويمكنك أن تكلّمه وترشّح له.', ctx.invite ? ['شارك رابط الخادم', () => ctx.invite()] : null)));
    else if (!store.can.direct) nodes.push(cached('old', '1', () => state('الخاص والمجموعات تحتاج تحديث خادمك', 'وإلى أن يُحدّث: رشّح لصديق من ملفه أو من صفحة أي عمل، ويصله هو.')));
    const open = store.joinable();
    if (open.length) {
      nodes.push(cached('open-head', '1', () => el('h2', 'ms-side-head', 'مجموعات يمكنك دخولها')));
      for (const g of open) nodes.push(cached(g.id, JSON.stringify([g.name, g.memberIds.length, g.about, 'open']), () => {
        const box = el('div', 'ms-row ms-row--open');
        const copy = el('span', 'ms-row-copy');
        const line = el('span', 'ms-row-line');
        line.append(el('bdi', null, g.about || countLabel(g.memberIds.length, 'member')));
        copy.append(el('bdi', 'ms-row-name', g.name), line);
        const join = button('ms-join', '', `ادخل ${g.name}`, () => { store.join(g.id); select(g.id); });
        join.textContent = 'ادخل';
        box.append(bits.convFace(g, 56), copy, join);
        return box;
      }));
    }
    place(built.side, nodes);
  }

  const profileSig = (id) => { const p = sync.rows('profiles', (x) => x.user_id === id)[0]; return [p?.banner_key, p?.avatar_key, p?.bio]; };
  function renderInfo() {
    const c = store.conversations().find((x) => x.id === current);
    const show = Boolean(c && wide() && infoMq.matches && infoOpen);
    built.root.classList.toggle('has-info', show);
    ctx.page?.classList.toggle('has-info', show);
    built.info.hidden = !show;
    if (!show) return built.info.replaceChildren();
    const sig = JSON.stringify([c.id, bits.convName(c), c.avatarKey, c.memberIds, c.last?.work?.ref, c.kind === 'direct' ? [bits.stateLine(c.with), profileSig(c.with)] : c.memberIds.map((u) => bits.stateOf(u).tone)]);
    if (built.info.dataset.sig === sig) return;
    const swap = built.info.dataset.conv && built.info.dataset.conv !== c.id;
    built.info.dataset.sig = sig;
    built.info.dataset.conv = c.id;
    const body = info(c);
    built.info.replaceChildren(body);
    if (swap) run(body, [{ opacity: 0 }, { opacity: 1 }], { duration: DUR.enter, easing: EASE.enter });
  }
  function toggleInfo() {
    if (!wide() || !infoMq.matches) { const c = store.conversations().find((x) => x.id === current); if (c) openInfo(c); return; }
    infoOpen = !infoOpen;
    renderInfo();
    if (infoOpen) run(built.info.firstElementChild, [{ opacity: 0, transform: 'translate3d(-16px, 0, 0)' }, { opacity: 1, transform: 'none' }], { duration: DUR.enter, easing: EASE.enter });
  }

  /** لحظة وصلت ولم تُقرأ: تتجهز من الآن، قبل فتح المحادثة. الأحدث وحدها، والحدود في moments.js. */
  let offeredId = null;
  function offerNewest() {
    if (!ctx.moments) return;
    const last = store.conversations().filter((c) => c.unread && c.last?.from !== kit.me()).map((c) => c.last).sort((a, b) => b.at - a.at)[0];
    if (!last || last.id === offeredId) return;
    offeredId = last.id;
    const moment = momentOf(last);
    if (moment) ctx.moments.offer(moment);
  }

  function render() {
    build();
    offerNewest();
    // خرجت من المجموعة (من هنا أو من جهاز آخر) أو أُزلت منها: محادثتها لا تبقى مفتوحة
    if (current && !store.conversations().some((c) => c.id === current)) { thread?.destroy()?.remove(); thread = null; current = null; }
    // الكمبيوتر لا يبدأ بعمود فارغ: أول محادثة مفتوحة
    if (wide() && !current && ctx.active()) { const first = store.conversations()[0]; if (first) return select(first.id, { quiet: true }); }
    renderSide();
    renderInfo();
    if (thread && ctx.active()) thread.paint();
  }

  // ───────────────────────── فتح محادثة ─────────────────────────

  function mountThread() {
    const overlay = !wide();
    thread = createThread({
      ctx, store, kit, bits, drafts, overlay, host: overlay ? ctx.mount : built.stage,
      onBack: () => close(), onInfo: toggleInfo, onForward: (m) => send.forward(m),
      onRecommend: (note, done) => send.pickWork(current, { note, done }), onRoom: () => send.pickWork(current, { room: true }),
    });
  }
  const parts = (node) => node.querySelectorAll('.mt-list, .mt-compose, .mt-who-copy');
  /** الوجه نفسه ينتقل من صفه إلى رأس المحادثة. */
  function flyFace(face, fromRect) {
    if (!face || !fromRect?.width || reduced()) return;
    const to = face.getBoundingClientRect();
    if (!to.width) return;
    const x = fromRect.left + fromRect.width / 2 - (to.left + to.width / 2);
    const y = fromRect.top + fromRect.height / 2 - (to.top + to.height / 2);
    run(face, [{ transform: `translate3d(${x}px, ${y}px, 0) scale(${fromRect.width / to.width})` }, { transform: 'none' }], { duration: DUR.page, easing: EASE.enter });
  }
  function select(id, { from = null, focus = null, quiet = false } = {}) {
    build();
    const rect = from?.querySelector('.ms-face')?.getBoundingClientRect() ?? null;
    const fresh = !thread;
    current = id;
    if (!thread) mountThread();
    thread.open(id, focus, { quiet });
    if (fresh && !wide()) {
      // السواد يغطي القائمة أولًا ثم يطلع منه الكلام: لا كلامان فوق بعضهما
      run(thread.node, [{ opacity: 0 }, { opacity: 1 }], { duration: DUR.tap, easing: EASE.linear });
      flyFace(thread.face, rect);
      for (const part of parts(thread.node)) run(part, [{ opacity: 0, transform: 'translate3d(0, 28px, 0)' }, { opacity: 1, transform: 'none' }], { duration: DUR.page, easing: EASE.enter, delay: DUR.tap });
    }
    renderSide();
    renderInfo();
    // اللمس: التركيز يفتح الكيبورد على الآيباد بلا طلب
    if (wide() && !quiet && media('(hover: hover) and (pointer: fine)').matches) thread.focus();
  }
  function close() {
    if (thread?.asleep) return false;
    if (thread?.closeLayer()) return true;
    // العمود الأوسط جزء من الصفحة على الكمبيوتر: الرجوع يغادر الصفحة لا المحادثة
    if (!thread || wide()) return false;
    const back = built.side.querySelector(`[data-conv="${CSS.escape(current)}"] .ms-face`);
    const rect = thread.face?.getBoundingClientRect() ?? null;
    const old = thread.destroy();
    thread = null;
    current = null;
    old.inert = true;
    old.style.pointerEvents = 'none';
    old.style.opacity = '0';
    for (const part of [...parts(old), old.querySelector('.mt-head')]) { part.style.opacity = '0'; run(part, [{ opacity: 1 }, { opacity: 0 }], { duration: DUR.tap, easing: EASE.linear }); }
    run(old, [{ opacity: 1 }, { opacity: 0 }], { duration: DUR.exit, easing: EASE.exit });
    // الإزالة بمؤقت لا بنهاية الحركة: حركة توقفت في WebView لا تترك طبقة فوق الصفحة
    setTimeout(() => old.remove(), reduced() ? 0 : DUR.exit);
    renderSide();
    if (ctx.active()) flyFace(built.side.querySelector(`[data-conv]`) && back?.isConnected ? back : null, rect);
    return true;
  }
  /** تغيّر العرض (تدوير، تكبير نافذة): المحادثة المفتوحة تنتقل إلى مكانها الجديد كما هي. */
  function relayout() {
    if (!built) return;
    const id = current;
    if (thread) { thread.destroy()?.remove(); thread = null; }
    current = null;
    rowCache.clear();
    if (!ctx.active()) return;
    if (id) select(id, { quiet: true });
    else render();
  }
  const onWide = () => relayout();
  const onInfoWidth = () => { if (built && ctx.active()) renderInfo(); };

  // ───────────────────────── الحضور ─────────────────────────

  function refreshPresence() {
    if (request) return request;
    request = Promise.resolve().then(() => ctx.presence()).then((rows) => {
      // انقطاع لحظي يرجع قائمة فارغة: لا يقلب أصدقاءك «غير متصل»
      if (!Array.isArray(rows) || !rows.length) return;
      presence = rows;
      const key = JSON.stringify(rows.map((p) => [p.userId, bits.stateLine(p.userId), p.seriesRef, p.chapterLabel, p.workHidden]));
      if (key === presenceKey) return;
      presenceKey = key;
      if (ctx.active()) render();
    }).catch(() => {}).finally(() => { request = null; });
    return request;
  }
  const pace = createPresencePace({ every: 5_000, ask: () => (ctx.active() && !document.hidden ? refreshPresence() : null) });
  const onVisibility = () => { if (!document.hidden && ctx.active()) { void refreshPresence(); refreshRooms(); } };
  const onNet = () => { if (ctx.active()) render(); };
  let unsubscribe = null;
  let entered = false;

  return {
    show() {
      build();
      thread?.wake();
      render();
      if (!entered && !thread) { entered = true; reveal(built.side.children); }
      void refreshPresence();
      refreshRooms();
      document.removeEventListener('visibilitychange', onVisibility);
      document.addEventListener('visibilitychange', onVisibility);
      wideMq.addEventListener?.('change', onWide);
      infoMq.addEventListener?.('change', onInfoWidth);
      globalThis.addEventListener?.('online', onNet);
      globalThis.addEventListener?.('offline', onNet);
      unsubscribe ??= store.subscribe?.(() => { refreshRooms(); if (ctx.active()) render(); }) ?? null;
      pace.start();
    },
    hide() {
      ctx.moments?.rest();
      pace.stop();
      document.removeEventListener('visibilitychange', onVisibility);
      wideMq.removeEventListener?.('change', onWide);
      infoMq.removeEventListener?.('change', onInfoWidth);
      globalThis.removeEventListener?.('online', onNet);
      globalThis.removeEventListener?.('offline', onNet);
      unsubscribe?.();
      unsubscribe = null;
      // صفحة أخرى فُتحت فوق محادثة الجوال: لا تبقى معلقة فوقها
      if (thread && !wide()) { thread.destroy()?.remove(); thread = null; current = null; }
    },
    /** فُتح شيء من المحادثة ويُرجع منه إليها: تنام مكانها، و`show` يوقظها كما تُركت. */
    sleep({ until = null } = {}) {
      const kept = thread;
      thread = null;
      this.hide();
      thread = kept;
      thread?.sleep(until);
    },
    /** المجلس أو رسالة بعينها (إشعار، رابط، «آخر ما صار»). */
    open: (focus) => select(SERVER_ROOM, { focus }),
    /** من إشعار: القسم الصحيح ثم الرسالة بعينها. */
    openAtMessage(focus, conv = SERVER_ROOM) { ctx.goChats(); select(conv, { focus }); },
    /** محادثة صديق من ملفه. */
    openWith(userId) { if (!store.can.direct) return; ctx.goChats(); select(store.direct(userId)); },
    recommendTo(userId) { if (store.can.direct) { this.openWith(userId); send.pickWork(store.direct(userId)); } else send.pickWork(null, { user: userId }); },
    roomWith(userId) { if (store.can.direct) { this.openWith(userId); send.pickWork(store.direct(userId), { room: true }); } else send.pickWork(null, { user: userId, room: true }); },
    canDirect: () => store.can.direct,
    recommend: send.recommend,
    /** «اللحظة» من داخل المشغّل: الوجهة اختيرت هناك، والرسالة من المخزن نفسه. */
    deliver: (to, payload) => store.recommend(to, payload),
    /** لمن تُرسل اللحظة: المجموعات ثم الأصدقاء، بشكل قائمة أصدقاء المشغّل نفسها (`kind: group` لمجموعة). */
    targets: () => [
      ...store.conversations().filter((c) => c.kind !== 'direct').map((c) => ({ userId: c.id, displayName: bits.convName(c), kind: 'group', avatar: c.avatarKey ? bits.mediaUrl(c.avatarKey) : null })),
      ...kit.friendIds().map((u) => ({ userId: u, displayName: kit.nameOf(u), avatar: bits.avatarOf(u) })),
    ],
    placeOf: (ref) => ctx.placeOf?.(ref) ?? null,
    openRoom: send.openRoom,
    activity, notices, icons: ACTION_ICON, workCard: bits.workCard,
    close,
    isOpen: () => Boolean(thread && !wide()),
    wide,
    onChange(tables) {
      activity.onChange(tables);
      if (tables.includes('together_invites')) refreshRooms();
      if (store.relevant && !store.relevant(tables)) return;
      offerNewest();
      // الاسم والصورة نادرًا ما يتغيران: كل العقد تُبنى من جديد
      if (tables.includes('profiles') || tables.includes('accounts')) { rowCache.clear(); thread?.forgetPeople(); if (built) delete built.info.dataset.sig; }
      if (ctx.active()) render();
    },
    render,
  };
}
