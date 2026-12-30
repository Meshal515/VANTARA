/**
 * تجهيز صورة الملف قبل الرفع: أي صيغة يفتحها الجهاز، مقصوصة ومضغوطة.
 *
 * الثابتة (JPG، PNG، WebP، AVIF، BMP…) تُرسم مقصوصة على canvas وتُصدَّر
 * WebP بأعلى جودة تدخل الميزانية: تبدأ عالية وتنزل خطوة خطوة حتى تدخل،
 * فالصورة الصغيرة لا تُضغط بلا داعٍ.
 *
 * المتحركة (GIF، WebP متحرك، APNG) لا تمرّ على canvas واحد — هذا يجمّدها.
 * تُفكّ إطارًا إطارًا بـ`ImageDecoder`، ويُقصّ كل إطار بنفس القصّ، وتُجمع
 * GIF من جديد بمدد إطاراتها الأصلية. وإن كبرت عن سقف الخادم صغُرت أبعادها
 * ثم خُفّف عدد إطاراتها (مع جمع مددها، فلا تتسارع الحركة) حتى تدخل.
 */

import { GIFEncoder, applyPalette, quantize } from '../vendor/gifenc.js';

/** سقف الخادم للملف الواحد (`MAX_MEDIA_BYTES`)، بهامش صغير. */
export const MAX_UPLOAD = 1_350_000;

export const TARGETS = {
  avatar: { w: 512, h: 512, budget: 350_000 },
  banner: { w: 1500, h: 600, budget: 900_000 },
};
/** المتحركة أصغر: كل إطار صورة كاملة، والحجم يُضرب في عدد الإطارات. */
const ANIMATED = {
  avatar: { w: 360, h: 360 },
  banner: { w: 960, h: 384 },
};
const MAX_FRAMES = 180;

export class MediaError extends Error {
  constructor(code) {
    super(code);
    this.code = code;
  }
}

/**
 * هل الصورة متحركة؟ من البايتات لا من الامتداد: WebP وPNG قد يكونان
 * ثابتين أو متحركين بنفس الاسم.
 * @returns {Promise<string|null>} نوع الملف المتحرك، أو `null` للثابت
 */
export async function sniffAnimated(file) {
  const buf = new Uint8Array(await file.slice(0, Math.min(file.size, 6_000_000)).arrayBuffer());
  const at = (i, s) => [...s].every((c, k) => buf[i + k] === c.charCodeAt(0));
  if (at(0, 'GIF8')) {
    // مسح بنية GIF الحقيقية: تخطي جدول الألوان العام ثم عدّ واصفات الصور (0x2C) وامتدادات التحكّم (21 F9 04) كلًا على حدة
    let gceCount = 0;
    let imgCount = 0;
    let i = 13;
    if (buf[10] & 0x80) i += 3 * (1 << ((buf[10] & 0x07) + 1));
    while (i < buf.length) {
      const b = buf[i];
      if (b === 0x3b) break;
      if (b === 0x21) {
        if (buf[i + 1] === 0xf9 && buf[i + 2] === 0x04 && ++gceCount > 1) return 'image/gif';
        i += 2;
        while (i < buf.length && buf[i] !== 0) i += buf[i] + 1;
        i += 1;
      } else if (b === 0x2c) {
        if (++imgCount > 1) return 'image/gif';
        const validDesc = i + 10 <= buf.length && (buf[i + 5] | buf[i + 6]) !== 0 && (buf[i + 7] | buf[i + 8]) !== 0;
        if (validDesc) {
          const packed = buf[i + 9];
          i += 10;
          if (packed & 0x80) i += 3 * (1 << ((packed & 0x07) + 1));
          if (i < buf.length) i += 1; // LZW minimum code size
          while (i < buf.length && buf[i] !== 0) i += buf[i] + 1;
          i += 1;
        } else {
          i += 1;
        }
      } else {
        i += 1;
      }
    }
    return null;
  }
  if (at(0, 'RIFF') && at(8, 'WEBP')) {
    return at(12, 'VP8X') && buf[20] & 0x02 ? 'image/webp' : null;
  }
  if (buf[0] === 0x89 && at(1, 'PNG')) {
    let i = 8;
    while (i + 8 <= buf.length) {
      const len = ((buf[i] << 24) | (buf[i + 1] << 16) | (buf[i + 2] << 8) | buf[i + 3]) >>> 0;
      if (at(i + 4, 'acTL')) return 'image/png';
      if (at(i + 4, 'IDAT')) return null;
      i += 12 + len;
    }
  }
  return null;
}

