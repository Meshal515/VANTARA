// قاضي الوصل: العين (تُحقن في الصفحة) والحكم (يعمل خارجها). يستعملهما transition-judge.mjs.
//
// العين تعدّ في آخر كل إطار (بعد كل rAF للتطبيق، أي ما سيُرسم فعلًا) كل ما يراه المستخدم: نصًا وصورة وأيقونة وسطحًا كبيرًا،
// بشفافيته الفعلية (حاصل ضرب آبائه)، وما يحجبه عنه ما فوقه، ومستطيله الظاهر بعد القص، وبصمة محتواه.
// والساعة تُبطّأ بالمعامل نفسه للتطبيق كله (performance وDate والمؤقتات وrAF وحركات CSS وWAAPI)، فالجهاز المشغول لا يُضيع
// إطارات: حركة 400ms تُرى في أكثر من مئة عينة بدل خمس، والأزمنة المذكورة كلها أزمنة المستخدم لا أزمنة القياس.

/** يُحقن قبل أي سكربت للتطبيق. */
export const EYE = () => {
  const real = { now: performance.now.bind(performance), Date, date: Date.now.bind(Date), raf: requestAnimationFrame.bind(window), set: setTimeout.bind(window), idle: window.requestIdleCallback?.bind(window) };
  let k = 1, r0 = 0, v0 = 0, eye = null;
  const virtual = (r) => v0 + (r - r0) / k;
  // مساء ثابت بتوقيت مكة: جدول اليوم في أعمال المعاينة محسوب من «الآن»، وبعد منتصف الليل يخلو يومه فيخلو بنره
  const dateZero = real.Date.parse('2026-12-30T15:30:00Z');
  performance.now = () => virtual(real.now());
  real.Date.now = () => Math.round(dateZero + virtual(real.now()));
  window.Date = new Proxy(real.Date, { construct: (T, a, N) => (a.length ? Reflect.construct(T, a, N) : new T(T.now())), apply: (T) => new T(T.now()).toString() });
  // التقليب التلقائي للبنر (كل ثوانٍ) انتقال آخر يقع مصادفة في نافذة الحكم: لا يعمل أثناءها
  window.setTimeout = (fn, ms = 0, ...a) => real.set(ms >= 4000 ? (...x) => { if (!eye) fn(...x); } : fn, ms * k, ...a);
  const every = setInterval.bind(window);
  window.setInterval = (fn, ms = 0, ...a) => every(ms >= 4000 ? (...x) => { if (!eye) fn(...x); } : fn, ms * k, ...a);
  if (real.idle) window.requestIdleCallback = (fn, o) => real.idle(fn, o?.timeout ? { ...o, timeout: o.timeout * k } : o);
  const stamp = Object.getOwnPropertyDescriptor(Event.prototype, 'timeStamp').get;
  Object.defineProperty(Event.prototype, 'timeStamp', { configurable: true, get() { return virtual(stamp.call(this)); } });
  // صف واحد لكل rAF، والعين آخره: ترى الإطار كما سيُرسم لا كما كان قبل أن يكتب فيه التطبيق
  let queue = new Map(), seq = 0, asked = false;
  const pump = (t) => {
    asked = false;
    const now = queue;
    queue = new Map();
    for (const fn of now.values()) { try { fn(virtual(t)); } catch (e) { reportError(e); } }
    eye?.();
    if (eye || queue.size) ask();
  };
  const ask = () => { if (!asked) { asked = true; real.raf(pump); } };
  window.requestAnimationFrame = (fn) => { queue.set(++seq, fn); ask(); return seq; };
  window.cancelAnimationFrame = (id) => { queue.delete(id); };

  const ids = new WeakMap();
  let next = 0;
  const idOf = (n) => { let v = ids.get(n); if (!v) ids.set(n, (v = ++next)); return v; };
  const colors = new Map();
  const alphaOf = (css) => { let a = colors.get(css); if (a === undefined) { const m = /rgba?\(([^)]+)\)/.exec(css); const p = m ? m[1].split(/[,/ ]+/).filter(Boolean) : []; a = m ? (p.length > 3 ? Number(p[3]) : 1) : /^color\(/.test(css) ? (/\/ *([\d.]+)/.exec(css) ? Number(/\/ *([\d.]+)/.exec(css)[1]) : 1) : 0; colors.set(css, a); } return a; };
  // سطح بلون الخلفية نفسها لا يُرى، وظهوره واختفاؤه لا يراهما أحد
  const bright = (css) => Math.max(...(/\(([^)]+)\)/.exec(css)?.[1].split(/[, /]+/).filter(Boolean).slice(0, 3).map((v) => (/^color/.test(css) ? 255 : 1) * Number(v)) ?? [255]));
  const cut = (a, b) => [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.min(a[3], b[3])];
  const full = (r) => [r.left, r.top, r.right, r.bottom];
  const area = (b) => Math.max(0, b[2] - b[0]) * Math.max(0, b[3] - b[1]);
  const work = (u) => /#still/.test(u) ? null : /\/([a-z]+\d*)-(?:cover|wide|logo)\.webp/.exec(u)?.[1] ?? null;
  const range = document.createRange();
  const where = (n) => (n.id ? `#${n.id}` : `${n.tagName.toLowerCase()}${[...n.classList].slice(0, 2).map((c) => `.${c}`).join('')}`);
  const pathOf = (n) => { const out = []; for (let x = n; x && x !== document.body && out.length < 4; x = x.parentElement) { out.unshift(where(x)); if (x.id) break; } return out.join(' > '); };

  /** كل ما على الشاشة الآن. */
  const look = () => {
    const vw = innerWidth, vh = innerHeight, screen = [0, 0, vw, vh], out = [];
    const opacity = new Map(), bg = new Map(), veils = [];
    const push = (el, kind, fp, box, clip, o, extra) => {
      const seen = cut(box, clip);
      if (area(seen) < (kind === 't' ? 40 : 100)) return;
      out.push({ el, u: idOf(el), k: kind, f: fp, o, b: box.map((v) => +v.toFixed(1)), s: seen.map((v) => +v.toFixed(1)), ...extra });
    };
    const walk = (n, c) => {
      const cs = getComputedStyle(n);
      if (cs.display === 'none') return;
      const o = c.o * Number(cs.opacity);
      if (o < 0.02) return;
      const contents = cs.display === 'contents';
      const box = contents ? null : full(n.getBoundingClientRect());
      let { clip, abs, fix } = c;
      if (cs.position === 'fixed') clip = fix; else if (cs.position === 'absolute') clip = abs;
      const holds = cs.transform !== 'none' || cs.scale !== 'none' || cs.translate !== 'none' || cs.filter !== 'none' || cs.backdropFilter !== 'none' || /transform|filter/.test(cs.willChange) || /paint|layout|strict|content/.test(cs.contain);
      const inner = box && (cs.overflowX !== 'visible' || cs.overflowY !== 'visible' || /paint|strict|content/.test(cs.contain))
        ? cut(clip, [cs.overflowX === 'visible' ? -1e6 : box[0], cs.overflowY === 'visible' ? -1e6 : box[1], cs.overflowX === 'visible' ? 1e6 : box[2], cs.overflowY === 'visible' ? 1e6 : box[3]]) : clip;
      if (n.classList?.contains('page') && n.id) c = { ...c, page: n.id };
      else if (n.classList?.contains('home-view')) c = { ...c, page: n.id };
      const shown = cs.visibility === 'visible';
      opacity.set(n, o);
      const alpha = alphaOf(cs.backgroundColor);
      if (alpha) bg.set(n, alpha);
      // ستار لا يستقبل اللمس لا يراه elementsFromPoint: يُفتح له أثناء القياس وحده
      if (alpha > 0.05 && cs.pointerEvents === 'none' && box && area(box) > 20000) veils.push([n, n.style.pointerEvents]);
      if (shown && box) {
        const tag = n.tagName;
        if (tag === 'IMG') { if (n.complete && n.naturalWidth) push(n, 'i', (n.currentSrc || n.src).replace(location.origin, ''), box, clip, o, { p: c.page, w: work(n.currentSrc || n.src) }); }
        else if (tag === 'svg' || tag === 'SVG') { if (area(box) < 20000) push(n, 'g', (n.innerHTML.length + n.innerHTML.slice(-60)), box, clip, o, { p: c.page }); return; }
        else if (tag === 'VIDEO' || tag === 'CANVAS') push(n, 'i', `${tag}${idOf(n)}`, box, clip, o, { p: c.page });
        else {
          const u = cs.backgroundImage.includes('url(') ? /url\("?([^")]+)/.exec(cs.backgroundImage)[1] : null;
          if (u && !u.startsWith('data:')) push(n, 'i', u.replace(location.origin, ''), box, clip, o, { p: c.page, w: work(u) });
          else if (alpha * o >= 0.06 && area(cut(box, screen)) > 2500 && bright(cs.backgroundColor) > 24) push(n, 's', `${where(n)}|${cs.backgroundColor}`, box, clip, o * alpha, { p: c.page });
          let text = '';
          let tb = null;
          for (const t of n.childNodes) if (t.nodeType === 3 && t.data.trim()) { text += t.data; range.selectNodeContents(t); const r = full(range.getBoundingClientRect()); tb = tb ? [Math.min(tb[0], r[0]), Math.min(tb[1], r[1]), Math.max(tb[2], r[2]), Math.max(tb[3], r[3])] : r; }
          if (tb && alphaOf(cs.color) > 0.05) push(n, 't', text.replace(/\s+/g, ' ').trim().slice(0, 70), tb, inner, o, { p: c.page });
        }
      }
      if (cs.contentVisibility === 'hidden') return;
      if (area(cut(inner, screen)) <= 0 && inner !== clip) return;
      const next = { ...c, o, clip: inner, abs: cs.position !== 'static' || holds ? inner : abs, fix: holds ? inner : fix };
      for (const kid of n.children) walk(kid, next);
    };
    walk(document.body, { o: 1, clip: screen, abs: screen, fix: screen, page: '' });
    // ما يصل العين منه: ما فوقه يحجبه بقدر عتمته. ثلاث نقاط، وأوضحها يكفي (زر فوق صورة لا يخفيها)
    const through = (el, x, y) => {
      const stack = document.elementsFromPoint(x, y);
      // موضعه في الرصّة؛ وما لا يستقبل اللمس يأخذ موضع أقرب أب له فيها. والأب الذي سبقه هناك درعٌ شفاف (::after) لا غطاء
      let stop = stack.findIndex((n) => n === el || el.contains(n));
      for (let up = el.parentElement; stop < 0 && up; up = up.parentElement) stop = stack.indexOf(up);
      let t = 1;
      for (const n of stack.slice(0, Math.max(0, stop))) {
        if (n.contains(el)) continue;
        const own = n.tagName === 'IMG' ? (n.complete && n.naturalWidth && !/\.(png|svg)|logo/.test(n.currentSrc) ? 1 : 0) : bg.get(n) ?? 0;
        t *= 1 - own * (opacity.get(n) ?? 1);
        if (t < 0.02) return 0;
      }
      return t;
    };
    for (const [n] of veils) n.style.pointerEvents = 'auto';
    const items = out.map(({ el, ...it }) => {
      const [l, t, r, b] = it.s;
      const pts = it.k === 't' || it.k === 'g' ? [[0.5, 0.5]] : [[0.5, 0.5], [0.15, 0.2], [0.85, 0.8]];
      let best = 0;
      for (const [x, y] of pts) { best = Math.max(best, through(el, Math.min(vw - 1, l + (r - l) * x), Math.min(vh - 1, t + (b - t) * y))); if (best > 0.98) break; }
      it.o = +it.o.toFixed(3);
      it.t = +best.toFixed(3);
      if (!names.has(it.u)) names.set(it.u, pathOf(el));
      return it;
    });
    for (const [n, was] of veils) n.style.pointerEvents = was;
    return items;
  };
  const names = new Map();
  let frames = [], from = 0;
  window.__judge = {
    /** يبطّئ ساعة التطبيق كلها k مرة. حركات المتصفح نفسها يبطّئها CDP (transition-judge.mjs) في اللحظة نفسها. */
    slow(by) { const r = real.now(); v0 = virtual(r); r0 = r; k = by; },
    now: () => performance.now(),
    real: () => real.now(),
    start() { frames = []; from = performance.now(); eye = () => frames.push({ t: +(performance.now() - from).toFixed(1), r: real.date(), y: scrollY, i: look() }); ask(); },
    stop() { eye = null; const used = new Set(frames.flatMap((f) => f.i.map((x) => x.u))); return { frames, names: Object.fromEntries([...names].filter(([u]) => used.has(u))) }; },
    look,
  };
};

