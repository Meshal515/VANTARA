import { readFile, writeFile, rename, mkdir } from 'node:fs/promises';
import { dirname } from 'node:path';

/**
 * موضع المتابعة بالبايت لكل ملف تورنت شوهد جزء منه.
 *
 * التسخين كان يجهّز أول الملف وآخره فقط، والمتابعة من منتصف الحلقة تقرأ أول مشهد من موضع لم يُطلب بعد فتبدأ باردة
 * رغم «مُسخَّن». نسبة الوقت من الحجم لا تكفي (معدل البت متغيّر)، فنحفظ البايت الذي كان المشغّل عنده فعلًا.
 *
 * تلميح للتسخين فقط: لا يحدد أين يبدأ العرض، ولا يظهر في أي واجهة.
 */
const MiB = 1024 * 1024;
const MAX_POINTS = 300;
const keyOf = ({ infoHash, fileIdx }) => `${infoHash}|${fileIdx}`;

/** لا يُحفظ أول نصف دقيقة (البداية مسخّنة أصلًا) ولا آخر 5% (الحلقة انتهت). */
export function resumePoint({ readPos, forwardCacheBytes, positionMs, durationMs, fileLength }) {
  if (![readPos, forwardCacheBytes, positionMs, durationMs, fileLength].every(Number.isFinite)) return null;
  if (forwardCacheBytes < 0 || durationMs <= 0 || positionMs < 30_000 || positionMs > durationMs * 0.95) return null;
  const byte = Math.floor(readPos - forwardCacheBytes);
  if (byte <= 0 || byte >= fileLength) return null;
  return { byte, bytesPerSecond: Math.round(fileLength / (durationMs / 1000)) };
}

/**
 * نطاقات التسخين. مع موضع متابعة: رأس صغير (المشغّل يقرأ الترويسة ثم الفهرس ثم يقفز)، ثم ما حول الموضع. قبله 12 ث لأن
 * القفز يرجع إلى إطار مفتاحي سابق، وبعده 6 ث تكفي أول العرض.
 */
export function prewarmRanges({ size, head, tail, point = null }) {
  const range = (from, to) => ({ from, to });
  const start = point && Number.isSafeInteger(point.byte) && point.byte > 0 && point.byte < size && point.bytesPerSecond > 0 ? point : null;
  const headBytes = Math.min(size, start ? Math.min(head, 2 * MiB) : head);
  const tailBytes = Math.min(tail, Math.max(0, size - headBytes));
  const edges = [range(0, headBytes - 1), ...(tailBytes ? [range(size - tailBytes, size - 1)] : [])];
  if (!start) return { edges, resume: null };
  const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
  const from = Math.max(headBytes, Math.floor(start.byte - clamp(start.bytesPerSecond * 12, 2 * MiB, 24 * MiB)));
  const to = Math.min(size - tailBytes, Math.ceil(start.byte + clamp(start.bytesPerSecond * 6, 4 * MiB, 16 * MiB))) - 1;
  return { edges, resume: to > from ? range(from, to) : null };
}

export function createResumePoints(file) {
  let points = null, saving = Promise.resolve();
  const load = async () => {
    if (points) return points;
    let saved = null;
    try { saved = JSON.parse(await readFile(file, 'utf8')); } catch { /* أول مرة أو ملف تالف: نبدأ فارغين */ }
    points ??= new Map(Array.isArray(saved) ? saved.filter((e) => Array.isArray(e) && typeof e[0] === 'string' && Number.isSafeInteger(e[1]?.byte) && Number.isFinite(e[1]?.bytesPerSecond)) : []);
    return points;
  };
  return {
    async lookup(target) { return (await load()).get(keyOf(target)) ?? null; },
    remember(target, point) {
      saving = saving.then(async () => {
        const map = await load(), key = keyOf(target);
        map.delete(key);
        map.set(key, point);
        while (map.size > MAX_POINTS) map.delete(map.keys().next().value);
        await mkdir(dirname(file), { recursive: true });
        await writeFile(`${file}.tmp`, JSON.stringify([...map]), { mode: 0o600 });
        await rename(`${file}.tmp`, file);
      }).catch(() => {});
      return saving;
    },
  };
}
