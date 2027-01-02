/**
 * «إنجليزي فقط» في التطبيق الحي: متى يُراجع العمل التالي، ومتى يقف. المحرك نفسه في english-only.js، والصفحة في discover/english.js.
 *
 * المراجعة لا تزاحم أحدًا: عمل واحد في المرة، والتطبيق ظاهر، ولا إصبع على الشاشة، ولا قارئ ولا مشغّل فوق الواجهة، ولا «توفير البيانات».
 */
import { onSourcesChanged } from '../../lib/extension-engine.js';
import { readKv, writeKv } from '../../lib/chapter-store.js';
import { readNetwork } from '../../lib/netpolicy.js';
import { isBlockedKey } from '../../lib/adult-filter.js';
import { createEnglishOnly } from '../english-only.js';
import { createEnglishPage, ENOUGH } from '../discover/english.js';
import { arabicEditionOf, available, englishCandidates, englishDetails, englishShelf, isAdult, onArabicFound } from '../works.js';

const KEY = 'english-only.v1';
/** أول مراجعة بعد الإقلاع، وبين جولتين في الخلفية. */
const FIRST_MS = 20_000, AGAIN_MS = 15 * 60_000, QUIET_MS = 1_200;
const pause = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

/**
 * @param ctx `root`, `handsAt`, `handsDown`, `changed()` (الرئيسية و«اكتشف» تُرسمان حين يسكن المستخدم)، وأدوات الصفحة (discover/english.js).
 */
export function createEnglishShell(ctx) {
  let dead = false, timer = null, woke = 0, sources = null, off = null;
  /** يعود true حين لا يزعج العمل أحدًا، وfalse حين تتوقف الجولة وتُكمل في زيارة قادمة. */
  async function rest(ms) {
    if (ms) await pause(ms);
    for (;;) {
      if (dead || !ctx.root.isConnected || document.visibilityState === 'hidden') return false;
      const net = readNetwork();
      if (net.online === false || net.saveData) return false;
      // صفحته مفتوحة ينتظرها: الأبواب شبكة لا رسم، فلا تنتظر سكون إصبعه
      if (page.isOpen() || (!ctx.handsDown && Date.now() - ctx.handsAt > QUIET_MS)) return true;
      await pause(QUIET_MS);
    }
  }
  const service = createEnglishOnly({
    candidates: englishCandidates, details: englishDetails, arabic: arabicEditionOf,
    shelf: async () => { const mine = await englishShelf(); sources = mine.english.length > 0; return mine; },
    store: { read: async () => (await readKv(KEY))?.value ?? null, write: (value) => writeKv(KEY, value) },
    rest, allowed: (w) => !isAdult(w._work) && !isBlockedKey(w._work?.key), hurry: () => page.isOpen(), onChange: () => changed(), onProgress: () => { if (!dead) page.paint(); },
  });
  const page = createEnglishPage({ ...ctx.page, works: service.items, want: (n) => void wake(n), state: () => ({ sources, busy: service.busy, done: service.done, ...service.tally }) });
  function changed() { if (dead) return; page.paint(); ctx.changed(); }
  const offArabic = onArabicFound((w) => service.drop(w, 'arabic'));

  async function wake(n) {
    if (dead || !available()) { sources ??= false; return page.paint(); }
    woke = Date.now();
    const going = service.wake(n);
    page.paint();
    await going;
    if (!dead) page.paint();
  }
  /** من الرئيسية و«اكتشف»: المحفوظ يظهر فورًا، والمراجعة بعد أن يهدأ الفتح. */
  let loaded = null;
  function start() {
    if (dead || !available()) return;
    loaded ??= service.load().then((list) => { if (list.length >= ENOUGH) ctx.changed(); });
    off ??= onSourcesChanged(() => { woke = 0; start(); });
    if (timer || Date.now() - woke < AGAIN_MS) return;
    timer = setTimeout(() => { timer = null; void wake(24); }, woke ? 1_500 : FIRST_MS);
  }
  return {
    start, open: () => page.open(),
    /** الباب ظاهر دائمًا: كان يختفي حتى يكتمل أربعة أعمال، فيُحدَّث التطبيق ويُبحث عنه ولا يُوجد. وما يجري تقوله الصفحة نفسها. */
    card: () => (available() ? page.card() : null),
    /** لصف الرئيسية: لا صف حتى يجتمع ما يستحقه. */
    row: () => { const list = service.items(); return list.length >= ENOUGH ? [...list].sort((a, b) => (b.popularity ?? 0) - (a.popularity ?? 0)) : []; },
    destroy() { dead = true; clearTimeout(timer); off?.(); offArabic(); page.destroy(); },
  };
}