// ───────────────────────────── الحكم ─────────────────────────────
export const KINDS = { dip: 'خفت ورجع', pop: 'ظهر فجأة', gone: 'اختفى فجأة', step: 'قفزت شفافيته', jump: 'قفز', swap: 'بُدّلت صورته', wrong: 'في غير موضعه', blank: 'فراغ', late: 'وصل متأخرًا' };
const size = (b) => Math.max(0, b[2] - b[0]) * Math.max(0, b[3] - b[1]);
const meet = (a, b) => size([Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.min(a[3], b[3])]);
const iou = (a, b) => { const m = meet(a, b); return m / Math.max(1, size(a) + size(b) - m); };
const mid = (b) => [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2];
const far = (a, b) => { const [p, q] = [mid(a), mid(b)]; return Math.hypot(p[0] - q[0], p[1] - q[1]); };
const nameOf = (it) => (it.k === 't' ? `«${it.f.slice(0, 34)}»` : it.k === 'i' ? `صورة ${it.f.split('/').pop().slice(0, 34)}` : it.k === 'g' ? 'أيقونة' : `سطح ${it.f.split('|')[0]}`);

/**
 * خيط لكل محتوى: النص نفسه أو الصورة نفسها في المكان نفسه تقريبًا، ولو أُعيد بناء عنصره. هكذا تُرى «اختفى ثم رجع» و«خفت
 * ورجع» كما تراها العين، لا كما تراها الشجرة.
 */
