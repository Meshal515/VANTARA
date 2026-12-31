/**
 * VANTARA — شاشة الترحيب، أول ما يراه أي شخص.
 *
 * أول إطار هو شاشة البدء نفسها (index.html): الشعار الأبيض على أسود. يذوب بياضه فيصير نافذة، وخلفها جدار الأعمال يمشي،
 * ثم يكبر الشعار حتى تدخل منه (entry-world.js). بعدها الجملة والزران. أي لمسة تُنهي العرض فورًا، ويُرى مرة واحدة.
 *
 * من رجع لا يمر بشيء من هذا: وجهه أمامه من أول إطار.
 */

import { DUR, EASE, reduced, run } from '../v35/motion-system.js';
import { ICON, button, el, faceNode } from './entry-ui.js';
import { currentWorld, topIn } from './entry-world.js';

/** «فانتارا» بخط المالك نفسه: المسار من docs/brand/wordmark/vantara-wordmark-ar.svg كما هو. لا تُكتب الكلمة هنا بخط آخر (قراره، 31 ديسمبر 2026). */
const WORDMARK = `<svg class="vwel__wordmark-svg" viewBox="0 0 728 192" fill="currentColor" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="فانتارا"><g transform="scale(0.25) translate(0 769) scale(.1 -.1)"><path d="M1025 7676 c-117 -19 -228 -58 -380 -133 -323 -162 -570 -512 -626 -888 -18 -124 -19 -5450 -1 -5476 20 -29 532 -28 667 0 345 73 657 320 827 655 51 101 100 258 121 384 9 60 12 688 12 2754 0 2556 -1 2678 -18 2695 -23 23 -470 30 -602 9z M7632 7679 c-286 -33 -621 -230 -804 -473 -104 -138 -194 -344 -223 -511 -19 -109 -23 -3841 -5 -4013 40 -365 151 -631 385 -924 260 -325 694 -557 1120 -598 139 -13 4737 -13 4830 1 282 40 550 170 752 362 96 92 100 92 170 10 117 -137 374 -289 588 -346 l120 -32 1595 0 c1524 0 1599 1 1685 19 124 26 239 64 380 128 402 180 771 590 894 993 17 55 39 123 48 150 59 178 56 115 60 1608 l4 1368 -35 35 -35 35 -473 -3 -473 -3 -105 -38 c-270 -99 -410 -242 -493 -505 -20 -65 -21 -89 -26 -962 -7 -985 -4 -935 -70 -1038 -56 -88 -168 -172 -277 -208 -57 -18 -101 -19 -1194 -19 -1135 0 -1135 0 -1194 28 -126 58 -187 132 -233 276 -27 86 -27 86 -27 1186 -1 1236 6 1123 -79 1202 -89 82 -62 78 -522 78 -464 0 -443 3 -640 -91 -195 -92 -323 -262 -373 -494 -14 -65 -16 -182 -17 -915 -1 -619 -4 -853 -13 -888 -43 -170 -162 -296 -341 -361 -56 -21 -68 -21 -1976 -24 -1396 -2 -1939 0 -1988 9 -186 31 -329 159 -391 349 -21 65 -21 65 -23 2325 -3 2260 -3 2260 -24 2278 -19 15 -46 17 -263 16 -132 -1 -274 -5 -314 -10z M26718 7680 c-329 -39 -620 -315 -684 -646 -47 -249 19 -470 201 -672 86 -95 243 -190 371 -222 334 -86 677 48 875 341 94 141 119 224 119 404 0 183 -31 298 -116 426 -171 260 -471 404 -766 369z M21090 7650 c-506 -119 -861 -452 -983 -923 l-32 -122 0 -2010 c0 -2010 0 -2010 23 -2125 37 -184 60 -256 131 -410 231 -503 648 -829 1201 -942 115 -23 115 -23 3160 -23 3345 0 3084 -4 3275 55 33 10 92 29 130 41 181 56 436 222 601 391 271 279 421 581 491 988 17 97 18 197 18 1381 l0 1277 -39 57 c-48 68 -131 139 -206 174 -53 24 -65 25 -315 32 -408 12 -2514 10 -2640 -1 -295 -27 -647 -160 -877 -330 -397 -294 -621 -650 -740 -1175 -31 -136 -33 -444 -4 -575 53 -243 136 -434 266 -611 45 -61 80 -118 78 -127 -5 -28 -2453 -31 -2543 -3 -199 62 -340 211 -374 396 -8 41 -11 733 -11 2312 0 2240 0 2253 -20 2273 -28 28 -470 28 -590 0z m6372 -3460 c53 0 63 -3 89 -29 29 -30 29 -30 27 -628 -3 -598 -3 -598 -30 -653 -40 -81 -108 -147 -197 -189 l-76 -36 -535 0 c-535 0 -535 0 -625 28 -236 75 -384 236 -465 507 -34 114 -33 316 3 420 100 294 256 457 529 552 60 21 84 23 538 29 261 3 522 4 579 2 57 -1 131 -3 163 -3z M18067 7331 c-278 -80 -435 -234 -533 -521 -76 -222 -15 -519 143 -702 347 -403 936 -364 1251 83 48 67 89 176 113 300 21 110 21 110 0 212 -35 168 -76 259 -168 374 -107 133 -203 194 -395 248 -160 46 -265 47 -411 6z M12077 7304 c-152 -33 -282 -106 -382 -216 -235 -258 -271 -582 -96 -882 251 -429 870 -479 1197 -97 254 296 252 673 -4 958 -184 206 -450 294 -715 237z M13725 7291 c-83 -21 -134 -46 -233 -114 -145 -100 -240 -240 -299 -442 -23 -79 -13 -293 17 -365 12 -30 34 -84 49 -119 47 -114 171 -241 311 -319 197 -109 465 -115 665 -15 196 99 360 292 411 483 24 91 24 262 0 360 -61 249 -302 483 -549 534 -102 21 -281 20 -372 -3z M4668 5519 c-243 -35 -480 -180 -585 -355 -52 -87 -94 -194 -114 -288 -18 -87 -19 -164 -19 -1557 0 -1688 8 -1551 -94 -1703 -85 -127 -172 -185 -335 -227 -65 -17 -112 -19 -377 -19 -462 0 -615 -28 -850 -157 -312 -170 -571 -491 -664 -823 -55 -199 -76 -348 -52 -372 19 -19 2445 -19 2577 0 304 44 584 163 810 345 354 285 595 725 635 1158 7 78 12 765 13 2049 2 1902 2 1932 -17 1946 -23 16 -821 19 -928 3z"/></g></svg>`;

