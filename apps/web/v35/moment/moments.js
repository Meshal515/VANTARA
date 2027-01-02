/**
 * «اللحظة» عند الصديق: تتجهز قبل أن يضغط، وتعمل في مكانها، ثم تكبر إلى المشغّل من موضعها.
 *
 * آلة واحدة لكل الشاشة، ولحظة واحدة فيها في الوقت نفسه. البطاقات (card.js) ترسم حالتها ولا تعرف مصادر ولا مشغّلًا.
 *
 *   idle      لا شيء جارٍ. `why` = سبب الانتظار: metered، offline
 *   finding   يبحث عن المصدر الأسرع (ورقة السيرفرات بلا شاشة: quiet.js)
 *   loading   المدى ينزل، و`buffered` نسبته الحقيقية من المشغّل
 *   ready     أول صورة مرسومة وموقوفة. الضغطة تشغّل فورًا
 *   playing · paused · ended
 *   nosource  لا مصدر مشاهدة عنده · missing مصادره بلا هذه الحلقة · failed · gone عمل محذوف
 *
 * التجهّز وحده (بلا ضغطة) مقيّد: رسالة ظاهرة أو أحدث ما وصل، ثلاث مرات في الجلسة على الأكثر، ومهلة لكل واحدة، ويقف مع أي
 * تشغيل، وعلى بيانات الجوال، وحين يغيب التطبيق. وما جهز ولم يُشغَّل يُحرَّر بعد دقيقة ونصف (المهلة نفسها لتسخين المحرك).
 */
import { prepBlocked } from '../../lib/moment.js';

export const LIMITS = Object.freeze({ auto: 3, findMs: 45_000, loadMs: 30_000, holdMs: 90_000, settleMs: 350 });
const LIVE = new Set(['finding', 'loading', 'ready', 'playing', 'paused', 'ended']);

/**
 * @param {{
 *   engine: { available: () => boolean, inline: () => boolean, pick: Function, best: Function, moment: Function, on: Function },
 *   prepare: (m: object, onUpdate: Function) => (Function|null),   anime.prepareMoment وcinema.prepareMoment
 *   openWork: (m: object) => void,       الطريق القديم: صفحة العمل والورقة، لمن لا مشغّل صغير عنده
 *   sources: (section: string) => Promise<number|null>,   كم مصدر مشاهدة عنده (0 = لا شيء)
 *   network: () => object, playing: () => boolean, visible: () => boolean, cellular: () => boolean, removed: (ref: string) => boolean,
 * }} o
 */
