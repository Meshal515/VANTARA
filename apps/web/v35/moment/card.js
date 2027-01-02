/**
 * بطاقة «اللحظة» في المحادثة: مشهدها يعمل في مكانه.
 *
 * المثلث نفسه يقول الحال: خط مفرّغ يمتلئ بما نزل فعلًا، ثم أبيض حين تجهز أول صورة، ثم ينزل عن حافة المشهد ويصير
 * إيقافًا وهو يعمل. الفيديو الحقيقي طبقة أصلية فوق مستطيل المشهد (MomentPlayer.kt، ونافذة mpv على ويندوز)، فلا يُرسم
 * شيء داخله وهو يعمل، والتمرير يعيد صورته الثابتة ثم يرجع الفيديو حين يستقر: لا طبقة تلاحق الإصبع.
 */
import { tagWork } from '../../lib/removed-works.js';
import { clock } from '../../lib/moment-time.js';
import { unitOf } from '../../lib/moment.js';
import { glyph } from '../icons.js';
import { DUR, EASE, run } from '../motion-system.js';
import { shortTitle } from '../messages/bits.js';
import { starRow } from './stars.js';

const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
const button = (cls, label, fn) => { const b = el('button', cls); b.type = 'button'; if (label) b.setAttribute('aria-label', label); b.onclick = (e) => { e.stopPropagation(); fn(e); }; return b; };
const TRI = 'M7.2 5.9v12.2a1.5 1.5 0 0 0 2.27 1.29l9.9-6.1a1.5 1.5 0 0 0 0-2.58l-9.9-6.1A1.5 1.5 0 0 0 7.2 5.9Z';
let clips = 0;
/** المثلث: حدّه أسود كبقية بطاقات المحادثة، وحشوه طبقة تكبر من قاعدته. والإيقاف فوقه بالتلاشي. */
const mark = () => {
  const id = `mo-tri-${++clips}`;
  return `<svg class="mo-mark" viewBox="-2.5 -2.5 29 29" aria-hidden="true"><defs><clipPath id="${id}"><path d="${TRI}"/></clipPath></defs>
    <g class="mo-tri"><path d="${TRI}" fill="#000" stroke="#000" stroke-width="4" stroke-linejoin="round"/><path class="mo-tri-line" d="${TRI}" fill="none" stroke="#f2f2f2" stroke-width="1.5" stroke-linejoin="round"/><g clip-path="url(#${id})"><rect class="mo-tri-fill" x="6" y="3" width="16" height="18" fill="#f2f2f2"/></g></g>
    <g class="mo-pause" fill="#f2f2f2"><rect x="6.6" y="4.6" width="4" height="14.8" rx="1.3"/><rect x="13.4" y="4.6" width="4" height="14.8" rx="1.3"/></g></svg>`;
};
const EXPAND = glyph('full', { size: 20 });

const length = (m) => { const s = Math.max(1, Math.round((m.endMs - m.startMs) / 1000)); return `${s} ث`; };

/**
 * `place`: ما يُضاف إلى سطر المكان نفسه (بلا سطر جديد، فلا تتحرك المحادثة). و`text` و`acts` سطر تحته لما يحتاج انتباهك.
 * لا وعد: كل كلمة من حالة حقيقية.
 */
export function stateCopy(m, s, { movie = false, pictured = false } = {}) {
  const it = m.kind === 'frame' ? 'الفريم' : 'المقطع';
  const whole = movie ? 'أكمل الفيلم' : 'أكمل الحلقة';
  // الفريم أمامك بصورته: تسخين لم تطلبه ولم ينجح لا يُكتب تحته شيء. ضغطتك تقول ما حدث
  if (pictured && m.kind === 'frame' && s.auto && ['nosource', 'missing', 'failed'].includes(s.phase)) return {};
  switch (s.phase) {
    // الفريم وصل بصورته: تسخين مصدره يجري بصمت، ولا يُقال «يتجهز» لما تراه أمامك
    case 'finding': case 'loading': return { place: s.waiting ? (m.kind === 'frame' ? 'يُفتح من هنا' : 'يبدأ حين يجهز') : pictured && m.kind === 'frame' ? null : 'يتجهز لك' };
    case 'ready': return { place: pictured && m.kind === 'frame' ? null : 'جاهز' };
    case 'paused': return { place: 'متوقف' };
    case 'playing': return { now: `${clock(Math.max(0, (s.position ?? m.startMs) - m.startMs))} من ${clock(m.endMs - m.startMs)}` };
    case 'ended': return { acts: [['on', whole, true], ['again', 'أعد المقطع']] };
    case 'nosource': return { text: 'لا مصدر لديك لهذا العمل', acts: [['source', 'أضف مصدرًا']] };
    case 'missing': return { text: movie ? 'هذا الفيلم ليس في مصادرك الآن' : 'هذه الحلقة ليست في مصادرك الآن', acts: [['retry', 'ابحث من جديد'], ['open', 'افتح العمل']] };
    case 'failed': return { text: `لم يعمل ${it}`, acts: [['retry', 'أعد المحاولة'], ['open', 'افتح العمل']] };
    case 'gone': return { text: 'هذا العمل غير متاح' };
    case 'grown': return { place: 'في المشغّل' };
    default:
      if (s.why === 'offline') return { text: 'بلا شبكة. يجهز حين تعود' };
      if (s.why === 'metered') return { text: 'على بيانات الجوال: يبدأ حين تضغط' };
      return {};
  }
}

