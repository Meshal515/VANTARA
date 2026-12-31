/**
 * الملف الشخصي — لك ولأصدقائك: صفحة شخص لا لوحة أرقام.
 *
 * بانره مشهد الصفحة ووجهه يطل منه (وبلا بانر لون صورته، يتحرك معها إن كانت متحركة). ثم ما يفعله زائره: يراسله،
 * يرشّح له، يفتح معه غرفة. ثم ما يتابعه الآن، وأرقامه، وأفضل خمسة، وأعماله من الأقسام الثلاثة بأسماء أقسامها.
 *
 * الأرقام من الخادم (`/v1/stats`) وتعريفاتها منفصلة عمدًا: الأعمال المتابعة ما في مكتبته الآن، والفصل الفريد يُحسب
 * أول مرة يُقرأ كاملًا، والقراءات كل قراءة كاملة. «مقروء» = خُمس الفصل ووقت فعلي، والخادم يتحقق.
 */

import { weaveSeen, whenStill } from './arrival.js';
import { sectionOfRef } from './anime-account.js';
import { createShelves } from './profile/shelves.js';
import { createSeals } from './profile/seal.js';
import { glyph, iconButton } from './icons.js';
import { countLabel } from './plural.js';
import { createSilk, followImage, silkPaletteForSrc } from '../lib/silk.js';
import { DEFAULT_SILK, hexToRgb01 } from '../lib/silk-palette.js';
import { withIdentity } from '../lib/identity.js';
import { displayTitle, refForTitle } from './work-ref.js';
import { applyProfileTheme } from './profile-theme.js';
import { profileTopSlots } from './profile-top.js';
import { observeProfileContrast } from './profile-contrast.js';
import { tagWork } from '../lib/removed-works.js';
import { cardWork } from './card-life.js';
import { shortTitle } from './messages/bits.js';

const el = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
};
const KIND_WORD = { manga: 'مانجا', anime: 'أنمي', cinema: 'سينما' };
const fmt = (n) => (Number(n) || 0).toLocaleString('en-US');

/** للبطاقة: «12س» أو «40د». */
function shortDuration(ms) {
  const minutes = Math.round((ms ?? 0) / 60_000);
  if (minutes < 60) return `${minutes}د`;
  return `${Math.floor(minutes / 60)}س`;
}

function duration(ms) {
  const minutes = Math.round((ms ?? 0) / 60_000);
  if (minutes < 1) return 'أقل من دقيقة';
  if (minutes < 60) return `${minutes} دقيقة`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? `${hours} س ${rest} د` : `${hours} ساعة`;
}

/** صورة تُقرأ بكسلاتها بلا أن تختفي: أصلنا وخادم الوسائط يرسلان CORS، وغيرهما لا يُضمن. */
function readable(src) {
  try {
    const u = new URL(src, location.href);
    return u.origin === location.origin || u.pathname.startsWith('/v1/media/');
  } catch {
    return false;
  }
}

/**
 * @param {{
 *   sync: any,
 *   host: HTMLElement,
 *   presence: () => Promise<any[]>,
 *   avatarNode: (person: object, size: number) => HTMLElement,
 *   mountImage: (c: HTMLElement, work: object) => Promise<unknown>,
 *   workFromRef: (ref: string, title?: string, cover?: string) => object,
 *   openWork: (work: object) => void,
 *   openSheet: (build: (body: HTMLElement) => void) => void,
 *   back: () => void,
 *   edit: () => void,
 *   libraryWorks: (filter: string) => object[],
 * }} ctx
 */
