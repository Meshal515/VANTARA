/**
 * الرئيسية تحت البنر: مشاهد لا صفوف (المالك، 30 ديسمبر: «اشتغلوا على كل جزء في الرئيسية… ابدعوا»).
 *   - `scene`    مشهد عريض يذوب في الأسود: شعار العمل، وسطر عنه، وفعل واحد. للمركز الأول واختيار اليوم.
 *   - `lead`     أول بطاقة في صف «تابع» تصير مشهدًا كاملًا، والبقية شريطًا تحتها. البطاقة نفسها بأفعالها (⋮، الفتح، الحذف).
 *   - `ranked`   مشهد للأول برقمه، والبقية تكمل العدّ.
 * لا يعرف من أين جاء العمل: كل قسم يعطيه صورته وشعاره وفتحه. الحركة في home-stage.css (transform وحده).
 */
import { glyph } from './icons.js';

const loads = (src) => new Promise((resolve) => {
  if (!src) return resolve(null);
  const img = new Image();
  img.decoding = 'async';
  img.onload = () => (img.decode?.() ?? Promise.resolve()).then(() => resolve(src), () => resolve(src));
  img.onerror = () => resolve(null);
  img.src = src;
});
/** أول صورة تصل فعلًا من قائمة مرشحين بالترتيب. */
export async function firstLoaded(list) {
  for (const src of list) { const ok = await loads(src); if (ok) return ok; }
  return null;
}

/** عمل واحد لكل يوم من قائمة: ثابت طوال اليوم، ويتغير غدًا. `skip` ما يظهر أصلًا في مكان آخر من الصفحة. */
export function pickOfDay(list, { now = Date.now(), skip = () => false } = {}) {
  const pool = (list ?? []).filter((m) => m && !skip(m));
  return pool.length ? pool[Math.floor((now + 3 * 3_600_000) / 86_400_000) % pool.length] : null;
}

export function createHomeStage({ el }) {
  /** صورة تظهر بعد أن تُفك، ومكانها محجوز. `wide` قائمة مرشحين أو وعد بها. */
  function art(cls, wide, onReady = null) {
    const box = el('span', cls);
    box.setAttribute('aria-hidden', 'true');
    void Promise.resolve(typeof wide === 'function' ? wide() : wide).then((list) => firstLoaded([list].flat().filter(Boolean))).then((src) => {
      if (!src) return onReady?.(null);
      const img = el('img');
      img.alt = '';
      img.decoding = 'async';
      img.src = src;
      box.append(img);
      requestAnimationFrame(() => box.classList.add('in'));
      onReady?.(src);
    });
    return box;
  }

  /** الاسم مكتوبًا دائمًا للقارئ الآلي، والشعار مكانه للعين حين يصل. */
  function mark(title, logo) {
    const box = el('span', 'hs-mark');
    const name = el('b', 'hs-name', title);
    name.dir = 'auto';
    box.append(name);
    void Promise.resolve(typeof logo === 'function' ? logo() : logo).then(loads).then((src) => {
      if (!src) return;
      const img = el('img', 'hs-logo');
      img.alt = '';
      img.src = src;
      box.classList.add('has-logo');
      box.append(img);
    });
    return box;
  }

  function scene({ kicker, title, logo = null, wide, cover = null, facts = [], story = null, cta, icon = 'play', open, act = open, rank = null, id = null }) {
    const s = el('article', `hs-scene${rank ? ' hs-scene--rank' : ''}`);
    if (id != null) s.dataset.workId = String(id);
    s.tabIndex = 0;
    s.setAttribute('role', 'link');
    s.setAttribute('aria-label', rank ? `المركز ${rank}: ${title}` : title);
    const picture = art('hs-art', wide, (src) => { if (!src && cover) { s.classList.add('hs-scene--cover'); s.prepend(art('hs-amb', cover), art('hs-side', cover)); } });
    const copy = el('div', 'hs-copy');
    if (kicker) copy.append(el('small', 'hs-kick', kicker));
    copy.append(mark(title, logo));
    const line = facts.filter(Boolean);
    if (line.length) { const p = el('p', 'hs-facts'); line.forEach((f) => p.append(typeof f === 'string' ? el('span', null, f) : f)); copy.append(p); }
    if (story) { const p = el('p', 'hs-story', story); p.dir = 'auto'; copy.append(p); }
    if (cta) {
      const b = el('button', 'hs-act');
      b.type = 'button';
      b.innerHTML = glyph(icon, { size: 18, filled: true });
      b.append(el('span', null, cta));
      b.onclick = (e) => { e.stopPropagation(); act(); };
      copy.append(b);
    }
    s.append(picture);
    if (rank) { const n = el('span', 'hs-rank', String(rank)); n.setAttribute('aria-hidden', 'true'); s.append(n); }
    s.append(copy);
    s.onclick = () => open();
    s.onkeydown = (e) => { if (e.key === 'Enter' && e.target === s) open(); };
    return s;
  }

  /** نجمة التقييم كما في البطاقات، جزءًا من سطر الحقائق. */
  function rate(value) {
    if (!(value > 0)) return null;
    const n = el('span', 'hs-rate');
    n.innerHTML = glyph('star', { size: 12, filled: true });
    n.append(el('b', null, value.toFixed(1)));
    return n;
  }

  /** أول بطاقة في الشريط تخرج فوقه مشهدًا. `logo` وعد بشعار عملها، و`wide` صورة أعرض من التي فيها. */
  function lead(section, strip, { logo = null, title = '' } = {}) {
    const first = strip?.firstElementChild;
    if (!first) return section;
    first.classList.add('hs-lead');
    const m = mark(title, logo);
    m.setAttribute('aria-hidden', 'true');
    first.append(m);
    const box = el('div', 'hs-lead-box');
    box.append(first);
    strip.before(box);
    if (!strip.childElementCount) strip.hidden = true;
    section.classList.add('hs-resume');
    return section;
  }

  /** الأول مشهدًا برقمه بعد العنوان، والشريط يكمل من الثاني. */
  function ranked(section, strip, first) {
    section.classList.add('hs-ranked');
    strip.before(scene({ ...first, rank: 1 }));
    return section;
  }

  return { lead, mark, ranked, rate, scene };
}
