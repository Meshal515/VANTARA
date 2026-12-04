/**
 * VANTARA Together — عميل الغرفة: WebSocket إلى TogetherRoom في sync-worker.
 *
 * لا يعرف شيئًا عن المشغّل: يحفظ آخر خط زمني (بأعلى seq)، وقائمة الحاضرين، والساعة
 * المشتركة، ويُطلق أحداثًا. ربطه بالمشغّل أو القارئ في طبقة أعلى.
 *
 * التوكن يُرسل بروتوكولًا فرعيًا («bearer.<token>»)، لأن WebSocket المتصفح لا يضع
 * ترويسة Authorization، ولا نضعه في الرابط حتى لا يدخل سجلات الخوادم.
 */

import { createClock } from './sync.js';
import { clientVersionHeaders } from '../config.js';

const PROTOCOL = 'vantara.together';
const BURST = 8;
const BURST_GAP_MS = 150;
// الجوال يترك أحيانًا اتصالًا «نصف ميت» (تبدّل الشبكة، نوم لحظي): يبقى OPEN والرسائل
// لا تصل، ولا يُغلق إلا بعد مهلة طويلة من النظام، فتضيع أوامر المضيف كلها. نكشفه نحن:
// كل أمر يعود صداه من الخادم، فأمرٌ بلا أي رسالة بعده خلال ECHO_MS = اتصال ميت؛ ونبضة
// كل HEARTBEAT_MS، وصمتٌ أطول من SILENCE_MS = اتصال ميت. فنعيد الاتصال فورًا.
const HEARTBEAT_MS = 5_000;
const SILENCE_MS = 12_000;
const ECHO_MS = 2_500;
const WATCH_MS = 500;
// أول إعادة فورية (انقطاع لحظي: تبدّل شبكة)، ثم تتباعد إن فشلت. كانت تنتظر ثانية كاملة قبل أول محاولة
const BACKOFF_MS = [0, 1_000, 2_000, 4_000, 8_000, 15_000];

/**
 * ينشئ غرفة لمن اخترتهم (invite: معرّفات أو '*') ويُرجع رمزها الداخلي. الرمز لا يراه
 * أحد: بطاقة الدعوة في المجلس (عملية together.invite) هي التي تحمله للمدعوين.
 */
