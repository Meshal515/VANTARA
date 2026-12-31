/**
 * خلفية الحرير في «من يتابع؟» — شادر v35 كما هو.
 *
 * لوحة أربع طبقات تنتقل بسلاسة (٦٥٠ مللي ثانية) حين يتغيّر الحساب في
 * المنتصف. بلا WebGL: تدرّج CSS بنفس الألوان، فالشاشة لا تبقى سوداء.
 *
 * الرسم يتوقف حين تُخفى الصفحة، ومع «تقليل الحركة» لا يتحرّك إلا وقت الانتقال.
 */

import { DEFAULT_SILK, hexToRgb01, paletteFromPixels, rgb01ToHex } from './silk-palette.js';

const VERTEX = 'attribute vec2 a_position;void main(){gl_Position=vec4(a_position,0.0,1.0);}';

const FRAGMENT = `#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif

uniform vec3 u_colors[8];
// Seven packed vectors + eight colour vectors = 15 fragment uniform vectors,
// one below WebGL1's guaranteed minimum. Macros preserve the public u_* API.
uniform vec4 u_scene;      // resolution.xy, time, colour count
uniform vec4 u_shape;      // scale, intensity, paramA, warp
uniform vec4 u_surface;    // detail, contrast, brightness, saturation
uniform vec4 u_finish;     // hue, vignette, blur, grain
uniform vec4 u_transform;  // seed, rotation, drift, OKLab toggle
uniform vec4 u_space;      // offset.xy, pointer.xy
uniform vec4 u_cursor;

#define u_resolution u_scene.xy
#define u_time u_scene.z
#define u_colorCount u_scene.w
#define u_scale u_shape.x
#define u_intensity u_shape.y
#define u_paramA u_shape.z
#define u_warp u_shape.w
#define u_detail u_surface.x
#define u_contrast u_surface.y
#define u_brightness u_surface.z
#define u_saturation u_surface.w
#define u_hue u_finish.x
#define u_vignette u_finish.y
#define u_blur u_finish.z
#define u_grain u_finish.w
#ifdef GL_FRAGMENT_PRECISION_HIGH
#define u_seed u_transform.x
#else
// Keep hash inputs inside mediump's guaranteed ±2^14 range.
#define u_seed mod(u_transform.x, 31.0)
#endif
#define u_rotate u_transform.y
#define u_drift u_transform.z
#define u_oklab u_transform.w
#define u_offset u_space.xy
#define u_mouse u_space.zw
#define u_cursorPresence u_cursor.x
#define u_cursorEffect u_cursor.y
#define u_cursorStrength u_cursor.z
#define u_cursorRadius u_cursor.w

float hash21(vec2 p) {
#ifndef GL_FRAGMENT_PRECISION_HIGH
  p = mod(p, 31.0);
#endif
  p = fract(p * vec2(234.34, 435.345));
  p += dot(p, p + 34.23);
  return fract(p.x * p.y);
}

// Even, un-structured white noise for film grain (Dave Hoskins hash12). The
// multiply hash above is fine for value noise but shows a faint axis-aligned
// mesh at integer fragment coords, which reads as a net over flat areas.
float grainHash(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

vec2 hash22(vec2 p) {
#ifndef GL_FRAGMENT_PRECISION_HIGH
  p = mod(p, 31.0);
#endif
  float n = sin(dot(p, vec2(41.0, 289.0)));
  return fract(vec2(15731.743, 7892.321) * n);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
    mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
    u.y);
}

float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 5; i++) {
    v += a * noise(p);
    p = p * 2.03 + vec2(17.0, 9.2);
    a *= 0.5;
  }
  return v;
}

// --- OKLab colour mixing (perceptual), gated by u_oklab -----------------------
vec3 srgbToLinear(vec3 c) {
  return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)),
    step(0.04045, c));
}
vec3 linearToSrgb(vec3 c) {
  // max() guards the sRGB branch: out-of-gamut OKLab interpolations can send a
  // channel negative, and pow(negative, …) is NaN which mix()/step() would
  // then propagate. The linear branch clips such channels to 0 downstream.
  return mix(c * 12.92, 1.055 * pow(max(c, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055,
    step(0.0031308, c));
}
vec3 linToOklab(vec3 c) {
  float l = 0.4122214708 * c.r + 0.5363325363 * c.g + 0.0514459929 * c.b;
  float m = 0.2119034982 * c.r + 0.6806995451 * c.g + 0.1073969566 * c.b;
  float s = 0.0883024619 * c.r + 0.2817188376 * c.g + 0.6299787005 * c.b;
  l = pow(max(l, 0.0), 1.0 / 3.0);
  m = pow(max(m, 0.0), 1.0 / 3.0);
  s = pow(max(s, 0.0), 1.0 / 3.0);
  return vec3(
    0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s);
}
vec3 oklabToLin(vec3 c) {
  float l = c.x + 0.3963377774 * c.y + 0.2158037573 * c.z;
  float m = c.x - 0.1055613458 * c.y - 0.0638541728 * c.z;
  float s = c.x - 0.0894841775 * c.y - 1.2914855480 * c.z;
  l = l * l * l; m = m * m * m; s = s * s * s;
  return vec3(
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s);
}
vec3 mixColour(vec3 a, vec3 b, float t) {
  if (u_oklab > 0.5) {
    vec3 la = linToOklab(srgbToLinear(a));
    vec3 lb = linToOklab(srgbToLinear(b));
    return clamp(linearToSrgb(oklabToLin(mix(la, lb, t))), 0.0, 1.0);
  }
  return mix(a, b, t);
}

// Mix through the recipe colours; x is clamped to 0..1. WebGL1 forbids
// dynamic uniform indexing in fragment shaders, hence the constant loop.
vec3 palette(float x) {
  float n = max(u_colorCount - 1.0, 1.0);
  float f = clamp(x, 0.0, 1.0) * n;
  vec3 col = u_colors[0];
  for (int i = 0; i < 7; i++) {
    if (float(i) < n)
      col = mixColour(col, u_colors[i + 1],
        smoothstep(0.0, 1.0, clamp(f - float(i), 0.0, 1.0)));
  }
  return col;
}

vec3 hueRotate(vec3 col, float a) {
  const mat3 toYIQ = mat3(0.299, 0.596, 0.211,
                          0.587, -0.274, -0.523,
                          0.114, -0.322, 0.312);
  const mat3 toRGB = mat3(1.0, 1.0, 1.0,
                          0.956, -0.272, -1.106,
                          0.621, -0.647, 1.703);
  vec3 yiq = toYIQ * col;
  float ca = cos(a), sa = sin(a);
  yiq = vec3(yiq.x, yiq.y * ca - yiq.z * sa, yiq.y * sa + yiq.z * ca);
  return toRGB * yiq;
}

vec3 shade(vec2 uv, vec2 p, float t) {
  vec2 q = p * 1.6;
  float amp = 0.25 + u_intensity * 0.85;
  for (float i = 1.0; i < 5.0; i += 1.0) {
    q.x += amp / i * cos(i * 2.4 * q.y + t * 0.8 + u_seed);
    q.y += amp / i * cos(i * 1.7 * q.x + t * 0.6);
  }
  return palette(0.5 + 0.5 * sin(q.x + q.y));
}

void main() {
  vec2 uv = gl_FragCoord.xy / u_resolution.xy;
  vec2 screenUv = uv;
  vec2 p = (gl_FragCoord.xy - 0.5 * u_resolution.xy)
    / min(u_resolution.x, u_resolution.y);
  float cursorMask = 0.0;

  // Cursor modes 1–3 are local distortions. Push shifts the same screen-space
  // coordinates before field transforms, so Zoom/Rotate don't change its feel.
  if (u_cursorPresence > 0.001) {
    // u_mouse is normalized to -1..1 in canvas space. Convert it to the same
    // aspect-corrected screen space as p so effects stay under the cursor.
    vec2 cursor = (0.5 * u_mouse * u_resolution.xy)
      / min(u_resolution.x, u_resolution.y);
    vec2 cursorDelta = p - cursor;
    if (u_cursorEffect < 0.5) {
      p += cursor * u_cursorPresence * u_cursorStrength * 0.55;
    } else {
      float cursorDistance = length(cursorDelta);
      vec2 cursorDirection = cursorDelta / max(cursorDistance, 0.0001);
      cursorMask = u_cursorPresence
        * (1.0 - smoothstep(0.0, u_cursorRadius, cursorDistance));
      if (u_cursorEffect < 1.5) {
        p -= cursorDirection * cursorMask * u_cursorStrength * 0.24;
      } else if (u_cursorEffect < 2.5) {
        float cursorAngle = cursorMask * u_cursorStrength * 2.2;
        float cc = cos(cursorAngle), cs = sin(cursorAngle);
        p = cursor + mat2(cc, -cs, cs, cc) * cursorDelta;
      } else if (u_cursorEffect < 3.5) {
        float ripple = sin(
          cursorDistance / max(u_cursorRadius, 0.001) * 18.0 - u_time * 5.0);
        p -= cursorDirection * ripple * cursorMask * u_cursorStrength * 0.07;
      }
    }
  }

  // Keep presets that read uv (rather than p) in the same warped space.
  uv = p * min(u_resolution.x, u_resolution.y) / u_resolution.xy + 0.5;
  p *= u_scale;
  // Field transform: rotate, pan, pointer push, slow drift.
  if (abs(u_rotate) > 0.0001) {
    float cr = cos(u_rotate), sr = sin(u_rotate);
    p = mat2(cr, -sr, sr, cr) * p;
  }
  p += u_offset;
  if (u_drift > 0.0001)
    p += u_drift * vec2(sin(u_time * 0.31), cos(u_time * 0.23));
  // Organic domain warp.
  if (u_warp > 0.0) {
    p += u_warp * (vec2(
      fbm(p * u_detail + u_seed),
      fbm(p * u_detail + vec2(5.2, 1.3))) - 0.5);
  }
  // Shade, with an optional soft 5-tap blur.
  vec3 col;
  if (u_blur > 0.0) {
    float e = u_blur;
    float pe = e * u_scale;
    vec2 uvE = vec2(e) * min(u_resolution.x, u_resolution.y) / u_resolution.xy;
    col  = shade(uv, p, u_time) * 0.36;
    col += shade(uv + vec2(uvE.x, 0.0), p + vec2(pe, 0.0), u_time) * 0.16;
    col += shade(uv - vec2(uvE.x, 0.0), p - vec2(pe, 0.0), u_time) * 0.16;
    col += shade(uv + vec2(0.0, uvE.y), p + vec2(0.0, pe), u_time) * 0.16;
    col += shade(uv - vec2(0.0, uvE.y), p - vec2(0.0, pe), u_time) * 0.16;
  } else {
    col = shade(uv, p, u_time);
  }
  // Post: contrast, saturation, hue, brightness, vignette, grain.
  if (abs(u_contrast - 1.0) > 0.0001)
    col = (col - 0.5) * u_contrast + 0.5;
  if (abs(u_saturation - 1.0) > 0.0001) {
    float luma = dot(col, vec3(0.299, 0.587, 0.114));
    col = mix(vec3(luma), col, u_saturation);
  }
  if (abs(u_hue) > 0.0001)
    col = hueRotate(col, u_hue);
  if (abs(u_brightness) > 0.0001)
    col += u_brightness;
  if (u_vignette > 0.0001) {
    float vd = length(screenUv - 0.5) * 1.41421356;
    col *= 1.0 - u_vignette * smoothstep(0.35, 1.0, vd);
  }
  if (u_cursorPresence > 0.001 && u_cursorEffect > 3.5)
    col += (vec3(0.18) + col * 0.12) * cursorMask * u_cursorStrength;
  if (u_grain > 0.0001)
    col += (grainHash(
      gl_FragCoord.xy + vec2(u_seed * 17.0, u_seed * 31.0)) - 0.5) * u_grain;
  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}`;

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const mix3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const TRANSITION_MS = 650;

