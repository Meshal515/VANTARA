/**
 * أعمال كتالوجات الإضافات بالشكل الواحد للعمل (discover-feed.js)، صفحة صفحة. لصفحة الكتالوج ومجلدات المجموعات وصورها.
 */
import { loadAddonPage, setChoices } from './addon-rows.js';
import { findChoice } from './catalog-sets.js';
import { browse, fromCinema, unique } from './discover-feed.js';

/** عمل أنمي من إضافة: صفحته بمعرّف AniList، وقد يُربط حين يُفتح. */
const fromAddonAnime = (m) => ({ kind: 'anime', ref: typeof m.id === 'number' ? `anime:${m.id}` : `addon:${m.id}`, n: m.id, addonWork: typeof m.id === 'number' ? null : m, title: m.title, cover: m.poster, small: m.poster, wide: m.banner, logo: m.logo, color: null, genres: (m.genres ?? []).slice(0, 5), score: m.score ?? null, year: m.year ?? null, form: 'أنمي', count: null, status: null, popularity: 0, text: m.description ?? '' });
const shape = (world) => (m) => (world === 'anime' && !/^tt\d+$/.test(m.id) ? fromAddonAnime(m) : fromCinema(m));

/**
 * `s.addon` كتالوج مختار الآن، و`s.addonKey` جزء محفوظ في مجموعة يُبحث عنه بين المثبّت. الصفحة التالية تُطلب بعدد ما أرسلته
 * الإضافة قبلها (skip)، لا بعدد ما قبلناه منه. إضافة حُذفت أو أُوقفت: خطأ رمزه `gone`.
 */
export function addonPages(getRuntime) {
  const sent = new WeakMap();
  return async (s, page = 1) => {
    let choice = s.addon ?? null;
    if (!choice) {
      const runtime = await getRuntime();
      await runtime.ready;
      choice = findChoice(setChoices(runtime.registry.list()), s);
      if (!choice) throw Object.assign(new Error('ADDON_CATALOG_GONE'), { code: 'gone' });
    }
    const skip = page === 1 ? 0 : sent.get(s) ?? 0;
    const { raw, works } = await loadAddonPage(choice, getRuntime, { section: s.world, skip });
    sent.set(s, skip + raw);
    return { items: unique(works.map(shape(s.world)).filter(Boolean)), hasNext: Boolean(choice.pages) && raw >= 20 };
  };
}

/** أول أعمال جزء من مجلد: لصورته، ولما يُعرض قبل فتحه. `page` كما يبنيه browseSpec. */
export const firstOf = async (page, getRuntime) => (page.list ? page.list : page.addonKey ? (await addonPages(getRuntime)(page, 1)).items : (await browse(page, 1)).items);
