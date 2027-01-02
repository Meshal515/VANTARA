/**
 * قرار فن العمل الواحد في VANTARA: غلافه وبنره، يُحسم مرة لكل عمل ويُقرأ من كل الشاشات (البطاقة، صفحة العمل،
 * المكتبة، الرائج، آخر التحديثات، البحث، الموحد). لا تحسم شاشة غلافها بنفسها.
 *
 * قاعدة الغلاف (قرار المالك، 16 نوفمبر 2026): **أول غلاف مقبول يصل يفوز ولا يتبدل**، رسميًا كان أو من مصدر،
 * إلا إن حُذف المصدر الذي جاء منه (forgetSources). «مقبول» = عرضه MIN_COVER_WIDTH فأكثر بنسبة غلاف معقولة. كان
 * الحسم ينتظر AniList حتى 6 ثوانٍ وKitsu وقياس كل المرشحين ثم يختار «الأفضل»، فتبقى بطاقة المانجا هيكلًا فارغًا
 * بينما الأنمي يعرض ملصقه فورًا. لا مقبول حتى المهلة: الأفضل مما وصل (chooseCover) كما كان.
 *   - البنر عريض حقيقي (≥1200px و≥1.6:1)، وإلا الغلاف بطريقة الغلاف (wide=false). يُكمَّل البنر بعد الحسم
 *     من الرسمي إن وصل في المهلة؛ الغلاف لا يتغير.
 *
 * وما يضيفه هذا الملف: ذاكرة واحدة بهوية العمل، ومعها أبعاد الصورة الحقيقية (فيحجز كل نمط مكانها بنسبتها:
 * لا فراغ ولا قص ولا قفزة)، وحسم واحد في آنٍ لكل عمل، وقياس واحد لكل رابط مهما طلبته الشاشات.
 * الترحيل: قرار محفوظ بالصيغة السابقة (vantara.manga.art.v2) يُقرأ ولا يُمسح.
 */
import { chooseBanner, chooseCover, probe as probeImage } from './manga-art.js';
import { storageFor } from './roomy-storage.js';
import { saveWithRelief } from './storage-relief.js';
import { artRank } from './manga-cover.js';

const KEY = 'vantara.art.v1';
const LEGACY = 'vantara.manga.art.v2';
const MAX = 3000;
/** أقل عرض لغلاف يفوز بالوصول أولًا: مصغّرات المصادر (100×130) لا تُثبَّت مكان غلاف حقيقي. */
export const MIN_COVER_WIDTH = 200;
const acceptable = (m) => m && m.width >= MIN_COVER_WIDTH && m.height > 0 && m.width / m.height >= 0.4 && m.width / m.height <= 1.1;

/** رابط غلاف رسمي (AniList) بشكله: يُعامل رسميًا ولو جاء من الخادم أو بطاقة. */
export const isOfficialArt = (url) => /\/\/s\d+\.anilist\.co\/|\/\/img\.anili\.st\//.test(String(url ?? ''));

/** كم يُنتظر غلاف مصدر أعلى مرتبة بعد وصول غلاف مقبول دونه. مرة للعمل، ثم يثبت. */
const GRACE_MS = 900;
/**
 * غلاف أجمل وُجد والتطبيق مفتوح يُحفظ في `next` ويُلبس من الفتحة التالية: لا يتبدل غلاف تحت العين، ولا يختلف من البطاقة إلى صفحتها (بلاغ المالك: «الغلاف من برا شي
 * ومن داخل شي»). البنر العريض القائم يبقى.
 */
function adopt({ next, ...d }) {
  if (d.cover && artRank(next) >= artRank(d)) return d;
  return { ...next, ...(d.wide && !next.wide ? { banner: d.banner, wide: true, bw: d.bw ?? null, bh: d.bh ?? null } : {}), ...(d.seen ? { seen: d.seen } : {}) };
}

/**
 * @param {{ storage?: Storage|null, probe?: (url: string, ms?: number) => Promise<{url:string,width:number,height:number}|null> }} [o]
 */
