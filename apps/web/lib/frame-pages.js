/**
 * صفحات الفريم على هذا الجهاز: تُجلب من مصدرها مرة، ثم تُقرأ من القرص. بطاقة المحادثة تعرض الصفحة المرسلة نفسها لا غلاف
 * العمل، وفتحها يبدأ منها، والمرة الثانية بلا شبكة.
 *
 * روابط صور المصادر تنتهي بعد ساعات، فالمحفوظ مع الفريم وقت إرساله لا يفتح غالبًا: قائمة الفصل تُطلب من جديد
 * (`resolveFramePages`) لكل فريم مرة. وما يُحفظ بعرض الشاشة لا بحجم المصدر.
 */
import { resolveFramePages } from './frame.js';
import { createStore } from './idb-store.js';

const DAY = 86_400_000;
const MB = 1024 * 1024;
const PAGE_WIDTH = 1080;
/** مصغّرة البطاقة: أعلى الصفحة بنسبة البطاقة (4:5) على شاشة كثيفة. */
const THUMB = Object.freeze({ width: 570, ratio: 5 / 4 });
const IN_MEMORY = 24;

const parse = (text, fallback) => { try { return JSON.parse(text ?? '') ?? fallback; } catch { return fallback; } };

/** صورة بعرض `width` على الأكثر، نصًا يُحفظ ويُعرض. `ratio`: أعلاها فقط بهذه النسبة. null: المنصة لا تسمح بقراءة بكسلاتها. */
async function redraw(src, width, ratio = null) {
  const img = new Image();
  img.src = src;
  await img.decode();
  const w = Math.min(width, img.naturalWidth), k = w / img.naturalWidth;
  const h = Math.round(ratio ? Math.min(w * ratio, img.naturalHeight * k) : img.naturalHeight * k);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  canvas.getContext('2d').drawImage(img, 0, 0, img.naturalWidth, h / k, 0, 0, w, h);
  const blob = await new Promise((resolve) => { canvas.toBlob(resolve, 'image/webp', 0.82); });
  if (!blob) return null;
  const text = await new Promise((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(r.result); r.onerror = () => reject(r.error); r.readAsDataURL(blob); });
  return { src: text, width: img.naturalWidth, height: img.naturalHeight };
}

/**
 * @param {{ pages: (sourceId: string, chapter: object) => Promise<object[]>, image: (sourceId: string, page: object) => Promise<{ src: string }>,
 *   store?: object, draw?: typeof redraw }} o
 */
export function createFramePages({ pages, image, draw = redraw, store = createStore({ name: 'vantara-frames', spaces: { page: { ttlMs: 180 * DAY, maxBytes: 80 * MB, maxEntryBytes: 12 * MB }, thumb: { ttlMs: 180 * DAY, maxBytes: 12 * MB } } }) }) {
  const memory = new Map(); // مفتاح ← وعد أو صورة، الأقدم استعمالًا أولًا
  const lists = new Map();
  const remember = (key, value) => { memory.delete(key); memory.set(key, value); if (memory.size > IN_MEMORY) memory.delete(memory.keys().next().value); return value; };
  let saves = 0;
  async function save(space, key, value) { await store.set(space, key, value); saves += 1; if (saves % 12 === 0) void store.sweep(); }

  /** صفحات الفريم بروابط اليوم. تفشل القائمة: المحفوظة قد تكفي، وتُطلب من جديد في المرة القادمة. */
  function list(frame) {
    if (!lists.has(frame.id)) {
      const stored = parse(frame.pages_json, []);
      const asked = Promise.resolve().then(() => pages(frame.source_id, parse(frame.chapter_json, {}))).then((fresh) => resolveFramePages(stored, fresh), () => { lists.delete(frame.id); return stored; });
      lists.set(frame.id, asked);
    }
    return lists.get(frame.id);
  }
  /** صورة واحدة لمفتاحها: من الذاكرة، ثم القرص، ثم `load`. طلبان معًا يشتركان في جلب واحد، والفشل لا يُحفظ. */
  function once(space, key, load) {
    const id = `${space}/${key}`;
    if (memory.has(id)) return Promise.resolve(remember(id, memory.get(id)));
    const asked = (async () => {
      const kept = (await store.get(space, key))?.value;
      return kept?.src ? kept : load();
    })();
    remember(id, asked);
    asked.then((value) => { if (memory.get(id) === asked) { if (value) memory.set(id, value); else memory.delete(id); } }, () => { if (memory.get(id) === asked) memory.delete(id); });
    return asked;
  }

  const page = (frame, i) => once('page', `${frame.id}/${i}`, async () => {
    const found = (await list(frame))[i];
    if (!found) throw new Error('page_missing');
    const { src } = await image(frame.source_id, found);
    const kept = await draw(src, PAGE_WIDTH).catch(() => null);
    if (kept) void save('page', `${frame.id}/${i}`, kept);
    return kept ?? { src, width: 0, height: 0 };
  });

  // بطاقات كثيرة ظهرت معًا: مصغّراتها بالدور، فلا يُسأل المصدر عن عشرة فصول في لحظة. ما فتحه المستخدم لا ينتظر الدور
  let turn = Promise.resolve();
  const inTurn = (run) => { const mine = turn.then(run); turn = mine.catch(() => {}); return mine; };

  return {
    page,
    /** مصغّرة أول صفحة. `fetch: false`: ما على الجهاز وحده، وnull إن لم تُجلب بعد. */
    thumb: (frame, { fetch = true } = {}) => once('thumb', frame.id, async () => {
      if (!fetch) return null;
      const full = await inTurn(() => page(frame, 0));
      const small = await draw(full.src, THUMB.width, THUMB.ratio).catch(() => null);
      if (!small) return full;
      const kept = { src: small.src, width: full.width, height: full.height };
      void save('thumb', frame.id, kept);
      return kept;
    }),
    /** المصغّرة إن كانت في الذاكرة الآن: تُرسم مع البطاقة في الإطار نفسه. */
    peek(frame) { const hit = memory.get(`thumb/${frame.id}`); return hit?.src ? hit : null; },
  };
}
