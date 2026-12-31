// خريطة الرجوع: من كل شاشة، بعد تمريرها، يُضغط كل باب ظاهر ثم يُرجع خطوة واحدة، ويُقارن ما تراه العين بما كان.
// الصحيح: الشاشة نفسها، بتبويبها وموضع تمريرها (±4px)، وعقدها نفسها (لا إعادة رسم)، وصورها لا تظهر ثم تختفي.
// التطبيق الحقيقي على خادم حقيقي في هذه العملية (server-rig.mjs)، وبزر رجوع أندرويد وEsc وزر الشاشة. لا يثبت WebView أندرويد.
//   node --experimental-transform-types --no-warnings tools/ui-qa/back-map.mjs [phone|pc] [أساس,أساس] ; OUT=map.json SHOTS=dir DOORS=14
// متصفح واحد يمر على المسارات متتابعة. BUDGET=90: يقف بعد 90 ثانية ويخرج بـ3، والتشغيل التالي بالـOUT نفسه يكمل من حيث وقف. RETRY=1: يعيد ما فيه خطأ وحده.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { sleep } from './app-rig.mjs';
import { launchOnServer } from './server-rig.mjs';
import { seed } from './back-seed.mjs';

const SIZE = process.argv[2] ?? 'phone', ONLY = (process.argv[3] ?? '').split(',').filter(Boolean), DOORS = Number(process.env.DOORS ?? 14), SHOTS = process.env.SHOTS;
const phone = SIZE === 'phone', OUT = process.env.OUT, BUDGET = Number(process.env.BUDGET ?? 0) * 1000, STARTED = Date.now();
const saved = OUT && existsSync(OUT) ? JSON.parse(readFileSync(OUT, 'utf8')) : {};
// RETRY=1: ما فيه خطأ يُقاس من جديد (بعد إصلاحه)، والبقية كما هي
if (process.env.RETRY && saved.rows) {
  const again = new Set(saved.rows.filter((x) => x.bad?.length).map((x) => x.base));
  saved.rows = saved.rows.filter((x) => !again.has(x.base));
  saved.done = saved.done.filter((k) => !again.has(k.split('|')[0]));
  saved.tried = saved.tried.filter((k) => !again.has(k.split('>')[0]));
}
let more = false;
const late = () => { if (BUDGET && Date.now() - STARTED > BUDGET) more = true; return more; };