export async function createRoom({ baseUrl, token, invite, mode = 'sync', control = 'host', media, fetchImpl = fetch }) {
  const res = await fetchImpl(`${baseUrl}/v1/together/rooms`, {
    method: 'POST',
    headers: { ...clientVersionHeaders(), authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ invite, mode, control, media }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || !body.code) throw Object.assign(new Error(body.error ?? 'room_failed'), { status: res.status });
  return body.code;
}

/** حال الغرفة لبطاقة الدعوة: من داخل، وهل بدأت. null = انتهت. */
export async function roomInfo({ baseUrl, token, code, fetchImpl = fetch }) {
  const res = await fetchImpl(`${baseUrl}/v1/together/rooms/${encodeURIComponent(code)}`, { headers: { ...clientVersionHeaders(), authorization: `Bearer ${token}` } });
  if (res.status === 404) return null;
  if (!res.ok) throw Object.assign(new Error('room_info_failed'), { status: res.status });
  return res.json();
}

/** رابط دعوة يفتح نفس الحلقة/الفصل داخل الغرفة. */
export function inviteLink(origin, code) {
  return `${String(origin).replace(/\/+$/, '')}/#together=${encodeURIComponent(code)}`;
}

export function parseInvite(hash) {
  const m = /(?:^|[#&])together=([A-Za-z0-9]{6})(?:&|$)/.exec(String(hash ?? ''));
  return m ? m[1].toUpperCase() : null;
}

/**
 * joinRoom({baseUrl, code, getToken}) ← room
 *   room.on(event, fn): welcome | state | roster | status | joined | left | host | room | presence | full | gone | uninvited | kicked | denied
 *   room.command('play'|'pause'|'seek'|'load', {pos, media})
 *   room.report({...})، room.setMode('sync'|'free')، room.settings({control})، room.invite(userIds)، room.giveHost(userId)، room.kick(userId)
 *   room.clock، room.timeline، room.roster، room.info، room.me، room.isHost، room.close()
 */
export function joinRoom({
  baseUrl, code, getToken, WebSocketImpl = globalThis.WebSocket, now = () => performance.now(),
  timers = { setTimeout: (...a) => globalThis.setTimeout(...a), clearTimeout: (...a) => globalThis.clearTimeout(...a) },
}) {
  const listeners = new Map();
  const clock = createClock({ now });
  let ws = null;
  let closed = false;
  let attempt = 0;
  let pending = [];
  let timeline = null;
  let roster = [];
  let info = null;
  let me = null;
  let status = 'connecting';
  let lastRx = 0;
  let awaitingSince = null;
  let proto = 1;

  const emit = (event, payload) => {
    for (const fn of listeners.get(event) ?? []) try { fn(payload); } catch { /* مستمع معطوب لا يوقف الغرفة */ }
  };
  const setStatus = (s) => { if (s !== status) { status = s; emit('connection', s); } };
  const later = (fn, ms) => { const id = timers.setTimeout(fn, ms); pending.push(id); return id; };
  const clearPending = () => { for (const id of pending) timers.clearTimeout(id); pending = []; };
  const send = (msg) => {
    if (ws?.readyState !== 1) return false;
    ws.send(JSON.stringify(msg));
    return true;
  };
  const ping = () => send({ t: 'ping', t0: now() });
  // رسالة ننتظر لها ردًا (أمر، أو نبضة بعد رجوع الشبكة): إن لم يصل شيء خلال ECHO_MS فالاتصال ميت
  const expectReply = () => { if (awaitingSince == null) awaitingSince = now(); };

  function stale() {
    const dead = ws;
    if (!dead || closed) return;
    dead.onopen = dead.onmessage = dead.onclose = null;
    try { dead.close(4000, 'stale'); } catch { /* ميت أصلًا */ }
    clearPending();
    ws = null;
    awaitingSince = null;
    attempt++;
    setStatus('reconnecting');
    later(connect, 0);
  }
  function watch() {
    if (ws?.readyState === 1) {
      const t = now();
      if ((awaitingSince != null && t - awaitingSince > ECHO_MS) || t - lastRx > SILENCE_MS) return stale();
    }
    later(watch, WATCH_MS);
  }
  // رجوع الشبكة أو الشاشة: نتحقق فورًا بدل انتظار النبضة
  const probe = () => { if (ws?.readyState === 1 && ping()) expectReply(); };
  const onVisible = () => { if (globalThis.document?.visibilityState !== 'hidden') probe(); };
  globalThis.addEventListener?.('online', probe);
  globalThis.document?.addEventListener?.('visibilitychange', onVisible);

  function connect() {
    if (closed) return;
    const token = getToken();
    const url = `${baseUrl.replace(/^http/, 'ws')}/v1/together/rooms/${encodeURIComponent(code)}/ws`;
    setStatus(attempt ? 'reconnecting' : 'connecting');
    const socket = new WebSocketImpl(url, token ? [PROTOCOL, `bearer.${token}`] : [PROTOCOL]);
    ws = socket;
    socket.onopen = () => {
      if (closed || ws !== socket) return;
      attempt = 0;
      lastRx = now();
      awaitingSince = null;
      for (let i = 0; i < BURST; i++) later(ping, i * BURST_GAP_MS);
      const beat = () => { if (ping()) expectReply(); later(beat, HEARTBEAT_MS); };
      later(beat, HEARTBEAT_MS);
      later(watch, WATCH_MS);
    };
    socket.onmessage = (event) => {
      if (closed || ws !== socket) return;
      lastRx = now();
      awaitingSince = null;
      let msg;
      try { msg = JSON.parse(event.data); } catch { return; }
      onMessage(msg);
    };
    socket.onclose = (event) => {
      if (closed || ws !== socket) return;
      clearPending();
      ws = null;
      if (closed) return;
      // 4003 ممتلئة، 4001 دخلت من جهاز آخر، 4005 غير مدعو، 4006 أخرجك المضيف،
      // 1008/4004 لا غرفة أو لا صلاحية: لا إعادة محاولة
      const final = { 4003: 'full', 4001: 'replaced', 4007: 'revoked', 4004: 'gone', 1008: 'gone', 4005: 'uninvited', 4006: 'kicked' }[event?.code];
      if (final) {
        closed = true;
        setStatus(final);
        if (final === 'kicked' || final === 'uninvited') emit(final, {});
        return;
      }
      setStatus('reconnecting');
      const wait = BACKOFF_MS[Math.min(attempt, BACKOFF_MS.length - 1)];
      attempt++;
      later(connect, wait);
    };
  }

  function onMessage(msg) {
    switch (msg.t) {
      case 'pong':
        if (Number.isFinite(msg.t0)) clock.sample(msg.t0, msg.ts, now());
        emit('clock', clock);
        return;
      case 'welcome':
        me = msg.you;
        proto = Number.isFinite(msg.proto) ? msg.proto : 1;
        info = msg.room;
        roster = msg.roster ?? [];
        // تقدير أولي للساعة من رسالة الترحيب حتى تصل عينات ping
        if (!clock.ready && Number.isFinite(msg.now)) clock.sample(now(), msg.now, now());
        acceptState(msg.state);
        setStatus('live');
        emit('welcome', { ...msg, state: timeline });
        emit('roster', roster);
        return;
      case 'state':
        acceptState(msg.state, msg.by);
        return;
      case 'roster':
        roster = msg.roster ?? [];
        emit('roster', roster);
        return;
      case 'room':
        info = msg.room;
        emit('room', info);
        return;
      case 'host':
        if (info) info = { ...info, hostUserId: msg.userId };
        emit('host', msg.userId);
        return;
      case 'full':
      case 'gone':
      case 'uninvited':
      case 'kicked':
        // نهائي: لا إعادة محاولة، حتى لو لم يصل رمز الإغلاق
        closed = true;
        clearPending();
        try { ws?.close(1000, msg.t); } catch { /* مغلق */ }
        setStatus(msg.t);
        emit(msg.t, msg);
        return;
      case 'status':
        // «اشتغل الفيديو عند دحمي» / «تعذّر تشغيل السيرفر عند مشعل»
        emit('status', msg);
        return;
      case 'joined':
      case 'left':
      case 'denied':
        emit(msg.t, msg);
        return;
      default:
    }
  }

  // الخادم القديم (proto 1، المنشور مع Stable) يختم كل أمر بـ«وصوله + 300ms» ليؤجّله عمدًا. تأجيل ثابت معروف:
  // نعيده للحظة وصوله فينفّذ الجميع الأمر فور استلامه — نفس سلوك proto 2 بلا نشر خادم ولا Stable (قرار المالك).
  // العدّ التنازلي للبداية (ثوانٍ) لا يُمس: يُعرف بأن موعده أبعد من التأجيل الثابت.
  const OLD_LEAD_MS = 300;
  function normalize(state) {
    if (proto >= 2 || !clock.ready || !Number.isFinite(state.at)) return state;
    const lead = state.at - clock.serverNow();
    return lead > 0 && lead <= OLD_LEAD_MS + 150 ? { ...state, at: state.at - OLD_LEAD_MS } : state;
  }
  function acceptState(state, by = null) {
    if (!state || !Number.isFinite(state.seq) || !Number.isFinite(state.pos)) return;
    if (timeline && state.seq <= timeline.seq) return;
    state = normalize(state);
    timeline = state;
    emit('state', { state, by });
  }

  connect();

  return {
    on(event, fn) {
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event).add(fn);
      return () => listeners.get(event)?.delete(fn);
    },
    /** at: لحظة الضغط بساعة الغرفة (clock.serverNow) — الخادم يختم الأمر بها بدل لحظة وصوله. */
    command(op, { pos, media, countdownMs, at } = {}) {
      const sent = send({ t: 'cmd', op, ...(Number.isFinite(pos) ? { pos } : {}), ...(media ? { media } : {}), ...(Number.isFinite(countdownMs) ? { countdownMs } : {}), ...(Number.isFinite(at) ? { at: Math.round(at) } : {}) });
      if (sent) expectReply();
      return sent;
    },
    report(r) {
      return send({ t: 'report', ...r });
    },
    setMode(mode) { return send({ t: 'mode', mode }); },
    settings(s) { return send({ t: 'settings', ...s }); },
    giveHost(userId) { return send({ t: 'host', userId }); },
    /** المضيف يُخرج شخصًا؛ لا يعود إلا بدعوة جديدة. */
    kick(userId) { return send({ t: 'kick', userId }); },
    invite(userIds) { return send({ t: 'invite', ...(userIds === '*' ? { all: true } : { userIds }) }); },
    /** «اطلع من الغرفة» صريحًا: يخبر الغرفة قبل الإغلاق، فإن كنت المضيف تنتقل الاستضافة لأقدم حاضر فورًا. */
    leave() {
      send({ t: 'bye' });
      this.close();
    },
    close() {
      closed = true;
      clearPending();
      globalThis.removeEventListener?.('online', probe);
      globalThis.document?.removeEventListener?.('visibilitychange', onVisible);
      try { ws?.close(1000, 'left'); } catch { /* مغلق */ }
      setStatus('closed');
    },
    clock,
    get timeline() { return timeline; },
    get roster() { return roster; },
    get info() { return info; },
    get me() { return me; },
    get status() { return status; },
    /** المتحكّم يطبّق أمره فورًا: الخادم الجديد يختمه بلحظة ضغطه، والقديم يُعاد تأجيله الثابت عند الاستلام (normalize). */
    get instant() { return true; },
    get isHost() { return Boolean(me) && info?.hostUserId === me; },
    get canControl() { return Boolean(me) && (info?.hostUserId === me || info?.control === 'all'); },
  };
}
