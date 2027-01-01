/**
 * VANTARA Together — الواجهة: الدعوة بالأفاتارات، بطاقة الشات، الأفاتارات داخل
 * شريط المشغّل/القارئ، لوحة الغرفة، والتنبيهات.
 *
 * لا رموز ولا أرقام يراها أحد: تضغط على أفاتارات من تريد ثم «أرسل»، فتصل بطاقة
 * لمن اخترتهم في المجلس. «دخول» يفتح نفس الحلقة/الفصل عندك من سيرفرك، فإن كانت
 * الغرفة بدأت تدخل على طول عند الثانية الحالية، وإلا «جاري التجهيز» ثم «جاهز».
 *
 * جلسة واحدة نشطة في كل وقت (`session`). المشغّل والقارئ يسألانها: هل أنا في
 * غرفة لهذا المحتوى؟ ويربطان أنفسهما بها.
 */

import { DUR } from './motion-system.js';
import { glyph } from './icons.js';
import { identityFor } from '../lib/identity.js';
import { createRoom, joinRoom, roomInfo } from '../lib/together/room.js';
import { clockLabel, memberPosition } from '../lib/together/sync.js';
import { isNative, desktopPlugin } from '../pwa/platform.js';
import { ACTION_ICON, shortTitle, toPeople } from './messages/bits.js';
import { countLabel } from './plural.js';
import { mediaKind, resolveArt } from '../lib/together/art.js';
import { tagWork } from '../lib/removed-works.js';
import { displayName } from './works.js';

const el = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined && text !== null) n.textContent = text;
  return n;
};
const button = (cls, html, run, label) => {
  const b = el('button', cls);
  b.type = 'button';
  b.innerHTML = html;
  if (label) b.setAttribute('aria-label', label);
  b.onclick = run;
  return b;
};

/** نوع الغرفة كما يظهر في بطاقة الشات وعنوان اللوحة. */
/**
 * وسائط الدعوة من حالة الغرفة نفسها (المفتاح يحمل مرجع العمل والحلقة):
 * `anime:154587#5` · `cinema:tt0903747:2#3` · `manga:<ref>#12`.
 */
export function mediaFromRoom(info) {
  const m = info?.state?.media ?? info?.media ?? null;
  const at = m?.key?.lastIndexOf('#') ?? -1;
  if (!m || at < 0 || !['anime', 'cinema', 'manga'].includes(m.kind)) return null;
  const prefix = m.key.slice(0, at);
  const n = Number(m.key.slice(at + 1));
  const title = String(m.label ?? '').split(' — ')[0] || null;
  if (m.kind === 'manga') return { kind: 'manga', key: m.key, label: m.label, seriesRef: prefix.replace(/^manga:/, ''), title, chapter: Number.isFinite(n) ? n : null };
  const season = m.kind === 'cinema' ? Number(prefix.split(':')[2]) || null : null;
  return { kind: m.kind, key: m.key, label: m.label, seriesRef: prefix, title, episode: Number.isFinite(n) ? n : null, ...(season ? { season, format: 'series' } : {}) };
}

/** اسم مصدر الصديق كما يُقرأ: نسخة أقدم ترسل معرّف الإضافة الداخلي. اسم سيرفر الفيديو يبقى كما هو. */
export const sourceName = (source) => (source ? displayName(source, null) : null);

export function kindLabel(media, mode) {
  const reading = media?.kind === 'manga';
  const verb = reading ? 'قراءة معًا' : 'مشاهدة معًا';
  return `${verb} · ${mode === 'free' ? 'منفصلة' : 'متزامنة'}`;
}

/** حالة شخص بكلمات المستخدم. */
export function stateLabel(state, kind = 'anime') {
  const reading = kind === 'manga';
  switch (state) {
    case 'preparing': return reading ? 'جاري تجهيز الفصل…' : 'جاري تجهيز الحلقة…';
    case 'ready': return 'جاهز';
    case 'playing': return reading ? 'يقرأ' : 'يشاهد';
    case 'paused': return 'متوقف';
    case 'buffering': return 'يحمّل…';
    case 'failed': return 'تعذّر السيرفر';
    default: return '';
  }
}

/** تنبيه قصير لتغيّر حالة غيرك. null = لا يستحق تنبيهًا. */
/** مهلة السماح قبل إعلان «طلع» (WT8): الرجوع خلالها لا يُعلن شيئًا. */
export const LEFT_GRACE_MS = 8000;

export function statusToast(msg, kind = 'anime') {
  const name = msg?.name || 'صديق';
  if (msg?.state === 'playing') return kind === 'manga' ? `${name} بدأ القراءة` : `اشتغل الفيديو عند ${name}`;
  if (msg?.state === 'failed') return `تعذّر تشغيل السيرفر عند ${name}${msg.source ? ` (${sourceName(msg.source)})` : ''}`;
  if (msg?.state === 'ready') return `${name} جاهز`;
  return null;
}

/** «صفحة 12 · الفصل 110» أو «12:04» لموقع شخص في اللوحة. */
export function positionLabel(member, media, serverNow) {
  if (member?.pos == null) return '';
  if (media?.kind === 'manga') {
    const chapter = /#([^#]+)$/.exec(member.mediaKey ?? '')?.[1] ?? null;
    return `صفحة ${Math.floor(member.pos) + 1}${chapter ? ` · الفصل ${chapter}` : ''}`;
  }
  return clockLabel(memberPosition(member, serverNow));
}

/** 3 أفاتارات ثم «+N». */
export function stripPeople(roster, max = 3) {
  const people = [...roster].sort((a, b) => Number(b.host) - Number(a.host) || a.joinedAt - b.joinedAt);
  return { shown: people.slice(0, max), more: Math.max(0, people.length - max) };
}

/** بعدها لا غرفة تبقى مفتوحة: يُعرض أنها انتهت بلا سؤال. القائمة (hub.js) تسأل خلالها وحدها. */
export const ROOM_LIFE_MS = 12 * 3_600_000;