/** في الصفحة: ما يُرى الآن (snap)، وأبوابها (doors)، وعين تراقب الصور أثناء الرجوع (watch). */
const EYE = () => {
  const W = () => innerWidth, H = () => innerHeight;
  const shown = (n) => n.checkVisibility?.({ contentVisibilityAuto: true, opacityProperty: true, visibilityProperty: true }) !== false;
  const box = (n) => { const r = n.getBoundingClientRect(); return r.width > 2 && r.height > 2 && r.right > 2 && r.left < W() - 2 && r.bottom > 2 && r.top < H() - 2 ? r : null; };
  const mid = (r) => [Math.min(W() - 2, Math.max(1, (Math.max(0, r.left) + Math.min(W(), r.right)) / 2)), Math.min(H() - 2, Math.max(1, (Math.max(0, r.top) + Math.min(H(), r.bottom)) / 2))];
  const onTop = (n, r = box(n)) => { if (!r || !shown(n)) return false; const hit = document.elementFromPoint(...mid(r)); return Boolean(hit && (n.contains(hit) || hit.contains(n))); };
  const words = (n) => [...n.childNodes].filter((c) => c.nodeType === 3).map((c) => c.data).join(' ').replace(/\s+/g, ' ').trim();
  let mark = 0;
  /** الطبقات فوق الصفحة: ما تصيبه العين في نقاط الشاشة وهو عائم فوقها. */
  const layers = () => {
    const out = new Set();
    for (let i = 1; i < 5; i += 1) for (let j = 1; j < 8; j += 1) {
      for (let n = document.elementFromPoint((W() * i) / 5, (H() * j) / 8); n && n !== document.body; n = n.parentElement) {
        const s = getComputedStyle(n), r = n.getBoundingClientRect();
        // داخل الصفحة: القائمة المفتوحة وحدها طبقة، لا غلاف مرفوع عن جيرانه
        const inPage = n.closest('.page') && !n.matches('[role="menu"], [role="dialog"], [aria-modal], .open');
        if (!inPage && (s.position === 'fixed' || (s.position === 'absolute' && Number(s.zIndex) >= 2)) && r.width * r.height > W() * H() * 0.05 && !n.closest('#bottomNav, .rail') && !n.classList.contains('page')) out.add(n.id || String(n.className?.baseVal ?? n.className).split(' ')[0]);
      }
    }
    return [...out];
  };
  const snap = (label = null) => {
    const root = document.querySelector('.v35'), page = document.querySelector('.page.active'), items = [];
    for (const n of document.querySelectorAll('body *')) {
      const img = n.localName === 'img', text = img ? '' : words(n);
      if (!img && !text) continue;
      const r = box(n);
      if (!r || !onTop(n, r)) continue;
      if (label !== null) n.__seen = label;
      items.push({ k: img ? `img ${n.currentSrc || n.src}` : `${n.localName} ${text.slice(0, 60)}`, x: Math.round(r.left), y: Math.round(r.top), seen: n.__seen ?? null, img });
      if (items.length > 220) break;
    }
    const inner = {};
    for (const n of document.querySelectorAll('.page.active, .page.active *, .rd *, .sheet *')) if ((n.scrollTop > 4 || Math.abs(n.scrollLeft) > 4) && box(n)) inner[n.id || String(n.className).split(' ')[0]] = [Math.round(n.scrollTop), Math.round(n.scrollLeft)];
    const tabs = [...document.querySelectorAll('[role="tab"][aria-selected="true"], .library-tab.active, .social-tab.active')].filter((n) => box(n)).map((n) => n.textContent.trim().slice(0, 20));
    // عنوان الشاشة: محتوى تبدّل تحت العنوان نفسه (ترتيب، فلتر) ليس شاشة فُتحت
    const title = [...document.querySelectorAll('.page.active .aw-title, .page.active h1, .page.active h2, .page.active header strong')].find((n) => { const r = box(n); return r && r.top < innerHeight * 0.6; })?.textContent.trim().slice(0, 40) ?? '';
    return { title, page: page?.id ?? null, section: root?.dataset.section ?? null, content: root?.dataset.content ?? null, y: Math.round(scrollY), inner, tabs, layers: layers(), items };
  };
  const NO = '#bottomNav, .rail, [role="tab"], .library-tab, .social-tab, [role="switch"], [role="radio"], label, select, input:not([type="search"]), [disabled], [data-act="toggleSections"], [data-act="toggleRail"], [data-act="goBack"], .vantara-toast';
  const doors = (max) => {
    const byKind = new Map();
    for (const n of document.querySelectorAll('button, a[href], [role="button"], [role="link"], .work-card, input[type="search"]')) {
      if (n.closest(NO) || (W() > 1000 && n.closest('.drawer')) || !onTop(n) || (n.parentElement?.closest('button, [role="button"], [role="link"]') && n.matches('span, div'))) continue;
      const name = (n.getAttribute('aria-label') || n.textContent || n.placeholder || '').replace(/\s+/g, ' ').trim().slice(0, 40);
      if (/^(رجوع|إغلاق|أغلق)/.test(name) || /حذف|مسح|خروج|اخرج|الخوادم|بدّل الحساب|إعادة ضبط|إعادة تشغيل|أزل|امسح|إزالة|أوقف|حدّث الخادم/.test(name)) continue;
      const card = n.querySelector('img') || n.matches('.work-card, [data-ref], [data-work-id]'), cls = String(n.className?.baseVal ?? n.className).split(' ')[0];
      const kind = `${cls}|${n.dataset.act ?? ''}|${n.dataset.key ?? ''}|${card ? '' : name}`;
      if (!byKind.has(kind)) byKind.set(kind, { n, name, cls: cls || n.localName });
    }
    // باب من كل نوع أولًا، ثم ما تكرر صنفه باسم آخر
    const seen = new Set(), first = [], rest = [];
    for (const d of byKind.values()) { (seen.has(d.cls) ? rest : first).push(d); seen.add(d.cls); }
    window.__doors = [...first, ...rest].slice(0, max);
    return window.__doors.map(({ n, name, cls }) => { const [x, y] = mid(n.getBoundingClientRect()); return { name, cls, x, y }; });
  };
  const at = (i) => { const n = window.__doors[i]?.n; if (!n?.isConnected || !onTop(n)) return null; const [x, y] = mid(n.getBoundingClientRect()); return { x, y }; };
  const watch = (srcs, ms) => { const want = new Set(srcs), log = [], t0 = performance.now(); const lit = (n) => { let o = 1; for (let p = n; p; p = p.parentElement) o *= Number(getComputedStyle(p).opacity); return o >= 0.3; }; window.__watch = new Promise((done) => (function f() { const c = new Set(); for (const n of document.images) if (want.has(n.currentSrc || n.src) && n.complete && n.naturalWidth && box(n) && shown(n) && lit(n)) c.add(n.currentSrc || n.src); log.push([Math.round(performance.now() - t0), c.size]); if (performance.now() - t0 < ms) requestAnimationFrame(f); else done(log); }())); };
  /** ما يضغطه المستخدم ليرجع: زر الطبقة العليا، أو ما حولها، أو زر رأس الصفحة إن لم تكن طبقة. */
  const button = (over) => {
    if (over.length) for (let i = 1; i < 8; i += 1) for (let j = 1; j < 16; j += 1) { const x = (W() * i) / 8, y = (H() * j) / 16, n = document.elementFromPoint(x, y); if (/backdrop|scrim|overlay/i.test(`${n?.id} ${n?.className?.baseVal ?? n?.className}`)) return { x, y }; }
    const list = [...document.querySelectorAll('[data-act="goBack"], [data-act="closeSheet"], button[aria-label="رجوع"], button[aria-label="إغلاق"], button[aria-label^="رجوع"], button[aria-label^="إغلاق"]')].filter((n) => onTop(n) && (!over.length || !n.closest('.page') || over.some((id) => n.closest(`#${CSS.escape(id)}, .${CSS.escape(id)}`))));
    if (!list.length) return null;
    const [x, y] = mid(list.at(-1).getBoundingClientRect());
    return { x, y };
  };
  window.__eye = { snap, doors, at, watch, button, next: () => ++mark };
};

