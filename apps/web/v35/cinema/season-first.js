// نمط «الموسم أولًا» (المعرّف series): كل موسم بطاقة طولية بصورته ورقمه الكبير وتقدّمه، وتحتها موسم واحد مفتوح:
// اسمه زر قائمة المواسم، وخط فيه شرطة لكل حلقة، ثم حلقاته بأبسط صف. الصور من لقطات الحلقات نفسها.
import { glyph } from '../icons.js';
import { DUR, EASE, SHIFT, run } from '../motion-system.js';

/** فوق هذا العدد تضيق الشرطات عن أن تُقرأ: خط واحد متصل بدلها. */
const MAX_TICKS = 30;

export const seasonName = (n) => (n === 0 ? 'إضافات' : `الموسم ${n}`);
export const episodesAr = (n) => (n === 1 ? 'حلقة واحدة' : n === 2 ? 'حلقتان' : n % 100 >= 3 && n % 100 <= 10 ? `${n} حلقات` : `${n} حلقة`);

/**
 * صور الموسم بالترتيب: أول ثلاث لقطات منه، ثم خلفية العمل وملصقه. لقطة 780 تكفي بطاقة بعرض 118px بكثافة 3؛
 * الأصلية (1920×1080) فكّها لعشرة مواسم حمل بلا فرق يُرى.
 */
export function seasonArt(m, season) {
  const shots = season.episodes.map((e) => e.thumb ?? e.thumbHd).filter(Boolean).slice(0, 3);
  return [...new Set([...shots, m.background, m.poster].filter(Boolean))];
}

/** حالة كل حلقة في الخط: شوهدت، أو وصلت لنصفها، أو لم تُعرض بعد. */
export const episodeState = (e, { seen, ratio, now }) => (seen ? 'seen' : ratio > 0 ? 'half' : e.released && e.released > now ? 'soon' : '');

/** الحلقة التي يكمل منها هذا الموسم: التي وقفت فيها، وإلا أول ما لم يُشاهد مما عُرض، وإلا أول حلقة. */
export function seasonNext(season, { seen, record, now }) {
  const aired = season.episodes.filter((e) => !(e.released && e.released > now));
  const at = aired.find((e) => !seen(e.n) && (record(e.n)?.position ?? 0) > 5000) ?? aired.find((e) => !seen(e.n)) ?? aired[0];
  if (!at) return null;
  const started = aired.some((e) => seen(e.n)) || (record(at.n)?.position ?? 0) > 5000;
  return { episode: at.n, position: seen(at.n) ? 0 : record(at.n)?.position ?? 0, again: aired.every((e) => seen(e.n)), started };
}

