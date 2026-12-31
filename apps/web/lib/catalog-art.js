/**
 * صورة بلاطة الكتالوج من جهاز الشخص أو من رابط: صورة أو GIF أو SVG.
 *
 * تُعرض داخل `<img>` وحده، فلا يعمل سكربت في SVG. ملف الجهاز يبقى في قاعدة الجهاز ولا يُرفع إلى أي خادم، وعلى أجهزته الأخرى
 * يظهر بديله من أعمال الكتالوج. الصورة الثابتة تُصغَّر، والمتحركة وSVG كما هما بحد للحجم.
 */
import { drawCrop, encodeStatic, isSvgFile, sniffAnimated } from '../v35/media-encode.js';

export const ART_LIMITS = Object.freeze({ gif: 8_000_000, svg: 512_000, image: 25_000_000 });
const LONG = 1600, BUDGET = 420_000;
const DB = 'vantara-catalog-art', STORE = 'files';

let opening = null;
function db() {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return (opening ??= new Promise((resolve) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => { req.result.createObjectStore(STORE); };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => { opening = null; resolve(null); };
  }));
}
async function run(mode, work) {
  const base = await db();
  if (!base) return null;
  return new Promise((resolve, reject) => {
    const tx = base.transaction(STORE, mode);
    const req = work(tx.objectStore(STORE));
    tx.oncomplete = () => resolve(req.result ?? null);
    tx.onerror = tx.onabort = () => reject(tx.error ?? new Error('ART_STORE'));
  });
}

const urls = new Map();
const idOf = (src) => /^local:([0-9a-f]+)$/.exec(src ?? '')?.[1] ?? null;
/** معاينة «رئيسيتي» إطار بلا قاعدة: تأخذ روابط الملفات من الصفحة. */
export const artUrls = () => Object.fromEntries(urls);
export const adoptArtUrls = (map) => { for (const [k, v] of Object.entries(map ?? {})) urls.set(k, v); };
/** رابط ما يُعرض: الرابط نفسه، أو ملف الجهاز. `null` حين لا يوجد الملف هنا. */
export function artUrl(src) {
  const id = idOf(src);
  return id ? urls.get(id) ?? null : src ?? null;
}
export async function loadArt(src) {
  const id = idOf(src);
  if (!id || urls.has(id)) return artUrl(src);
  const blob = await run('readonly', (s) => s.get(id)).catch(() => null);
  if (!blob) return null;
  if (!urls.has(id)) urls.set(id, URL.createObjectURL(blob));
  return urls.get(id);
}
/** ملفات لم يعد لها بلاطة تُحذف من الجهاز. */
export async function pruneArt(used) {
  const keep = new Set([...used].map(idOf).filter(Boolean));
  const keys = (await run('readonly', (s) => s.getAllKeys()).catch(() => null)) ?? [];
  for (const id of keys) if (!keep.has(id)) { await run('readwrite', (s) => s.delete(id)).catch(() => {}); if (urls.has(id)) { URL.revokeObjectURL(urls.get(id)); urls.delete(id); } }
}

export class ArtError extends Error { constructor(code) { super(code); this.code = code; } }
export const ART_ERRORS = Object.freeze({
  type: 'هذا الملف ليس صورة نعرفها. جرّب JPG أو PNG أو WebP أو GIF أو SVG.', gif: 'الصورة المتحركة أكبر من 8 ميغابايت.', svg: 'ملف SVG أكبر من 500 كيلوبايت.', image: 'الصورة أكبر من 25 ميغابايت.',
  open: 'تعذّر فتح هذه الصورة.', link: 'الرابط يبدأ بـ https:// ويوصل إلى صورة مباشرة.', save: 'الجهاز رفض حفظ الصورة.',
});

const decode = (url) => new Promise((resolve, reject) => { const i = new Image(); i.referrerPolicy = 'no-referrer'; i.onload = () => (i.naturalWidth || i.width ? resolve(i) : reject(new ArtError('open'))); i.onerror = () => reject(new ArtError('open')); i.src = url; });
const hex = async (blob) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer()))].slice(0, 16).map((b) => b.toString(16).padStart(2, '0')).join('');

/** يفحص الملف ويحفظه على الجهاز. يرمي `ArtError` بسببه. */
export async function artFromFile(file) {
  const head = await file.slice(0, 1024).text().catch(() => '');
  let kind = 'image', blob = file;
  if (isSvgFile(file, head)) {
    kind = 'svg';
    if (file.size > ART_LIMITS.svg) throw new ArtError('svg');
    if (!/<svg[\s>]/i.test(await file.slice(0, 20_000).text())) throw new ArtError('type');
    blob = new Blob([await file.arrayBuffer()], { type: 'image/svg+xml' });
  } else {
    if (file.size > ART_LIMITS.image) throw new ArtError('image');
    const moving = await sniffAnimated(file);
    if (moving) { kind = 'gif'; if (file.size > ART_LIMITS.gif) throw new ArtError('gif'); blob = new Blob([await file.arrayBuffer()], { type: moving }); }
  }
  const url = URL.createObjectURL(blob);
  try {
    const img = await decode(url).catch(() => { throw new ArtError(kind === 'image' ? 'type' : 'open'); });
    if (kind === 'image') {
      const w = img.naturalWidth, h = img.naturalHeight, k = Math.min(1, LONG / Math.max(w, h));
      blob = await encodeStatic(drawCrop(img, { sx: 0, sy: 0, sw: w, sh: h }, { w: Math.round(w * k), h: Math.round(h * k) }), BUDGET);
    }
  } finally { URL.revokeObjectURL(url); }
  const id = await hex(blob);
  const saved = await run('readwrite', (s) => s.put(blob, id)).then((v) => v != null, () => false);
  if (!saved) throw new ArtError('save');
  if (!urls.has(id)) urls.set(id, URL.createObjectURL(blob));
  return { src: `local:${id}`, kind, from: 'device' };
}

/** رابط: يُحمَّل ملفه ويُحفظ إن سمح موقعه (فيُفحص حجمه ونوعه ويظهر بلا اتصال)، وإلا يُعرض من رابطه. */
export async function artFromLink(link, { fetchImpl = globalThis.fetch } = {}) {
  let url;
  try { url = new URL(String(link).trim()); } catch { throw new ArtError('link'); }
  if (url.protocol !== 'https:' || url.username || url.password || url.href.length > 1400) throw new ArtError('link');
  let file = null;
  try {
    const res = await fetchImpl(url.href, { referrerPolicy: 'no-referrer', credentials: 'omit', signal: AbortSignal.timeout?.(12_000) });
    const type = (res.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
    if (res.ok && Number(res.headers.get('content-length') ?? 0) <= ART_LIMITS.image && (type.startsWith('image/') || !type)) file = new File([await res.blob()], url.pathname.split('/').pop() || 'art', { type });
    else if (res.ok && /^(?:text\/html|application\/json)/.test(type)) throw new ArtError('link');
  } catch (e) { if (e instanceof ArtError) throw e; /* موقعه لا يسمح بالقراءة: يُعرض من رابطه */ }
  if (file) return { ...await artFromFile(file), from: 'link', alt: url.href };
  await decode(url.href).catch(() => { throw new ArtError('open'); });
  return { src: url.href, kind: /\.gif$/i.test(url.pathname) ? 'gif' : /\.svg$/i.test(url.pathname) ? 'svg' : 'image', from: 'link' };
}
