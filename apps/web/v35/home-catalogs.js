/**
 * كتالوجات الشخص على الرئيسيات الأربع: القوائم التي أضافها صفوفًا، وأي قائمة يعرضها بلاطة بصورتها. بلاطتان متجاورتان أو أكثر
 * تصيران صفًا واحدًا. الضغط على البلاطة يفتح صفحة القائمة (discover/browse.js).
 * الاختيار والترتيب في «رئيسيتي»، والحفظ في lib/home-layout.js.
 */
import { whenSeen } from './arrival.js';
import { catalogChoices, readAddonRows } from '../lib/addon-rows.js';
import { artUrl, loadArt } from '../lib/catalog-art.js';
import { browse } from '../lib/discover-feed.js';
import { browseSpec, worldsOf } from '../lib/home-catalogs.js';
import { HOME_ROWS } from '../lib/home-layout.js';
import { reveal } from './motion-system.js';

const FRESH_MS = 30 * 60_000;
const ROW_ITEMS = 20;
/** صفحة كل قائمة مصمّمة حين تُعرض بلاطة. */
const PAGES = Object.freeze({
  anime: { season: { list: 'anime.season' }, trending: { world: 'anime', sort: 'trending' }, popular: { world: 'anime', sort: 'popular' }, top: { world: 'anime', sort: 'score' } },
  cinema: { movies: { world: 'cinema', type: 'movie' }, series: { world: 'cinema', type: 'series' }, topMovies: { list: 'cinema.topMovies' }, fresh: { list: 'cinema.newMovies' }, topSeries: { list: 'cinema.topSeries' } },
  manga: { trending: { world: 'manga', sort: 'trending' } },
  unified: { anime: { world: 'anime', sort: 'trending' }, manga: { world: 'manga', sort: 'trending' }, series: { world: 'cinema', type: 'series' }, movie: { world: 'cinema', type: 'movie' } },
});
/** وصف صفحة أي قائمة في الرئيسية: ما أضافه، أو صف مصمّم. كتالوج الإضافة يُعرف من إضافته. */
export function pageOf(section, id, { own = [], title = '', works } = {}) {
  const mine = own.find((c) => c.id === id);
  if (mine) return browseSpec({ ...mine, name: title }, { section, works });
  const page = PAGES[section]?.[id];
  if (!page) return null;
  return page.list ? browseSpec({ title, spec: page }, { section }) : { ...page, title, fixedSort: true };
}

