/**
 * داخل إطار المعاينة الحية: التطبيق نفسه (mountV35) بأعمال تجريبية وتخزين في الذاكرة. الإطار معزول: لا شبكة، ولا تخزين
 * التطبيق، ولا جسر أندرويد، ولا سجل الرجوع. فما تراه هنا هو ما ستراه، ولا شيء منه يصل بيانات المستخدم.
 * العزل يُركَّب قبل استيراد القشرة: وحداتها تقرأ التخزين والجسر عند التحميل.
 */
import { guardImages } from '../../lib/image-heal.js';
import { WORKS, demoAddonRuntime, demoExtensionEngine, demoFetch, demoFriends, demoImage, demoRows, demoTimeline, mangaWork, useWorks } from './demo-works.js';

const memory = new Map();
const storage = { getItem: (k) => (memory.has(String(k)) ? memory.get(String(k)) : null), setItem: (k, v) => void memory.set(String(k), String(v)), removeItem: (k) => void memory.delete(String(k)), clear: () => memory.clear(), key: (i) => [...memory.keys()][i] ?? null, get length() { return memory.size; } };
const define = (name, value) => { try { Object.defineProperty(globalThis, name, { configurable: true, get: () => value }); } catch { /* خاصية مقفلة: ما بعدها يكفي */ } };
for (const name of ['localStorage', 'sessionStorage']) define(name, storage);
for (const name of ['indexedDB', 'caches', 'BroadcastChannel', 'WebSocket', 'EventSource', 'Capacitor', 'androidBridge', 'VantaraDesktop', 'VantaraDesktopBridges', 'VantaraDesktopUpdates']) define(name, undefined);
globalThis.fetch = demoFetch({ own: globalThis.fetch.bind(globalThis) });
globalThis.VantaraWeb = { ExtensionEngine: demoExtensionEngine() };
// الرجوع في الجوال زر واحد للتطبيق كله: الإطار لا يضيف إليه خطوة
history.pushState = () => {};
history.replaceState = () => {};
const src = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src');
Object.defineProperty(HTMLImageElement.prototype, 'src', { ...src, set(v) { src.set.call(this, demoImage(v)); } });
const attribute = Element.prototype.setAttribute;
HTMLImageElement.prototype.setAttribute = function set(name, v) { attribute.call(this, name, name === 'src' ? demoImage(v) : v); };

guardImages(document);
// يُمرَّر ويُرى ولا يُفتح منه شيء: الضغطة داخل المعاينة لا تنقل المستخدم إلى عمل تجريبي
for (const type of ['click', 'pointerdown', 'contextmenu', 'keydown', 'submit']) document.addEventListener(type, (e) => { if (type === 'pointerdown') return void e.stopPropagation(); e.preventDefault(); e.stopPropagation(); }, { capture: true });

const APPEARANCE = 'vantara.appearance.v1';
const listeners = new Set();
let tables = demoRows();
let shell = null;
let mounted = null;
let choices = [];
let own = '';

const sync = {
  user: { userId: 'demo', displayName: 'أنت' }, ready: Promise.resolve(), localMode: false, authorizationHeader: null,
  rows: (t, p) => (tables[t] ?? []).filter(p || (() => true)), row: (t, id) => (tables[t] ?? []).find((r) => r.id === id || r.user_id === id) ?? null,
  onChange: (fn) => { listeners.add(fn); return () => listeners.delete(fn); }, enqueue: () => Promise.resolve(),
  translation: async (path) => {
    const m = /^\/v1\/updates\?.*section=(\w+)/.exec(String(path));
    return m ? { status: 200, body: demoTimeline(m[1]) } : { status: 200, body: { rows: [], groups: [] } };
  },
  latestSnapshots: async () => ({ sources: [] }), presence: async () => [], stats: async () => ({}), insights: async () => ({}), topWorks: async () => [], pendingDevices: async () => [], privacyCapability: async () => ({}), refreshSession: async () => {}, attachNativeLinkBridge: () => {},
};

const { mountV35 } = await import('/v35/shell.js');
const { layoutKey } = await import('/lib/home-layout.js');
const { addonRowsKey } = await import('/lib/addon-rows.js');
const { adoptArtUrls } = await import('/lib/catalog-art.js');
const { setPref } = await import('/lib/prefs.js');

/** ما لا يتغير إلا بإعادة تركيب القشرة: القسم، والبنية (موحد أو لا)، وإطفاء العمق. والباقي يُطبَّق على القائم. */
const bootKey = (s) => JSON.stringify([s.section, Boolean(s.unified), s.motion === false]);

function store(s) {
  memory.set(APPEARANCE, JSON.stringify(s.appearance ?? {}));
  memory.set('vantara.experience.v1', JSON.stringify({ v: 2, unifyContent: Boolean(s.unified) }));
  memory.set('vantara.section', s.section);
  memory.set(layoutKey('demo'), JSON.stringify(s.layout ?? {}));
  for (const [section, keys] of Object.entries(s.addonRows ?? {})) memory.set(addonRowsKey('demo', section), JSON.stringify(keys));
  document.documentElement.classList.toggle('lp-no-dock', !s.dock);
  // الإطفاء من الاختيار نفسه (appearance.motion) يصل الوحدات كما يصلها في التطبيق؛ و`motion:false` وحدها لمعاينة الترتيب
  if (s.motion === false && s.appearance?.motion !== false) document.documentElement.dataset.motion = 'off';
}

function mount(s) {
  shell?.destroy();
  document.getElementById('root').replaceChildren();
  shell = mountV35({
    sync, mount: (n) => document.getElementById('root').replaceChildren(n), go: async () => {}, friends: () => demoFriends(last.mine), presence: async () => [], version: 'preview', switchAccount: () => {}, openReader: () => {},
    addonRuntime: async () => demoAddonRuntime(choices),
  }, { page: 'home' });
  mounted = bootKey(s);
}

