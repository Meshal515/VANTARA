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

// أيقونات SVG مصممة بأسلوب الكتلة المصمتة المستديرة مع فراغات سلبية نظيفة (Solid Negative-Space Cutout)
const SERVER_SVG =
  '<svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor" aria-hidden="true">' +
  '<path fill-rule="evenodd" clip-rule="evenodd" d="M5.2 3.2C3.65 3.2 2.4 4.45 2.4 6V8.6C2.4 10.15 3.65 11.4 5.2 11.4H18.8C20.35 11.4 21.6 10.15 21.6 8.6V6C21.6 4.45 20.35 3.2 18.8 3.2H5.2ZM6.6 8.45C7.24 8.45 7.75 7.94 7.75 7.3C7.75 6.66 7.24 6.15 6.6 6.15C5.96 6.15 5.45 6.66 5.45 7.3C5.45 7.94 5.96 8.45 6.6 8.45ZM10.4 6.45C9.93 6.45 9.55 6.83 9.55 7.3C9.55 7.77 9.93 8.15 10.4 8.15H17.4C17.87 8.15 18.25 7.77 18.25 7.3C18.25 6.83 17.87 6.45 17.4 6.45H10.4Z"/>' +
  '<path fill-rule="evenodd" clip-rule="evenodd" d="M5.2 12.8C3.65 12.8 2.4 14.05 2.4 15.6V18.2C2.4 19.75 3.65 21 5.2 21H18.8C20.35 21 21.6 19.75 21.6 18.2V15.6C21.6 14.05 20.35 12.8 18.8 12.8H5.2ZM6.6 18.05C7.24 18.05 7.75 17.54 7.75 16.9C7.75 16.26 7.24 15.75 6.6 15.75C5.96 15.75 5.45 16.26 5.45 16.9C5.45 17.54 5.96 18.05 6.6 18.05ZM10.4 16.05C9.93 16.05 9.55 16.43 9.55 16.9C9.55 17.37 9.93 17.75 10.4 17.75H17.4C17.87 17.75 18.25 17.37 18.25 16.9C18.25 16.43 17.87 16.05 17.4 16.05H10.4Z"/>' +
  '</svg>';

const LOCAL_SVG =
  '<svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor" aria-hidden="true">' +
  '<path fill-rule="evenodd" clip-rule="evenodd" d="M8.1 2.2C6.28 2.2 4.8 3.68 4.8 5.5V18.5C4.8 20.32 6.28 21.8 8.1 21.8H15.9C17.72 21.8 19.2 20.32 19.2 18.5V5.5C19.2 3.68 17.72 2.2 15.9 2.2H8.1ZM15.53 8.97C15.92 9.36 15.92 9.99 15.53 10.38L11.78 14.13C11.39 14.52 10.76 14.52 10.37 14.13L8.47 12.23C8.08 11.84 8.08 11.21 8.47 10.82C8.86 10.43 9.49 10.43 9.88 10.82L11.08 12.01L14.12 8.97C14.51 8.58 15.14 8.58 15.53 8.97ZM10 17.35C9.5 17.35 9.1 17.75 9.1 18.25C9.1 18.75 9.5 19.15 10 19.15H14C14.5 19.15 14.9 18.75 14.9 18.25C14.9 17.75 14.5 17.35 14 17.35H10Z"/>' +
  '</svg>';

// كلمة VANTARA بخط إنجليزي ممتلئ فخم يجمع بين الحدة الهندسية والسلاسة (Bold Sculpted Cinema Wordmark)
const VANTARA_WORDMARK_SVG = `
<svg class="vwel__wordmark-svg" viewBox="0 0 364 56" fill="none" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="VANTARA">
  <defs>
    <linearGradient id="vwel-wm-grad" x1="182" y1="4" x2="182" y2="52" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#FFFFFF"/>
      <stop offset="62%" stop-color="#F2F2F2"/>
      <stop offset="100%" stop-color="#C4C4C4"/>
    </linearGradient>
  </defs>
  <g fill="url(#vwel-wm-grad)">
    <!-- V -->
    <path class="vwel__wm-l" style="--i:0" d="M6 8H17.6L28.8 36.8L40 8H51.4L34.2 48.5H23.2L6 8Z"/>
    <!-- A -->
    <path class="vwel__wm-l" style="--i:1" d="M51.2 48.5L68.4 8H79.6L96.8 48.5H85.2L81.7 39.6H66.1L62.6 48.5H51.2ZM69.2 31.4H78.6L73.9 18.8L69.2 31.4Z"/>
    <!-- N -->
    <path class="vwel__wm-l" style="--i:2" d="M104.5 48.5V8H115.4L135.2 32.8V8H146V48.5H135.6L115.3 23.2V48.5H104.5Z"/>
    <!-- T -->
    <path class="vwel__wm-l" style="--i:3" d="M170.4 48.5V16.8H155V8H196.6V16.8H181.2V48.5H170.4Z"/>
    <!-- A -->
    <path class="vwel__wm-l" style="--i:4" d="M196 48.5L213.2 8H224.4L241.6 48.5H230L226.5 39.6H210.9L207.4 48.5H196ZM214 31.4H223.4L218.7 18.8L214 31.4Z"/>
    <!-- R -->
    <path class="vwel__wm-l" style="--i:5" d="M249.5 48.5V8H271.2C282.4 8 289.2 13.4 289.2 21.8C289.2 27.9 285.4 32.2 279.1 34.1L290.4 48.5H277.8L268.1 35.4H260.3V48.5H249.5ZM260.3 26.8H270.4C275.4 26.8 278.4 24.8 278.4 21.6C278.4 18.4 275.4 16.5 270.4 16.5H260.3V26.8Z"/>
    <!-- A -->
    <path class="vwel__wm-l" style="--i:6" d="M294.5 48.5L311.7 8H322.9L340.1 48.5H328.5L325 39.6H309.4L305.9 48.5H294.5ZM312.5 31.4H321.9L317.2 18.8L312.5 31.4Z"/>
  </g>
</svg>`;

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
  const wordmark = el('div', 'vwel__wordmark-wrap');
  wordmark.innerHTML = VANTARA_WORDMARK_SVG;
  brand.append(mark, wordmark);
  const line = el('h1', 'vwel__eyebrow');
  line.append(el('span', null, 'عالم واحد،'), el('span', null, 'لكل القصص.'));
  const tag = el('p', 'vwel__tag', 'مانجا وأنمي وسينما، وأصحابك معك.');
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
    card(known ? 'quiet' : 'primary', SERVER_SVG, 'ادخل مع أصحابك', 'برابط خادم، أو بحسابك على جهاز آخر', onServer),
    card('secondary', LOCAL_SVG, 'على هذا الجهاز وحده', 'بلا خادم ولا تسجيل', onLocal),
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
  else queueMicrotask(() => { settle(came === 'welcome'); if (root.isConnected && came && came !== 'welcome') arrive(); });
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

  root.teardown = () => root.remove();
  return root;
}
