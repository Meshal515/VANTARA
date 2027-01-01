// Extracted from cinema.js (createCinema) by tools/agent/module-split.mjs factory.
// Closure inputs: stable = destructured once; live = read through ctx getters so reassignments stay visible.
import { glyph } from '../icons.js';
import { TYPE_AR, displayTitle, resolveWork } from '../../lib/cinema-meta.js';
import { isNudeWork } from '../../lib/nudity-gate.js';
import { isRemovedAny } from '../../lib/removed-works.js';
import { cachedCover } from '../covers.js';
import { settled } from '../motion-system.js';
import { warmOnPress, whenSeen } from '../arrival.js';
import { liveMark } from '../logo-mark.js';
import { logoOfImdb } from '../../lib/together/art.js';
import { healImage } from '../../lib/image-heal.js';

export function createCinemaBits(ctx) {
  const { el, openWork, rememberType, runtimeAr } = ctx;
  // live: state, types

  // ───────────── قطع صغيرة ─────────────

  /**
   * الشاشة الكبيرة تأخذ نسخة أوضح من الصورة (Metahub: ‏small 480، ‏medium 1280، ‏large
   * الأصل حتى 4K). تنبيه: large ليست دائمًا نفس لقطة medium (Carrie وSpider-Man
   * لقطتان مختلفتان)، فلا تُعرض medium ثم تُستبدل — يتغيّر المشهد أمام العين. اللوحة
   * العريضة تطلب large مباشرة صورةً واحدة، وتنزل إلى medium إن فشلت. الملصق بمقاسه المتوسط.
   */
  const bigScreen = () => globalThis.matchMedia?.('(min-width: 700px)').matches === true;

  const sharpPoster = (src) => (src && bigScreen() ? src.replace(/(metahub\.space\/poster)\/small\//, '$1/medium/') : src);

  const sharpBackground = (src, force = false) => (src && (force || bigScreen()) ? src.replace(/(metahub\.space\/background)\/(?:small|medium)\//, '$1/large/') : src);

  function image(src, cls = 'cn-img', { eager = false, fallback = null, hero = false, sharp = false } = {}) {
    const original = src;
    src = sharpPoster(src);
    // بدائل بالترتيب (مثل لقطة الحلقة: الأصلية ← 780 ← خلفية العمل): الأولى هنا، والباقي بعدها
    const more = Array.isArray(fallback) ? fallback.slice(1).filter(Boolean) : [];
    fallback = sharpPoster(Array.isArray(fallback) ? fallback[0] ?? null : fallback);
    // الأصل الكبير للّوحات العريضة وحدها (البانر وصفحة العمل)، لا لكل بطاقة صغيرة.
    // sharp: لوحة تقصّ الصورة وتكبّرها حتى على الجوال (البانر البديل) فتحتاج الأصل دائمًا
    const sharper = hero ? sharpBackground(src, sharp) : src;
    // الأصل غير متاح: المقاس المعتاد قبل البديل
    if (sharper !== src) fallback = src;
    const first = sharper, last = more.at(-1) ?? fallback;
    const img = new Image();
    img.alt = '';
    img.className = cls;
    img.decoding = 'async';
    if (!eager) img.loading = 'lazy';
    // الخلفية الكبيرة تُفك قبل أن يبدأ تلاشيها: كان فكّها يأكل أوله فتظهر من نصف شفافيتها في إطار. ومتى فُكّت دخلت مع صفحتها: كانت تُمسك حتى
    // تنتهي حركة الصفحة، فيُرى الدخول خطوات: صفحة بفراغ أسود مكان البنر، ثم البنر (مقطع المالك، 1 يناير 2027)
    const show = () => (hero ? img.classList.add('loaded') : whenSeen(img, () => img.classList.add('loaded')));
    img.onload = () => (hero && img.decode ? void img.decode().then(show, show) : show());
    img.onerror = () => {
      // تعثّر شبكة عابر: محاولة ثانية واحدة قبل البديل (الشعار والخلفية خصوصًا)
      if (first && !img.dataset.retried && img.src === new URL(first, location.href).href) {
        img.dataset.retried = '1';
        setTimeout(() => {
          img.src = first;
        }, 1200);
        return;
      }
      // صورة الحلقة غير موجودة بعد: خلفية العمل بدل مربع فارغ
      if (fallback && img.src !== new URL(fallback, location.href).href) img.src = fallback;
      else if (more.length) img.src = more.shift();
      else {
        // غلاف عمل فُتح من صفحة مصدر خلف التحقق: المحرك الأصلي حفظه بجلسة المصدر. الرابط الأصلي هو ما يُحفظ ويُزامن، لا هذا المسار
        const local = img.dataset.local ? null : cachedCover(original);
        if (local) { img.dataset.local = '1'; img.src = local; return; }
        img.classList.add('failed');
        healImage(img, [first, last], { before: () => img.classList.remove('failed') });
      }
    };
    if (first) img.src = first;
    return settled(img);
  }

  // ‹2› stateful statements in between stay in cinema.js
  const text = (tag, cls, value, dir = 'auto') => {
    const n = el(tag, cls, value);
    n.dir = dir;
    return n;
  };

  /** شعار العنوان الرسمي إن وُجد، وإلا العنوان نصًا. */
  function titleMark(m, cls) {
    const box = el('div', `cn-mark ${cls}${displayTitle(m).length > 26 ? ' cn-mark--long' : ''}`);
    return liveMark(box, {
      ref: `cinema:${m.id}`, logo: m.logo || logoOfImdb(m.id), stay: true,
      name: () => text('h2', 'cn-mark-text', displayTitle(m)),
      picture: (src) => Object.assign(el('img', 'cn-mark-logo loaded'), { alt: displayTitle(m), src, decoding: 'sync' }),
    });
  }

  /** نجمة IMDb ورقمها: الشيء الوحيد الملوّن في السطر. */
  function imdb(rating) {
    const s = el('span', 'cn-imdb');
    s.innerHTML = `<b>IMDb</b><span>${rating.toFixed(1)}</span>`;
    return s;
  }

  const facts = (m, { runtime = false } = {}) => {
    const line = el('div', 'cn-facts');
    for (const f of [TYPE_AR[m.type], m.year, runtime ? runtimeAr(m.runtime) : null]) if (f) line.append(el('span', null, String(f)));
    if (m.rating) line.append(imdb(m.rating));
    return line;
  };

  function emptyBox(icon, title, body) {
    const box = el('div', 'cn-empty');
    box.innerHTML = glyph(icon, { size: 26 });
    box.append(el('h3', null, title), el('p', null, body));
    return box;
  }

  /** تفاصيل وصلت من قبل (لمسة سبقت الضغطة، أو عمل فُتح): تُبنى صفحته بها مباشرة، لا هيكل ثم صفحة. */
  const arrived = new Map(), knows = (m) => arrived.has(String(m.id)) && ctx.state.details.has(String(m.id));
  const known = (m) => (knows(m) ? arrived.get(String(m.id)) : null);

  /** يبدأ جلب التفاصيل مع أول لمسة، فتفتح الصفحة جاهزة غالبًا. */
  function prefetch(m) {
    if (!m?.id) return undefined;
    const known = m.type ?? ctx.types[m.id] ?? null;
    // التفاصيل بالرقم وحده: النوع يُحسم من الردين والاسم (resolveWork)، لا من البطاقة. طلب نوع واحد
    // يُرجع عملًا آخر بالرقم نفسه للنوع الخاطئ (Cyberpunk ← «I See Ice» 1938، Fight Club ← «NICK» 2002)
    const key = String(m.id);
    if (ctx.state.details.has(key)) return ctx.state.details.get(key);
    const p = (async () => {
      const { work, certain } = await resolveWork(m.id, { title: m.title ?? null, hint: known }).catch(() => ({ work: null, certain: false }));
      if (work && certain) rememberType(work);
      return work;
    })().then((full) => {
      if (full) arrived.set(key, full); else ctx.state.details.delete(key);
      return full;
    });
    ctx.state.details.set(key, p);
    return p;
  }

  // عمل حذفه المالك: بطاقته لا تُرسم في أي قائمة (أكمل المشاهدة، قائمتي، المحفوظ…)
  const removed = (m) => isRemovedAny([`cinema:${m?.id}`, String(m?.id ?? '')]) || isNudeWork(m);

  const opener = (node, m, opts) => {
    if (removed(m)) { node.hidden = true; node.style.display = 'none'; return node; }
    node.addEventListener('pointerdown', () => void prefetch(m), { passive: true });
    warmOnPress(node, async () => { const pick = ctx.heroPick?.get(m.id); if (pick) return pick; const full = await prefetch(m); return sharpBackground(full?.background ?? m.background); });
    node.onclick = () => void openWork(m, opts);
    return node;
  };

  return { emptyBox, facts, image, known, knows, opener, prefetch, removed, text, titleMark };
}
