/**
 * «رئيسيتي»: صورة البلاطة، وإضافة كتالوج جديد. الصورة من أعمال الكتالوج نفسه، أو من جهازه، أو من رابط. والكتالوج قائمة جاهزة،
 * أو رف من مكتبته، أو تصنيف، أو أعمال يختارها بنفسه ويسميها.
 */
import { ART_ERRORS, artFromFile, artFromLink } from '../../lib/catalog-art.js';
import { browse, kindScenes } from '../../lib/discover-feed.js';
import { MANGA_GROUPS } from '../../lib/manga-kinds.js';
import { MAX_LIST, ownChoices } from '../../lib/home-catalogs.js';
import { loadAddonCatalog } from '../../lib/addon-rows.js';
import { pageOf, paintArt } from '../home-catalogs.js';

/** مشاهد أعمال الكتالوج: منها صورته الأولى، ومنها يختار. */
export async function wideArts(row, { section, own, choices, getRuntime, works }) {
  const addon = row.addon ? choices.find((c) => c.key === row.id) : null;
  const items = addon ? (await loadAddonCatalog(addon, getRuntime, { section })).map((m) => ({ title: m.title, wide: m.banner ?? m.background, cover: m.poster }))
    : await (async () => { const page = pageOf(section, row.id, { own, title: row.name, works }); return page?.list ?? (page ? (await browse(page, 1)).items : []); })();
  const seen = new Set();
  return items.map((x) => ({ src: x.wide ?? x.cover, title: x.title, wide: Boolean(x.wide) })).filter((x) => /^https:/.test(x.src ?? '') && !seen.has(x.src) && seen.add(x.src)).sort((a, b) => b.wide - a.wide).slice(0, 24);
}

/** أزرار صورة البلاطة، ومعاينتها كما ستظهر. `save(art)` يكتبها، و`busy` يقول إنها تُجهَّز. */
export function artEditor({ el, glyph, toast, openSheet, closeSheet, row, arts, save }) {
  const box = el('div', 'hc-edit');
  const show = el('div', 'hc-tile hc-tile--demo'), pic = el('span', 'hc-art'), name = el('span', 'hc-name', row.name);
  name.dir = 'auto';
  if (row.art) paintArt(pic, row.art);
  show.append(pic, el('span', 'hc-shade'), name);
  const acts = el('div', 'hc-edit-acts');
  acts.setAttribute('role', 'group');
  acts.setAttribute('aria-label', `صورة ${row.name}`);
  const working = (on) => { box.classList.toggle('is-busy', on); for (const b of acts.children) b.disabled = on; };
  const take = async (get) => {
    working(true);
    try { save({ ...(row.art?.alt && { alt: row.art.alt }), ...await get(), name: row.title }); } catch (e) { toast(ART_ERRORS[e?.code] ?? ART_ERRORS.open); } finally { working(false); }
  };
  const act = (icon, label, run) => { const b = el('button', 'hs-do'); b.type = 'button'; b.innerHTML = glyph(icon, { size: 18 }); b.append(el('span', null, label)); b.onclick = run; acts.append(b); return b; };
  act('image', 'من أعمالها', () => openSheet((sheet) => {
    const grid = el('div', 'hc-picks');
    sheet.append(el('h2', null, 'اختر صورة'), grid);
    grid.append(...Array.from({ length: 6 }, () => el('i', 'hc-pick-wait')));
    void arts().then((list) => {
      if (!list.length) return grid.replaceChildren(el('p', 'st-note', 'لا صور لأعمالها الآن.'));
      grid.replaceChildren(...list.map((x) => { const b = el('button', 'hc-pick'); b.type = 'button'; b.setAttribute('aria-label', x.title); const i = Object.assign(new Image(), { src: x.src, alt: '', loading: 'lazy', referrerPolicy: 'no-referrer' }); i.onerror = () => b.remove(); b.append(i); b.onclick = () => { closeSheet(); save({ src: x.src, kind: 'image', from: 'work', name: row.title }); }; return b; }));
    }, () => grid.replaceChildren(el('p', 'st-note', 'تعذّر الجلب. تحقّق من الاتصال.')));
  }));
  const input = Object.assign(el('input'), { type: 'file', accept: 'image/*,.svg', hidden: true });
  input.onchange = () => { const f = input.files?.[0]; input.value = ''; if (f) void take(() => artFromFile(f)); };
  act('upload', 'من جهازك', () => input.click());
  act('globe', 'برابط', () => openSheet((sheet) => {
    const form = el('form', 'st-sheet'), field = Object.assign(el('input', 'st-field'), { type: 'url', placeholder: 'https://…', dir: 'ltr', inputMode: 'url', autocapitalize: 'off', spellcheck: false });
    field.setAttribute('aria-label', 'رابط الصورة');
    const go = el('button', 'btn btn-primary btn-block', 'ضع الصورة');
    go.type = 'submit';
    form.onsubmit = (e) => { e.preventDefault(); if (!field.value.trim()) return; closeSheet(); void take(() => artFromLink(field.value)); };
    form.append(el('h2', null, 'صورة برابط'), el('p', 'st-note', 'JPG أو PNG أو WebP أو GIF أو SVG.'), field, go);
    sheet.append(form);
    field.focus?.({ preventScroll: true });
  }));
  box.append(show, acts, input);
  if (row.art?.from === 'device') box.append(el('p', 'hs-hint', row.art.alt ? 'هذه الصورة على هذا الجهاز. أجهزتك الأخرى تعرض صورة من أعمالها.' : 'هذه الصورة على هذا الجهاز وحده.'));
  return box;
}

