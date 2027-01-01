// Extracted from anime.js (createAnime) by tools/agent/module-split.mjs factory.
// Closure inputs: stable = destructured once; live = read through $ctx getters so reassignments stay visible.
import { isNudeWork } from '../../lib/nudity-gate.js';
import { isRemovedAny, tagWork } from '../../lib/removed-works.js';
import { glyph } from '../icons.js';
import { FORMAT_AR } from '../../lib/anime-meta.js';
import { warmOnPress } from '../arrival.js';
import { cardWork } from '../card-life.js';
import { wideCards } from '../plural.js';

export function createAnimeCards($ctx) {
  const { button, el, image, isMovie, openAnime, tint } = $ctx;
  // live: discover, heroAhead, openDiscover

  // ───────────── البطاقات ─────────────

  /** سطر البطاقة الهادئ: ★ التقييم، ثم الحلقة لما يُعرض أو النوع، ثم السنة. */
  function cardMeta(m) {
    const meta = el('span', 'an-card-meta');
    if (m.score) {
      const sc = el('span', 'an-card-score');
      sc.innerHTML = `${glyph('star', { size: 11, filled: true })}<b>${m.score.toFixed(1)}</b>`;
      meta.append(sc);
    }
    // سطر قصير يتسع للبطاقة: مع التقييم شيء واحد بعده (الحلقة لما يُعرض، أو السنة)
    const airing = !isMovie(m) && m.status === 'RELEASING' && m.aired ? `${wideCards() ? 'الحلقة' : 'ح'} ${m.aired}` : null;
    const rest = (m.relation ? [m.relation] : m.score ? [airing ?? m.year] : [airing ?? FORMAT_AR[m.format], m.year]).filter(Boolean);
    for (const t of rest) {
      if (meta.childElementCount) meta.append(el('i', 'aw-sep', '·'));
      meta.append(el('span', null, String(t)));
    }
    return meta;
  }

  // عمل حذفه المالك: بطاقته لا تُرسم في أي قائمة (المحفوظ محليًا وسجل المشاهدة لا يمران من AniList)
  const removedAnime = (m) => isRemovedAny([`anime:${m?.id}`, String(m?.id ?? '')]) || isNudeWork(m, { animated: true });

  const hideIfRemoved = (c, m) => { if (removedAnime(m)) { c.hidden = true; c.style.display = 'none'; } return c; };

  function posterCard(m, { rank, rankInline, onOpen } = {}) {
    if (removedAnime(m)) return hideIfRemoved(el('button', 'an-card'), m);
    const c = tagWork(el('button', `an-card${rank ? ' an-card--ranked' : ''}`), `anime:${m.id}`);
    c.type = 'button';
    cardWork(c, { ref: `anime:${m.id}`, work: m });
    c.setAttribute('aria-label', rank ? `${rank}. ${m.title}` : m.title);
    tint(c, m.color);
    const art = el('span', 'an-poster');
    art.append(image(m.poster ?? m.posterSmall)); // أعلى دقة في البطاقة، والصفحة تفتح بالغلاف نفسه من ذاكرة المتصفح
    const t = el('span', 'an-card-title', m.title);
    t.dir = 'auto';
    if (rank) {
      // Top 10: الرقم الكبير المفرّغ يتكئ عليه البوستر من أسفله، والاسم سطرًا تحته
      const row = el('span', 'an-ranked-row');
      row.append(el('span', 'an-rank', String(rank)), art);
      c.append(row, t);
    } else {
      if (rankInline) art.append(el('span', 'an-rank-chip', String(rankInline)));
      c.append(art, t, cardMeta(m));
    }
    // الغلاف وحده ينتقل إلى غلاف صفحة العمل (نظام الانتقال نفسه في المانجا)
    c.onclick = () => (onOpen ? onOpen(m) : void openAnime(m));
    // كبطاقة السينما: التفاصيل تُطلب من نزول الإصبع، فتُبنى الصفحة بها. كانت تدخل هيكلًا وتتوقف حين تنتهي حركتها لتُملأ
    warmOnPress(c, () => void $ctx.askAhead?.(m), { touch: 60 }); // ضغطة لا بداية تمرير: طلبات AniList محدودة بالدقيقة
    warmOnPress(c, () => $ctx.heroAhead?.(m));
    return c;
  }

  // ‹2› stateful statements in between stay in anime.js
  /** الأنواع بطاقاتٍ بوجه أشهر شخصية في النوع، بلونه الخافت (لا نيون). */
  function genreRail() {
    const s = el('section', 'an-rail an-genres');
    s.dataset.reveal = '';
    const head = el('div', 'an-rail-head');
    const titles = el('div', 'an-rail-titles');
    titles.append(el('h2', null, 'التصنيفات'));
    head.append(titles, button('an-more', `<span>الكل</span>${glyph('chevron', { size: 16 })}`, () => $ctx.openDiscover({})));
    s.append(head, $ctx.discover.genreStrip());
    return s;
  }

  return { genreRail, hideIfRemoved, posterCard, removedAnime };
}
