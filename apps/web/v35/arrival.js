/**
 * وصول الصفحة: ما ليس من أول نظرة ينتظر حتى تنتهي حركة دخولها، ثم يأتي مرة واحدة.
 *
 * صفحة العمل كانت تبني كل شيء لحظة الضغطة (قائمة «المزيد» المغلقة، معلومات في تبويب مخفي، أعمال مشابهة أسفل الشاشة) وتكتب ما يصل من
 * الشبكة في منتصف الحركة، فتتأخر الضغطة ثم تقف الحركة (مقطع المالك، 31 ديسمبر 2026: 0.8 ث ثم 225 و200ms). هنا طابور واحد لكل صفحة:
 *
 *   whenArrived(page, fn)                 ما يراه الناظر: يأتي مع آخر إطار من الحركة، كله في الإطار نفسه.
 *   whenArrived(page, fn, { calm: true }) ما لا يُرى الآن: بعده، قطعة في كل فراغ، فلا يصطدم بأول تمرير.
 *   whenStill(page, fn)                   ما وصل من الشبكة أو صورة حُمّلت: يدخل مع الصفحة إن كانت ما زالت تُبنى، وإلا انتظر وصولها.
 *
 * بلا حركة (مطفأة، أو صفحة ساكنة): ما يُرى يُنفَّذ فورًا. ولا يكتب هذا الملف حركة: يسأل المحرك (page-motion.js) وحده.
 */
import { afterMotion, motionActive } from './page-motion.js';
import { weave } from './motion-system.js';

/** في الطريق: من تثبيتها داخلة أو مغادرة إلى آخر الحركة، ومنه انتظار البوابة والهدوء قبل أن تبدأ. */
export const arriving = (page) => Boolean(page && (coming.has(page) || motionActive(page) || page.classList?.contains('page-in') || page.classList?.contains('page-under')));
/** في الطريق وقد اكتمل بناؤها: لا يُكتب فيها شيء. */
export const settling = (page) => arriving(page) && !building.has(page);

const coming = new WeakSet(), building = new WeakMap(), queues = new WeakMap();
const frame = (fn) => (typeof globalThis.requestAnimationFrame === 'function' && !globalThis.document?.hidden ? globalThis.requestAnimationFrame(fn) : setTimeout(fn, 16));
const spare = (fn) => (typeof globalThis.requestIdleCallback === 'function' ? globalThis.requestIdleCallback(fn, { timeout: 400 }) : setTimeout(fn, 16));

/** صفحة تُبنى الآن وستدخل بعد لحظة (المحرك يثبّتها في مهمة لاحقة). `gate`: وعد يُوفى حين يكتمل أساسها، وما يصل قبله يدخل معها. */
export function expectArrival(page, gate = null) {
  if (!page) return;
  if (!coming.has(page)) { coming.add(page); queueMicrotask(() => queueMicrotask(() => coming.delete(page))); }
  if (!gate) return;
  building.set(page, gate);
  const done = () => { if (building.get(page) === gate) building.delete(page); };
  gate.then(done, done);
}

export function whenArrived(page, fn, { calm = false } = {}) {
  let q = page && queues.get(page);
  if (!calm && !arriving(page) && !q?.now.length) return fn();
  if (!q) {
    q = { now: [], calm: [] };
    if (page) queues.set(page, q);
    pump(page, q);
  }
  (calm ? q.calm : q.now).push(fn);
}
// صفحة غادرها المستخدم إلى ما فتحه منها: حسابها ينتظر رجوعه، فلا يأخذ من وقت الصفحة التي أمامه
const back = new WeakMap();
const seen = (page) => page.isConnected && page.classList.contains('active');
/** `page` ليست أمام المستخدم، أو ما زالت تدخل: وعد يُوفى حين تستقر أمامه. وإلا null (اعمل الآن). */
export function awayFrom(page) {
  if (!page) return null;
  if (seen(page)) return arriving(page) ? new Promise((r) => { whenArrived(page, r); }) : null;
  if (!back.has(page)) { let go; const promise = new Promise((r) => { go = r; }); back.set(page, { promise, go }); }
  return back.get(page).promise;
}
/** القشرة أظهرت `page`: من ينتظرها يبدأ بعد أن تصل. */
export function pageBack(page) {
  const wait = page && back.get(page);
  if (!wait) return;
  back.delete(page);
  whenArrived(page, wait.go);
}
export const whenStill = (page, fn) => (settling(page) ? whenArrived(page, fn) : fn());
/** صورة وصلت: تظهر الآن، أو مع بقية ما ينتظر وصول صفحتها. ظهورها وفكّها في منتصف الحركة يقطعانها. */
export const whenSeen = (node, fn) => whenStill(node?.closest?.('.page'), fn);

/**
 * بنر يتبدّل وحده بعد أن يراه المستخدم `seconds` متصلة. العدّ لما يُرى وحده: كانت المهلة تجري وهو في قسم آخر أو داخل عمل، فيرجع وقد بقي منها
 * نصف ثانية ويتبدّل البنر أمامه كأنه قفزة من الانتقال (فحص اللحام، 1 يناير 2027). `seen` يعيد null متى زال البنر، فينتهي العدّ.
 */
