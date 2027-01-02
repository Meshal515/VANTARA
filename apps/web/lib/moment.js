/**
 * «اللحظة»: فريم أو مقطع من عمل، يرسله صديق من داخل المشغّل. العقد هنا وحده (MOMENT.md):
 *
 *   المكان     `chapter_label` كما كان: «الحلقة 12 · 14:20–14:38». الفريم مداه صفر: «الحلقة 12 · 14:20–14:20».
 *   النجوم     أول الكلمة نصًا: «★★★★☆ شف هذا المشهد». الخادم الحالي يحملها كما هي، والإصدار القديم يقرؤها كلامًا.
 *
 * فلا حقل جديد في الخادم، ولا رسالة تختلف على من لم يحدّث.
 */
import { clock, momentRange, momentStart } from './moment-time.js';

/** أطول مقطع (قرار المالك: 20 ثانية)، وأقصره، وما تبدأ به أطراف الشريط قبل اللحظة وبعدها. */
export const CLIP = Object.freeze({ max: 20_000, min: 2_000, before: 9_000, after: 3_000 });

const STARS = /^(★{1,5})(☆{0,4})(?=\s|$)\s*/u;

/** «★★★★☆ كلمة» ← `{ stars: 4, note: 'كلمة' }`. أي كلام بلا نجوم كاملة يبقى كلامًا. */
export function splitStars(text) {
  const s = String(text ?? '');
  const m = STARS.exec(s);
  if (!m || m[1].length + m[2].length !== 5) return { stars: 0, note: s };
  return { stars: m[1].length, note: s.slice(m[0].length) };
}
export const withStars = (stars, note = '') => {
  const n = Math.round(Number(stars) || 0);
  const text = String(note ?? '').trim();
  return n < 1 ? text : `${'★'.repeat(Math.min(5, n))}${'☆'.repeat(Math.max(0, 5 - n))}${text ? ` ${text}` : ''}`;
};

/** عنوان المكان: «الحلقة 12 · …»، أو «الموسم 2 · الحلقة 9 · …»، أو «الفيلم · …». */
export const placeUnit = ({ episode = null, season = null, movie = false }) => (movie ? 'الفيلم' : [season ? `الموسم ${season}` : null, `الحلقة ${episode}`].filter(Boolean).join(' · '));
export const placeLabel = (place, startMs, endMs = startMs) => `${placeUnit(place)} · ${clock(startMs)}–${clock(endMs)}`;
/** ما قبل الوقت: «الحلقة 12». */
export const unitOf = (label) => String(label ?? '').replace(/\s*·\s*\d+(?::\d{2}){1,2}\s*[–-].*$/, '');

/**
 * رسالة ترشيح ← لحظتها، أو null إن كانت ترشيحًا عاديًا.
 * @returns {{ id, kind: 'clip'|'frame', ref, section, workId, title, cover, wide, episode, season, startMs, endMs, at, label }|null}
 */
export function momentOf(m) {
  const ref = String(m?.work?.ref ?? '');
  const label = m?.work?.at?.label;
  if (m?.type !== 'work' || !/^(anime|cinema):/.test(ref)) return null;
  // العنوان يقرؤه الناس بالثواني؛ وما يُفتح منه بوقته الدقيق حين تحمله الرسالة
  const exact = Number.isFinite(m.work.at?.start) ? { startMs: m.work.at.start, endMs: Math.max(m.work.at.start, Number(m.work.at.end) || 0) } : null;
  const range = momentRange(label) ? exact ?? momentRange(label) : null;
  const start = exact?.startMs ?? range?.startMs ?? momentStart(label);
  if (start == null) return null;
  const [section, id, season] = ref.split(':');
  return {
    id: m.id, kind: range ? 'clip' : 'frame', ref, section, workId: id, title: m.work.title ?? '', cover: m.work.cover ?? null, wide: m.work.wide ?? null,
    episode: Number.isFinite(m.work.at?.number) ? m.work.at.number : 1, season: Number(season) || null,
    startMs: start, endMs: range?.endMs ?? start, at: m.at ?? 0, label,
  };
}

/** أطراف البداية حول اللحظة: 9 ثوان قبلها (ما يُرسل حدث للتو) و3 بعدها، داخل العمل. */
export function initialRange(momentMs, durationMs) {
  const start = Math.max(0, momentMs - CLIP.before);
  return { startMs: start, endMs: Math.min(durationMs || Infinity, Math.max(start + CLIP.min, momentMs + CLIP.after)) };
}
/** طرف يُسحب: لا يتعدى الآخر، ولا يطول المدى عن 20 ثانية (الطرف الثاني يتبعه). */
export function moveEdge({ startMs, endMs }, edge, to, durationMs) {
  if (edge === 'start') {
    const start = Math.max(0, Math.min(to, durationMs - CLIP.min));
    return { startMs: start, endMs: Math.min(durationMs, Math.max(start + CLIP.min, Math.min(endMs, start + CLIP.max))) };
  }
  const end = Math.min(durationMs, Math.max(to, CLIP.min));
  return { startMs: Math.max(0, Math.min(end - CLIP.min, Math.max(startMs, end - CLIP.max))), endMs: end };
}

/**
 * هل يبدأ تجهيز وحده الآن؟ سبب المنع نصًا، أو null = نعم. الضغطة نفسها لا تسأل هذا: تطلب مباشرة.
 * `cellular`: «التجهيز قبل الضغط: دائمًا» في إعدادات التورنت، وليس كذلك افتراضيًا.
 */
export function prepBlocked({ visible = true, playing = false, network = {}, cellular = false } = {}) {
  if (network.online === false) return 'offline';
  if (!visible) return 'hidden';
  if (playing) return 'playing';
  if (network.saveData && !cellular) return 'metered';
  if (network.kind === 'metered' && !cellular) return 'metered';
  return null;
}