function fallback(canvas, initial) {
  const host = canvas.parentElement;
  canvas.style.display = 'none';
  const paint = (p) => {
    const c = p.map(rgb01ToHex);
    host.style.background =
      `radial-gradient(115% 80% at 50% 0%,${c[3]},transparent 62%),` +
      `radial-gradient(95% 75% at 12% 100%,${c[2]},transparent 62%),` +
      `linear-gradient(180deg,${c[1]},${c[0]})`;
  };
  paint(initial);
  return { setPalette: paint, pause() {}, resume() {}, setCovered() {}, destroy() {} };
}

export function createSilk(canvas, initialPalette = null) {
  const initial = Array.isArray(initialPalette) && initialPalette.length >= 4
    ? initialPalette
    : DEFAULT_SILK.map(hexToRgb01);
  const gl = canvas.getContext('webgl', { alpha: false, antialias: false, powerPreference: 'low-power' });
  if (!gl) return fallback(canvas, initial);

  const shader = (type, src) => {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
      gl.deleteShader(s);
      return null;
    }
    return s;
  };
  const vs = shader(gl.VERTEX_SHADER, VERTEX);
  const fs = shader(gl.FRAGMENT_SHADER, FRAGMENT);
  if (!vs || !fs) return fallback(canvas, initial);
  const program = gl.createProgram();
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return fallback(canvas, initial);
  gl.useProgram(program);

  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const position = gl.getAttribLocation(program, 'a_position');
  gl.enableVertexAttribArray(position);
  gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);

  const U = {
    colors: gl.getUniformLocation(program, 'u_colors[0]'),
    scene: gl.getUniformLocation(program, 'u_scene'),
    shape: gl.getUniformLocation(program, 'u_shape'),
    surface: gl.getUniformLocation(program, 'u_surface'),
    finish: gl.getUniformLocation(program, 'u_finish'),
    transform: gl.getUniformLocation(program, 'u_transform'),
    space: gl.getUniformLocation(program, 'u_space'),
    cursor: gl.getUniformLocation(program, 'u_cursor'),
  };
  // قيم v35 كما ضُبطت بالعين؛ تغييرها يغيّر شكل الحرير لا لونه
  gl.uniform4f(U.shape, 1.26, 0.28, 0.5, 0.0);
  gl.uniform4f(U.surface, 2.4, 1.11, 0.0, 1.0);
  gl.uniform4f(U.finish, 0.0, 0.0, 0.0, 0.05);
  gl.uniform4f(U.transform, 1581.0, 0.0, 0.0, 0.0);
  gl.uniform4f(U.space, 0.0, 0.0, 0.0, 0.0);
  gl.uniform4f(U.cursor, 0.0, 2.0, 0.65, 0.46);

  let current = initial.map((x) => x.slice());
  let from = current.map((x) => x.slice());
  let to = current.map((x) => x.slice());
  let transition = 0;
  let frame = null;
  let running = true;
  let cw = 1;
  let ch = 1;
  const start = performance.now();
  const reduce = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');

  const upload = (p) => {
    const packed = [];
    for (let i = 0; i < 8; i++) packed.push(...(p[Math.min(i, 3)] || p[3]));
    gl.uniform3fv(U.colors, new Float32Array(packed));
  };
  const resize = () => {
    const r = canvas.getBoundingClientRect();
    // تدرّج ناعم بلا حواف: كثافة 1 مطابقة بصريًا وأخف بأربعة أضعاف على شاشات 2x (الجولة الثانية)
    const dpr = 1;
    canvas.width = Math.max(1, Math.round(r.width * dpr));
    canvas.height = Math.max(1, Math.round(r.height * dpr));
    cw = canvas.width;
    ch = canvas.height;
    gl.viewport(0, 0, cw, ch);
  };
  const interp = (a, b, t) => a.map((c, i) => mix3(c, b[i], t));
  const draw = (now) => {
    if (!running) return;
    const t = transition ? clamp((now - transition) / TRANSITION_MS, 0, 1) : 1;
    const e = 1 - Math.pow(1 - t, 3);
    current = interp(from, to, e);
    if (t >= 1 && transition) {
      from = to.map((x) => x.slice());
      transition = 0;
    }
    upload(current);
    gl.uniform4f(U.scene, cw, ch, ((now - start) / 1000) * 0.76, 4.0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    frame = !reduce?.matches || transition ? requestAnimationFrame(draw) : null;
  };
  // خارج الشاشة لا رسم (الجولة الثانية من التفتيش): كان الحرير يُرسم كل إطار ولو كان البنر فوق الشاشة
  // والقائمة تُمرَّر، فيزاحم التمرير ويستهلك البطارية. لا يتوقف إلا بخروج التطبيق كله.
  let onScreen = true;
  // مغطّى بطبقة معتمة (صفحات الموحد الفرعية): على الشاشة عند IntersectionObserver لكنه لا يُرى. كان يُرسم كل
  // إطار تحتها فيزاحم حركة الطبقة نفسها (6 إطارات في نصف ثانية مقابل 31 بلا رسمه، في «جدول البث»)
  let covered = false;
  const play = () => {
    if (frame === null && running && onScreen && !covered && !document.hidden) frame = requestAnimationFrame(draw);
  };
  const pause = () => {
    if (frame !== null) cancelAnimationFrame(frame);
    frame = null;
  };
  const setPalette = (p) => {
    const now = performance.now();
    if (transition) {
      const q = clamp((now - transition) / TRANSITION_MS, 0, 1);
      from = interp(from, to, 1 - Math.pow(1 - q, 3));
    } else {
      from = current.map((x) => x.slice());
    }
    to = p.map((x) => x.slice());
    transition = now;
    play();
  };
  const observer = new ResizeObserver(() => {
    resize();
    play();
  });
  observer.observe(canvas);
  const visibility = () => (document.hidden ? pause() : play());
  document.addEventListener('visibilitychange', visibility);
  const seen = typeof IntersectionObserver === 'function'
    ? new IntersectionObserver((entries) => {
      onScreen = entries.some((e) => e.isIntersecting);
      if (onScreen) play(); else pause();
    })
    : null;
  seen?.observe(canvas);
  resize();
  upload(current);
  play();

  return {
    setPalette,
    pause,
    resume: play,
    /** تغطيه طبقة معتمة أو تنكشف عنه: لا رسم ما دام مغطّى، ولا يعيده لون جديد أو تغيّر مقاس. */
    setCovered(on) {
      covered = Boolean(on);
      if (covered) pause(); else play();
    },
    destroy() {
      running = false;
      pause();
      observer.disconnect();
      seen?.disconnect();
      document.removeEventListener('visibilitychange', visibility);
      gl.deleteBuffer(buffer);
      gl.deleteProgram(program);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    },
  };
}