const still = () => document.documentElement.dataset.motion === 'off' || Boolean(globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
/** GIF يتحرك وهو أمام العين فقط: خارجها تبقى لقطته الأولى، ومن أطفأ الحركة يراها ثابتة دائمًا. */
function animate(img, box, url) {
  const shot = document.createElement('canvas');
  shot.className = 'hc-still';
  img.addEventListener('load', () => {
    if (shot.isConnected) return;
    const k = Math.min(1, 900 / img.naturalWidth);
    shot.width = Math.max(1, Math.round(img.naturalWidth * k)); shot.height = Math.max(1, Math.round(img.naturalHeight * k));
    shot.getContext('2d')?.drawImage(img, 0, 0, shot.width, shot.height);
    box.prepend(shot);
    if (still()) img.removeAttribute('src'); else box.classList.add('is-moving');
  });
  if (typeof IntersectionObserver !== 'function' || still()) return;
  new IntersectionObserver((list) => {
    const on = list.at(-1).isIntersecting;
    if (on && img.getAttribute('src') !== url) img.src = url;
    else if (!on && shot.isConnected) img.removeAttribute('src');
    box.classList.toggle('is-moving', on);
  }, { rootMargin: '40px' }).observe(box);
}
/** صفحة مجلد من مجموعة: ما يفتحه الضغط على صورته. */
export const folderPage = (set, folder, { section, works } = {}) => browseSpec({ set, folder }, { section, works });

/** يملأ إطارًا بصورة البلاطة. الملف الغائب عن هذا الجهاز، أو رابط لا يعمل، يحل محله بديله. */
export function paintArt(box, art) {
  const put = (src, next) => {
    const url = artUrl(src);
    if (!url) return next?.();
    const img = Object.assign(document.createElement('img'), { alt: '', decoding: 'async', draggable: false, referrerPolicy: 'no-referrer' });
    img.onload = () => whenSeen(img, () => { img.classList.add('in'); if (art.kind === 'svg' && img.naturalWidth / img.naturalHeight < 1.25) box.classList.add('is-mark'); });
    img.onerror = () => { if (!img.getAttribute('src')) return; img.remove(); next?.(); };
    if (art.kind === 'gif' && src === art.src) animate(img, box, url);
    img.src = url;
    box.replaceChildren(img);
  };
  const alt = art?.alt && art.alt !== art.src ? () => put(art.alt, null) : null;
  if (!art?.src) return void alt?.();
  if (artUrl(art.src)) return put(art.src, alt);
  void loadArt(art.src).then((url) => { if (url) put(art.src, alt); else alt?.(); });
}

/**
 * @param {{ section: string, el: Function, account: () => string|null, getRuntime?: Function, shaped: (shape: string, title: string, items: object[], opts?: object) => HTMLElement,
 *   adapt: (x: object) => object, openCatalog: (spec: object) => void, works?: (spec: object) => object[] }} ctx
 */
export function createHomeCatalogs(ctx) {
  const { section, el, shaped, adapt } = ctx;
  const works = (spec) => (ctx.works?.(spec) ?? []).filter((x) => worldsOf(section).includes(x.kind));
  /** كل عقدة تبقى نفسها ما دام وصفها لم يتغير: رسم الرئيسية من جديد لا يعيد تحميل صورة ولا قائمة. */
  const kept = new Map();
  const rows = new Map();
  let watcher = null;
  const near = (node, run) => {
    if (typeof IntersectionObserver !== 'function') return void run();
    watcher ??= new IntersectionObserver((list) => { for (const e of list) if (e.isIntersecting) { watcher.unobserve(e.target); e.target.hcNear?.(); } }, { rootMargin: '700px 0px' });
    node.hcNear = run;
    watcher.observe(node);
  };
  const keep = (id, stamp, make) => { const hit = kept.get(id); if (hit?.stamp === stamp) return hit.node; const node = make(); kept.set(id, { stamp, node }); return node; };

  // ───── البلاطة ─────
  async function openAddon(id, title) {
    // كل ضغطة لها جواب: الإضافات تأخذ لحظة بعد فتح التطبيق، وإضافة حُذفت يُقال إنها حُذفت. كانت البلاطة تسكت في الحالتين
    const slow = setTimeout(() => ctx.toast?.('نحضّر إضافاتك…'), 350);
    try {
      const runtime = await ctx.getRuntime();
      await runtime.ready;
      clearTimeout(slow);
      const addon = catalogChoices(runtime.registry.list(), section).find((c) => c.key === id);
      if (!addon) ctx.toast?.('إضافة هذا الكتالوج غير مثبّتة أو موقوفة');
      if (addon) ctx.openCatalog({ world: section === 'unified' ? 'cinema' : section, title: title || addon.title, note: addon.addonName, addon });
    } catch { clearTimeout(slow); ctx.toast?.('تعذّر فتح إضافاتك الآن. جرّب بعد لحظة'); }
  }
  function tile(id, plan) {
    const art = plan.art(id), base = HOME_ROWS[section].find((r) => r.id === id)?.title ?? plan.own.find((c) => c.id === id)?.title ?? art?.name ?? '';
    const title = plan.title(id, base);
    return keep(`tile:${id}`, JSON.stringify([title, art]), () => face(id, title, art, (look) => {
      const page = pageOf(section, id, { own: plan.own, title, works });
      if (page) ctx.openCatalog({ ...page, ...look });
      else void openAddon(id, title);
    }));
  }
  /** صورة عليها اسم. `run(look)` يأخذ معه الصورة نفسها لرأس الصفحة التي تُفتح. */
  function face(id, title, art, run) {
    const b = el('button', 'hc-tile'), pic = el('span', 'hc-art'), name = el('span', 'hc-name', title);
    b.type = 'button';
    b.dataset.row = id;
    b.dataset.join = `home:${id}`;
    pic.dataset.joinArt = '';
    name.dataset.joinText = '';
    name.dir = 'auto';
    if (art) paintArt(pic, art);
    b.append(pic, el('span', 'hc-shade'), name);
    b.onclick = () => run(art?.src || art?.alt ? { art: { src: artUrl(art.src) ?? art.alt, mark: pic.classList.contains('is-mark') } } : {});
    return b;
  }

  // ───── المجموعة: اسمها عنوان، وتحته صور مجلداتها ─────
  function setRow(entry, plan) {
    const title = plan.title(entry.id, entry.title);
    return keep(entry.id, JSON.stringify([title, entry.spec]), () => {
      const box = el('section', 'hc-set'), h = el('h2', null, title), row = el('div', 'hc-set-row'), { folders } = entry.spec;
      h.dir = 'auto';
      row.dataset.count = String(Math.min(folders.length, 4));
      row.append(...folders.map((f) => face(`${entry.id}:${f.id}`, f.title, f.art, (look) => {
        const page = folderPage(entry.spec, f, { section, works });
        ctx.openCatalog({ ...page, note: title, ...look });
      })));
      box.append(h, row);
      return box;
    });
  }

  // ───── الصف الذي أضافه ─────
  function ownRow(entry, plan) {
    const title = plan.title(entry.id, entry.title), shape = plan.shape(entry.id);
    // قائمة من مكتبته تتغير معها؛ غيرها يُطلب مرة كل نصف ساعة
    const mine = entry.spec.refs || entry.spec.shelf ? works(entry.spec) : null;
    return keep(entry.id, JSON.stringify([title, shape, entry.spec, mine?.map((x) => x.ref)]), () => {
      const box = el('div', 'hc-own');
      const spec = () => pageOf(section, entry.id, { own: plan.own, title, works });
      const draw = (items) => box.replaceChildren(shaped(shape, title, items.slice(0, ROW_ITEMS).map(adapt), { more: () => ctx.openCatalog(spec()) }));
      if (mine) { if (mine.length) draw(mine); else box.append(note(title, 'لا أعمال فيها بعد.')); return box; }
      const had = rows.get(entry.id);
      if (had && had.key === JSON.stringify(entry.spec) && Date.now() - had.at < FRESH_MS) { draw(had.items); return box; }
      const load = async () => {
        box.replaceChildren(waiting());
        try {
          const { items } = await browse(spec(), 1);
          rows.set(entry.id, { key: JSON.stringify(entry.spec), at: Date.now(), items });
          if (items.length) { draw(items); reveal([box.firstChild]); } else box.replaceChildren(note(title, 'لا أعمال فيها الآن.'));
        } catch { box.replaceChildren(note(title, 'تعذّر الجلب.', load)); }
      };
      box.append(waiting());
      near(box, () => void load());
      return box;
    });
  }
  function waiting() {
    const s = el('section', 'hc-wait');
    s.setAttribute('aria-hidden', 'true');
    s.append(el('i'), ...Array.from({ length: 4 }, () => el('span')));
    return s;
  }
  function note(title, text, retry = null) {
    const s = el('section', 'hc-note');
    const h = el('h2', null, title);
    h.dir = 'auto';
    const p = el('p', null, text);
    if (retry) { const b = el('button', null, 'أعد المحاولة'); b.type = 'button'; b.onclick = () => void retry(); p.append(' ', b); }
    s.append(h, p);
    return s;
  }

  // ───── في مكانها ─────
  /** صفوف القسم مرتبة ومعها كتالوجاته. `built` كما بنتها الرئيسية: [[المعرّف، العقدة]]. */
  function arrange(plan, built) {
    const isTile = (id) => plan.shape(id) === 'tile';
    const list = built.map(([id, node]) => (isTile(id) && node ? [id, tile(id, plan)] : [id, node]));
    if (ctx.getRuntime) for (const id of readAddonRows(ctx.account(), undefined, section)) if (isTile(id)) list.push([id, tile(id, plan)]);
    for (const c of plan.own) if (!list.some(([id]) => id === c.id)) list.push([c.id, c.spec.folders ? setRow(c, plan) : isTile(c.id) ? tile(c.id, plan) : ownRow(c, plan)]);
    for (const id of [...kept.keys()]) if (id.startsWith('own:') && !plan.own.some((c) => c.id === id)) { kept.delete(id); rows.delete(id); }
    const out = [];
    let strip = null;
    for (const node of plan.arrange(list)) {
      if (!node.classList?.contains('hc-tile')) { strip = null; out.push(node); continue; }
      if (!strip) { strip = []; out.push(strip); }
      strip.push(node);
    }
    return out.map((x) => (Array.isArray(x) ? group(x) : x));
  }
  function group(tiles) {
    const id = tiles.map((t) => t.dataset.row).join('|');
    const box = keep(`group:${id}`, id, () => el('div', tiles.length > 1 ? 'hc-row' : 'hc-row hc-row--one'));
    box.dataset.count = String(Math.min(tiles.length, 4));
    if ([...box.children].some((n, i) => n !== tiles[i]) || box.children.length !== tiles.length) box.replaceChildren(...tiles);
    return box;
  }
  return { arrange, isTile: (plan, id) => plan.shape(id) === 'tile', destroy() { watcher?.disconnect(); kept.clear(); rows.clear(); } };
}
