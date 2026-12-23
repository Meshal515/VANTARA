// صفوف كتالوجات الإضافات: اختيارها في الإعدادات، وعرضها في رئيسية السينما بعد كل الأقسام. البيانات والحفظ في
// lib/addon-rows.js. مطفأة افتراضيًا: بلا اختيار لا يُضاف عنصر للرئيسية ولا يُطلب شيء من أي إضافة.
import { catalogChoices, loadAddonRows, MAX_ADDON_ROWS, readAddonRows, writeAddonRows } from '../../lib/addon-rows.js';

const FRESH_MS = 30 * 60_000;
const KIND = { movie: 'أفلام', series: 'مسلسلات' };
const NOTES = {
  empty: 'الإضافة ما أرسلت أعمالًا لهذا الكتالوج.',
  unsupported: 'أعمال هذا الكتالوج بلا رقم IMDb، فما تنفتح صفحاتها هنا.',
  failed: 'تعذّر الوصول إلى الإضافة.',
};

/** مفتاح الكتالوج `[إضافة، نوع، معرّف]`: نوعه يُعرف قبل أن ترد الإضافة. */
const kindOf = (key) => { try { return JSON.parse(key)[1]; } catch { return null; } };

export function createAddonRowsHome(ctx) {
  const { account, el, getRuntime, posterCard, rail } = ctx;
  // live: button
  let cache = { key: '', at: 0, rows: new Map() };
  let controller = null;
  let watcher = null;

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
    for (let i = 0; i < 4; i += 1) strip.append(el('div', 'cn-skel cn-skel-poster'));
    s.append(el('div', 'cn-skel cn-skel-line short'), strip);
    return s;
  }

  function rowNode(row, retry) {
    const sub = row.addonName && row.addonName !== row.title ? row.addonName : undefined;
    const node = rail(row.title, row.state === 'ready' ? row.items : [], posterCard, { sub });
    node.classList.add('cn-addon-row');
    if (row.state !== 'ready') {
      const note = el('p', 'cn-note', NOTES[row.state] ?? NOTES.failed);
      if (row.state === 'failed') note.append(' ', ctx.button('cn-link', 'أعد المحاولة', retry));
      node.querySelector('.cn-strip').replaceWith(note);
    }
    return node;
  }

  /** يعيد حاوية الصفوف، أو null إن لم يختر المستخدم شيئًا (فتبقى الرئيسية كما هي حرفيًا). */
  function mount(wants) {
    stop();
    const who = account();
    const chosen = readAddonRows(who);
    if (!chosen.length) return null;
    const keys = chosen.filter((k) => wants(kindOf(k)));
    if (!keys.length) return null;
    const stamp = `${who ?? ''}|${chosen.join()}`;
    if (cache.key !== stamp) cache = { key: stamp, at: 0, rows: new Map() };
    const mine = cache;
    const box = el('div', 'cn-addon-rows');
    const slots = new Map(keys.map((k) => [k, skeleton()]));
    box.append(...slots.values());
    const put = (key, node) => { slots.get(key)?.replaceWith(node); slots.set(key, node); };
    const paint = (row) => { if (slots.has(row.key)) put(row.key, rowNode(row, () => { mine.at = 0; put(row.key, skeleton()); void load(); })); };
    for (const key of keys) if (mine.rows.has(key)) paint(mine.rows.get(key));

    async function load() {
      if (controller || Date.now() - mine.at < FRESH_MS) return;
      const own = (controller = new AbortController());
      try {
        const runtime = await getRuntime();
        const rows = await loadAddonRows({ runtime, account: who, signal: own.signal, onRow: (row) => { mine.rows.set(row.key, row); paint(row); } });
        if (own.signal.aborted) return;
        // إضافة أُزيلت أو أُوقفت: صفّها يختفي، واختياره محفوظ حتى تعود
        const got = new Set(rows.map((r) => r.key));
        for (const key of keys) if (!got.has(key)) { mine.rows.delete(key); slots.get(key)?.remove(); }
        // ما تعذّر يُطلب في المرة القادمة، ولا يُحفظ فشله نصف ساعة
        mine.at = rows.some((r) => r.state === 'failed') ? 0 : Date.now();
      } catch {
        if (!own.signal.aborted) for (const key of keys) if (!mine.rows.has(key)) slots.get(key)?.remove();
      } finally { if (controller === own) controller = null; }
    }

    // آخر الرئيسية: لا يُطلب شيء حتى تقترب منها، ومغادرة الصفحة أو الابتعاد عنها يلغي ما لم يصل
    if (typeof IntersectionObserver === 'function') {
      watcher = new IntersectionObserver((entries) => {
        if (entries.at(-1).isIntersecting) void load();
        else { controller?.abort(); controller = null; }
      }, { rootMargin: '700px 0px' });
      watcher.observe(box);
    } else void load();
    return box;
  }

  return { mount, stop };
}

/** قسم «صفوف الإضافات» في الإعدادات: مفتاح لكل كتالوج، بترتيب الاختيار. */
export async function renderAddonRowsSetting(host, { account, el, getRuntime, onChange, toast, toggle }) {
  let choices = [];
  try {
    const runtime = await getRuntime();
    await runtime.ready;
    choices = catalogChoices(runtime.registry.list());
  } catch { /* بلا محرك إضافات (المتصفح): تظهر الجملة أدناه */ }
  if (!host.isConnected) return;
  if (!choices.length) {
    host.replaceChildren(el('p', 'look-intro', 'ما عندك إضافة فيها كتالوج أفلام أو مسلسلات. ثبّت إضافة Stremio من «الإضافات والمصادر» وتظهر كتالوجاتها هنا.'));
    return;
  }
  const list = el('div', 'settings-list');
  const paint = () => {
    const chosen = readAddonRows(account);
    list.replaceChildren(...choices.map((c) => toggle(c.title, `${c.addonName} · ${KIND[c.type]}`, chosen.includes(c.key), (on) => {
      const now = readAddonRows(account);
      if (on && now.length >= MAX_ADDON_ROWS) toast(`الحد ${MAX_ADDON_ROWS} صفًا. أوقف واحدًا لتضيف غيره.`);
      else if (!writeAddonRows(account, on ? [...now, c.key] : now.filter((k) => k !== c.key))) toast('الجهاز رفض الحفظ، فما تغيّر شيء.');
      else onChange();
      paint();
    })));
  };
  paint();
  host.replaceChildren(list);
}
