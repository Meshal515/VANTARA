/**
 * عالم الدخول: الفن الذي يعيش خلف كل شاشات الدخول. عنصر واحد يبقى من أول إطار حتى الرئيسية، والشاشات تتبدل فوقه وهو
 * يقترب ويهدأ: لا قطع بين شاشة وأخرى.
 *
 *  - جدار أعمال من الأقسام الثلاثة يمشي ببطء، أعمدة بسرعات مختلفة على سطح مائل.
 *  - بلا شبكة: أعمال المالك الثلاثة: على الجوال مشهدًا بعد مشهد، وعلى الكمبيوتر الثلاثة جنبًا إلى جنب.
 *  - `to(state)`: welcome (الفن أغلب الشاشة) ← gate (الوجوه تحته) ← page (فوق ورقة الكتابة).
 *  - `horizon(y)`: أين يبدأ كلام الشاشة، فيذوب الفن في الأسود عنده: على جوال قصير أو طويل يُقرأ، ولا يُسرق من الفن شيء.
 *  - من يستعمله يمسكه ويتركه (hold): يُهدم مع آخر من يتركه، فلا يبقى شيء يتحرك خلف الرئيسية.
 */
import { DUR, EASE, reduced, run } from '../v35/motion-system.js';
import { OWN_WORKS, WALL_SECTIONS, loadWall, savedWall } from '../lib/entry-art.js';
import { el } from './entry-ui.js';

const COLUMNS = { phone: 3, tablet: 5, wide: 8 };
/** اللوحة الجانبية: الشرط نفسه في account.css. */
const wide = () => globalThis.matchMedia?.('(min-width: 1000px), (min-width: 700px) and (orientation: landscape)')?.matches ?? false;
/** أين يبدأ عنصر داخل شاشته من التخطيط وحده: عنصر في وسط حركة دخوله يقف حيث سيستقر، لا حيث هو الآن. */
export function topIn(node, root) {
  let y = -root.scrollTop;
  for (let n = node; n && n !== root; n = n.offsetParent) y += n.offsetTop;
  return y;
}
const tablet = () => globalThis.matchMedia?.('(min-width: 700px)')?.matches ?? false;
/** كم يقترب السطح ويهدأ في كل حالة، وأين يقف الظل (من ارتفاع الشاشة) إلى أن تقول الشاشة أين يبدأ كلامها. */
const CAMERA = Object.freeze({
  welcome: { scale: 1, dim: 0, shade: 0 },
  gate: { scale: 1.1, dim: 0.06, shade: -10 },
  page: { scale: 1.2, dim: 0.36, shade: null }, // نموذج يُكتب فيه: الجدار خلفه لا ينافسه. والظل يبقى مكانه: كان ينزل قبل أن تصل الورقة فيلمع الجدار تحتها
  enter: { scale: 1.5, dim: 0.2, shade: 30 },
});

/** أين يصير الظل كافيًا لقراءة أبيض على أي صورة، من ارتفاع الشاشة (درجات .eworld__shade في account.css). */
const HORIZON = 43;

let live = null;
let holds = 0;

function tile(src) {
  const box = el('div', 'eworld__tile');
  const img = el('img');
  img.alt = '';
  img.decoding = 'async';
  img.draggable = false;
  img.onload = () => box.classList.add('is-in');
  img.onerror = () => { img.src = OWN_WORKS[Math.floor(Math.random() * 3)].cover; img.onerror = null; };
  img.src = src;
  box.append(img);
  return box;
}

