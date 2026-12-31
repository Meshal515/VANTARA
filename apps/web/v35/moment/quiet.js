/**
 * «ورقة السيرفرات» بلا شاشة: تختار وتسخّن وتنتظر كما تفعل أمام المستخدم، ونتيجتها تصل «اللحظة» بدل أن تُرسم.
 *
 * لا ترتيب ثانٍ هنا ولا مهل ولا تسخين: playEpisode (anime.js) وplay (cinema.js) يستعملان هذا المضيف مكان
 * `openSheet` و`closeSheet` وحدهما، فما يُحسّن في الورقة يصل اللحظة معه.
 */
export function quietHost({ onUpdate, locate = null, doc = document }) {
  let cleanup = null;
  let closed = false;
  const closeSheet = () => { const run = cleanup; cleanup = null; closed = true; run?.(); };
  return {
    openSheet(build) {
      if (closed) return;
      cleanup = build(doc.createElement('div')) ?? null;
    },
    closeSheet,
    locate,
    update(state) { if (!closed) onUpdate(state); },
  };
}

/** بحث عمل بلا صفحته: المحفوظ أولًا، وإلا البحث نفسه (المصادر والإضافات معًا، والأسبق يكفي). لا يمس بحث الصفحة المفتوحة. */
export function quietLocate({ engine, known, keep, onGrow, identity, fetchDetail, onePerSource }) {
  return async (m, signal) => {
    const remembered = known(m.id);
    if (remembered) return remembered;
    const none = { titles: [], queries: [] };
    const aliases = await Promise.race([engine.seasonAliases(m, fetchDetail), new Promise((r) => setTimeout(() => r(none), 5000))]).catch(() => none);
    let work = null;
    const adopt = (found) => {
      if (signal.aborted || !found?.copies?.length) return;
      work = { ...found, copies: onePerSource([...(work?.copies ?? []), ...found.copies]) };
      keep(m.id, work);
      onGrow(m.id, work);
    };
    const titles = [m.title, m.romaji, m.native, ...(m.synonyms ?? []), ...aliases.titles].filter(Boolean);
    const core = engine.findWorkStream(titles, adopt, { year: m.year ?? null, format: m.format ?? null, signal, queries: aliases.queries }).then((found) => { adopt(found); return found; });
    const addons = engine.withAddonCopies([], identity(m)).then((copies) => { if (copies.length) adopt({ title: m.title, copies }); return copies; });
    adopt(await engine.firstAvailableCopies(core, addons));
    return work;
  };
}
