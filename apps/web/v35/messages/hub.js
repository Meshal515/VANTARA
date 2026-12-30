/**
 * الأصدقاء: المحادثات كلها في مكان واحد.
 *
 * الجوال: قائمة، والمحادثة شاشة كاملة فوقها يطير إليها وجه صاحبها. من 700px: القائمة عمود والمحادثة بجانبها.
 * ومن 1360px: ومعها عمود ثالث لصاحب المحادثة أو أعضائها. القائمة والمحادثة تقرآن من طبقة البيانات (store.js)
 * وحدها، ولا تُعاد إلا عقدة تغيّر ما فيها.
 */
import { createPresencePace } from '../presence-pace.js';
import { DUR, EASE, reduced, reveal, run } from '../motion-system.js';
import { dayLabel, clockTime, el, people, shortAgo } from '../social-kit.js';
import { button, createBits, goMark, shortTitle } from './bits.js';
import { createPickers } from './pickers.js';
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
  const pick = createPickers({ ctx, store, kit, bits, openConversation: (id) => select(id) });
  const wide = () => wideMq.matches;

  // ───────────────────────── القائمة ─────────────────────────

  /** ما يشاهده ويقرؤه أصدقاؤك الآن: المشهد نفسه، ووجه صاحبه يطل منه. */
  function nowRail() {
    const live = presence.filter((p) => p.userId !== kit.me() && p.status === 'READING').map((p) => [p, bits.liveWork(p.userId)]).filter(([, w]) => w);
    if (!live.length) return null;
    const rail = el('div', `ms-now${live.length === 1 ? ' is-one' : ''}`);
    rail.setAttribute('aria-label', 'الآن');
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
      if (s.icon) line.insertAdjacentHTML('beforeend', bits.icon(s.icon, { size: 15 }));
      line.append(el('bdi', null, s.text));
    } else line.textContent = c.kind === 'direct' ? 'ابدأ الكلام' : `${c.memberIds.length} أعضاء`;
    bottom.append(line);
    if (c.unread) { const n = el('span', 'ms-unread', c.unread > 99 ? '99+' : String(c.unread)); n.setAttribute('aria-label', `${c.unread} غير مقروءة`); bottom.append(n); }
    copy.append(top, bottom);
    b.append(bits.convFace(c, 56), copy);
    // آخر ما وصل عمل أو صورة: يظهر نفسه لا اسمه وحده
    if (c.last?.work && !typists.length) b.append(bits.cover(c.last.work, `ms-row-art ms-row-art--${/^cinema:/.test(c.last.work.ref ?? '') ? 'cinema' : 'soft'}`));
    return b;
  }
  const rowSig = (c) => JSON.stringify([bits.convName(c), c.avatarKey, c.unread, c.last?.id, c.last?.body, c.last?.deleted, c.last && when(c.last.at), store.typing(c.id), c.id === current && wide(), c.id !== current && drafts.get(c.id), c.kind === 'direct' ? bits.stateOf(c.with).tone : c.memberIds.length]);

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
    if (start) { start.hidden = !store.can.direct; start.onclick = () => pick.start(); }
  }

  function renderSide() {
    const list = store.conversations();
    const nodes = [];
    const rail = cached('now', JSON.stringify(presence.filter((p) => p.status === 'READING').map((p) => [p.userId, p.seriesRef, p.seriesTitle, p.chapterLabel, p.workHidden, kit.nameOf(p.userId)])), () => nowRail() ?? el('div', 'ms-now-none'));
    nodes.push(rail);
    for (const c of list) nodes.push(cached(c.id, rowSig(c), () => row(c)));
    if (list.length < 2 && !store.can.direct) nodes.push(cached('soon', '1', () => el('p', 'ms-none', 'المحادثات الخاصة والمجموعات تحتاج تحديث الخادم.')));
    const open = store.joinable();
    if (open.length) {
      nodes.push(cached('open-head', '1', () => el('h2', 'ms-side-head', 'مجموعات تقدر تدخلها')));
      for (const g of open) nodes.push(cached(g.id, JSON.stringify([g.name, g.memberIds.length, 'open']), () => {
        const box = el('div', 'ms-row ms-row--open');
        const copy = el('span', 'ms-row-copy');
        const line = el('span', 'ms-row-line');
        line.append(el('bdi', null, g.about || `${g.memberIds.length} أعضاء`));
        copy.append(el('bdi', 'ms-row-name', g.name), line);
        const join = button('ms-join', '', `ادخل ${g.name}`, () => { store.join(g.id); select(g.id); });
        join.textContent = 'ادخل';
        box.append(bits.convFace(g, 56), copy, join);
        return box;
      }));
    }
    place(built.side, nodes);
  }

  function renderInfo() {
    const c = store.conversations().find((x) => x.id === current);
    const show = Boolean(c && wide() && infoMq.matches && infoOpen);
    built.root.classList.toggle('has-info', show);
    ctx.page?.classList.toggle('has-info', show);
    built.info.hidden = !show;
    if (!show) return built.info.replaceChildren();
    const sig = JSON.stringify([c.id, bits.convName(c), c.avatarKey, c.memberIds, c.last?.work?.ref, c.kind === 'direct' ? bits.stateLine(c.with) : c.memberIds.map((u) => bits.stateOf(u).tone)]);
    if (built.info.dataset.sig === sig) return;
    const swap = built.info.dataset.conv && built.info.dataset.conv !== c.id;
    built.info.dataset.sig = sig;
    built.info.dataset.conv = c.id;
    const body = pick.info(c);
    built.info.replaceChildren(body);
    if (swap) run(body, [{ opacity: 0 }, { opacity: 1 }], { duration: DUR.enter, easing: EASE.enter });
  }
  function toggleInfo() {
    if (!wide() || !infoMq.matches) { const c = store.conversations().find((x) => x.id === current); if (c) pick.openInfo(c); return; }
    infoOpen = !infoOpen;
    renderInfo();
    if (infoOpen) run(built.info.firstElementChild, [{ opacity: 0, transform: 'translate3d(-16px, 0, 0)' }, { opacity: 1, transform: 'none' }], { duration: DUR.enter, easing: EASE.enter });
  }

  function render() {
    build();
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
      onBack: () => close(), onInfo: toggleInfo, onForward: (m) => pick.forward(m),
      onPickWork: (note, done) => pick.work(current, note, done),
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
  const onVisibility = () => { if (!document.hidden && ctx.active()) void refreshPresence(); };
  let unsubscribe = null;
  let entered = false;

  return {
    show() {
      build();
      render();
      if (!entered && !thread) { entered = true; reveal(built.side.children); }
      void refreshPresence();
      document.removeEventListener('visibilitychange', onVisibility);
      document.addEventListener('visibilitychange', onVisibility);
      wideMq.addEventListener?.('change', onWide);
      infoMq.addEventListener?.('change', onInfoWidth);
      unsubscribe ??= store.subscribe?.(() => { if (ctx.active()) render(); }) ?? null;
      pace.start();
    },
    hide() {
      pace.stop();
      document.removeEventListener('visibilitychange', onVisibility);
      wideMq.removeEventListener?.('change', onWide);
      infoMq.removeEventListener?.('change', onInfoWidth);
      unsubscribe?.();
      unsubscribe = null;
      // صفحة أخرى فُتحت فوق محادثة الجوال: لا تبقى معلقة فوقها
      if (thread && !wide()) { thread.destroy()?.remove(); thread = null; current = null; }
    },
    /** المجلس أو رسالة بعينها (إشعار، رابط، «آخر ما صار»). */
    open: (focus) => select(SERVER_ROOM, { focus }),
    /** محادثة صديق من ملفه. */
    openWith: (userId) => (store.can.direct ? select(store.direct(userId)) : null),
    canDirect: () => store.can.direct,
    close,
    isOpen: () => Boolean(thread && !wide()),
    wide,
    onChange(tables) {
      if (store.relevant && !store.relevant(tables)) return;
      // الاسم والصورة نادرًا ما يتغيران: كل العقد تُبنى من جديد
      if (tables.includes('profiles') || tables.includes('accounts')) { rowCache.clear(); thread?.forgetPeople(); if (built) delete built.info.dataset.sig; }
      if (ctx.active()) render();
    },
    render,
  };
}
