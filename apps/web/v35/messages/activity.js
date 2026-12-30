/**
 * النشاط: ما أنهاه أصدقاؤك وقيّموه وأضافوه، وما رُشّح. لا رسائل هنا: الكلام في محادثته.
 *
 * العمل هو السطر: غلافه أولًا ووجه صاحبه يطل منه. والترشيح مشهد عريض بكلمة صاحبه، لأنه كلام موجّه لا خبر. ما
 * أنهاه شخص من عمل واحد في يوم سطر واحد («الفصول 91 إلى 93»)، لا سطر لكل فصل.
 *
 * «نشاط القراءة ← إخفاء لدي» (الإعدادات) يُطبَّق هنا: مصفاتك أنت، لا تمس غيرك.
 */
import { createFeedSnapshot } from '../feed-snapshot.js';
import { SHIFT, DUR, EASE, reveal, run } from '../motion-system.js';
import { dayLabel, el, onLongPress, parse } from '../social-kit.js';
import { agoWords, button, li, shortTitle } from './bits.js';
import { sectionOf } from './store.js';

const DONE = new Set(['CHAPTER_DONE', 'EPISODE_DONE']);
const VERBS = new Set([...DONE, 'LIBRARY_ADD', 'FAVORITED', 'RATED_WORK', 'COMMENTED']);

export const feedFilters = (readingHidden = false) => [['all', 'الكل'], ['recs', 'الترشيحات'], ...(readingHidden ? [] : [['reading', 'المتابعة']])];

/** من الأقسام كلها معًا: ترشيح أنمي لا يضيع وأنت في المانجا. بلا المحذوف، وبلا ما أخفيته لديك. */
export function feedEvents(sync, { filter = 'all', me, readingHidden = false, limit = 80 }) {
  const hidden = new Set(sync.rows('majlis_hidden', (h) => h.user_id === me).map((h) => h.target));
  const out = [];
  if (filter !== 'reading') for (const r of sync.rows('recommendations', (x) => !x.removed)) out.push({ kind: 'rec', id: r.id, at: r.created_at, actor: r.from_id, row: r });
  if (filter !== 'recs') for (const a of sync.rows('activity', (x) => !x.removed && VERBS.has(x.verb))) {
    if (readingHidden && DONE.has(a.verb) && a.actor_id !== me) continue;
    out.push({ kind: 'activity', id: a.id, at: a.created_at, actor: a.actor_id, row: a });
  }
  return out.filter((e) => !hidden.has(`${e.kind}:${e.id}`)).sort((a, b) => (b.at ?? 0) - (a.at ?? 0)).slice(0, limit);
}

/** ما أنهاه الشخص نفسه من العمل نفسه في اليوم نفسه حدث واحد. الأحدث يحمل وقته، و`all` كل ما تحته (للإخفاء والحذف). */
export function bundle(events) {
  const out = [];
  const open = new Map();
  for (const e of events) {
    const mergeable = e.kind === 'activity' && DONE.has(e.row.verb) && !parse(e.row.payload, {})?.movie;
    const key = mergeable ? `${e.actor}|${e.row.verb}|${e.row.series_ref}|${dayLabel(e.at ?? 0)}` : null;
    const head = key && open.get(key);
    if (head) { head.all.push(e); continue; }
    const item = { ...e, all: [e] };
    if (key) open.set(key, item);
    out.push(item);
  }
  return out;
}

