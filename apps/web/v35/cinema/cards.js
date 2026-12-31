// Extracted from cinema.js (createCinema) by tools/agent/module-split.mjs factory.
// Closure inputs: stable = destructured once; live = read through ctx getters so reassignments stay visible.
import { glyph } from '../icons.js';
import { catalog, displayTitle } from '../../lib/cinema-meta.js';
import { openWatchMenu, watchMenuItems } from '../watch-menu.js';
import { cardWork } from '../card-life.js';

export function createCinemaCards(ctx) {
  const { GENRES, chartLines, continuing, currentUser, deps, el, genreCovers, image, inList, me, opener, posterCard, refOf, renderLibrary, text, toast, toggleList, userKey, watchAll, writeJson } = ctx;
  // live: readJson, button, genreAr, state, sync

  /** حذف عمل من «آخر المشاهدات»: من الجهاز والحساب، ومن كل بطاقة ظاهرة له. */
  function removeWatch(w) {
    const all = watchAll();
    delete all[w.id];
    writeJson(userKey('watch', currentUser()), all);
    if (me()) ctx.sync?.enqueue('view.remove', { seriesRef: refOf(w.id) });
    for (const node of deps.root?.querySelectorAll?.('.cn-wide') ?? []) {
      if (node.dataset.ref !== refOf(w.id)) continue;
      const strip = node.closest('.cn-rail');
      node.remove();
      // كان آخر بطاقة في الشريط: لا شريط فارغًا بعنوانه
      if (strip && !strip.querySelector('.cn-wide')) strip.remove();
    }
    if (ctx.state.libraryTab === 'continue' && !continuing().length) renderLibrary();
    toast('حُذف من آخر المشاهدات');
  }

  /** ورقة ⋮ لبطاقة «آخر المشاهدات»: نفس زرّي صفحة العمل (قائمتي، المفضلة) والحذف. */
  function openContinueMenu(w) {
    const title = displayTitle(w);
    openWatchMenu({
      openSheet: deps.openSheet,
      closeSheet: deps.closeSheet,
      el,
      title,
      tone: 'cinema',
      items: watchMenuItems({ favorite: inList('fav', w.id), list: { on: inList('later', w.id), name: 'قائمتي' } }),
      actions: {
        favorite: () => toast(toggleList('fav', w) ? `أُضيف إلى المفضلة: ${title}` : 'أُزيل من المفضلة'),
        list: () => toast(toggleList('later', w) ? `أُضيف إلى قائمتي: ${title}` : 'أُزيل من قائمتي'),
        remove: () => removeWatch(w),
      },
    });
  }

  function rail(title, items, card = posterCard, { more, sub, shelf = 'cover' } = {}) {
    const s = el('section', 'cn-rail');
    s.dataset.reveal = '';
    const head = el('header', 'cn-rail-head');
    const h = el('h2', null, title);
    head.append(h);
    if (sub) head.append(el('span', 'cn-rail-sub', sub));
    if (more) head.append(ctx.button('cn-rail-more', `الكل${glyph('chevron', { size: 14 })}`, more));
    const strip = el('div', 'cn-strip');
    // صف البطاقات (card-life.css). بلا «الكل»: صفوفه المكتملة كلها. shelf: null لصفحة العمل، ولها شبكتها
    if (shelf) { strip.dataset.shelf = shelf; if (!more) strip.dataset.shelfAll = ''; }
    strip.append(...items.map((m) => card(m)));
    s.append(head, strip);
    return s;
  }

  /** قائمة IMDb: أعمدة من ثلاثة، بالرقم والملصق الصغير والتقييم. */
  function chart(title, items, { more, from = 0 } = {}) {
    const s = el('section', 'cn-rail cn-chart');
    s.dataset.reveal = '';
    const head = el('header', 'cn-rail-head');
    head.append(el('h2', null, title), el('span', 'cn-rail-sub', 'IMDb'));
    if (more) head.append(ctx.button('cn-rail-more', `الكل${glyph('chevron', { size: 14 })}`, more));
    const grid = el('ol', 'cn-chart-grid');
    const lines = chartLines(items, ctx.genreAr);
    items.slice(0, 12 + from).forEach((m, i) => {
      if (i < from) return; // المركز الأول مشهد فوق القائمة (home-stage.js)
      const li = el('li');
      const row = el('button', 'cn-chart-row');
      row.type = 'button';
      cardWork(row, { ref: refOf(m.id), work: m });
      const art = el('span', 'cn-chart-art');
      art.append(image(m.poster));
      const copy = el('span', 'cn-chart-copy');
      const facts = el('span', null, lines[i].replace(/^★ /, ''));
      if (lines[i].startsWith('★')) facts.prepend(el('i', 'hs-star', '★ '));
      copy.append(text('b', null, displayTitle(m)), facts);
      row.append(el('span', 'cn-chart-rank', String(i + 1)), art, copy);
      li.append(opener(row, m));
      grid.append(li);
    });
    s.append(head, grid);
    return s;
  }

  // صور الأنواع التي لم تجد عملًا في الرئيسية: تُجلب من قائمة النوع، وتُحفظ أسبوعًا. كانت تُطلب من جديد مع كل فتح للتطبيق
  // (قائمة كاملة لكل بلاطة، حتى 14 طلبًا) ولو لم تُفتح السينما، لأن الأقسام تُجهَّز وهي مخفية
  const GENRE_ART_KEY = 'vantara.cinema.genreArt.v1', GENRE_ART_MS = 7 * 86_400_000;
  const genreArt = new Map(Object.entries(ctx.readJson(GENRE_ART_KEY, {})).filter(([, m]) => m?.background && Date.now() - m.at < GENRE_ART_MS));
  const keepGenreArt = (g, m) => {
    const kept = { background: m.background, at: Date.now() };
    genreArt.set(g, kept);
    writeJson(GENRE_ART_KEY, { ...ctx.readJson(GENRE_ART_KEY, {}), [g]: kept });
  };

  /** «حسب النوع»: بلاطات بصورة عمل مشهور من النوع، تدرّج داكن، والاسم العربي وحده. */
  function genreGrid(onPick, lists = [], type = 'movie', title = 'حسب النوع', { limit = Infinity, more } = {}) {
    const s = el('section', 'cn-rail');
    s.dataset.reveal = '';
    const head = el('header', 'cn-rail-head');
    head.append(el('h2', null, title));
    if (more) head.append(ctx.button('cn-rail-more', `الكل${glyph('chevron', { size: 14 })}`, more));
    const grid = el('div', 'cn-genres');
    const covers = genreCovers(GENRES, lists);
    for (const g of GENRES.slice(0, limit)) {
      const b = ctx.button('cn-genre', '', () => onPick(g));
      const art = el('span', 'cn-genre-art');
      const put = (m) => m?.background && art.replaceChildren(image(m.background));
      b.append(art, el('b', null, ctx.genreAr(g)));
      const known = covers.get(g) ?? genreArt.get(g);
      if (known) put(known);
      else {
        // سلسلة واحدة لكل نوع: الطلبات لا تتكرر مع كل رسم للرئيسية
        if (!genreArt.has(`${g}:p`)) genreArt.set(`${g}:p`, catalog(type, 'top', { genre: g }).then((list) => list.find((m) => m.background) ?? null, () => null));
        void genreArt.get(`${g}:p`).then((m) => {
          if (!m) return;
          keepGenreArt(g, m);
          put(m);
        });
      }
      grid.append(b);
    }
    s.append(head, grid);
    return s;
  }

  return { chart, genreGrid, openContinueMenu, rail, removeWatch };
}
