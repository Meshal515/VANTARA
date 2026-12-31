import { measureStory } from '../story.js';
// Extracted from cinema.js (createCinema) by tools/agent/module-split.mjs factory.
// Closure inputs: stable = destructured once; live = read through ctx getters so reassignments stay visible.

export function createCinemaStory(ctx) {
  const { OVERVIEW_KEY, deps, q, writeJson } = ctx;
  // live: overviews, state

  const fingerprint = (str) => {
    let h = 0;
    for (let i = 0; i < str.length; i++) h = (Math.imul(h, 31) + str.charCodeAt(i)) | 0;
    return (h >>> 0).toString(36);
  };

  function cachedOverview(key, english) {
    const hit = ctx.overviews[key];
    return hit && hit.h === fingerprint(english) ? hit.t : null;
  }

  function rememberOverviews(found, texts) {
    for (const [key, t] of Object.entries(found)) if (texts.has(key)) ctx.overviews[key] = { h: fingerprint(texts.get(key)), t };
    const keys = Object.keys(ctx.overviews);
    for (const k of keys.slice(0, Math.max(0, keys.length - 1500))) delete ctx.overviews[k];
    writeJson(OVERVIEW_KEY, ctx.overviews);
  }

  /** قصة العمل (أو حلقات الموسم المعروض) بالعربية في أماكنها، والإنجليزي إن تعذّر. */
  async function arabize(m, season) {
    await null; // بعد أن تُركّب الصفحة نفسها
    const texts = new Map();
    if (m.description) texts.set(m.id, m.description);
    for (const e of m.seasons?.find((s) => s.n === season)?.episodes ?? []) if (e.overview) texts.set(`${m.id}:${season}:${e.n}`, e.overview);
    const need = [...texts].filter(([key, english]) => !cachedOverview(key, english)).map(([key, english]) => ({ key, text: english }));
    const found = {};
    for (let i = 0; i < need.length && deps.sync?.translation; i += 24) {
      const res = await deps.sync.translation('/v1/cinema/overviews', { method: 'POST', body: { items: need.slice(i, i + 24) } }).catch(() => null);
      Object.assign(found, res?.status === 200 ? (res.body?.overviews ?? {}) : {});
    }
    if (Object.keys(found).length) rememberOverviews(found, texts);
    if (ctx.state.detail?.id !== m.id) return;
    const told = [];
    for (const node of q('cinema')?.querySelectorAll('[data-overview].cn-pending') ?? []) {
      const key = node.dataset.overview;
      const ar = found[key] ?? cachedOverview(key, texts.get(key) ?? '');
      node.classList.remove('cn-pending');
      node.textContent = ar ?? texts.get(key) ?? '';
      node.dir = ar ? 'rtl' : 'ltr';
      if (node.classList.contains('story')) told.push(node);
    }
    // بعد كل الكتابات، مرة واحدة: كان كل سطر من قصص الحلقات يُقاس بعد كتابته فتُحسب الصفحة مع كل حلقة
    told.forEach(measureStory);
  }

  return { arabize, cachedOverview };
}