function threads(frames) {
  const live = new Map(), all = [];
  frames.forEach((f, n) => {
    const groups = new Map();
    for (const it of f.i) { const key = it.k + it.f; if (!groups.has(key)) groups.set(key, []); groups.get(key).push(it); }
    for (const [key, items] of groups) {
      const list = live.get(key) ?? [];
      const pairs = [];
      for (const it of items) for (const th of list) {
        const last = th.at(-1);
        const d = far(last.it.b, it.b) - (last.it.u === it.u ? 1e4 : 0);
        if (last.it.u === it.u || d < 60) pairs.push([d, it, th]);
      }
      pairs.sort((a, b) => a[0] - b[0]);
      const done = new Set();
      for (const [, it, th] of pairs) { if (done.has(it) || done.has(th)) continue; done.add(it); done.add(th); th.push({ n, it }); }
      for (const it of items) if (!done.has(it)) { const th = [{ n, it }]; list.push(th); all.push(th); }
      live.set(key, list);
    }
  });
  return all;
}

/**
 * نسختان من المحتوى نفسه في المكان نفسه (تلاشٍ متقاطع بين صفحتين، أو غلاف يتسلّم من أخيه) شيء واحد عند العين: وضوحهما معًا.
 */
function together(items) {
  const by = new Map(), out = [];
  for (const it of items) {
    const key = it.k + it.f, same = by.get(key)?.find((x) => iou(x.b, it.b) > 0.75);
    if (!same) { const one = { ...it }; out.push(one); by.set(key, [...(by.get(key) ?? []), one]); continue; }
    // ما تحجبه نسخته نفسها ليس محجوبًا
    const o = 1 - (1 - same.o) * (1 - it.o), front = it.o * it.t > same.o * same.t ? it : same;
    Object.assign(same, { u: front.u, b: front.b, s: front.s, p: front.p, t: Math.max(same.t, it.t), o: +o.toFixed(3) });
  }
  return out;
}