const toBlob = (canvas, type, quality) => new Promise((resolve) => canvas.toBlob(resolve, type, quality));

/** القصّ على canvas بالأبعاد النهائية. `rect` بإحداثيات الصورة الأصلية. */
export function drawCrop(source, rect, out) {
  const canvas = document.createElement('canvas');
  canvas.width = out.w;
  canvas.height = out.h;
  const g = canvas.getContext('2d');
  g.imageSmoothingQuality = 'high';
  g.drawImage(source, rect.sx, rect.sy, rect.sw, rect.sh, 0, 0, out.w, out.h);
  return canvas;
}

/** أعلى جودة تدخل الميزانية. WebP، وJPEG حيث لا يُصدَّر WebP. */
export async function encodeStatic(canvas, budget) {
  let smallest = null;
  for (const quality of [0.92, 0.86, 0.8, 0.72, 0.64, 0.56]) {
    let blob = await toBlob(canvas, 'image/webp', quality);
    if (!blob || blob.type !== 'image/webp') blob = await toBlob(canvas, 'image/jpeg', quality);
    if (!blob) break;
    if (!smallest || blob.size < smallest.size) smallest = blob;
    if (blob.size <= budget) return blob;
  }
  if (smallest && smallest.size <= MAX_UPLOAD) return smallest;
  throw new MediaError('too_large');
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

async function decodeFrames(file, type) {
  const decoder = new ImageDecoder({ data: await file.arrayBuffer(), type });
  try {
    await decoder.tracks.ready;
    await decoder.completed;
  } catch (error) {
    // ملف متحرك تالف: موارد فك الصور تُحرَّر الآن، لا حين يقرر المتصفح
    decoder.close();
    throw error;
  }
  const count = decoder.tracks.selectedTrack?.frameCount ?? 1;
  return { decoder, count: Math.min(count, MAX_FRAMES * 4) };
}

async function encodeGif({ decoder, count }, rect, out, step, onProgress, progressBase, progressSpan) {
  const gif = GIFEncoder();
  const canvas = document.createElement('canvas');
  canvas.width = out.w;
  canvas.height = out.h;
  const g = canvas.getContext('2d', { willReadFrequently: true });
  g.imageSmoothingQuality = 'high';
  const indices = [];
  for (let i = 0; i < count && indices.length < MAX_FRAMES; i += step) indices.push(i);
  for (let n = 0; n < indices.length; n++) {
    let delay = 0;
    let frame = null;
    // مدة الإطارات المتروكة تُضاف للمعروض: نفس سرعة الأصل
    for (let k = indices[n]; k < Math.min(indices[n] + step, count); k++) {
      const { image } = await decoder.decode({ frameIndex: k });
      delay += (image.duration ?? 100_000) / 1000;
      if (k === indices[n]) frame = image;
      else image.close();
    }
    // خلفية التطبيق تحت الشفاف: GIF بلا شفافية جزئية، والحواف لا تُسنّن
    g.fillStyle = '#121212';
    g.fillRect(0, 0, out.w, out.h);
    g.drawImage(frame, rect.sx, rect.sy, rect.sw, rect.sh, 0, 0, out.w, out.h);
    frame.close();
    const { data } = g.getImageData(0, 0, out.w, out.h);
    const palette = quantize(data, 256);
    gif.writeFrame(applyPalette(data, palette), out.w, out.h, { palette, delay: Math.max(20, Math.round(delay)) });
    onProgress?.(progressBase + progressSpan * ((n + 1) / indices.length));
    await tick();
  }
  gif.finish();
  return new Blob([gif.bytes()], { type: 'image/gif' });
}

/**
 * متحركة مقصوصة. تحاول بالأبعاد الكاملة وكل الإطارات، ثم تتنازل خطوة خطوة.
 * بلا `ImageDecoder` (متصفح قديم) تُرفع كما هي إن دخلت السقف.
 */
export async function encodeAnimated(file, type, rect, kind, onProgress) {
  if (typeof ImageDecoder === 'undefined' || !(await ImageDecoder.isTypeSupported(type).catch(() => false))) {
    if (file.size <= MAX_UPLOAD) return file;
    throw new MediaError('too_large');
  }
  const decoded = await decodeFrames(file, type);
  try {
    const base = ANIMATED[kind];
    const aspect = base.w / base.h;
    // لا نكبّر ما هو أصغر من الهدف
    const w0 = Math.min(base.w, Math.round(rect.sw));
    const attempts = [
      [1, 1],
      [0.8, 1],
      [0.8, 2],
      [0.64, 2],
      [0.5, 3],
    ];
    const autoStep = Math.max(1, Math.ceil(decoded.count / MAX_FRAMES));
    for (let a = 0; a < attempts.length; a++) {
      const [scale, extra] = attempts[a];
      const w = Math.max(64, Math.round(w0 * scale));
      const out = { w, h: Math.round(w / aspect) };
      const blob = await encodeGif(decoded, rect, out, autoStep * extra, onProgress, a / attempts.length, 1 / attempts.length);
      if (blob.size <= MAX_UPLOAD) {
        onProgress?.(1);
        return blob;
      }
    }
    throw new MediaError('too_large');
  } finally {
    decoded.decoder.close();
  }
}

/** صورة المجلس: أبقِ الإطارات المتحركة، واقصص الثابتة من الوسط. */
/** SVG يُرسم صورةً ثابتة على الجهاز قبل الرفع: الخادم لا يخزّن SVG (قد يحمل سكربت)، والصورة تظهر في كل مكان مثل غيرها. */
async function rasterizeSvg(file, side = 512) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    await img.decode();
    const canvas = document.createElement('canvas');
    canvas.width = side;
    canvas.height = side;
    const ctx = canvas.getContext('2d');
    const w = img.naturalWidth || side;
    const h = img.naturalHeight || side;
    const scale = Math.max(side / w, side / h);
    ctx.drawImage(img, (side - w * scale) / 2, (side - h * scale) / 2, w * scale, h * scale);
    return canvas;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function isSvgFile(file, head = '') {
  return file?.type === 'image/svg+xml' || /\.svg$/i.test(file?.name ?? '') || /^\s*(<\?xml[^>]*>\s*)?<svg[\s>]/i.test(head);
}

/** صورة لمحادثة: ضلعها الأطول 1600، وحجمها يصل بسرعة. المتحركة الصغيرة كما هي. يرجع الملف وأبعاده. */
export async function prepareChatImage(file) {
  const animated = String.fromCharCode(...new Uint8Array(await file.slice(0, 6).arrayBuffer())).startsWith('GIF8') ? 'image/gif' : await sniffAnimated(file);
  const bitmap = await createImageBitmap(file);
  const { width, height } = bitmap;
  if (animated && file.size <= MAX_UPLOAD) { bitmap.close?.(); return { blob: file, width, height, gif: true }; }
  if (animated) { bitmap.close?.(); throw new MediaError('too_large'); }
  const k = Math.min(1, 1600 / Math.max(width, height)), w = Math.max(1, Math.round(width * k)), h = Math.max(1, Math.round(height * k));
  const canvas = drawCrop(bitmap, { sx: 0, sy: 0, sw: width, sh: height }, { w, h });
  bitmap.close?.();
  return { blob: await encodeStatic(canvas, 420_000), width: w, height: h, gif: false };
}

export async function prepareRoomAvatar(file) {
  const head = await file.slice(0, 256).text().catch(() => '');
  if (isSvgFile(file, head)) return encodeStatic(await rasterizeSvg(file), 200_000);
  const header = new Uint8Array(await file.slice(0, 6).arrayBuffer());
  const gif = String.fromCharCode(...header).startsWith('GIF8');
  const animated = gif ? 'image/gif' : await sniffAnimated(file);
  if (animated) {
    // الملف الصغير الأصلي يحتفظ بإطاراته وجودته حتى في WebView بلا ImageDecoder.
    if (file.size <= MAX_UPLOAD) return file;
    const bitmap = await createImageBitmap(file);
    const side = Math.min(bitmap.width, bitmap.height);
    const rect = { sx: (bitmap.width - side) / 2, sy: (bitmap.height - side) / 2, sw: side, sh: side };
    bitmap.close?.();
    return encodeAnimated(file, animated, rect, 'avatar');
  }
  const bitmap = await createImageBitmap(file);
  const side = Math.min(bitmap.width, bitmap.height);
  const canvas = drawCrop(bitmap, { sx: (bitmap.width - side) / 2, sy: (bitmap.height - side) / 2, sw: side, sh: side }, { w: 320, h: 320 });
  bitmap.close?.();
  return encodeStatic(canvas, 200_000);
}