const near = (a, b, d = 4) => Math.abs(a - b) <= d;
/** كم بقي مما كان يُرى، في موضعه، وبعقدته نفسها. */
function compare(s0, s2, label) {
  const pool = new Map();
  for (const i of s2.items) pool.set(i.k, [...(pool.get(i.k) ?? []), i]);
  let there = 0, placed = 0, same = 0;
  const gone = [], made = [];
  for (const i of s0.items) { const list = pool.get(i.k); if (!list) { gone.push(i.k.slice(0, 40)); continue; } there += 1; const hit = list.find((o) => near(o.x, i.x) && near(o.y, i.y)); if (hit) { placed += 1; if (hit.seen === label) same += 1; else made.push(i.k.slice(0, 40)); } else gone.push(i.k.slice(0, 40)); }
  const n = Math.max(1, s0.items.length);
  return { there: there / n, placed: placed / n, same: placed ? same / placed : 0, gone, made };
}
const opened = (s0, s1) => s1.page !== s0.page || s1.layers.some((l) => !s0.layers.includes(l)) || (s1.title !== s0.title && compare(s0, s1, null).there < 0.35);
function verdict(s0, s2, c, frames, lit) {
  const bad = [];
  if (s2.page !== s0.page) bad.push(`رجع إلى «${s2.page}» لا «${s0.page}»`);
  else if (s2.layers.some((l) => !s0.layers.includes(l))) bad.push(`بقيت طبقة: ${s2.layers.filter((l) => !s0.layers.includes(l))}`);
  else if (s0.layers.some((l) => !s2.layers.includes(l))) bad.push(`أُغلقت طبقة قبلها: ${s0.layers.filter((l) => !s2.layers.includes(l))}`);
  if (s2.section !== s0.section || s2.content !== s0.content) bad.push(`القسم ${s2.section}/${s2.content} لا ${s0.section}/${s0.content}`);
  if (s0.tabs.join() !== s2.tabs.join()) bad.push(`التبويب [${s2.tabs}] لا [${s0.tabs}]`);
  if (!near(s0.y, s2.y)) bad.push(`التمرير ${s2.y} لا ${s0.y}`);
  for (const [k, [t, l]] of Object.entries(s0.inner)) { const now = s2.inner[k] ?? [0, 0]; if (!near(t, now[0]) || !near(l, now[1])) bad.push(`تمرير ${k} ${now} لا ${[t, l]}`); }
  // أعلى الرئيسية بنر يتبدل وحده بين القياسين: كلامه يتغيّر والبقية في مكانها
  if (!bad.length && c.placed < (s0.page === 'home' && s0.y === 0 ? 0.65 : 0.8)) bad.push(`${Math.round(c.placed * 100)}% مما كان يُرى في مكانه، غاب: ${c.gone.slice(0, 4).join(' · ')}`);
  // العيب شاشة أُعيدت بصورها (تغيب وتُطلب). نص رُسم كما هو في موضعه لا يُرى، وصف تغيّر ما يقوله (صارت مقروءة): ملاحظة
  if (!bad.length && c.same < 0.5 && c.made.some((k) => k.startsWith('img '))) bad.push(`أُعيد رسمها (${Math.round((1 - c.same) * 100)}% عقد جديدة: ${c.made.slice(0, 5).join(' · ')})`);
  // كملت الصور ثم نقصت ثم كملت: ومضة. ما نقص ولم يرجع صورة استُبدلت بأوضح منها، والمقارنة أعلاه تحكم عليها
  const enough = (n) => n >= lit * 0.9, full = frames.findIndex(([, n]) => enough(n)), after = full < 0 || lit < 2 ? [] : frames.slice(full), low = after.findIndex(([, n]) => n < lit * 0.6);
  const dip = low >= 0 && after.slice(low).some(([, n]) => enough(n)) ? after[low] : null;
  if (dip) bad.push(`ومضة عند ${dip[0]}ms: ${dip[1]} من ${lit} صورة`);
  return bad;
}