export function dwell(seconds, { seen, turn }) {
  let timer = 0, looked = 0;
  const stop = () => clearTimeout(timer);
  const start = () => { stop(); looked = 0; timer = setTimeout(tick, 1000); };
  function tick() {
    const now = seen();
    if (now === null) return;
    looked = now ? looked + 1 : 0;
    timer = setTimeout(tick, 1000);
    if (looked >= seconds) { looked = 0; turn(); }
  }
  return { start, stop };
}

/**
 * صورة صفحة العمل تُطلب مع الإصبع لا مع الصفحة: بين نزوله وأول إطار من الدخول نحو 200ms، وبالفأرة أكثر (تقف على البطاقة قبل أن تضغط)، فتدخل
 * مع صفحتها بدل أن تلحقها. `srcOf` يُسأل بعد لحظة: تمرير بدأ من فوق بطاقة يُلغى قبلها فلا يُنزّل شيئًا. وما لم يلحق تطلبه الصفحة كعادتها.
 */
const warmed = new Map();
export function warmOnPress(node, srcOf, { touch = 30, mouse = 120 } = {}) {
  let timer = 0;
  const off = () => clearTimeout(timer);
  const soon = (ms) => { off(); timer = setTimeout(() => void Promise.resolve().then(srcOf).then(warmArt, () => {}), ms); };
  node.addEventListener('pointerdown', () => soon(touch), { passive: true });
  node.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') soon(mouse); }, { passive: true });
  for (const type of ['pointercancel', 'pointerleave']) node.addEventListener(type, off, { passive: true });
  return node;
}
/** نزّلها وفكّها وأمسكها لحظة حتى تأخذها الصفحة (آخر أربع). */
export function warmArt(src) {
  if (!src || warmed.has(src) || typeof globalThis.Image !== 'function') return;
  const img = new Image();
  img.decoding = 'async';
  img.fetchPriority = 'high';
  img.onerror = () => warmed.delete(src);
  img.src = src;
  void img.decode?.().catch(() => {});
  warmed.set(src, img);
  if (warmed.size > 4) warmed.delete(warmed.keys().next().value);
}

const said = new WeakMap(), spoken = new WeakMap();
/**
 * نص يتغيّر مع الساعة وحدها («منذ دقيقة»): يُكتب الآن، ويُحدَّث في مكانه كلما مرّت شاشته على paintSays. لا يدخل في `says` أبدًا: كان فيها،
 * فمن شاهد قبل أقل من ساعة ورجع إلى مكتبته بعد دقيقة أُعيد بناء كل بطاقاتها وأغلفتها أمامه (رحلة المحاكي، 31 ديسمبر 2026).
 */
export function clockText(node, say) { node.dataset.clock = ''; spoken.set(node, say); node.textContent = say(); return node; }
const tellTime = (host) => { for (const n of host.querySelectorAll?.('[data-clock]') ?? []) { const text = spoken.get(n)?.(); if (text != null && n.textContent !== text) n.textContent = text; } };
/**
 * ارسم `host` إن تغيّر ما يقوله (`says`) وحده، كـrepaint في نظام الحركة. والفرق أن صفحة لا تُرى بعد (تُبنى مخفية، أو في طريقها) تُرسم بلا
 * وصل: الوصل يقيس كل ما على الشاشة قبل الرسم وبعده ليحركه، ولا شيء عليها، وكان ثلثي وقت أول فتح لـ«مكتبتي». يعيد هل رُسم.
 */
export function paintSays(host, says, change) {
  const now = JSON.stringify(says);
  if (said.get(host) === now && host.childElementCount) { tellTime(host); return false; }
  said.set(host, now);
  weaveSeen(host, change);
  return true;
}
/** غيّر محتوى `host` موصولًا بما كان فيه، إن كانت صفحته أمام العين؛ وإلا فالتغيير وحده. */
export function weaveSeen(host, change, options) {
  const page = host?.closest?.('.page');
  if (page && (!page.classList.contains('active') || arriving(page))) change(); else weave(host, change, options);
}

function pump(page, q) {
  if (coming.has(page) || (arriving(page) && !motionActive(page))) return void frame(() => pump(page, q));
  if (motionActive(page)) return void afterMotion(page, () => pump(page, q));
  for (const fn of q.now.splice(0)) attempt(fn);
  // requestIdleCallback قد يأتي أثناء التمرير بمهلة أقل من مللي ثانية. نتركها للإصبع
  // ونحاول في الشريحة التالية، دون تجويع الطابور إن بقي الجهاز مشغولًا.
  let skipped = 0;
  spare(function next(deadline) {
    if (arriving(page)) return pump(page, q);
    for (const fn of q.now.splice(0)) attempt(fn);
    // وما انتهت مهلته (400ms والجهاز مشغول) يُنفَّذ الآن: تأجيله ثلاثًا كان يضيف 1.2 ثانية لكل قطعة
    if (q.calm.length && !deadline?.didTimeout && deadline?.timeRemaining?.() < 5 && skipped < 3) {
      skipped++;
      return spare(next);
    }
    skipped = 0;
    const fn = q.calm.shift();
    if (fn) attempt(fn);
    if (q.calm.length || q.now.length) spare(next); else queues.delete(page);
  });
}
/** خطأ في قطعة لا يُسقط ما بعدها. */
function attempt(fn) {
  try { fn(); } catch (error) { globalThis.reportError ? globalThis.reportError(error) : console.error(error); }
}
