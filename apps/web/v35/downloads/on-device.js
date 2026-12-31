// قسم من downloads.js: ما على الجهاز عملًا عملًا بغلافه ومساحته، وحفظ فن العمل مع تحميله، والشاشة قبل أول تحميل.
import { countText } from '../../lib/downloads/model.js';
import { artUrl, saveWorkArt } from '../../lib/downloads/art.js';
import { formatBytes } from '../../lib/downloads/units.js';
import { asButton, moreButton } from '../watch-menu.js';
import { startWord } from './words.js';
import { tagWork } from '../../lib/removed-works.js';
import { cardWork } from '../card-life.js';

export function createDownloadsOnDevice($ctx) {
  const { SECTION_LABEL, deps, el, initial, line, ltr, openWork, pressable } = $ctx;
  // live: ctx, manage, nextIn, startItem

  /** مسار الجلب الأصلي للصور التي يرفض WebView قراءتها مباشرة. */
  function localArt(work) {
    return async (src) => (await import('../covers.js')).nativeCover(src, work.coverSource ?? null);
  }

  function cinemaArt(seasons, keys) {
    const images = {};
    for (const s of seasons ?? []) {
      const episodes = (s.episodes ?? []).filter((e) => keys.has(`s${s.n}e${e.n}`));
      if (!episodes.length) continue;
      if (s.poster) images[`season-s${s.n}`] = s.poster;
      for (const e of episodes) if (e.thumb) images[`still-s${s.n}e${e.n}`] = e.thumb;
    }
    return images;
  }

  /**
   * لقطات حلقات الأنمي المحمّلة (طلب المالك 20 نوفمبر: «يحمل ما يحتاج مثل صورة الحلقة مع كل تحميل»): كالسينما،
   * فتظهر صفوف الحلقات بصورها بلا إنترنت. المصدر بترتيب صفحة الأنمي نفسها (metahub ثم AniList ثم ani.zip).
   */
  async function animeArt(work, snapshot, numbers) {
    const images = {};
    const nums = [...numbers].map(Number).filter((n) => Number.isFinite(n) && n > 0);
    if (!nums.length) return images;
    const { loadAnimeArt, loadHdStills } = await import('../../lib/anime-art.js');
    const id = String(work?.ref ?? '').replace(/^anime:/, '');
    const art = await loadAnimeArt(id).catch(() => null);
    const hd = art ? await loadHdStills(art).catch(() => ({})) : {};
    for (const n of nums) {
      const src = hd?.[String(n)]?.mid ?? snapshot?.thumbs?.[n]?.thumbnail ?? art?.episodes?.[String(n)]?.image ?? null;
      if (src) images[`still-e${n}`] = src;
    }
    return images;
  }

  /** فن العمل وصور وحداته معًا، بلا انتظار من الواجهة (الشبكة قد تأخذ ثوانٍ). */
  function saveDownloadArt(store, work, section, snapshot, items) {
    void (async () => {
      const extras = section === 'cinema' ? cinemaArt(snapshot?.seasons, new Set(items.map((i) => i.unit.key)))
        : section === 'anime' ? await animeArt(work, snapshot, new Set(items.map((i) => i.unit.number ?? 1))).catch(() => ({}))
          : {};
      await saveWorkArt(store, work, { local: localArt(work), extras });
    })().catch(() => {});
  }

  /** غلاف العمل، وتحته ما عليه منه وكم أخذ. اللمس يفتح ما فيه، و⋮ (والضغط المطوّل والزر الأيمن) كل ما يُفعل به. */
  function workCard(w) {
    let now = w;
    const menu = () => $ctx.manage(now.ref);
    const a = asButton(el('article', 'work-card dl-card'), w.work.title);
    cardWork(tagWork(a, w.ref, w.work?.ref, w.work?.id), { ref: String(w.ref ?? ''), work: { title: w.work.title, poster: w.work.cover, color: w.work.color },
      // نافذة البطاقة على الكمبيوتر: زرها يشغّل ما على الجهاز، لا سيرفرًا
      play: () => { const next = $ctx.nextIn(now.ref); return next && { icon: next.item.kind === 'manga' ? 'book' : 'play', label: startWord(next.item, next), run: () => void $ctx.startItem(next.item) }; } });
    a.dataset.world = w.section;
    const frame = el('div', 'work-card-frame'), p = el('div', 'poster'), img = el('img');
    if (w.work.color) p.style.background = `color-mix(in srgb, ${w.work.color} 40%, var(--surface-2))`;
    frame.append(p);
    img.alt = '';
    img.decoding = 'async';
    img.onload = () => img.classList.add('is-loaded');
    p.append(img);
    void artUrl($ctx.ctx.store, w.ref, 'cover').then(async (u) => {
      // تنزيل حُفظ بلا غلاف (أغلفة المانجا قبل الإصلاح): يُستكمل مرة بمحرّك المصدر ثم يُعرض من الجهاز
      if (!u && navigator.onLine !== false && w.work.cover) {
        await saveWorkArt($ctx.ctx.store, w.work, { local: localArt(w.work) });
        u = await artUrl($ctx.ctx.store, w.ref, 'cover');
      }
      const src = u ?? (navigator.onLine !== false ? w.work.cover : null);
      if (!src) return void p.append(initial(w.work.title));
      img.onerror = () => { img.remove(); p.append(initial(w.work.title)); };
      img.src = src;
    });
    const name = el('span', 'cw-name'), t = el('div', 'work-title', w.work.title), m = el('div', 'work-meta');
    t.dir = 'auto';
    name.append(t, moreButton(el, menu, `خيارات ${w.work.title}`));
    a.append(frame, name, m);
    pressable(a, { scope: 'device', ids: () => [now.ref], open: () => openWork(now.ref), menu });
    let last = '';
    return { node: a, patch(next) {
      now = next;
      const size = formatBytes(next.bytes), says = `${next.count}|${size}`;
      if (says === last) return;
      last = says;
      m.replaceChildren(line(null, countText(next.kind, next.count), next.bytes > 0 ? ltr(el, size) : null));
      a.setAttribute('aria-label', `${next.work.title} — ${countText(next.kind, next.count)} على الجهاز`);
    } };
  }

  const EMPTY = {
    queue: ['لا شيء يُحمَّل الآن', 'افتح عملًا، ثم ⋮ واختر «تحميل». تتابعه هنا حتى يكتمل.'],
    device: ['لا شيء على جهازك بعد', 'ما تحمّله يبقى هنا، ويُشاهد ويُقرأ بلا إنترنت.'],
  };
  /** تبويب فارغ: ما يفتحه الآن من أعماله هو الطريق إلى التحميل، لا أيقونة ونص. `works` من مكتبته، وبلا مكتبة يبقى الباب إليها. */
  function empty(tab, works = []) {
    const box = el('div', 'dl-empty'), copy = el('div', 'dl-empty-copy');
    copy.append(el('h2', null, EMPTY[tab][0]), el('p', null, EMPTY[tab][1]));
    const cta = el('button', 'btn btn-primary');
    cta.type = 'button';
    cta.append(el('span', null, works.length ? 'اختر من مكتبتي' : 'اكتشف عملًا تحمّله'));
    cta.onclick = () => (works.length ? deps.openLibrary : deps.openDiscover)?.();
    copy.append(cta);
    box.append(copy);
    if (!works.length) return box;
    const head = el('div', 'section-head'), grid = el('div', 'grid dl-grid dl-picks');
    head.append(el('h2', null, 'حمّل من مكتبتك'));
    for (const w of works) {
      const a = asButton(el('article', 'work-card dl-pick'), `افتح ${w.title}`);
      cardWork(tagWork(a, w.ref), { ref: String(w.ref), work: { title: w.title, poster: w.cover } });
      a.dataset.world = w.section;
      const frame = el('div', 'work-card-frame'), p = el('div', 'poster'), t = el('div', 'work-title', w.title);
      t.dir = 'auto';
      frame.append(p);
      deps.coverInto?.(p, w);
      a.append(frame, t, el('div', 'work-meta', SECTION_LABEL[w.section] ?? ''));
      a.onclick = () => deps.openOnline?.(w);
      grid.append(a);
    }
    box.append(head, grid);
    return box;
  }

  return { empty, saveDownloadArt, workCard };
}
