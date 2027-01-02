// Extracted from shell.js (mountV35) by tools/agent/module-split.mjs factory.
// Closure inputs: stable = destructured once; live = read through ctx getters so reassignments stay visible.
import { adultMedia, suggestiveMedia } from '../../lib/adult-filter.js';
import { anilistFetch } from '../../lib/anilist.js';
import { isAnimeRef } from '../anime-account.js';

export function createWorkGallery(ctx) {
  const { card, paintSimilarTab, uniqueById } = ctx;
  // live: q, state

  /** أعمال تشاركه تصنيفًا مما في الرئيسية والاستكشاف (بلا طلب جديد)، الأكثر تقاطعًا أولًا. */
  /**
   * «أعمال مشابهة» للمانجا من توصيات AniList (تقييم القرّاء: قرابة حقيقية) كما «قد يعجبك» في الأنمي. كانت مطابقة
   * أنواع داخل مخزون صغير محلي (الرائج والشائع): نتائج بلا قرابة، وأعمال لا يظهر لها التبويب أصلًا. المطابقة
   * بالأنواع تبقى بديلًا حتى تصل التوصيات أو إن تعذّرت.
   */
  const similarCache = new Map();

  function similarRecs(w) {
    const key = String(w.id);
    if (!similarCache.has(key)) {
      const alId = /^al:(\d+)$/.exec(key)?.[1];
      const title = typeof w.title === 'string' ? w.title : w.title?.english || w.title?.romaji || w.title?.native || '';
      const job = (async () => {
        if (!alId && !title) return [];
        const res = await anilistFetch('https://graphql.anilist.co', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({
            query: `query ($id: Int, $q: String) { Media(${alId ? 'id: $id' : 'search: $q'}, type: MANGA) { recommendations(perPage: 14, sort: RATING_DESC) { nodes { rating mediaRecommendation { id type isAdult title { english romaji } coverImage { large color } bannerImage genres tags { name rank } status averageScore chapters } } } } }`,
            variables: alId ? { id: Number(alId) } : { q: title },
          }),
        });
        const nodes = (await res.json())?.data?.Media?.recommendations?.nodes ?? [];
        return nodes.map((n) => n.mediaRecommendation).filter((m) => m && m.type === 'MANGA' && !adultMedia(m) && !suggestiveMedia(m) && m.coverImage?.large)
          .map((m) => ({ id: `al:${m.id}`, title: m.title, coverImage: m.coverImage, bannerImage: m.bannerImage ?? null, genres: m.genres ?? [], status: m.status, averageScore: m.averageScore, chapters: m.chapters }));
      })().catch(() => []);
      similarCache.set(key, { list: null, job });
      void job.then((list) => {
        similarCache.get(key).list = list;
        if (String(ctx.state.current?.id) !== key) return;
        const grid = ctx.q('similarGrid');
        if (grid && list.length) { grid.dataset.for = ''; paintSimilar(); }
        paintSimilarTab(w);
      });
    }
    return similarCache.get(key).list;
  }

  function similarWorks(w) {
    const recs = similarRecs(w);
    if (recs?.length) return recs.slice(0, 12);
    const genres = new Set(w.genres || []);
    if (!genres.size) return [];
    const pool = uniqueById([...ctx.state.home.trending, ...ctx.state.home.popular, ...ctx.state.home.featured, ...ctx.state.home.recent, ...ctx.state.catalog].filter(Boolean));
    return pool
      .filter((x) => String(x.id) !== String(w.id) && !isAnimeRef(String(x.id)))
      .map((x) => ({ x, n: (x.genres || []).filter((g) => genres.has(g)).length }))
      .filter((s) => s.n > 0)
      .sort((a, b) => b.n - a.n)
      .slice(0, 12)
      .map((s) => s.x);
  }

  function paintSimilar() {
    const grid = ctx.q('similarGrid');
    const w = ctx.state.current;
    if (!grid || !w || grid.dataset.for === String(w.id)) return;
    grid.dataset.for = String(w.id);
    grid.replaceChildren(...similarWorks(w).map((x) => card(x)));
  }

  return { paintSimilar, similarWorks };
}