const openWork = (section) => {
  const w = WORKS[section][0];
  if (section === 'manga') return void shell.openWork(mangaWork(w));
  if (section === 'anime') return void shell.openAnimeRef(`anime:${w.id}`, { title: w.title, cover: w.cover });
  shell.openCinemaRef(`cinema:${w.imdb}`, { title: w.title, cover: w.cover, type: 'series' });
};

let last = {};
let seen = innerHeight;
let returning = 0;
/** الحالة كاملة في كل نداء؛ يُعاد رسم ما اختلف وحده. */
globalThis.__vantaraPreview = {
  set(s) {
    const prev = last;
    last = s;
    choices = s.addonChoices ?? [];
    adoptArtUrls(s.artUrls); // صور بلاطاته من جهازه: الإطار بلا قاعدة
    const changed = (pick) => JSON.stringify(pick(prev) ?? null) !== JSON.stringify(pick(s) ?? null);
    store(s);
    const works = JSON.stringify([s.works ?? null, s.mine ?? null]);
    const other = Boolean(s.works) && works !== own;
    if (other) { own = works; useWorks(s.works, s.mine); tables = demoRows(Date.now(), s.mine ?? null); }
    const fresh = other || mounted !== bootKey(s);
    if (fresh) mount(s);
    else if (changed((x) => x.appearance)) shell.look.apply();
    if (fresh || prev.view !== s.view || (s.view === 'work' && changed((x) => [x.appearance?.style, x.appearance?.unifiedLook]))) {
      if (s.view === 'work') { if (!fresh && prev.view === 'work') shell.showPage('home', { push: false }); openWork(s.section); }
      else if (!fresh) { shell.showPage('home', { push: false }); scrollTo(0, 0); }
    }
    if (!fresh && s.view === 'home' && changed((x) => [x.layout, x.addonRows, x.addonChoices])) shell.look.home();
  },
  /** يمرّر حتى يصير صف الرئيسية في وسط المعاينة. */
  focus(id) {
    const row = id && id !== 'hero' && document.querySelector(`[data-row="${CSS.escape(id)}"]`);
    const hero = !row && document.querySelector('.home-view:not([hidden]) :is(.mg-hero, .ah-hero, .cn-bill, .uv-hero)');
    const y = row ? row.getBoundingClientRect().top + scrollY - Math.max(66, (seen - Math.min(row.offsetHeight, seen)) / 2)
      : hero ? hero.getBoundingClientRect().bottom + scrollY - seen + 14 : 0;
    scrollTo({ top: Math.max(0, y), behavior: last.glide || document.documentElement.dataset.motion !== 'off' ? 'smooth' : 'instant' });
  },
  /** كم يظهر من ارتفاع الإطار: الباقي مخفي تحت حافة المعاينة، فآخر الصفحة يُرفع بقدره. */
  frame(height) { seen = Math.min(height, innerHeight); document.getElementById('root').style.paddingBottom = `${Math.max(0, innerHeight - seen)}px`; },
  /** جولة قصيرة: ينزل ويرجع، فتُرى الحركة التي اختيرت. `sections`: يبدّل القسم ويرجع بالحركة المختارة. */
  demo({ sections = null } = {}) {
    if (sections) {
      const home = last.section, next = { manga: 'anime', anime: 'cinema', cinema: 'anime' }[home];
      setPref('look.sections', sections);
      if (last.unified || last.view !== 'home') return;
      shell.look.section(next);
      clearTimeout(returning);
      returning = setTimeout(() => shell?.look.section(home), 1500);
      return;
    }
    const behavior = document.documentElement.dataset.motion === 'off' ? 'instant' : 'smooth';
    scrollTo({ top: 0, behavior: 'instant' });
    setTimeout(() => scrollTo({ top: innerHeight * 0.7, behavior }), 420);
    setTimeout(() => scrollTo({ top: 0, behavior }), 1900);
  },
  scroll: (y) => scrollTo({ top: y, behavior: 'instant' }),
  /**
   * ما طُلب رُسم خلف الصورة الثابتة: الصفحة وصلت، وكل صورة على الشاشة وصلت. وله حد: صورة لا تصل لا تحبس المعاينة.
   * حركات الدخول تجري ولا يراها أحد، فتُنهى في مكانها: انتظارها كان يؤخر الشكل الجديد ثانية كاملة عن الإصبع.
   */
  calm: (max = 1400) => new Promise((done) => {
    const from = performance.now();
    let still = 0;
    const here = (n) => { const r = n.getBoundingClientRect(); return r.width > 8 && r.height > 8 && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth; };
    // حركة الأقسام النائمة والصفوف تحت الشاشة لا تؤخر شيئًا، وحركات التمرير (نهايتها نسبة) لا تنتهي أصلًا
    const moving = (a) => a.playState === 'running' && Number.isFinite(a.effect?.getComputedTiming().endTime) && here(a.effect.target);
    const look = () => {
      const page = document.querySelector('.page.active')?.id, arrived = last.view === 'work' ? page !== 'home' : page === 'home';
      const live = document.getAnimations().filter(moving);
      for (const a of live) a.finish();
      const ready = arrived && !live.length && ![...document.images].some((i) => i.getAttribute('src') && !i.complete && here(i));
      still = ready ? still + 1 : 0;
      if (still > 2 || performance.now() - from > max) done(); else requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  }),
  destroy() { shell?.destroy(); shell = null; },
};
parent.postMessage({ vantaraPreview: 'ready' }, location.origin);
