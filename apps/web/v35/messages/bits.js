/** قطع المحادثات المشتركة بين القائمة والمحادثة والأوراق: الوجوه، وبطاقة العمل، وعلامة الحضور. */
import { tagWork } from '../../lib/removed-works.js';
import { artMark, glyph } from '../icons.js';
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
export const ACTION_ICON = Object.freeze({
  person: glyph('send'), group: glyph('announce'), room: glyph('room'), chat: glyph('users'), message: glyph('message'),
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
  box.innerHTML = artMark(sectionOf(ref) === 'manga' ? 'manga' : 'play', { size: '100%' });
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
    // ورقته تمتلئ من أول إطار: ما يُقال عنه يُجهَّز والبطاقة على الشاشة، ويُسأل المصدر من لحظة نزول الإصبع
    if (ctx.previewFacts) { whenNear(card, () => ctx.previewFacts.warm(asWork(work))); foot.addEventListener('pointerdown', () => ctx.previewFacts.touch(asWork(work)), { passive: true }); }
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

  return { whenNear, avatarOf, banner, hasBanner, stateNode, face, convFace, convName, workCard, scene, cover, name, stateLine, stateOf, presenceOf, liveWork, mediaUrl, asWork, icon: glyph };
}