/** «أضف كتالوجًا»: ثلاث مجموعات أسماء، ثم «من اختيارك». الضغطة تضيف وتغلق. */
export function openCatalogPicker({ el, glyph, openSheet, closeSheet, section, genreAr, taken, shelves, library, mountCover, add }) {
  openSheet((sheet) => {
    const root = el('div', 'st-sheet hc-add');
    const front = () => {
      const all = ownChoices(section, { genreAr, taken, shelves });
      const group = (title, list, cls) => {
        if (!list.length) return null;
        const g = el('section', `hc-add-group ${cls}`);
        g.append(el('h3', null, title));
        for (const c of list) { const b = el('button', cls === 'is-names' ? 'tn-pick' : 'hc-add-row'); b.type = 'button'; b.append(el('strong', null, c.title), ...(cls === 'is-names' ? [] : [el('small', null, c.note)])); b.onclick = () => { closeSheet(); add({ title: c.title, spec: c.spec }); }; g.append(b); }
        return g;
      };
      /** أنواع لها وجوه: باب بمشهد عمل يمثّله. */
      const faces = (title, list) => {
        if (!list.length) return null;
        const g = el('section', 'hc-add-group is-faces'), box = el('div', 'hc-faces');
        const doors = list.map((c) => { const b = el('button', 'hc-face'), art = el('span'); b.type = 'button'; b.append(art, el('strong', null, c.title)); b.onclick = () => { closeSheet(); add({ title: c.title, spec: c.spec }); }; return { b, art, face: c.face }; });
        box.append(...doors.map((d) => d.b));
        g.append(el('h3', null, title), box);
        void kindScenes().then((got) => { for (const d of doors) if (got[d.face]) d.art.append(Object.assign(new Image(), { src: got[d.face], alt: '', loading: 'lazy', decoding: 'async', referrerPolicy: 'no-referrer' })); });
        return g;
      };
      const mine = el('button', 'tn-add');
      mine.type = 'button';
      mine.innerHTML = glyph('plus', { size: 20 });
      mine.append(el('span', null, 'قائمة من اختيارك'));
      mine.onclick = () => back(custom());
      root.replaceChildren(...[el('h2', null, 'أضف كتالوجًا'), library.length ? mine : null, group('من مكتبتك', all.shelves, 'is-rows'), group('قوائم جاهزة', all.lists.filter((c) => !c.group), 'is-rows'), ...MANGA_GROUPS.map(([id, title]) => faces(title, all.lists.filter((c) => c.group === id))), group('التصنيفات', all.genres, 'is-names')].filter(Boolean));
    };
    const back = (nodes) => root.replaceChildren(...nodes);
    function custom() {
      const picked = new Map();
      const head = el('div', 'tn-title'), leave = el('button', 'tn-back');
      leave.type = 'button';
      leave.setAttribute('aria-label', 'رجوع');
      leave.innerHTML = glyph('back', { size: 22 });
      leave.onclick = front;
      head.append(leave, el('h2', null, 'قائمة من اختيارك'));
      const name = Object.assign(el('input', 'st-field'), { placeholder: 'اسمها، مثل: سهرة الخميس', maxLength: 40, dir: 'auto' });
      name.setAttribute('aria-label', 'اسم القائمة');
      const grid = el('div', 'hc-works');
      const go = el('button', 'btn btn-primary btn-block');
      go.type = 'button';
      const paint = () => { go.disabled = !picked.size || !name.value.trim(); go.textContent = picked.size ? `أضفها (${picked.size})` : 'اختر أعمالها'; };
      name.oninput = paint;
      for (const x of library) {
        const b = el('button', 'hc-work');
        b.type = 'button';
        b.setAttribute('aria-pressed', 'false');
        const art = el('span');
        // بطريق أغلفة التطبيق نفسه: رابط المصدر في وسم صورة مباشرة كان يُرفض ويترك مربعًا مكسورًا (المالك، 31 ديسمبر 2026)
        void mountCover(art, x);
        const t = el('small', null, x.title);
        t.dir = 'auto';
        b.append(art, t);
        b.onclick = () => { if (picked.has(x.ref)) picked.delete(x.ref); else if (picked.size < MAX_LIST) picked.set(x.ref, x); b.setAttribute('aria-pressed', String(picked.has(x.ref))); paint(); };
        grid.append(b);
      }
      go.onclick = () => { closeSheet(); add({ title: name.value.trim(), spec: { refs: [...picked.values()].map((x) => ({ ref: x.ref, title: x.title })) } }); };
      paint();
      return [head, name, grid, go];
    }
    front();
    sheet.append(root);
  });
}
