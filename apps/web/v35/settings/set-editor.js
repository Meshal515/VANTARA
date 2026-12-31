/**
 * محرر مجموعة الكتالوجات (المالك، 31 ديسمبر 2026): اسمها، وتحته مجلدات؛ لكل مجلد اسم وصورة من الجهاز أو رابط أو من أعماله،
 * وكتالوجات من إضافاته بالترتيب الذي يختارها به، وطريقة عرضها. ورقة واحدة بشاشتين: المجموعة، والمجلد.
 *
 * ما كتبه لا يضيع إن أُغلقت الورقة قبل الحفظ: المسودة تبقى عند من فتحها ما دامت الصفحة مفتوحة.
 */
import { MANGA_GROUPS } from '../../lib/manga-kinds.js';
import { firstOf } from '../../lib/addon-pages.js';
import { ART_ERRORS, artFromFile, artFromLink } from '../../lib/catalog-art.js';
import { MAX_FOLDERS, MAX_PARTS, VIEWS, packSet, partsOf } from '../../lib/catalog-sets.js';
import { browseSpec, ownChoices } from '../../lib/home-catalogs.js';
import { paintArt } from '../home-catalogs.js';
import { sortable } from './sortable.js';

const KIND = { movie: 'أفلام', series: 'مسلسلات', anime: 'أنمي' };
const VIEW_NOTES = { rows: 'كل كتالوج صف', tabs: 'كتالوج واحد في كل مرة' };
const newId = () => (globalThis.crypto?.randomUUID?.() ?? `${Date.now()}${Math.random()}`).replace(/[^\w]/g, '').slice(0, 12);
const moved = (list, from, to) => { const next = [...list]; next.splice(to, 0, ...next.splice(from, 1)); return next; };
const markOf = (p) => (p.spec ? JSON.stringify(p.spec) : p.key);

/** مجموعة محفوظة مفتوحة للتعديل، أو فارغة. */
export const draftOf = (entry = null, title = '') => ({ title: title || entry?.title || '', folders: (entry?.spec.folders ?? []).map((f) => ({ ...f, parts: partsOf(entry.spec, f) })) });

/**
 * @param {{ el, glyph, toast, openSheet, closeSheet, section: string, genreAr, shelves, works, getRuntime, choices: object[], draft: object, isNew: boolean,
 *   save: (c: { title: string, spec: object }) => boolean }} ctx `choices` من setChoices
 */
