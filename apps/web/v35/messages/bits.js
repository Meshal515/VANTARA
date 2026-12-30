/** قطع المحادثات المشتركة بين القائمة والمحادثة والأوراق: الوجوه، وبطاقة العمل، وعلامة الحضور. */
import { glyph } from '../icons.js';
import { el, nameNode, presenceState } from '../social-kit.js';
import { sectionOf } from './store.js';

/** «Frieren: Beyond Journey's End» اسمها Frieren: العنوان الفرعي الطويل يأكل السطر ثم يُقص. */
export function shortTitle(title) {
  const t = String(title ?? '');
  const head = t.split(/:\s+/)[0];
  return t.length > 22 && head.length >= 4 ? head : t;
}

/** «قبل 3 ساعات» و«قبل يومين»: كلام كامل، لا «3 س». */
export function agoWords(at, now = Date.now()) {
  const rtf = new Intl.RelativeTimeFormat('ar-u-nu-latn', { numeric: 'auto' });
  const m = Math.max(1, Math.round((now - at) / 60_000));
  if (m < 60) return rtf.format(-m, 'minute');
  if (m < 60 * 24) return rtf.format(-Math.round(m / 60), 'hour');
  return rtf.format(-Math.round(m / 1440), 'day');
}

export const button = (cls, html = '', label = '', run = null) => {
  const b = el('button', cls);
  b.type = 'button';
  if (html) b.innerHTML = html;
  if (label) { b.setAttribute('aria-label', label); b.title = label; }
  if (run) b.onclick = run;
  return b;
};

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
    box.classList.add('is-pair');
    for (const id of people) box.append(ctx.avatarNode(kit.personOf(id), Math.round(size * 0.66)));
    return box;
  }
  const convName = (c) => (c.kind === 'direct' ? kit.nameOf(c.with) : c.name || 'مجموعة');

  /** المشهد العريض: ما يحمله العمل، ثم ما حسمته صور التطبيق، ثم غلافه مقصوصًا من أعلاه. */
  function scene(work) {
    const box = el('span', 'mt-scene');
    const wide = work.wide ?? ctx.wideArt?.(work) ?? null;
    const cover = () => {
      box.classList.add('is-cover');
      if (work.cover) { const img = new Image(); img.alt = ''; img.src = work.cover; box.replaceChildren(img); } else void ctx.mountImage(box, asWork(work));
    };
    if (!wide) { cover(); return box; }
    const img = new Image();
    img.alt = '';
    img.onerror = cover;
    img.src = wide;
    box.append(img);
    return box;
  }
  const asWork = (work) => ctx.workFromRef(work.ref ?? 'ext:عمل', work.title, work.cover);
  function cover(work, cls) {
    const box = el('span', cls);
    void ctx.mountImage(box, asWork(work));
    return box;
  }

  /**
   * بطاقة العمل: مشهد عريض، والغلاف يطل من زاويته، والعلامة على حافته. الضغط عليها يفتح العمل حيث وقف صاحبه،
   * واسم العمل يفتح بطاقته.
   */
  function workCard(work) {
    const section = sectionOf(work.ref);
    const card = el('div', `mt-work mt-work--${section}`);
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

  return { stateNode, face, convFace, convName, workCard, scene, cover, name, stateLine, stateOf, presenceOf, liveWork, mediaUrl, asWork, icon: glyph };
}
