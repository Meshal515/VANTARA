/** قطع المحادثات المشتركة بين القائمة والمحادثة والأوراق: الوجوه، وبطاقة العمل، وعلامة الحضور. */
import { tagWork } from '../../lib/removed-works.js';
import { glyph } from '../icons.js';
import { DUR, EASE, run } from '../motion-system.js';
import { countLabel } from '../plural.js';
import { el, nameNode, presenceState } from '../social-kit.js';
import { sectionOf } from './store.js';

/** «Frieren: Beyond Journey's End» اسمها Frieren: العنوان الفرعي الطويل يأكل السطر ثم يُقص. */
export function shortTitle(title) {
  const t = String(title ?? '');
  const head = t.split(/:\s+/)[0];
  return t.length > 22 && head.length >= 4 ? head : t;
}

const waiting = new WeakMap();
const near = typeof IntersectionObserver === 'undefined' ? null : new IntersectionObserver((entries) => {
  for (const e of entries) if (e.isIntersecting) { near.unobserve(e.target); waiting.get(e.target)?.(); waiting.delete(e.target); }
}, { rootMargin: '300px' });
const whenNear = (node, fn) => { if (!near) return fn(); waiting.set(node, fn); near.observe(node); };

/** «قبل 3 ساعات» و«قبل يومين»: كلام كامل، لا «3 س». */
export function agoWords(at, now = Date.now()) {
  const rtf = new Intl.RelativeTimeFormat('ar-u-nu-latn', { numeric: 'auto' });
  const m = Math.max(1, Math.round((now - at) / 60_000));
  if (m < 60) return rtf.format(-m, 'minute');
  if (m < 60 * 24) return rtf.format(-Math.round(m / 60), 'hour');
  return rtf.format(-Math.round(m / 1440), 'day');
}

/** اللام على الاسم كما تُكتب: «لنواف»، «للمجلس»، «لـAbdulrahman». */
export const li = (name) => (!/^[\u0600-\u06FF]/.test(name) ? `لـ${name}` : name.startsWith('ال') ? `لل${name.slice(2)}` : `ل${name}`);
/** بعد حرف جر: «مع شخصين» لا «مع شخصان». */
export const toPeople = (n) => countLabel(n, 'person').replace('شخصان', 'شخصين');

export const button = (cls, html = '', label = '', run = null) => {
  const b = el('button', cls);
  b.type = 'button';
  if (html) b.innerHTML = html;
  if (label) { b.setAttribute('aria-label', label); b.title = label; }
  if (run) b.onclick = run;
  return b;
};

/**
 * أيقونة لكل فعل، ولا يستعير فعل أيقونة غيره: الطائرة لشخص، ومكبر الصوت لمجموعة، والشاشة الحية لغرفة، والوجوه
 * لمجموعة جديدة (محادثة)، والمشاركة للتحويل.
 */
const solid = (d) => `<svg class="icon" width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false">${d}</svg>`;
export const ACTION_ICON = Object.freeze({
  person: glyph('send', { size: 22 }),
  group: solid('<path d="M4.3 9h3.8l8.2-4.6a1 1 0 0 1 1.5.9v13.4a1 1 0 0 1-1.5.9L8.1 15H4.3A1.3 1.3 0 0 1 3 13.7v-3.4A1.3 1.3 0 0 1 4.3 9Z"/><path d="M6.4 16.4h3l1 3.2a1 1 0 0 1-.9 1.3H8.1a1 1 0 0 1-1-.8Z"/><path d="M20 9.2a4.2 4.2 0 0 1 0 5.6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>'),
  room: solid('<path fill-rule="evenodd" d="M6 5.4h8.6a4.1 4.1 0 0 0 6.2 3.3c.1.3.2.6.2.9v7.6a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3V8.4a3 3 0 0 1 3-3Zm3.9 4.9v5.4a.7.7 0 0 0 1.1.6l4.3-2.7a.7.7 0 0 0 0-1.2L11 9.7a.7.7 0 0 0-1.1.6Z"/><circle cx="18.7" cy="5.1" r="2.7"/>'),
  chat: glyph('users', { size: 22 }),
  message: solid('<path d="M6 4h12a3 3 0 0 1 3 3v7.2a3 3 0 0 1-3 3h-6.2l-4.5 3.4a.8.8 0 0 1-1.3-.6v-2.8a3 3 0 0 1-3-3V7a3 3 0 0 1 3-3Z"/>'),
});

/** تنبيه من الخادم أو للكل: لا وجه له. */
export function everyone(size) {
  const s = el('span', 'avatar-letter ms-everyone');
  s.style.setProperty('--s', `${size}px`);
  s.innerHTML = glyph('users', { size: Math.round(size * 0.44) });
  return s;
}