const range = (nums, one, two, many) => {
  const n = [...new Set(nums.filter(Number.isFinite))].sort((a, b) => a - b);
  if (!n.length) return one('');
  if (n.length === 1) return one(` ${n[0]}`);
  if (n.length === 2) return two(n[0], n[1]);
  return n.at(-1) - n[0] === n.length - 1 ? many(`${n[0]} إلى ${n.at(-1)}`) : many(n.join('، '));
};
/** «الفصول 91 إلى 93»، «الحلقة 8»، «4 من 5». */
export function describe(e) {
  const first = parse(e.row.payload, {}) ?? {};
  const nums = (k) => e.all.map((x) => Number(parse(x.row.payload, {})?.[k]));
  switch (e.row.verb) {
    case 'CHAPTER_DONE': return `أنهى ${range(nums('chapter'), (n) => (n ? `الفصل${n}` : 'فصلًا'), (a, b) => `الفصلين ${a} و${b}`, (t) => `الفصول ${t}`)}`;
    case 'EPISODE_DONE': return first.movie ? 'أنهى الفيلم' : `أنهى ${range(nums('episode'), (n) => (n ? `الحلقة${n}` : 'حلقة'), (a, b) => `الحلقتين ${a} و${b}`, (t) => `الحلقات ${t}`)}${first.season != null ? ` من الموسم ${first.season}` : ''}`;
    case 'LIBRARY_ADD': return 'أضافه إلى مكتبته';
    case 'FAVORITED': return 'أضافه إلى المفضلة';
    case 'RATED_WORK': return first.score ? `قيّمه ${Math.round(first.score / 2)} من 5` : 'قيّمه';
    default: return 'علّق عليه';
  }
}

