/**
 * عارض الفريم — الصفحات التي أرسلها صديقك وحدها، بترتيبه.
 *
 * نفس لغة القارئ: أسود كامل والصفحات بعرض الشاشة. فوقها سطر واحد يقول من
 * أرسل ومن أي عمل، ورسالته فقاعة قبل أول صفحة. وفي النهاية «اقرأ الفصل كامل»
 * يفتح القارئ الذكي على نفس الفصل ومن أول صفحة أرسلها.
 *
 * الصور تُجلب من المصدر بمحرّك هذا الجهاز لا من خادمنا، وتُحفظ عليه (lib/frame-pages.js): المرة الثانية بلا شبكة.
 *
 * يُفتح فوق ما فُتح منه لا مكانه، ويدخل ويخرج بحركة الطبقات الواحدة (page-motion.js). كان مكانه يُبنى من جديد عند الرجوع
 * فتظهر قائمة الأصدقاء لحظة فوق المحادثة (مقطع المالك، 31 ديسمبر 2026).
 */

import { refForTitle } from './work-ref.js';
import { glyph, iconButton } from './icons.js';
import { countLabel } from './plural.js';
import { DUR } from './motion-system.js';
import { layerIn, layerOut } from './page-motion.js';
import { chapterNumberOf } from '../lib/catalog.js';

const el = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
};
const parse = (text, fallback) => {
  try {
    return JSON.parse(text ?? '') ?? fallback;
  } catch {
    return fallback;
  }
};

/**
 * @param {{ engine: any, frames: { page: Function, peek: Function }, mount: (n: Element) => void, over?: boolean,
 *           exit: () => void, readChapter: (target: object) => void }} deps
 *   `over`: رُكّب فوق الواجهة فتحته ما فُتح منه. `exit` يرد ما تحته، ثم يخرج العارض بحركته ويزول.
 * @param {{ frame: any, fromName: string, fromAvatar?: string|null, toLabel: string }} ctx
 */
