import { adultGenre, adultTitle } from './adult-filter.js';
import { normalize } from './cinema-meta.js';
import { animeIdOf, normalizeAddonMeta } from './addon-anime.js';

/**
 * صفوف كتالوجات الإضافات في الرئيسيات: السينما والأنمي والموحدة (قرار المالك، 30 ديسمبر 2026). المانجا بلا كتالوجات
 * Stremio: مصادرها لها أقسامها في رئيسيتها (latest-hub).
 *
 * مطفأة افتراضيًا: لا يُطلب شيء من أي إضافة حتى يختار المستخدم كتالوجًا بنفسه. لكل قسم اختياره، والموحدة تبدأ بما اختاره
 * في السينما والأنمي حتى يغيّرها.
 *
 * الاختيار يُحفظ على الجهاز لكل حساب. كتالوج أُزيلت إضافته أو أُوقفت لا يُطلب، ويبقى اختياره: يعود صفه بعودتها.
 */

const KEYS = Object.freeze({ cinema: 'vantara.cinema.addonRows.v1', anime: 'vantara.anime.addonRows.v1', unified: 'vantara.unified.addonRows.v1' });
export const ADDON_SECTIONS = Object.freeze(Object.keys(KEYS));
export const MAX_ADDON_ROWS = 12;
const ROW_ITEMS = 20;
const ROW_TIMEOUT_MS = 12_000;
const TYPES = Object.freeze({ cinema: ['movie', 'series'], anime: ['anime', 'movie', 'series'], unified: ['anime', 'movie', 'series'] });
/** كتالوج أفلام أو مسلسلات يدخل قسم الأنمي حين تقول إضافته أو اسمه إنه أنمي. */
const ANIME = /anime|أنمي|انمي|kitsu|anilist|myanimelist|\bmal\b/i;
const isAnime = (addon, catalog) => catalog.type === 'anime' || ANIME.test(`${addon.name ?? ''} ${catalog.name ?? ''} ${catalog.id ?? ''}`) || (addon.idPrefixes ?? []).some((p) => /^(kitsu|mal|anilist)/.test(p));

export const addonRowsKey = (account, section = 'cinema') => `${KEYS[section]}:${account || 'local'}`;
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

/** كل كتالوج يصلح صفًا في هذا القسم، من الإضافات المفعّلة وغير الإباحية. */
export function catalogChoices(addons, section = 'cinema') {
  const out = [];
  for (const addon of addons ?? []) {
    if (addon.bundled || addon.enabled === false || addon.protocol !== 'stremio' || addon.behaviorHints?.adult) continue;
    if (addon.configuration?.required && !addon.configuration.configured) continue;
    for (const catalog of addon.catalogs ?? []) {
      if (!TYPES[section]?.includes(catalog.type) || (section === 'anime' && !isAnime(addon, catalog))) continue;
      const extra = requiredExtras(catalog);
      if (!extra) continue;
      out.push({ key: catalogKey(addon.key, catalog.type, catalog.id), addonKey: addon.key, addonName: addon.name, type: catalog.type, id: catalog.id, title: catalog.name || addon.name, extra });
    }
  }
  return out;
}

/** مفاتيح ما اختاره هذا الحساب لهذا القسم، بترتيب الاختيار. */
export function readAddonRows(account, storage = globalThis.localStorage, section = 'cinema') {
  if (!KEYS[section]) return [];
  try {
    const raw = storage?.getItem(addonRowsKey(account, section)) ?? null;
    if (raw === null && section === 'unified') return [...new Set([...readAddonRows(account, storage, 'cinema'), ...readAddonRows(account, storage, 'anime')])].slice(0, MAX_ADDON_ROWS);
    const saved = JSON.parse(raw ?? '[]');
    return Array.isArray(saved) ? [...new Set(saved.filter((k) => typeof k === 'string'))].slice(0, MAX_ADDON_ROWS) : [];
  } catch { return []; }
}

/** يعيد false إن رفض الجهاز الحفظ، فتقوله الشاشة بدل أن تُظهر اختيارًا يضيع. */
export function writeAddonRows(account, keys, storage = globalThis.localStorage, section = 'cinema') {
  try {
    storage.setItem(addonRowsKey(account, section), JSON.stringify([...new Set(keys)].slice(0, MAX_ADDON_ROWS)));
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
 * `state`: ‏ready فيه أعمال، empty الإضافة ردّت فارغة، unsupported أعمالها بلا رقم نعرفه فلا تُفتح صفحتها، failed تعذّر.
 * `onRow(row)` يُستدعى لكل صف فور وصوله. `keys`: كتالوجات بعينها بدل المختار (بنر من كتالوج إضافة).
 */
export async function loadAddonRows({ runtime, account, signal, onRow, storage = globalThis.localStorage, timeoutMs = ROW_TIMEOUT_MS, keys = null, section = 'cinema' }) {
  const chosen = keys ?? readAddonRows(account, storage, section);
  const read = section === 'cinema' ? normalize : (meta) => normalizeAddonMeta(meta, section);
  if (!chosen.length) return [];
  await runtime.ready;
  const available = new Map(catalogChoices(runtime.registry.list(), section).map((c) => [c.key, c]));
  const rows = await Promise.all(chosen.filter((k) => available.has(k)).map(async (key) => {
    const choice = available.get(key);
    let row;
    try {
      const metas = await withDeadline(
        (s) => runtime.adapter(choice.addonKey).catalog({ type: choice.type, id: choice.id, extra: choice.extra, signal: s }), timeoutMs, signal);
      const seen = new Set();
      const items = [];
      for (const meta of metas) {
        const work = read(meta);
        if (!work || seen.has(work.id) || adultTitle(work.title) || adultGenre(work.genres)) continue;
        seen.add(work.id);
        items.push(work);
        if (items.length === ROW_ITEMS) break;
      }
      const readable = metas.some((m) => /^tt\d+$/.test(String(m.imdb_id ?? m.id)) || (section !== 'cinema' && animeIdOf(m)));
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
export async function loadAddonCatalog(choice, getRuntime, { timeoutMs = ROW_TIMEOUT_MS, section = 'cinema' } = {}) {
  const runtime = await getRuntime();
  await runtime.ready;
  const metas = await withDeadline((signal) => runtime.adapter(choice.addonKey).catalog({ type: choice.type, id: choice.id, extra: choice.extra, signal }), timeoutMs);
  return (metas ?? []).map(section === 'cinema' ? normalize : normalizeAddonMeta).filter((w) => w && !adultTitle(w.title) && !adultGenre(w.genres));
}
