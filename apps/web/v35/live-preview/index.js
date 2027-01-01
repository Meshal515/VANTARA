/**
 * المعاينة الحية: إطار واحد فيه التطبيق نفسه بأعمال المعاينة (demo-works.js)، أو أعمال المستخدم في «رئيسيتي»، يتغير مع كل اختيار.
 * إطار لا عنصر داخل الصفحة: مقاسات الشاشة (الجوال والكمبيوتر) وارتفاعها من أبعاد المعاينة نفسها، فتعمل قواعد الشكل كما
 * تعمل في التطبيق. واحد حي في الشاشة دائمًا، ويُهدم حين يُغادَر مكانه، فلا يبقى في الذاكرة.
 */
import { whenArrived } from '../arrival.js';
import { DUR, EASE, run } from '../motion-system.js';

const PHONE_MAX = 700;
let current = null;

/**
 * مقاس الشاشة المرسومة داخل الإطار. `whole`: شاشة الجهاز كاملة بارتفاعها (المظهر: البنر يُحكم عليه بالشاشة كلها)، وإلا
 * بعرض المساحة وارتفاعها ما يظهر منها (رئيسيتي: الصفوف أوضح).
 */
export function stageSize({ width, height, screenWidth, screenHeight, whole = false, full = false }) {
  if (full) return { w: width, h: height, seen: height, scale: 1 };
  const device = screenWidth < 1024;
  const w = device ? Math.min(screenWidth, screenWidth < PHONE_MAX ? 430 : 900) : Math.max(1100, Math.min(screenWidth - 240, 1360));
  const tall = Math.max(640, Math.min(screenHeight, device ? 1200 : 960));
  const scale = whole && device ? Math.min(width / w, height / tall) : width / w;
  const seen = Math.max(320, Math.round(height / scale));
  // ارتفاع الشاشة نفسها دائمًا على الجوال، ولو ظهر بعضها: البنر يأخذ مقاسه منها
  return { w, h: device ? Math.max(Math.round(tall), seen) : seen, seen, scale };
}

function writeDocument(frame, remoteArt) {
  const doc = frame.contentDocument;
  if (!doc) return; // بيئة بلا إطارات (اختبار): الاختيارات تعمل بلا معاينة
  const heads = [...document.querySelectorAll('link[rel="stylesheet"], head > style:not([id])')].map((n) => n.outerHTML).join('');
  doc.open();
  // لا اتصال ولا إطار داخل الإطار. «رئيسيتي» وحدها تعرض أغلفة المستخدم من روابطها: صور لا بيانات
  doc.write(`<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'self' data: blob:;${remoteArt ? " img-src 'self' data: blob: https:;" : ''} style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; frame-src 'none'"><meta name="viewport" content="width=device-width,initial-scale=1">${heads}<style>::view-transition-group(root){animation:none}::view-transition-image-pair(root){isolation:auto}::view-transition-old(root){z-index:1;mix-blend-mode:normal;animation:lp-hold 4s linear both}::view-transition-new(root){mix-blend-mode:normal;animation:none}@keyframes lp-hold{from,to{opacity:1}}.lp-no-dock #bottomNav{opacity:0!important}html{scrollbar-width:none}html::-webkit-scrollbar{display:none}@media(min-width:1024px){.v35{--rail-w:0px!important}.v35 .drawer{display:none!important}}</style></head><body><div id="root"></div><script type="module" src="/v35/live-preview/realm.js"></script></body></html>`);
  doc.close();
}

/** شاشة أخرى أو شكل آخر لها: قسم، أو صفحة، أو نمط صفحة العمل، أو بنر القسم (`homes`، وكان منسيًا فيُبنى أمام العين). */
export const otherScreen = (a, b) => ['section', 'view', 'unified'].some((k) => a[k] !== b[k])
  || ['style', 'homes', 'home', 'unifiedLook'].some((k) => JSON.stringify(a.appearance?.[k]) !== JSON.stringify(b.appearance?.[k]));

/**
 * شكل مكان شكل: السابق يبقى صورةً أمام العين حتى يُرسم الجديد خلفه كاملًا (`calm`)، ثم يذوب عنه. كان الإطار يُطفأ إلى السواد ثم يُضاء مع
 * كل اختيار (بلاغ المالك، 1 يناير 2027: «أختار بنر ثاني يومض ويصير أسود جزءًا من الثانية»).
 */
function createSwap() {
  let held = null;
  return (doc, paint, calm) => {
    // اختيار ثانٍ والسابق ما زال معروضًا: يُبنى خلفه نفسه
    if (held) { held.again = true; return void paint(); }
    const me = (held = { again: false }), free = () => { if (held === me) held = null; };
    const turn = doc.startViewTransition(paint);
    // حركة الذوبان تثبت على الصفر باسم الطبقة لا بالطبقة: لو بقيت لوُلدت صورة الاختيار التالي شفافة، فيُبنى شكله أمام العين
    let fade = null;
    const end = () => { free(); fade?.cancel(); };
    turn.finished.then(end, end);
    turn.ready.then(async () => {
      do { me.again = false; await calm(); } while (me.again);
      free();
      fade = doc.documentElement.animate([{ opacity: 1 }, { opacity: 0 }], { pseudoElement: '::view-transition-old(root)', duration: DUR.page, easing: EASE.move, fill: 'forwards' });
      fade.onfinish = () => turn.skipTransition();
    }).catch(free);
  };
}

/**
 * @param {HTMLElement} host عنصر المعاينة (له عرض وارتفاع من CSS)
 * @param {{ label?: string, state: object, whole?: boolean, full?: boolean }} o `full`: يملأ العنصر بمقاسه الحقيقي
 */
