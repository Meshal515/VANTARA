/**
 * النسخة الواضحة من لقطة حلقة: اللقطة نفسها، لا لقطة أخرى (بلاغ المالك، 30 ديسمبر 2026: «فجأة تغيّرت صورته»).
 *
 * metahub يحفظ لكل مقاس من الحلقة نفسها رابطًا مستقلًا، وقد يكونان صورتين مختلفتين: Breaking Bad الموسم 5 الحلقة 1 صحراء
 * بمقاس 780 ومطعم بمقاسها الأصلي. فتخمين `original.jpg` من `w780.jpg` كان يبدّل الصورة أمام العين. رابط metahub يحيل إلى
 * اسم الصورة في TMDB، والاسم نفسه بكل المقاسات صورة واحدة: نسأل عن الإحالة ونأخذ الأصل بالاسم نفسه.
 */
const STILL = /^https:\/\/episodes\.metahub\.space\/[\w./-]+\/w\d+\.jpg$/;
const NAMED = /^https:\/\/image\.tmdb\.org\/t\/p\/\w+\/([\w-]+\.(?:jpe?g|png|webp))$/;
const MAX = 200;
const asked = new Map(); // الرابط ← وعد بأصله
const known = new Map(); // الرابط ← أصله

/** أصل اللقطة نفسها إن عُرف من قبل، بلا انتظار. */
export const sharpNow = (src) => known.get(src) ?? null;

/** @returns {Promise<string|null>} رابط أصل اللقطة نفسها، أو null: ليست لقطة metahub، أو تعذّر السؤال (تبقى كما هي) */
export function sharpFrame(src, fetchImpl = globalThis.fetch) {
  if (!STILL.test(src ?? '') || typeof fetchImpl !== 'function') return Promise.resolve(null);
  if (!asked.has(src)) {
    if (asked.size >= MAX) asked.delete(asked.keys().next().value);
    asked.set(src, (async () => {
      const name = NAMED.exec((await fetchImpl(src, { method: 'HEAD', credentials: 'omit', referrerPolicy: 'no-referrer' })).url)?.[1];
      if (!name) return null;
      const url = `https://image.tmdb.org/t/p/original/${name}`;
      if (known.size >= MAX) known.delete(known.keys().next().value);
      known.set(src, url);
      return url;
    })().catch(() => { asked.delete(src); return null; }));
  }
  return asked.get(src);
}

/** هل الرابطان لقطة واحدة بمقاسين؟ */
export const sameFrame = (a, b) => Boolean(a) && Boolean(b) && (a === b || known.get(a) === b || known.get(b) === a);