const h = await launchOnServer({ viewport: phone ? { width: 390, height: 844 } : { width: 1280, height: 720 }, touch: phone });
const { page: p } = h;
await p.addInitScript(EYE);
await seed(h);
await h.enter();
await p.evaluate(EYE);

const click = (sel) => p.evaluate((s) => { const n = [...document.querySelectorAll(s)].find((x) => x.getBoundingClientRect().width && x.checkVisibility?.() !== false) ?? document.querySelector(s); if (!n) throw new Error(`لا يوجد ${s}`); n.click(); }, sel);
const byText = (sel, text) => p.evaluate(([s, t]) => { const n = [...document.querySelectorAll(s)].find((x) => x.getBoundingClientRect().width && x.textContent.replace(/\s+/g, ' ').trim().startsWith(t)); if (!n) throw new Error(`لا يوجد «${t}»`); n.click(); }, [sel, text]);
const hw = async (ms = 1100) => { await p.evaluate(() => window.__app.emit('backButton', { canGoBack: false })); await sleep(ms); };
const scrollTo = async (y) => { await p.evaluate((v) => window.scrollTo({ top: v, behavior: 'instant' }), y); await sleep(450); };
const nav = async (arg) => { if (phone) await click(`#bottomNav [data-arg="${arg}"]`); else await click(arg === 'search' ? '[data-act="openSearch"]' : `.drawer [data-key="${arg}"]`); await sleep(1300); };
const drawer = async (key) => { if (phone) { await click('[data-act="openDrawer"]'); await sleep(700); } await click(`.drawer [data-key="${key}"]`); await sleep(1500); };
const section = async (id) => { if (await p.evaluate((s) => document.querySelector('.v35').dataset.section === s, id)) return; if (phone) { await nav('home'); await click('#sectionSwitch'); await sleep(650); await click(`#secOpt-${id}`); } else await click(`.drawer-section[data-arg="${id}"]`); await sleep(2200); };
const settings = (name) => async () => { await (phone ? nav('settings') : drawer('settings')); if (name) { await byText('.page.active .setting, .page.active button', name); await sleep(1100); } };
const first = (sel) => async () => { await p.locator(`${sel} >> visible=true`).first().click(); await sleep(2400); };
const social = (tab) => async () => { await drawer('friends'); if (tab) { await byText('.social-tab, [role="tab"]', tab); await sleep(900); } };