/** المثلث الأبيض بفراغ على شكله، يقف على حافة المشهد (بطاقة «آخر المشاهدات» المعتمدة). والمانجا كتاب لا مثلث. */
export function goMark(ref) {
  const box = el('span', 'mt-go');
  box.setAttribute('aria-hidden', 'true');
  if (sectionOf(ref) === 'manga') {
    const book = 'M12 6.8c-1.8-1.5-4.3-2.2-8-2v12.6c3.7-.2 6.2.5 8 2 1.8-1.5 4.3-2.2 8-2V4.8c-3.7-.2-6.2.5-8 2Z';
    box.innerHTML = `<svg viewBox="-2.5 -2.5 29 29"><path d="${book}" fill="#f2f2f2" stroke="#000" stroke-width="4.4" stroke-linejoin="round" paint-order="stroke"/><path d="M12 7v12.2" stroke="#000" stroke-width="1.5" fill="none"/></svg>`;
  } else box.innerHTML = '<svg viewBox="-2.5 -2.5 29 29"><path d="M7.2 5.9v12.2a1.5 1.5 0 0 0 2.27 1.29l9.9-6.1a1.5 1.5 0 0 0 0-2.58l-9.9-6.1A1.5 1.5 0 0 0 7.2 5.9Z" fill="#f2f2f2" stroke="#000" stroke-width="4" stroke-linejoin="round" paint-order="stroke"/></svg>';
  return box;
}

/**
 * @param {{ ctx: object, kit: object, presence: () => any[] }} o
 */
