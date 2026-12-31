/**
 * إدارة المساحة: كم يأخذ VANTARA من الجوال، مقسومًا بفئات بأسمائها وأحجامها وما يحدث لو حُذفت كل واحدة.
 * لا يُحذف شيء إلا ما تختاره بعد أن ترى اسمه وحجمه وأثره، والكاش وحده محدد مسبقًا. التحميلات والإضافات تُعرض
 * بحجمها وتُدار من أماكنها (لا تُحذف من هنا بالخطأ).
 *
 * الأرقام من المحرك الأصلي (`VantaraStorage.report`)، وفصول المانجا المحمّلة من مخزن التنزيلات نفسه.
 */

import { glyph } from './icons.js';
import { formatBytes } from '../lib/downloads/units.js';

/** الجسر الأصلي، أو null (الويب وويندوز: المتصفح يقدّر المساحة وحده). */
export function storagePlugin(g = globalThis) {
  return g?.Capacitor?.Plugins?.VantaraStorage ?? null;
}

/** ما يُحدَّد مسبقًا: الكاش وحده، غير الفارغ، وغير المشغول بمشغّل مفتوح. */
export function preselected(kinds) {
  return new Set((kinds ?? []).filter((k) => k.cache && k.deletable && !k.busy && k.bytes > 0).map((k) => k.id));
}

/** مجموع ما سيُحذف من المحدد. */
export function selectedBytes(kinds, ids) {
  return (kinds ?? []).filter((k) => ids.has(k.id) && k.deletable).reduce((n, k) => n + (Number(k.bytes) || 0), 0);
}

/** أقسام شريط المساحة في صفحة الإعدادات. المانجا المحمّلة داخل «بيانات التطبيق» عند المحرك، فتُطرح من «غيره». */
export function breakdown({ kinds = [], appTotal = 0, manga = 0 } = {}) {
  const of = (pick) => kinds.filter(pick).reduce((n, k) => n + (Number(k.bytes) || 0), 0);
  const downloads = of((k) => k.id === 'videoDownloads') + (Number(manga) || 0);
  const translation = of((k) => TRANSLATION.has(k.id));
  const temp = of((k) => k.cache && k.deletable && !TRANSLATION.has(k.id));
  const total = Math.max(Number(appTotal) || 0, downloads + translation + temp);
  return { total, downloads, temp, translation, other: total - downloads - translation - temp };
}

/** المحدَّد مسبقًا في صفحة الإعدادات: الكاش، إلا صفحات الترجمة (إعادتها تحتاج ترجمة من جديد؛ كما في التصميم). */
export function pageDefaults(kinds) {
  return preselected((kinds ?? []).filter((k) => k.id !== 'translatedPages'));
}

const TRANSLATION = new Set(['translationModels', 'translatedPages']);
const ICONS = { torrentStreams: 'play', playerCache: 'play', mangaPages: 'manga', webCache: 'palette', updates: 'refresh', translatedPages: 'manga', videoDownloads: 'downloads', covers: 'library', translationModels: 'manga', savedClips: 'bookmark', extensions: 'puzzle' };

/**
 * @param {{ el: Function, openSheet: Function, closeSheet: Function, toast: Function,
 *   mangaBytes?: () => Promise<number>, openDownloads?: () => void }} deps
 */