const PANE = '.page.active .sg-row';
/** كل شاشة: كيف تُفتح كما يفتحها المستخدم، وكم تُمرَّر قبل القياس. */
const BASES = {
  mangaHome: { say: 'رئيسية المانجا', to: async () => { await section('manga'); await nav('home'); }, y: [0, 620] },
  animeHome: { say: 'رئيسية الأنمي', to: async () => { await section('anime'); await nav('home'); }, y: [0, 620] },
  cinemaHome: { say: 'رئيسية السينما', to: async () => { await section('cinema'); await nav('home'); }, y: [0, 620] },
  // باب في القائمة الجانبية: الرجوع منه إلى الصفحة التي تحتها والقائمة مغلقة
  drawer: { say: 'القائمة الجانبية', only: 'phone', to: async () => { await section('manga'); await nav('home'); }, over: async () => { await click('[data-act="openDrawer"]'); await sleep(800); }, y: [0, 420], doors: 24 },
  search: { say: 'البحث بنتائج', to: async () => { await section('manga'); await nav('search'); await p.locator('.dw-input >> visible=true').fill('Fixture'); await sleep(2600); await p.evaluate(() => document.activeElement?.blur()); await sleep(600); }, y: [0, 420] },
  searchIdle: { say: 'البحث قبل الكتابة', to: async () => { await section('anime'); await nav('search'); await sleep(800); }, y: [0] },
  mangaDiscover: { say: 'اكتشف المانجا', to: async () => { await section('manga'); await drawer('discover'); await sleep(900); }, y: [420] },
  animeDiscover: { say: 'اكتشف الأنمي', to: async () => { await section('anime'); await drawer('discover'); await sleep(900); }, y: [420] },
  cinemaDiscover: { say: 'اكتشف السينما', to: async () => { await section('cinema'); await drawer('discover'); await sleep(900); }, y: [420] },
  mangaLibrary: { say: 'مكتبة المانجا', to: async () => { await section('manga'); await nav('library'); }, tabs: '#libraryTabs .library-tab', y: [180] },
  animeLibrary: { say: 'مكتبة الأنمي', to: async () => { await section('anime'); await nav('library'); }, tabs: '#animeLibrary .library-tab', y: [180] },
  cinemaLibrary: { say: 'مكتبة السينما', to: async () => { await section('cinema'); await nav('library'); }, tabs: '#cinemaLibrary .library-tab', y: [180] },
  mangaWork: { say: 'صفحة عمل مانجا', to: async () => { await section('manga'); await nav('home'); await first('#home .work-card')(); await sleep(600); }, y: [0, 520] },
  animeWork: { say: 'صفحة عمل أنمي', to: async () => { await section('anime'); await nav('home'); await first('#animeHome .an-card')(); }, y: [0, 520] },
  cinemaWork: { say: 'صفحة عمل سينما', to: async () => { await section('cinema'); await nav('home'); await first('#cinemaHome .cn-poster')(); }, y: [0, 520] },
  // علاقات العمل وعنه: العمل الثاني في الصفحة نفسها، والرجوع إلى الأول بموضعه لا إلى ما قبله
  workFromWork: { say: 'عمل فُتح من عمل', to: async () => { await section('anime'); await nav('home'); await first('#animeHome .an-card')(); await p.evaluate(() => [...document.querySelectorAll('.page.active button, .page.active .an-card, .page.active [role="button"]')].filter((n) => /Fixture Anime 11/.test(n.textContent + (n.getAttribute('aria-label') ?? ''))).at(-1).scrollIntoView({ block: 'center', behavior: 'instant' })); await sleep(700); }, y: [-1] },
  profile: { say: 'ملفي', to: async () => { await click('[data-act="drawerNavigate"][data-arg="profile"]'); await sleep(1900); }, tabs: '.pf-tab', y: [0, 640] },
  friend: { say: 'ملف صديق', to: async () => { await social('النشاط')(); await click('[aria-label="ملف سارة"]'); await sleep(1700); }, y: [0, 500] },
  chats: { say: 'الأصدقاء', to: social(null), y: [0] },
  activity: { say: 'النشاط', to: social('النشاط'), y: [0] },
  notices: { say: 'الإشعارات', to: social('الإشعارات'), y: [0] },
  downloads: { say: 'التحميلات', to: async () => drawer('downloads'), y: [0] },
  addons: { say: 'الإضافات', to: async () => drawer('addons'), y: [0] },
  insights: { say: 'الإحصائيات', to: async () => drawer('insights'), y: [0] },
  digest: { say: 'الموجز', to: async () => drawer('digest'), y: [0] },
  settings: { say: 'الإعدادات', to: settings(null), y: [0], doors: 24 },
  // صفحات الإعدادات: كل فئة كما هي على الشاشة الآن، لا أسماء مكتوبة تتقادم
  panes: { say: 'صفحات الإعدادات', to: settings(null), y: [0], tabs: PANE, pane: true },
};

