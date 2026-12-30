import { adultGenre, adultTitle } from './adult-filter.js';
import { normalize } from './cinema-meta.js';

/**
 * صفوف كتالوجات الإضافات في رئيسية السينما.
 *
 * مطفأة افتراضيًا: لا يُطلب شيء من أي إضافة حتى يختار المستخدم كتالوجًا بنفسه. الصفوف المختارة تأتي تحت
 * أقسام الرئيسية، وترتيب الأقسام نفسها ثابت (قرار المالك، 23 ديسمبر 2026).
 *
 * الاختيار يُحفظ على الجهاز لكل حساب. كتالوج أُزيلت إضافته أو أُوقفت لا يُطلب، ويبقى اختياره: يعود صفه بعودتها.
 */

const KEY = 'vantara.cinema.addonRows.v1';
export const MAX_ADDON_ROWS = 12;
const ROW_ITEMS = 20;
const ROW_TIMEOUT_MS = 12_000;
const TYPES = new Set(['movie', 'series']);

const storageKey = (account) => `${KEY}:${account || 'local'}`;
export const catalogKey = (addonKey, type, id) => JSON.stringify([addonKey, type, id]);

/** إضافات كثيرة تلزم `genre` وتعطي خياراته: أول خيار هو القائمة العامة عندها. بلا خيار معلن لا يُعرض الكتالوج. */
function requiredExtras(catalog) {
  const extra = {};
  for (const rule of (catalog.extra ?? []).filter((x) => x.isRequired)) {
    const value = rule.options?.[0];
    if (value == null || value === '') return null;
    extra[rule.name] = value;
  }
  return extra;
}

/** كل كتالوج أفلام أو مسلسلات يمكن عرضه صفًا، من الإضافات المفعّلة وغير الإباحية. */
export function catalogChoices(addons) {
  const out = [];
  for (const addon of addons ?? []) {
    if (addon.bundled || addon.enabled === false || addon.protocol !== 'stremio' || addon.behaviorHints?.adult) continue;
    if (addon.configuration?.required && !addon.configuration.configured) continue;
    for (const catalog of addon.catalogs ?? []) {
      if (!TYPES.has(catalog.type)) continue;
      const extra = requiredExtras(catalog);
      if (!extra) continue;
      out.push({ key: catalogKey(addon.key, catalog.type, catalog.id), addonKey: addon.key, addonName: addon.name, type: catalog.type, id: catalog.id, title: catalog.name || addon.name, extra });
    }
  }
  return out;
}

/** مفاتيح ما اختاره هذا الحساب، بترتيب الاختيار. */
export function readAddonRows(account, storage = globalThis.localStorage) {
  try {
    const saved = JSON.parse(storage?.getItem(storageKey(account)) ?? '[]');
    return Array.isArray(saved) ? [...new Set(saved.filter((k) => typeof k === 'string'))].slice(0, MAX_ADDON_ROWS) : [];
  } catch { return []; }
}

/** يعيد false إن رفض الجهاز الحفظ، فتقوله الشاشة بدل أن تُظهر اختيارًا يضيع. */
export function writeAddonRows(account, keys, storage = globalThis.localStorage) {
  try {
    storage.setItem(storageKey(account), JSON.stringify([...new Set(keys)].slice(0, MAX_ADDON_ROWS)));
    return true;
  } catch { return false; }
}

async function withDeadline(run, ms, outer) {
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (outer?.aborted) abort();
  outer?.addEventListener('abort', abort, { once: true });
  let timer;
  const deadline = new Promise((_, reject) => {
    timer = setTimeout(() => { reject(new Error('ADDON_ROW_TIMEOUT')); abort(); }, ms);
  });
  try { return await Promise.race([run(controller.signal), deadline]); } finally {
    clearTimeout(timer);
    outer?.removeEventListener('abort', abort);
  }
}

/**
 * الصفوف المختارة بترتيبها. كل صف مستقل: إضافة بطيئة أو معطلة لا تؤخر غيرها ولا تُسقطه.
 * `state`: ‏ready فيه أعمال، empty الإضافة ردّت فارغة، unsupported أعمالها بلا رقم IMDb فلا تُفتح صفحتها، failed تعذّر.
 * `onRow(row)` يُستدعى لكل صف فور وصوله.
 */
export async function loadAddonRows({ runtime, account, signal, onRow, storage = globalThis.localStorage, timeoutMs = ROW_TIMEOUT_MS }) {
  const chosen = readAddonRows(account, storage);
  if (!chosen.length) return [];
  await runtime.ready;
  const available = new Map(catalogChoices(runtime.registry.list()).map((c) => [c.key, c]));
  const rows = await Promise.all(chosen.filter((k) => available.has(k)).map(async (key) => {
    const choice = available.get(key);
    let row;
    try {
      const metas = await withDeadline(
        (s) => runtime.adapter(choice.addonKey).catalog({ type: choice.type, id: choice.id, extra: choice.extra, signal: s }), timeoutMs, signal);
      const seen = new Set();
      const items = [];
      for (const meta of metas) {
        const work = normalize(meta);
        if (!work || seen.has(work.id) || adultTitle(work.title) || adultGenre(work.genres)) continue;
        seen.add(work.id);
        items.push(work);
        if (items.length === ROW_ITEMS) break;
      }
      const readable = metas.some((m) => /^tt\d+$/.test(String(m.imdb_id ?? m.id)));
      row = { ...choice, items, state: items.length ? 'ready' : metas.length && !readable ? 'unsupported' : 'empty' };
    } catch {
      row = { ...choice, items: [], state: 'failed' };
    }
    if (!signal?.aborted) onRow?.(row);
    return row;
  }));
  return signal?.aborted ? [] : rows;
}

/** كتالوج واحد عند فتحه من «اكتشف»: أعمال خام كما ردّت الإضافة بعد الترشيح نفسه. */
export async function loadAddonCatalog(choice, getRuntime, { timeoutMs = ROW_TIMEOUT_MS } = {}) {
  const runtime = await getRuntime();
  await runtime.ready;
  const metas = await withDeadline((signal) => runtime.adapter(choice.addonKey).catalog({ type: choice.type, id: choice.id, extra: choice.extra, signal }), timeoutMs);
  return (metas ?? []).map(normalize).filter((w) => w && !adultTitle(w.title) && !adultGenre(w.genres));
}