/**
 * @param {{
 *   sync: any,
 *   baseUrl: () => string,
 *   friends: () => Array<{userId: string, displayName: string, avatarKey: string|null}>,
 *   avatarNode: (person: any, size: number) => HTMLElement,
 *   openSheet: (build: (body: HTMLElement) => any, opts?: any) => void,
 *   closeSheet: () => void,
 *   toast: (text: string) => void,
 *   openMedia: (media: any, session: any) => void,
 *   joinRoomImpl?: typeof joinRoom,
 *   createRoomImpl?: typeof createRoom,
 *   roomInfoImpl?: typeof roomInfo,
 *   resolveArtImpl?: typeof resolveArt,
 * }} deps
 */
export function createTogether(deps) {
  const join = deps.joinRoomImpl ?? joinRoom;
  const create = deps.createRoomImpl ?? createRoom;
  const rawInfo = deps.roomInfoImpl ?? roomInfo;
  // CH3: كل رسم للمحادثة كان يطلق roomInfo لكل بطاقة دعوة. حالة الغرفة تُحفظ 30 ث لكل رمز (والفشل لا يُحفظ)
  const infoCache = new Map();
  const INFO_TTL_MS = 30_000;
  const cachedInfo = (opts) => {
    const hit = infoCache.get(opts.code);
    if (hit && Date.now() - hit.at < INFO_TTL_MS) return hit.promise;
    const promise = Promise.resolve().then(() => rawInfo(opts));
    infoCache.set(opts.code, { at: Date.now(), promise });
    promise.catch(() => { if (infoCache.get(opts.code)?.promise === promise) infoCache.delete(opts.code); });
    if (infoCache.size > 200) infoCache.delete(infoCache.keys().next().value);
    return promise;
  };
  const token = () => deps.sync.authorizationHeader?.replace(/^Bearer\s+/i, '') ?? null;
  const OVER_KEY = 'vantara.together.over.v1';
  const over = new Set((() => { try { return JSON.parse(localStorage.getItem(OVER_KEY) ?? '[]'); } catch { return []; } })());
  function rememberOver(code) {
    over.add(code);
    try { localStorage.setItem(OVER_KEY, JSON.stringify([...over].slice(-200))); } catch { /* بلا تخزين: يُسأل عنها مرة في كل فتحة */ }
  }
  const isOver = (row) => over.has(row.code) || (row.created_at > 0 && Date.now() - row.created_at > ROOM_LIFE_MS);
  const listeners = new Set();
  let session = null;
  // القارئ والمشغّل شاشات فوق الواجهة لها أوراقها وتنبيهاتها: ما يُفتح يظهر في الشاشة الظاهرة
  const surfaces = [];
  const ui = () => surfaces.at(-1) ?? deps;
  const playerOnScreen = () => typeof document !== 'undefined' &&
    (document.documentElement?.classList?.contains('pwa-playing') || !!document.querySelector('.desktop-player'));

  const emit = () => { for (const fn of listeners) try { fn(session); } catch { /* */ } };
  const personOf = (r) => ({ userId: r.userId, displayName: r.name, avatarKey: r.avatarKey });
  /** صديق بمعرّفه (للمدعوين الذين لم يدخلوا بعد). */
  function personById(userId) {
    const f = deps.friends?.().find((x) => x.userId === userId);
    const identity = identityFor(userId);
    return { userId, displayName: f?.displayName || identity?.displayName || 'صديق', avatarKey: f?.avatarKey || identity?.avatar || null };
  }

  /** كبسولة صغيرة أعلى الشاشة: وجه الشخص ينزلق مع «دحمي دخل»، ثم تختفي وحدها. */
  function pop(person, text, tone = '') {
    if (typeof document === 'undefined' || !document.body) return ui().toast(text);
    const box = el('div', `tg-pop${tone ? ` is-${tone}` : ''}`);
    box.setAttribute('role', 'status');
    if (person) box.append(deps.avatarNode(person, 24));
    box.append(el('span', null, text));
    // اثنان دخلا في اللحظة نفسها: لكلٍّ سطره (أول سطر فارغ)، لا واحد فوق الآخر
    const taken = new Set([...document.querySelectorAll('.tg-pop')].map((n) => n.style.getPropertyValue('--tg-line')));
    let line = 0;
    while (taken.has(String(line))) line += 1;
    box.style.setProperty('--tg-line', String(line));
    document.body.append(box);
    requestAnimationFrame(() => box.classList.add('is-in'));
    // يُزال بعد خروجه كاملًا: نفس رمز المدة في CSS (var(--motion-enter))
    setTimeout(() => { box.classList.remove('is-in'); setTimeout(() => box.remove(), DUR.enter); }, 2400);
  }
  const personByName = (s, name) => {
    const r = s.room.roster.find((x) => x.name === name);
    return r ? personOf(r) : { displayName: name, avatarKey: null };
  };

  function start(code, media, mode, invited = null) {
    leave();
    const room = join({ baseUrl: deps.baseUrl(), code, getToken: token });
    const s = { code, media, mode, room, invited, strips: new Set(), offs: [], art: null };
    session = s;
    // فن شاشة الغرفة يُجهَّز من الآن، فيصل للمشغّل الأصلي جاهزًا عند التسليم
    const artOf = deps.resolveArtImpl ?? (typeof window !== 'undefined' ? resolveArt : null);
    if (artOf && media && media.kind !== 'manga') void artOf(media).then((a) => { s.art = a; }).catch(() => {});
    const kind = () => (s.room.timeline?.media ?? s.media)?.kind ?? 'anime';
    // «طلع» بعد مهلة سماح: انقطاع لحظي (تبدّل شبكة) ثم رجوع لا يُعلن «طلع» ثم «دخل» عند الجميع (WT8)
    const pendingLeft = new Map();
    s.offs.push(() => { for (const t of pendingLeft.values()) clearTimeout(t); pendingLeft.clear(); });
    s.offs.push(room.on('joined', (m) => {
      // بالمعرّف لا بالاسم: صديقان باسم واحد كان دخول أحدهما يبتلع خروج الآخر
      const who = m.userId ?? m.name;
      const back = pendingLeft.get(who);
      if (back) { clearTimeout(back); pendingLeft.delete(who); return; }
      pop({ displayName: m.name, avatarKey: m.avatarKey ?? null }, `${m.name} دخل`, 'in');
    }));
    s.offs.push(room.on('left', (m) => {
      if (m.kicked) { pop(personByName(s, m.name), `المضيف أخرج ${m.name}`); return; }
      const who = m.userId ?? m.name;
      clearTimeout(pendingLeft.get(who));
      const person = personByName(s, m.name);
      pendingLeft.set(who, setTimeout(() => { pendingLeft.delete(who); if (session === s) pop(person, `خرج ${m.name}`); }, LEFT_GRACE_MS));
    }));
    // «اشتغل الفيديو عند X» مرة لكل شخص في كل حلقة، لا مع كل استئناف أو تحميل (WT1)
    const announced = new Set();
    s.offs.push(room.on('status', (m) => {
      if (m.userId === room.me) return;
      if (m.state === 'playing') {
        const once = `${m.userId}|${room.timeline?.media?.key ?? ''}`;
        if (announced.has(once)) return;
        announced.add(once);
      }
      const text = statusToast(m, kind());
      if (text) pop(personByName(s, m.name), text, m.state === 'failed' ? 'bad' : m.state === 'playing' ? 'ok' : '');
    }));
    s.offs.push(room.on('host', (id) => { if (id === room.me) ui().toast('صرت المضيف'); }));
    s.offs.push(room.on('connection', (c) => {
      paintStrips();
      if (c === 'full') ui().toast('الغرفة ممتلئة');
      else if (c === 'gone') ui().toast('انتهت الغرفة');
      else if (c === 'uninvited') ui().toast('هذه الغرفة لأشخاص محددين');
      else if (c === 'replaced') ui().toast('دخلت الغرفة من جهاز ثاني');
      else if (c === 'kicked') ui().toast('المضيف أخرجك من الغرفة');
      // الخادم ألغى الجلسة أو الجهاز (4007): كان يبقى داخل غرفة ميتة بلا كلمة
      else if (c === 'revoked') ui().toast('انتهت جلستك على هذا الخادم. ادخل حسابك من جديد لتكمل معهم');
      if (['full', 'gone', 'uninvited', 'replaced', 'kicked', 'revoked'].includes(c)) leave();
    }));
    s.offs.push(room.on('room', (r) => { s.mode = r.mode; paintStrips(); }));
    s.offs.push(room.on('roster', paintStrips));
    // Timeline media contains only key/kind/label; retain the invitation's launch routing.
    s.offs.push(room.on('state', ({ state }) => {
      if (!state?.media) return;
      // المضيف نقل الغرفة لعمل آخر (موسم ثانٍ): مرجع العمل وفنّه يتبعانه، وغرفة الكمبيوتر تُعرض للموسم الجديد
      const next = s.media?.seriesRef && s.media.kind !== 'manga' ? mediaFromRoom({ media: state.media }) : null;
      if (next && next.seriesRef !== s.media.seriesRef) {
        s.media = next;
        s.art = null;
        if (artOf) void artOf(next).then((a) => { if (s.media === next) s.art = a; }).catch(() => {});
        if (session === s) presentDesktopRoom(s, next);
        return;
      }
      s.media = { ...s.media, ...state.media };
    }));
    emit();
    return s;
  }

  /**
   * الغرفة أولًا على ويندوز (قرار المالك 14 نوفمبر): الدخول من أي مكان (إنشاء الغرفة، بطاقة المجلس، الإشعار) يفتح
   * شاشة الغرفة قبل السيرفر، و«اختر السيرفر» منها يفتح الورقة. false = ليس ويندوز أو مانجا (الطريق القديم).
   */
  function presentDesktopRoom(joined, media) {
    const desktop = desktopPlugin('AnimeEngine');
    if (!desktop?.presentRoom || !media || media.kind === 'manga') return false;
    desktop.presentRoom({ together: { hub: api, session: joined, mediaPrefix: media.seriesRef }, media,
      chooseServer: () => { if (session === joined) deps.openMedia(media, joined); } });
    return true;
  }

  // explicit: المستخدم ضغط «اطلع من الغرفة» (لا طرد ولا انتقال لغرفة أخرى): تُرسل «bye» فتنتقل الاستضافة فورًا
  function leave(explicit = false) {
    if (!session) return;
    const s = session;
    session = null;
    for (const off of s.offs) off();
    if (explicit && typeof s.room.leave === 'function') s.room.leave();
    else s.room.close();
    for (const node of s.strips) node.replaceChildren();
    emit();
  }

  // ───────────── الدعوة: اضغط على الأفاتارات ثم «أرسل» ─────────────

  // roomFirst=false: الدعوة من داخل مشغّل يعمل أصلًا (ويندوز)، فالغرفة تُربط به كما هو بلا شاشة غرفة قبل السيرفر
  // invited/invitedLabel: الغرفة فُتحت من محادثة، فمدعووها معروفون. adjust: الحلقة تُغيَّر من الورقة (فُتحت بلا صفحة العمل)
  function openInvite(media, { onStarted = null, roomFirst = true, invited = null, invitedLabel = '', everyone: all = false, adjust = false, scene = null, onInvited = null } = {}) {
    const picked = new Set(invited ?? []);
    let everyone = all;
    let mode = 'sync';
    ui().openSheet((body) => {
      body.classList.add('tg-sheet');
      const reading = media.kind === 'manga';
      const head = el('div', 'tg-head');
      head.append(el('h3', null, reading ? 'غرفة قراءة معًا' : 'غرفة مشاهدة معًا'), el('p', null, 'جلسة تبدأ الآن، وتنتهي حين تخرجون.'));
      const art = tagWork(el('div', `tg-stage${media.kind === 'cinema' ? ' tg-stage--cinema' : reading && media.cover ? ' tg-stage--book' : ''}`), media.seriesRef);
      const wide = media.backdrop ?? media.banner ?? null;
      const shot = el('span', `tg-stage-art${wide ? '' : ' is-cover'}`);
      if (scene) { shot.classList.remove('is-cover'); shot.append(scene); }
      else if (wide || media.cover) { const img = new Image(); img.alt = ''; img.onerror = () => { if (media.cover && img.src !== media.cover) { shot.classList.add('is-cover'); img.src = media.cover; } else img.remove(); }; img.src = wide ?? media.cover; shot.append(img); }
      const what = el('div', 'tg-stage-copy');
      const title = el('bdi', 'tg-stage-title', shortTitle(media.title ?? media.label));
      const unit = el('span', 'tg-stage-unit', media.episodeTitle ? [media.unit, media.episodeTitle].filter(Boolean).join(' · ') : media.unit ?? (media.label ?? '').split(' — ').slice(1).join(' — '));
      what.append(title, unit);
      art.append(shot, what);
      // المانجا كتاب: غلافها كاملًا واسمها بجانبه، كبطاقة ترشيحها. كان مكانها ضبابًا من ألوان الغلاف
      if (reading && media.cover) { const book = new Image(); book.alt = ''; book.className = 'tg-stage-book'; book.onerror = () => { book.remove(); art.classList.remove('tg-stage--book'); }; book.src = media.cover; shot.after(book); }
      // فُتحت بلا صفحة العمل: الرقم من آخر مكانك، ويُصحَّح هنا
      if (adjust && media.format !== 'movie') {
        const step = (by) => {
          const key = reading ? 'chapter' : 'episode';
          const n = Math.max(1, Number(media[key] ?? 1) + by);
          media = { ...media, [key]: n, key: media.key.replace(/#[^#]*$/, `#${n}`), unit: reading ? `الفصل ${n}` : media.season ? `الموسم ${media.season} · الحلقة ${n}` : `الحلقة ${n}` };
          media.label = `${media.title} — ${media.unit}`;
          unit.textContent = media.unit;
        };
        const steps = el('div', 'tg-steps');
        steps.append(button('tg-step', glyph('plus', { size: 20 }), () => step(1), 'التالي'), button('tg-step', glyph('minus', { size: 20 }), () => step(-1), 'السابق'));
        art.append(steps);
      }

      const grid = el('div', 'tg-people');
      const faces = [];
      const everyoneBtn = el('button', 'tg-person');
      everyoneBtn.type = 'button';
      const allFace = el('span', 'avatar-letter tg-all');
      allFace.innerHTML = glyph('users', { size: 24 });
      everyoneBtn.append(allFace, el('span', null, 'الكل'));
      grid.append(everyoneBtn);
      for (const f of deps.friends()) {
        const b = el('button', 'tg-person');
        b.type = 'button';
        b.dataset.user = f.userId;
        b.append(deps.avatarNode(f, 58), el('span', null, f.displayName));
        b.onclick = () => {
          everyone = false;
          picked.has(f.userId) ? picked.delete(f.userId) : picked.add(f.userId);
          paint();
        };
        faces.push(b);
        grid.append(b);
      }
      everyoneBtn.onclick = () => {
        everyone = !everyone;
        picked.clear();
        paint();
      };

      const modes = el('div', 'tg-modes');
      const modeBtn = (value, title, hint) => {
        const b = el('button', 'tg-mode');
        b.type = 'button';
        b.dataset.mode = value;
        b.append(el('b', null, title), el('span', null, hint));
        b.onclick = () => { mode = value; paint(); };
        return b;
      };
      modes.append(
        modeBtn('sync', 'متزامنة', reading ? 'كلكم على صفحة واحدة' : 'تشغيل وإيقاف واحد للجميع'),
        modeBtn('free', 'منفصلة', 'كل واحد بوقته، وترون أين وصلتم'),
      );

      const send = el('button', 'btn btn-primary btn-block tg-send');
      send.type = 'button';
      send.onclick = async () => {
        // المدعوون من محادثة هم أعضاؤها بأسمائهم: «*» تفتح الغرفة لكل من في الخادم
        const invitees = everyone ? '*' : [...picked];
        if (!everyone && !picked.size) return;
        send.disabled = true;
        try {
          const code = await create({ baseUrl: deps.baseUrl(), token: token(), invite: invitees, mode, media });
          deps.sync.enqueue('together.invite', { code, invitees, mode, media });
          onInvited?.({ code, invitees, mode, media });
          ui().closeSheet();
          ui().toast(`فُتحت الغرفة. الدعوة عند ${invitedLabel || (everyone ? 'الجميع' : picked.size === 1 ? deps.friends().find((f) => picked.has(f.userId))?.displayName : countLabel(picked.size, 'person'))}`);
          start(code, media, mode, everyone ? deps.friends().map(f => f.userId) : invitees);
          // ويندوز: من صفحة العمل → شاشة الغرفة قبل السيرفر. من داخل المشغّل (سيرفر شغّال أصلًا) → يكمل كما هو.
          if (onStarted && !roomFirst) onStarted(session);
          else if (!presentDesktopRoom(session, media)) { if (onStarted) onStarted(session); else deps.openMedia(media, session); }
        } catch (error) {
          send.disabled = false;
          ui().toast(error?.status === 401 ? 'انتهت جلستك. سجّل دخولك من جديد' : 'لم تُفتح الغرفة. تحقق من الاتصال وأعد المحاولة');
        }
      };

      const paint = () => {
        everyoneBtn.classList.toggle('is-on', everyone);
        for (const b of faces) b.classList.toggle('is-on', everyone || picked.has(b.dataset.user));
        for (const b of modes.children) b.classList.toggle('is-on', b.dataset.mode === mode);
        const count = everyone ? deps.friends().length : picked.size;
        send.disabled = count === 0;
        send.innerHTML = `${ACTION_ICON.room}<span>${count ? `افتح الغرفة مع ${everyone ? 'الجميع' : toPeople(count)}` : 'اختر من تدعو'}</span>`;
      };
      const guests = el('div', 'tg-guests');
      if (invited) {
        const faces3 = el('span', 'tg-guest-faces');
        for (const u of invited.slice(0, 4)) faces3.append(deps.avatarNode(personById(u), 40));
        guests.append(faces3, el('span', null, `تُدعى ${invitedLabel}${invited.length > 1 ? ` · ${countLabel(invited.length, 'person')}` : ''}`));
      } else guests.append(el('h4', 'tg-label', 'من تدعو؟'), grid);
      const foot = el('div', 'tg-foot');
      foot.append(send);
      body.append(head, art, guests, el('h4', 'tg-label', 'كيف؟'), modes, foot);
      if (!deps.friends().length) guests.append(el('p', 'tg-empty', 'لا أحد في خادمك غيرك بعد.'));
      paint();
    });
  }

  // ───────────── بطاقة الدعوة في المجلس ─────────────

  function card(row) {
    const media = (() => { try { return JSON.parse(row.media_json); } catch { return null; } })();
    const reading = media?.kind === 'manga';
    const wrap = tagWork(el('div', `tg-card tg-card--${media?.kind ?? 'anime'}`), media?.seriesRef, media?.key?.split('#')[0]);
    // الرأس: نوع الغرفة وحالتها الحية (مباشر / يتجهّزون / انتهت)
    const top = el('div', 'tg-card-top');
    const icon = el('span', 'tg-card-icon');
    icon.innerHTML = glyph(reading ? 'manga' : 'anime', { size: 16 });
    const kind = el('span', 'tg-card-kind', `${mediaKind(media)} · ${kindLabel(media, row.mode)}`);
    const live = el('span', 'tg-live', '…');
    top.append(icon, kind, live);
    // غلاف العمل بجانب العنوان
    const body = el('div', 'tg-card-body');
    const cover = el('span', 'tg-card-cover');
    const coverUrl = media?.cover ?? deps.sync.rows?.('works', (w) => w.series_ref === media?.seriesRef)?.[0]?.cover_url ?? null;
    if (coverUrl) {
      const img = new Image();
      img.alt = '';
      img.loading = 'lazy';
      img.src = coverUrl;
      img.onerror = () => cover.classList.add('is-empty');
      cover.append(img);
    } else cover.classList.add('is-empty');
    // اسم العمل وحده في سطره كاملًا، والموسم والحلقة تحته: في سطر واحد كان الاسم اللاتيني يقلب ترتيبه فيُقص من أوله
    const [name, ...rest] = String(media?.label ?? 'دعوة').split(' — ');
    const title = el('div', 'tg-card-title');
    title.append(el('bdi', 'tg-card-name', media?.title ?? name));
    const place = media?.unit ?? rest.join(' — ');
    if (place) title.append(el('span', 'tg-card-unit', place));
    const who = el('div', 'tg-card-who');
    const people = el('div', 'tg-card-people');
    const status = el('span', 'tg-card-status');
    who.append(people, status);
    const enter = el('button', 'tg-enter');
    enter.type = 'button';
    enter.innerHTML = `${glyph('play', { size: 16 })}<span>دخول</span>`;
    const mine = row.host_id === deps.sync.user?.userId;
    let alive = null;
    enter.onclick = () => {
      if (alive === false) return;
      // في الغرفة أصلًا: نفس الجلسة، بلا إعادة اتصال
      if (session?.code === row.code) {
        // Clicking the current invitation must not reopen an active player.
        if(playerOnScreen()) openPanel();
        else deps.openMedia(session.media, session);
        return;
      }
      const s = start(row.code, media, row.mode);
      if (!presentDesktopRoom(s, media)) deps.openMedia(media, s);
    };
    const text = el('div', 'tg-card-text');
    text.append(title, who);
    body.append(cover, text);
    wrap.append(top, body, enter);
    const finish = () => {
      alive = false;
      wrap.classList.add('is-over');
      live.textContent = 'انتهت';
      status.textContent = mine ? 'غرفتك انتهت' : `غرفة ${personById(row.host_id)?.displayName ?? 'صديق'} انتهت`;
      enter.disabled = true;
      enter.querySelector('span').textContent = 'انتهت';
    };
    // الغرفة الفارغة تُغلق بعد نصف ساعة: دعوة قديمة أو رمز عُرف أنه انتهى لا يُسأل عنه الخادم. كانت كل دعوة في تاريخ المجموعة
    // تسأله عند كل دخول، ثم تنقلب من بطاقة كبيرة إلى سطر أمام العين
    if (isOver(row)) { finish(); return wrap; }
    // من لم يُدعَ للغرفة يرد الخادم عليه 403: البطاقة تبقى كما هي بلا خطأ صامت في الخلفية
    void cachedInfo({ baseUrl: deps.baseUrl(), token: token(), code: row.code }).catch(() => undefined).then((r) => {
      if (r === undefined) return;
      alive = r != null;
      if (!r) { rememberOver(row.code); finish(); return; }
      const started = Boolean(r.state?.started);
      wrap.classList.toggle('is-live', started && r.people.length > 0);
      live.textContent = !r.people.length ? 'فاضية' : started ? 'مباشر' : 'يتجهّزون';
      const { shown, more } = stripPeople(r.people.map((p) => ({ ...p, joinedAt: 0 })));
      people.replaceChildren(...shown.map((p) => {
        const f = el('span', 'tg-card-face');
        f.append(deps.avatarNode({ displayName: p.name, avatarKey: p.avatarKey }, 28));
        return f;
      }));
      if (more) { const m = el('span', 'tg-card-face tg-more', `+${more}`); m.dir = 'ltr'; people.append(m); }
      const names = r.people.slice(0, 2).map((p) => p.name).join('، ');
      status.textContent = !r.people.length
        ? 'لا أحد في الداخل الآن'
        : `${names}${r.people.length > 2 ? ` و${r.people.length - 2} غيرهم` : ''} ${started ? (reading ? 'يقرؤون الآن' : 'يشاهدون الآن') : 'يتجهّزون'}`;
      // داخل الغرفة أصلًا؟ لا «دخول» ثانية: الزر يفتحها كما هي
      if (session?.code === row.code) { enter.querySelector('span').textContent = 'أنت في الغرفة · افتحها'; wrap.classList.add('is-mine'); }
      else if (mine && !session) enter.querySelector('span').textContent = 'ارجع للغرفة';
    }).catch(() => { live.textContent = ''; });
    return wrap;
  }

  // ───────────── الأفاتارات في شريط المشغّل/القارئ ─────────────

  /** يملأ `host` بثلاثة أفاتارات و«+N»؛ يتحدّث وحده. الضغط يفتح لوحة الغرفة. */
  function mountStrip(host) {
    if (!session) return () => {};
    host.classList.add('tg-strip');
    session.strips.add(host);
    host.onclick = () => openPanel();
    paintStrip(host);
    const s = session;
    return () => s.strips.delete(host);
  }

  function paintStrips() {
    if (!session) return;
    for (const host of session.strips) paintStrip(host);
  }

  function paintStrip(host) {
    const roster = session?.room.roster ?? [];
    const { shown, more } = stripPeople(roster);
    const known = new Set([...host.querySelectorAll('[data-user]')].map((n) => n.dataset.user));
    const first = !host.querySelector('[data-user]');
    const nodes = shown.map((r) => {
      const node = el('span', `tg-face${r.state === 'failed' ? ' is-failed' : r.state === 'preparing' || r.state === 'buffering' ? ' is-busy' : ''}`);
      node.dataset.user = r.userId;
      node.append(deps.avatarNode(personOf(r), 26));
      // دخل الحين: ينزلق بنعومة في مكانه
      if (!first && !known.has(r.userId)) node.classList.add('is-new');
      return node;
    });
    if (more) {
      const m = el('span', 'tg-face tg-more', `+${more}`);
      m.dir = 'ltr';
      nodes.push(m);
    }
    const faces = el('span', 'tg-faces');
    faces.append(...nodes);
    host.replaceChildren(faces);
    const label = `في الغرفة ${roster.length} · ${connectionLabel(session?.room.status)} · افتح المشاركين`;
    host.setAttribute('aria-label', label);
    host.title = label;
    host.setAttribute('role', 'button');
    host.tabIndex = 0;
    host.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openPanel(); } };
  }

  // ───────────── لوحة الغرفة ─────────────

  function openPanel() {
    if (!session) return;
    const s = session;
    ui().openSheet((body) => {
      body.classList.add('tg-sheet');
      const head = el('div', 'tg-head');
      const media = s.room.timeline?.media ?? s.media;
      const titleRow = el('div', 'tg-head-row');
      titleRow.append(el('h3', null, kindLabel(media, s.room.info?.mode ?? s.mode)));
      const count = el('span', 'tg-live tg-live--on');
      titleRow.append(count);
      head.append(titleRow);
      const what = el('p', null, media?.label ?? '');
      what.dir = 'auto';
      head.append(what);
      const list = el('div', 'tg-list');
      const actions = el('div', 'tg-actions');
      body.append(head, list, actions);
      let confirmKick = null;
      // اللوحة تُبنى من جديد فقط حين يتغير شكلها؛ الوقت والفرق يتحدثان في مكانهما، فلا يُستبدل زر تحت الإصبع (TG3)
      let shape = null;
      const live = new Map();
      const showsDrift = (r) => (s.room.info?.mode ?? s.mode) === 'sync' && r.driftMs != null && !r.host && media?.kind !== 'manga';
      const shapeOf = () => JSON.stringify([s.room.isHost, s.room.me, s.room.info?.mode ?? s.mode, confirmKick,
        s.room.roster.map((r) => [r.userId, r.name, r.state, r.source ?? null, Boolean(r.host), r.sameVersion ?? null, r.avatarKey ?? null, showsDrift(r)])]);
      const paintLive = (now) => {
        for (const r of s.room.roster) {
          const cells = live.get(r.userId);
          if (!cells) continue;
          const pos = positionLabel(r, media, now);
          if (cells.pos.textContent !== pos) cells.pos.textContent = pos;
          if (cells.drift) { const d = `فرق ${Math.abs(r.driftMs)}ms`; if (cells.drift.textContent !== d) cells.drift.textContent = d; }
        }
      };
      const paint = () => {
        const now = s.room.clock.serverNow();
        const counted = `${s.room.roster.length} في الغرفة · ${connectionLabel(s.room.status)}`;
        if (count.textContent !== counted) count.textContent = counted;
        const next = shapeOf();
        if (next === shape) { paintLive(now); return; }
        shape = next;
        live.clear();
        list.replaceChildren(...s.room.roster.map((r) => {
          const row = el('div', 'tg-row');
          const who = el('div', 'tg-row-who');
          const face = el('span', `tg-row-face is-${r.state}`);
          face.append(deps.avatarNode(personOf(r), 40));
          who.append(face);
          const names = el('div', 'tg-row-names');
          names.append(el('b', null, r.userId === s.room.me ? 'أنت' : r.name));
          const line = [stateLabel(r.state, media?.kind), sourceName(r.source)].filter(Boolean).join(' · ');
          names.append(el('span', `tg-row-state is-${r.state}`, line));
          who.append(names);
          const where = el('div', 'tg-row-where');
          const pos = el('span', 'tg-row-pos', positionLabel(r, media, now));
          where.append(pos);
          if (r.host) where.append(el('span', 'tg-badge', 'المضيف'));
          if (r.sameVersion === false) where.append(el('span', 'tg-badge is-warn', 'نسخة مختلفة'));
          let drift = null;
          if (showsDrift(r)) {
            drift = el('span', 'tg-drift', `فرق ${Math.abs(r.driftMs)}ms`);
            where.append(drift);
          }
          live.set(r.userId, { pos, drift });
          row.append(who, where);
          // المضيف: «اجعله المضيف» و«أخرج» لكل شخص غيره (الإخراج بضغطتين حتى لا يقع خطأً)
          if (s.room.isHost && r.userId !== s.room.me) {
            const tools = el('div', 'tg-row-tools');
            tools.append(button('tg-mini', '<span>اجعله المضيف</span>', () => { s.room.giveHost(r.userId); }, `اجعل ${r.name} المضيف`));
            const kick = button('tg-mini is-danger', '<span>أخرج</span>', () => {
              if (confirmKick !== r.userId) {
                const armed = r.userId;
                confirmKick = armed;
                setTimeout(() => { if (confirmKick === armed) { confirmKick = null; paint(); } }, 4000);
                paint();
                return;
              }
              confirmKick = null;
              s.room.kick(r.userId);
            }, `أخرج ${r.name} من الغرفة`);
            if (confirmKick === r.userId) { kick.classList.add('is-armed'); kick.querySelector('span').textContent = 'تأكيد الإخراج'; }
            tools.append(kick);
            row.append(tools);
          }
          return row;
        }));
        actions.replaceChildren();
        if (s.room.isHost) {
          const mode = s.room.info?.mode ?? s.mode;
          actions.append(button('tg-action', `${glyph('refresh', { size: 18 })}<span>${mode === 'sync' ? 'حوّلها منفصلة' : 'حوّلها متزامنة'}</span>`, () => s.room.setMode(mode === 'sync' ? 'free' : 'sync')));
        }
        actions.append(button('tg-action tg-leave', `${glyph('back', { size: 18 })}<span>اطلع من الغرفة</span>`, () => { ui().closeSheet(); leave(true); ui().toast('خرجت من الغرفة'); }));
      };
      paint();
      const offs = [s.room.on('roster', paint), s.room.on('room', paint), s.room.on('connection', paint), s.room.on('state', paint)];
      const timer = setInterval(paint, 1000);
      return () => { for (const off of offs) off(); clearInterval(timer); };
    });
  }

  const api = {
    get session() { return session; },
    /** شاشة فوق الواجهة (القارئ) تستلم الأوراق والتنبيهات حتى تُغلق. */
    useSurface(surface) {
      surfaces.push(surface);
      return () => { const i = surfaces.lastIndexOf(surface); if (i >= 0) surfaces.splice(i, 1); };
    },
    onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    /** صورة الشخص الحقيقية (أو حرفه) — نفس أفاتارات التطبيق. */
    avatar: (person, size) => deps.avatarNode(person, size),
    /** صديق بمعرّفه (للمدعوين الذين لم يدخلوا بعد). */
    person: personById,
    openInvite,
    /** حالة غرفة برمزها: بياناتها إن كانت حية، وnull إن انتهت. */
    /** غرفة انتهت يقينًا (رمزها عُرف أنه انتهى، أو مضى عمرها): بلا سؤال الخادم. */
    isOver,
    status: (code) => cachedInfo({ baseUrl: deps.baseUrl(), token: token(), code }),
    card,
    mountStrip,
    openPanel,
    leave: () => leave(true),
    /** هل الجلسة النشطة لهذا العمل (و/أو هذه الحلقة)؟ */
    matches(seriesRef, episode = null) {
      const m = session?.room.timeline?.media ?? session?.media;
      if (!session || session.media?.seriesRef !== seriesRef) return false;
      if (episode == null) return true;
      const n = Number(/#([^#]+)$/.exec(m?.key ?? '')?.[1] ?? session.media.episode);
      return n === Number(episode);
    },
    /**
     * المشغّل الأصلي يتصل بالغرفة بنفسه (يبقى متصلًا والشاشة مقفلة)، فاتصال الويب
     * يُغلق بهدوء قبله: نفس الحساب باتصالين كان سيطرد أحدهما الآخر.
     */
    handOff(seriesRef) {
      if (!session || session.media?.seriesRef !== seriesRef) return null;
      if (!isNative()) return { hub: this, session, mediaPrefix: seriesRef };
      const media = session.media ?? {};
      const art = session.art ?? {};
      const invited = session.room.info?.invited ?? session.invited;
      const cfg = {
        baseUrl: deps.baseUrl(), code: session.code, token: token(), mode: session.room.info?.mode ?? session.mode, mediaPrefix: seriesRef,
        // شاشة الغرفة في المشغّل الأصلي: نفس بنر الويب وشعاره وعنوانه
        kindText: mediaKind(media),
        title: art.title ?? media.title ?? null,
        banner: art.banner ?? media.banner ?? media.cover ?? null,
        logo: art.logo ?? media.logo ?? null,
        episodeTitle: art.episodeTitle ?? media.episodeTitle ?? null,
        // صورة الحلقة لزر «البدء» (الخلفية banner فن العمل)
        episodeImage: art.episodeImage ?? null,
        // تقييم الحلقة ومدتها تحت اسمها (نصان: المشغّل الأصلي يقرأهما String)
        rating: Number(media.rating) > 0 ? Number(media.rating).toFixed(1) : null,
        ratingSource: media.ratingSource ?? null,
        duration: media.duration ?? null,
        season: media.season ?? null,
        // المدعوون بأسمائهم وصورهم: من لم يدخل يظهر «بانتظاره…»
        invitees: Array.isArray(invited) ? invited.map(personById) : [],
      };
      const s = session;
      session = null;
      for (const off of s.offs) off();
      s.room.close();
      emit();
      return cfg;
    },
    /**
     * المضيف نقل الغرفة لموسم آخر من مشغّل الجوال (حدث `togetherWork`): المشغّل أُغلق، فتُفتح غرفة الموسم الجديد
     * بنفس الرمز، والكل يختار سيرفره من جديد (الغرفة أولًا).
     */
    switchWork(code, key, label = '', mode = 'sync') {
      const kind = String(key ?? '').split(':')[0];
      const media = mediaFromRoom({ media: { key, kind, label } });
      if (!code || !media) return false;
      const joined = start(code, media, mode || 'sync');
      if (!presentDesktopRoom(joined, media)) deps.openMedia(media, joined);
      return true;
    },
    /** يُستدعى من رابط/إشعار «#together=CODE». */
    async joinByCode(code, row) {
      if (session?.code === code) return playerOnScreen() ? openPanel() : deps.openMedia(session.media, session);
      let media = row ? (() => { try { return JSON.parse(row.media_json); } catch { return null; } })() : null;
      let mode = row?.mode;
      // إشعار سبق المزامنة: نقرأ الحلقة من الغرفة نفسها.
      if (!media) {
        const r = await rawInfo({ baseUrl: deps.baseUrl(), token: token(), code }).catch(() => null);
        if (!r) return ui().toast('انتهت الغرفة أو لم يعد لها وجود');
        media = mediaFromRoom(r);
        mode = r.mode ?? r.room?.mode ?? 'sync';
      }
      if (!media) return ui().toast('لم نجد الدعوة. افتحها من محادثتها');
      const joined = start(code, media, mode ?? 'sync');
      if (!presentDesktopRoom(joined, media)) deps.openMedia(media, joined);
    },
  };
  return api;
}

/**
 * جسر القارئ: صفحة المضيف تحرّك الجميع في الوضع المتزامن، وفي المنفصل كلٌّ بسرعته
 * واللوحة تبيّن وين وصل كل واحد. `pos` رقم الصفحة، والفصل في `media.key`.
 */
export function readerBridge(session, { seriesRef, onFollow }) {
  const room = session.room;
  let current = null;
  let destroyed = false;
  let welcomeTimer = null;
  let sentAt = 0;
  let timer = null;
  let trailing = null;
  let lastAppliedSeq = -1;
  let lastSent = -Infinity;
  const keyOf = (n) => `manga:${seriesRef}#${n}`;
  const synced = () => (room.info?.mode ?? session.mode) === 'sync';

  // آخر ما قيل عن نفسي: يُعاد بعد كل (إعادة) اتصال، فالتقرير الذي سبق فتح الاتصال ضاع
  let told = 'playing';
  function report(state = 'playing') {
    told = state;
    if (!current) return;
    room.report({ pos: current.index, at: room.clock.serverNow(), state, source: current.source ?? null, mediaKey: keyOf(current.chapter), version: { pages: current.pages } });
  }

  const offState = room.on('state', ({ state, by }) => apply(state, by));
  function apply(state, by) {
    if (destroyed || !state || !synced() || room.isHost || by === room.me) return;
    if (!Number.isFinite(state.seq) || !Number.isFinite(state.pos) || state.media?.kind !== 'manga' || !state.media.key?.startsWith(`manga:${seriesRef}#`)) return;
    if (state.seq <= lastAppliedSeq) return;
    const chapter = /#([^#]+)$/.exec(state.media?.key ?? '')?.[1];
    if (chapter == null || !Number.isFinite(Number(chapter))) return;
    lastAppliedSeq = state.seq;
    onFollow({ chapter: Number(chapter), index: Math.max(0, state.pos), at: Number.isFinite(state.at) ? state.at : null });
  }
  const offWelcome = room.on('welcome', (w) => { if (!room.isHost) apply(w.state, null); });
  const offMode = room.on('room', () => { if (synced()) { lastAppliedSeq = -1; apply(room.timeline, null); } });

  // القراءة لا غرفة انتظار لها: أول صفحة عند المضيف تبدأ الغرفة
  // مرة في الثانية: التمرير ينادي كل إطار، والرد يحتاج لحظة، فكان الأمر نفسه يُرسل عشرات المرات
  let startAsked = -Infinity;
  const ensureStarted = () => {
    if (destroyed || !room.isHost || !current || !room.timeline || room.timeline.started || Date.now() - startAsked < 1000) return;
    startAsked = Date.now();
    room.command('play', { pos: current.index });
  };
  // المضيف يرسل موضعه كما هو الآن (يحمّل الفصل إن تغيّر)
  function push() {
    timer = null;
    if (destroyed || !current || !room.isHost || !synced()) return;
    lastSent = Date.now();
    const { chapter, label, index } = current;
    if (room.timeline?.media?.key !== keyOf(chapter)) {
      room.command('load', { media: { key: keyOf(chapter), kind: 'manga', label: label ?? `الفصل ${chapter}` }, pos: index });
      room.command('play', { pos: index });
    } else room.command('seek', { pos: index });
  }
  // بعد كل (إعادة) اتصال: ما مرّره المضيف أثناء الانقطاع ضاع، فيُعاد موضعه الحالي فورًا
  // بدل أن يبقى الضيف متجمدًا حتى يمرّر المضيف مرة أخرى
  const offLive = room.on('welcome', () => {
    clearTimeout(welcomeTimer);
    welcomeTimer = setTimeout(() => {
      ensureStarted();
      if (!destroyed) report(told);
      if (!destroyed && room.timeline?.started && current && (room.timeline.pos !== current.index || room.timeline.media?.key !== keyOf(current.chapter))) push();
    }, 0);
  });

  return {
    /** موضع قراءة مستمر. المضيف يحرّك الغرفة بحد إرسال كل 80ms. */
    page({ chapter, label, index, pages, source }) {
      if (destroyed || !Number.isFinite(chapter) || !Number.isFinite(index)) return;
      const changedChapter = current?.chapter !== chapter;
      current = { chapter, label, index, pages, source };
      ensureStarted();
      // التقرير كل ثانية على الأكثر، وآخر صفحة تُرسل دائمًا (لا تضيع آخر قلبة)
      clearTimeout(trailing);
      if (Date.now() - sentAt > 1000 || changedChapter) { sentAt = Date.now(); report(); }
      else trailing = setTimeout(() => { sentAt = Date.now(); report(); }, 1000 - (Date.now() - sentAt));
      // Only host scrolling drives the room: following scroll events cannot echo commands.
      if (!room.isHost || !synced()) return;
      if (changedChapter || Date.now() - lastSent >= 80) { clearTimeout(timer); push(); }
      else if (!timer) timer = setTimeout(push, 80 - (Date.now() - lastSent));
    },
    /** أين يبدأ القارئ: صفحة المضيف إن كانت الغرفة متزامنة وبدأت، وإلا null (فصل الدعوة). */
    initial() {
      const t = room.timeline;
      if (!t || !synced() || room.isHost || !t.started || !Number.isFinite(t.pos) || t.media?.kind !== 'manga' || !t.media.key?.startsWith(`manga:${seriesRef}#`)) return null;
      const chapter = /#([^#]+)$/.exec(t.media?.key ?? '')?.[1];
      if (chapter == null || !Number.isFinite(Number(chapter))) return null;
      lastAppliedSeq = t.seq;
      return { chapter: Number(chapter), index: Math.max(0, t.pos) };
    },
    preparing() { report('preparing'); },
    failed(source) { if (current) current.source = source; report('failed'); },
    destroy() { if (destroyed) return; destroyed = true; clearTimeout(welcomeTimer); clearTimeout(timer); clearTimeout(trailing); offState(); offWelcome(); offLive(); offMode(); report('paused'); },
  };
}

export function connectionLabel(status) {
  return ({ live: 'متصل', connecting: 'جاري الاتصال…', reconnecting: 'انقطع الاتصال · نعيد الاتصال…', closed: 'غادرت الغرفة', gone: 'انتهت الغرفة', replaced: 'الجلسة على جهاز آخر', uninvited: 'غير مدعو', full: 'الغرفة ممتلئة', kicked: 'أخرجك المضيف' })[status] ?? 'جاري الاتصال…';
}