/** أعمدة: كل عمود من قسم، وعمل من أعمال المالك في أولها. المحتوى مكرر مرتين فيدور بلا وصلة. */
function buildWall(plane, wall) {
  const count = wide() ? COLUMNS.wide : tablet() ? COLUMNS.tablet : COLUMNS.phone;
  const cols = [];
  for (let c = 0; c < count; c += 1) {
    const section = WALL_SECTIONS[c % 3];
    const from = Math.floor(c / 3) * 3;
    const own = c < 3 ? OWN_WORKS.find((w) => w.section === section).cover : null;
    const pool = wall[section];
    const list = Array.from({ length: Math.min(count > 5 ? 5 : 6, pool.length) }, (_, i) => pool[(from + i) % pool.length]);
    if (own) list.splice(1 + (c % 2), 0, own);
    const col = el('div', 'eworld__col');
    const track = el('div', 'eworld__track');
    for (const src of [...list, ...list]) track.append(tile(src));
    col.append(track);
    plane.append(col);
    cols.push(track);
  }
  return cols;
}

/** بلا شبكة: ثلاثة مشاهد، وكل مشهد يقترب ببطء. */
function buildScenes(plane) {
  return OWN_WORKS.map((w, i) => {
    const scene = el('div', `eworld__scene eworld__scene--${i}`);
    const img = el('img');
    img.alt = '';
    img.decoding = 'async';
    img.src = w.cover;
    scene.append(img);
    plane.append(scene);
    return scene;
  });
}