export function openSetEditor({ el, glyph, toast, openSheet, closeSheet, section, genreAr, shelves, works, getRuntime, choices, draft, isNew, save }) {
  openSheet((sheet) => {
    const root = el('div', 'st-sheet hc-setter');
    const show = (nodes) => { root.replaceChildren(...nodes.filter(Boolean)); sheet.scrollTop = 0; };
    const button = (cls, label, run, icon = null) => { const b = el('button', cls); b.type = 'button'; if (icon) b.innerHTML = glyph(icon, { size: 18 }); b.append(el('span', null, label)); b.onclick = run; return b; };
    /** الزر في آخر الورقة على أرضيتها نفسها: معطّلًا كان الكلام يظهر من خلفه. */
    const foot = (go) => { const box = el('div', 'hc-setter-foot'); box.append(go); return box; };
    const field = (label, value, max, write) => {
      const i = Object.assign(el('input', 'st-field'), { placeholder: label, value, maxLength: max, dir: 'auto', enterKeyHint: 'done' });
      i.setAttribute('aria-label', label);
      i.oninput = () => write(i.value);
      i.onkeydown = (e) => { if (e.key === 'Enter') i.blur(); };
      return i;
    };
    const face = (f, cls = '') => {
      const pic = el('span', 'hc-art'), name = el('span', 'hc-name', f.title);
      name.dir = 'auto';
      if (f.art) paintArt(pic, f.art);
      return { nodes: [pic, el('span', 'hc-shade'), name], pic, name, cls };
    };

    /** مقبض السحب: ثماني نقاط كما في «رئيسيتي». والأسهم من لوحة المفاتيح. */
    const gripOf = (title) => { const g = el('button', 'hs-grip'); g.type = 'button'; g.setAttribute('aria-label', `رتّب ${title}: اسحب، أو الأسهم`); g.append(el('i')); return g; };
    const cellsOf = () => [...root.querySelectorAll('.hc-folders .hc-folder')];

    // ───── المجموعة ─────
    function front() {
      const go = button('btn btn-primary btn-block', isNew ? 'أضفها إلى الرئيسية' : 'احفظ التعديل', done);
      const ready = () => { go.disabled = !draft.title.trim() || !draft.folders.length; };
      const name = field('اسم المجموعة، مثل: نجم', draft.title, 40, (v) => { draft.title = v; ready(); });
      const grid = el('div', 'hc-folders');
      const cells = () => [...grid.querySelectorAll('.hc-folder')];
      grid.append(...draft.folders.map((f) => {
        const cell = el('div', 'hc-folder'), b = el('button', 'hc-tile'), x = face(f);
        b.type = 'button';
        b.dataset.folder = f.id;
        b.setAttribute('aria-label', `عدّل مجلد ${f.title}`);
        b.append(...x.nodes);
        b.onclick = () => folder(f);
        cell.append(b);
        if (draft.folders.length > 1) {
          const grip = gripOf(f.title);
          cell.append(grip);
          sortable(grid, { handle: grip, item: cell, items: cells, scroller: sheet, grid: true, drop: (from, to) => { draft.folders = moved(draft.folders, from, to); front(); cellsOf()[to]?.querySelector('.hs-grip')?.focus({ preventScroll: true }); } });
        }
        return cell;
      }));
      if (draft.folders.length < MAX_FOLDERS) {
        const add = el('button', 'hc-folder-new');
        add.type = 'button';
        add.innerHTML = glyph('plus', { size: 24 });
        add.append(el('span', null, draft.folders.length ? 'مجلد آخر' : 'أول مجلد'));
        add.onclick = () => folder(null);
        grid.append(add);
      }
      ready();
      show([el('h2', null, isNew ? 'مجموعة جديدة' : 'عدّل المجموعة'), name, el('p', 'st-note', 'اسمها عنوان في رئيسيتك، وتحته مجلداتها. كل مجلد صورة تفتح كتالوجات تختارها.'), grid, foot(go)]);
      async function done() {
        go.disabled = true;
        // صورة لم تُختر تُؤخذ من أعمال المجلد: ننتظرها لحظة، ولا تمنع الحفظ
        await Promise.race([Promise.all(draft.folders.map((f) => f.finding)), new Promise((r) => setTimeout(r, 3000))]);
        const folders = draft.folders.map(({ finding, ...f }) => ({ ...f, title: f.title.trim() }));
        if (save({ title: draft.title.trim(), spec: packSet(folders) })) closeSheet(); else ready();
      }
    }

    // ───── المجلد ─────
    function folder(was) {
      const f = was ? { ...was, parts: [...was.parts] } : { id: newId(), title: '', view: 'rows', all: true, parts: [] };
      const pages = () => { const { addons, folders } = packSet([f]); return browseSpec({ set: { addons }, folder: folders[0] }, { section, works }).set.parts; };
      const back = el('button', 'tn-back');
      back.type = 'button';
      back.setAttribute('aria-label', 'رجوع إلى المجموعة');
      back.innerHTML = glyph('back', { size: 22 });
      back.onclick = front;
      const head = el('div', 'tn-title');
      head.append(back, el('h2', null, was ? 'المجلد' : 'مجلد جديد'));

      const demo = el('div', 'hc-tile hc-tile--demo'), look = face(f);
      demo.append(...look.nodes);
      const setArt = (art) => { f.art = art; look.pic.classList.remove('is-mark', 'is-moving'); look.pic.replaceChildren(); paintArt(look.pic, art); };
      const name = field('اسم المجلد، مثل: أنمي', f.title, 40, (v) => { f.title = v; look.name.textContent = v; ready(); });

      // صورته: من الجهاز أو رابط أو من أعمال كتالوجاته. كلها في مكانها، فلا ورقة فوق ورقة
      const more = el('div', 'hc-setter-more');
      const busy = (on) => demo.classList.toggle('is-busy', on);
      const take = async (get) => { busy(true); try { setArt({ ...(f.art?.alt && { alt: f.art.alt }), ...await get() }); more.replaceChildren(); } catch (e) { toast(ART_ERRORS[e?.code] ?? ART_ERRORS.open); } finally { busy(false); } };
      const file = Object.assign(el('input'), { type: 'file', accept: 'image/*,.svg', hidden: true });
      file.onchange = () => { const x = file.files?.[0]; file.value = ''; if (x) void take(() => artFromFile(x)); };
      const byLink = () => {
        const form = el('form', 'hc-setter-link'), url = Object.assign(el('input', 'st-field'), { type: 'url', placeholder: 'https://…', dir: 'ltr', inputMode: 'url', autocapitalize: 'off', spellcheck: false }), ok = el('button', 'btn btn-secondary', 'ضعها');
        url.setAttribute('aria-label', 'رابط الصورة');
        ok.type = 'submit';
        form.onsubmit = (e) => { e.preventDefault(); if (url.value.trim()) void take(() => artFromLink(url.value)); };
        form.append(url, ok);
        more.replaceChildren(form);
        url.focus?.({ preventScroll: true });
      };
      const fromWorks = async () => {
        if (!f.parts.length) return toast('اختر كتالوجًا أولًا، فتظهر صور أعماله هنا.');
        const grid = el('div', 'hc-picks');
        grid.append(...Array.from({ length: 4 }, () => el('i', 'hc-pick-wait')));
        more.replaceChildren(grid);
        const arts = await artsOf(pages());
        if (!grid.isConnected) return;
        if (!arts.length) return void more.replaceChildren(el('p', 'st-note', 'لا صور لأعماله الآن.'));
        grid.replaceChildren(...arts.slice(0, 12).map((x) => { const b = el('button', 'hc-pick'); b.type = 'button'; b.setAttribute('aria-label', x.title); b.append(Object.assign(new Image(), { src: x.src, alt: '', loading: 'lazy', referrerPolicy: 'no-referrer' })); b.onclick = () => { setArt({ src: x.src, kind: 'image', from: 'work' }); more.replaceChildren(); }; return b; }));
      };
      const acts = el('div', 'hc-edit-acts');
      acts.setAttribute('role', 'group');
      acts.setAttribute('aria-label', 'صورة المجلد');
      acts.append(button('hs-do', 'صورة من جهازك', () => file.click(), 'upload'), button('hs-do', 'برابط', byLink, 'globe'), button('hs-do', 'من أعماله', () => void fromWorks(), 'image'), file);

      // طريقة العرض
      const views = el('div', 'hs-scope-row'), all = el('button', 'hs-pick');
      views.setAttribute('role', 'radiogroup');
      views.setAttribute('aria-label', 'طريقة العرض');
      const paintViews = () => {
        views.replaceChildren(...Object.entries(VIEWS).map(([id, label]) => { const b = el('button', `hs-scope-opt${f.view === id ? ' is-on' : ''}`); b.type = 'button'; b.setAttribute('role', 'radio'); b.setAttribute('aria-checked', String(f.view === id)); b.append(el('strong', null, label), el('small', null, VIEW_NOTES[id])); b.onclick = () => { f.view = id; paintViews(); }; return b; }));
        all.hidden = f.view !== 'tabs';
        all.setAttribute('aria-pressed', String(f.all));
        const text = el('span', 'hs-text'), mark = el('span', 'hs-plus');
        text.append(el('strong', null, 'تبويب «الكل»'), el('small', null, 'يجمع كتالوجاته في قائمة واحدة'));
        mark.innerHTML = f.all ? glyph('check', { size: 20 }) : '';
        all.replaceChildren(text, mark);
      };
      all.type = 'button';
      all.onclick = () => { f.all = !f.all; paintViews(); };
      paintViews();

      // كتالوجاته: ما اختاره بترتيبه يسحبه حيث يشاء (المالك، 31 ديسمبر 2026)، ثم ما يُضاف: من إضافاته أولًا، ثم قوائم فانتارا
      const count = el('h3', null), order = el('div', 'hc-order'), pickHead = el('h3', null), list = el('div', 'hc-setter-list');
      const own = ownChoices(section, { genreAr, shelves });
      const plain = own.lists.filter((c) => !c.group), kinds = MANGA_GROUPS.map(([id, title]) => [title, own.lists.filter((c) => c.group === id)]);
      const mine = [['قوائم جاهزة', plain], ...kinds, ['من مكتبتك', own.shelves], ['التصنيفات', own.genres]].flatMap(([from, items]) => items.map((c) => ({ from, title: c.title, note: c.note ?? 'مانجا', part: { spec: c.spec, title: c.title } })));
      const theirs = choices.map((c) => ({ from: c.addonName, title: c.title, note: KIND[c.type] ?? c.type, part: { addonKey: c.addonKey, type: c.type, id: c.id, key: c.key, world: c.world, title: c.title, name: c.title } }));
      let word = '', open = !theirs.length;
      const known = new Map([...theirs, ...mine].map((c) => [markOf(c.part), c]));
      const paintOrder = () => {
        count.hidden = order.hidden = !f.parts.length;
        count.textContent = `كتالوجاته بالترتيب (${f.parts.length})`;
        pickHead.textContent = f.parts.length ? 'أضف إليها' : 'الكتالوجات';
        const rows = () => [...order.querySelectorAll('.tn-item')];
        order.replaceChildren(...f.parts.map((p) => {
          const c = known.get(markOf(p)), item = el('div', 'tn-item'), text = el('span', 'tn-own-text'), t = el('strong', null, p.name ?? p.title), off = el('button', 'tn-off'), grip = gripOf(p.title);
          t.dir = 'auto';
          text.append(t, el('small', null, c ? [c.from, c.note].filter(Boolean).join(' · ') : 'إضافته غير مثبّتة أو موقوفة'));
          off.type = 'button';
          off.setAttribute('aria-label', `احذف ${p.title}`);
          off.innerHTML = glyph('close', { size: 18 });
          off.onclick = () => { f.parts = f.parts.filter((x) => x !== p); paintList(); ready(); };
          item.append(grip, text, off);
          sortable(order, { handle: grip, item, items: rows, scroller: sheet, drop: (from, to) => { f.parts = moved(f.parts, from, to); paintList(); rows()[to]?.querySelector('.hs-grip').focus({ preventScroll: true }); } });
          return item;
        }));
      };
      const paintList = () => {
        paintOrder();
        const at = new Map(f.parts.map((p, i) => [markOf(p), i + 1]));
        const buttons = new Map();
        const has = (c) => !word || `${c.title} ${c.from} ${c.note}`.toLowerCase().includes(word);
        const groups = Map.groupBy ? Map.groupBy([...theirs, ...(open || word ? mine : [])].filter(has), (c) => c.from) : [...theirs, ...(open || word ? mine : [])].filter(has).reduce((m, c) => m.set(c.from, [...(m.get(c.from) ?? []), c]), new Map());
        const nodes = [];
        for (const [from, items] of groups) {
          const h = el('h4', null, from);
          h.dir = 'auto';
          nodes.push(h, ...items.map((c) => {
            const n = at.get(markOf(c.part)), b = el('button', 'hs-pick'), text = el('span', 'hs-text'), t = el('strong', null, c.title), mark = el('span', 'hs-plus');
            b.type = 'button';
            b.setAttribute('aria-pressed', String(Boolean(n)));
            t.dir = 'auto';
            text.append(t, el('small', null, c.note));
            // رقمه ترتيبه في الصفحة
            if (n) mark.textContent = String(n); else mark.innerHTML = glyph('plus', { size: 20 });
            b.append(text, mark);
            b.onclick = () => {
              const key = markOf(c.part);
              if (n) f.parts = f.parts.filter((p) => markOf(p) !== key);
              else if (f.parts.length >= MAX_PARTS) return toast(`الحد ${MAX_PARTS} كتالوجًا في المجلد.`);
              else f.parts.push(c.part);
              // القائمة فوقه طالت أو قصرت صفًا: يبقى ما تحت إصبعه في مكانه
              const top = (x) => x?.getBoundingClientRect?.().top ?? 0, was = top(b);
              sheet.scrollTop += top(paintList().get(key)) - was;
              ready();
            };
            buttons.set(markOf(c.part), b);
            return b;
          }));
        }
        if (!groups.size) nodes.push(el('p', 'st-note', 'لا كتالوج بهذا الاسم.'));
        if (!open && !word) nodes.push(button('tn-add', 'قوائم وتصنيفات من فانتارا', () => { open = true; paintList(); }, 'plus'));
        list.replaceChildren(...nodes);
        return buttons;
      };
      const find = theirs.length + mine.length > 12 ? field('ابحث في الكتالوجات', '', 60, (v) => { word = v.trim().toLowerCase(); paintList(); }) : null;
      paintList();

      const go = button('btn btn-primary btn-block', 'تم', () => {
        // بلا صورة: أول أعماله. وصورة من هذا الجهاز لا توجد على أجهزته الأخرى، فيكون معها بديل من أعماله
        if (!f.art?.src || (f.art.src.startsWith('local:') && !f.art.alt)) f.finding = artsOf(pages()).then(([x]) => {
          if (!x) return;
          if (f.art?.src) return void (f.art = { ...f.art, alt: x.src });
          f.art = { src: x.src, kind: 'image', from: 'work' };
          // صورتها وحدها تُرسم: إعادة رسم الورقة كانت تقطع عليه كتابة اسم المجموعة
          const tile = [...root.querySelectorAll('.hc-folders .hc-tile')].find((n) => n.dataset.folder === f.id);
          if (tile) paintArt(tile.querySelector('.hc-art'), f.art);
        }, () => {});
        const i = draft.folders.findIndex((x) => x.id === f.id);
        if (i < 0) draft.folders.push(f); else draft.folders[i] = f;
        front();
      });
      function ready() { go.disabled = !f.title.trim() || !f.parts.length; }
      ready();
      const tidy = el('div', 'hc-edit-acts');
      if (was) tidy.append(button('hs-do', 'احذف المجلد', () => { draft.folders = draft.folders.filter((x) => x.id !== f.id); front(); }, 'trash'));
      show([head, demo, name, acts, more, el('h3', null, 'طريقة العرض'), views, all, count, order, pickHead, theirs.length ? null : el('p', 'st-note', 'ثبّت إضافة Stremio فيها كتالوجات (مثل AIOMetadata أو Anime Catalogs)، فتظهر كلها هنا.'), find, list, was ? tidy : null, foot(go)]);
    }

    /** صور من أول كتالوجاته: العريض أولًا. */
    async function artsOf(pages) {
      const lists = await Promise.all(pages.slice(0, 3).map((p) => firstOf(p, getRuntime).catch(() => [])));
      const seen = new Set();
      return lists.flat().map((x) => ({ src: x.wide ?? x.cover, title: x.title, wide: Boolean(x.wide) })).filter((x) => /^https:/.test(x.src ?? '') && !seen.has(x.src) && seen.add(x.src)).sort((a, b) => b.wide - a.wide);
    }
    front();
    sheet.append(root);
  });
}