export function createStorageView(deps) {
  const { el, openSheet, closeSheet, toast } = deps;
  const ltr = (text, cls) => {
    const s = el('span', cls ?? null, text);
    s.dir = 'ltr';
    return s;
  };

  async function load() {
    const plugin = storagePlugin();
    const manga = await Promise.resolve(deps.mangaBytes?.()).catch(() => 0) ?? 0;
    if (!plugin) {
      let usage = null;
      let quota = null;
      try {
        const est = await navigator.storage?.estimate?.();
        usage = est?.usage ?? null;
        quota = est?.quota ?? null;
      } catch { /* تقدير اختياري */ }
      return { native: false, deviceTotal: quota, deviceFree: quota != null && usage != null ? quota - usage : null, appTotal: usage, kinds: [], manga };
    }
    const r = await plugin.report();
    return { native: true, ...r, kinds: r.kinds ?? [], manga };
  }

  async function open() {
    // الورقة تفتح مع الضغطة، والأرقام تصلها: قراءة الملفات قد تأخذ ثواني، وكان الزر يسكت طوالها
    openSheet((body) => {
      body.classList.add('st-sheet');
      const wait = el('p', 'st-note', 'نقرأ ما يشغله التطبيق…');
      wait.setAttribute('role', 'status');
      body.append(el('h3', null, 'إدارة المساحة'), wait);
      void load().then((data) => { wait.remove(); fill(body, data); }).catch((e) => { wait.textContent = `تعذّر قراءة المساحة: ${e?.message ?? e}`; });
    });
  }
  function fill(body, data) {
      const ids = preselected(data.kinds);
      body.append(deviceBar(data));
      const list = el('div', 'st-list');
      const footer = el('div', 'st-footer');
      const summary = el('p', 'st-summary');
      const go = el('button', 'btn btn-danger st-go');
      go.type = 'button';
      let armed = false;
      const paint = () => {
        const bytes = selectedBytes(data.kinds, ids);
        const names = data.kinds.filter((k) => ids.has(k.id)).map((k) => k.label);
        summary.replaceChildren();
        if (names.length) {
          summary.append(el('span', null, 'سيُحذف: '), el('b', null, names.join('، ')));
          if (bytes > 0) summary.append(el('span', null, ' — يتحرر '), ltr(formatBytes(bytes)));
        } else summary.append(el('span', null, 'اختر ما تريد حذفه. لا يُحذف شيء دون اختيارك.'));
        armed = false;
        go.disabled = !names.length;
        go.replaceChildren(el('span', null, 'احذف المحدد'));
        if (names.length && bytes > 0) go.append(el('span', null, ' · '), ltr(formatBytes(bytes)));
      };
      for (const k of data.kinds.filter((x) => x.deletable)) list.append(kindRow(k, ids, paint));
      // ما يُدار من مكانه: يُعرض حجمه ليعرف المستخدم أين ذهبت المساحة
      const managed = el('div', 'st-managed');
      managed.append(el('h4', null, 'يُدار من مكانه'));
      if (data.manga > 0) managed.append(infoRow('فصول المانجا المحمّلة', data.manga, 'من «التحميلات» ← «على الجهاز»', deps.openDownloads));
      for (const k of data.kinds.filter((x) => !x.deletable && x.bytes > 0)) managed.append(infoRow(k.label, k.bytes, k.effect, k.id === 'videoDownloads' ? deps.openDownloads : null));
      if (data.other > 0) managed.append(infoRow('بيانات التطبيق', data.other, 'حسابك ومكتبتك وإعداداتك وواجهة التطبيق. لا تُحذف من هنا.'));
      go.onclick = async () => {
        // ضغطتان: الأولى تعرض ما سيُحذف في الزر نفسه، والثانية تحذف
        if (!armed) {
          armed = true;
          go.replaceChildren(el('span', null, `اضغط مرة أخرى لتأكيد حذف ${ids.size === 1 ? 'فئة واحدة' : `${ids.size} فئات`}`));
          return;
        }
        go.disabled = true;
        try {
          const r = await storagePlugin()?.clear({ ids: [...ids] });
          const freed = formatBytes(r?.freed ?? 0);
          const skipped = (r?.skipped ?? []).map((s) => s.reason).filter(Boolean);
          closeSheet();
          toast(skipped.length ? `${freed ? `تحرر ${freed}. ` : ''}${skipped[0]}` : freed ? `تحرر ${freed}` : 'حُذف');
        } catch (e) {
          go.disabled = false;
          toast(`تعذّر الحذف: ${e?.message ?? e}`);
        }
      };
      footer.append(summary, go);
      if (data.native) body.append(list);
      body.append(managed);
      if (data.native) body.append(footer);
      else body.append(el('p', 'st-note', 'تفاصيل المساحة وحذف الكاش في تطبيق Android.'));
      paint();
  }

  function deviceBar(data) {
    const box = el('div', 'st-device');
    const total = Number(data.deviceTotal) || 0;
    const free = Number(data.deviceFree) || 0;
    const app = Number(data.appTotal) || 0;
    const bar = el('div', 'st-bar');
    bar.setAttribute('role', 'img');
    if (total > 0) {
      const used = Math.max(0, total - free - app);
      const seg = (cls, v) => { const i = el('i', cls); i.style.flexGrow = String(Math.max(v, 0)); return i; };
      bar.append(seg('st-bar-app', app), seg('st-bar-other', used), seg('st-bar-free', free));
      bar.setAttribute('aria-label', `VANTARA ${formatBytes(app)}، متاح ${formatBytes(free)} من ${formatBytes(total)}`);
    }
    const legend = el('div', 'st-legend');
    const item = (cls, label, v) => {
      const p = el('p', `st-legend-item ${cls}`);
      p.append(el('i'), el('span', null, label), ltr(formatBytes(v) ?? '—'));
      return p;
    };
    legend.append(item('st-bar-app', 'VANTARA', app));
    if (total > 0) legend.append(item('st-bar-other', 'تطبيقات وملفات أخرى', Math.max(0, total - free - app)), item('st-bar-free', 'متاح', free));
    box.append(bar, legend);
    return box;
  }

  function kindRow(k, ids, paint) {
    const row = el('label', `st-row${k.busy ? ' is-busy' : ''}`);
    const box = el('input');
    box.type = 'checkbox';
    box.checked = ids.has(k.id);
    box.disabled = Boolean(k.busy) || !(k.bytes > 0);
    box.onchange = () => {
      if (box.checked) ids.add(k.id); else ids.delete(k.id);
      paint();
    };
    const text = el('div', 'st-row-text');
    const head = el('div', 'st-row-head');
    head.append(el('b', null, k.label), ltr(formatBytes(k.bytes) ?? '0 B', 'st-size'));
    text.append(head, el('span', 'st-effect', k.busy ? 'المشغّل مفتوح الآن؛ أغلقه ثم احذف.' : k.effect));
    row.append(box, text);
    return row;
  }

  function infoRow(label, bytes, effect, go) {
    const row = el(go ? 'button' : 'div', 'st-row st-row--info');
    if (go) {
      row.type = 'button';
      row.onclick = () => { closeSheet(); go(); };
    }
    const text = el('div', 'st-row-text');
    const head = el('div', 'st-row-head');
    head.append(el('b', null, label), ltr(formatBytes(bytes) ?? '0 B', 'st-size'));
    text.append(head, el('span', 'st-effect', effect));
    row.append(text);
    if (go) {
      const arrow = el('span', 'st-go-arrow');
      arrow.innerHTML = glyph('chevron', { size: 18 });
      row.append(arrow);
    }
    return row;
  }

  /**
   * الصفحة داخل الإعدادات (التصميم المعتمد docs/brand/settings): المجموع بأقسامه، ثم المؤقت بدوائر اختيار، ثم
   * المحفوظ. `manage`: ما يُفتح من صفوف المحفوظ. صفحات الترجمة لا تُحدَّد مسبقًا هنا (كما في التصميم).
   */
  async function mount(host, { manage = {} } = {}) {
    const page = el('div', 'sp');
    page.append(el('p', 'settings-note', 'يحسب المساحة…'));
    host.append(page);
    let data;
    try {
      data = await load();
    } catch (e) {
      page.replaceChildren(el('p', 'settings-note', `تعذّر قراءة المساحة: ${e?.message ?? e}`), keptList([], manage));
      return;
    }
    if (!page.isConnected) return; // غادر الصفحة قبل أن يُحسب
    const main = el('div', 'sp-main');
    const side = el('div', 'sp-side');
    main.append(totalCard(data), ...temporary(data, () => { page.remove(); void mount(host, { manage }); }));
    side.append(heading('محفوظ لك'), keptList(data.kinds, manage, data.manga));
    const grid = el('div', 'sp-grid');
    grid.append(main, side);
    page.replaceChildren(grid);
  }

  const heading = (text) => {
    const head = el('div', 'settings-group-label settings-sublabel');
    head.append(el('span', 'settings-title', text));
    return head;
  };

  function totalCard(data) {
    const b = breakdown(data);
    const card = el('div', 'sp-total');
    const big = ltr(formatBytes(b.total), 'sp-big');
    const bar = el('div', 'sp-bar');
    const legend = el('div', 'sp-legend');
    bar.setAttribute('aria-hidden', 'true');
    for (const [cls, label, bytes] of [['is-downloads', 'التحميلات', b.downloads], ['is-temp', 'مؤقت يُحذف', b.temp], ['is-translation', 'الترجمة', b.translation], ['is-other', 'غيره', b.other]]) {
      const seg = el('i', cls);
      seg.style.flexGrow = String(bytes);
      if (bytes > 0) bar.append(seg);
      const item = el('p', `sp-legend-item ${cls}`);
      item.append(el('i'), el('span', null, label), ltr(formatBytes(bytes), 'sp-legend-size'));
      legend.append(item);
    }
    card.append(big, el('small', null, 'يأخذها VANTARA من جوالك'), bar, legend);
    return card;
  }

  function temporary(data, reload) {
    const kinds = data.kinds.filter((k) => k.cache && k.deletable);
    const ids = pageDefaults(kinds);
    const list = el('div', 'settings-list');
    const go = el('button', 'sp-cta');
    go.type = 'button';
    let armed = false;
    const paint = () => {
      armed = false;
      const bytes = selectedBytes(kinds, ids);
      go.disabled = !ids.size;
      go.replaceChildren(el('span', null, 'احذف المحدد'));
      if (bytes > 0) go.append(el('span', null, ' · '), ltr(formatBytes(bytes)));
    };
    for (const k of kinds) {
      const row = el('label', `setting sp-row${k.busy ? ' is-busy' : ''}`);
      row.dataset.kind = k.id;
      row.innerHTML = glyph(ICONS[k.id] ?? 'info');
      const text = el('div');
      text.append(el('strong', null, k.label), el('small', null, k.busy ? 'المشغّل مفتوح الآن؛ أغلقه ثم احذف.' : k.effect));
      const box = el('input', 'sp-check');
      box.type = 'checkbox';
      box.checked = ids.has(k.id);
      box.disabled = Boolean(k.busy) || !(k.bytes > 0);
      box.onchange = () => {
        if (box.checked) ids.add(k.id); else ids.delete(k.id);
        paint();
      };
      row.append(text, ltr(formatBytes(k.bytes) ?? '0 B', 'value'), box);
      list.append(row);
    }
    go.onclick = async () => {
      // ضغطتان كما في الورقة: الأولى تسأل في الزر نفسه، والثانية تحذف
      if (!armed) {
        armed = true;
        go.replaceChildren(el('span', null, `اضغط مرة أخرى لتأكيد حذف ${ids.size === 1 ? 'فئة واحدة' : `${ids.size} فئات`}`));
        return;
      }
      go.disabled = true;
      try {
        const r = await storagePlugin()?.clear({ ids: [...ids] });
        const freed = formatBytes(r?.freed ?? 0);
        const skipped = (r?.skipped ?? []).map((s) => s.reason).filter(Boolean);
        toast(skipped.length ? `${freed ? `تحرر ${freed}. ` : ''}${skipped[0]}` : freed ? `تحرر ${freed}` : 'حُذف');
        reload();
      } catch (e) {
        paint();
        toast(`تعذّر الحذف: ${e?.message ?? e}`);
      }
    };
    paint();
    return [heading('مؤقت: يُحذف بأمان'), list, go];
  }

  function keptList(kinds, manage, manga = 0) {
    const list = el('div', 'settings-list sp-kept');
    const add = (id, title, sub, bytes, run) => {
      const row = el(run ? 'button' : 'div', 'setting');
      row.dataset.kind = id;
      if (run) { row.type = 'button'; row.onclick = run; }
      row.innerHTML = glyph(ICONS[id] ?? 'downloads');
      const text = el('div');
      text.append(el('strong', null, title), el('small', null, sub));
      row.append(text);
      if (bytes != null) row.append(ltr(formatBytes(bytes) ?? '0 B', 'value'));
      if (run) row.insertAdjacentHTML('beforeend', glyph('chevron', { cls: 'icon chev' }));
      list.append(row);
    };
    const size = (id) => kinds.find((k) => k.id === id)?.bytes ?? (kinds.length ? 0 : null);
    add('videoDownloads', 'الحلقات والأفلام المحمّلة', 'تُدار من «التحميلات»', size('videoDownloads'), manage.videoDownloads);
    if (manga > 0) add('mangaDownloads', 'فصول المانجا المحمّلة', 'تُدار من «التحميلات»', manga, manage.videoDownloads);
    if (!kinds.length) return list;
    add('covers', 'أغلفة المكتبة المحفوظة', 'تُعرض بها مكتبتك بلا إنترنت', size('covers'));
    add('translationModels', 'نماذج الترجمة المحلية', 'تُدار من «التشغيل والقراءة»', size('translationModels'), manage.translationModels);
    add('savedClips', 'المقاطع المحفوظة', 'مقاطع حفظتها من المشغّل', size('savedClips'));
    add('extensions', 'الإضافات والمصادر', 'تُدار من «الإضافات»', size('extensions'), manage.extensions);
    return list;
  }

  return { open, mount };
}