export function createProfile(ctx) {
  const { sync, host } = ctx;
  const contrast = observeProfileContrast(host, {});
  const me = () => sync.user?.userId;
  let silk = null;
  let stopFollow = null;
  let token = 0;
  let shelfTimer = null;
  let shownShelves = '';
  let shelfTab = 'recent';
  const shelfSig = (userId) =>
    JSON.stringify([
      sync.rows('library', (r) => r.user_id === userId && !r.removed).map((r) => r.series_ref).sort(),
      sync.rows('collections', (r) => r.user_id === userId && r.member).map((r) => `${r.kind}/${r.series_ref}`).sort(),
      sync.rows('completions', (r) => r.user_id === userId && r.member).map((r) => r.series_ref).sort(),
      sync
        .rows('work_views', (r) => r.user_id === userId && !r.removed)
        .sort((a, b) => b.viewed_at - a.viewed_at)
        .slice(0, 8)
        .map((r) => `${r.series_ref}/${r.chapter_number}`),
    ]);

  let shown = null;
  let shownSig = '';
  const signature = (userId) => {
    const p = profileOf(userId);
    return JSON.stringify([p?.display_name, p?.bio, p?.avatar_key, p?.banner_key, p?.background_color, p?.background_gradient, p?.background_angle, p?.card_color]);
  };
  /** ما حفظته للتوّ ولم تُرجعه المزامنة بعد: الملف يُظهره فورًا بدل القديم. */
  let local = null;
  const COLUMN = { displayName: 'display_name', bio: 'bio', avatarKey: 'avatar_key', bannerKey: 'banner_key', backgroundColor: 'background_color', backgroundGradient: 'background_gradient', backgroundAngle: 'background_angle', cardColor: 'card_color' };
  const themeOf = (p) => ({ backgroundColor: p?.background_color, backgroundGradient: p?.background_gradient, backgroundAngle: p?.background_angle, cardColor: p?.card_color });
  const serverProfileOf = (userId) => sync.rows('profiles', (p) => p.user_id === userId)[0] ?? null;
  const usernameOf = (userId) => sync.rows('accounts', (a) => a.user_id === userId)[0]?.username ?? '';
  const profileOf = (userId) => {
    const row = serverProfileOf(userId);
    if (!local || userId !== me()) return row;
    // المحلي فوق الأصل ثم الهوية الأساسية من جديد: حذف صورتك يُرجع صورتك الأساسية
    const merged = { ...(row ?? { user_id: userId }) };
    if (merged.default_avatar) merged.avatar_key = null;
    delete merged.default_avatar;
    for (const [key, value] of Object.entries(local)) merged[COLUMN[key]] = value;
    return withIdentity(merged);
  };
  const workOf = (ref, title, cover = null) => {
    // مرجع الأنمي (`anime:<id>`) لا يُطابَق بالعنوان: «Steins;Gate» الأنمي ليس المانجا بنفس الاسم
    const anime = typeof ref === 'string' && ref.startsWith('anime:');
    const row =
      sync.rows('works', (w) => w.series_ref === ref)[0] ??
      (title && !anime ? sync.rows('works', (w) => String(w.title).toLowerCase() === String(title).toLowerCase())[0] : null);
    return ctx.workFromRef(row?.series_ref ?? ref, row?.title ?? title, row?.cover_url ?? cover);
  };
  const titleOf = (w) => (w ? displayTitle(w.id, w.title?.english, typeof w.title === 'string' ? w.title : null) : '');

  function presenceLine(p) {
    if (!p) return { text: 'غير متصل', tone: 'off' };
    // «يقرأ الآن» تقولها بطاقة القراءة تحت، بعنوانها وفصلها
    if (p.status === 'READING') return { text: 'متصل الآن', tone: 'on' };
    if (p.status === 'ONLINE') return { text: 'متصل الآن', tone: 'on' };
    if (p.status === 'IDLE') return { text: 'خامل', tone: 'idle' };
    if (!p.lastSeenAt) return { text: 'غير متصل', tone: 'off' };
    const m = Math.floor((Date.now() - p.lastSeenAt) / 60_000);
    if (m < 60) return { text: `آخر ظهور قبل ${Math.max(1, m)} دقيقة`, tone: 'off' };
    const h = Math.floor(m / 60);
    if (h < 24) return { text: `آخر ظهور قبل ${h} ساعة`, tone: 'off' };
    return { text: `آخر ظهور قبل ${countLabel(Math.floor(h / 24), 'day')}`, tone: 'off' };
  }

  /**
   * الأرقام كاملة: كل قسم وحده، ثم VANTARA كله (الوقت: اليوم، الأسبوع، الشهر،
   * السنة، منذ البداية). البطاقة نفسها تعرض قسمك الحالي فقط.
   */
  function openStatsSheet(stats, name, own) {
    ctx.openSheet((body) => {
      body.classList.add('pf-stats-sheet');
      body.append(el('h3', null, own ? 'أرقامك' : `أرقام ${name}`));
      const block = (title, rows, note) => {
        const box = el('section', 'pf-sblock');
        box.append(el('h4', null, title));
        const list = el('div', 'pf-srows');
        for (const [label, value, hint] of rows) {
          const r = el('div', 'pf-srow');
          const t = el('span', 'pf-srow-label', label);
          if (hint) t.append(el('small', null, hint));
          r.append(t, el('b', null, value));
          list.append(r);
        }
        box.append(list);
        if (note) box.append(el('p', 'pf-snote', note));
        body.append(box);
      };
      const t = stats.time ?? {};
      block('VANTARA MANGA', [
        ['الأعمال المتابعة', fmt(stats.followedWorks)],
        ['الفصول الفريدة', fmt(stats.uniqueChapters), 'كل فصل مرة، أول ما يُقرأ'],
        ['إجمالي القراءات', fmt(stats.totalReads), stats.rereads ? `منها ${fmt(stats.rereads)} إعادة` : null],
        ['وقت القراءة', duration(t.manga?.totalMs ?? stats.usage?.totalMs)],
      ]);
      block('VANTARA ANIME', [
        ['أنمي يتابعه', fmt(stats.anime?.followed)],
        ['حلقات شاهدها', fmt(stats.anime?.watchedEpisodes), stats.anime?.watchedAnime ? `من ${fmt(stats.anime.watchedAnime)} أنمي` : null],
        ['وقت المشاهدة', duration(t.anime?.totalMs)],
      ]);
      block('VANTARA CINEMA', [['الأفلام والمسلسلات', 'قريبًا']]);
      const all = t.all ?? { todayMs: stats.usage?.todayMs, weekMs: stats.usage?.weekMs, totalMs: stats.usage?.totalMs };
      block(
        'VANTARA',
        [
          ['اليوم', duration(all.todayMs)],
          ['هذا الأسبوع', duration(all.weekMs)],
          ['هذا الشهر', duration(all.monthMs)],
          ['هذه السنة', duration(all.yearMs)],
          ['منذ البداية', duration(all.totalMs)],
        ],
        'الوقت الفعلي فقط: صفحة مفتوحة بلا تفاعل، أو حلقة متوقفة، لا تُحسب.',
      );
    });
  }

  function section(title, content, { meta } = {}) {
    const s = el('section', 'pf-section');
    const h = el('div', 'section-head');
    h.append(el('h2', null, title));
    if (meta) h.append(el('span', 'pf-meta', meta));
    s.append(h, content);
    return s;
  }

  // ───────────────────────── الرأس ─────────────────────────

  function avatar(profile, name) {
    const face = el('div', 'pf-face');
    const src = profile?.avatar_key;
    if (src) {
      const img = el('img', 'pf-face-img');
      img.alt = '';
      img.decoding = 'async';
      if (readable(src)) img.crossOrigin = 'anonymous';
      img.onerror = () => img.replaceWith(el('span', 'pf-face-img pf-initial', [...name][0] ?? '؟'));
      img.src = src;
      face.append(img);
    } else {
      face.append(el('span', 'pf-face-img pf-initial', [...name][0] ?? '؟'));
    }
    return face;
  }

  async function paintBanner(banner, profile, faceImg) {
    stopFollow?.();
    stopFollow = null;
    silk?.destroy();
    silk = null;
    banner.replaceChildren();
    const avatarSrc = profile?.avatar_key;
    if (profile?.banner_key) {
      const img = el('img', 'pf-banner-img');
      img.alt = '';
      img.src = profile.banner_key;
      img.onerror = () => img.remove();
      banner.append(img);
    } else {
      // لون صورته تحت الحرير: ما دام الحرير لم يُرسم (أو لا يُرسم) لا يبقى فراغ
      if (avatarSrc) { const soft = el('img', 'pf-banner-soft'); soft.alt = ''; soft.src = avatarSrc; banner.append(soft); }
      const canvas = el('canvas', 'pf-silk');
      banner.append(canvas);
      silk = createSilk(canvas, DEFAULT_SILK.map(hexToRgb01));
    }
    const palette = avatarSrc ? await silkPaletteForSrc(avatarSrc) : null;
    if (palette) silk?.setPalette(palette);
    // صورة متحركة: الحرير يتبعها إطارًا بإطار
    if (faceImg?.crossOrigin && faceImg.isConnected) {
      stopFollow = followImage(faceImg, (p) => silk?.setPalette(p));
    }
  }

  /** ما يتابعه الآن: بطاقة العمل نفسها التي في محادثته. */
  function nowCard(p, own) {
    const work = workOf(p.seriesRef ?? refForTitle(p.seriesTitle) ?? 'ext:عمل', p.seriesTitle);
    const watching = p.screen === 'ANIME' || /^(anime|cinema):/.test(String(p.seriesRef ?? ''));
    const box = tagWork(el('section', 'pf-now'), work?.id, p.seriesRef);
    const head = el('h2', 'pf-now-label', `${watching ? (own ? 'تشاهد' : 'يشاهد') : own ? 'تقرأ' : 'يقرأ'} الآن`);
    if (own) head.append(seals.mark('now'));
    box.append(head,
      ctx.workCard({ ref: p.seriesRef ?? work.id, title: titleOf(work) || p.seriesTitle, cover: work.coverImage?.large ?? null, at: p.chapterLabel ? { label: p.chapterLabel, number: p.chapterNumber ?? null } : null }));
    return box;
  }

  function statCell(value, label) {
    const d = el('span', 'pf-stat');
    d.append(el('strong', null, value), el('span', null, label));
    return d;
  }
  /** البطاقة تتبع قسمك: المانجا فصول، والأنمي حلقات. الضغط يعرض كل شيء معًا. */
  function statsCard(numbers, own) {
    const card = el('button', 'pf-stats');
    card.type = 'button';
    card.setAttribute('aria-label', 'كل الأرقام');
    const v = (x) => (numbers ? fmt(x) : '—');
    if (ctx.section?.() === 'anime') {
      card.append(
        statCell(v(numbers?.anime?.followed), 'أنمي متابَع'),
        statCell(v(numbers?.anime?.watchedEpisodes), 'حلقات'),
        statCell(numbers ? shortDuration(numbers.time?.anime?.totalMs) : '—', 'مشاهدة'),
      );
    } else if (ctx.section?.() === 'cinema') {
      card.append(
        statCell(v(numbers?.cinema?.followed), own ? 'في قائمتك' : 'في قائمته'),
        statCell(numbers ? shortDuration(numbers.time?.cinema?.totalMs) : '—', 'مشاهدة'),
      );
    } else {
      card.append(
        statCell(v(numbers?.followedWorks), 'أعمال متابَعة'),
        statCell(v(numbers?.uniqueChapters), 'فصول فريدة'),
        statCell(v(numbers?.totalReads), 'قراءات'),
      );
    }
    card.classList.toggle('pf-stats--loading', !numbers);
    return card;
  }

  // ───────────────────────── أفضل 5 ─────────────────────────

  function poster(work, cls) {
    const c = el('span', `poster ${cls}`);
    void ctx.mountImage(c, work);
    return c;
  }
  function topFive(slots, name, own) {
    const wrap = el('div', 'pf-top5');
    wrap.dataset.arranging = 'false';
    if (own) {
      const arrange = el('button', 'pf-arrange', 'ترتيب أفضل 5');
      arrange.type = 'button';
      arrange.setAttribute('aria-pressed', 'false');
      arrange.onclick = () => {
        const active = wrap.dataset.arranging !== 'true';
        wrap.dataset.arranging = String(active);
        arrange.setAttribute('aria-pressed', String(active));
        arrange.textContent = active ? 'تم الترتيب' : 'ترتيب أفضل 5';
      };
      wrap.append(arrange);
    }
    const grid = el('div', 'pf-rest');
    slots.forEach((work, i) => {
      const cell = el('div', `pf-slot${i === 0 ? ' pf-first-slot' : ''}${work ? '' : ' pf-slot--empty'}`);
      const open = el('button', i === 0 ? 'pf-first' : 'pf-slot-open');
      open.type = 'button';
      const frame = el('span', i === 0 ? 'pf-first-frame' : 'pf-card-frame');
      if (work) frame.append(poster(work, ''));
      else frame.append(el('span', 'pf-slot-plus', '+'));
      frame.append(el('span', `pf-rank${i === 0 ? ' pf-rank--gold' : ''}`, String(i + 1)));
      if (i === 0) {
        const copy = el('span', 'pf-first-copy');
        copy.append(el('bdi', 'pf-first-title', work ? shortTitle(titleOf(work)) : own ? 'اختر عملك الأول' : 'المركز الأول فارغ'));
        copy.append(el('span', 'pf-first-meta', work ? own ? 'الأول عندك' : `الأول عند ${name}` : own ? 'اضغط لاختيار عمل' : 'لم يُحدّد بعد'));
        open.append(frame, copy);
      } else {
        open.append(frame, el('bdi', `pf-card-title${work ? '' : ' pf-slot-hint'}`, work ? shortTitle(titleOf(work)) : own ? 'اختر عملًا' : 'فارغة'));
      }
      if (work) open.onclick = () => wrap.dataset.arranging === 'true' ? ctx.chooseTop?.(i + 1) : ctx.openWork(work);
      else if (own) open.onclick = () => ctx.chooseTop?.(i + 1);
      else open.disabled = true;
      open.setAttribute('aria-label', work ? `${i + 1} · ${titleOf(work)}` : own ? `اختر عملًا للمركز ${i + 1}` : `المركز ${i + 1} فارغ`);
      cell.append(open);
      if (work && own) {
        const remove = el('button', 'pf-slot-remove', 'إزالة');
        remove.type = 'button';
        remove.setAttribute('aria-label', `أزل ${titleOf(work)} من أفضل 5`);
        remove.onclick = () => { ctx.removeFromTop(String(work.id)); void show(me()); };
        cell.append(remove);
      }
      (i === 0 ? wrap : grid).append(cell);
    });
    wrap.append(grid);
    return wrap;
  }
  function topSkeleton() {
    const wrap = el('div', 'pf-top5 pf-top5--loading');
    const lead = el('div', 'pf-first');
    lead.append(el('span', 'pf-first-frame pf-skel'));
    const grid = el('div', 'pf-rest');
    grid.append(...Array.from({ length: 4 }, () => el('span', 'pf-card-frame pf-skel')));
    wrap.append(lead, grid);
    return wrap;
  }

  // ───────────────────────── الرفوف ─────────────────────────

  /**
   * رفٌّ من مكتبة صاحب الملف: «reading» مكتبته، والبقية قوائمه. الأحدث مشاهدةً
   * أولًا، ومع كل عمل آخر فصل فتحه.
   */
  function shelfOf(userId, kind, media = 'all') {
    const keep = (ref) => media === 'all' || sectionOfRef(ref) === media;
    const refs =
      kind === 'reading'
        ? sync.rows('library', (r) => r.user_id === userId && !r.removed).map((r) => r.series_ref)
        : kind === 'completed'
          ? sync.rows('completions', (r) => r.user_id === userId && r.member).map((r) => r.series_ref)
          : sync.rows('collections', (r) => r.user_id === userId && r.kind === kind && r.member).map((r) => r.series_ref);
    const viewAt = (ref) => sync.rows('work_views', (v) => v.user_id === userId && v.series_ref === ref)[0];
    return [...new Set(refs)]
      .filter(keep)
      .map((ref) => ({ ref, view: viewAt(ref) }))
      .sort((a, b) => (b.view?.viewed_at ?? 0) - (a.view?.viewed_at ?? 0))
      .map(({ ref, view }) => ({ work: workOf(ref, view?.series_title), view }));
  }
  /** أعماله من الأقسام الثلاثة معًا، بأسمائها أقسامًا: كانت عشرة رفوف بأسماء متشابهة تحت بعضها. */
  function shelvesOf(userId, own) {
    const views = sync.rows('work_views', (r) => r.user_id === userId && !r.removed)
      .sort((x, y) => (y.viewed_at ?? 0) - (x.viewed_at ?? 0))
      .map((v) => ({ work: workOf(v.series_ref, v.series_title, v.cover_url), view: v }));
    return [
      { id: 'recent', label: own ? 'آخر مشاهداتك' : 'آخر مشاهداته', items: views },
      { id: 'list', label: own ? 'مكتبتك' : 'مكتبته', items: shelfOf(userId, 'reading') },
      { id: 'favorite', label: 'المفضلة', items: shelfOf(userId, 'favorite') },
      { id: 'later', label: 'لاحقًا', items: shelfOf(userId, 'read_later') },
      { id: 'done', label: own ? 'أكملتها' : 'أكملها', items: shelfOf(userId, 'completed') },
    ].filter(({ items }) => items.length);
  }
  /** بطاقة عمل. `was` بطاقته الباقية: يتغيّر كلامها وحده وغلافها كما هو. */
  function workCard({ work, view }, was = null) {
    const kind = sectionOfRef(String(work.id)), b = was ?? tagWork(el('button', `pf-card pf-card--${kind}`), work.id);
    if (!was) {
      b.type = 'button';
      const f = el('span', 'pf-card-frame');
      f.append(poster(work, ''));
      b.append(f, el('bdi', 'pf-card-title'), el('span', 'pf-card-meta'));
      cardWork(b, { ref: String(work.id), work });
    }
    const place = view?.chapter_label || (view?.chapter_number != null ? `${kind === 'manga' ? 'الفصل' : 'الحلقة'} ${view.chapter_number}` : null);
    // بالصنف لا بالترتيب: رمز «شوهد» يُضاف إلى البطاقة، فكان الاسم يُكتب مكان الغلاف ويمسحه في كل عمل شاهده (المالك، 31 ديسمبر 2026)
    const title = b.querySelector('.pf-card-title'), meta = b.querySelector('.pf-card-meta'), say = (n, text) => { if (n.textContent !== text) n.textContent = text; };
    say(title, shortTitle(titleOf(work)));
    say(meta, place ?? KIND_WORD[kind]);
    b.onclick = () => ctx.openWork(work);
    return b;
  }
  const emptyWorks = (own) => {
    const box = el('section', 'pf-section pf-works'), empty = el('div', 'pf-empty');
    empty.append(el('span', null, own ? 'ما تبدأه وتضيفه يظهر هنا لأصدقائك، وأنت تختار ما يرونه من الإعدادات.' : 'لا أعمال هنا بعد، أو أن صاحب الملف لا يشاركها.'));
    box.append(empty);
    return box;
  };
  /** أعمال الملف المفتوح: تُبنى مرة، ثم يدخلها ما تغيّر وحده. */
  function paintWorks() {
    const { userId, own } = page, list = shelvesOf(userId, own);
    if (list.length && !page.shelves) {
      page.shelves = createShelves({
        el, fmt, warm: ctx.warm, card: workCard, keyOf: ({ work }) => String(work.id),
        seal: (id) => (own ? seals.mark(id) : null),
        more: (id, count, open) => { const b = el('button', 'pf-log-more', `عرض ${countLabel(count, 'work')}`); b.type = 'button'; b.onclick = () => (own && id === 'recent' ? ctx.openHistory() : open()); return b; },
        onShown: (id) => { shelfTab = id; seals.close(); contrast.update(themeOf(profileOf(userId))); },
      });
    } else if (!list.length) { page.shelves?.destroy(); page.shelves = null; }
    const node = page.shelves?.node ?? emptyWorks(own);
    if (page.works !== node) { if (page.works) page.works.replaceWith(node); else page.body.append(node); page.works = node; }
    page.shelves?.set(list, shelfTab);
  }

  // القفل والعين: لصاحب الملف وحده (profile/seal.js)
  const seals = createSeals({
    el, host,
    read: () => ({ settings: ctx.settings?.() ?? {}, local: Boolean(sync.localMode), sealed: sync.supports?.('private-sections') ?? false }),
    openSettings: () => ctx.openPrivacy?.(),
    write: async (fields, id) => {
      try {
        // سجل المشاهدات يُسحب من أجهزة الأصدقاء: خادم لا يسحبه لا يُقال عنه إنه أخفاه (كما في الإعدادات)
        if (id === 'recent' && !(await sync.privacyCapability()).recentViewsRevocable) throw new Error('privacy_not_ready');
        ctx.setSettings(fields);
        return true;
      } catch {
        ctx.toast?.('حماية السجل تنتظر تحديث الخادم. حاول بعد قليل');
        return false;
      }
    },
  });

  // ───────────────────────── الصفحة ─────────────────────────

  /** الملف المعروض: عقده التي يصلها جديد. الملف نفسه لا يُبنى مرتين: رجوعك إليه أو وصول جديده لا يمسح صورة. */
  let page = null;
  async function show(userId) {
    const my = ++token;
    const same = page?.userId === userId && shownSig === signature(userId) && page.body.isConnected;
    shown = userId;
    shownSig = signature(userId);
    shownShelves = shelfSig(userId);
    if (!same) build(userId);
    else if (!silk && !profileOf(userId)?.banner_key) void paintBanner(page.banner, profileOf(userId), page.face);
    paintWorks();
    seals.refresh();
    await fill(userId, my);
  }
  function build(userId) {
    const own = userId === me();
    const profile = profileOf(userId);
    const name = profile?.display_name || usernameOf(userId) || 'صديق';
    page?.shelves?.destroy();
    seals.forget();
    host.replaceChildren();
    applyProfileTheme(host, themeOf(profile));
    contrast.update(themeOf(profile));
    host.closest('#profile')?.classList.toggle('pf-page-themed', host.classList.contains('pf-themed'));

    const top = el('div', 'pf-top');
    top.innerHTML = iconButton('back', 'رجوع', { act: 'profileBack', cls: 'icon-btn pf-glass' });
    top.querySelector('[data-act="profileBack"]').onclick = ctx.back;

    const banner = el('div', 'pf-banner');
    const id = el('section', 'pf-id');
    const row = el('div', 'pf-idrow');
    const face = avatar(profile, name);
    const dot = el('span', 'pf-dot');
    face.append(dot);
    row.append(face);
    const acts = el('div', 'pf-acts');
    const act = (cls, icon, label, fn) => { const b = el('button', `pf-act ${cls}`); b.type = 'button'; b.innerHTML = icon; b.append(el('span', null, label)); b.onclick = fn; acts.append(b); };
    if (own) {
      act('pf-act--main pf-edit', glyph('edit', { size: 20 }), 'تعديل الملف', () => ctx.edit());
    } else if (!sync.localMode) {
      if (ctx.canMessage?.()) act('pf-act--main', ctx.icons.message, 'راسله', () => ctx.message(userId));
      act('', ctx.icons.person, 'رشّح له', () => ctx.recommendTo(userId));
      act('', ctx.icons.room, 'غرفة معًا', () => ctx.roomWith(userId));
    }
    if (own) {
      // البانر يُضاف من مكانه: زر عليه لا خطوة داخل «تعديل الملف» لا يعرفها أحد
      const has = Boolean(profile?.banner_key);
      const b = el('button', `pf-banner-edit${has ? '' : ' is-empty'}`);
      b.type = 'button';
      b.innerHTML = glyph(has ? 'camera' : 'image', { size: 20 });
      b.append(el('span', null, has ? 'غيّر البانر' : 'أضف بانرًا'));
      b.onclick = () => ctx.edit('banner');
      top.append(b);
    }
    const nameEl = el('h1', 'pf-name', name);
    nameEl.dir = 'auto';
    const sub = el('div', 'pf-sub');
    const handle = usernameOf(userId);
    if (handle) {
      const h = el('span', 'pf-handle', `@${handle}`);
      sub.append(h);
    }
    const live = el('span', 'pf-live');
    sub.append(live);
    const copy = el('div', 'pf-copy');
    copy.append(nameEl, sub);
    row.append(copy, acts);
    id.append(row);
    const about = el('div', 'pf-about');
    if (profile?.bio) {
      const bio = el('p', 'pf-bio', profile.bio);
      bio.dir = 'auto';
      about.append(bio);
    } else if (own) {
      const add = el('button', 'pf-bio-add');
      add.type = 'button';
      add.innerHTML = `${glyph('plus', { size: 16 })}<span>أضف نبذة قصيرة عنك</span>`;
      add.onclick = () => ctx.edit();
      about.append(add);
    }
    const nowHost = el('div', 'pf-now-host');
    const statsBox = el('div', 'pf-stats-box');
    statsBox.append(statsCard(null, own));
    if (own) statsBox.append(seals.mark('numbers'));
    about.append(statsBox);
    const facts = el('div', 'pf-facts');
    facts.append(about, nowHost);
    id.append(facts);
    host.append(top, banner, id);

    void paintBanner(banner, profile, face.querySelector('img'));

    // ما يُعرض فورًا من المرآة؛ الحضور والأرقام وأفضل 5 تصل بعدها
    const body = el('div', 'pf-body');
    host.append(body);
    const topBox = section('أفضل 5', topSkeleton(), { meta: own ? null : `اختيارات ${name}` });
    if (own) topBox.firstElementChild.append(seals.mark('top'));
    body.append(topBox);
    page = { userId, own, name, body, banner, face: face.querySelector('img'), live, dot, nowHost, statsBox, topBox, works: null, shelves: null, said: {} };
  }
  /** غيّر جزءًا إن تغيّر ما فيه وحده، موصولًا بما كان، وما أزاحه ينزلق. */
  function settle(key, says, change) {
    const now = JSON.stringify(says);
    if (page.said[key] === now) return;
    page.said[key] = now;
    weaveSeen(host, change);
  }

  /** ما يصل بعد الرسم: الحضور والأرقام وأفضل خمسة. */
  async function fill(userId, my) {
    const { own, name, live, dot, nowHost, statsBox, topBox } = page;
    const computeLocalStats = () => {
      try {
        const marks = sync.rows('chapter_marks', (r) => r.user_id === userId && Number(r.read) === 1);
        const reads = sync.rows('chapter_reads', (r) => r.user_id === userId);
        const isAnimeRef = (r) => String(r.series_ref ?? '').startsWith('anime:');
        const animeMarks = marks.filter(isAnimeRef);
        const mangaMarks = marks.filter((r) => !isAnimeRef(r));
        const mangaChapters = new Set([
          ...mangaMarks.map((r) => String(r.chapter_key)),
          ...reads.filter((r) => !isAnimeRef(r)).map((r) => String(r.chapter_key)),
        ]).size;
        const totalReads = reads.reduce((acc, r) => acc + Math.max(1, Number(r.read_count ?? 1)), 0) || mangaChapters;
        const watchedEpisodes = animeMarks.length;
        const watchedAnime = new Set(animeMarks.map((r) => String(r.series_ref))).size;
        const lists = sync.rows('collections', (r) => r.user_id === userId && Number(r.member) === 1);
        const libRows = sync.rows('library', (r) => r.user_id === userId && !r.removed);
        const allFollowed = new Set([...lists.map((r) => String(r.series_ref)), ...libRows.map((r) => String(r.series_ref))]);
        const followedAnime = [...allFollowed].filter((k) => k.startsWith('anime:')).length;
        const followedCinema = [...allFollowed].filter((k) => k.startsWith('cinema:') || k.startsWith('movie:') || k.startsWith('tv:')).length;
        const followedWorks = Math.max(0, allFollowed.size - followedAnime - followedCinema);
        const usage = sync.rows('usage_daily', (r) => r.user_id === userId);
        const secUsage = sync.rows('usage_sections', (r) => r.user_id === userId);
        const today = new Date().toISOString().slice(0, 10);
        const weekStart = new Date(Date.now() - 6 * 86_400_000).toISOString().slice(0, 10);
        const bucket = (rows) => {
          let tMs = 0, wMs = 0, aMs = 0;
          for (const u of rows) {
            const ms = Math.max(0, Number(u.active_ms ?? 0));
            aMs += ms;
            if (u.day === today) tMs += ms;
            if (u.day >= weekStart && u.day <= today) wMs += ms;
          }
          return { todayMs: tMs, weekMs: wMs, monthMs: aMs, yearMs: aMs, totalMs: aMs };
        };
        const allTime = bucket(usage);
        const mangaTime = bucket(secUsage.filter((u) => u.section === 'manga'));
        const animeTime = bucket(secUsage.filter((u) => u.section === 'anime'));
        const cinemaTime = bucket(secUsage.filter((u) => u.section === 'cinema'));
        return {
          userId,
          chapters: mangaChapters,
          uniqueChapters: mangaChapters,
          totalReads,
          rereads: reads.filter((r) => Number(r.read_count ?? 0) > 1).length,
          followedWorks,
          anime: { followed: followedAnime, watchedEpisodes, watchedAnime },
          cinema: { followed: followedCinema },
          usage: { todayMs: allTime.todayMs, weekMs: allTime.weekMs, totalMs: allTime.totalMs },
          time: { all: allTime, manga: mangaTime, anime: animeTime, cinema: cinemaTime },
          offline: true,
        };
      } catch {
        return null;
      }
    };

    const [presence, remoteNumbers, top5] = await Promise.all([
      ctx.presence().catch(() => []),
      sync.localMode ? Promise.resolve(null) : sync.stats(userId).catch(() => null),
      sync.localMode ? Promise.resolve([]) : sync.topWorks(userId).catch(() => []),
    ]);
    if (my !== token) return;
    // وصل والملف في طريقه: يُكتب حين يصل، كله معًا
    await new Promise((still) => whenStill(host.closest?.('.page'), still));
    if (my !== token) return;
    const numbers = remoteNumbers ?? (own ? computeLocalStats() : null);

    const p = (presence ?? []).find((x) => x.userId === userId) ?? (own ? { status: 'ONLINE' } : null);
    const line = presenceLine(p);
    live.textContent = line.text;
    live.className = `pf-live pf-live--${line.tone}`;
    dot.className = `pf-dot pf-dot--${String(p?.status ?? 'offline').toLowerCase()}`;
    const reading = p?.status === 'READING' && p.seriesTitle ? p : null;
    settle('now', reading && [reading.seriesRef, reading.seriesTitle, reading.chapterLabel], () => nowHost.replaceChildren(...(reading ? [nowCard(reading, own)] : [])));

    settle('stats', numbers && [ctx.section?.(), numbers], () => {
      const was = statsBox.querySelector('.pf-stats');
      // أرقام لا يشاركها صاحبها لا مكان فارغًا لها. وملفك يبقى فيه قفلها
      if (!numbers) return void (own ? was?.remove() : statsBox.remove());
      const next = statsCard(numbers, own);
      next.onclick = () => openStatsSheet(numbers, name, own);
      if (was) was.replaceWith(next); else statsBox.prepend(next);
    });

    const items = profileTopSlots(top5, (t) => ctx.workFromRef(t.seriesRef, t.title, t.coverUrl));
    // ملفك: من صفوفك أنت لا من الخادم، فالإزالة والتبديل يظهران حالًا
    const slots = own && ctx.topSlots ? ctx.topSlots() : items;
    const filled = own && ctx.topSlots ? true : slots.some(Boolean);
    settle('top', [filled, slots.map((w) => w && [w.id, titleOf(w)])], () => {
      const was = topBox.lastElementChild;
      if (filled) return void was.replaceWith(topFive(slots, name, own));
      if (!own) return void topBox.remove();
      const empty = el('div', 'pf-empty');
      empty.innerHTML = glyph('star', { size: 22 });
      empty.append(el('span', null, 'اختر أفضل خمسة أعمال عندك من قائمة ⋮ في صفحة أي عمل، وتطلع هنا لأصدقائك.'));
      was.replaceWith(empty);
    });
  }

  return {
    show,
    /** نسخة الملف التي يبدأ منها المحرّر، بما لم يُزامَن بعد. */
    editable() {
      const p = profileOf(me());
      return {
        displayName: p?.display_name || usernameOf(me()) || '',
        bio: p?.bio ?? null,
        // الصورة الأساسية ليست «صورتك»: المحرّر يعرضها ولا يحذفها
        avatarKey: p?.default_avatar ? null : (p?.avatar_key ?? null),
        defaultAvatar: p?.default_avatar ? p.avatar_key : null,
        bannerKey: p?.banner_key ?? null,
        ...themeOf(p),
      };
    },
    applyLocal(fields) {
      local = { ...(local ?? {}), ...fields };
      if (shown === me()) void show(me());
    },
    onChange(tables) {
      // رفوف ملفٍ مفتوح تتبع مكتبة صاحبه وسجلّه لحظة تتغير
      // (فقط حين تغيّرت رفوف صاحب الملف نفسه: قراءة صديقٍ آخر لا تعيد رسم ملفك)
      if (shown && !host.closest('[hidden]') && tables.some((t) => ['library', 'collections', 'completions', 'work_views'].includes(t)) && shelfSig(shown) !== shownShelves) {
        clearTimeout(shelfTimer);
        shelfTimer = setTimeout(() => { if (shown && page?.userId === shown) { shownShelves = shelfSig(shown); paintWorks(); } }, 400);
      }
      if (tables.includes('settings') && page?.own) seals.refresh();
      if (!tables.includes('profiles')) return;
      // تُمسح النسخة المحلية حين يطابقها الخادم، لا قبلها: سحبٌ سبق الإرسال لا يُرجع القديم
      if (local) {
        const row = serverProfileOf(me());
        const value = (k) => (k === 'avatarKey' && row?.default_avatar ? null : (row?.[COLUMN[k]] ?? null));
        if (row && Object.entries(local).every(([k, v]) => value(k) === (v ?? null))) local = null;
      }
      // يُعاد الرسم حين يتغيّر ما يُرى فقط: وصول ما حفظته للتوّ من الخادم لا
      // يعيد بناء الصفحة (ولا يعيد فكّ صورة متحركة من أولها)
      if (shown && !host.closest('[hidden]') && signature(shown) !== shownSig) void show(shown);
    },
    /** زر الرجوع يغلق شرح القفل أولًا. */
    closeNote: () => seals.close(),
    hide() {
      token += 1;
      seals.close();
      stopFollow?.();
      stopFollow = null;
      silk?.destroy();
      silk = null;
    },
    /** تبديل الحساب يبني قشرة جديدة: مراقبو التباين على window كانوا يبقون القديمة كلها في الذاكرة. */
    destroy() {
      this.hide();
      clearTimeout(shelfTimer);
      page?.shelves?.destroy();
      shown = page = null;
      contrast.destroy();
    },
  };
}