export function createActivity({ ctx, kit, bits, host, active }) {
  const { sync } = ctx;
  const me = kit.me;
  let filter = 'all';
  let shown = new Set();
  const snapshots = new Map();
  const cache = new Map();
  const readingHidden = () => parse(sync.row?.('settings', me())?.data, {})?.feedReading === 'hide';
  const workOf = (ref, title, cover) => {
    const w = sync.rows('works', (x) => x.series_ref === ref)[0];
    return { ref, title: w?.title ?? title ?? 'عمل', cover: w?.cover_url ?? cover ?? null };
  };

  function recCard(e) {
    const r = e.row;
    const mine = e.actor === me();
    const work = { ...workOf(r.series_ref, r.series_title, r.cover_url), at: r.chapter_label ? { label: r.chapter_label, number: r.chapter_number ?? null } : null };
    const box = el('article', 'fd-rec');
    const head = button('fd-who', '', `ملف ${kit.nameOf(e.actor)}`, () => ctx.openProfile(e.actor));
    const line = el('span', 'fd-line');
    line.append(bits.name(e.actor, 'fd-name', true), el('span', null, !r.to_id ? (mine ? 'رشّحت للمجلس' : 'رشّح للمجلس') : r.to_id === me() ? 'رشّح لك' : `${mine ? 'رشّحت' : 'رشّح'} ${li(kit.nameOf(r.to_id))}`));
    head.append(bits.face(e.actor, 36), line, el('time', null, agoWords(e.at)));
    box.append(head, bits.workCard(work));
    if (r.message) { const q = el('p', 'fd-quote', r.message); q.dir = 'auto'; box.append(q); }
    if (!mine) box.addEventListener('click', () => ctx.markSeen('rec', r.id), true);
    onLongPress(box, () => actions(e));
    return box;
  }
  function row(e) {
    if (e.kind === 'rec') return recCard(e);
    const work = workOf(e.row.series_ref, null, null);
    const b = button(`fd-row fd-row--${sectionOf(work.ref)}`, '', '', () => ctx.preview(bits.asWork(work)));
    const art = el('span', 'fd-art');
    art.append(bits.cover(work, 'fd-cover'), bits.face(e.actor, 34));
    const copy = el('span', 'fd-copy');
    const line = el('span', 'fd-line');
    line.append(bits.name(e.actor, 'fd-name', true), el('span', null, e.actor === me() ? describe(e).replace(/^أنهى/, 'أنهيت').replace(/^أضافه/, 'أضفته').replace(/مكتبته$/, 'مكتبتك').replace(/^قيّمه/, 'قيّمته').replace(/^علّق/, 'علّقت') : describe(e)));
    copy.append(el('bdi', 'fd-title', shortTitle(work.title)), line, el('time', null, agoWords(e.at)));
    b.append(art, copy);
    onLongPress(b, () => actions(e));
    return b;
  }
  /** إخفاء لدي، وحذف للجميع لما هو لك أو لكل شيء إن كنت المالك. والخادم هو الحكم. */
  function actions(e) {
    ctx.openSheet((body) => {
      body.classList.add('ms-sheet');
      const add = (icon, label, fn, danger = false) => { const b = button(`ms-choice ms-choice--line${danger ? ' is-danger' : ''}`, bits.icon(icon, { size: 21 }), '', () => { ctx.closeSheet(); fn(); }); b.append(el('span', null, label)); body.append(b); };
      const each = (scope) => { for (const x of e.all) sync.enqueue('majlis.delete', { target: `${x.kind}:${x.id}`, scope }); };
      add('eyeOff', 'إخفاء عندي', () => { each('me'); render(); ctx.toast('أُخفي عندك وحدك'); });
      if (e.actor === me() || kit.isOwner(me())) add('trash', 'حذف للجميع', () => { each('everyone'); render(); ctx.toast('حُذف عند الجميع'); }, true);
    });
  }

  function render() {
    if (!active()) return;
    if (!feedFilters(readingHidden()).some(([k]) => k === filter)) filter = 'all';
    const key = `${filter}|${readingHidden()}`;
    if (!snapshots.has(key)) snapshots.set(key, createFeedSnapshot({ key: (e) => `${e.kind}:${e.id}` }));
    const snap = snapshots.get(key);
    const items = bundle(snap.accept(feedEvents(sync, { filter, me: me(), readingHidden: readingHidden() }), { prune: true }));
    const bar = el('div', 'fd-filters');
    bar.setAttribute('role', 'tablist');
    bar.dataset.tabMotion = 'self';
    for (const [k, label] of feedFilters(readingHidden())) {
      const t = button(`sx-tab${k === filter ? ' is-on' : ''}`, '', '', () => { if (filter === k) return; filter = k; shown = new Set(); render(); run(host.querySelector('.fd-list'), [{ opacity: 0, transform: `translate3d(0, ${SHIFT.reveal}px, 0)` }, { opacity: 1, transform: 'none' }], { duration: DUR.enter, easing: EASE.enter }); });
      t.textContent = label;
      t.setAttribute('role', 'tab');
      t.setAttribute('aria-selected', String(k === filter));
      bar.append(t);
    }
    const list = el('div', 'fd-list');
    if (snap.pending) { const more = button('fd-more', '', '', () => { snap.refresh(); render(); }); more.textContent = `${snap.pending} جديد`; list.append(more); }
    let day = null;
    const alive = new Set();
    for (const e of items) {
      const d = dayLabel(e.at ?? 0);
      if (d !== day) { day = d; list.append(el('h3', 'fd-day', d)); }
      const k = `${e.kind}:${e.id}`;
      const sig = JSON.stringify([e.row, e.all.length, kit.nameOf(e.actor), workOf(e.row.series_ref).title]);
      const old = cache.get(k);
      const n = old?.sig === sig ? old.node : row(e);
      if (old?.node !== n) cache.set(k, { sig, node: n });
      alive.add(k);
      list.append(n);
    }
    for (const k of cache.keys()) if (!alive.has(k)) cache.delete(k);
    if (!items.length) {
      const empty = el('div', 'ms-empty');
      empty.append(el('b', null, filter === 'recs' ? 'لا ترشيحات بعد' : 'هدوء'), el('p', null, filter === 'recs' ? 'ما يرشّحه لك أصدقاؤك يُحفظ هنا، ومعه كلمتهم.' : 'ما ينهيه أصدقاؤك ويقيّمونه يظهر هنا أولًا بأول.'));
      list.append(empty);
    }
    host.replaceChildren(bar, list);
    const fresh = [...list.children].filter((n) => !shown.has(n));
    reveal(fresh);
    shown = new Set(list.children);
  }

  return {
    show(only) { if (only) filter = only; snapshots.clear(); render(); },
    render,
    onChange(tables) { if (tables.some((t) => ['recommendations', 'activity', 'majlis_hidden', 'profiles', 'accounts', 'works', 'settings'].includes(t))) { if (tables.includes('profiles') || tables.includes('accounts')) cache.clear(); render(); } },
  };
}
