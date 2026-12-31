/**
 * إحصائيات المتابعة: دائرة السيرفر (المالك، 31 ديسمبر 2026: «البايجراف لا تشيلونه… عشان نعرف حنا كم واحد في السيرفر كم شاف»).
 *
 * الطبقة الأولى، وتُفهم في ثانيتين: مجموع وقت السيرفر، والأقسام، والدائرة بوجوه الأعضاء على شرائحها، ثم أسماؤهم بساعاتهم. من ضُغط
 * وجهه أو شريحته أو سطره صار هو المختار: الدائرة تتحوّل إليه، وأعماله بوقتها تحت لمن نزل. وباب كل سطر يدخل تفاصيله المكثفة:
 * insights-person.js.
 *
 * من أقفل أعماله تبقى ساعاته هنا، ومن أقفل مجموعه يظهر اسمه بقفل بلا رقم. والحكم في الخادم لا هنا.
 */
import { flushFollowTime } from '../lib/follow-time.js';
import { glyph } from './icons.js';
import { DUR, EASE } from './motion-system.js';
import { button, countTo, createPersonInsights, el, faceOf, sectionTabs, setTab } from './insights-person.js';
export { duration } from './insights-model.js';
import { duration } from './insights-model.js';

/** رجوع خلال هذه المدة يجد الصفحة كما تركها، بلا طلب واحد. */
const FRESH_MS = 60_000;
const MEMBERS = 10; // سقف السيرفر، ودائرتان بخمسة. سيرفر معدّل بأكثر: أكبر عشرة في الدائرتين والبقية في القائمة
const ASKED = 30;

/** خمسة أشخاص كحد أقصى في الدائرة الواحدة؛ عشرة = دائرتان. */
export function pieGroups(people, size = 5) {
  const out = [];
  for (let i = 0; i < people.length; i += size) out.push(people.slice(i, i + size));
  return out;
}
/** الشرائح بزوايا (درجات من الأعلى مع عقارب الساعة)، ومقاس الأفاتار محصور فلا يغطي ولا يختفي. */
/**
 * الشرائح بنسبها، مع حد أدنى مرئي لكل من له وقت (خلل «دحمي يختفي»): من تابع دقيقة أمام من تابع ساعات كانت
 * شريحته أصغر من فاصل الدرجتين فتصير صفرًا، وصورته لا تُرسم تحت 6%، فيبدو كأنه غاب. الآن كل شخص له
 * `minSweep` درجة على الأقل، والباقي يُوزّع بالنسب على الآخرين؛ والنسبة الحقيقية (`frac`) باقية للأرقام.
 */
export function pieSlices(group, { gap = 2, min = 22, max = 34, minSweep = 18 } = {}) {
  const total = group.reduce((t, p) => t + p.ms, 0);
  const real = group.map((p) => (total ? p.ms / total : 1 / group.length));
  const floor = group.length > 1 ? Math.min(minSweep, 360 / group.length) : 0;
  const small = real.map((f) => f * 360 < floor);
  const reserved = small.filter(Boolean).length * floor;
  const restReal = real.reduce((t, f, i) => t + (small[i] ? 0 : f), 0) || 1;
  const sweeps = real.map((f, i) => (small[i] ? floor : (f / restReal) * (360 - reserved)));
  let at = 0;
  return group.map((p, i) => {
    const frac = real[i];
    const sweep = sweeps[i];
    const s = { ...p, frac, start: at, sweep: Math.max(0, sweep - (group.length > 1 ? gap : 0)), mid: at + sweep / 2, avatar: Math.round(Math.min(max, Math.max(min, min + (max - min) * Math.min(1, (sweep / 360) * 2.5)))) };
    at += sweep;
    return s;
  });
}
const SVG = 'http://www.w3.org/2000/svg';
const svgEl = (tag, attrs = {}) => { const n = document.createElementNS(SVG, tag); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v)); return n; };