/**
 * @param {object} m  momentOf(message)
 * @param {{ moments: object, bits: object, stars: number, mine: boolean, openWork: Function, preview: Function, addSource: Function,
 *   picture?: () => string|null }} o  `picture`: الإطار كما رآه من أرسله (يأتي مع الرسالة). لا ينتظر مصدرًا، ولا يتبدل بإطار مصدر آخر يبدأ قبله أو بعده بثوانٍ.
 */
export function momentCard(m, o) {
  const { moments, bits } = o;
  const movie = m.section === 'cinema' && !m.season;
  // عمل حذفه المالك: مشهده واسمه لا يُرسمان (بوابة removed-works على كل جزء)، ويبقى سطر يقول إنه غير متاح
  const box = el('div', `mo mo--${m.section}`);
  if (moments.gone(m)) { box.append(el('p', 'mo-say', 'هذا العمل غير متاح')); box.dataset.momentState = 'gone'; return box; }
  box.dataset.kind = m.kind;
  const title = m.title;
  const what = m.kind === 'frame' ? 'فريم' : 'مقطع';
  const stage = button('mo-stage', `${what} من ${title}، ${unitOf(o.label)}، ${clock(m.startMs)}`, () => moments.tap(m));
  stage.dataset.momentPlay = '';
  const sent = o.picture?.() || null;
  const scene = bits.scene({ ref: m.ref, title, cover: m.cover, wide: m.wide });
  const still = el('img', 'mo-still');
  still.alt = '';
  if (sent) { still.src = sent; still.classList.add('is-on'); still.onerror = () => still.classList.remove('is-on'); box.dataset.picture = ''; }
  stage.append(scene, still, el('span', 'mo-tag', m.kind === 'frame' ? 'فريم' : length(m)));
  const line = el('span', 'mo-line');
  line.setAttribute('aria-hidden', 'true');
  const loaded = el('i', 'mo-line-loaded');
  const played = el('i', 'mo-line-played');
  line.append(loaded, played);
  const go = button('mo-go', '', () => { const s = moments.get(m.id); if (s.phase === 'playing') moments.pause(m); else moments.tap(m); });
  go.innerHTML = m.kind === 'frame' ? `<span class="mo-expand">${EXPAND}</span>` : mark();
  const grow = button('mo-grow', 'كبّره إلى المشغّل', () => void moments.grow(m));
  grow.innerHTML = EXPAND;
  const foot = button('mo-foot', '', () => o.preview());
  const name = el('bdi', 'mo-title', shortTitle(title));
  const place = el('span', 'mo-place');
  foot.append(name, place);
  const state = el('div', 'mo-state');
  state.setAttribute('role', 'status');
  for (const part of [stage, line, go, grow, foot]) box.append(tagWork(part, m.ref));
  if (o.stars) box.append(starRow(o.stars, 17));
  box.append(state);

  const act = { on: () => void moments.grow(m, { on: true }), again: () => moments.again(m), source: () => o.addSource(m.section), retry: () => moments.tap(m), open: () => o.openWork(m) };
  let shown = '';
  function paintState(s) {
    const c = stateCopy(m, s, { movie, pictured: Boolean(sent) });
    const line = c.now ? `${unitOf(o.label)} · ${c.now}` : [unitOf(o.label), clock(m.startMs), c.place].filter(Boolean).join(' · ');
    if (place.textContent !== line) place.textContent = line;
    const key = JSON.stringify([c.text, c.acts]);
    if (key === shown) return;
    const first = !shown;
    shown = key;
    const nodes = [];
    if (c.text) nodes.push(el('span', 'mo-say', c.text));
    if (c.acts) { const row = el('span', 'mo-acts'); for (const [k, label, main] of c.acts) { const b = button(`mo-act${main ? ' is-main' : ''}`, '', act[k]); b.dataset.act = k; b.append(el('span', null, label)); row.append(b); } nodes.push(row); }
    state.replaceChildren(...nodes);
    if (!first) for (const n of nodes) run(n, [{ opacity: 0, transform: 'translate3d(0, 6px, 0)' }, { opacity: 1, transform: 'none' }], { duration: DUR.enter, easing: EASE.enter, fill: 'backwards' });
  }
  let stillSrc = null;
  function paint(s) {
    box.dataset.momentState = s.phase;
    box.toggleAttribute('data-waiting', Boolean(s.waiting));
    go.setAttribute('aria-label', s.phase === 'playing' ? 'أوقف' : m.kind === 'frame' ? 'شاهد من هنا' : 'شغّل المقطع');
    loaded.style.transform = `scaleX(${s.buffered ?? 0})`;
    box.style.setProperty('--mo-fill', String(['ready', 'playing', 'paused', 'ended'].includes(s.phase) ? 1 : s.buffered ?? 0));
    const span = Math.max(1, m.endMs - m.startMs);
    const at = s.phase === 'ended' ? 1 : ['playing', 'paused', 'grown'].includes(s.phase) ? Math.max(0, Math.min(1, ((s.position ?? m.startMs) - m.startMs) / span)) : 0;
    played.style.transform = `scaleX(${at})`;
    if (!sent && s.still && s.still !== stillSrc) {
      stillSrc = s.still;
      const had = still.classList.contains('is-on');
      still.onload = () => { if (!had) { still.classList.add('is-on'); run(still, [{ opacity: 0 }, { opacity: 1 }], { duration: DUR.enter, easing: EASE.move, fill: 'backwards' }); } };
      still.src = s.still;
    }
    paintState(s);
  }
  paint(moments.get(m.id));
  const off = moments.subscribe((id, s) => { if (id === m.id) { if (!box.isConnected && box._was) return off(); paint(s); } });
  box._moment = { m, stage, mine: o.mine, seen() { box._was = true; } };
  return box;
}

