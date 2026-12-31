/**
 * «آخر التحديثات»: صفحة واحدة للأقسام الثلاثة تُفتح من «اكتشف» ومن كل قسم. الخط الزمني نفسه ومحركه (updates-view.js):
 * السحب للتحديث، والأقدم مع التمرير، والجديد يدخل فوق بلا قفز. هنا رأسها وتبديل القسم وشكلها وحده.
 */
import { mountTimeline } from '../updates-view.js';
import { WORLDS, createParts } from './parts.js';

const SUB = { anime: 'حلقات صدرت، الأحدث أولًا', manga: 'فصول مصادرك، الأحدث أولًا', cinema: 'حلقات وأفلام وصلت، الأحدث أولًا' };
/** غلاف الحدث يُحفظ مصغّرًا؛ البطاقة الكبيرة أول القائمة تحتاج الأوضح من المصدر نفسه. */
export const sharpCover = (url) => String(url ?? '').replace(/(anilist\.co\/file\/anilistcdn\/media\/\w+\/cover)\/(?:small|medium)\//, '$1/large/') || null;

export function createNewsPage(ctx) {
  const { el, glyph, q } = ctx;
  const parts = createParts(ctx);
  let world = 'anime', ui = null, line = null;

  function mount() {
    const section = world;
    line?.dispose();
    ui.sub.textContent = SUB[section];
    ui.page.dataset.world = section;
    const host = el('div', 'dw-newsline');
    ui.host.replaceChildren(host);
    const opts = ctx.timelineOptions(section, () => ctx.currentPage() === 'discoverNews' && world === section);
    line = mountTimeline(host, { ...opts, mountCover: opts.mountCover && ((art, g) => { art.dataset.kind = section; opts.mountCover(art, { ...g, cover: sharpCover(g.cover) }); }) });
    ctx.wakeLatest(section);
  }
  function build() {
    const page = q('discoverNews');
    const back = parts.btn('dw-back', 'رجوع', () => ctx.goBack());
    back.innerHTML = glyph('back', { size: 24 });
    const sub = el('p', 'dw-news-sub');
    const names = parts.names(WORLDS.slice(1), world, (w) => { if (w === world) return; world = w; names.set(w); scrollTo({ top: 0, behavior: 'instant' }); mount(); }, { label: 'القسم' });
    const head = el('header', 'dw-news-head');
    head.append(back, el('h1', null, 'آخر التحديثات'), sub, names.nav);
    const host = el('div');
    page.replaceChildren(head, host);
    ui = { page, sub, names, host };
  }
  return {
    open(section = 'anime') {
      if (!ui) build();
      world = SUB[section] ? section : 'anime';
      ui.names.set(world);
      ctx.showPage('discoverNews');
      mount();
    },
    destroy() { line?.dispose(); line = null; },
  };
}