export function createArtStore({ storage = storageFor(KEY), probe = probeImage, refsOf = (id) => [id] } = {}) {
  let all = null;
  let legacy = undefined;
  const read = () => {
    if (all) return all;
    try { all = JSON.parse(storage?.getItem(KEY) ?? '{}') ?? {}; } catch { all = {}; }
    for (const [id, d] of Object.entries(all)) if (d?.next) all[id] = adopt(d);
    return all;
  };
  let timer = null;
  const persist = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      const keys = Object.keys(all);
      for (const k of keys.slice(0, Math.max(0, keys.length - MAX))) delete all[k];
      // فشل الحفظ (تخزين ممتلئ) يُعلن (SY2): القرار يبقى للجلسة، لكن ضياعه يعني غلافًا آخر بعد إعادة الفتح
      saveWithRelief(storage, KEY, JSON.stringify(all));
    }, 300);
  };
  const legacyOf = (id) => {
    if (legacy === undefined) { try { legacy = JSON.parse(storage?.getItem(LEGACY) ?? 'null'); } catch { legacy = null; } }
    const old = legacy?.[id];
    return old?.cover ? { cover: old.cover, banner: old.banner ?? null, wide: Boolean(old.wide), w: null, h: null } : null;
  };
  const listeners = new Set();
  const inflight = new Map();
  const probes = new Map();
  /** قياس واحد لكل رابط في الجلسة: البطاقة وصفحة العمل تشتركان فيه. الفشل لا يُحفظ (قد ينجح لاحقًا). */
  const measure = (url, ms) => {
    if (!url) return Promise.resolve(null);
    if (!probes.has(url)) probes.set(url, probe(url, ms).then((m) => { if (!m) probes.delete(url); return m; }));
    return probes.get(url);
  };

  /** القرار المحفوظ للعمل أو null. متزامن: يُقرأ قبل أي رسم فيُحجز المكان بنسبته من أول إطار. */
  function get(id) {
    if (!id) return null;
    const hit = read()[id];
    if (hit?.cover) return hit;
    const old = legacyOf(id);
    if (old) { all[id] = old; persist(); return old; }
    // المرحلة 1 من خطة المانجا (CV4): العمل نفسه بمرجع آخر (قبل الدمج أو بعده) حُسم غلافه: يُنسخ القرار
    // كما هو إلى المرجع الحالي فلا يُحسم غلاف ثانٍ بعد العرض، والأصل يبقى. انتقالي حتى الهوية الداخلية الثابتة.
    for (const ref of refsOf(id)) {
      if (ref === id) continue;
      const other = all[ref] ?? legacyOf(ref);
      if (other?.cover) { all[id] = { ...other, ...(hit?.next ? { next: hit.next } : {}) }; persist(); return all[id]; }
    }
    return null;
  }

  /**
   * يحسم فن العمل مرة (ومن يطلبه في الأثناء ينتظر الحسم نفسه). القرار المحفوظ يُعاد فورًا بلا شبكة إلا أن
   * يُطلب `refresh`. ومع `later`: يُبحث عن أجمل منه ويُحفظ للفتحة التالية (adopt)، والمعروض لا يتغير.
   * @param {string} id هوية العمل الثابتة (ref)
   * @param {{ official?: Promise<{cover?:string|null, banner?:string|null}|null>|null, sources?: string[], wideHint?: string|null, deadlineMs?: number, refresh?: boolean }} o
   */
  function decide(id, { official = null, sources = [], wideHint = null, deadlineMs = 6000, refresh = false, later = false } = {}) {
    const known = get(id);
    if (known && !refresh && !later && known.w) return Promise.resolve(known);
    if (inflight.has(id)) return inflight.get(id);
    const job = new Promise((resolveJob) => {
      const start = Date.now();
      const left = () => Math.max(500, deadlineMs - (Date.now() - start));
      // مرشح المصدر: رابط، أو { url, sid } ليُعرف مصدره فيُعاد الحسم إن حُذف
      const seen = new Set();
      // url قد يكون وعدًا (غلاف المحرّك المحفوظ ثم الرابط): يدخل السباق لحظة وصوله، لا ينتظر غيره
      // origin (CV1): الرابط الأصلي حين يكون url ملفًا محليًا محفوظًا (غلاف المحرّك). القرار يُحفظ بالأصل، والملف كاش
      // فقط (covers.js): كان المسار المحلي هو القرار، فإذا قلّمه المحرّك (MAX_COVERS) ضاع الغلاف وحُسم غيره
      const cands = sources.map((c) => (typeof c === 'string' || typeof c?.then === 'function' ? { url: c, sid: null, origin: null } : { url: c?.url, sid: c?.sid ?? null, origin: c?.origin ?? null, rank: Number.isFinite(c?.rank) ? c.rank : 0 }))
        .filter((c) => c.url && (typeof c.url !== 'string' || (!seen.has(c.url) && seen.add(c.url)))).slice(0, 8);
      const measured = [];
      let winner = null;
      const save = (decision) => {
        const next = read()[id]?.next;
        delete all[id];
        all[id] = next && !decision.next ? { ...decision, next } : decision;
        persist();
        for (const fn of listeners) fn(id, decision);
        return decision;
      };
      const isLazyOfficial = typeof official === 'function';
      const settle = (m) => {
        if (winner) return;
        // سياسة أغلفة المانجا (Section 03): لا يُستبدل غلاف عالي الجودة قائم بغلاف أقل جودة
        // غلاف AniList القائم ليس حدًّا لغلاف المصدر، والضخم (تيم إكس حتى 2400) لا يُقاس عليه بأكثر من 800
        if (known?.cover && known.w >= 400 && m.width < (later ? Math.min(known.w, 800) : known.w) * 0.75 && !(later && isOfficialArt(known.cover))) {
          winner = { url: known.cover, width: known.w, height: known.h ?? Math.round(known.w * 1.45), sid: known.sid ?? null };
          resolveJob(known);
          return;
        }
        winner = m;
        if (later) {
          const d = read()[id];
          all[id] = { ...(d ?? {}), next: { cover: m.url, w: m.width, h: m.height, banner: m.url, wide: false, bw: m.width, bh: m.height, sid: m.sid ?? null } };
          persist();
          return resolveJob(known ?? null);
        }
        // البنر لا ينتظر: الغلاف بطريقة الغلاف الآن، والبنر العريض يُكمَّل إن وصل (الغلاف ثابت)
        resolveJob(save({ cover: m.url, w: m.width, h: m.height, banner: m.url, wide: false, bw: m.width, bh: m.height, sid: m.sid ?? null }));
      };
      const consider = (m) => {
        if (!m) return;
        measured.push(m);
        if (!acceptable(m)) return;
        if (!best || m.rank < best.rank) best = m;
        pick();
      };
      // الأعلى مرتبة لا الأسرع: ما دام أعلى منه لم يرد يُنتظر لحظة، وإن ردّ كل من فوقه حُسم فورًا
      const waiting = new Set(cands);
      let best = null, grace = null;
      const pick = () => {
        if (winner || !best) return;
        if (![...waiting].some((c) => c.rank < best.rank)) return settle(best);
        // في الخلفية لا أحد ينتظر: يُعطى الأعلى مهلته كلها
        if (!later) grace ??= setTimeout(() => settle(best), Math.min(GRACE_MS, Math.max(0, left())));
      };
      const srcDone = cands.map((c) => Promise.resolve(c.url).catch(() => null).then((url) => url && measure(url, left()).then((m) => consider(m && { ...m, url: c.origin || m.url, official: isOfficialArt(url), sid: isOfficialArt(url) ? null : c.sid, rank: c.rank }))).catch(() => {}).then(() => { waiting.delete(c); pick(); }));
      const runOfficial = async () => {
        if (!official) return null;
        const offPromise = isLazyOfficial ? Promise.resolve().then(() => official()) : Promise.resolve(official);
        const off = await Promise.race([offPromise.catch(() => null), new Promise((r) => setTimeout(() => r(null), left()))]);
        const covers = [...new Set([off?.cover, ...(off?.more ?? []).map((x) => x?.cover)].filter(Boolean))];
        const bannerUrls = [...new Set([off?.banner, ...(off?.more ?? []).map((x) => x?.banner), wideHint].filter(Boolean))];
        const [, banners] = await Promise.all([
          Promise.all(covers.map((u) => measure(u, left()).then((m) => consider(m && { ...m, official: true, sid: null, rank: 0 })))),
          Promise.all(bannerUrls.map((u) => measure(u, left()))),
        ]);
        return banners.filter(Boolean).filter((b) => chooseBanner(b, [])?.wide).sort((x, y) => x.width * x.height - y.width * y.height).at(-1) ?? null;
      };
      const eagerOffDone = !isLazyOfficial ? runOfficial().catch(() => null) : null;
      void (async () => {
        await Promise.all(srcDone);
        clearTimeout(grace);
        if (later) {
          // ما جُرّب من الأعلى ولم يصلح لا يُعاد كل يوم
          const d = read()[id], lost = [...new Set(cands.map((c) => c.sid))].filter((sid) => sid && sid !== d?.next?.sid);
          if (d && lost.length) { all[id] = { ...d, seen: { ...(d.seen ?? {}), ...Object.fromEntries(lost.map((sid) => [sid, Date.now()])) } }; persist(); }
          if (!winner) resolveJob(known ?? null);
          return;
        }
        // مع الموفّر الكسول (سياسة Section 03): لا يُستدعى AniList/MangaDex إلا إذا فشلت أغلفة المصادر أو غابت
        const wideBanner = isLazyOfficial
          ? (winner ? null : await runOfficial().catch(() => null))
          : await eagerOffDone;
        if (!winner) {
          // لا غلاف مقبول في المهلة: الأفضل مما وصل (قاعدة الجودة القديمة) أو القرار السابق
          const cover = chooseCover(measured);
          if (!cover) return resolveJob(known ?? null);
          settle(cover);
        }
        const d = get(id);
        if (wideBanner && d && d.cover === winner.url && !d.wide) save({ ...d, banner: wideBanner.url, wide: true, bw: wideBanner.width, bh: wideBanner.height });
      })().catch(() => { if (!winner) resolveJob(known ?? null); });
    }).finally(() => inflight.delete(id));
    inflight.set(id, job);
    return job;
  }

  /** حُذف مصدر: قرارات أغلفته تُنسى فتُحسم من جديد (الرسمية بلا مصدر تبقى). `installed` معرّفات المصادر المثبتة. */
  function forgetSources(installed) {
    read();
    let changed = false;
    for (const [id, d] of Object.entries(all)) {
      if (d?.next?.sid && !installed.has(d.next.sid)) { const { next: _, ...rest } = d; all[id] = rest; changed = true; }
      if (d?.sid && !installed.has(d.sid)) { delete all[id]; changed = true; }
    }
    if (changed) persist();
    return changed;
  }

  /**
   * البنر الرسمي وصل بعد أن حُسم الغلاف من مصدره: يُكمَّل القرار ولا يتبدل الغلاف، فالفتحة التالية تبدأ به. `m` null: سُئل ولا بنر له،
   * فلا يُسأل من جديد قبل ASK_AGAIN_MS.
   */
  function widen(id, m, now = Date.now()) {
    const d = get(id);
    if (!d?.cover || d.wide) return false;
    const { asked: _, ...rest } = d;
    all[id] = m?.url ? { ...rest, banner: m.url, wide: true, bw: m.width ?? null, bh: m.height ?? null } : { ...d, asked: now };
    persist();
    if (m?.url) for (const fn of listeners) fn(id, all[id]);
    return Boolean(m?.url);
  }
  const lacksWide = (id, now = Date.now()) => { const d = get(id); return Boolean(d?.cover) && !d.wide && !(now - (d.asked ?? 0) < ASK_AGAIN_MS); };

  return {
    get,
    decide,
    widen,
    lacksWide,
    forgetSources,
    /** يُنادى حين يُحسم فن عمل: الشاشات الظاهرة التي تنتظره ترسمه (مرة، بلا تبديل لما ظهر). */
    onDecided(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    /**
     * فشل عرض الغلاف المحسوم بعد تجربة الكاش والرابط الأصلي (CV3). فشل لحظي (شبكة، 403 مرة) لا يمحو القرار:
     * يُعدّ فقط، والفتحة التالية تعيد المحاولة بالغلاف نفسه. يُنسى فقط إن مات الرابط فعلًا: STRIKES فشلًا تمتد
     * يومًا على الأقل. قرار قديم مساره ملف محلي بلا أصل (قبل CV1) لا يُستعاد، فيُنسى فورًا كما كان.
     * يعيد true إن نُسي القرار.
     */
    failed(id, now = Date.now()) {
      const d = read()[id];
      if (!d) return false;
      if (isLocalArt(d.cover)) { this.forget(id); return true; }
      const fail = { n: (d.fail?.n ?? 0) + 1, at: d.fail?.at ?? now };
      if (fail.n >= STRIKES && now - fail.at >= STRIKE_SPAN_MS) { this.forget(id); return true; }
      all[id] = { ...d, fail };
      persist();
      return false;
    },
    /** ظهر الغلاف المحسوم: تُصفّر محاولات الفشل. */
    shown(id) {
      const d = read()[id];
      if (!d?.fail) return;
      const { fail: _, ...rest } = d;
      all[id] = rest;
      persist();
    },
    /** يُنسى القرار فيُحسم من جديد في الفتحة التالية (رابط مات فعلًا، أو قرار قديم بلا أصل). */
    forget(id) {
      read();
      const dead = all[id]?.cover ?? null;
      let changed = false;
      if (id in all) { delete all[id]; changed = true; }
      // والقرار نفسه في مراجع العمل الأخرى (المرحلة 1): لا يُنسخ رابط ميت من جديد إلى البطاقة
      if (dead) for (const ref of refsOf(id)) if (ref !== id && all[ref]?.cover === dead) { delete all[ref]; changed = true; }
      if (changed) persist();
    },
  };
}

