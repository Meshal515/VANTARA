/**
 * المحادثة: خاصة أو مجموعة، والمكوّن نفسه على الجوال (شاشة كاملة) وعلى الكمبيوتر (العمود الأوسط).
 *
 * كلامه على السواد مباشرة وكلامك في كبسولة هادئة، والعمل مشهد لا سطر. القراءة وجه واحد يقف عند آخر ما قرأه
 * صاحبه، لا وجوه تحت كل رسالة. إعادة الرسم تعيد استعمال كل رسالة لم تتغير (بصمتها)، فلا تتقطع قائمة ولا يُغلق
 * شيء تحت الإصبع.
 */
import { EMOJI_GROUPS } from '../emoji.js';
import { REACTIONS, actionPosition } from './timeline.js';
import { DUR, EASE, SHIFT, press, reduced, reveal, run, swapImage, weave } from '../motion-system.js';
import { layerIn, layerOut } from '../page-motion.js';
import { clockTime, dayLabel, el, onLongPress } from '../social-kit.js';
import { formatDuration, isPlaying, nextSpeed, seekVoice, setVoiceSpeed, startRecording, toggleVoice } from '../voice.js';
import { countLabel } from '../plural.js';
import { ACTION_ICON, button, li, toPeople } from './bits.js';
import { SERVER_ROOM, sectionOf, summary } from './store.js';
import { momentOf } from '../../lib/moment.js';
import { prepareChatImage } from '../media-encode.js';
import { followMoments, momentCard } from '../moment/card.js';
import { starRow } from '../moment/stars.js';

const GROUP_GAP_MS = 5 * 60_000;
/** ما يُرسم من آخر المحادثة لحظة فتحها (شاشتان)، وما يُزاد بعد أن تستقر وكلما صعد. الأقدم يُحسب ولا يُبنى حتى يُطلب. */
const FIRST = 24, STEP = 40;
const fine = () => globalThis.matchMedia?.('(hover: hover) and (pointer: fine)').matches ?? false;
/** رمز أو ثلاثة وحدها: تظهر كبيرة. */
const EMOJI_ONLY = /^(?:\p{Extended_Pictographic}(?:\uFE0F|\u200D|\p{Emoji_Modifier}|\p{Extended_Pictographic})*\s*){1,3}$/u;

/** التجميع: نفس المرسل خلال خمس دقائق في اليوم نفسه كلام واحد. */
export function grouped(messages) {
  const same = (a, b) => a && b && a.type !== 'system' && b.type !== 'system' && a.from === b.from && Math.abs(b.at - a.at) < GROUP_GAP_MS && dayLabel(a.at) === dayLabel(b.at);
  return messages.map((m, i) => ({ m, first: !same(messages[i - 1], m), last: !same(m, messages[i + 1]) }));
}

/**
 * غرف انتهت خلف بعضها سطر واحد يُطوى: تاريخ المجموعة كلام، لا دفتر غرف. غرفة وحدها بين رسالتين تبقى كما هي.
 * @returns {Array<{ key: string, m?: object, first?: boolean, last?: boolean, rooms?: object[] }>}
 */
export function foldRooms(rows, isOver) {
  const out = [];
  for (const row of rows) {
    const last = out.at(-1);
    if (row.m.type !== 'together' || !isOver(row.m)) out.push({ key: row.m.id, ...row });
    else if (last?.rooms) last.rooms.push(row);
    else out.push({ key: `rooms:${row.m.id}`, rooms: [row] });
  }
  return out.map((u) => (u.rooms?.length === 1 ? { key: u.rooms[0].m.id, ...u.rooms[0] } : u));
}

/** سطر الحدث: لك بصيغة المخاطب، ولغيرك بالاسم ثم ما حدث (بلا تذكير ولا تأنيث لا نعرفه). */
/** رسائل جهاز لم يُفتح بعد: سطر واحد بعددها. */
const lockedText = (m) => (m.count === 1 ? 'رسالة واحدة لم تُفتح على هذا الجهاز' : `${countLabel(m.count, 'message')} لم تُفتح على هذا الجهاز`);
export const systemText = (m, me, nameOf) => (m.event === 'locked' ? { locked: lockedText(m) } : m.from === me ? { join: 'انضممت إلى المجموعة', leave: 'خرجت من المجموعة' } : { join: `${nameOf(m.from)}: دخول إلى المجموعة`, leave: `${nameOf(m.from)}: خروج من المجموعة` })[m.event] ?? m.body ?? '';

/** وجوه من قرأ تحت الرسالة: ثلاثة ثم «+2» (المالك، 2 يناير 2027). */
const FACES = 3;

/** آخر رسالة قرأها كل شخص: معرّف الرسالة ← أصحابها. صاحب الرسالة قارئها. */
export function readMarks(messages, readersOf, me) {
  const at = new Map();
  for (const m of messages) {
    if (m.type === 'system' || m.pending) continue;
    // من كتب بعدها قرأها: كلامه يكفي، ولا وجه له تحته
    if (m.from !== me) at.set(m.from, null);
    for (const r of readersOf(m)) if (r.seen && r.id !== me) at.set(r.id, m.id);
  }
  const out = new Map();
  for (const [who, id] of at) if (id) out.set(id, [...(out.get(id) ?? []), who]);
  return out;
}

/**
 * @param {{
 *   ctx: object, store: object, kit: object, bits: object, host: HTMLElement, overlay: boolean,
 *   onBack: () => void, onInfo: () => void, onForward: (m: object) => void,
 *   onRecommend: (note: string, done: () => void) => void, onRoom: () => void,
 *   drafts: Map<string, string>,
 * }} o
 */