// ───────────────────────── لوحة الصورة ─────────────────────────

const cache = new Map();
const STORE_KEY = 'vantara.silk.v1';

function stored() {
  try {
    return JSON.parse(localStorage.getItem(STORE_KEY) ?? '{}');
  } catch {
    return {};
  }
}

const MAX_STORED = 64;
/**
 * رابط blob: يموت مع إغلاق التطبيق وdata: هو الصورة نفسها: حفظ أيهما مفتاحًا كان يكبّر localStorage مع كل فتح بلا أن
 * يُقرأ مرة أخرى. والأقدم يخرج بعد [MAX_STORED].
 */
function remember(src, palette) {
  if (/^(?:blob|data):/i.test(src)) return;
  const { [src]: _old, ...rest } = stored();
  const kept = Object.entries(rest).filter(([k]) => !/^(?:blob|data):/i.test(k)).slice(1 - MAX_STORED);
  try { localStorage.setItem(STORE_KEY, JSON.stringify(Object.fromEntries([...kept, [src, palette.map(rgb01ToHex)]]))); } catch { /* لون يُعاد حسابه */ }
}

/** اللوحة المحفوظة لصورة، بلا انتظار. `null` إن لم تُحلَّل بعد. */
export function cachedSilkPalette(src) {
  if (!src) return null;
  if (cache.has(src)) return cache.get(src);
  const hex = stored()[src];
  if (!Array.isArray(hex) || hex.length < 4) return null;
  const palette = hex.map(hexToRgb01);
  cache.set(src, palette);
  return palette;
}

