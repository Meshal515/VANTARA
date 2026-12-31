// صفوف كتالوجات الإضافات في رئيسيات السينما والأنمي والموحدة: بعد كل الأقسام، أو حيث رتّبها المستخدم. اختيارها وترتيبها في «رئيسيتي»
// (settings/home-studio.js). البيانات والحفظ في
// lib/addon-rows.js. مطفأة افتراضيًا: بلا اختيار لا يُضاف عنصر للرئيسية ولا يُطلب شيء من أي إضافة.
import { loadAddonRows, readAddonRows } from '../../lib/addon-rows.js';

const FRESH_MS = 30 * 60_000;
const NOTES = {
  empty: 'لم ترسل الإضافة أعمالًا لهذا الكتالوج.',
  unsupported: 'أعمال هذا الكتالوج بلا رقم نعرفه، فما تنفتح صفحاتها هنا.',
  failed: 'تعذّر الوصول إلى الإضافة.',
};

/** مفتاح الكتالوج `[إضافة، نوع، معرّف]`: نوعه يُعرف قبل أن ترد الإضافة. */
const kindOf = (key) => { try { return JSON.parse(key)[1]; } catch { return null; } };

export function createAddonRowsHome(ctx) {
  const { account, el, getRuntime, posterCard, rail, shaped = null, section = 'cinema', stripClass = 'cn-strip' } = ctx;
  // live: button
  let cache = { key: '', at: 0, rows: new Map() };
  let controller = null;
  let watcher = null;
  /** ترتيب المستخدم وأسماؤه وأشكاله (home-layout.js)، من آخر رسم للرئيسية. */
  let plan = null;

  function stop() {
    controller?.abort();
    controller = null;
    watcher?.disconnect();
    watcher = null;
  }

  function skeleton() {
    const s = el('section', 'cn-rail cn-addon-row');
    s.setAttribute('aria-hidden', 'true');
    const strip = el('div', 'cn-strip');
    strip.dataset.shelf = 'cover';
    for (let i = 0; i < 4; i += 1) strip.append(el('div', 'cn-skel cn-skel-poster'));
    s.append(el('div', 'cn-skel cn-skel-line short'), strip);
    return s;
  }

  function rowNode(row, retry) {
    const sub = row.addonName && row.addonName !== row.title ? row.addonName : undefined;
    const title = plan?.title(row.key, row.title) ?? row.title;
    const items = row.state === 'ready' ? row.items : [];
    const node = shaped && plan ? shaped(plan.shape(row.key), title, items, { sub }) : rail(title, items, posterCard, { sub });
    node.classList.add('cn-addon-row');
    if (row.state !== 'ready') {
      const note = el('p', 'cn-note', NOTES[row.state] ?? NOTES.failed);
      if (row.state === 'failed') note.append(' ', ctx.button('cn-link', 'أعد المحاولة', retry));
      node.querySelector(`.${stripClass}`).replaceWith(note);
    }
    return node;
  }

  /**
   * يعيد حاوية الصفوف، أو null إن لم يختر المستخدم شيئًا (فتبقى الرئيسية كما هي حرفيًا). `split`: كل صف في حاويته، ليأخذ
   * مكانه بين الأقسام كما رتّبه المستخدم؛ يعيد [[المفتاح، الحاوية]].
   */
  function mount(wants, { layout = null, split = false } = {}) {
    stop();
    plan = layout;
    const who = account();
    const chosen = readAddonRows(who, undefined, section);
    if (!chosen.length) return null;
    // ما اختاره بلاطة لا يُطلب من إضافته حتى يفتحه (home-catalogs.js)
    const keys = chosen.filter((k) => wants(kindOf(k)) && plan?.shape(k) !== 'tile');
    if (!keys.length) return null;
    const stamp = `${who ?? ''}|${chosen.join()}`;
    if (cache.key !== stamp) cache = { key: stamp, at: 0, rows: new Map() };
    const mine = cache;
    const slots = new Map(keys.map((k) => [k, skeleton()]));
    const boxes = split ? keys.map((k) => { const b = el('div', 'cn-addon-rows'); b.append(slots.get(k)); return b; }) : [el('div', 'cn-addon-rows')];
    if (!split) boxes[0].append(...slots.values());
    const put = (key, node) => { node.dataset.row = key; slots.get(key)?.replaceWith(node); slots.set(key, node); };
    const drop = (key) => { const node = slots.get(key); if (split) node?.parentElement?.remove(); else node?.remove(); };
    const paint = (row) => { if (slots.has(row.key)) put(row.key, rowNode(row, () => { mine.at = 0; put(row.key, skeleton()); void load(); })); };
    for (const key of keys) if (mine.rows.has(key)) paint(mine.rows.get(key));

    async function load() {
      if (controller || Date.now() - mine.at < FRESH_MS) return;
      const own = (controller = new AbortController());
      try {
        const runtime = await getRuntime();
        const rows = await loadAddonRows({ runtime, account: who, section, signal: own.signal, onRow: (row) => { mine.rows.set(row.key, row); paint(row); } });
        if (own.signal.aborted) return;
        // إضافة أُزيلت أو أُوقفت: صفّها يختفي، واختياره محفوظ حتى تعود
        const got = new Set(rows.map((r) => r.key));
        for (const key of keys) if (!got.has(key)) { mine.rows.delete(key); drop(key); }
        // ما تعذّر يُطلب في المرة القادمة، ولا يُحفظ فشله نصف ساعة
        mine.at = rows.some((r) => r.state === 'failed') ? 0 : Date.now();
      } catch {
        if (!own.signal.aborted) for (const key of keys) if (!mine.rows.has(key)) drop(key);
      } finally { if (controller === own) controller = null; }
    }

    // آخر الرئيسية: لا يُطلب شيء حتى تقترب منها، ومغادرة الصفحة أو الابتعاد عنها يلغي ما لم يصل
    if (typeof IntersectionObserver === 'function') {
      const near = new Set();
      watcher = new IntersectionObserver((entries) => {
        for (const e of entries) near[e.isIntersecting ? 'add' : 'delete'](e.target ?? boxes[0]);
        if (near.size) void load();
        else { controller?.abort(); controller = null; }
      }, { rootMargin: '700px 0px' });
      for (const b of boxes) watcher.observe(b);
    } else void load();
    return split ? keys.map((k, i) => [k, boxes[i]]) : boxes[0];
  }

  const heroes = new Map();
  /** أعمال البنر حين يختار المستخدم كتالوج إضافة مصدرًا له: المحفوظ فورًا، وإلا يُطلب مرة ثم `redraw`. */
  function heroItems(key, redraw) {
    const known = heroes.get(key) ?? (ctx.heroReady ? null : cache.rows.get(key));
    if (known?.items?.length) return known.items;
    if (heroes.has(key)) return null;
    heroes.set(key, null);
    void (async () => {
      try {
        const [row] = await loadAddonRows({ runtime: await getRuntime(), account: account(), section, keys: [key] });
        const items = row?.items?.length ? await (ctx.heroReady?.(row.items) ?? row.items) : [];
        if (items.length) { heroes.set(key, { ...row, items }); redraw(); }
      } catch { /* الإضافة لم ترد: البنر المصمّم يبقى */ }
    })();
    return null;
  }

  return { heroItems, mount, stop };
}