const rows = saved.rows ?? [], tried = new Set(saved.tried), done = new Set(saved.done);
const keep = () => { if (OUT) writeFileSync(OUT, JSON.stringify({ rows, tried: [...tried], done: [...done] }, null, 1)); };
const snap = (label = null) => p.evaluate((l) => window.__eye.snap(l), label);
async function settle(max = 3200) { let last = -1, calm = 0; const t0 = Date.now(); while (Date.now() - t0 < max) { const s = await p.evaluate(() => { const x = window.__eye.snap(); return `${x.page}${x.items.length}${x.items.slice(0, 40).map((i) => i.x + i.y).join()}`; }); calm = s === last ? calm + 1 : 0; last = s; if (calm >= 2) return; await sleep(180); } }
const tap = async ({ x, y }) => { if (phone) await p.touchscreen.tap(x, y); else await p.mouse.click(x, y); };
async function home() {
  for (let i = 0; i < 6; i += 1) { const s = await snap(); if (!s.layers.length) break; await hw(700); }
  await p.evaluate(() => { document.querySelector('#bottomNav [data-arg="home"]')?.click(); }); await sleep(900);
  await p.evaluate(() => { window.__exited = false; });
}
async function reach(base) {
  try { await home(); await base.to(); } catch (e) { await p.reload(); await p.waitForFunction(() => Boolean(document.querySelector('#home.active')), null, { timeout: 20_000 }); await sleep(2600); await base.to(); void e; }
}
const back = { hw: () => p.evaluate(() => window.__app.emit('backButton', { canGoBack: false })), esc: () => p.keyboard.press('Escape'), ui: async (over) => { const b = await p.evaluate((o) => window.__eye.button(o), over); if (!b) return false; await tap(b); return true; } };