export function createMoments(o) {
  const states = new Map();
  const listeners = new Set();
  const offered = new Map();
  let cur = null;
  let spent = 0;
  let timer = null;
  const tried = new Set();

  const get = (id) => states.get(id) ?? { phase: 'idle', why: null };
  const put = (id, patch) => {
    const old = get(id);
    const next = { ...old, ...patch };
    if (Object.keys(patch).every((k) => old[k] === next[k])) return;
    states.set(id, next);
    for (const fn of listeners) fn(id, next);
  };

  /** لا سيرفر: لأن مصادره بلا هذه الحلقة، أو لأنه بلا مصدر مشاهدة أصلًا؟ الكلمة والزر يختلفان. */
  async function lacking(c) {
    drop('missing');
    const count = await Promise.resolve(o.sources?.(c.m.section)).catch(() => null);
    if (count === 0 && get(c.m.id).phase === 'missing') put(c.m.id, { phase: 'nosource' });
  }
  /** ينهي الجاري. `keep`: الصورة التي وصلت تبقى على البطاقة، فلا ترجع فارغة. */
  function drop(phase = 'idle', extra = {}) {
    const c = cur;
    if (!c) return;
    cur = null;
    clearTimeout(c.timer);
    if (c.loaded) void o.engine.moment('Stop', { id: c.m.id });
    c.stop?.();
    put(c.m.id, { phase, why: null, buffered: 0, waiting: false, auto: c.auto, ...extra });
    soon();
  }
  const expire = (c, ms, phase) => { clearTimeout(c.timer); c.timer = setTimeout(() => { if (cur === c) drop(phase); }, ms); };

  async function load(c, route) {
    if (c.loading) return;
    c.loading = true;
    try {
      // «الأفضل لك» من الورقة، وإلا ترتيب المحرك نفسه (روابط لم تُفحص: ويندوز)، والتشغيل هو الفحص
      const picked = route ? { candidate: await o.engine.pick(c.session, route.id), code: route.code, route } : await o.engine.best(c.session, c.prefer);
      if (cur !== c) return;
      if (!picked?.candidate) { c.loading = false; if (c.settled) void lacking(c); return; }
      c.candidate = picked.candidate;
      c.code = picked.code ?? null;
      c.loaded = true;
      put(c.m.id, { phase: 'loading', buffered: 0 });
      expire(c, LIMITS.loadMs, 'failed');
      await o.engine.moment('Load', { work: c.m.ref, id: c.m.id, session: c.session, candidate: c.candidate, start: c.m.startMs, end: Math.max(c.m.endMs, c.m.startMs), frame: c.m.kind === 'frame', auto: c.auto });
    } catch (error) {
      // السبب للتشخيص؛ البطاقة تقول «ما اشتغل» وتعرض المحاولة ثانية
      console.warn('moment', String(error?.message ?? error).slice(0, 200));
      if (cur === c) drop('failed');
    }
  }

  function start(m, { auto }) {
    drop();
    if (o.removed(m.ref)) return put(m.id, { phase: 'gone' });
    listen();
    const c = cur = { m, auto, session: null, prefer: null, stop: null, timer: null, loading: false, loaded: false, settled: false, candidate: null, launch: null };
    put(m.id, { phase: 'finding', why: null, waiting: !auto, buffered: 0 });
    expire(c, LIMITS.findMs, 'missing');
    c.stop = o.prepare(m, ({ sheet, top, prefer, launch }) => {
      if (cur !== c) return;
      c.session = sheet.session ?? c.session;
      c.prefer = prefer ?? null;
      c.launch = launch ?? c.launch;
      c.settled = Boolean(sheet.done);
      if (sheet.noSources && !sheet.routes?.length) return drop('nosource');
      if (c.loading) return;
      if (top && c.session) return void load(c, top);
      if (!c.settled) return;
      if (c.session && sheet.routes?.some((r) => r.state === 'READY')) return void load(c, null);
      if (sheet.searchError || sheet.prepareError || sheet.error) return drop('failed');
      void lacking(c);
    });
    if (!c.stop && cur === c) drop();
  }

  // ───────────────────────── التجهّز وحده ─────────────────────────

  const blocked = () => prepBlocked({ visible: o.visible(), playing: o.playing(), network: o.network(), cellular: o.cellular() });
  /** الظاهر على الشاشة قبل غيره، ثم الأحدث. ما أرسلته أنت لا يتجهز لك. */
  const nextOffer = () => [...offered.values()].filter((x) => !tried.has(x.m.id) && !LIVE.has(get(x.m.id).phase)).sort((a, b) => Number(b.seen) - Number(a.seen) || b.m.at - a.m.at)[0] ?? null;
  function consider() {
    clearTimeout(timer);
    timer = null;
    if (cur || !o.engine.available() || !o.engine.inline() || spent >= LIMITS.auto) return;
    const x = nextOffer();
    if (!x) return;
    const why = blocked();
    if (why) {
      if (why === 'metered' || why === 'offline') for (const y of offered.values()) if (!LIVE.has(get(y.m.id).phase)) put(y.m.id, { why });
      return;
    }
    tried.add(x.m.id);
    spent++;
    start(x.m, { auto: true });
  }
  const soon = () => { clearTimeout(timer); timer = setTimeout(consider, LIMITS.settleMs); };

  /** بطاقة ظهرت (`seen`) أو رسالة وصلت: تدخل الدور. تتجهز بعد أن تستقر، لا مع كل تمرير. */
  function offer(m, { seen = false } = {}) {
    if (!m || o.removed(m.ref)) { if (m) put(m.id, { phase: 'gone' }); return; }
    offered.set(m.id, { m, seen });
    soon();
  }
  const withdraw = (id) => { offered.delete(id); };

  // ───────────────────────── الأفعال ─────────────────────────

  function tap(m) {
    if (!o.engine.available() || !o.engine.inline()) return o.openWork(m);
    const s = get(m.id);
    if (cur?.m.id === m.id) {
      if (s.phase === 'ready' || s.phase === 'paused') return m.kind === 'frame' ? grow(m) : void play();
      if (s.phase === 'playing') return grow(m);
      if (s.phase === 'ended') return again(m);
      return put(m.id, { waiting: !s.waiting });
    }
    if (s.phase === 'gone') return;
    if (o.network().online === false) return put(m.id, { phase: 'idle', why: 'offline' });
    tried.add(m.id);
    start(m, { auto: false });
  }
  function play() {
    if (!cur) return;
    clearTimeout(cur.timer);
    put(cur.m.id, { waiting: false });
    void o.engine.moment('Play', { id: cur.m.id });
  }
  const pause = (m) => { if (cur?.m.id === m.id) void o.engine.moment('Pause', { id: m.id }); };
  const again = (m) => { if (cur?.m.id === m.id) { put(m.id, { position: m.startMs }); void o.engine.moment('Play', { id: m.id, from: m.startMs }); } else tap(m); };
  /** من مكانها إلى المشغّل كاملًا، وبالموضع نفسه. `on`: «أكمل الحلقة» بلا نهاية مقطع. */
  async function grow(m, { on = false } = {}) {
    const c = cur;
    if (c?.m.id !== m.id || !c.candidate || !c.launch) return o.openWork(m);
    const position = Math.max(0, Math.round(get(m.id).position ?? m.startMs));
    clearTimeout(c.timer);
    cur = null;
    put(m.id, { phase: 'grown', position });
    try {
      await c.launch(c.candidate, c.code, { moment: { position, fromMoment: m.id, ...(on || m.kind === 'frame' ? { clipStart: -1, clipEnd: -1 } : {}) } });
    } catch { void o.engine.moment('Stop', { id: m.id }); }
    put(m.id, { phase: 'idle' });
  }

  // يُربط مع أول تجهيز لا مع إنشاء الآلة: الجسر قد يصل بعد القشرة، ومستمع على لا شيء يترك البطاقة تتجهز بلا نهاية
  let offs = null;
  function listen() {
    if (offs) return;
    offs = [o.engine.on('moment', heard), o.engine.on('momentTap', tapped)];
  }
  function heard(e) {
    const c = cur;
    if (!c || e.id !== c.m.id) return;
    if (e.state === 'loading') return put(e.id, { buffered: Math.max(get(e.id).buffered ?? 0, Math.min(1, Number(e.buffered) || 0)), ...(e.still ? { still: e.still } : {}) });
    if (e.state === 'failed') return drop('failed');
    const patch = { phase: e.state, ...(Number.isFinite(e.position) ? { position: e.position } : {}), ...(e.still ? { still: e.still } : {}) };
    if (e.state === 'ready') {
      const wanted = get(e.id).waiting;
      put(e.id, { ...patch, buffered: 1 });
      // ضغط وهي تتجهز: تبدأ وحدها أول ما تجهز
      if (wanted) return c.m.kind === 'frame' ? void grow(c.m) : play();
      return expire(c, LIMITS.holdMs, 'idle');
    }
    put(e.id, patch);
  }

  // ويندوز: نافذة الفيديو تأخذ الضغطة بدل البطاقة تحتها. نفس معناها عليها: تكبر، وEsc يوقفها
  function tapped(e) { if (cur?.m.id !== e.id || get(e.id).phase !== 'playing') return; if (e.action === 'pause') pause(cur.m); else void grow(cur.m); }

  /** تشغيل بدأ في مكان آخر، أو غاب التطبيق، أو أُغلقت المحادثة: لا شيء يبقى يعمل. */
  function rest() {
    if (cur) drop();
    clearTimeout(timer);
  }
  /** الشبكة رجعت، أو انتهى التشغيل، أو رجع التطبيق: الدور يكمل. */
  function resume() {
    for (const [id, s] of states) if (s.why) put(id, { why: null });
    soon();
  }

  return {
    get, offer, withdraw, gone: (m) => o.removed(m.ref), tap, play, pause, again, grow, rest, resume,
    current: () => cur?.m.id ?? null,
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    destroy() { rest(); for (const off of offs ?? []) off?.(); offs = []; listeners.clear(); offered.clear(); },
  };
}