export function createInsights({
  sync, host, personHost = null, personTitle = null, openPage = () => {}, mountImage, openWork, previewWork = openWork, workFromRef, toast,
  openSheet = null, closeSheet = null, mySettings, setMySettings, openPrivacy = null, now = () => Date.now(),
}) {
  let filter = 'all', picked = null, requestId = 0, owner = null, askedAt = 0, failed = false;
  let capability = null; // هل يعرف الخادم «أصدقاء تختارهم» وإقفال المجموع
  const results = new Map(); // العضو ← رد /v1/insights
  const me = () => sync.user?.userId;
  const local = () => Boolean(sync.localMode);
  const rows = (table, pick) => sync.rows(table, pick) ?? [];
  const profileOf = (uid) => {
    const p = rows('profiles', (x) => x.user_id === uid)[0], a = rows('accounts', (x) => x.user_id === uid)[0];
    return { name: p?.display_name || a?.username || '؟', avatar: p?.avatar_key || null };
  };
  const friendIds = () => rows('accounts', (a) => a.user_id && a.user_id !== me() && (!a.lifecycle || a.lifecycle === 'ACTIVE')).map((a) => a.user_id);
  const deps = {
    sync, results, profileOf, friendIds, failed: () => failed, retry: () => void show({ force: true }), canChoose: () => capability === true,
    mountImage, previewWork, workFromRef, toast, openSheet, closeSheet, mySettings, setMySettings, openPrivacy, now,
  };
  const person = createPersonInsights({ ...deps, host: personHost ?? host, title: personTitle, onHide: () => paintWorks() });
  const shelf = createPersonInsights({ ...deps, host });

  // المجموع من الخادم (يشمل وقت الأعمال المخفية)، وتفصيل الأقسام من القائمة. والمقفل: مجموعه وأقسامه وحدها
  const msOf = (r) => {
    if (!r) return 0;
    if (filter === 'all' && Number.isFinite(r.totalMs)) return r.totalMs;
    if (r.locked) return Number(r.sections?.[filter] ?? 0);
    return (r.content ?? []).filter((x) => (filter === 'all' || x.section === filter) && x.activeMs > 0).reduce((t, x) => t + x.activeMs, 0);
  };
  /** أقفل حتى مجموعه: اسمه بقفل، ولا يدخل الدائرة. */
  const shut = (r) => Boolean(r && (r.hidden === true || (capability !== true && r.locked && !(r.totalMs > 0)))); // خادم أقدم لا يقول hidden: الصفر المقفل هو القفل

  /** تفاصيله مفتوحة لك: أنت دائمًا، وغيرك إن شاركك. */
  const canOpen = (p) => p.uid === me() || Boolean(p.r && !p.r.locked && (p.r.timeShared || p.r.progressShared));

  // ───────────── الفتح ─────────────
  const within = (job, ms) => Promise.race([Promise.resolve(job).catch(() => {}), new Promise((r) => { setTimeout(r, ms); })]);
  async function show({ force = false } = {}) {
    const id = ++requestId;
    if (owner !== me()) { owner = me(); results.clear(); person.forget(); picked = null; askedAt = 0; host.replaceChildren(); }
    picked ??= me();
    // حساب على الجهاز: لا سيرفر ولا دائرة، وتفاصيله هي الصفحة. والرجوع إليها يجدها كما تُركت
    if (local()) return void (host.querySelector('.ins--person') ? person.refresh() : person.open(me(), 'all', { into: host }));
    const drawn = host.querySelector('.ins--circle:not(.ins--wait)');
    if (drawn && !force && now() - askedAt < FRESH_MS) return;
    if (!drawn) { host.replaceChildren(skeleton()); host.setAttribute('aria-busy', 'true'); }
    const known = capability === null ? Promise.resolve(sync.privacyCapability?.()).then((c) => { capability = c?.insightViewers === true; }).catch(() => {}) : null;
    const ask = (uid) => Promise.resolve(sync.insights(uid)).then((r) => [uid, r]).catch(() => [uid, null]);
    const others = Promise.all(friendIds().slice(0, ASKED - 1).map(ask));
    // ما سُجّل للتو يُرسل قبل السؤال، بلا أن تنتظره الصفحة على شبكة ضعيفة
    await within(flushFollowTime(sync), 1500);
    await within(sync.push?.(), 1500);
    const got = [await ask(me()), ...(await others)];
    await within(known, 1500);
    if (id !== requestId || !host.isConnected) return;
    failed = !got[0][1];
    if (!failed) askedAt = now();
    for (const [uid, r] of got) if (r || !results.has(uid)) results.set(uid, r);
    host.setAttribute('aria-busy', 'false');
    if (shut(results.get(picked))) picked = me();
    if (host.querySelector('.ins--circle:not(.ins--wait)')) update(); else render();
    person.refresh();
  }
  function open(uid) { person.open(uid, filter); openPage(); }
  /** اختيار شخص: الدائرة تتحوّل إليه، والقائمة في مكانها، وأعماله تحتها. */
  function pick(p) {
    if (p.uid === picked) return;
    if (!p.ms) return void toast(`لا وقت مسجّل ${p.uid === me() ? 'لك' : 'له'} في هذا القسم`, 2500);
    picked = p.uid;
    update();
  }

  /** بعدد الأعضاء ودوائرهم، وهما معروفان من الجهاز: ما سيأتي يحل في مكانه بلا انزياح. */
  function skeleton() {
    const box = el('div', 'ins ins--circle ins--wait'), n = Math.min(ASKED, 1 + friendIds().length);
    box.setAttribute('aria-hidden', 'true');
    box.dataset.rings = n > 5 ? '2' : '1';
    box.dataset.size = n > 6 ? 'many' : 'few';
    const head = el('header', 'ins-head'), pies = el('div', 'ins-pies'), legend = el('ul', 'ins-legend'), first = el('section', 'ins-server'), sum = el('strong', 'ins-total ins-sk-text', '00');
    sum.replaceChildren(el('b', null, '000'), el('i', null, ' 00 '), el('b', null, '00'));
    head.append(el('small', null, 'مجموع وقت السيرفر'), sum);
    for (let i = 0; i < (n > 5 ? 2 : 1); i += 1) pies.append(el('div', 'ins-pie ins-sk-ring'));
    for (let i = 0; i < n; i += 1) { const li = el('li'); li.append(el('i', 'ins-sk ins-sk--mate')); legend.append(li); }
    first.append(head, sectionTabs(filter, () => {}), pies, legend);
    box.append(first);
    return box;
  }

  // ───────────── الرسم ─────────────
  function computePeople() {
    const people = [me(), ...friendIds().slice(0, ASKED - 1)].map((uid) => { const r = results.get(uid) ?? null; return { uid, r, ms: shut(r) ? 0 : msOf(r), shut: shut(r) }; })
      .sort((a, b) => Number(b.uid === me()) - Number(a.uid === me()) || Number(a.shut) - Number(b.shut) || b.ms - a.ms);
    const shown = people.filter((p) => p.ms > 0).slice(0, MEMBERS);
    return { people, shown, total: people.reduce((t, p) => t + p.ms, 0) };
  }
  function render() {
    const { people, shown, total } = computePeople(), box = el('div', 'ins ins--circle'), first = el('section', 'ins-server');
    const head = el('header', 'ins-head'), sum = el('strong', 'ins-total');
    head.append(el('small', null, 'مجموع وقت السيرفر'), sum);
    writeTotal(sum, total);
    first.append(head, sectionTabs(filter, pickFilter), piesNode(shown), paintLegend(el('ul', 'ins-legend'), people));
    box.append(...[note(), first, el('section', 'ins-works')].filter(Boolean));
    frame(box, shown, people);
    host.replaceChildren(box);
    paintWorks();
  }
  /** بلا رد من السيرفر لا رقم: «0 د» كذبة. */
  function writeTotal(sum, total) { sum.hidden = unknown(); if (!sum.hidden) countTo(sum, total); }
  function frame(box, shown, people) { box.dataset.kind = filter; box.dataset.rings = String(pieGroups(shown).length); box.dataset.size = people.length > 6 ? 'many' : 'few'; }
  function paintWorks() { const box = host.querySelector('.ins--circle .ins-works'); if (box) shelf.list(picked, filter, box); }
  const pickUid = (uid) => { const p = computePeople().people.find((x) => x.uid === uid); if (p) pick(p); };
  function pickFilter(k) { if (k === filter) return; filter = k; update(); }
  /** لا هدم للصفحة: الشرائح تتحوّل من زواياها الحالية، والأرقام تُعدّ، والأسماء تنزلق إلى ترتيبها. البناء الكامل إن تغيّر عدد الدوائر. */
  function update() {
    const box = host.querySelector('.ins--circle');
    if (!box || box.classList.contains('ins--wait')) return render();
    const { people, shown, total } = computePeople();
    frame(box, shown, people);
    setTab(box.querySelector('.ins-tabs'), filter);
    writeTotal(box.querySelector('.ins-head .ins-total'), total);
    const said = box.querySelector('.ins-note'), says = note();
    if (said && !says) said.remove(); else if (says && !said) box.prepend(says);
    const pies = box.querySelector('.ins-pies'), groups = pieGroups(shown), wraps = [...pies.querySelectorAll(':scope > .ins-pie')];
    // نفس عدد الدوائر: تتحوّل مهما تغيّر من فيها (دخل أحد أو خرج)
    if (groups.length && wraps.length === groups.length) groups.forEach((g, i) => morphPie(wraps[i], g, shown.length === 1));
    else piesNode(shown, pies);
    paintLegend(box.querySelector('.ins-legend'), people);
    paintWorks();
  }
  const unknown = () => failed && ![...results.values()].some(Boolean);
  const retryButton = (cls) => { const b = button(cls, () => { askedAt = 0; host.replaceChildren(); void show({ force: true }); }); b.textContent = 'أعد المحاولة'; return b; };
  /** أرقام سابقة ظاهرة والشبكة غائبة: سطر فوقها. وبلا رقم واحد يُقال ذلك مكان الدائرة نفسها (piesNode). */
  function note() {
    if (!failed || unknown()) return null;
    const p = el('p', 'ins-note', 'لم نصل إلى السيرفر. هذا آخر ما وصل. ');
    p.append(retryButton('ins-link'));
    return p;
  }

  // ───────────── الدائرة ─────────────
  // الحافة بمقدار ما يبرز من الوجه عن الشريحة وحده: كان حولها هامش ميت يصغّرها ويبعدها عن الأسماء
  const PIE = { size: 196, r: 78, w: 30 };
  const PIE_C = 2 * Math.PI * PIE.r;
  function piesNode(shown, pies = el('div', 'ins-pies')) {
    const groups = pieGroups(shown);
    if (groups.length) pies.replaceChildren(...groups.map((g) => pie(g, shown.length === 1)));
    else {
      const none = el('div', 'ins-pie ins-pie--none'), mid = el('div', 'ins-mid');
      mid.append(el('small', null, unknown() ? 'لم نصل إلى السيرفر' : 'لا وقت مسجّل في هذا القسم بعد'), ...(unknown() ? [retryButton('btn btn-secondary')] : []));
      none.append(mid);
      pies.replaceChildren(none);
    }
    return pies;
  }
  /** الساعات كبيرة وتحتها الدقائق: سطر واحد كان يلصق بحافة الحلقة حين تكون الدوائر اثنتين. */
  function writeMid(node, ms) {
    const text = duration(ms), [, h, m] = /^(\d+ س )(.+)$/.exec(text) ?? [], want = h ? [h, m] : [text];
    node.dataset.words = String(!/\d/.test(text));
    node.style.setProperty('--len', String(want[0].trim().length));
    if (node.childElementCount !== want.length) node.replaceChildren(...want.map((_, i) => el(i ? 'i' : 'b')));
    want.forEach((t, i) => { if (node.children[i].textContent !== t) node.children[i].textContent = t; });
  }
  /** دائرة لمجموعة (حتى خمسة)؛ الشرائح والصور مربوطة بأصحابها (data-uid) فتتحوّل ولا تُهدم. */
  function pie(group, alone) {
    const { size } = PIE, cx = size / 2, wrap = el('div', 'ins-pie');
    const svg = svgEl('svg', { viewBox: `0 0 ${size} ${size}`, width: '100%', height: '100%', role: 'img', 'aria-label': 'كم تابع كل عضو' });
    svg.append(svgEl('circle', { cx, cy: cx, r: PIE.r, fill: 'none', class: 'ins-ring', 'stroke-width': PIE.w }));
    const mid = el('div', 'ins-mid'), midMs = el('strong', null, '');
    midMs.dataset.ms = '0';
    mid.append(midMs, el('small', null, ''));
    wrap.append(svg, mid);
    morphPie(wrap, group, alone);
    return wrap;
  }
  /**
   * الدائرة نفسها بأرقام جديدة: كل شريحة تنزلق لزاويتها، ومن دخل القسم تنمو شريحته من الصفر في مكانها،
   * ومن خرج تنكمش ثم تُزال. الصور تتبع أصحابها. لا هدم ولا إعادة رسم للدائرة.
   */
  function morphPie(wrap, group, alone) {
    const { size, r, w } = PIE, cx = size / 2, C = PIE_C, svg = wrap.querySelector('svg'), slices = pieSlices(group), keep = new Set(slices.map((s) => s.uid));
    const place = (node, s) => {
      const a = (s.mid - 90) * Math.PI / 180;
      node.style.left = `${((cx + r * Math.cos(a)) / size) * 100}%`;
      node.style.top = `${((cx + r * Math.sin(a)) / size) * 100}%`;
    };
    slices.forEach((s, i) => {
      const len = (s.sweep / 360) * C, offset = String(C * 0.25 - (s.start / 360) * C);
      // دائرة كاملة لواحد: شرطة أطول من المحيط، فلا يظهر خيط عند التقاء طرفيها
      const dash = slices.length === 1 ? `${2 * C} 0` : `${len} ${C - len}`;
      let c = [...svg.querySelectorAll('circle.ins-sl')].find((x) => x.dataset.uid === s.uid);
      if (!c) {
        c = svgEl('circle', { cx, cy: cx, r, fill: 'none', 'stroke-width': w, 'stroke-dasharray': `0 ${C}`, 'stroke-dashoffset': offset, class: 'ins-sl', 'data-uid': s.uid });
        c.addEventListener('click', () => pickUid(s.uid));
        svg.append(c);
        requestAnimationFrame(() => requestAnimationFrame(() => c.setAttribute('stroke-dasharray', c._dash)));
      } else c.setAttribute('stroke-dasharray', dash);
      c._dash = dash;
      c.dataset.gone = '';
      c.setAttribute('stroke-dashoffset', offset);
      // المختار وحده أبيض كامل، والبقية درجات تحته
      c.style.setProperty('--o', s.uid === picked ? '1' : (0.58 - i * 0.08).toFixed(2));
      c.classList.toggle('on', s.uid === picked);
      let av = [...wrap.querySelectorAll('.ins-pav')].find((x) => x.dataset.uid === s.uid);
      if (!av) {
        av = faceOf(profileOf(s.uid), s.avatar);
        av.classList.add('ins-pav');
        av.dataset.uid = s.uid;
        av.setAttribute('aria-hidden', 'true');
        av.onclick = () => pickUid(s.uid);
        place(av, s);
        wrap.append(av);
      } else { av.classList.remove('ins-pav--gone'); place(av, s); }
      av.style.setProperty('--s', `${s.avatar}px`);
      av.style.setProperty('--n', String(s.avatar));
      av.classList.toggle('on', s.uid === picked);
    });
    // من خرج: شريحته تنكمش وصورته تتلاشى، ثم يُزالان (إلا إن عاد قبل ذلك)
    for (const c of svg.querySelectorAll('circle.ins-sl')) {
      if (keep.has(c.dataset.uid)) continue;
      c._dash = `0 ${C}`;
      c.setAttribute('stroke-dasharray', c._dash);
      c.dataset.gone = '1';
      setTimeout(() => { if (c.dataset.gone === '1') c.remove(); }, 750);
    }
    for (const av of wrap.querySelectorAll('.ins-pav')) {
      if (keep.has(av.dataset.uid)) continue;
      av.classList.add('ins-pav--gone');
      setTimeout(() => { if (av.classList.contains('ins-pav--gone')) av.remove(); }, 400);
    }
    // الوسط للمختار إن كان في هذه الدائرة، وإلا مجموع من فيها. ووحيد الدائرة رقمه فوقها، فلا يُعاد
    const sel = slices.find((x) => x.uid === picked), strong = wrap.querySelector('.ins-mid strong'), label = wrap.querySelector('.ins-mid small'), nameOf = (uid) => (uid === me() ? 'أنت' : profileOf(uid).name);
    if (alone) {
      cancelAnimationFrame(strong._raf ?? 0);
      strong.dataset.ms = '0';
      strong.dataset.words = 'true';
      strong.replaceChildren(el('b', null, nameOf(slices[0].uid)));
      label.textContent = slices[0].uid === me() ? 'وحدك حتى الآن' : 'لا أحد غيره هنا بعد';
    } else {
      countTo(strong, sel ? sel.ms : group.reduce((t, p) => t + p.ms, 0), writeMid);
      label.textContent = sel ? nameOf(sel.uid) : 'مجموعهم';
    }
  }

  // ───────────── الأعضاء ─────────────
  /**
   * «لا يختفي، يتحرك» (ملاحظة المالك، 9 نوفمبر): العقد نفسها تبقى، وكل عقدة تغيّر مكانها تنزلق إليه من مكانها القديم
   * (FLIP بـ transform وحده). لا تلاشٍ للقائمة ولا إعادة بناء.
   */
  const reducedMotion = () => document.documentElement.dataset.motion === 'off' || Boolean(globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
  function flip(nodes, mutate) {
    const before = new Map(nodes.filter((n) => n.isConnected).map((n) => [n, n.getBoundingClientRect().top]));
    mutate();
    if (reducedMotion()) return;
    for (const [n, top] of before) {
      if (!n.isConnected || !n.animate) continue;
      const dy = top - n.getBoundingClientRect().top;
      if (Math.abs(dy) >= 1) n.animate([{ transform: `translateY(${dy}px)` }, { transform: 'none' }], { duration: DUR.big, easing: EASE.enter, fill: 'backwards' });
    }
  }
  /** السطر يختار صاحبه، والباب في آخره يدخل تفاصيله: زران متجاوران لا زر داخل زر. ومن لم يسمح بتفاصيله: قفل مكان الباب. */
  function mateRow(p) {
    const li = el('li'), name = p.uid === me() ? 'أنت' : profileOf(p.uid).name, pickOne = button('ins-mate', null), title = el('span', 'ins-nm', name);
    li.dataset.uid = p.uid;
    title.dir = 'auto';
    pickOne.append(faceOf(profileOf(p.uid), 44), title, el('span', 'ins-h', ''));
    const door = button('ins-door', () => open(p.uid), p.uid === me() ? 'تفاصيل إحصائياتك' : `تفاصيل إحصائيات ${name}`), lock = el('span', 'ins-lock');
    door.innerHTML = glyph('door', { size: 24 });
    lock.innerHTML = glyph('lock', { size: 20 });
    li.append(pickOne, door, lock);
    return li;
  }
  function paintLegend(legend, people) {
    const had = new Map([...legend.children].map((li) => [li.dataset.uid, li]));
    flip([...had.values()], () => {
      for (const p of people) {
        const li = had.get(p.uid) ?? mateRow(p), [b, door, lock] = li.children, on = p.uid === picked, name = b.querySelector('.ins-nm').textContent;
        // من لا وقت له هنا يبقى ظاهرًا بـ«—». ومن أقفل مجموعه: القفل وحده، بلا رقم ولا اختيار
        li.className = [on && 'on', p.shut && 'shut', !p.ms && !p.shut && 'idle'].filter(Boolean).join(' ');
        b.querySelector('.ins-h').textContent = p.shut || !p.r ? '' : p.ms ? duration(p.ms) : '—';
        b.onclick = () => pick(p);
        b.disabled = p.shut || !p.r;
        b.setAttribute('aria-pressed', String(on));
        b.setAttribute('aria-label', `${name}، ${p.shut ? 'الساعات مقفلة' : p.ms ? duration(p.ms) : 'لا وقت هنا'}`);
        door.hidden = !canOpen(p);
        lock.hidden = canOpen(p) || !p.r;
        legend.append(li);
      }
      for (const [uid, li] of had) if (!people.some((p) => p.uid === uid)) li.remove();
    });
    return legend;
  }

  return { show, open, pick: pickUid };
}
