/**
 * «اللحظة» داخل مشغّل ويندوز: الفيديو نفسه يصغر إلى إطاره ويبقى يعمل، وتحته شريط صوره، وبجانبه النجوم والكلمة ولمن.
 * نفس تصميم MomentStudio.kt وحدوده (lib/moment.js).
 *
 * الفيديو نافذة mpv تحت هذه الطبقة الشفافة، فلا يُصغّره HTML: mpv يترك هوامش حوله (`moment-frame`) إطارًا بإطار، وما
 * حول الإطار يُغطى هنا بقطعة واحدة سوداء مثقوبة (`pm-cut`) تتحرك معه، فالزوايا ناعمة ولا يظهر تأخر بينهما.
 *
 * هذه الصفحة عرض فقط كبقية الطبقة: كل فعل أمر إلى player.js، وصور الشريط تصل في `state.thumb` واحدة واحدة.
 */
import { CLIP, initialRange, moveEdge, placeUnit } from '../lib/moment.js';
import { clock } from '../lib/moment-time.js';
import { DUR, EASE, press, reduced, run } from '../v35/motion-system.js';
import { starPicker } from '../v35/moment/stars.js';

/** نافذة الشريط حول اللحظة: ما يكفي لتحريك مقطع كامل قبلها أو بعدها. */
const WINDOW = Object.freeze({ before: 28_000, after: 16_000 });
const THUMB_STEP = 1000;
const li = (name) => (!/^[\u0600-\u06FF]/.test(name) ? `لـ${name}` : name.startsWith('ال') ? `لل${name.slice(2)}` : `ل${name}`);
const seconds = (r) => `${Math.max(1, Math.round((r.endMs - r.startMs) / 1000))} ث`;
/** قيمة منحنى `EASE.move` عند زمن (0..1): هوامش mpv أرقام لا CSS، فتُحسب بالمنحنى نفسه. الشيء نفسه ينتقل، فلا يقفز أوله. */
export function easeAt(t, [x1, y1, x2, y2] = [0.4, 0, 0.2, 1]) {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  const at = (a, b, u) => 3 * a * u * (1 - u) ** 2 + 3 * b * u ** 2 * (1 - u) + u ** 3;
  let lo = 0, hi = 1;
  for (let i = 0; i < 24; i++) { const mid = (lo + hi) / 2; if (at(x1, x2, mid) < t) lo = mid; else hi = mid; }
  return at(y1, y2, (lo + hi) / 2);
}

/** أين يقف الفيديو (نِسب من النافذة)، ومقاسات ما حوله. لوحة يمينًا، وفيديو يسارًا، والشريط بعرضها تحتهما. */
export function studioLayout(width, height) {
  const pad = Math.round(Math.max(20, Math.min(48, width * 0.03)));
  const head = 76, strip = Math.round(Math.max(56, Math.min(96, height * 0.11))), time = 34, foot = Math.round(Math.max(16, height * 0.035));
  const panel = Math.round(Math.max(280, Math.min(400, width * 0.29)));
  const stripTop = height - foot - strip;
  const roomW = width - pad * 2 - panel - 40, roomH = stripTop - time - head - 12;
  const w = Math.max(160, Math.min(roomW, (roomH * 16) / 9)), h = (w * 9) / 16;
  const x = pad + (roomW - w) / 2, y = head + (roomH - h) / 2;
  return { pad, head, strip, stripTop, time, panel, frame: { x, y, width: w, height: h }, margins: { left: x / width, top: y / height, right: 1 - (x + w) / width, bottom: 1 - (y + h) / height } };
}

/**
 * @param {{ doc: Document, root: HTMLElement, cmd: (name: string, value?: any) => void, timers: object, state: () => object, onClose: () => void, toast: (text: string) => void, icons: object }} o
 */