// على الكمبيوتر Esc هو زر الرجوع
const WAYS = phone ? ['hw', 'esc', 'ui'] : ['esc', 'ui'];
async function stage(id, base, tab, y) {
  const key = `${id}|${tab?.i ?? ''}|${y}`;
  if (done.has(key) || late()) return;
  const name = `${base.say}${tab ? ` ‹${tab.name}›` : ''}${y > 0 ? ` (نازل ${y})` : ''}`;
  const set = async () => { await reach(base); if (tab) { await p.evaluate(([s, i]) => document.querySelectorAll(s)[i]?.click(), [base.tabs, tab.i]); await sleep(base.pane ? 1400 : 900); } await settle(); if (y >= 0) await scrollTo(y); await settle(); };
  await set();
  const see = async () => { await base.over?.(); return p.evaluate((n) => window.__eye.doors(n), base.doors ?? DOORS); };
  const list = await see();
  if (base.over) await back.hw().then(() => sleep(900));
  if (!list.length) rows.push({ base: id, from: name, door: '(لا أبواب ظاهرة)', skip: true });
  for (let i = 0; i < list.length; i += 1) {
    const door = list[i], mine = `${key}|${door.cls}|${door.name}`;
    if (done.has(mine)) continue;
    if (late()) return;
    done.add(mine); // يُحفظ مع صفوفه بعد طرقه كلها، فما انقطع في منتصفه يُعاد
    for (const way of WAYS) {
      let label = null, s0 = null;
      if (base.over) { label = await p.evaluate(() => window.__eye.next()); s0 = await snap(label); await see(); }
      let spot = await p.evaluate((n) => window.__eye.at(n), i);
      if (!spot && !base.over) { await set(); await see(); spot = await p.evaluate((n) => window.__eye.at(n), i); }
      if (!spot) break;
      if (!base.over) { label = await p.evaluate(() => window.__eye.next()); s0 = await snap(label); }
      const srcs = [...new Set(s0.items.filter((x) => x.img).map((x) => x.k.slice(4)))];
      await tap(spot); await sleep(500); await settle();
      const s1 = await snap();
      if (!opened(s0, s1)) { if (way === WAYS[0]) rows.push({ base: id, from: name, door: door.name || door.cls, skip: true }); if (compare(s0, s1, null).placed < 0.95) await set(); break; }
      const where = `${s1.page}${s1.layers.filter((l) => !s0.layers.includes(l)).map((l) => `+${l}`).join('')}`, to = `${id}>${where}`;
      // الطرق الثلاث لكل وجهة مرة من كل أساس، وزر الجهاز لكل باب
      if (way !== WAYS[0] && tried.has(`${to}|${way}`)) { await back.hw(); await sleep(900); await settle(1500); continue; }
      tried.add(`${to}|${way}`);
      const over = s1.layers.filter((l) => !s0.layers.includes(l));
      // فتح مستويين (صفحة العمل وورقة فوقها): الرجوع الأول يغلق الورقة وحدها، والثاني يعيد إلى الأساس
      let half = null;
      if (s1.page && s1.page !== s0.page && over.length && !base.over) { await back[way](over); await sleep(900); await settle(1500); const m = await snap(); if (m.page !== s1.page || over.some((l) => m.layers.includes(l))) half = `الرجوع الأول: ${m.page}${m.layers.length ? `+${m.layers}` : ''} لا ${s1.page} وحدها`; over.length = 0; }
      await p.evaluate(([s, ms]) => window.__eye.watch(s, ms), [srcs, 1100]);
      const did = await back[way](over);
      const frames = await p.evaluate(() => window.__watch); await settle(1600);
      if (did === false) { await back.hw(); await sleep(900); rows.push({ base: id, from: name, door: door.name || door.cls, to: where, way, bad: way === 'ui' ? [] : ['لا زر رجوع'], note: 'لا زر في الشاشة' }); continue; }
      const s2 = await snap(), c = compare(s0, s2, label), lit = srcs.length;
      const exited = await p.evaluate(() => Boolean(window.__exited)), bad = verdict(s0, s2, c, frames, Math.min(lit, frames[0]?.[1] === undefined ? lit : Math.max(...frames.map(([, n]) => n))));
      if (exited) bad.unshift('خرج من التطبيق');
      if (half) bad.unshift(half);
      rows.push({ base: id, from: name, door: door.name || door.cls, to: where, way, back: s2.page, bad, ...(!bad.length && c.same < 0.8 && { note: `تغيّر جزء: ${c.made.slice(0, 5).join(' · ')}` }) });
      if (bad.length) { console.log(`  خطأ ${name} › ${door.name || door.cls} › ${where} [${way}]: ${bad.join('، ')}`); if (SHOTS) { mkdirSync(SHOTS, { recursive: true }); await p.screenshot({ path: `${SHOTS}/${SIZE}-${id}-${rows.length}.png` }); } await set(); if (!base.over) await see(); }
    }
    keep();
  }
  done.add(key);
  keep();
}