/**
 * لوحة صورة، تُحلَّل **مرة واحدة** وتُحفظ.
 *
 * تُحمَّل نسخةٌ مستقلة بـCORS للقراءة وحدها؛ الصورة الظاهرة لا تُلمس. لو
 * وُضع `crossOrigin` على الظاهرة لاختفت كلها على خادمٍ لا يرسل ترويسات CORS،
 * وهنا يفشل التحليل وحده فتبقى لوحة الحساب الفورية.
 *
 * وv35 كان يعيد العيّنة كل ٩٠ مللي ثانية طوال ظهور الشاشة — تكلفة بطارية
 * بلا فائدة لصورة ثابتة.
 */
export function silkPaletteForSrc(src) {
  const known = cachedSilkPalette(src);
  if (known || !src) return Promise.resolve(known);
  return new Promise((resolve) => {
    const image = new Image();
    image.crossOrigin = 'anonymous';
    image.decoding = 'async';
    image.addEventListener('error', () => resolve(null), { once: true });
    image.addEventListener(
      'load',
      () => {
        const sample = document.createElement('canvas');
        sample.width = 28;
        sample.height = 28;
        const ctx = sample.getContext('2d', { willReadFrequently: true });
        try {
          ctx.drawImage(image, 0, 0, 28, 28);
          const palette = paletteFromPixels(ctx.getImageData(0, 0, 28, 28).data);
          cache.set(src, palette);
          try {
            remember(src, palette);
          } catch {
            // الحصة ممتلئة: الكاش في الذاكرة يكفي لهذه الجلسة
          }
          resolve(palette);
        } catch {
          // قماشٌ مُلطَّخ أو سياق غير متاح
          resolve(null);
        }
      },
      { once: true },
    );
    image.src = src;
  });
}

