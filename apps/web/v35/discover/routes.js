/**
 * الوصل بين صفحات «اكتشف»: البلاطة تصير رأس صفحتها، والمروحة تفتح إلى العجلة، وأيقونة البحث تتمدد إلى خانته،
 * والغلاف يصير صفحة العمل. وكل طريق يُعاد عكسه عند الرجوع إلى المكان نفسه.
 *
 * القشرة تنادي `leaving` قبل تبديل الصفحة و`arrived` بعده. من بدأ الطريق سجّله بـ`go(to, …)`؛ وصفحة لا طريق إليها
 * تأخذ حركة الصفحات المعتادة كما هي.
 */
import { createFlight, rectIn, textPose, track } from '../shared-element.js';
import { reduced } from '../motion-system.js';

/** فن صفحة العمل الذي يستقبل الغلاف، بالترتيب. صفحة بتصميم آخر تعلن عنصرها بـ`data-join-hero`. */
export const WORK_ART = { detail: '[data-join-hero], #detailCover', anime: '[data-join-hero], .aw-cover, .aw-bg', cinema: '[data-join-hero], .cn-detail-art' };
const WAIT_FRAMES = 22;

export const imageIn = (node) => {
  const i = node?.matches?.('img') ? node : node?.querySelector?.('img');
  if (!i?.naturalWidth) return null;
  const [x, y] = getComputedStyle(i).objectPosition.split(' ').map((v) => (parseFloat(v) || 0) / 100);
  return { src: i.currentSrc || i.src, a: i.naturalWidth / i.naturalHeight, x, y };
};
const onScreen = (r) => r.w > 4 && r.h > 4 && r.y < innerHeight && r.y + r.h > 0 && r.x < innerWidth && r.x + r.w > 0;
const radius = (n) => parseFloat(getComputedStyle(n).borderTopLeftRadius) || 0;
export const poseOn = (node, extra = {}) => { const r = node.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height, r: radius(node), ...extra }; };

