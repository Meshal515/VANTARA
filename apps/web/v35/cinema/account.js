// Extracted from cinema.js (createCinema) by tools/agent/module-split.mjs factory.
// Closure inputs: stable = destructured once; live = read through ctx getters so reassignments stay visible.

export function createCinemaAccount(ctx) {
  const { currentUser, userKey, watchAll, writeJson } = ctx;
  // live: sync, types

  const me = () => ctx.sync?.user?.userId ?? null;

  const refOf = (id) => `cinema:${id}`;

  const isCinemaRef = (ref) => typeof ref === 'string' && ref.startsWith('cinema:');

  const descriptor = (m) => ({ seriesRef: refOf(m.id), seriesTitle: m.title ?? null, coverUrl: m.poster ?? null });

  // v1 حفظ «فيلم» لمسلسلات: Cinemeta يردّ على /meta/movie/<معرّف مسلسل> بنسخة فيلم ناقصة
  // (بلا ملصق ولا سنة ولا حلقات) فكانت تُقبل. تُرمى ويُتعلَّم النوع من جديد.
  // v3: ذاكرة v2 قد تحمل «فيلم» لمسلسل من فشل عابر قديم (series ثم movie)، فتُترك كلها مرة واحدة
  // v4: v3 قد يحمل نوعًا من رد «النوع الخاطئ» (عمل آخر بالرقم نفسه)، فيُبدأ من جديد
  const TYPES_KEY = 'vantara.cinema.types.v4';

  // ‹2› stateful statements in between stay in cinema.js
  /** نسخة «أكمل المشاهدة» المحفوظة على الجهاز بنوع خاطئ تُصحَّح حين يُحسم النوع (لا تبقى «فيلمًا»). */
  const healStoredType = (full) => {
    if (!full?.id || !full.typeCertain && ctx.types[full.id] !== full.type) return;
    const all = watchAll();
    const w = all[full.id];
    if (!w || !w.type || w.type === full.type) return;
    all[full.id] = { ...w, type: full.type };
    writeJson(userKey('watch', currentUser()), all);
  };

  const rememberType = (m) => {
    if (!m?.id || !m.type || ctx.types[m.id] === m.type) return;
    ctx.types[m.id] = m.type;
    writeJson(TYPES_KEY, ctx.types);
  };

  const rows = (table, pick) => ctx.sync?.rows?.(table, (r) => r.user_id === me() && isCinemaRef(r.series_ref) && pick(r)) ?? [];

  return { TYPES_KEY, descriptor, healStoredType, me, refOf, rememberType, rows };
}