/**
 * صورة متحركة يشغّلها التطبيق بنفسه، والحرير يتبعها إطارًا بإطار.
 *
 * `drawImage` على صورة متحركة يرسم إطارها الأول دائمًا (هكذا المواصفة)،
 * فقراءة الصورة الظاهرة لا ترى الحركة. لذا تُفكّ الإطارات بـ`ImageDecoder`
 * وتُرسم على canvas مكان الصورة، ولكل إطار لوحته محسوبة مسبقًا — الوجه
 * والحرير على نفس الساعة، لا يسبق أحدهما الآخر.
 *
 * صورة ثابتة، أو متصفح بلا `ImageDecoder`، تبقى كما هي بلا أي تكلفة.
 * يتوقف حين تخرج الصورة من الصفحة، ويستريح والتطبيق في الخلفية.
 */
export function followImage(img, onPalette) {
  let stopped = false;
  let timer = 0;
  let decoder = null;
  let view = null;
  /**
   * فشل فكّ إطار (WebView، ذاكرة، ملف غريب) كان يوقف التشغيل وتبقى اللوحة على إطار واحد: صورة GIF المتحركة تظهر
   * ثابتة (بلاغ المالك، 4 ديسمبر 2026). الآن ترجع الصورة الأصلية مكانها فيشغّلها المتصفح متحركة بنفسه، والحرير
   * فقط يفقد تتبّع الإطارات. التوقف المقصود (خرجت الصورة من الصفحة) لا يرجعها.
   */
  const giveBack = () => {
    if (view?.isConnected && !img.isConnected) view.replaceWith(img);
  };
  const stop = () => {
    stopped = true;
    clearTimeout(timer);
    try {
      decoder?.close();
    } catch {
      // مغلق أصلًا
    }
  };
  void (async () => {
    if (typeof ImageDecoder === 'undefined') return;
    const response = await fetch(img.currentSrc || img.src, { mode: 'cors' }).catch(() => null);
    if (!response?.ok || stopped) return;
    const type = (response.headers.get('content-type') || '').split(';')[0].trim();
    if (!['image/gif', 'image/webp', 'image/png', 'image/apng', 'image/avif'].includes(type)) return;
    if (!(await ImageDecoder.isTypeSupported(type).catch(() => false))) return;
    decoder = new ImageDecoder({ data: await response.arrayBuffer(), type });
    await decoder.tracks.ready;
    await decoder.completed;
    const count = Math.min(decoder.tracks.selectedTrack?.frameCount ?? 1, 400);
    if (count < 2 || stopped) return stop();

    // اللوحات تُحسب مع أول عرض لكل إطار ثم تُحفظ: التشغيل يبدأ فورًا بلا
    // انتظار فكّ الإطارات كلها أولًا
    const sample = document.createElement('canvas');
    sample.width = 28;
    sample.height = 28;
    const sg = sample.getContext('2d', { willReadFrequently: true });
    const palettes = new Array(count);
    if (stopped || !img.isConnected) return stop();

    view = document.createElement('canvas');
    view.className = img.className;
    view.setAttribute('aria-hidden', 'true');
    const g = view.getContext('2d');
    let frame = 0;
    const play = async () => {
      if (stopped) return;
      if (!view.isConnected) return stop();
      if (document.hidden) {
        timer = setTimeout(play, 500);
        return;
      }
      const started = performance.now();
      const { image } = await decoder.decode({ frameIndex: frame }).catch(() => ({ image: null }));
      if (stopped) return stop();
      if (!image) { giveBack(); return stop(); }
      if (view.width !== image.displayWidth) {
        view.width = image.displayWidth;
        view.height = image.displayHeight;
      }
      g.drawImage(image, 0, 0);
      if (!palettes[frame]) {
        sg.clearRect(0, 0, 28, 28);
        sg.drawImage(image, 0, 0, 28, 28);
        palettes[frame] = paletteFromPixels(sg.getImageData(0, 0, 28, 28).data);
      }
      const delay = Math.max(20, (image.duration ?? 100_000) / 1000);
      image.close();
      onPalette(palettes[frame]);
      const wait = delay - (performance.now() - started);
      frame = (frame + 1) % count;
      timer = setTimeout(play, Math.max(0, wait));
    };
    img.replaceWith(view);
    await play();
  })().catch(() => { giveBack(); stop(); });
  return stop;
}