function createWorld({ network }) {
  const node = el('div', 'eworld');
  node.setAttribute('aria-hidden', 'true');
  const camera = el('div', 'eworld__camera');
  const dim = el('div', 'eworld__dim');
  const shade = el('div', 'eworld__shade');
  node.append(camera, dim, shade);
  let state = 'welcome';
  let shadeAt = null;
  const marks = {};
  let drift = [];
  let plane = null;
  let dead = false;
  let timer = 0;
  let sceneAt = 0;

  function move() {
    if (reduced() || typeof camera.animate !== 'function') return;
    drift = plane.tracks.map((track, i) => track.animate(
      [{ transform: 'translate3d(0, 0, 0)' }, { transform: 'translate3d(0, -50%, 0)' }],
      { duration: (62 + (i % 3) * 14) * 1000, iterations: Infinity, direction: i % 2 ? 'reverse' : 'normal' },
    ));
  }
  function playScenes() {
    const scenes = plane.tracks;
    const show = (i) => scenes.forEach((s, k) => s.classList.toggle('is-on', k === i));
    if (plane.trio) {
      for (const s of scenes) s.classList.add('is-on');
      if (!reduced()) drift = scenes.map((s, i) => s.firstElementChild.animate?.([{ transform: 'skewX(6deg) scale(1.08) translate3d(0, -1.5%, 0)' }, { transform: 'skewX(6deg) scale(1.18) translate3d(0, 1.5%, 0)' }], { duration: 15_000 + i * 2500, easing: EASE.move, iterations: Infinity, direction: i % 2 ? 'alternate-reverse' : 'alternate' })).filter(Boolean);
      return;
    }
    show(0);
    if (reduced()) return;
    const zoom = (s, i) => s.firstElementChild?.animate?.([{ transform: `scale(1.02) translate3d(0, ${i % 2 ? 1 : -1}%, 0)` }, { transform: `scale(1.14) translate3d(0, ${i % 2 ? -1.5 : 1.5}%, 0)` }], { duration: 9000, easing: EASE.linear, fill: 'both' });
    zoom(scenes[0], 0);
    const next = () => {
      if (dead) return;
      sceneAt = (sceneAt + 1) % scenes.length;
      zoom(scenes[sceneAt], sceneAt);
      show(sceneAt);
      timer = setTimeout(next, 6200);
    };
    timer = setTimeout(next, 6200);
  }
  function fill(wall) {
    if (dead || globalThis.document !== node.ownerDocument) return;
    const old = plane;
    clearTimeout(timer);
    for (const a of drift) a.cancel();
    drift = [];
    const trio = !wall && wide();
    const surface = el('div', `eworld__plane${wall ? '' : ' eworld__plane--own'}${trio ? ' eworld__plane--trio' : ''}`);
    plane = { trio, node: surface, tracks: wall ? buildWall(surface, wall) : buildScenes(surface), wall: Boolean(wall) };
    camera.append(surface);
    if (wall) move(); else playScenes();
    if (old) {
      run(surface, [{ opacity: 0 }, { opacity: 1 }], { duration: 900, easing: EASE.move, fill: 'backwards' });
      setTimeout(() => old.node.remove(), 950);
    }
  }

  // من حيث هو الآن لا من حيث كان يجب أن يكون: ضغطة سريعة في وسط حركة لا تقفز
  function place(n, prop, value, moving) {
    const now = moving && typeof n.animate === 'function' ? getComputedStyle(n)[prop] : null;
    n.style[prop] = value;
    if (now) run(n, [{ [prop]: now }, { [prop]: value }], { duration: DUR.expand, easing: EASE.enter, fill: 'backwards' });
  }
  function darken(vh, moving) {
    shadeAt = vh;
    place(shade, 'transform', `translate3d(0, ${vh}dvh, 0)`, moving);
  }

  const world = {
    node,
    get state() { return state; },
    /** ينتقل الفن كله بحركة واحدة إلى حالة الشاشة التالية. */
    to(next, { instant = false } = {}) {
      if (!CAMERA[next]) return;
      const at = CAMERA[next];
      const moving = next !== state && !instant;
      state = next;
      node.dataset.state = next;
      place(camera, 'transform', `scale(${at.scale})`, moving);
      place(dim, 'opacity', String(at.dim), moving);
      if (at.shade !== null) darken(marks[next] ?? at.shade, moving);
    },
    /** `y`: أعلى سطر في الشاشة الحالية، بالبكسل. الفن حر فوقه، والكلام يُقرأ من عنده. */
    horizon(y, { instant = false, of = state } = {}) {
      const height = globalThis.innerHeight;
      if (!height) return;
      const next = Math.max(-60, Math.min(60, Math.round((y / height) * 100) - HORIZON));
      marks[of] = next; // شاشة تحت صفحة مفتوحة: يُحفظ لها حتى ترجع، ولا يُعتم الفن فوق الورقة
      if (of === state && Math.abs(next - shadeAt) >= 2) darken(next, !instant);
    },
    /** الدخول من الشعار: الفن بعيد ثم يستقر تحت من دخل. */
    dolly() { run(camera, [{ transform: 'scale(1.55)' }, { transform: `scale(${CAMERA[state].scale})` }], { duration: 2000, easing: EASE.enter, fill: 'backwards' }); },
    /** متى صار في الشاشة فن يُرى: الجدار المحفوظ، أو من الشبكة خلال [patience]، وإلا أعمال المالك. */
    ready: null,
    destroy() {
      dead = true;
      clearTimeout(timer);
      for (const a of drift) a.cancel();
      node.remove();
    },
  };

  /** يحل الجدار محل أعمال المالك حين يصل من الشبكة. مرة واحدة. */
  let asked = false;
  world.enrich = () => {
    if (asked || plane?.wall) return;
    asked = true;
    void loadWall().catch(() => null).then((got) => { if (got && plane && !plane.wall) fill(got); });
  };
  const kept = savedWall();
  const settle = (surface) => Promise.race([
    Promise.all([...surface.querySelectorAll('img')].slice(0, 12).map((img) => (img.complete ? 0 : new Promise((r) => { img.addEventListener('load', r, { once: true }); img.addEventListener('error', r, { once: true }); })))),
    new Promise((r) => setTimeout(r, 900)),
  ]);
  if (kept) {
    fill(kept);
    world.ready = settle(plane.node);
    void loadWall({ network: false }).catch(() => null); // قوائم الرئيسيات أحدث: للمرة القادمة، وبلا طلب
  } else {
    // أول مرة: الشبكة تأخذ مهلة قصيرة تحت الشعار. لا تأتي فيها: مشاهد المالك، ثم يحل الجدار محلها إن وصل
    let shown = false;
    asked = network;
    const wall = loadWall({ network }).catch(() => null);
    world.ready = Promise.race([wall, new Promise((r) => setTimeout(r, globalThis.navigator?.onLine === false ? 0 : network ? 1500 : 250))]).then((got) => {
      shown = true;
      fill(got ?? null);
      return plane && settle(plane.node);
    });
    void wall.then((got) => { if (got && shown && plane && !plane.wall) fill(got); });
  }
  world.to('welcome', { instant: true });
  return world;
}