export function openFrameViewer(deps, ctx) {
  const { frame } = ctx;
  const work = parse(frame.work_json, {});
  const chapter = parse(frame.chapter_json, {});
  const stored = parse(frame.pages_json, []);

  const root = el('div', 'v35 rd rd--chrome fv');
  root.innerHTML = `
    <div class="rd-scroll" id="fvScroll"></div>
    <header class="rd-top">
      ${iconButton('back', 'رجوع', { act: 'exit' })}
      <div class="rd-titles"><strong id="fvTitle"></strong><span id="fvSub" dir="auto"></span></div>
    </header>`;
  deps.mount(root);
  const scroll = root.querySelector('#fvScroll');
  root.querySelector('#fvTitle').textContent = `فريم من ${ctx.fromName}`;
  root.querySelector('#fvSub').textContent = [frame.series_title || work.title, frame.chapter_label || chapter.name].filter(Boolean).join(' · ');

  const intro = el('section', 'fv-intro');
  const face = ctx.fromAvatar ? Object.assign(el('img', 'fv-face'), { src: ctx.fromAvatar, alt: '' }) : el('span', 'fv-face avatar-letter', [...ctx.fromName][0] ?? '؟');
  const who = el('div', 'fv-who');
  const line = el('p');
  line.append(el('bdi', 'fv-name', ctx.fromName), document.createTextNode(` · ${countLabel(stored.length, 'page')} ${ctx.toLabel}`));
  who.append(face, line);
  intro.append(who);
  if (frame.message) {
    const bubble = el('p', 'fv-quote', frame.message);
    bubble.dir = 'auto';
    intro.append(bubble);
  }
  scroll.append(intro);

  function shape(slot, { width, height }) {
    if (!width || !height) return;
    slot.style.aspectRatio = `${width} / ${height}`;
    // شريط طويل (ويبتون) يُقرأ بعرضه، والصفحة تُرى كلها
    slot.classList.toggle('fv-strip', height / width > 2.2);
  }
  const slots = stored.map((_page, i) => {
    const slot = el('div', 'rd-page');
    // أول صفحة معروفة من بطاقتها: مقاسها وأعلاها هنا من أول إطار، فلا مربع رمادي ولا قفزة حين تكتمل
    const known = i === 0 ? deps.frames.peek(frame) : null;
    if (known) { shape(slot, known); slot.append(Object.assign(new Image(), { src: known.src, alt: '', className: 'fv-known' })); }
    else slot.append(el('div', 'skeleton'));
    slot.setAttribute('aria-label', `صفحة ${i + 1} من ${stored.length}`);
    scroll.append(slot);
    return { slot };
  });

  const end = el('section', 'rd-end fv-end');
  if (deps.engine?.isAvailable?.()) {
    const full = el('button', 'btn btn-primary');
    full.type = 'button';
    full.innerHTML = `${glyph('book')}<span>اقرأ الفصل كاملًا</span>`;
    full.onclick = () =>
      deps.readChapter({
        seriesRef: refForTitle(work.title ?? frame.series_title) ?? 'ext:عمل',
        title: frame.series_title || work.title || 'عمل',
        work: null,
        rows: null,
        row: {
          number: chapterNumberOf(chapter) ?? -1,
          chapter,
          sourceId: frame.source_id,
          label: null,
          manga: work,
        },
      });
    end.append(full);
  }
  scroll.append(end);

  let alive = true;
  async function load() {
    if (!deps.engine?.isAvailable?.()) {
      intro.append(el('p', 'fv-note', 'الفريم يفتح داخل تطبيق أندرويد — الصفحات تُجلب من المصدر بمحرّكه.'));
      for (const s of slots) s.slot.remove();
      return;
    }
    // بالتتابع: فريمٌ من عشر صفحات لا يستحق ضغط المصدر بطلبات متوازية
    for (let i = 0; i < slots.length && alive; i++) await draw(slots[i], i);
  }
  async function draw(s, i) {
    try {
      const { src } = await deps.frames.page(frame, i);
      const img = new Image();
      img.alt = '';
      img.src = src;
      await img.decode().catch(() => {});
      if (!img.naturalWidth) throw new Error('unreadable');
      s.slot.classList.remove('rd-page--error');
      shape(s.slot, { width: img.naturalWidth, height: img.naturalHeight });
      const known = s.slot.querySelector('.fv-known');
      if (!known) return s.slot.replaceChildren(img);
      // الصفحة الكاملة فوق أعلاها المعروف، نقطة بنقطة، ثم يذهب ما تحتها
      s.slot.append(img);
      setTimeout(() => known.remove(), DUR.enter);
    } catch {
      if (s.slot.querySelector('.fv-known')) return; // أعلى الصفحة ظاهر من بطاقتها: لا يُستبدل بخطأ
      const box = el('div', 'rd-page-error');
      box.innerHTML = glyph('image');
      box.append(el('span', null, 'لم تُحمّل الصفحة'));
      const retry = el('button', 'btn btn-secondary');
      retry.type = 'button';
      retry.innerHTML = `${glyph('refresh')}<span>أعد</span>`;
      retry.onclick = () => {
        s.slot.replaceChildren(el('div', 'skeleton'));
        void draw(s, i);
      };
      box.append(retry);
      s.slot.classList.add('rd-page--error');
      s.slot.replaceChildren(box);
    }
  }

  root.addEventListener('click', (e) => {
    if (e.target.closest('[data-act="exit"]')) exit();
  });
  let leaving = false;
  function exit() {
    if (leaving) return;
    leaving = true;
    alive = false;
    deps.exit();
    if (!deps.over) return;
    root.inert = true;
    layerOut(root, () => root.remove());
  }
  if (deps.over) layerIn(root);
  void load();
  return {
    handleBack() {
      exit();
      return true;
    },
    destroy() {
      alive = false;
    },
  };
}