/** أول شاشة: رجوع واحد ينبّه ولا يخرج، والثاني يخرج. */
async function exit() {
  await home(); await scrollTo(0); await p.evaluate(() => { window.__exited = false; });
  await hw(500);
  const one = await p.evaluate(() => ({ out: Boolean(window.__exited), said: /مرة ثانية للخروج/.test(document.body.innerText) }));
  await hw(500);
  const two = await p.evaluate(() => Boolean(window.__exited));
  const bad = [...(one.out ? ['خرج بلا تأكيد'] : []), ...(one.said ? [] : ['لم ينبّه']), ...(two ? [] : ['الرجوع الثاني لم يخرج'])];
  rows.push({ base: 'exit', from: 'الرئيسية', door: 'زر الرجوع', to: 'الخروج', way: 'hw', bad });
  await p.evaluate(() => { window.__exited = false; });
}

for (const id of ONLY.length ? ONLY.filter((x) => BASES[x]) : Object.keys(BASES)) {
  const base = BASES[id];
  if ((base.only && base.only !== SIZE) || done.has(id) || late()) continue;
  try {
    let tabs = [null];
    if (base.tabs) { await reach(base); tabs = await p.evaluate((s) => [...document.querySelectorAll(s)].map((n, i) => ({ i, name: (n.querySelector('strong') ?? n).textContent.trim().replace(/\d+$/, '') })), base.tabs); if (!tabs.length) tabs = [null]; }
    for (const tab of tabs) for (const y of base.y) await stage(id, base, tab, y);
    if (!more) done.add(id);
  } catch (e) { rows.push({ base: id, from: base.say, door: '-', bad: [`تعذّر القياس: ${String(e.message).split('\n')[0].slice(0, 160)}`] }); console.log(`  تعذّر ${base.say}: ${String(e.message).split('\n')[0].slice(0, 160)}`); }
  keep();
  if (more) break;
  const mine = rows.filter((r) => r.base === id && !r.skip), wrong = mine.filter((r) => r.bad.length);
  console.log(`${wrong.length ? 'FAIL' : 'ok  '} ${base.say}: ${mine.length} رجوعًا، ${wrong.length} خطأ`);
}
if (!more && phone && !done.has('exit') && (!ONLY.length || ONLY.includes('exit'))) { await exit(); done.add('exit'); const r = rows.at(-1); console.log(`${r.bad.length ? 'FAIL' : 'ok  '} الخروج من أول شاشة${r.bad.length ? `: ${r.bad.join('، ')}` : ''}`); }
if (h.log.errors.length) console.log(`أخطاء JavaScript: ${h.log.errors.slice(0, 3).join('\n')}`);
keep();
const wrong = rows.filter((r) => r.bad?.length);
console.log(`\n${rows.filter((r) => !r.skip).length} رجوعًا، ${wrong.length} خطأ`);
await h.close();
if (more) console.log('بقي: شغّلها ثانية بالـOUT نفسه');
process.exit(more ? 3 : wrong.length || h.log.errors.length ? 1 : 0);