/** CV3: فشل الرابط الأصلي ثلاث مرات على امتداد يوم = رابط ميت فعلًا؛ أقل من ذلك فشل لحظي لا يمحو القرار. */
const STRIKES = 3;
/** عمل لا بنر له اليوم قد يصير له: يُسأل عنه مرة كل أسبوعين. */
const ASK_AGAIN_MS = 14 * 24 * 60 * 60_000;
const STRIKE_SPAN_MS = 24 * 60 * 60_000;
/** مسار ملف محلي (غلاف محفوظ على الجهاز) لا رابط أصلي: لا يُستعاد إن حُذف الملف. */
export const isLocalArt = (url) => /_capacitor_file_|^file:|^blob:|^data:|^content:/.test(String(url ?? ''));
/**
 * رابط يصلح أن يُحفظ لما بعد الجلسة: رابط ويب حقيقي، لا رابط ذاكرة مؤقت (blob: يموت بإغلاق التطبيق) ولا ملف محلي
 * قد يُحذف. بلاغ المالك (20 نوفمبر): بنر عمل محمّل فُتح من «على الجهاز» حُفظ رابطه المؤقت «بنرًا ظهر»، فظهرت
 * صورة مكسورة في الفتح التالي حتى مع الإنترنت.
 */
export const isDurableArtUrl = (url) => /^https?:\/\//i.test(String(url ?? '')) && !isLocalArt(url) && !/^https?:\/\/(localhost|127\.0\.0\.1)[:/]/i.test(String(url));

/** حدود نسبة الغلاف المحجوزة: غلاف شاذ (شريط طويل جدًا أو صورة عريضة) لا يكسر تخطيط النمط؛ يُقص قليلًا. */
export const COVER_RATIO = Object.freeze({ min: 0.55, max: 0.85 });
/** نسبة الفن للحجز في CSS (aspect-ratio) أو null بلا أبعاد معروفة. الغلاف محصور في COVER_RATIO. */
export const artRatio = (d, which = 'cover') => {
  const w = which === 'banner' ? d?.bw : d?.w, h = which === 'banner' ? d?.bh : d?.h;
  if (!(w > 0 && h > 0)) return null;
  if (which === 'cover' && (w / h < COVER_RATIO.min || w / h > COVER_RATIO.max)) return String(Math.min(COVER_RATIO.max, Math.max(COVER_RATIO.min, w / h)));
  return `${w} / ${h}`;
};