export function createSeasonFirst(ctx) {
  const { el, epSeen, image, play, resumePoint, seasonSeen, watchAll } = ctx;
  // live: button, state

  const progressOf = (m, season) => {
    const map = watchAll()[m.id]?.episodes ?? {};
    const record = (n) => map[`${season.n}:${n}`] ?? null;
    return { record, seen: (n) => epSeen(m, season.n, n, map), now: Date.now() };
  };

  function cardFor(m, season, choose) {
    const card = ctx.button('cn-sf-season', '', () => choose(season.n), seasonName(season.n));
    card.dataset.season = String(season.n);
    const art = el('span', 'cn-sf-art');
    const [src, ...fallback] = seasonArt(m, season);
    if (src) art.append(image(src, 'cn-img', { fallback }));
    const bar = el('span', 'cn-sf-bar');
    bar.append(el('i'));
    art.append(el('b', 'cn-sf-no', season.n === 0 ? '+' : String(season.n)), bar);
    card.append(art, el('span', 'cn-sf-name', seasonName(season.n)), el('span', 'cn-sf-sub'));
    return card;
  }

  /** بطاقات المواسم تُبنى مرة وتُحدَّث مكانها: تبديل الموسم لا يعيد صورها ولا موضع تمريرها. */
  function rail(host, m, seasons, current, choose) {
    if (seasons.length < 2) return null;
    const key = `${m.id}:${seasons.map((s) => `${s.n}.${s.episodes.length}`).join()}`;
    const kept = host.querySelector(':scope > .cn-sf-rail');
    const box = kept?.dataset.key === key ? kept : el('div', 'cn-sf-rail');
    if (box !== kept) { box.dataset.key = key; box.append(...seasons.map((s) => cardFor(m, s, choose))); }
    seasons.forEach((s, i) => {
      const card = box.children[i];
      const seen = seasonSeen(m, s);
      const total = s.episodes.length;
      card.classList.toggle('active', s.n === current.n);
      if (s.n === current.n) card.setAttribute('aria-current', 'true'); else card.removeAttribute('aria-current');
      card.querySelector('.cn-sf-bar i').style.transform = `scaleX(${(seen / total).toFixed(4)})`;
      card.querySelector('.cn-sf-sub').textContent = seen >= total ? 'شاهدته' : seen ? `${seen} من ${total}` : episodesAr(total);
    });
    return box;
  }

  function ticks(m, season) {
    const p = progressOf(m, season);
    const line = el('div', 'cn-sf-ticks');
    line.setAttribute('aria-hidden', 'true');
    if (season.episodes.length > MAX_TICKS) {
      line.classList.add('cn-sf-ticks--line');
      const fill = el('i');
      fill.style.transform = `scaleX(${(seasonSeen(m, season) / season.episodes.length).toFixed(4)})`;
      line.append(fill);
      return line;
    }
    for (const e of season.episodes) {
      const r = p.record(e.n);
      line.append(el('i', episodeState(e, { seen: p.seen(e.n), ratio: r?.duration ? r.position / r.duration : 0, now: p.now })));
    }
    return line;
  }

  /** رأس الموسم المفتوح: اسمه (زر القائمة)، وما شوهد، وزر يشغّله هو حين لا يكون موسم الزر الكبير فوق. */
  function head(m, season, { seasons, pick, tools, counter }) {
    const box = el('header', 'cn-sf-head');
    const name = ctx.button('cn-season-btn cn-sf-title', `<span>${seasonName(season.n)}</span>${glyph('chevron', { size: 16 })}`, pick);
    name.disabled = seasons.length < 2;
    const p = progressOf(m, season);
    const next = seasonNext(season, p);
    const line = el('div', 'cn-sf-line');
    line.append(counter);
    if (next && resumePoint(m).season !== season.n) {
      const label = next.again ? 'أعد الموسم' : next.started ? `تابع الحلقة ${next.episode}` : `ابدأ ${season.n === 0 ? 'الإضافات' : 'الموسم'}`;
      line.append(ctx.button('cn-sf-play', `${glyph('play', { size: 13, filled: true })}<span>${label}</span>`, () => play(m, season.n, next.episode, next.position)));
    }
    box.append(name, tools, line, ticks(m, season));
    return box;
  }

  /** البطاقة المختارة تأتي إلى الوسط داخل شريطها وحده: الصفحة لا تتحرك. */
  function center(box, smooth) {
    const card = box?.querySelector('.active');
    if (!card || !box.getBoundingClientRect) return;
    const a = card.getBoundingClientRect(), b = box.getBoundingClientRect();
    const by = a.left + a.width / 2 - (b.left + b.width / 2);
    if (Math.abs(by) > 2) box.scrollBy?.({ left: by, behavior: smooth ? 'smooth' : 'auto' });
  }

  /** الحلقات تدخل من جهة الموسم المختار: الأحدث من اليسار، والأقدم من اليمين. */
  function enter(list, dir) {
    run(list, [{ opacity: 0, transform: `translate3d(${SHIFT.swap * -dir}px, 0, 0)` }, { opacity: 1, transform: 'none' }], { duration: DUR.enter, easing: EASE.enter, fill: 'backwards' });
  }

  return { center, enter, head, rail };
}
