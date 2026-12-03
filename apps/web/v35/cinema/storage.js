// Extracted from cinema.js (createCinema) by tools/agent/module-split.mjs factory.
// Closure inputs: stable = destructured once; live = read through ctx getters so reassignments stay visible.

export function createCinemaStorage(ctx) {
  const { currentUser, markAccount, readJson, slim, userKey, writeJson } = ctx;

  // ───────────── التخزين المحلي ─────────────

  const watchAll = () => readJson(userKey('watch', currentUser()), {});

  // خلفية صفحة العمل التي ظهرت فعلًا لكل عمل: الفتح التالي يرسمها من أول إطار (لا ملصق ثم خلفية)
  const HERO_PICK_KEY = 'vantara.cinema.heroPick.v1';

  const heroPick = {
    get: (id) => readJson(HERO_PICK_KEY, {})[id] ?? null,
    set(id, src) {
      if (!id || !src) return;
      const all = readJson(HERO_PICK_KEY, {});
      if (all[id] === src) return;
      all[id] = src;
      const keys = Object.keys(all);
      for (const k of keys.slice(0, Math.max(0, keys.length - 300))) delete all[k];
      writeJson(HERO_PICK_KEY, all);
    },
  };

  function recordWatch(m, season, n, position, duration) {
    const all = watchAll();
    const w = all[m.id] ?? { ...slim(m), episodes: {} };
    Object.assign(w, slim(m));
    const ep = `${season ?? 0}:${n}`;
    const was = Boolean(w.episodes[ep]?.done);
    const done = was || (duration > 0 && position / duration >= 0.9);
    w.episodes[ep] = { ...w.episodes[ep], position, duration, done };
    // اكتمال التشغيل علامة «شوهدت» في الحساب أيضًا (تتغلّب على إلغاء قديم من جهاز آخر)
    if (done && !was) markAccount(m, [[season ?? 0, n]], true);
    w.season = season;
    w.episode = n;
    w.at = Date.now();
    all[m.id] = w;
    writeJson(userKey('watch', currentUser()), all);
  }

  return { heroPick, recordWatch, watchAll };
}