export function createRoutes({ root, page }) {
  const flight = createFlight(root);
  /** @type {null | { to: string, land: (page: HTMLElement) => void }} */
  let next = null;
  const homes = new Map(); // صفحة ← كيف نرجع منها
  const wait = (n) => { n?.classList.add('jt-wait'); return () => n?.classList.remove('jt-wait'); };

  /** طريق إلى صفحة: `grab` يقرأ البداية الآن وهي ظاهرة، و`land` يصل بعد أن تُرسم الوجهة. `home` يعود. */
  function go(to, { land, home = null }) {
    flight.stop();
    next = reduced() ? null : { to, land };
    if (home && !reduced()) homes.set(to, home); else homes.delete(to);
  }

  /** صورة تعبر من عنصر إلى عنصر، والحقيقي في الوجهة محجوب حتى تصل. */
  function carry(from, target, { images, veil = null, turn = 0, tip = 0, lift = 40, to = {}, melt = false, mute = [], links } = {}) {
    const end = poseOn(target, to);
    if (!from || !images?.[0] || !onScreen(end)) return;
    const back = [...mute, ...(melt ? [] : [target])].map(wait);
    const hold = flight.hold(() => { for (const show of back) show(); });
    if (melt) return void flight.join(from, end, { images, veil, turn, tip, lift, melt: target, link: links, onEnd: () => hold.stop() });
    flight.join(from, end, { images, veil, turn, tip, lift, fade: true, link: links, onEnd: () => hold.stop() });
  }

  /** بلاطة أو غلاف ← رأس صفحة، ومعه الاسم. */
  function toHead(node, { art, label = null }) {
    const from = { ...poseOn(art), r: radius(node) || radius(art) }, image = imageIn(art);
    const text = label ? textPose(label) : null;
    go('discoverList', {
      land() {
        const head = page('discoverList').querySelector('.dw-head'), target = head?.querySelector('.dw-head-art');
        if (!head || !image) return;
        const now = imageIn(target);
        const veil = head.querySelector('.dw-shade')?.cloneNode(false);
        carry(from, target, { images: [image, ...(now && now.src !== image.src ? [now] : [])], veil, melt: Boolean(now), tip: -7, lift: 60 });
        const h = head.querySelector('.dw-title');
        if (text && h) { const show = wait(h); const hold = flight.hold(show); flight.text(h, text, { onEnd: () => hold.stop() }); }
      },
      home: {
        leave() { const head = page('discoverList').querySelector('.dw-head'), a = head?.querySelector('.dw-head-art'); const p = a && poseOn(a); const h = head?.querySelector('.dw-title'); return p && p.y + p.h > 60 ? { p: { ...p, veil: 1 }, image: imageIn(a), veil: head.querySelector('.dw-shade')?.cloneNode(false), t: h && textPose(h) } : null; },
        land(got) {
          if (!node.isConnected || !got?.image) return;
          carry(got.p, art, { images: [got.image, ...(image && image.src !== got.image.src ? [image] : [])], veil: got.veil, melt: true, tip: 7, lift: 60, to: { r: from.r, veil: 0 } });
          if (label?.isConnected && got.t) { const show = wait(label); const hold = flight.hold(show); flight.text(label, got.t, { onEnd: () => hold.stop() }); }
        },
      },
    });
  }

  /** مستقبل الغلاف في صفحة العمل: الظاهر الأقرب شكلًا إليه (المشهد يصير مشهدًا، والغلاف غلافًا). */
  const receiver = (to, from) => [...page(to).querySelectorAll(WORK_ART[to])].filter((x) => onScreen(poseOn(x))).sort((a, b) => { const off = (n) => { const q = poseOn(n); return Math.abs(Math.log(q.w / q.h) - Math.log(from.w / from.h)); }; return off(a) - off(b); })[0] ?? null;

  /** غلاف أو مشهد ← صفحة العمل، ورجوعه إلى مكانه. `source` يعيد وضع البداية وصورتها حين يُسأل (قد تتحرك قبل الرجوع). */
  function toWork(source) {
    const got = source();
    if (!got?.image || reduced()) { next = null; return; }
    const land = (to) => {
      let n = 0;
      const look = () => {
        const target = receiver(to, got.pose);
        if (!target) { if (n++ < WAIT_FRAMES && page(to).classList.contains('active')) requestAnimationFrame(look); return; }
        const now = imageIn(target);
        const wideTarget = target.offsetWidth > target.offsetHeight;
        const image = now ?? (wideTarget ? got.wide ?? got.image : got.image);
        carry({ ...got.pose, veil: got.veil ? 1 : 0 }, target, { images: [got.image, ...(image.src !== got.image.src ? [image] : [])], veil: got.veil?.() ?? null, mute: got.veil?.real, to: { veil: 0 }, melt: true, turn: got.pose.ry ? 0 : 16, lift: 70 });
      };
      look();
    };
    flight.stop();
    next = { work: true, land };
    homes.set('work', {
      leave(from) { const t = receiver(from, got.pose); return t ? { p: poseOn(t), image: imageIn(t) ?? got.image } : null; },
      land(back) { const home = source(); if (!home?.image || !back?.image || !home.node?.isConnected) return; const { x, y, w, h, ...rest } = home.pose; carry(back.p, home.node, { images: [back.image, ...(home.image.src !== back.image.src ? [home.image] : [])], turn: -16, lift: 70, veil: home.veil?.() ?? null, mute: home.veil?.real, to: { x, y, w, h, ...rest, veil: home.veil ? 1 : 0, late: true } }); },
    });
  }

  /** أيقونة البحث ← خانته: كبسولة بطرفين مستديرين ووسط يتمدد، فلا يتشوه انحناؤها. */
  function pill(a, b, { icon, colors, onEnd }) {
    const doc = root.ownerDocument, box = doc.createElement('div');
    box.className = 'jt-pill';
    const R = b.h, mk = (c) => { const n = doc.createElement('i'); n.className = c; box.append(n); return n; };
    const l = mk('jt-cap'), m = mk('jt-mid'), r = mk('jt-cap');
    for (const n of [l, m, r]) n.style.background = colors;
    for (const n of [l, r]) Object.assign(n.style, { width: `${R}px`, height: `${R}px` });
    Object.assign(m.style, { width: '100px', height: `${R}px` });
    const glyph = icon?.cloneNode(true);
    if (glyph) { glyph.classList.add('jt-pill-icon'); box.append(glyph); }
    flight.layer().append(box);
    const hold = flight.hold(() => box.remove());
    const s = (q) => q.h / R;
    const L = (q) => `translate3d(${q.x}px, ${q.y}px, 0px) scale(${s(q)})`;
    const Rr = (q) => `translate3d(${q.x + q.w - q.h}px, ${q.y}px, 0px) scale(${s(q)})`;
    const M = (q) => `translate3d(${q.x + q.h / 2}px, ${q.y}px, 0px) scale(${Math.max(0.001, (q.w - q.h) / 100)}, ${s(q)})`;
    const G = (q) => `translate3d(${q.ix}px, ${q.iy}px, 0px)`;
    track([[l, [{ transform: L(a) }, { transform: L(b) }]], [r, [{ transform: Rr(a) }, { transform: Rr(b) }]], [m, [{ transform: M(a) }, { transform: M(b) }]], ...(glyph ? [[glyph, [{ transform: G(a) }, { transform: G(b) }]]] : [])], { onEnd: () => { onEnd(); hold.stop(); } });
  }
  const pillPose = (n) => { const r = n.getBoundingClientRect(), i = n.querySelector('svg').getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height, ix: i.left, iy: i.top }; };
  function toSearch(button) {
    const from = pillPose(button);
    const field = () => page('search').querySelector('.dw-find');
    go('search', {
      land() { const f = field(); if (!f) return; const show = wait(f), hold = flight.hold(show); pill(from, pillPose(f), { icon: button.querySelector('svg'), colors: '#1c1c1c', onEnd: () => hold.stop() }); },
      home: {
        leave() { const f = field(); return f ? pillPose(f) : null; },
        land(got) { if (!got || !button.isConnected) return; const to = pillPose(button); if (!onScreen(to)) return; const show = wait(button), hold = flight.hold(show); pill(got, to, { icon: button.querySelector('svg'), colors: '#1c1c1c', onEnd: () => hold.stop() }); },
      },
    });
  }

  const WORK = new Set(Object.keys(WORK_ART));
  let coming = null;
  return {
    flight, go, toHead, toWork, toSearch, carry, wait,
    /** قبل التبديل: ما نغادره ما زال ظاهرًا، فمكانه يُقرأ الآن. */
    leaving(from, to, push) {
      flight.stop();
      // عمل فُتح من غير «اكتشف»: رجوعه ليس لنا
      if (push && WORK.has(to) && !next?.work) homes.delete('work');
      coming = null;
      if (next && (next.to === to || (next.work && WORK.has(to)))) { const n = next; next = null; coming = () => n.land(to); return; }
      next = null;
      const home = !push || !WORK.has(from) ? homes.get(WORK.has(from) ? 'work' : from) : null;
      if (!home || reduced() || push) return;
      const got = home.leave(from);
      homes.delete(WORK.has(from) ? 'work' : from);
      if (got) coming = () => requestAnimationFrame(() => home.land(got));
    },
    arrived() { const run = coming; coming = null; run?.(); },
    destroy() { flight.stop(); homes.clear(); next = null; },
    rectIn,
  };
}