/**
 * يضع الطبقة الأصلية على مشهد البطاقة العاملة، ويعرض للتجهيز ما ظهر منها. واحد لكل محادثة.
 * @param {{ scroller: HTMLElement, moments: object, place: (rect: object) => void }} o
 */
export function followMoments({ scroller, moments, place }) {
  let moving = false;
  let settle = null;
  let timer = null;
  let last = '';
  const seen = new IntersectionObserver((entries) => {
    for (const e of entries) {
      const x = e.target._moment;
      if (!x) continue;
      x.seen();
      if (e.isIntersecting && !x.mine) moments.offer(x.m, { seen: true });
      else moments.withdraw(x.m.id);
    }
  }, { root: scroller, threshold: 0.6 });

  const live = () => { const id = moments.current(); return id ? [...scroller.querySelectorAll('.mo')].find((n) => n._moment?.m.id === id) ?? null : null; };
  /** شيء فوق المشهد (ورقة، قائمة، صورة): الطبقة الأصلية لا تغطيه. */
  const covered = (stage, r, view) => {
    const top = Math.max(r.top, view.top) + 6;
    const bottom = Math.min(r.bottom, view.bottom) - 6;
    if (bottom <= top) return true;
    return [[r.left + r.width / 2, (top + bottom) / 2], [r.left + 12, top], [r.right - 12, bottom]].some(([x, y]) => { const hit = document.elementFromPoint(x, y); return hit && !stage.contains(hit) && !hit.closest('.mo-go'); });
  };
  function sync() {
    const box = live();
    const phase = box ? moments.get(box._moment.m.id).phase : null;
    if (!box || !['ready', 'playing', 'paused', 'ended'].includes(phase)) { last = ''; return; }
    const { stage, m } = box._moment;
    const r = stage.getBoundingClientRect();
    const view = scroller.getBoundingClientRect();
    const share = (Math.min(r.bottom, view.bottom) - Math.max(r.top, view.top)) / Math.max(1, r.height);
    const hidden = moving || phase !== 'playing' || covered(stage, r, view);
    if (phase === 'playing' && !moving && (share < 0.5 || covered(stage, r, view))) moments.pause(m);
    const rect = { id: m.id, x: r.left, y: r.top, width: r.width, height: r.height, radius: parseFloat(getComputedStyle(stage).borderRadius) || 0, clipTop: Math.max(0, view.top - r.top), clipBottom: Math.max(0, r.bottom - view.bottom), hidden };
    const key = JSON.stringify(rect);
    if (key === last) return;
    last = key;
    place(rect);
  }
  // فعل ظهر تحت البطاقة (انتهى المقطع، بلا مصدر): من كان في آخر المحادثة يبقى في آخرها، فلا تُدفع كلمته تحت خانة الكتابة
  let atEnd = true;
  const end = () => scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 60;
  const grow = new ResizeObserver(() => { if (atEnd && scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight > 1) scroller.scrollTop = scroller.scrollHeight; sync(); });
  if (scroller.firstElementChild) grow.observe(scroller.firstElementChild);
  const onScroll = () => {
    atEnd = end();
    if (!moments.current()) return;
    if (!moving) { moving = true; sync(); }
    clearTimeout(settle);
    settle = setTimeout(() => { moving = false; sync(); }, 140);
  };
  scroller.addEventListener('scroll', onScroll, { passive: true });
  const off = moments.subscribe(() => { sync(); clearInterval(timer); timer = moments.current() ? setInterval(sync, 400) : null; });
  addEventListener('resize', sync);
  return {
    watch(node) { if (node?._moment) seen.observe(node); },
    destroy() { off(); seen.disconnect(); grow.disconnect(); clearInterval(timer); clearTimeout(settle); removeEventListener('resize', sync); scroller.removeEventListener('scroll', onScroll); },
  };
}
