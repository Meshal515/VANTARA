/** ما ضبطه الشخص كما ترسله الواجهة مع كل تشغيل (apps/web/lib/tune/player.js). يُنظَّف هنا قبل أن يصل أوامر mpv. */
const plain = (v) => v && typeof v === 'object' && !Array.isArray(v) ? v : {};
const CODE = /^[a-z]{2,3}$/;
const wish = (v) => {
  const w = plain(v);
  if (w.file === true) return { id: 'file', file: true };
  const codes = (Array.isArray(w.codes) ? w.codes : []).filter((c) => typeof c === 'string' && CODE.test(c)).slice(0, 12);
  const names = (Array.isArray(w.names) ? w.names : []).filter((n) => typeof n === 'string' && n && n.length <= 60).slice(0, 24);
  return codes.length || names.length ? { id: String(w.id ?? codes[0] ?? '').slice(0, 20), codes, names } : null;
};
const list = (v) => (Array.isArray(v) ? v : []).slice(0, 200).map(wish).filter(Boolean);

/** سلوك المشغّل حين لا تصل قائمة (واجهة أقدم): الصوت كما في الملف، والترجمة عربية ثم إنجليزية. */
const BEFORE = Object.freeze({
  given: false,
  audio: { order: [{ id: 'file', file: true }], original: null, ask: false },
  subs: { order: [{ id: 'ar', codes: ['ar', 'ara'], names: ['arabic', 'العربية', 'عربية', 'عربي'] }, { id: 'en', codes: ['en', 'eng'], names: ['english'] }], when: 'always' },
});
export function readTune(value) {
  if (!value || typeof value !== 'object') return BEFORE;
  const audio = plain(value.audio), subs = plain(value.subs);
  return {
    given: true,
    audio: { order: list(audio.order), original: wish(audio.original), ask: audio.ask === true },
    subs: { order: list(subs.order), when: ['always', 'other', 'never'].includes(subs.when) ? subs.when : 'always' },
  };
}

/** قبل فتح الملف، فأول صوت يُسمع بلغته. وترجمة خارج قائمته لا تظهر وحدها. */
export function mpvLanguages({ given, audio, subs }) {
  const codes = (order) => [...new Set(order.flatMap((w) => w.codes ?? []))].join(',');
  const stop = audio.order.findIndex((w) => w.file);
  const alang = codes(stop < 0 ? audio.order : audio.order.slice(0, stop)), slang = subs.when === 'never' ? '' : codes(subs.order);
  return [...(alang ? [`--alang=${alang}`] : []), ...(slang ? [`--slang=${slang}`] : []), ...(given ? ['--subs-fallback=no'] : []), ...(given && !slang ? ['--sid=no'] : [])];
}

const FONTS = new Set(['plex', 'rubik', 'alexandria', 'zain', 'markazi', 'scheherazade', 'lalezar']);
const BOX = { soft: '#66000000', dark: '#B3000000', solid: '#FF000000' };
const EDGE = { shadow: [1.2, 2], outline: [3.2, 0], none: [0, 0] };
const within = (v, low, high, fallback) => (Number.isFinite(v) ? Math.min(high, Math.max(low, v)) : fallback);
/**
 * شكل الترجمة في الإعدادات (lib/tune/watching.js) إلى خصائص mpv. الأحجام بمقياس mpv: ارتفاع الشاشة 720.
 * @returns {Array<[string, string|number|boolean]>}
 */
export function subtitleStyle(value) {
  const s = plain(value), box = BOX[s.box] ?? null, [line, shadow] = EDGE[s.edge] ?? EDGE.shadow;
  return [
    ['sub-font', FONTS.has(s.font) ? `VT ${s.font}` : 'sans-serif'],
    ['sub-font-size', Math.round(40 * within(s.size, 60, 200, 100) / 100)],
    ['sub-color', /^[0-9a-f]{6}$/i.test(s.color ?? '') ? `#${s.color}` : '#ffffff'],
    ['sub-bold', s.bold !== false],
    ['sub-border-size', line],
    ['sub-border-color', '#000000'],
    // الصندوق يحيط بالأسطر كلها، وهامشه من إزاحة الظل
    ['sub-border-style', box ? 'background-box' : 'outline-and-shadow'],
    ['sub-shadow-offset', box ? 6 : shadow],
    ['sub-back-color', box ?? '#B3000000'],
    // 100 = أسفل الشاشة بهامش mpv المعتاد (نحو 3%)
    ['sub-pos', Math.round(100 - Math.max(0, within(s.pos, 1, 61, 7) - 3))],
    ['sub-ass-override', s.force === true ? 'force' : 'scale'],
  ];
}
