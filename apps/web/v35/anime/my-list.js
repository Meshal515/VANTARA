// Extracted from anime.js (createAnime) by tools/agent/module-split.mjs factory.
// Closure inputs: stable = destructured once; live = read through $ctx getters so reassignments stay visible.

export function createAnimeMyList($ctx) {
  const { LIST_KEY, account, readJson, signedIn, writeJson } = $ctx;

  // ───────────── قائمتي ─────────────

  const inList = (id) => (signedIn() ? account.inLibrary(id) : Boolean(readJson(LIST_KEY, {})[id]));

  function toggleList(m) {
    if (signedIn()) return account.setLibrary(m, !account.inLibrary(m.id));
    const all = readJson(LIST_KEY, {});
    if (all[m.id]) delete all[m.id];
    else {
      const { id, title, poster, posterSmall, banner, color, format, year, score, status, episodes, aired } = m;
      all[m.id] = { id, title, poster, posterSmall, banner, color, format, year, score, status, episodes, aired, at: Date.now() };
    }
    writeJson(LIST_KEY, all);
    return Boolean(all[m.id]);
  }

  return { inList, toggleList };
}