export function createLivePreview(host, { label = 'معاينة حية بعمل تجريبي', state, whole = false, full = false }) {
  current?.destroy();
  const frame = document.createElement('iframe');
  frame.className = 'lp-frame';
  frame.title = label;
  frame.tabIndex = -1;
  frame.setAttribute('scrolling', 'yes');
  const cover = document.createElement('div');
  cover.className = 'lp-wait';
  host.classList.add('lp-host');
  host.replaceChildren(frame, cover);
  let latest = state;
  let api = null;
  let dead = false;
  let queued = 0;
  let swap = false;
  let seen = 0;
  const replace = createSwap();

  const fit = () => {
    const area = host.parentElement;
    if (!area?.clientWidth || !host.clientHeight) return;
    const s = stageSize({ width: area.clientWidth, height: host.clientHeight, screenWidth: innerWidth, screenHeight: innerHeight, whole, full });
    host.style.width = `${Math.round(s.w * s.scale)}px`;
    frame.style.width = `${s.w}px`;
    frame.style.height = `${s.h}px`;
    frame.style.transform = `scale(${s.scale})`;
    seen = s.seen;
    api?.frame(seen);
  };
  const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(fit) : null;
  observer?.observe(host.parentElement);

  const onReady = (e) => {
    if (dead || e.source !== frame.contentWindow || e.data?.vantaraPreview !== 'ready') return;
    api = frame.contentWindow.__vantaraPreview;
    api.frame(seen);
    api.set(latest);
    // أول رسم يستقر ثم يُكشف: لا هيكل ولا صفحة بيضاء أمام العين
    setTimeout(() => { if (!dead && !whole && !full) api.focus('hero'); if (!dead) run(cover, [{ opacity: 1 }, { opacity: 0 }], { duration: DUR.page, onDone: () => { cover.hidden = true; } }); }, DUR.page);
  };
  globalThis.addEventListener?.('message', onReady);
  // مستند كامل بأوراقه وسكربتاته: يُفتح بعد أن تصل الصفحة، ومكانه محجوز بغطائه. فتحه أثناء دخولها وقف بها ربع ثانية بمعالج ×4
  whenArrived(host.closest?.('.page'), () => {
    if (dead) return;
    fit();
    writeDocument(frame, Boolean(state.works));
  });

  const controller = {
    node: host,
    update(next) {
      const before = latest;
      latest = { ...latest, ...next };
      if (!api) return;
      // شاشة أخرى (قسم أو صفحة أو نمط) تدخل بتلاشٍ؛ لون أو ترتيب يتبدل في مكانه
      swap ||= otherScreen(before, latest);
      if (queued) return;
      queued = requestAnimationFrame(() => {
        queued = 0;
        if (dead) return;
        const whole = swap, doc = frame.contentDocument;
        swap = false;
        if (whole && doc.startViewTransition) return void replace(doc, () => api?.set(latest), () => api?.calm());
        // WebView أقدم من 111 لا يعرف الصورة المعلّقة: يبقى تلاشيه
        if (whole) run(frame, [{ opacity: 0 }, { opacity: 1 }], { duration: DUR.page, delay: DUR.tap, fill: 'backwards' });
        api.set(latest);
      });
    },
    focus: (id) => { if (!api) return; requestAnimationFrame(() => requestAnimationFrame(() => { if (!dead) api?.focus(id); })); },
    scroll: (y) => api?.scroll(y),
    demo: (what) => { if (!api) return; requestAnimationFrame(() => requestAnimationFrame(() => { if (!dead) api?.demo(what); })); },
    get ready() { return Boolean(api); },
    get state() { return latest; },
    destroy() {
      if (dead) return;
      dead = true;
      if (queued) cancelAnimationFrame(queued);
      globalThis.removeEventListener?.('message', onReady);
      observer?.disconnect();
      try { api?.destroy(); } catch { /* الإطار ذهب قبلنا */ }
      api = null; // عالم الإطار كله معلّق بهذا المرجع
      frame.remove();
      cover.remove();
      if (current === controller) current = null;
    },
  };
  current = controller;
  return controller;
}

/**
 * المعاينة ملء عنصر خارج الإعدادات (أول تشغيل «اختر فانتاراك»)، بأعمال المالك الثلاثة وبلا شبكة. `choose` يغيّر حقلًا
 * واحدًا من المظهر وينتقل بتلاشٍ؛ لا تقرأ اختيارات الجهاز ولا تحفظ شيئًا: الحفظ على من فتحها (patchAppearance).
 *
 *   const live = openPreview(host, { section: 'anime' });
 *   live.choose({ home: 'calm' });               // بنر الرئيسية: ب
 *   live.choose({ style: { anime: 'card' } });    // نمط صفحة العمل
 *   live.show({ view: 'work', section: 'manga' }); // شاشة أخرى
 *   live.destroy();
 */
export function openPreview(host, { section = 'anime', view = 'home', look = {}, dock = true, label } = {}) {
  let appearance = { pureBlack: true, ...look };
  const live = createLivePreview(host, { label, full: true, state: { section, view, appearance, dock } });
  return Object.assign(live, {
    choose(change) { appearance = { ...appearance, ...change, style: { ...appearance.style, ...change.style } }; live.update({ appearance }); },
    show(next) { live.update(next); },
  });
}

/** يُنادى عند مغادرة الإعدادات: لا إطار حي خلف صفحة أخرى. */
export const releaseLivePreview = () => current?.destroy();
export const livePreview = () => current;