/** أقرب نقطة في قلب الشعار إلى مركزه، ونصف قطر الدائرة التي تسعها (من مقاس الشعار): منها يُحسب كم يكبر حتى يملأ الشاشة. */
const HEART = Object.freeze({ x: 0.2246, y: -0.252, r: 0.118 });
/** مقاس شعار شاشة البدء في index.html: أول إطار هنا هو آخر إطار هناك. */
const BOOT_MARK = 132;
let welcomeIntroPlayed = false;

/** @param {{ faces?: Array<{ displayName: string, avatarKey?: string|null }>, onFaces?: Function }} o `faces`: حسابات محفوظة على هذا الجهاز. */
export function screenWelcome({ onServer, onLocal, onRestore, onCreate = null, faces = [], onFaces = null, activeSession = null, onResumeActive = null } = {}) {
  const root = el('main', 'vwel');
  root.setAttribute('aria-label', 'مرحبًا بك في VANTARA');
  const body = el('div', 'vwel__body');

  const hero = el('section', 'vwel__hero');
  const brand = el('div', 'vwel__brand');
  const mark = el('img', 'vwel__mark');
  mark.src = '/icons/logo-folded.png';
  mark.alt = '';
  const wordmark = el('span', 'vwel__name');
  wordmark.innerHTML = WORDMARK;
  brand.append(mark, wordmark);
  // النصان بحروفهما من المالك (31 ديسمبر 2026)
  const line = el('h1', 'vwel__eyebrow');
  line.append(el('span', null, 'مكتبتك'), ' ', el('span', null, 'الخاصة'));
  const tag = el('p', 'vwel__tag', 'شاهد واقرأ بمفردك أو مع أصدقائك');
  hero.append(brand, line, tag);

  const bottom = el('section', 'vwel__bottom');
  // حسابات على هذا الجهاز: الوجوه أقصر طريق للرجوع
  let known = null;
  if (faces.length && typeof onFaces === 'function' && !activeSession) {
    known = button('vwel__faces', undefined, () => onFaces());
    const stack = el('span', 'vwel__faces-stack');
    for (const f of faces.slice(0, 4)) stack.append(faceNode({ avatarKey: f.avatarKey, name: f.displayName }));
    const text = el('span', 'vwel__card-body');
    const one = faces.length === 1;
    const title = el('strong', null, one ? `ادخل بحساب ${faces[0].displayName}` : 'ارجع إلى حسابك');
    title.dir = 'auto';
    text.append(title, el('small', null, 'محفوظ على هذا الجهاز'));
    const chev = el('span', 'vwel__chev');
    chev.innerHTML = ICON.chevron;
    known.append(stack, text, chev);
    bottom.append(known);
  }

  const card = (kind, icon, title, sub, onClick) => {
    const b = button(`vwel__card vwel__card--${kind}`, undefined, () => onClick?.());
    const ic = el('span', 'vwel__icon');
    ic.innerHTML = icon;
    const text = el('span', 'vwel__card-body');
    text.append(el('strong', null, title), el('small', null, sub));
    const chev = el('span', 'vwel__chev');
    chev.innerHTML = ICON.chevron;
    b.append(ic, text, chev);
    return b;
  };
  const options = el('div', 'vwel__options');
  options.append(
    card(known ? 'quiet' : 'primary', ICON.server, 'ادخل مع أصحابك', 'برابط خادم، أو بحسابك على جهاز آخر', onServer),
    card('secondary', ICON.device, 'على هذا الجهاز وحده', 'بلا خادم ولا تسجيل', onLocal),
  );
  bottom.append(options);

  const links = el('div', 'vwel__links');
  if (typeof onCreate === 'function') links.append(button('vwel__restore', 'أنشئ خادمًا', () => onCreate()));
  if (typeof onRestore === 'function') links.append(button('vwel__restore', 'استعد نسخة سابقة', () => onRestore()));
  if (links.childNodes.length) bottom.append(links);
  body.append(hero, bottom);
  root.append(body);

  if (activeSession && typeof onResumeActive === 'function') {
    const name = activeSession.displayName || 'حسابي';
    const resume = button('gate__resume vwel__resume', undefined, () => void onResumeActive());
    const text = el('span', 'gate__resume-label', `ارجع إلى ${name}`);
    text.dir = 'auto';
    resume.append(text, faceNode({ avatarKey: activeSession.avatarKey, name }, { className: 'gate__resume-av' }));
    resume.dataset.motionFixed = '';
    root.prepend(resume);
  }

  const parts = () => [brand, ...line.children, tag, known, ...options.children, links].filter(Boolean);
  const arrive = (delay = 0) => parts().forEach((n, i) => run(n, [{ opacity: 0, transform: 'translate3d(0, 26px, 0)' }, { opacity: 1, transform: 'none' }], { duration: DUR.expand, easing: EASE.enter, delay: delay + i * 55, fill: 'backwards' }));

  const world = currentWorld();
  const came = world?.state;
  world?.to('welcome');
  /** الفن حر حتى أول سطر، ثم يذوب في الأسود تحت الكلام: على كل مقاس. */
  const settle = (instant) => { if (root.isConnected) world?.horizon(topIn(brand, root), { instant, of: 'welcome' }); };

  // العرض مرة واحدة عند الإقلاع البارد. بلا حركة، أو لمن رجع، كل شيء في مكانه من CSS: لا شيء ينتظر مؤقتًا ليظهر
  const intro = !welcomeIntroPlayed && !activeSession && !faces.length && !reduced() && Boolean(world) && typeof body.animate === 'function';
  welcomeIntroPlayed = true;
  if (intro) playIntro();
  else queueMicrotask(() => settle(came === 'welcome')); // ومن رجع إليها يدخلها الانتقال الواحد (app.js: swapScreen)
  if (world && typeof ResizeObserver === 'function') new ResizeObserver(() => { if (body.style.visibility !== 'hidden') settle(true); }).observe(root);

  function playIntro() {
    const cover = el('div', 'vwel__cover');
    const boot = el('img', 'vwel__boot');
    boot.src = '/icons/logo-mark.png';
    boot.alt = '';
    root.append(cover, boot);
    body.style.visibility = 'hidden';
    world.horizon(innerHeight * 1.2, { instant: true }); // الجدار ملء الشاشة حتى يأتي الكلام
    let done = false;
    const end = () => {
      if (done) return;
      done = true;
      root.removeEventListener('pointerdown', end, true);
      root.removeEventListener('keydown', end, true);
      cover.remove();
      boot.remove();
      body.style.visibility = '';
      settle(false);
      arrive();
    };
    // أي لمسة أو مفتاح: من أول ثانية
    root.addEventListener('pointerdown', end, true);
    root.addEventListener('keydown', end, true);
    const through = () => {
      if (done || !root.isConnected) return;
      const cx = innerWidth / 2 + HEART.x * BOOT_MARK, cy = innerHeight / 2 + HEART.y * BOOT_MARK;
      const far = Math.max(...[[0, 0], [innerWidth, 0], [0, innerHeight], [innerWidth, innerHeight]].map(([x, y]) => Math.hypot(x - cx, y - cy)));
      const grow = (far / (HEART.r * BOOT_MARK)) * 1.08;
      run(boot, [{ opacity: 1 }, { opacity: 0 }], { duration: DUR.big, easing: EASE.move, fill: 'both', onDone: () => boot.remove() });
      world.dolly?.();
      run(cover, [{ transform: 'scale(1)' }, { transform: 'scale(1.12)', offset: 0.34 }, { transform: `scale(${grow.toFixed(1)})` }], { duration: 1500, easing: EASE.exit, delay: 180, fill: 'both', onDone: end });
    };
    // الفن أولًا: لا نافذة تُفتح على سواد. وله مهلة، فأعمال المالك جاهزة دائمًا
    void Promise.resolve(world.ready).then(() => requestAnimationFrame(through));
  }

  root.teardown = () => {}; // لا تزيل نفسها: تبقى حتى تُبنى التي بعدها، ثم يذهب بها الانتقال (app.js: swapScreen)
  return root;
}