export function createBits({ ctx, kit, presence }) {
  const presenceOf = (id) => presence().find((p) => p.userId === id) ?? null;
  const stateOf = (id) => presenceState(presenceOf(id));
  const mediaUrl = (key) => (/^(https?|blob|data):/.test(String(key)) ? key : ctx.mediaUrl(key));

  function face(id, size, { dot = false } = {}) {
    const box = el('span', 'ms-face');
    box.style.setProperty('--s', `${size}px`);
    box.append(ctx.avatarNode(kit.personOf(id), size));
    const tone = dot ? stateOf(id).tone : 'off';
    if (tone !== 'off') box.append(el('i', `ms-dot ms-dot--${tone}`));
    return box;
  }
  /** صورة المحادثة: وجه الصديق، أو صورة المجموعة، أو وجها اثنين من أعضائها. */
  function convFace(c, size) {
    if (c.kind === 'direct') return face(c.with, size, { dot: true });
    const box = el('span', 'ms-face ms-face--group');
    box.style.setProperty('--s', `${size}px`);
    if (c.avatarKey) {
      const img = new Image();
      img.alt = '';
      img.src = mediaUrl(c.avatarKey);
      box.append(img);
      return box;
    }
    // ثابتة: صورة المجموعة لا تتبدل مع كل من يتكلم
    const people = c.memberIds.filter((id) => id !== kit.me()).slice(0, 2);
    if (!people.length) { box.append(everyone(size)); return box; }
    box.classList.add('is-pair');
    for (const id of people) box.append(ctx.avatarNode(kit.personOf(id), Math.round(size * 0.66)));
    return box;
  }
  const profileOf = (id) => ctx.sync.rows('profiles', (p) => p.user_id === id)[0] ?? null;
  /** بانر الشخص، وبلا بانر لون صورته نفسها. لا فراغ في الحالين. */
  function banner(id, cls = 'ms-banner') {
    const box = el('span', cls);
    const p = profileOf(id);
    const add = (key, soft) => {
      const src = key ? ctx.resolveMedia?.(key) ?? mediaUrl(key) : null;
      if (!src) return false;
      const img = new Image();
      img.alt = '';
      img.onerror = () => { img.remove(); if (!soft) soften(); };
      img.src = src;
      box.append(img);
      box.classList.toggle('is-soft', soft);
      return true;
    };
    const soften = () => { if (!add(p?.avatar_key, true)) box.classList.add('is-plain'); };
    if (!add(p?.banner_key, false)) soften();
    return box;
  }
  const avatarOf = (id) => { const key = profileOf(id)?.avatar_key; return key ? ctx.resolveMedia?.(key) ?? mediaUrl(key) : null; };
  const hasBanner = (id) => Boolean(profileOf(id)?.banner_key);
  const convName = (c) => (c.kind === 'direct' ? kit.nameOf(c.with) : c.name || 'مجموعة');

  /** المشهد العريض: ما يحمله العمل، ثم ما حسمته صور التطبيق، ثم غلافه مقصوصًا من أعلاه. */
  function scene(work) {
    const box = tagWork(el('span', 'mt-scene'), work.ref);
    const known = work.wide ?? ctx.wideArt?.(work) ?? null;
    const wide = typeof known === 'string' ? known : null;
    const cover = () => {
      box.classList.add('is-cover');
      if (work.cover) { const img = new Image(); img.alt = ''; img.src = work.cover; box.replaceChildren(img); } else void ctx.mountImage(box, asWork(work));
    };
    if (!wide) {
      cover();
      // مشهد يُسأل عنه أول ما يقترب من الشاشة: يحل محل الغلاف حين يجهز، بلا فراغ قبله
      if (typeof known === 'function') whenNear(box, () => void known().then((src) => {
        if (!src || !box.isConnected) return;
        const img = new Image();
        img.alt = '';
        img.onload = () => { if (!box.isConnected) return; box.classList.remove('is-cover'); box.replaceChildren(img); run(img, [{ opacity: 0 }, { opacity: 1 }], { duration: DUR.enter, easing: EASE.move, fill: 'backwards' }); };
        img.src = src;
      }));
      return box;
    }
    const img = new Image();
    img.alt = '';
    img.onerror = cover;
    img.src = wide;
    box.append(img);
    return box;
  }
  const asWork = (work) => ctx.workFromRef(work.ref ?? 'ext:عمل', work.title, work.cover);
  function cover(work, cls) {
    const box = tagWork(el('span', cls), work.ref);
    void ctx.mountImage(box, asWork(work));
    return box;
  }

  /**
   * بطاقة العمل: مشهد عريض، والغلاف يطل من زاويته، والعلامة على حافته. الضغط عليها يفتح العمل حيث وقف صاحبه،
   * واسم العمل يفتح بطاقته.
   */
  function workCard(work) {
    const section = sectionOf(work.ref);
    const card = tagWork(el('div', `mt-work mt-work--${section}`), work.ref);
    const verb = section === 'manga' ? 'اقرأ' : 'شاهد';
    const stage = button('mt-stage', '', `${verb} ${work.title}${work.at?.label ? `، ${work.at.label}` : ''}`, () => ctx.openAt(work, asWork(work)));
    stage.append(scene(work));
    if (work.at?.ratio) {
      const bar = el('span', 'mt-ratio');
      const fill = el('i');
      fill.style.transform = `scaleX(${Math.max(0.02, Math.min(1, work.at.ratio))})`;
      bar.append(fill);
      stage.append(bar);
    }
    stage.append(goMark(work.ref));
    const foot = button('mt-foot', '', '', () => ctx.preview(asWork(work), work.at ? { chapter: { label: work.at.label, number: work.at.number ?? null } } : {}));
    const copy = el('span', 'mt-work-copy');
    copy.append(el('bdi', 'mt-work-title', shortTitle(work.title)));
    const place = [work.at?.label, work.at?.clock].filter(Boolean).join(' · ');
    if (place) copy.append(el('span', 'mt-work-line', place));
    foot.append(cover(work, 'mt-peek'), copy);
    card.append(stage, foot);
    return card;
  }

  /** «يشاهد Frieren»: الاسم الأجنبي يُقص من آخره هو، لا من أول السطر العربي. */
  function stateNode(id, cls) {
    const w = liveWork(id);
    const line = el('span', cls);
    if (!w) { line.textContent = stateLine(id); return line; }
    const t = el('bdi', 'ms-clip', shortTitle(w.title));
    t.dir = 'auto';
    line.append(el('span', null, stateOf(id).verb), t);
    return line;
  }
  const name = (id, cls, you = false) => nameNode(kit, id, { cls, you });
  /** سطر الحضور: ما يتابعه الآن إن أظهره، وإلا حاله. */
  function stateLine(id) {
    const p = presenceOf(id);
    const st = presenceState(p);
    if (st.tone === 'live') return p.workHidden || !p.seriesTitle ? `${st.verb} الآن` : `${st.verb} ${p.seriesTitle}`;
    if (st.tone === 'off') return p?.lastSeenAt ? `آخر ظهور ${agoWords(p.lastSeenAt)}` : 'غير متصل';
    return st.verb;
  }
  const liveWork = (id) => {
    const p = presenceOf(id);
    if (p?.status !== 'READING' || p.workHidden || !p.seriesTitle) return null;
    const known = ctx.knownWork?.(p.seriesRef) ?? null;
    return { ref: p.seriesRef, title: known?.title ?? p.seriesTitle, cover: known?.cover ?? null, wide: known?.wide ?? null, at: p.chapterLabel ? { label: p.chapterLabel, number: p.chapterNumber ?? null } : null };
  };

  return { avatarOf, banner, hasBanner, stateNode, face, convFace, convName, workCard, scene, cover, name, stateLine, stateOf, presenceOf, liveWork, mediaUrl, asWork, icon: glyph };
}