export function createThread(o) {
  const { ctx, store, kit, bits, sealed, host } = o;
  const me = kit.me;
  let id = null;
  let node = null;
  let head = null;
  let scroller = null;
  let list = null;
  let foot = null;
  let field = null;
  let action = null;
  let replyBar = null;
  let bar = null;
  let recBar = null;
  let jump = null;
  let layer = null;
  let layerKey = null;
  let replyTo = null;
  let recording = null;
  let failedVoice = null;
  let ownScrollAt = 0;
  let lastRead = 0;
  let quiet = false;
  let typingTimer = null;
  let follow = null;
  const cache = new Map();
  const dayNodes = new Map();
  const shown = new Set();
  const speeds = new Map();

  /** أثناء رسمة واحدة: المحادثة ورسائلها وفهرسها محسوبة مرة. كل رسالة كانت تعيد حسابها كلها فيتجمد الدخول. */
  let pass = null;
  /** أقدم رسالة مرسومة. null: آخر FIRST. */
  let oldest = null;
  let asleep = false;
  const conv = () => (pass ? pass.conv : store.conversations().find((c) => c.id === id) ?? null);
  const direct = () => conv()?.kind === 'direct';
  const messages = () => pass?.all ?? (id ? store.messages(id) : []);
  const byId = (key) => (pass ? pass.map.get(key) : messages().find((m) => m.id === key)) ?? null;

  // ───────────────────────── الرأس ─────────────────────────

  function headSig(c) {
    const p = c.kind === 'direct' ? bits.presenceOf(c.with) : null;
    return JSON.stringify([c.id, bits.convName(c), c.avatarKey, c.memberIds.length, p && [p.status, p.seriesTitle, p.workHidden], onlineCount(c)]);
  }
  const onlineCount = (c) => c.memberIds.filter((u) => u !== me() && bits.stateOf(u).tone !== 'off').length;
  function paintHead() {
    const c = conv();
    if (!c || !head) return;
    const sig = headSig(c);
    if (head.dataset.sig === sig) return;
    head.dataset.sig = sig;
    const who = button('mt-who', '', 'معلومات المحادثة', o.onInfo);
    const copy = el('span', 'mt-who-copy');
    const title = el('b', null, bits.convName(c));
    title.dir = 'auto';
    copy.append(title);
    const on = onlineCount(c);
    copy.append(c.kind === 'direct' ? bits.stateNode(c.with, 'mt-who-line') : el('span', 'mt-who-line', [countLabel(c.memberIds.length, 'member'), on ? `${on} متصل` : ''].filter(Boolean).join(' · ')));
    who.append(bits.convFace(c, 44), copy);
    head.replaceChildren(...(o.overlay ? [button('mt-icon', bits.icon('back', { size: 24 }), 'رجوع', o.onBack)] : []), who,
      // الجوال: الاسم نفسه يفتح المعلومات. العمود الثالث على الكمبيوتر له زر يطويه
      ...(o.overlay ? [] : [button('mt-icon mt-info-btn', bits.icon('info', { size: 23 }), 'معلومات المحادثة', o.onInfo)]));
    paintAura(c);
  }
  /** ضوء خافت خلف رأس المحادثة: عمل صديقك الآن، وإلا بانره. يدخل مرة ولا يتحرك. */
  function paintAura(c) {
    const work = c.kind === 'direct' ? bits.liveWork(c.with) : null;
    const art = work ? () => bits.scene(work) : c.kind === 'direct' && bits.hasBanner(c.with) ? () => bits.banner(c.with, 'mt-scene') : null;
    const key = work?.ref ?? (art ? `banner:${c.with}` : '');
    const old = node.querySelector('.mt-aura');
    if ((old?.dataset.key ?? '') === key) return;
    old?.remove();
    if (!art) return;
    const aura = el('div', 'mt-aura');
    aura.dataset.key = key;
    aura.setAttribute('aria-hidden', 'true');
    aura.append(art());
    node.prepend(aura);
    run(aura, [{ opacity: 0 }, { opacity: 1 }], { duration: DUR.big, easing: EASE.move, fill: 'backwards' });
  }

  // ───────────────────────── الرسالة ─────────────────────────

  function quote(key) {
    const m = byId(key);
    const s = summary(m);
    const q = button('mt-quote');
    if (m) q.append(bits.name(m.from, 'mt-quote-name', true));
    const t = el('span', 'mt-quote-text');
    if (s.icon) t.innerHTML = s.icon === 'room' ? ACTION_ICON.room : bits.icon(s.icon, { size: 14 });
    t.append(el('bdi', null, s.text));
    q.append(t);
    if (!m) q.disabled = true;
    else q.onclick = (e) => { e.stopPropagation(); jumpTo(key); };
    return q;
  }

  function voice(m) {
    const wave = m.media?.waveform?.length ? m.media.waveform : Array(32).fill(0.2);
    const total = m.media?.durationMs ?? 0;
    const box = el('div', 'mt-voice');
    box.dataset.voice = m.id;
    const play = button('mt-voice-play', bits.icon(isPlaying(m.id) ? 'pause' : 'play', { size: 19, filled: true }), 'شغّل');
    const bars = el('div', 'mt-voice-bars');
    for (const v of wave) { const b = el('i'); b.style.setProperty('--v', String(Math.max(0.14, Math.min(1, v)))); bars.append(b); }
    const time = el('span', 'mt-voice-time', formatDuration(total));
    const speed = button('mt-voice-speed', '', 'سرعة الصوت');
    speed.textContent = `${speeds.get(m.id) ?? 1}x`;
    speed.onclick = (e) => { e.stopPropagation(); const s = nextSpeed(speeds.get(m.id) ?? 1); speeds.set(m.id, s); speed.textContent = `${s}x`; setVoiceSpeed(m.id, s); };
    // من DOM الحي بالمعرّف: إعادة الرسم أثناء التشغيل لا تقطعه
    const paint = (ms, playing) => {
      const w = list?.querySelector(`[data-voice="${CSS.escape(m.id)}"]`);
      if (!w) return;
      const all = w.querySelectorAll('.mt-voice-bars i');
      const upto = Math.round((total ? Math.min(1, ms / total) : 0) * all.length);
      all.forEach((b, i) => b.classList.toggle('on', i < upto));
      w.querySelector('.mt-voice-time').textContent = formatDuration(playing || ms > 0 ? ms : total);
      w.querySelector('.mt-voice-play').innerHTML = bits.icon(playing ? 'pause' : 'play', { size: 19, filled: true });
    };
    let at = 0;
    play.onclick = (e) => {
      e.stopPropagation();
      if (!m.media?.key) return;
      toggleVoice({
        id: m.id, src: fileOf(m), speed: speeds.get(m.id) ?? 1,
        onTime: (ms) => { at = ms; paint(ms, true); }, onEnd: () => { at = 0; paint(0, false); }, onPause: () => paint(at, false), onPlay: () => paint(at, true),
      });
    };
    bars.onclick = (e) => { e.stopPropagation(); const r = bars.getBoundingClientRect(); seekVoice(m.id, Math.min(1, Math.max(0, (r.right - e.clientX) / r.width))); };
    box.append(play, bars, time, speed);
    return box;
  }

  /** ملف الرسالة: رابط الخادم للمجلس، وللمحادثة المشفرة رابط على هذا الجهاز بعد فتحه ('' وهو يُفتح). */
  const fileOf = (m) => store.mediaUrl?.(m.media) ?? bits.mediaUrl(m.media.key);
  const setSrc = (img, m) => { const src = fileOf(m); if (src) img.src = src; };
  function photo(m) {
    const { width = 4, height = 3, gif } = m.media ?? {};
    const box = button('mt-photo', '', gif ? 'صورة متحركة' : 'صورة', () => openPhoto(m));
    box.style.aspectRatio = `${width} / ${height}`;
    box.style.setProperty('--ratio', String(width / height));
    const img = new Image();
    img.alt = '';
    img.decoding = 'async';
    setSrc(img, m);
    box.append(img);
    if (gif) box.append(el('span', 'mt-badge', 'GIF'));
    return box;
  }
  /** الصورة ملء الشاشة: لمسة تفتح ولمسة تغلق. */
  function openPhoto(m) {
    closeLayer();
    layer = button('mt-viewer', '', 'إغلاق الصورة', closeLayer);
    const img = new Image();
    img.alt = '';
    setSrc(img, m);
    layer.append(img);
    ctx.mount.append(layer);
    run(layer, [{ opacity: 0 }, { opacity: 1 }], { duration: DUR.small, easing: EASE.move });
    run(img, [{ transform: 'scale(0.96)' }, { transform: 'none' }], { duration: DUR.enter, easing: EASE.enter });
    layer.focus({ preventScroll: true });
  }

  function frame(m) {
    const r = m.raw.row;
    const box = button('mt-frame', '', `لقطة من ${m.work.title}`);
    const shot = el('span', 'mt-frame-shot');
    void firstPage(shot, r, m);
    // المحادثة تبقى حية تحت العارض: ما يعمل فيها (مقطع، لوحة مفاتيح) يسكن
    const ours = m.conv === SERVER_ROOM || m.viaRoom;
    box.onclick = () => { if (ours) ctx.markSeen('frame', r.id); ctx.moments?.rest(); field?.blur(); ctx.openFrame(r.id, ours ? null : r); };
    if (m.pages?.length > 1) shot.append(el('span', 'mt-badge', `${m.pages.length} صفحات`));
    const cap = el('span', 'mt-work-copy');
    cap.append(el('bdi', 'mt-work-title', m.work.title));
    if (m.work.at?.label) cap.append(el('span', 'mt-work-line', m.work.at.label));
    box.append(shot, cap);
    return box;
  }
  /**
   * الصفحة التي أُرسلت لا غلاف العمل: من الذاكرة مع البطاقة، أو من القرص، وإلا الغلاف حتى تُجلب من مصدرها حين تقترب من
   * الشاشة. تُحفظ على الجهاز، فلا يظهر الغلاف قبلها مرة ثانية.
   */
  async function firstPage(shot, r, m) {
    const put = (known) => {
      const img = Object.assign(new Image(), { alt: '', src: known.src });
      const old = shot.querySelector(':scope > img');
      if (!old) return shot.prepend(img);
      void img.decode().catch(() => {}).then(() => { if (img.naturalWidth) swapImage(old, img); });
    };
    const pages = ctx.frames && m.pages?.length ? ctx.frames : null;
    const ready = pages?.peek(r);
    if (ready) return put(ready);
    const kept = await pages?.thumb(r, { fetch: false }).catch(() => null);
    if (kept) return put(kept);
    await ctx.mountImage(shot, bits.asWork(m.work));
    if (pages) bits.whenNear(shot, () => void pages.thumb(r).then(put, () => {}));
  }

  function content(m) {
    const out = [];
    const text = (value, cls = '') => { const t = el('p', `mt-text${cls}`, value); t.dir = 'auto'; return t; };
    if (m.deleted) {
      const t = el('p', 'mt-text mt-gone');
      t.innerHTML = bits.icon('trash', { size: 15 });
      t.append(el('span', null, m.deleted === 2 ? 'حذفها المالك' : 'حُذفت هذه الرسالة'));
      return [t];
    }
    if (m.forwarded) { const f = el('span', 'mt-forwarded'); f.innerHTML = bits.icon('share', { size: 14 }); f.append(el('span', null, 'محوّلة')); out.push(f); }
    if (m.replyTo) out.push(quote(m.replyTo));
    if (m.type === 'text') out.push(text(m.body, EMOJI_ONLY.test(m.body) ? ' is-emoji' : ''));
    else if (m.type === 'voice') out.push(voice(m));
    else if (m.type === 'image') { out.push(photo(m)); if (m.body) out.push(text(m.body)); }
    else if (m.type === 'work') {
      // فريم أو مقطع يقول نوعه على بطاقته؛ و«رشّح» للعمل وحده
      if (!m.forwarded && !(ctx.moments && momentOf(m))) out.push(kicker(m));
      out.push(workNode(m));
      const done = outcome(m);
      if (done) out.push(done);
      if (m.body) out.push(text(m.body));
    } else if (m.type === 'frame') { out.push(frame(m)); if (m.stars) out.push(starRow(m.stars, 17)); if (m.body) out.push(text(m.body)); }
    else if (m.type === 'sealed') { const p = el('p', 'mt-sealed'); p.innerHTML = bits.icon('lock', { size: 16 }); p.append(el('span', null, m.body || 'تُفتح')); if (!m.body) p.classList.add('is-opening'); out.push(p); }
    else if (m.type === 'together') {
      const box = el('div', `mt-together mt-work--${sectionOf(m.work?.ref)}`);
      const stage = el('span', 'mt-stage');
      stage.append(bits.scene(m.work));
      box.append(stage);
      const row = m.raw?.row ?? m.invite;
      box.append(ctx.together && row ? ctx.together.card(row) : text(summary(m).text));
      out.push(box);
    }
    return out;
  }

  /** لحظة تعمل في مكانها، أو بطاقة العمل المعتادة ومعها نجوم من رشّحه. */
  function workNode(m) {
    const moment = ctx.moments ? momentOf(m) : null;
    if (moment) return momentCard(moment, { moments: ctx.moments, picture: () => (m.media ? fileOf(m) : null), bits, stars: m.stars ?? 0, mine: m.from === me(), label: m.work.at.label, openWork: () => ctx.openAt(m.work, bits.asWork(m.work)), preview: () => ctx.preview(bits.asWork(m.work), { chapter: { label: m.work.at.label, number: m.work.at.number ?? null } }), addSource: ctx.addSource });
    const card = bits.workCard(m.work);
    if (m.stars) card.append(starRow(m.stars, 17));
    return card;
  }
  /** ترشيح لشخص أو لمجموعة: بالكلمة والأيقونة، فوق البطاقة نفسها. */
  function kicker(m) {
    const mine = m.from === me();
    const group = !direct() && !m.to;
    const to = m.to ?? (direct() ? (mine ? conv()?.with : me()) : null);
    const k = el('span', `mt-kicker${group ? ' is-group' : ''}`);
    k.innerHTML = group ? ACTION_ICON.group : ACTION_ICON.person;
    k.append(el('span', null, group ? 'ترشيح للمجموعة' : `${mine ? `رشّحته ${li(kit.nameOf(to))}` : to === me() ? 'رشّحه لك' : `رشّحه ${li(kit.nameOf(to))}`}${m.onlyUs ? ' · بينكما' : ''}`));
    return k;
  }
  /** ما صار بترشيحك: من أضافه أو بدأه بعده. من صفوف المزامنة نفسها، لا وعد. */
  function outcome(m) {
    if (m.from !== me()) return null;
    const users = m.to ? [m.to] : (conv()?.memberIds ?? []).filter((u) => u !== me());
    const got = ctx.outcome?.(m.work.ref, users, m.at) ?? [];
    if (!got.length) return null;
    const box = el('span', 'mt-outcome');
    const started = got.filter((g) => g.started);
    const who = (started.length ? started : got).map((g) => g.userId);
    for (const u of who.slice(0, 3)) box.append(bits.face(u, 20));
    box.append(el('span', null, who.length > 2 ? `${countLabel(who.length, 'person')} ${started.length ? 'بدأوه' : 'أضافوه'}` : `${who.map(kit.nameOf).join(' و')} ${who.length === 1 ? (started.length ? 'بدأه' : 'أضافه') : started.length ? 'بدآه' : 'أضافاه'}`));
    return box;
  }

  function reactionRow(m) {
    if (!m.reactions?.length) return null;
    const groups = new Map();
    for (const r of m.reactions) groups.set(r.emoji, [...(groups.get(r.emoji) ?? []), r.userId]);
    const row = el('div', 'mt-reacts');
    for (const [emoji, users] of groups) {
      const mine = users.includes(me());
      const chip = button(`mt-react${mine ? ' is-mine' : ''}`, '', `${emoji} من ${users.map((u) => (u === me() ? 'أنت' : kit.nameOf(u))).join('، ')}`, (e) => { e.stopPropagation(); react(m, mine ? null : emoji); });
      chip.setAttribute('aria-pressed', String(mine));
      chip.append(el('span', 'mt-react-emoji', emoji));
      if (!direct()) { const faces = el('span', 'mt-react-faces'); for (const u of users.slice(0, 3)) faces.append(bits.face(u, 18)); chip.append(faces); }
      if (users.length > 3) chip.append(el('span', 'mt-react-more', `+${users.length - 3}`));
      row.append(chip);
    }
    return row;
  }
  function react(m, emoji) {
    store.react(id, m, emoji);
    navigator.vibrate?.(8);
  }

  function itemNode({ m, first, last }) {
    if (m.type === 'system') { const s = el('div', 'mt-system'); s.dataset.key = m.id; s.textContent = systemText(m, me(), kit.nameOf); return s; }
    const mine = m.from === me();
    const item = el('article', `mt-item ${mine ? 'is-mine' : 'is-theirs'}${first ? ' is-first' : ''}${last ? ' is-last' : ''}${m.pending ? ' is-pending' : ''}`);
    item.dataset.key = m.id;
    const group = !direct();
    if (!mine && group && first) { const n = button('mt-name', '', '', () => ctx.openProfile(m.from)); n.append(bits.name(m.from, 'mt-name-text')); item.append(n); }
    const line = el('div', 'mt-line');
    if (!mine && group) { const f = el('span', 'mt-face'); if (first) f.append(bits.face(m.from, 34)); line.append(f); }
    const body = el('div', `mt-body mt-body--${m.deleted ? 'gone' : m.type}`);
    body.append(...content(m));
    const cue = el('span', 'mt-cue');
    cue.innerHTML = bits.icon('reply', { size: 20 });
    line.append(cue, body);
    item.append(line);
    if (!m.deleted && m.type !== 'together') item.append(tools(m));
    const reacts = reactionRow(m);
    if (reacts) item.append(reacts);
    const tail = el('div', 'mt-tail');
    if (last || m.pending) {
      const t = el('span', 'mt-time');
      if (m.pending) t.innerHTML = bits.icon('clock', { size: 13 });
      const why = m.pending ? sealed.waiting(m, conv()?.with ? li(kit.nameOf(conv().with)) : 'للمجموعة') : null;
      if (why) t.replaceChildren(why); else t.append(el('time', null, m.pending ? 'تُرسل' : clockTime(m.at)));
      tail.append(t);
    }
    item.append(tail);
    if (!m.deleted) gestures(body, cue, m, mine);
    return item;
  }

  /** أدوات الفأرة: في الطرف الفارغ من سطر الرسالة، فلا تغطي كلامها ولا تُفتح قائمة لأبسط شيء. */
  function tools(m) {
    const box = el('span', 'mt-tools');
    if (store.canReact(m)) box.append(button('mt-tool', bits.icon('heart', { size: 18 }), 'تفاعل', (e) => openActions(m, e.currentTarget.closest('.mt-item'), true)));
    box.append(button('mt-tool', bits.icon('reply', { size: 18 }), 'رد', () => setReply(m.id)));
    if (store.can.forward) box.append(button('mt-tool', bits.icon('share', { size: 18 }), 'تحويل', () => o.onForward(m)));
    box.append(button('mt-tool', bits.icon('more', { size: 18 }), 'المزيد', (e) => openActions(m, e.currentTarget.closest('.mt-item'), true)));
    return box;
  }

  function sig({ m, first, last }) {
    const { raw, ...plain } = m;
    return JSON.stringify([plain, m.media?.sealed ? fileOf(m) : 0, first, last, m.replyTo ? summary(byId(m.replyTo)).text : 0, direct(), m.type === 'work' && m.from === me() ? ctx.outcome?.(m.work.ref, m.to ? [m.to] : conv()?.memberIds ?? [], m.at) : 0, raw?.row?.rev ?? 0]);
  }

  // ───────────────────────── الإيماءات ─────────────────────────

  /** السحب للرد والضغط المطوّل إيماءة واحدة، فلا تتسابقان. */
  function gestures(body, cue, m, mine) {
    let start = null;
    let moved = false;
    const direction = mine ? 1 : -1;
    const reset = () => { body.style.removeProperty('transform'); cue.style.removeProperty('opacity'); start = null; moved = false; };
    body.addEventListener('pointerdown', (e) => { if (e.pointerType !== 'mouse' && !e.target.closest('.mt-voice-bars')) start = { x: e.clientX, y: e.clientY, id: e.pointerId }; });
    body.addEventListener('pointermove', (e) => {
      if (!start || e.pointerId !== start.id) return;
      const dx = (e.clientX - start.x) * direction;
      const dy = Math.abs(e.clientY - start.y);
      if (!moved && dy > 10 && dy > Math.abs(dx)) return reset();
      if (dx <= 8) return;
      moved = true;
      const offset = Math.min(64, dx);
      body.style.transform = `translate3d(${offset * direction}px, 0, 0)`;
      cue.style.opacity = String(Math.min(1, offset / 52));
    });
    body.addEventListener('pointerup', (e) => {
      const done = moved && (e.clientX - start.x) * direction >= 52;
      const from = body.style.transform;
      const was = moved;
      reset();
      if (was) run(body, [{ transform: from }, { transform: 'none' }], { duration: DUR.small, easing: EASE.enter });
      if (!done) return;
      navigator.vibrate?.(12);
      setReply(m.id);
    });
    body.addEventListener('pointercancel', reset);
    // قائمة الرسالة بعد رفع الإصبع: لا تُنشأ أزرارها تحته
    onLongPress(body, () => setTimeout(() => { if (body.isConnected && node) openActions(m, body.closest('.mt-item')); }, 80));
  }

  // ───────────────────────── أفعال الرسالة ─────────────────────────

  function closeLayer() {
    if (!layer) return false;
    const old = layer;
    layer = null;
    layerKey = null;
    old.style.pointerEvents = 'none';
    // الشفافية النهائية مكتوبة قبل الحركة: انتهاؤها قبل الإزالة بإطار لا يومض الطبقة كاملة
    old.style.opacity = '0';
    list?.querySelector('.is-lifted')?.classList.remove('is-lifted');
    run(old, [{ opacity: 1 }, { opacity: 0 }], { duration: DUR.exit, easing: EASE.exit });
    setTimeout(() => old.remove(), reduced() ? 0 : DUR.exit);
    return true;
  }

  /** الرسالة تبقى مضيئة في مكانها وما حولها يخفت، والرموز فوقها والأفعال تحتها. */
  function openActions(m, item, compact = false) {
    closeLayer();
    if (!item || m.type === 'together') return;
    layerKey = m.id;
    // بقية تمرير سبق الضغطة لا تغلق ما فُتح للتو
    ownScrollAt = Date.now();
    layer = el('div', `mt-layer${compact ? ' is-compact' : ''}`);
    layer.append(button('mt-layer-dismiss', '', 'إغلاق خيارات الرسالة', closeLayer));
    const menu = el('div', 'mt-menu');
    menu.setAttribute('role', 'menu');
    menu.setAttribute('aria-label', 'خيارات الرسالة');
    if (store.canReact(m)) {
      const mine = m.reactions.find((r) => r.userId === me())?.emoji ?? null;
      const row = el('div', 'mt-menu-emojis');
      for (const emoji of REACTIONS) row.append(button(`mt-menu-emoji${emoji === mine ? ' is-on' : ''}`, emoji, `تفاعل ${emoji}`, () => { closeLayer(); react(m, emoji === mine ? null : emoji); }));
      row.append(button('mt-menu-emoji', bits.icon('plus', { size: 20 }), 'كل الرموز', () => { closeLayer(); allEmojis(m); }));
      menu.append(row);
    }
    const items = el('div', 'mt-menu-items');
    const add = (icon, label, fn, danger = false) => { const b = button(`mt-menu-item${danger ? ' is-danger' : ''}`, bits.icon(icon, { size: 20 }), '', () => { closeLayer(); fn(); }); b.setAttribute('role', 'menuitem'); b.append(el('span', null, label)); items.append(b); };
    if (!m.deleted) add('reply', 'رد', () => setReply(m.id));
    if (store.can.forward && !m.deleted) add('share', 'تحويل', () => o.onForward(m));
    if (m.type === 'text' && !m.deleted) add('copy', 'نسخ', () => navigator.clipboard?.writeText(m.body).then(() => ctx.toast('نُسخت'), () => ctx.toast('تعذّر النسخ')));
    // رد بعدها فاختفى وجهه من تحتها: وقت قراءته يبقى هنا
    if (m.from === me() && !m.pending && !m.deleted && store.readers(id, m).length) add('eye', 'من قرأها', () => openReaders(m));
    add('eyeOff', 'حذف عندي', () => store.remove(id, m, 'me'));
    if (store.canDelete(m) && !m.deleted) add('trash', 'حذف للجميع', () => store.remove(id, m, 'everyone'), true);
    menu.append(items);
    const origin = node.getBoundingClientRect();
    const target = item.querySelector('.mt-body');
    const box = target.getBoundingClientRect();
    if (!compact) {
      const lift = target.cloneNode(true);
      lift.classList.add('mt-lift');
      lift.style.cssText = `left:${box.left - origin.left}px;top:${Math.max(70, box.top - origin.top)}px;width:${box.width}px`;
      lift.inert = true;
      layer.append(lift);
    }
    layer.append(menu);
    node.append(layer);
    const anchor = compact ? item.querySelector('.mt-tools').getBoundingClientRect() : box;
    const p = actionPosition({ left: anchor.left - origin.left, top: anchor.top - origin.top, width: anchor.width, height: anchor.height }, origin, { width: menu.offsetWidth, height: menu.offsetHeight });
    menu.style.left = `${p.left}px`;
    menu.style.top = `${p.top}px`;
    run(layer, [{ opacity: 0 }, { opacity: 1 }], { duration: DUR.small, easing: EASE.move });
    run(menu, [{ transform: 'translate3d(0, 8px, 0) scale(0.96)' }, { transform: 'none' }], { duration: DUR.enter, easing: EASE.enter });
    if (compact) menu.querySelector('button')?.focus({ preventScroll: true });
  }

  function allEmojis(m) {
    ctx.openSheet((body) => {
      body.classList.add('ms-sheet');
      body.append(el('h3', null, 'تفاعل'));
      const box = el('div', 'ms-emoji-all');
      for (const [label, emojis] of EMOJI_GROUPS) {
        box.append(el('h4', null, label));
        const grid = el('div', 'ms-emoji-grid');
        for (const emoji of emojis) grid.append(button('ms-emoji', emoji, emoji, () => { ctx.closeSheet(); react(m, emoji); }));
        box.append(grid);
      }
      body.append(box);
    });
  }

  function jumpTo(key) {
    const find = () => list?.querySelector(`[data-key="${CSS.escape(key)}"]`);
    if (!find()) {
      const all = units(messages()), i = all.findIndex((u) => (u.rooms ?? [u]).some((r) => r.m.id === key));
      if (i >= 0) { if (all[i].rooms) unfolded.add(all[i].key); oldest = all[Math.max(0, i - 10)].key; paint(); }
    }
    const target = find();
    if (!target) return ctx.toast('الرسالة الأصلية لم تعد موجودة');
    target.scrollIntoView({ block: 'center', behavior: reduced() ? 'instant' : 'smooth' });
    run(target, [{ opacity: 1 }, { opacity: 0.35, offset: 0.35 }, { opacity: 1 }], { duration: DUR.big * 2, easing: EASE.move, delay: DUR.small, fill: 'none' });
  }

  // ───────────────────────── الرسم ─────────────────────────

  function startNode(c) {
    const box = el('div', 'mt-start');
    box.dataset.key = 'start';
    box.append(bits.convFace(c, 84), el('b', null, bits.convName(c)));
    const line = c.startsAt ? 'المحادثة تبدأ عندك من يوم انضمامك. ما قبله لا يظهر.' : c.kind === 'direct' ? (c.sealed ? '' : 'محادثة خاصة بينكما.') : c.kind === 'server' ? 'مجموعة الخادم. كل من يدخله يصير فيها.' : 'مجموعة يدخلها أي عضو في الخادم.';
    box.append(el('p', null, line));
    if (c.sealed) box.append(sealed.line(c));
    return box;
  }

  /** محادثة بلا كلام بعد: الفعلان اللذان يبدآنها، بكلمتيهما. */
  function hello(c) {
    const box = el('div', 'mt-hello');
    const rec = button('mt-hello-act', c.kind === 'direct' ? ACTION_ICON.person : ACTION_ICON.group, '', () => o.onRecommend('', () => {}));
    rec.append(el('span', null, 'رشّح عملًا'));
    const room = button('mt-hello-act', ACTION_ICON.room, '', () => o.onRoom());
    room.append(el('span', null, 'افتح غرفة'));
    box.append(rec, room);
    return box;
  }

  function paint() {
    if (!list || asleep) return;
    const c = conv();
    if (!c) return;
    const all = messages();
    pass = { conv: c, all, map: new Map(all.map((m) => [m.id, m])) };
    try { paintAll(c, all); } finally { pass = null; }
  }
  function paintAll(c, all) {
    paintHead();
    const fromBottom = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight;
    const every = units(all);
    const known = oldest ? every.findIndex((u) => u.key === oldest) : -1;
    const start = known >= 0 ? known : Math.max(0, every.length - FIRST);
    oldest = every[start]?.key ?? null;
    earlier = start;
    // المطوي سطر واحد، والمفتوح سطره ثم غرفه
    const lines = every.slice(start).flatMap((u) => (u.rooms ? [u, ...(unfolded.has(u.key) ? u.rooms : [])] : [u]));
    const rows = lines.filter((u) => u.m);
    const nodes = [];
    const startKey = `start:${c.startsAt}:${c.memberIds.length}:${bits.convName(c)}`;
    if (!start) {
      if (!dayNodes.has(startKey)) dayNodes.set(startKey, startNode(c));
      nodes.push(dayNodes.get(startKey));
    }
    let day = null;
    for (const row of lines) {
      const d = dayLabel((row.m ?? row.rooms[0].m).at ?? 0);
      if (d !== day) { day = d; if (!dayNodes.has(d)) dayNodes.set(d, el('div', 'mt-day', d)); nodes.push(dayNodes.get(d)); }
      if (row.rooms) { nodes.push(roomsLine(row)); continue; }
      const s = sig(row);
      const old = cache.get(row.m.id);
      const n = old?.sig === s ? old.node : itemNode(row);
      if (old?.node !== n) cache.set(row.m.id, { sig: s, node: n });
      nodes.push(n);
    }
    const live = pass.map;
    for (const key of cache.keys()) if (!live.has(key) && !key.startsWith('rooms:')) cache.delete(key);
    if (layer && layerKey && !live.has(layerKey)) closeLayer();
    const typists = store.typing(id);
    if (!all.length) { if (!dayNodes.has('hello')) dayNodes.set('hello', hello(c)); nodes.push(dayNodes.get('hello')); }
    if (typists.length) nodes.push(typingNode(typists));
    const newborn = nodes.filter((n) => n.parentNode !== list);
    nodes.forEach((n, i) => { if (list.children[i] !== n) list.insertBefore(n, list.children[i] ?? null); });
    while (list.children.length > nodes.length) list.lastElementChild.remove();
    if (follow) for (const n of newborn) follow.watch(n.querySelector?.('.mo'));
    paintReads(rows.map((r) => r.m));
    paintStand(c);

    const fresh = all.filter((m) => !shown.has(m.id));
    const firstPaint = shown.size === 0;
    for (const m of fresh) shown.add(m.id);
    ownScrollAt = Date.now();
    const mineFresh = fresh.some((m) => m.from === me());
    if (firstPaint || fromBottom < 160 || mineFresh) { toEnd(); jump.hidden = true; }
    else { scroller.scrollTop = scroller.scrollHeight - scroller.clientHeight - fromBottom; if (fresh.length) jump.hidden = false; }
    if (!firstPaint) for (const m of fresh.slice(-4)) {
      const n = cache.get(m.id)?.node;
      // رسالتك تصعد من حقل الكتابة، وما يصلك يظهر في مكانه
      if (n) run(n, [{ opacity: 0, transform: `translate3d(0, ${m.from === me() ? 36 : SHIFT.swap}px, 0)` }, { opacity: 1, transform: 'none' }], { duration: DUR.enter, easing: EASE.enter, fill: 'backwards' });
    }
    markRead();
  }
  /** بطاقة التشفير عند حقل الكتابة: القفل مكانه، والتذكير فوقه. ما كُتب في حقلها لا يُمحى برسمة جديدة. */
  function paintStand(c) {
    const stand = sealed.stand(c), old = foot?.querySelector(':scope > .sl-lock, :scope > .sl-pin');
    if ((old?.dataset.stand ?? null) === stand) return;
    old?.remove();
    const locked = Boolean(stand?.startsWith('lock'));
    bar.hidden = locked || recBar.hidden === false;
    if (!stand) return;
    const card = sealed.node(stand);
    card.dataset.stand = stand;
    foot.prepend(card);
    reveal([card]);
    if (pinned) toEnd();
  }
  const units = (all) => foldRooms(grouped(all), (m) => Boolean(ctx.together?.isOver?.(m.raw?.row ?? m.invite ?? {})));
  /** أسطر الغرف التي فتحها صاحبها في هذه المحادثة. */
  const unfolded = new Set();
  /** «انتهت 12 غرفة»: اللمسة تفتحها في مكانها، وثانية تطويها. */
  function roomsLine(unit) {
    const open = unfolded.has(unit.key), text = `انتهت ${countLabel(unit.rooms.length, 'room')}`, key = `${unit.key}:line`;
    const old = cache.get(key);
    if (old?.sig === `${text}:${open}`) return old.node;
    const line = button('mt-rooms', '', '', () => {
      if (!unfolded.delete(unit.key)) unfolded.add(unit.key);
      // ما تحت السطر ينزاح أو يرجع والسطر نفسه في مكانه تحت الإصبع
      const top = line.getBoundingClientRect().top;
      weave(list, () => {
        paint();
        const now = list.querySelector(`[data-key="${CSS.escape(key)}"]`);
        if (now) scroller.scrollTop += now.getBoundingClientRect().top - top;
        ownScrollAt = Date.now();
      });
    });
    line.dataset.key = key;
    line.setAttribute('aria-expanded', String(open));
    line.append(el('span', null, text));
    line.insertAdjacentHTML('beforeend', bits.icon('chevronDown', { size: 17 }));
    cache.set(key, { sig: `${text}:${open}`, node: line });
    return line;
  }
  /** واقف على آخر المحادثة: ما يطول تحته يبقيه عليها. */
  let pinned = true;
  const toEnd = () => { scroller.scrollTop = scroller.scrollHeight; pinned = true; };
  /** كم رسالة قبل أقدم مرسومة. */
  let earlier = 0;
  /** اقترب من أعلى المرسوم: أربعون قبله، وما تحت العين يبقى في مكانه. */
  function older() {
    if (!earlier) return;
    oldest = units(messages())[Math.max(0, earlier - STEP)]?.key ?? null;
    paint();
  }

  let typing = null;
  function typingNode(users) {
    const key = users.join();
    if (typing?.dataset.who === key) return typing;
    typing = el('div', 'mt-typing');
    typing.dataset.who = key;
    typing.setAttribute('role', 'status');
    const dots = el('span', 'mt-dots');
    dots.append(el('i'), el('i'), el('i'));
    typing.append(bits.face(users[0], 28), dots, el('span', 'mt-typing-text', users.length === 1 ? `${kit.nameOf(users[0])} يكتب` : `${users.length} يكتبون`));
    run(typing, [{ opacity: 0, transform: `translate3d(0, ${SHIFT.reveal}px, 0)` }, { opacity: 1, transform: 'none' }], { duration: DUR.enter, easing: EASE.enter, fill: 'backwards' });
    return typing;
  }

  /** وجه كل صديق عند آخر رسالة قرأها. وجهه ينزل معه، فلا يتكرر تحت كل رسالة. */
  function paintReads(all) {
    const marks = readMarks(all, (m) => store.readers(id, m), me());
    for (const [key, { node: n }] of cache) {
      const users = marks.get(key) ?? [];
      const old = n.querySelector('.mt-seen');
      if ((old?.dataset.who ?? '') === users.join()) continue;
      old?.remove();
      if (!users.length || n.classList.contains('mt-system')) continue;
      const m = byId(key);
      const box = button('mt-seen', '', `قرأها ${users.map(kit.nameOf).join('، ')}`, () => openReaders(m));
      box.dataset.who = users.join();
      for (const u of users.slice(0, FACES)) box.append(bits.face(u, 20));
      if (users.length > FACES) box.append(el('span', 'mt-seen-more', `+${users.length - FACES}`));
      n.querySelector('.mt-tail').append(box);
    }
  }
  function openReaders(m) {
    ctx.openSheet((body) => {
      body.classList.add('ms-sheet');
      body.append(el('h3', null, 'من قرأها'));
      for (const r of store.readers(id, m)) {
        const row = el('div', 'ms-person');
        const copy = el('span', 'ms-person-copy');
        const when = r.seenAt ? `${dayLabel(r.seenAt)} ${clockTime(r.seenAt)}` : r.seen ? 'قرأها' : 'لم تُقرأ بعد';
        copy.append(el('bdi', 'ms-person-name', kit.nameOf(r.id)), el('span', 'ms-person-line', when));
        row.append(bits.face(r.id, 44), copy);
        body.append(row);
      }
    });
  }

  function markRead() {
    // محادثة فتحها الكمبيوتر بنفسه لا تُعد مقروءة حتى تلمسها
    if (!scroller || quiet || document.hidden || scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight > 120) return;
    const all = messages();
    const newest = all.filter((m) => m.from !== me() && m.type !== 'system').at(-1);
    if (!newest || newest.at <= lastRead) return;
    lastRead = newest.at;
    store.markRead(id, newest.at);
    for (const m of all) if (m.raw && (m.viaRoom || m.conv === SERVER_ROOM) && m.from !== me() && (m.type === 'work' || m.type === 'frame')) ctx.markSeen(m.raw.type, m.raw.row.id);
  }

  // ───────────────────────── الكتابة ─────────────────────────

  function setReply(key) {
    replyTo = key;
    const m = key ? byId(key) : null;
    replyBar.replaceChildren();
    replyBar.hidden = !m;
    if (!m) return;
    const s = summary(m);
    const text = el('span', 'mt-replying-text');
    const who = el('span', 'mt-replying-who', 'رد على ');
    who.append(bits.name(m.from, 'mt-replying-name', true));
    text.append(who, el('bdi', 'mt-replying-snip', s.text));
    replyBar.append(text, button('mt-icon', bits.icon('close', { size: 19 }), 'إلغاء الرد', () => setReply(null)));
    run(replyBar, [{ opacity: 0, transform: `translate3d(0, ${SHIFT.swap}px, 0)` }, { opacity: 1, transform: 'none' }], { duration: DUR.enter, easing: EASE.enter });
    field.focus();
  }
  function paintAction() {
    const send = field.value.trim().length > 0;
    const want = send ? 'send' : 'mic';
    if (action.dataset.mode === want) return;
    const first = !action.dataset.mode;
    action.dataset.mode = want;
    action.setAttribute('aria-label', send ? 'أرسل' : 'سجّل رسالة صوتية');
    action.title = action.getAttribute('aria-label');
    action.classList.toggle('is-send', send);
    action.innerHTML = bits.icon(want, { size: 22 });
    if (!first) press(action);
  }
  const grow = () => { field.style.height = 'auto'; field.style.height = `${Math.min(field.scrollHeight, 148)}px`; };
  function clearField() { field.value = ''; o.drafts.delete(id); grow(); setReply(null); paintAction(); store.setTyping(id, false); }
  function sendText() {
    const body = field.value.trim();
    if (!body) return;
    const reply = replyTo;
    clearField();
    store.send(id, { type: 'text', body, ...(reply ? { replyTo: reply } : {}) });
  }
  function noteTyping() {
    if (!store.can.typing) return;
    const to = id;
    store.setTyping(to, field.value.trim().length > 0);
    clearTimeout(typingTimer);
    typingTimer = setTimeout(() => store.setTyping(to, false), 5_000);
  }

  let starting = false; // لمستان سريعتان كانتا تفتحان تسجيلين، والأول يضيع مرجعه فيبقى الميكروفون مفتوحًا
  async function startVoice() {
    if (recording || starting) return;
    starting = true;
    const levels = el('div', 'mt-rec-levels');
    const clock = el('time', 'mt-rec-time', '0:00');
    try {
      recording = await startRecording({
        onLevel: (lv) => { const b = el('i'); b.style.setProperty('--v', String(Math.max(0.12, lv))); levels.append(b); if (levels.children.length > 44) levels.firstChild.remove(); clock.textContent = formatDuration(recording?.elapsed() ?? 0); },
        onLimit: () => void finishVoice({ review: true }),
      });
    } catch (e) {
      recording = null;
      starting = false;
      return ctx.toast(e?.code === 'denied' ? 'اسمح لـVANTARA بالميكروفون من إعدادات الجهاز' : 'التسجيل غير متاح على هذا الجهاز');
    }
    starting = false;
    navigator.vibrate?.(12);
    recBar.replaceChildren(
      button('mt-icon', bits.icon('trash', { size: 21 }), 'احذف التسجيل', () => { recording?.cancel(); recording = null; showBar(); }),
      el('i', 'mt-rec-dot'), clock, levels,
      button('mt-icon mt-rec-stop', bits.icon('check', { size: 23 }), 'أوقف واسمعه قبل الإرسال', () => void finishVoice({ review: true })),
      button('mt-act is-send', bits.icon('send', { size: 22 }), 'أرسل الصوت الآن', () => void finishVoice()),
    );
    bar.hidden = true;
    recBar.hidden = false;
  }
  function showBar() { dropDraft(); recBar.hidden = true; bar.hidden = false; }
  async function finishVoice({ review = false } = {}) {
    const rec = recording;
    const to = id;
    recording = null;
    if (!rec) return showBar();
    const out = await rec.stop();
    if (!out) { showBar(); return ctx.toast('التسجيل قصير، لم يُرسل'); }
    if (review && id === to && node) return reviewVoice(to, out);
    showBar();
    const reply = replyTo;
    setReply(null);
    await sendVoice(to, out, reply);
  }
  /** تسجيل متوقف لم يُرسل: يسمعه صاحبه، ثم يرسله أو يسجّل غيره أو يحذفه (المالك، 30 ديسمبر). */
  let draftVoice = null;
  function dropDraft() {
    if (!draftVoice) return;
    draftVoice.sound.pause();
    URL.revokeObjectURL(draftVoice.sound.src);
    draftVoice = null;
  }
  function reviewVoice(to, out) {
    dropDraft();
    const sound = new Audio(URL.createObjectURL(out.blob));
    draftVoice = { sound };
    const play = button('mt-voice-play', '', 'اسمع التسجيل', () => { if (sound.paused) void sound.play().catch(() => ctx.toast('تعذّر تشغيل التسجيل')); else sound.pause(); });
    const bars = el('div', 'mt-voice-bars');
    for (const v of out.waveform) { const b = el('i'); b.style.setProperty('--v', String(Math.max(0.14, Math.min(1, v)))); bars.append(b); }
    const time = el('span', 'mt-voice-time', formatDuration(out.durationMs));
    // مدة التسجيل من المسجّل نفسه: ملف WebM لا يعرف مدته قبل نهايته
    const length = out.durationMs / 1000;
    const paintIt = () => {
      play.innerHTML = bits.icon(sound.paused ? 'play' : 'pause', { size: 19, filled: true });
      const upto = Math.round(Math.min(1, sound.currentTime / length) * bars.children.length);
      [...bars.children].forEach((b, i) => b.classList.toggle('on', i < upto));
      time.textContent = formatDuration(sound.currentTime > 0 && !sound.ended ? sound.currentTime * 1000 : out.durationMs);
    };
    for (const e of ['play', 'pause', 'timeupdate']) sound.addEventListener(e, paintIt);
    sound.addEventListener('ended', () => { sound.currentTime = 0; paintIt(); });
    bars.onclick = (e) => { const r = bars.getBoundingClientRect(); sound.currentTime = Math.min(1, Math.max(0, (r.right - e.clientX) / r.width)) * length; paintIt(); };
    paintIt();
    recBar.replaceChildren(
      button('mt-icon', bits.icon('trash', { size: 21 }), 'احذف التسجيل', showBar),
      button('mt-icon', bits.icon('mic', { size: 21 }), 'سجّل من جديد', () => { dropDraft(); void startVoice(); }),
      play, bars, time,
      button('mt-act is-send', bits.icon('send', { size: 22 }), 'أرسل الصوت', () => { const reply = replyTo; showBar(); setReply(null); void sendVoice(to, out, reply); }),
    );
    bar.hidden = true;
    recBar.hidden = false;
  }
  /** محادثة مشفرة: الملف يبقى مع رسالته في الصندوق ويُرفع مقفلًا، ويُعرض من الجهاز فورًا. */
  async function sealedFile(to, blob) {
    if (!store.conversations().find((c) => c.id === to)?.sealed) return null;
    return { file: new Uint8Array(await blob.arrayBuffer()), preview: URL.createObjectURL(blob), media: { type: blob.type } };
  }
  /** الرفع ثم الرسالة. فشل الرفع لا يضيّع الصوت: يبقى في مكانه حتى تعيده أو تحذفه. */
  async function sendVoice(to, out, reply) {
    try {
      const own = await sealedFile(to, out.blob);
      if (own) { store.send(to, { type: 'voice', ...own, media: { ...own.media, durationMs: out.durationMs, waveform: out.waveform }, ...(reply ? { replyTo: reply } : {}) }); return; }
      const up = await store.uploadMedia(out.blob);
      store.send(to, { type: 'voice', media: { key: up.hash, durationMs: out.durationMs, waveform: out.waveform }, ...(reply ? { replyTo: reply } : {}) });
      // نجح هذا وحده: صوت آخر فشل قبله يبقى له زره
      if (failedVoice?.out === out) failedVoice = null;
    } catch { failedVoice = { to, out, reply }; ctx.toast('لم يُرسل الصوت. أعد الإرسال من الأسفل'); }
    paintFailed();
  }
  function paintFailed() {
    foot?.querySelector('.mt-failed')?.remove();
    if (!failedVoice || failedVoice.to !== id || !foot) return;
    const box = el('div', 'mt-failed');
    const retry = button('mt-failed-go', '', '', () => void sendVoice(failedVoice.to, failedVoice.out, failedVoice.reply));
    retry.textContent = 'أعد الإرسال';
    const drop = button('mt-failed-drop', '', '', () => { failedVoice = null; paintFailed(); });
    drop.textContent = 'احذف';
    box.append(el('span', null, `رسالة صوتية لم تُرسل (${formatDuration(failedVoice.out.durationMs)})`), retry, drop);
    foot.prepend(box);
  }

  async function sendPhotos(files) {
    const to = id;
    const picked = [...files].slice(0, 6);
    const note = el('div', 'mt-failed');
    const said = el('span');
    note.append(said);
    note.setAttribute('role', 'status');
    for (const [i, f] of picked.entries()) {
      said.textContent = picked.length > 1 ? `نرفع الصورة ${i + 1} من ${picked.length}…` : 'نرفع الصورة…';
      if (!note.isConnected && id === to) foot?.prepend(note);
      try {
        const { blob, width, height, gif } = await prepareChatImage(f);
        const own = await sealedFile(to, blob);
        if (own) { store.send(to, { type: 'image', ...own, media: { ...own.media, gif, width, height } }); continue; }
        const up = await store.uploadMedia(blob);
        store.send(to, { type: 'image', media: { key: up.hash, gif, width, height } });
      } catch (e) {
        ctx.toast(e?.code === 'too_large' ? 'الصورة المتحركة كبيرة. الحد 1.3 ميجابايت' : e?.status === 413 ? 'امتلأت مساحة صورك على الخادم. احذف رسائل فيها صور قديمة' : 'لم تُرسل الصورة. تحقق من الاتصال وأعد المحاولة');
      }
    }
    note.remove();
  }
  function openPlus() {
    const file = el('input');
    file.type = 'file';
    file.accept = 'image/*';
    file.multiple = true;
    file.onchange = () => void sendPhotos(file.files ?? []);
    ctx.openSheet((body) => {
      body.classList.add('ms-sheet');
      const add = (icon, title, text, fn) => { const b = button('ms-choice', icon, '', () => { ctx.closeSheet(); fn(); }); const c = el('span', 'ms-person-copy'); c.append(el('b', 'ms-person-name', title), el('span', 'ms-person-line', text)); b.append(c); body.append(b); };
      const c = conv();
      const name = bits.convName(c);
      const others = countLabel(c.memberIds.length - 1, 'person');
      body.append(el('h3', null, name));
      if (direct()) add(ACTION_ICON.person, `رشّح ${li(name)} عملًا`, 'يصل محادثتكما وحدها، ومعه مكانك فيه', () => o.onRecommend(field.value.trim(), clearField));
      else add(ACTION_ICON.group, 'رشّح عملًا للمجموعة', `يراه ${others}`, () => o.onRecommend(field.value.trim(), clearField));
      add(ACTION_ICON.room, 'افتح غرفة معًا', `جلسة تبدأ الآن مع ${direct() ? name : toPeople(c.memberIds.length - 1)}`, () => o.onRoom());
      if (store.can.image) add(bits.icon('image', { size: 22 }), 'صورة أو GIF', 'من جهازك، والمتحركة تبقى متحركة', () => file.click());
    });
  }

  function composer() {
    foot = el('footer', 'mt-compose');
    replyBar = el('div', 'mt-replying');
    replyBar.hidden = true;
    bar = el('div', 'mt-bar');
    const wrap = el('div', 'mt-field');
    field = el('textarea');
    field.rows = 1;
    field.placeholder = 'اكتب رسالة';
    field.dir = 'auto';
    field.setAttribute('aria-label', 'اكتب رسالة');
    field.oninput = () => { grow(); paintAction(); o.drafts.set(id, field.value); noteTyping(); };
    field.onkeydown = (e) => {
      if (e.key !== 'Enter' || e.isComposing) return;
      // الكمبيوتر: Enter يرسل وShift+Enter سطر جديد. الجوال: Enter سطر جديد
      if (e.ctrlKey || e.metaKey || (fine() && !e.shiftKey)) { e.preventDefault(); sendText(); }
    };
    field.onpaste = (e) => { const files = [...(e.clipboardData?.files ?? [])].filter((f) => f.type.startsWith('image/')); if (files.length && store.can.image) { e.preventDefault(); void sendPhotos(files); } };
    wrap.append(field);
    action = button('mt-act');
    action.onclick = () => (field.value.trim() ? sendText() : void startVoice());
    bar.append(button('mt-icon mt-plus', bits.icon('plus', { size: 24 }), 'رشّح، أو افتح غرفة، أو أرسل صورة', openPlus), wrap, action);
    recBar = el('div', 'mt-bar mt-bar--rec');
    recBar.hidden = true;
    foot.append(replyBar, bar, recBar);
    return foot;
  }

  // ───────────────────────── فتح وإغلاق ─────────────────────────

  /** الكيبورد: الشاشة تتبع الجزء الظاهر فعلًا، فلا يختفي حقل الكتابة تحته. */
  const onViewport = () => {
    if (!node || !o.overlay) return;
    const vv = window.visualViewport;
    const atEnd = scroller && scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 40;
    node.style.height = vv ? `${vv.height}px` : '';
    node.style.top = vv ? `${vv.offsetTop}px` : '';
    if (atEnd) toEnd();
  };

  function build() {
    node = el('section', `mt${o.overlay ? ' mt--overlay' : ''}`);
    head = el('header', 'mt-head');
    scroller = el('div', 'mt-scroll');
    list = el('div', 'mt-list');
    list.setAttribute('role', 'log');
    scroller.append(list);
    jump = button('mt-jump', `<span>رسائل جديدة</span>${bits.icon('chevronDown', { size: 17 })}`, '', () => { scroller.scrollTo({ top: scroller.scrollHeight, behavior: reduced() ? 'instant' : 'smooth' }); jump.hidden = true; });
    jump.hidden = true;
    scroller.addEventListener('scroll', () => {
      if (asleep) return;
      pinned = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 40;
      if (layer && !layer.classList.contains('mt-viewer') && Date.now() - ownScrollAt > 150) closeLayer();
      if (scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 80) { jump.hidden = true; markRead(); }
      if (scroller.scrollTop < 700) older();
    }, { passive: true });
    // صورة تكتمل بعد الرسم تزيد الطول: من كان في آخر المحادثة يبقى في آخرها
    scroller.addEventListener('load', () => { if (pinned && Date.now() - ownScrollAt < 2_000) toEnd(); }, true);
    node.append(head, scroller, jump, composer());
    node.addEventListener('pointerdown', () => { if (quiet) { quiet = false; markRead(); } }, true);
    host.append(node);
    if (ctx.moments && globalThis.IntersectionObserver) follow = followMoments({ scroller, moments: ctx.moments, place: ctx.placeMoment });
    if (o.overlay) { window.visualViewport?.addEventListener('resize', onViewport); window.visualViewport?.addEventListener('scroll', onViewport); }
  }

  function open(convId, focus, { quiet: silent = false } = {}) {
    if (asleep) wake();
    if (id === convId && node) { quiet = false; markRead(); if (focus) jumpTo(focus); return; }
    quiet = silent;
    if (recording) { recording.cancel(); recording = null; }
    dropDraft();
    const swap = Boolean(node);
    if (swap) ctx.moments?.rest();
    closeLayer();
    cache.clear();
    dayNodes.clear();
    shown.clear();
    unfolded.clear();
    lastRead = 0;
    oldest = null;
    id = convId;
    if (!node) build();
    list.replaceChildren();
    showBar();
    setReply(null);
    field.value = o.drafts.get(id) ?? '';
    grow();
    paintAction();
    node.setAttribute('aria-label', bits.convName(conv() ?? { kind: 'group', name: 'محادثة', memberIds: [] }));
    onViewport();
    paint();
    paintFailed();
    if (swap) run(list, [{ opacity: 0, transform: `translate3d(0, ${SHIFT.reveal}px, 0)` }, { opacity: 1, transform: 'none' }], { duration: DUR.enter, easing: EASE.enter, fill: 'backwards' });
    if (focus) requestAnimationFrame(() => jumpTo(focus));
    // بعد أن تنتهي حركة الدخول: ما فوق الشاشتين جاهز قبل أن يصعد إليه
    const mine = id;
    setTimeout(() => { if (node && id === mine && !asleep && scroller.scrollTop > 0) older(); }, DUR.page + 400);
  }

  function destroy() {
    clearTimeout(typingTimer);
    layer?.remove();
    layer = null;
    dropDraft();
    recording?.cancel();
    recording = null;
    if (id) store.setTyping(id, false);
    window.visualViewport?.removeEventListener('resize', onViewport);
    window.visualViewport?.removeEventListener('scroll', onViewport);
    cache.clear();
    dayNodes.clear();
    follow?.destroy();
    follow = null;
    ctx.moments?.rest();
    const old = node;
    node = list = scroller = head = foot = null;
    id = null;
    asleep = false;
    return old;
  }

  /**
   * فُتح فوقها فريم أو عمل أو قارئ: تنام كما هي وترجع في مكانها، لا تُهدم. كان الرجوع من فريم يخرجك من المجموعة كلها.
   */
  let nap = 0;
  function sleep(until = null) {
    if (!node || asleep) return;
    asleep = true;
    const mine = ++nap;
    place = scroller.scrollTop;
    closeLayer();
    ctx.moments?.rest();
    if (recording) { recording.cancel(); recording = null; showBar(); }
    field?.blur();
    node.inert = true;
    // تبقى مرسومة حتى يجهز ما فُتح منها ثم تذوب فيه: لا تظهر القائمة التي تحتها بينهما
    const rest = () => { if (asleep && nap === mine && node) node.classList.add('is-asleep'); };
    if (!until) return rest();
    void Promise.resolve(until).catch(() => {}).then(() => {
      if (!asleep || nap !== mine || !node) return;
      if (o.overlay) layerOut(node, rest); else rest();
    });
  }
  function wake() {
    if (!node || !asleep) return;
    asleep = false;
    nap += 1;
    const hidden = node.classList.contains('is-asleep');
    node.classList.remove('is-asleep');
    node.inert = false;
    // وما تحتها مخفي طوال ذلك (hub.js: cover)، فلا تُرى القائمة من خلالها
    if (hidden && o.overlay) layerIn(node);
    onViewport();
    scroller.scrollTop = place;
    ownScrollAt = Date.now();
    paint();
  }
  let place = 0;

  return {
    open, paint, paintHead, closeLayer, destroy, sleep, wake,
    forgetPeople() { cache.clear(); dayNodes.clear(); if (head) delete head.dataset.sig; },
    get id() { return id; },
    get asleep() { return asleep; },
    get node() { return node; },
    get face() { return head?.querySelector('.ms-face') ?? null; },
    focus: () => field?.focus({ preventScroll: true }),
  };
}
