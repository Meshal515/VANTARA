/**
 * أي مسار صوت يعمل: أول ما في الملف من قائمة الشخص (الإعدادات › اللغات). كان لا أحد يطلب لغة، فيعمل المسار الذي وسمه
 * صانع الملف «افتراضيًا»، وهو الروسي في كثير من ملفات الأنمي.
 *
 * ويندوز ومعاينة الإعدادات تستعمل هذا، وأندرويد نسخته `anime/player/TrackChoice.kt`. حالات test-support/track-choice.json
 * تمر على النسختين.
 */

/** تعليق أو وصف صوتي أو موسيقى: لا يعمل وحده ما دام في الملف حوار. */
const SIDE = /comment|комментар|コメンタリー|تعليق صوتي|تعليق المخرج|descripti|described|audio desc|وصف صوتي|karaoke|instrumental/i;
const tokens = (text) => String(text ?? '').toLowerCase().split(/[^\p{L}\p{M}\p{N}]+/u).filter(Boolean);
/** رمز لغة صريح، أو null لوسم فارغ أو يقول «لا أعرف» أو نص حر («عربي»). */
const known = (tag) => { const t = String(tag ?? '').trim().toLowerCase().split(/[-_]/)[0]; return /^[a-z]{2,3}$/.test(t) && !['und', 'unk', 'mis', 'mul', 'zxx'].includes(t) ? t : null; };

/** المسار بهذه اللغة؟ الوسم يحسم، والاسم لمسار بلا وسم. */
export function speaks(track, want) {
  const tag = known(track.lang);
  if (tag) return (want.codes ?? []).includes(tag);
  const text = `${track.lang ?? ''} ${track.name ?? ''}`.toLowerCase(), words = tokens(text);
  return (want.names ?? []).some((n) => words.includes(n) || (/[\s\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/.test(n) && text.includes(n)));
}

const first = (list) => list.find((t) => t.isDefault) ?? list[0];

/**
 * @param {Array<{ id: any, lang?: string|null, name?: string|null, isDefault?: boolean }>} tracks بترتيب الملف
 * @param {{ order: Array<{ id?: string, codes?: string[], names?: string[], file?: boolean }>, original?: object|null }} wish
 * @returns {{ id: any, why: 'order'|'file'|'original'|'unknown'|'outside' }|null}
 *   unknown: في الملف مسار لا يقول لغته. outside: كل لغاته معروفة وليس فيها ما يريده
 */
export function chooseAudio(tracks, { order = [], original = null } = {}) {
  if (!tracks?.length) return null;
  const talk = tracks.filter((t) => !SIDE.test(t.name ?? ''));
  const pool = talk.length ? talk : tracks;
  for (const want of order) {
    if (want.file) return { id: first(pool).id, why: 'file' };
    const hits = pool.filter((t) => speaks(t, want));
    if (hits.length) return { id: first(hits).id, why: 'order' };
  }
  const own = original ? pool.filter((t) => speaks(t, original)) : [];
  if (own.length) return { id: first(own).id, why: 'original' };
  const silent = pool.filter((t) => !known(t.lang));
  return silent.length ? { id: first(silent).id, why: 'unknown' } : { id: first(pool).id, why: 'outside' };
}

/** لغات الترجمة التي تظهر وحدها مع هذا الصوت، بالترتيب. [] = لا تظهر وحدها. */
export function autoSubtitles(audio, { order = [], when = 'always' } = {}) {
  if (when === 'never' || (when === 'other' && audio && order.some((want) => speaks(audio, want)))) return [];
  return order;
}