export function createMomentStudio({ doc, root, cmd, timers = globalThis, state, onClose, toast, icons }) {
  const el = (tag, cls, text) => { const n = doc.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
  const button = (cls, label, fn) => { const b = el('button', cls); b.type = 'button'; if (label) { b.setAttribute('aria-label', label); b.title = label; } b.onclick = (e) => { e.stopPropagation(); fn(e); }; return b; };
  const frame = (fn) => (globalThis.requestAnimationFrame ? requestAnimationFrame(fn) : timers.setTimeout(() => fn(Date.now()), 16));
  let live = null;

  function open(start = 'clip') {
    if (live) return;
    const s = state();
    const duration = Number(s.duration) || 0;
    if (!s.ready || duration < CLIP.min) return toast('انتظر حتى يبدأ التشغيل');
    const at = Math.max(0, Math.min(duration, Math.round(s.position ?? 0)));
    const me = live = {
      kind: 'clip', range: initialRange(at, duration), frameMs: at, stars: 0, to: new Set(), dragging: false, thumbs: new Map(), asked: null, askTimer: 0, layout: null,
      lo: Math.max(0, at - WINDOW.before), hi: Math.max(CLIP.min, Math.min(duration, at + WINDOW.after)), progress: 0, moving: 0, closed: false,
    };
    const place = { episode: s.episode, season: s.season ?? null, movie: Boolean(s.movie) };
    const node = me.node = el('section', `pm${s.tone === 'cinema' ? ' pm--cinema' : ''}`);
    node.dir = 'rtl';
    node.setAttribute('role', 'dialog');
    node.setAttribute('aria-label', 'اللحظة');
    const cut = el('i', 'pm-cut');
    cut.setAttribute('aria-hidden', 'true');

    // الرأس
    const head = el('header', 'pm-head');
    const back = button('pm-close', 'ارجع إلى الفيديو', () => close());
    back.innerHTML = '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>';
    const names = el('div', 'pm-names');
    const title = el('span', 'pm-title');
    title.append(el('bdi', null, s.title ?? ''), el('span', null, ` · ${placeUnit(place)}`));
    names.append(el('b', null, 'اللحظة'), title);
    head.append(back, names);

    // اللوحة
    const panel = el('div', 'pm-panel');
    const tabs = el('div', 'pm-tabs');
    tabs.setAttribute('role', 'tablist');
    tabs.dataset.tabMotion = 'self';
    for (const [id, label] of [['clip', 'مقطع'], ['frame', 'فريم'], ['whole', s.movie ? 'الفيلم' : 'الحلقة']]) {
      const b = button('pm-tab', '', () => setKind(id));
      b.setAttribute('role', 'tab');
      b.dataset.kind = id;
      b.append(el('span', null, label));
      tabs.append(b);
    }
    const rate = me.rate = starPicker({ doc, label: 'تقييمك', size: 30 });
    const note = el('input', 'pm-note');
    Object.assign(note, { type: 'text', placeholder: 'أضف كلمة', maxLength: 490 });
    note.dir = 'auto';
    note.setAttribute('aria-label', 'أضف كلمة');
    const people = el('div', 'pm-people');
    const targets = (s.friends ?? []).filter((f) => f?.userId);
    for (const f of targets) people.append(person(f));
    if (!targets.length) people.append(el('p', 'pm-none', 'أصدقاؤك يظهرون هنا أول ما يدخلون خادمك.'));
    const go = me.go = button('pm-send', '', () => void send());
    panel.append(tabs, rate.node, note, people, go);

    // الشريط
    const stripTime = el('div', 'pm-time');
    const range = el('span', 'pm-range'); range.dir = 'ltr';
    const len = el('b', 'pm-len');
    stripTime.append(range, len);
    const strip = el('div', 'pm-strip');
    strip.dir = 'ltr';
    const film = el('div', 'pm-film');
    const sel = el('div', 'pm-sel');
    const grip = (edge, label) => { const g = el('span', `pm-grip pm-grip--${edge}`); g.dataset.grab = edge; g.tabIndex = 0; g.setAttribute('role', 'slider'); g.setAttribute('aria-label', label); return g; };
    const gripStart = grip('start', 'بداية المقطع'), gripEnd = grip('end', 'نهاية المقطع');
    const dimL = el('i', 'pm-dim'), dimR = el('i', 'pm-dim'), play = el('i', 'pm-head-line');
    sel.append(gripStart, gripEnd, play);
    strip.append(film, dimL, dimR, sel);
    node.append(cut, head, panel, stripTime, strip);
    root.append(node);
    root.classList.add('pp--moment');
    Object.assign(me, { cut, head, panel, film, sel, dimL, dimR, play, strip, range: me.range, rangeText: range, len, tabs, note, people, stripTime, gripStart, gripEnd, targets });

    function person(f) {
      const b = button('pm-person', f.displayName, () => {
        // أشخاص (رسالة لكل واحد) أو مجموعة واحدة: لا يختلطان، كما في ورقة «رشّح»
        const group = f.kind === 'group';
        if (me.to.has(f)) me.to.delete(f);
        else { for (const x of [...me.to]) if (group || x.kind === 'group') me.to.delete(x); me.to.add(f); }
        for (const n of people.children) { const on = me.to.has(n._target); n.classList.toggle('is-on', on); n.setAttribute('aria-pressed', String(on)); }
        press(b.querySelector('.pm-face'));
        paintGo();
      });
      b._target = f;
      b.setAttribute('aria-pressed', 'false');
      const face = el('span', `pm-face${f.kind === 'group' ? ' pm-face--group' : ''}`);
      if (f.kind === 'group') face.innerHTML = icons.users ?? '';
      else face.append(el('span', null, Array.from(f.displayName || '؟')[0]));
      if (/^(?:https?:\/\/|data:image\/|blob:|\/)/i.test(String(f.avatar ?? ''))) { const img = el('img'); img.alt = ''; img.onerror = () => img.remove(); img.src = f.avatar; face.append(img); }
      const check = el('i', 'pm-check');
      check.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.6 4.6L19 7.6"/></svg>';
      face.append(check);
      b.append(face, el('bdi', 'pm-name', f.displayName));
      return b;
    }

    cmd('moment-open');
    arrange();
    setKind(start);
    paintGo();
    bindStrip(me);
    move(true);
    const parts = [head, panel, stripTime, strip];
    parts.forEach((n, i) => run(n, [{ opacity: 0, transform: 'translate3d(0, 18px, 0)' }, { opacity: 1, transform: 'none' }], { duration: DUR.enter, easing: EASE.enter, delay: DUR.small + i * 30, fill: 'backwards' })); // بعد أن يفسح الفيديو مكانها، فلا كلام فوقه
    ask();
  }

  // ───────────────────────── التوزيع وحركة الفيديو ─────────────────────────

  function arrange() {
    const me = live;
    if (!me) return;
    const box = root.getBoundingClientRect?.() ?? {};
    const width = box.width || 1280, height = box.height || 720;
    const l = me.layout = studioLayout(width, height);
    me.size = { width, height };
    const css = (n, v) => me.node.style.setProperty(n, `${Math.round(v)}px`);
    css('--pm-pad', l.pad); css('--pm-head', l.head); css('--pm-panel', l.panel); css('--pm-strip', l.strip); css('--pm-strip-top', l.stripTop);
    css('--pm-x', l.frame.x); css('--pm-y', l.frame.y); css('--pm-w', l.frame.width); css('--pm-h', l.frame.height);
    if (!me.moving) pose(me.progress);
    slots();
    paintStrip();
  }

  /** بين الشاشة (0) والإطار (1): الهوامش إلى mpv، والقطعة المثقوبة هنا، بالقيمة نفسها. */
  function pose(p) {
    const me = live;
    if (!me?.layout) return;
    me.progress = p;
    const { margins, frame: f } = me.layout, { width, height } = me.size;
    cmd('moment-frame', { left: margins.left * p, top: margins.top * p, right: margins.right * p, bottom: margins.bottom * p });
    const sx = 1 + (width / f.width - 1) * (1 - p), sy = 1 + (height / f.height - 1) * (1 - p);
    me.cut.style.transform = `translate(${-f.x * (1 - p)}px, ${-f.y * (1 - p)}px) scale(${sx}, ${sy})`;
  }

  function move(into, done = null) {
    const me = live;
    const from = me.progress, to = into ? 1 : 0;
    if (reduced()) { pose(to); done?.(); return; }
    const token = me.moving = (me.token = (me.token ?? 0) + 1);
    const ms = into ? DUR.big : DUR.enter;
    let begun = null;
    const step = (now) => {
      if (live !== me || me.moving !== token) return;
      begun ??= now;
      const t = Math.min(1, (now - begun) / ms);
      pose(from + (to - from) * easeAt(t));
      if (t < 1) return void frame(step);
      me.moving = 0;
      done?.();
    };
    frame(step);
  }

  // ───────────────────────── الشريط ─────────────────────────

  function slots() {
    const me = live;
    const width = me.size.width - me.layout.pad * 2;
    const count = Math.max(6, Math.min(16, Math.round(width / ((me.layout.strip * 16) / 9))));
    if (me.film.childElementCount === count) return;
    me.times = Array.from({ length: count }, (_, i) => Math.round((me.lo + ((me.hi - me.lo) * (2 * i + 1)) / (2 * count)) / THUMB_STEP) * THUMB_STEP);
    me.film.replaceChildren(...me.times.map((ms) => { const n = el('span', 'pm-thumb'); n.dataset.ms = String(ms); const src = me.thumbs.get(ms); if (src) n.append(thumb(src, false)); return n; }));
  }
  function thumb(src, fresh = true) {
    const img = el('img');
    img.alt = '';
    img.decoding = 'async';
    img.src = src;
    if (fresh) run(img, [{ opacity: 0 }, { opacity: 1 }], { duration: DUR.small, easing: EASE.move, fill: 'backwards' });
    return img;
  }
  /** صورة واحدة في الطريق دائمًا، والأقرب إلى المقطع أولًا. ما لم يصل خلال مهلته يُترك مكانه ويُسأل عن غيره. */
  function ask() {
    const me = live;
    if (!me || me.asked != null) return;
    const next = (me.times ?? []).filter((ms) => !me.thumbs.has(ms)).sort((a, b) => Math.abs(a - me.range.startMs) - Math.abs(b - me.range.startMs))[0];
    if (next == null) return;
    me.asked = next;
    cmd('moment-thumb', next);
    timers.clearTimeout(me.askTimer);
    me.askTimer = timers.setTimeout(() => { if (live === me && me.asked === next) { me.thumbs.set(next, null); me.asked = null; ask(); } }, 7000);
  }
  function gotThumb(t) {
    const me = live;
    if (!me || t?.ms == null || t.ms !== me.asked) return;
    timers.clearTimeout(me.askTimer);
    me.asked = null;
    me.thumbs.set(t.ms, t.src ?? null);
    const slot = [...me.film.children].find((n) => n.dataset.ms === String(t.ms));
    if (slot && t.src) slot.replaceChildren(thumb(t.src));
    ask();
  }

  const pct = (ms) => { const me = live; return Math.max(0, Math.min(100, ((ms - me.lo) / Math.max(1, me.hi - me.lo)) * 100)); };
  function paintStrip() {
    const me = live;
    if (!me) return;
    const frameKind = me.kind === 'frame';
    const a = frameKind ? me.frameMs : me.range.startMs, b = frameKind ? me.frameMs : me.range.endMs;
    me.node.dataset.kind = me.kind;
    me.sel.style.left = `${pct(a)}%`;
    me.sel.style.right = `${100 - pct(b)}%`;
    me.dimL.style.width = `${pct(a)}%`;
    me.dimR.style.width = `${100 - pct(b)}%`;
    me.gripStart.setAttribute('aria-valuetext', clock(me.range.startMs));
    me.gripEnd.setAttribute('aria-valuetext', clock(me.range.endMs));
    me.rangeText.textContent = me.kind === 'clip' ? `${clock(a)} – ${clock(b)}` : frameKind ? clock(a) : '';
    me.len.textContent = me.kind === 'clip' ? seconds(me.range) : '';
  }
  function paintHead(position) {
    const me = live;
    if (!me || me.dragging || me.kind !== 'clip') return;
    const span = Math.max(1, me.range.endMs - me.range.startMs);
    me.play.style.left = `${Math.max(0, Math.min(100, ((position - me.range.startMs) / span) * 100))}%`;
  }

  /** طرف إلى موضع داخل النافذة وحدها: لا يخرج المقطع عن الشريط من أي جهة. */
  function edgeTo(edge, ms) {
    const me = live;
    const to = edge === 'end' ? Math.max(me.lo + CLIP.min, Math.min(me.hi, ms)) : Math.max(me.lo, Math.min(me.hi - CLIP.min, ms));
    const r = moveEdge(me.range, edge, to, me.hi);
    me.range = { startMs: Math.max(me.lo, Math.round(r.startMs)), endMs: Math.round(r.endMs) };
  }

  function bindStrip(me) {
    const width = () => me.strip.getBoundingClientRect?.() ?? { left: 0, width: 1 };
    const msAt = (x) => { const r = width(); return me.lo + Math.max(0, Math.min(1, (x - r.left) / (r.width || 1))) * (me.hi - me.lo); };
    let grab = null, offset = 0, last = 0;
    const apply = (ms) => {
      if (me.kind === 'frame') me.frameMs = Math.round(Math.max(me.lo, Math.min(me.hi, ms)));
      else if (grab === 'body') { const size = me.range.endMs - me.range.startMs; const s = Math.max(me.lo, Math.min(me.hi - size, ms - offset)); me.range = { startMs: Math.round(s), endMs: Math.round(s + size) }; }
      else edgeTo(grab, ms);
      paintStrip();
      const now = Date.now();
      if (now - last > 120) { last = now; cmd('moment-scrub', me.kind === 'frame' ? me.frameMs : grab === 'end' ? me.range.endMs : me.range.startMs); }
    };
    me.strip.onpointerdown = (e) => {
      if (me.kind === 'whole') return;
      e.preventDefault(); e.stopPropagation();
      const ms = msAt(e.clientX);
      const edge = e.target?.closest?.('[data-grab]')?.dataset.grab ?? null;
      grab = me.kind === 'frame' ? 'frame' : edge ?? 'body';
      offset = ms >= me.range.startMs && ms <= me.range.endMs ? ms - me.range.startMs : (me.range.endMs - me.range.startMs) / 2;
      me.dragging = true;
      me.strip.classList.add('is-dragging');
      me.strip.setPointerCapture?.(e.pointerId);
      if (!edge || grab === 'frame') apply(ms);
    };
    me.strip.onpointermove = (e) => { if (grab) apply(msAt(e.clientX)); };
    const end = () => { if (!grab) return; grab = null; me.dragging = false; me.strip.classList.remove('is-dragging'); settle(); };
    me.strip.onpointerup = end;
    me.strip.onpointercancel = end;
    // الأسهم على الطرف: نصف ثانية، ومع Shift ثانيتان. اتجاه الشريط من اليسار إلى اليمين كشريط الوقت
    me.strip.onkeydown = (e) => {
      const edge = e.target?.dataset?.grab;
      const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
      if (!edge || !step) return;
      e.preventDefault(); e.stopPropagation();
      const from = edge === 'start' ? me.range.startMs : me.range.endMs;
      edgeTo(edge, from + step * (e.shiftKey ? 2000 : 500));
      paintStrip();
      settle();
    };
  }
  /** الإصبع ارتفع: المقطع يدور من أوله، والفريم يقف على إطاره الدقيق. */
  function settle() {
    const me = live;
    if (!me) return;
    if (me.kind === 'clip') cmd('moment-loop', { start: me.range.startMs, end: me.range.endMs });
    else if (me.kind === 'frame') cmd('moment-still', me.frameMs);
    else cmd('moment-loop', null);
    ask();
  }

  function setKind(kind) {
    const me = live;
    if (!me) return;
    if (kind === 'frame' && me.kind !== 'frame') me.frameMs = Math.round(Math.max(me.lo, Math.min(me.hi, state().position ?? me.frameMs)));
    me.kind = kind;
    for (const b of me.tabs?.children ?? []) { const on = b.dataset.kind === kind; b.classList.toggle('is-on', on); b.setAttribute('aria-selected', String(on)); }
    paintStrip();
    settle();
  }

  // ───────────────────────── الإرسال ─────────────────────────

  function paintGo() {
    const me = live;
    const to = [...me.to];
    const names = to.map((t) => t.displayName);
    me.go.disabled = !to.length;
    me.go.replaceChildren(el('span', null, !to.length ? 'اختر لمن' : to[0].kind === 'group' ? `رشّحه في ${names[0]}` : names.length > 2 ? `رشّحه لـ${names.length} أشخاص` : `رشّحه ${li(names.join(' و'))}`));
  }
  function send() {
    const me = live;
    if (!me || !me.to.size || me.sent) return;
    me.sent = true;
    const to = [...me.to];
    const a = me.kind === 'frame' ? me.frameMs : me.range.startMs, b = me.kind === 'frame' ? me.frameMs : me.range.endMs;
    cmd('moment-send', { kind: me.kind, startMs: a, endMs: b, stars: me.rate.value(), note: me.note.value.trim(), toIds: to.filter((t) => t.kind !== 'group').map((t) => t.userId), conv: to.find((t) => t.kind === 'group')?.userId ?? null });
    const names = to.map((t) => t.displayName);
    const line = to[0].kind === 'group' ? `أُرسلت إلى ${names[0]}` : names.length > 2 ? `أُرسلت لـ${names.length} أشخاص` : `أُرسلت ${li(names.join(' و'))}`;
    fly(me, () => { close(); toast(line); });
  }
  /** الإطار نفسه يطير من المشهد إلى وجه من أرسلته له: تعرف بالعين أين ذهب. */
  function fly(me, done) {
    const face = [...me.people.children].find((n) => me.to.has(n._target))?.querySelector('.pm-face');
    const near = [...me.thumbs].filter(([, src]) => src).sort((x, y) => Math.abs(x[0] - me.range.startMs) - Math.abs(y[0] - me.range.startMs))[0]?.[1];
    const to = face?.getBoundingClientRect?.();
    if (!near || !to?.width || reduced()) return done();
    const f = me.layout.frame, o = root.getBoundingClientRect();
    const img = el('img', 'pm-fly');
    img.alt = '';
    img.src = near;
    img.style.cssText = `left:${f.x}px;top:${f.y}px;width:${f.width}px;height:${f.height}px`;
    me.node.append(img);
    const s = to.width / f.width;
    run(img, [{ transform: 'none', opacity: 1 }, { transform: `translate3d(${to.left - o.left - f.x}px, ${to.top - o.top - f.y}px, 0) scale(${s})`, opacity: 0.35 }], { duration: DUR.big, easing: EASE.move, fill: 'forwards' });
    timers.setTimeout(() => { img.remove(); press(face); done(); }, DUR.big);
  }

  function close() {
    const me = live;
    if (!me || me.closed) return;
    me.closed = true;
    timers.clearTimeout(me.askTimer);
    // الموضع الأصلي يعود والفيديو يكبر معه: الحركتان واحدة
    cmd('moment-close');
    for (const n of [me.head, me.panel, me.stripTime, me.strip]) { n.style.opacity = '0'; run(n, [{ opacity: 1 }, { opacity: 0 }], { duration: DUR.small, easing: EASE.exit }); }
    move(false, () => { me.node.remove(); if (live === me) live = null; root.classList.remove('pp--moment'); onClose(); });
  }
  /** المصدر تبدّل أو أُغلق المشغّل: لا شيء يبقى فوقه، ولا أمر يُرسل لجلسة انتهت. */
  function drop() {
    const me = live;
    if (!me) return;
    timers.clearTimeout(me.askTimer);
    live = null;
    me.node.remove();
    root.classList.remove('pp--moment');
  }

  globalThis.addEventListener?.('resize', arrange);
  return {
    open, close, drop, get active() { return Boolean(live); },
    update(now, before) {
      if (!live) return;
      if (now.loadEpoch !== before.loadEpoch || now.episode !== before.episode) return drop();
      if (now.thumb !== before.thumb) gotThumb(now.thumb);
      paintHead(now.position ?? 0);
    },
  };
}