/**
 * يمسك العالم (وينشئه إن لم يكن). يرجع { world, release }. `instant`: قفل الحساب يغطي الرئيسية من أول إطار، بلا تلاشٍ.
 * `over`: صفحة أو قفل فوق الرئيسية نفسها. وشاشات الدخول تمرر false.
 * `network`: شاشات الدخول وحدها تجلب أغلفتها إن لم تكن محفوظة؛ من داخل التطبيق لا طلب.
 */
export function holdWorld(state = null, { network = false, instant = false, over = Boolean(document.querySelector('.v35')) } = {}) {
  if (network) live?.enrich();
  // شاشة دخول كاملة تقف فوق الفن دائمًا. «هل الرئيسية في الصفحة؟» كان يُسأل والرئيسية لم تُزل بعد (تبديل الحساب)، فيصعد الجدار فوق
  // «حساباتي» بعد جزء من الثانية ويبقى فوقها (صورة المالك، 31 ديسمبر 2026)
  if (!over) live?.node.classList.remove('eworld--over');
  if (!live) {
    live = createWorld({ network });
    document.body.prepend(live.node);
    // داخل التطبيق (إنشاء خادم من الإعدادات، قفل الحساب): الفن فوق الرئيسية وتحت الصفحة
    if (over) {
      live.node.classList.add('eworld--over');
      if (!instant) run(live.node, [{ opacity: 0 }, { opacity: 1 }], { duration: DUR.page, easing: EASE.move, fill: 'backwards' });
    }
    document.documentElement?.setAttribute('data-entry', '');
    if (state) live.to(state, { instant: true });
  } else if (state) live.to(state);
  holds += 1;
  const world = live;
  let held = true;
  return {
    world,
    release() {
      if (!held) return;
      held = false;
      holds -= 1;
      if (holds > 0 || live !== world) return;
      live = null;
      document.documentElement?.removeAttribute('data-entry');
      // فوق الرئيسية: يذوب عنها ولا يُقطع. وإن ذاب من قبل (لحظة الدخول) أو غطته الرئيسية يذهب مباشرة
      const node = world.node;
      if (!node.classList.contains('eworld--over') || typeof node.animate !== 'function' || Number(getComputedStyle(node).opacity) < 0.05) return world.destroy();
      run(node, [{ opacity: 1 }, { opacity: 0 }], { duration: DUR.page, easing: EASE.move, fill: 'forwards', onDone: () => world.destroy() });
    },
  };
}
export const currentWorld = () => live;

/** شاشة كاملة فوق شاشة (صفحة كتابة، لوحة رمز): ما تحتها يختفي والفن يبقى ويقترب. يرجع دالة الرجوع. */
let covers = 0;
export function coverWorld(state = 'page', { instant = false } = {}) {
  const hold = holdWorld(null, { instant });
  const { node } = hold.world;
  // القفل: الفن فوق كل شيء دائمًا، ولو رُكّبت الرئيسية بعده. ما فوق ورقة الرمز فن لا بيانات حساب
  const raised = instant && !node.classList.contains('eworld--over');
  if (raised) node.classList.add('eworld--over');
  const before = hold.world.state;
  covers += 1;
  document.documentElement?.setAttribute('data-entry-cover', '');
  hold.world.to(state);
  let open = true;
  return () => {
    if (!open) return;
    open = false;
    covers -= 1;
    if (covers === 0) document.documentElement?.removeAttribute('data-entry-cover');
    if (currentWorld() === hold.world) hold.world.to(before);
    hold.release();
    if (raised && currentWorld() === hold.world) node.classList.remove('eworld--over');
  };
}