/** @returns {{ kind: string, t: number, end: number, what: string[], count: number, area: number, note: string, at: number[] }[]} */
export function judge({ frames: seenFrames, names = {} }, { view = { width: 390, height: 844 }, titles = {}, scroll = false } = {}) {
  const frames = seenFrames.map((f) => ({ ...f, i: together(f.i) }));
  const raw = [];
  const add = (kind, n, it, note, end = n, weight = size(it.s)) => raw.push({ kind, n, end, it, note, weight });
  const screen = view.width * view.height;
  const last = frames.length - 1;
  const seen = (it) => it.o * it.t;
  // شفافيته ومعها ستار شبه شفاف فوقه. ما تغطيه طبقة معتمة (null) لا يُحكم على خفوته: مرورها فوقه حركتها هي
  const lit = (it) => (it.t < 0.3 ? null : it.o * it.t);
  // يدخل من حافة أو يخرج منها: ما بقي منه ظاهرًا أقل من نصفه
  const peeking = (it) => size(it.s) < size(it.b) * 0.55;
  // بسرعته هذه كان خارج الشاشة في العينة المجاورة: منزلق لا ظاهر فجأة
  const sliding = (a, b, dt) => {
    if (!a || !b) return false;
    const k = (dt * 1.6) / Math.max(1, Math.abs(frames[a.n].t - frames[b.n].t)), [p, q] = [mid(a.it.b), mid(b.it.b)], dx = (p[0] - q[0]) * k, dy = (p[1] - q[1]) * k;
    if (Math.hypot(dx, dy) < 4) return false;
    const box = a.it.b, cut = a.it.s, side = [Math.abs(cut[0] - box[0]) < 1 ? 0 : cut[0], Math.abs(cut[1] - box[1]) < 1 ? 0 : cut[1], Math.abs(cut[2] - box[2]) < 1 ? view.width : cut[2], Math.abs(cut[3] - box[3]) < 1 ? view.height : cut[3]];
    return meet([box[0] + dx, box[1] + dy, box[2] + dx, box[3] + dy], side) < size(box) * 0.55;
  };
  const all = threads(frames);
  for (const th of all) {
    const it0 = th[0].it, big = Math.max(...th.map((x) => size(x.it.s)));
    if (it0.k === 's' ? big < screen * 0.16 : big < (it0.k === 't' ? 90 : 160)) continue;
    const first = th[0], end = th.at(-1);
    // ── ظهر أو اختفى في إطار واحد ──
    if (first.n > 0 && first.it.o >= 0.45 && seen(first.it) >= 0.4 && !peeking(first.it) && !sliding(first, th[1], frames[first.n].t - frames[first.n - 1].t)) add('pop', first.n, first.it, `من لا شيء إلى ${first.it.o.toFixed(2)}`);
    if (end.n < last && end.it.o >= 0.45 && seen(end.it) >= 0.4 && !peeking(end.it) && !sliding(end, th.at(-2), frames[end.n + 1].t - frames[end.n].t)) add('gone', end.n + 1, end.it, `من ${end.it.o.toFixed(2)} إلى لا شيء`);
    for (let i = 1; i < th.length; i += 1) {
      const a = th[i - 1], b = th[i];
      if (b.n - a.n > 1) {
        // غاب ثم رجع إلى مكانه
        if (seen(a.it) >= 0.4 && seen(b.it) >= 0.4 && !peeking(a.it) && !peeking(b.it)) add('dip', a.n + 1, a.it, `غاب ${Math.round(frames[b.n].t - frames[a.n].t)}ms ثم رجع`, b.n);
        else {
          if (a.it.o >= 0.45 && seen(a.it) >= 0.4 && !peeking(a.it)) add('gone', a.n + 1, a.it, `من ${a.it.o.toFixed(2)} إلى لا شيء`);
          if (b.it.o >= 0.45 && seen(b.it) >= 0.4 && !peeking(b.it)) add('pop', b.n, b.it, `من لا شيء إلى ${b.it.o.toFixed(2)}`);
        }
        continue;
      }
    }
    // إطارات شاشة 60Hz: ما بين إطارين متتاليين يراهما المستخدم. العيّنات أكثف منها، والإصبع نفسه يتحرك خطوة كل إطار
    const beat = [];
    for (const x of th) if (!beat.length || frames[x.n].t - frames[beat.at(-1).n].t >= 15.5) beat.push(x);
    const gapped = (i) => beat[i].n - beat[i - 1].n > 1 && th.filter((x) => x.n > beat[i - 1].n && x.n < beat[i].n).length < beat[i].n - beat[i - 1].n - 1;
    // منحنى حاد يمر بقيم بينهما؛ والقفزة تقع كلها بين عيّنتين
    const abrupt = (from, to, d) => { let worst = 0, was = null; for (const x of th) { if (x.n < from || x.n > to) continue; const v = lit(x.it); if (v === null) continue; if (was !== null) worst = Math.max(worst, Math.abs(v - was)); was = v; } return worst >= d * 0.7; };
    for (let i = 1; i < beat.length; i += 1) {
      const [a, b] = [beat[i - 1], beat[i]], d = lit(b.it) - lit(a.it), dt = frames[b.n].t - frames[a.n].t;
      if (lit(a.it) !== null && lit(b.it) !== null && (Math.abs(d) * 16.7) / Math.max(16.7, dt) >= 0.35 && dt <= 60 && !gapped(i) && Math.max(a.it.t, b.it.t) >= 0.4 && abrupt(a.n, b.n, Math.abs(d))) add('step', b.n, b.it, `${lit(a.it).toFixed(2)} ← ${lit(b.it).toFixed(2)} في ${dt.toFixed(0)}ms`);
    }
    if (it0.k === 's') continue;
    // ── خفت ثم رجع ── 
    let hi = 0, lo = null, loN = 0;
    for (const { n, it } of th) {
      const v = lit(it);
      if (peeking(it)) { hi = 0; lo = null; continue; }
      if (v === null) continue;
      if (lo === null) { if (v >= hi) hi = v; else if (hi >= 0.5 && v <= hi - 0.25) { lo = v; loN = n; } continue; }
      if (v < lo) { lo = v; loN = n; } else if (v >= lo + 0.25) { add('dip', loN, it, `${hi.toFixed(2)} ← ${lo.toFixed(2)} ثم رجع`, n); hi = v; lo = null; }
    }
    // كان معتمًا تحت ستار ثم أضاء وهو يخرج: العين تراه «رجع» ثم ذهب
    const lastIt = end.n === last && seen(end.it) > 0.1 && !peeking(end.it);
    const lights = th.filter((x) => lit(x.it) !== null), low = Math.min(1, ...lights.slice(0, Math.ceil(lights.length / 2)).map((x) => lit(x.it))), high = Math.max(0, ...lights.map((x) => lit(x.it)));
    if (!lastIt && first.n === 0 && low >= 0.3 && low <= 0.75 && (lit(first.it) ?? 1) <= low + 0.08 && high >= low + 0.2 && !th.every((x) => peeking(x.it))) add('dip', lights.find((x) => lit(x.it) >= low + 0.1).n, first.it, `كان ${low.toFixed(2)} وأضاء إلى ${high.toFixed(2)} وهو يغادر`);
    // ── قفز ── خطوة منعزلة: ما قبلها وما بعدها أبطأ منها بكثير
    const step = (i) => { if (i < 1 || i >= beat.length || gapped(i)) return null; const [a, b] = [beat[i - 1], beat[i]]; const dy = scroll ? frames[b.n].y - frames[a.n].y : 0; return { d: Math.min(far(a.it.b, b.it.b), far(a.it.b, [b.it.b[0], b.it.b[1] + dy, b.it.b[2], b.it.b[3] + dy])), dt: Math.max(1, frames[b.n].t - frames[a.n].t) }; };
    for (let i = 1; i < beat.length; i += 1) {
      const s = step(i), [a, b] = [beat[i - 1].it, beat[i].it];
      if (!s || s.d < 5 || (seen(a) < 0.3 && seen(b) < 0.3) || Math.min(size(a.s), size(b.s)) < 90) continue;
      if (!step(i - 1) || !step(i + 1)) continue; // أول ظهوره أو آخره وهو منزلق: لا جار يُقاس به
      const near = Math.max(0, ...[i - 2, i - 1, i + 1, i + 2].map(step).filter(Boolean).map((x) => x.d / x.dt)) * s.dt;
      if (s.d > near * 3 + 5) add('jump', beat[i].n, b, `${s.d.toFixed(0)}px في إطار (قبله وبعده ${near.toFixed(1)}px)`);
    }
  }
  // ── بُدّلت صورته: صورة مكان صورة في إطار واحد (العنصر نفسه أو غيره) ──
  for (let n = 1; n < frames.length; n += 1) {
    const A = frames[n - 1].i.filter((x) => x.k === 'i' && seen(x) >= 0.5 && size(x.s) > 1500), B = frames[n].i.filter((x) => x.k === 'i' && seen(x) >= 0.5 && size(x.s) > 1500);
    for (const b of B) {
      // غلاف يمرّ فوق غلاف لم يُبدَّل به: كان على الشاشة قبل إطار
      if (frames[n - 1].i.some((a) => a.f === b.f && (a.u === b.u || iou(a.b, b.b) > 0.5))) continue;
      const a = A.find((x) => x.f !== b.f && iou(x.b, b.b) > 0.7 && !B.some((y) => y.f === x.f && iou(y.b, x.b) > 0.5));
      if (a) add('swap', n, b, `${a.f.split('/').pop()} ← ${b.f.split('/').pop()}`);
    }
  }
  // ── وصل متأخرًا: صفحة ظهرت وصورها ليست فيها بعد، ثم تدخل واحدة واحدة أمام العين ──
  const opened = new Map();
  frames.forEach((f, n) => { for (const it of f.i) if (it.p && !opened.has(it.p) && seen(it) >= 0.3) opened.set(it.p, n); });
  for (const th of all) {
    const it0 = th[0].it, end = th.at(-1);
    if (it0.k !== 'i' || end.n !== last || size(end.it.s) < 900 || peeking(end.it)) continue;
    // نسبةً إلى أوضح ما بلغته: غلاف جانبي بشفافية 0.55 يدخل مع صفحته لا بعدها
    const best = Math.max(...th.map((x) => seen(x.it))), first = best >= 0.3 && th.find((x) => seen(x.it) >= best * 0.3), from = opened.get(it0.p);
    if (!first || !(from > 0) || first.n === 0) continue;
    if ((th[0].n <= from + 1 && th[0].it.o >= best * 0.3) || th.some((x) => x.n >= first.n - 2 && x.n < first.n && x.it.t < 0.3)) continue; // كانت حاضرة وتحت طبقة أخرى فانكشفت: لم تتأخر
    const wait = frames[first.n].t - frames[from].t;
    if (wait > 150 && !frames[first.n].i.some((x) => x.k === 'i' && x.f !== it0.f && iou(x.b, first.it.b) > 0.7)) add('late', first.n, first.it, `بعد ظهور صفحتها بـ${Math.round(wait)}ms`);
  }
  // ── في غير موضعه: اسم عمل فوق صورة عمل آخر ──
  const wrong = new Map();
  frames.forEach((f, n) => {
    const arts = f.i.filter((x) => x.k === 'i' && x.w && x.w in titles && x.o >= 0.6 && x.t >= 0.5 && size(x.s) > screen * 0.12);
    if (!arts.length) return;
    for (const it of f.i) {
      const own = it.k === 't' ? Object.keys(titles).find((key) => titles[key] === it.f) : /-logo/.test(it.f) ? it.w : null;
      if (!own || seen(it) < 0.4) continue;
      const c = mid(it.s);
      const art = arts.filter((a) => a.p === it.p && c[0] > a.s[0] && c[0] < a.s[2] && c[1] > a.s[1] && c[1] < a.s[3] + 60).at(-1);
      if (art && art.w !== own && !arts.some((a) => a.w === own)) { const key = `${own}|${art.w}|${it.p}`; const w = wrong.get(key) ?? { n, it, art, count: 0 }; w.count += 1; w.end = n; wrong.set(key, w); }
    }
  });
  // ما بقي كذلك في السكون (أو كان قبله) فهو تصميم الشاشة لا عيب انتقال
  for (const w of wrong.values()) if (w.n > 0 && w.end < last && frames[w.end].t - frames[w.n].t > 40) add('wrong', w.n, w.it, `فوق صورة ${w.art.w} مدة ${Math.round(frames[w.end].t - frames[w.n].t)}ms`, w.end);
  // ── فراغ: خفت القديم في مكانه ثم تأخر الجديد، أو خلت مساحة أكثر من 80ms ثم امتلأت. ما يمرّ منزلقًا لا يُحسب ──
  const C = 16, cols = Math.ceil(view.width / C), rows = Math.ceil(view.height / C);
  const grid = frames.map((f) => {
    const g = new Array(cols * rows);
    for (const it of f.i) {
      const v = it.o;
      if (it.k === 's' || v < 0.1) continue;
      for (let y = Math.max(0, Math.floor(it.s[1] / C)); y < rows && y * C < it.s[3]; y += 1) for (let x = Math.max(0, Math.floor(it.s[0] / C)); x < cols && x * C < it.s[2]; x += 1) { const c = y * cols + x; if (!g[c] || g[c].v < v) g[c] = { v, it }; }
    }
    return g;
  });
  const parked = (n, step, it) => { for (let i = n; i >= 0 && i <= last && Math.abs(frames[i].t - frames[n].t) < 60; i += step) { const same = frames[i].i.find((x) => x.u === it.u && x.f === it.f); if (same) { if (far(same.b, it.b) > 3) return false; } } return true; };
  const holes = [];
  for (let c = 0; c < cols * rows; c += 1) {
    let from = null, gap = -1;
    for (let n = 0; n <= last; n += 1) {
      const g = grid[n][c];
      if ((g?.v ?? 0) >= 0.25) {
        if (gap >= 0 && from && frames[n].t - frames[gap].t >= 40 && parked(gap - 1, -1, from.it) && parked(n, 1, g.it)) holes.push({ c, from: gap, to: n, a: from.it, b: g.it });
        if (g.v >= 0.5 || from) from = g;
        gap = -1;
      } else if (gap < 0) gap = n;
    }
  }
  const pools = [];
  for (const h of holes) { const p = pools.find((x) => Math.abs(frames[x.from].t - frames[h.from].t) < 60 && Math.abs(frames[x.to].t - frames[h.to].t) < 90); if (p) p.cells.push(h); else pools.push({ from: h.from, to: h.to, cells: [h] }); }
  for (const p of pools) {
    if (p.cells.length < 5) continue;
    const xs = p.cells.map((h) => h.c % cols), ys = p.cells.map((h) => Math.floor(h.c / cols));
    const box = [Math.min(...xs) * C, Math.min(...ys) * C, (Math.max(...xs) + 1) * C, (Math.max(...ys) + 1) * C];
    const longest = Math.max(...p.cells.map((h) => frames[h.to].t - frames[h.from].t)), one = p.cells[Math.floor(p.cells.length / 2)];
    raw.push({ kind: 'blank', n: p.from, end: p.to, it: { k: 's', f: `[${box.map(Math.round).join(' ')}]`, s: box, b: box, u: 0, p: one.a.p }, note: `خلا ${Math.round(longest)}ms بين ${nameOf(one.a)} و${nameOf(one.b)}`, weight: p.cells.length * C * C });
  }
  // ── الجمع: ما حدث معًا عيب واحد يراه المستخدم مرة ──
  const out = [];
  raw.sort((a, b) => a.n - b.n);
  for (const r of raw) {
    const t = frames[r.n].t;
    let g = out.find((x) => x.kind === r.kind && Math.abs(x.t - t) <= 25 && x.page === r.it.p);
    if (!g) out.push((g = { kind: r.kind, t, end: frames[Math.min(last, r.end)].t, page: r.it.p, items: [], area: 0 }));
    g.end = Math.max(g.end, frames[Math.min(last, r.end)].t);
    g.items.push(r);
    g.area += r.weight;
  }
  return out.map((g) => {
    g.items.sort((a, b) => b.weight - a.weight);
    const top = g.items[0];
    return { kind: g.kind, name: KINDS[g.kind], t: Math.round(g.t), end: Math.round(g.end), page: g.page, count: g.items.length, area: +(Math.min(1, g.area / screen)).toFixed(3), what: g.items.slice(0, 4).map((r) => `${nameOf(r.it)} ${r.note}`), at: top.it.s, path: names[top.it.u] ?? '' };
  }).sort((a, b) => a.t - b.t);
}
