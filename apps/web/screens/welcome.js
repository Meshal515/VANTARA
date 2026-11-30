/**
 * VANTARA — شاشة الترحيب الرئيسية (Flagship Cinema Edition).
 *
 * التسلسل الحركي المتدرج (أحادي اللون بعمق Obsidian خالص):
 * 1) يظهر شعار VANTARA المسطح باللون الأبيض النقي في المنتصف.
 * 2) يتحول بسلاسة إلى الشعار الموجود ذي التدرج والطيّة والظل الفخم.
 * 3) يتراجع الشعار ويصعد للأعلى ويصغر بسلاسة فائقة.
 * 4) يظهر اسم VANTARA بخط سينمائي إنجليزي مصمم خصيصًا (Vector Cinema Wordmark) بحركة فخمة.
 * 5) تظهر بطاقتا الاختيار بأيقونات SVG نظيفة وملمس Obsidian واضح في منطقة وصول الإبهام.
 *
 * لا تظهر أبدًا للمستخدمين الحاليين أصحاب الجلسة النشطة.
 */

const STYLE_ID = 'vantara-welcome-styles';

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

const RESTORE_SVG =
  '<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true">' +
  '<path d="M7.8 4.1C6.1 4.1 4.7 5.4 4.5 7.1C6.8 6.4 9.3 6.1 12 6.1C14.7 6.1 17.2 6.4 19.5 7.1C19.3 5.4 17.9 4.1 16.2 4.1H7.8Z"/>' +
  '<path fill-rule="evenodd" clip-rule="evenodd" d="M3.6 9.5C3.15 9.65 2.86 10.1 2.94 10.57L4.25 18.45C4.42 19.46 5.29 20.2 6.32 20.2H17.68C18.71 20.2 19.58 19.46 19.75 18.45L21.06 10.57C21.14 10.1 20.85 9.65 20.4 9.5C17.8 8.65 14.95 8.2 12 8.2C9.05 8.2 6.2 8.65 3.6 9.5ZM9.8 12.2C9.8 11.65 9.35 11.2 8.8 11.2C8.25 11.2 7.8 11.65 7.8 12.2C7.8 14.52 9.68 16.4 12 16.4C14.32 16.4 16.2 14.52 16.2 12.2C16.2 11.65 15.75 11.2 15.2 11.2C14.65 11.2 14.2 11.65 14.2 12.2C14.2 13.42 13.22 14.4 12 14.4C10.78 14.4 9.8 13.42 9.8 12.2Z"/>' +
  '</svg>';

const CHEVRON_RTL_SVG =
  '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.9" ' +
  'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
  '<path d="M15 6l-6 6 6 6"/>' +
  '</svg>';

// كلمة VANTARA بخط سينمائي هندسي مصمّم خصيصًا (Vector Cinema Wordmark) يعمل 100% بلا إنترنت
const VANTARA_WORDMARK_SVG = `
<svg class="vwel__wordmark-svg" viewBox="0 0 360 44" fill="none" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="VANTARA">
  <defs>
    <linearGradient id="vwel-wm-grad" x1="180" y1="0" x2="180" y2="44" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#FFFFFF"/>
      <stop offset="68%" stop-color="#ECECF2"/>
      <stop offset="100%" stop-color="#A8A6B6"/>
    </linearGradient>
  </defs>
  <g fill="url(#vwel-wm-grad)">
    <!-- V -->
    <path class="vwel__wm-l" style="--i:0" d="M12 6H18.4L29.5 31.8L40.6 6H47L32.4 39H26.6L12 6Z"/>
    <!-- A -->
    <path class="vwel__wm-l" style="--i:1" d="M62.5 39L77.2 6H83L97.7 39H91.3L87.8 30.8H72.4L68.9 39H62.5ZM74.6 25.6H85.6L80.1 12.6L74.6 25.6Z"/>
    <!-- N -->
    <path class="vwel__wm-l" style="--i:2" d="M116 39V6H121.8L142.2 29.8V6H148V39H142.4L121.8 15V39H116Z"/>
    <!-- T -->
    <path class="vwel__wm-l" style="--i:3" d="M177.2 39V11.4H164.5V6H195.7V11.4H183V39H177.2Z"/>
    <!-- A -->
    <path class="vwel__wm-l" style="--i:4" d="M206.5 39L221.2 6H227L241.7 39H235.3L231.8 30.8H216.4L212.9 39H206.5ZM218.6 25.6H229.6L224.1 12.6L218.6 25.6Z"/>
    <!-- R -->
    <path class="vwel__wm-l" style="--i:5" d="M260 39V6H276.6C284.6 6 289.4 10.1 289.4 16.5C289.4 21.4 286.4 24.9 281.2 26.2L290.6 39H283.6L275 26.9H265.8V39H260ZM265.8 21.8H276.1C280.8 21.8 283.4 19.7 283.4 16.5C283.4 13.3 280.8 11.2 276.1 11.2H265.8V21.8Z"/>
    <!-- A -->
    <path class="vwel__wm-l" style="--i:6" d="M306.5 39L321.2 6H327L341.7 39H335.3L331.8 30.8H316.4L312.9 39H306.5ZM318.6 25.6H329.6L324.1 12.6L318.6 25.6Z"/>
  </g>
</svg>`;

function ensureStyles() {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = `
    .vwel {
      position: fixed;
      inset: 0;
      z-index: 900;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: space-between;
      padding: calc(env(safe-area-inset-top, 0px) + 32px) 22px calc(env(safe-area-inset-bottom, 0px) + 28px);
      background:
        radial-gradient(120% 55% at 50% -12%, rgba(255, 255, 255, 0.085) 0%, rgba(255, 255, 255, 0.025) 38%, rgba(7, 7, 10, 0) 72%),
        linear-gradient(180deg, #0b0b10 0%, #060609 55%, #040406 100%);
      color: #f5f5f7;
      font-family: 'Vantara Sans', system-ui, sans-serif;
      overflow-y: auto;
    }
    .vwel__hero {
      flex: 1 1 auto;
      width: 100%;
      max-width: 400px;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      text-align: center;
      padding-top: 12px;
      padding-bottom: 18px;
    }
    .vwel__mark {
      position: relative;
      width: 108px;
      height: 108px;
      border-radius: 26px;
      transform: translateY(56px) scale(1.18);
      transition:
        transform 760ms cubic-bezier(0.22, 1, 0.36, 1),
        box-shadow 700ms ease,
        border-color 700ms ease;
      box-shadow: 0 0 0 0 rgba(0, 0, 0, 0);
      border: 1px solid rgba(255, 255, 255, 0);
    }
    .vwel__mark img {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      object-fit: contain;
      border-radius: 25px;
      user-select: none;
      -webkit-user-drag: none;
    }
    /* المرحلة 1: الشعار المسطح الأبيض النقي */
    .vwel__mark-flat {
      padding: 16px;
      opacity: 0;
      transform: scale(0.92);
      filter: brightness(0) invert(1);
      transition: opacity 420ms ease, transform 520ms cubic-bezier(0.22, 1, 0.36, 1);
    }
    .vwel--flat .vwel__mark-flat {
      opacity: 1;
      transform: scale(1);
    }
    /* المرحلة 2: الشعار الموجود ذو التدرج والطيّة والظل الفخم */
    .vwel__mark-folded {
      opacity: 0;
      transform: scale(0.97);
      transition: opacity 580ms ease, transform 640ms cubic-bezier(0.22, 1, 0.36, 1);
    }
    .vwel--folded .vwel__mark {
      border-color: rgba(255, 255, 255, 0.13);
      box-shadow:
        0 26px 64px rgba(0, 0, 0, 0.78),
        0 6px 20px rgba(0, 0, 0, 0.55),
        inset 0 1px 0 rgba(255, 255, 255, 0.16);
    }
    .vwel--folded .vwel__mark-flat {
      opacity: 0;
      transform: scale(1.04);
    }
    .vwel--folded .vwel__mark-folded {
      opacity: 1;
      transform: scale(1);
    }
    /* المرحلة 3: التراجع والصعود للأعلى بسلاسة */
    .vwel--risen .vwel__mark {
      transform: translateY(0) scale(0.76);
    }

    /* المرحلة 4: كتابة VANTARA بالخط السينمائي الفخم */
    .vwel__brand-copy {
      margin-top: 6px;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 6px;
    }
    .vwel__eyebrow {
      margin: 0;
      font-size: 13.5px;
      font-weight: 560;
      color: rgba(245, 245, 247, 0.58);
      letter-spacing: 0.01em;
      opacity: 0;
      transform: translateY(8px);
      transition: opacity 420ms ease, transform 480ms cubic-bezier(0.22, 1, 0.36, 1);
    }
    .vwel--wordmark .vwel__eyebrow {
      opacity: 1;
      transform: none;
    }
    .vwel__wordmark-wrap {
      width: min(76vw, 248px);
      opacity: 0;
      transform: translateY(10px) scale(0.95);
      filter: blur(4px);
      transition:
        opacity 560ms cubic-bezier(0.22, 1, 0.36, 1),
        transform 680ms cubic-bezier(0.22, 1, 0.36, 1),
        filter 560ms ease;
    }
    .vwel--wordmark .vwel__wordmark-wrap {
      opacity: 1;
      transform: translateY(0) scale(1);
      filter: blur(0);
    }
    .vwel__wordmark-svg {
      display: block;
      width: 100%;
      height: auto;
      overflow: visible;
      filter: drop-shadow(0 6px 22px rgba(0, 0, 0, 0.55));
    }
    .vwel__wm-l {
      opacity: 0;
      transform: translateY(6px);
      transition:
        opacity 420ms ease calc(var(--i) * 42ms),
        transform 540ms cubic-bezier(0.22, 1, 0.36, 1) calc(var(--i) * 42ms);
    }
    .vwel--wordmark .vwel__wm-l {
      opacity: 1;
      transform: none;
    }

    /* المرحلة 5: منطقة الإجراءات السفلية (Thumb Zone) */
    .vwel__bottom {
      width: 100%;
      max-width: 400px;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 12px;
      padding-bottom: 4px;
    }
    .vwel__options {
      width: 100%;
      display: flex;
      flex-direction: column;
      gap: 12px;
    }
    .vwel__card {
      width: 100%;
      display: flex;
      align-items: center;
      gap: 14px;
      padding: 16px 16px;
      border-radius: 20px;
      border: 1px solid rgba(255, 255, 255, 0.11);
      background: rgba(255, 255, 255, 0.042);
      box-shadow:
        0 10px 30px rgba(0, 0, 0, 0.34),
        inset 0 1px 0 rgba(255, 255, 255, 0.06);
      color: #f5f5f7;
      font: inherit;
      text-align: start;
      cursor: pointer;
      opacity: 0;
      transform: translateY(14px);
      transition:
        opacity 420ms ease,
        transform 460ms cubic-bezier(0.22, 1, 0.36, 1),
        background 160ms ease,
        border-color 160ms ease;
    }
    .vwel__card--primary {
      background: linear-gradient(180deg, rgba(255, 255, 255, 0.095) 0%, rgba(255, 255, 255, 0.058) 100%);
      border-color: rgba(255, 255, 255, 0.22);
      box-shadow:
        0 14px 36px rgba(0, 0, 0, 0.45),
        inset 0 1px 0 rgba(255, 255, 255, 0.14);
    }
    .vwel--ready .vwel__card--primary {
      opacity: 1;
      transform: none;
      transition-delay: 40ms;
    }
    .vwel--ready .vwel__card--secondary {
      opacity: 1;
      transform: none;
      transition-delay: 130ms;
    }
    .vwel__card:hover {
      background: rgba(255, 255, 255, 0.11);
      border-color: rgba(255, 255, 255, 0.28);
    }
    .vwel__card:active { transform: scale(0.986); }

    .vwel__icon {
      flex: none;
      width: 44px;
      height: 44px;
      border-radius: 14px;
      display: grid;
      place-items: center;
      background: rgba(255, 255, 255, 0.07);
      border: 1px solid rgba(255, 255, 255, 0.1);
      color: #f5f5f7;
    }
    .vwel__card--primary .vwel__icon {
      background: rgba(255, 255, 255, 0.13);
      border-color: rgba(255, 255, 255, 0.2);
    }
    .vwel__card-body {
      flex: 1 1 auto;
      min-width: 0;
      display: flex;
      flex-direction: column;
      gap: 3px;
    }
    .vwel__card-head {
      display: flex;
      align-items: center;
      gap: 8px;
      font-size: 15.5px;
      font-weight: 700;
      letter-spacing: -0.01em;
    }
    .vwel__badge {
      font-size: 10.5px;
      font-weight: 700;
      padding: 2px 8px;
      border-radius: 999px;
      background: rgba(255, 255, 255, 0.14);
      border: 1px solid rgba(255, 255, 255, 0.22);
      color: #f5f5f7;
    }
    .vwel__card-sub {
      font-size: 12.5px;
      color: rgba(245, 245, 247, 0.58);
      line-height: 1.4;
    }
    .vwel__chev {
      flex: none;
      color: rgba(245, 245, 247, 0.4);
      display: grid;
      place-items: center;
      transition: transform 160ms ease, color 160ms ease;
    }
    .vwel__card:hover .vwel__chev {
      color: #f5f5f7;
      transform: translateX(-2px);
    }

    .vwel__restore {
      margin-top: 6px;
      border: 0;
      background: none;
      padding: 9px 16px;
      border-radius: 999px;
      display: inline-flex;
      align-items: center;
      gap: 7px;
      color: rgba(245, 245, 247, 0.54);
      font: inherit;
      font-size: 12.5px;
      font-weight: 600;
      cursor: pointer;
      opacity: 0;
      transition: opacity 420ms ease 220ms, color 160ms ease, background 160ms ease;
    }
    .vwel--ready .vwel__restore { opacity: 1; }
    .vwel__restore:hover {
      color: #f5f5f7;
      background: rgba(255, 255, 255, 0.06);
    }

    @media (min-width: 720px) {
      .vwel {
        justify-content: center;
        gap: 28px;
      }
      .vwel__hero {
        flex: 0 0 auto;
      }
    }
    @media (prefers-reduced-motion: reduce) {
      .vwel *, .vwel__wm-l {
        transition-duration: 1ms !important;
        transition-delay: 0ms !important;
        filter: none !important;
      }
      .vwel__mark { transform: translateY(0) scale(0.76) !important; }
      .vwel__mark-flat { opacity: 0 !important; }
      .vwel__mark-folded { opacity: 1 !important; }
      .vwel__eyebrow, .vwel__wordmark-wrap, .vwel__wm-l, .vwel__card, .vwel__restore {
        opacity: 1 !important;
        transform: none !important;
      }
    }
  `;
  document.head.append(style);
}

/**
 * ينشئ ويعيد عنصر شاشة الترحيب الرئيسية مع دالة تنظيف (`teardown`).
 */
export function screenWelcome({ onServer, onLocal, onRestore } = {}) {
  ensureStyles();

  const root = document.createElement('main');
  root.className = 'vwel';
  root.setAttribute('aria-label', 'مرحبًا بك في VANTARA');

  const hero = document.createElement('section');
  hero.className = 'vwel__hero';

  const mark = document.createElement('div');
  mark.className = 'vwel__mark';
  mark.setAttribute('aria-hidden', 'true');

  const flatImg = document.createElement('img');
  flatImg.className = 'vwel__mark-flat';
  flatImg.src = '/icons/logo-mark.png';
  flatImg.alt = '';

  const foldedImg = document.createElement('img');
  foldedImg.className = 'vwel__mark-folded';
  foldedImg.src = '/icons/icon-512.png';
  foldedImg.alt = 'VANTARA';
  mark.append(flatImg, foldedImg);

  const brandCopy = document.createElement('div');
  brandCopy.className = 'vwel__brand-copy';
  const eyebrow = document.createElement('p');
  eyebrow.className = 'vwel__eyebrow';
  eyebrow.textContent = 'مرحبًا بك في';
  const wordmarkWrap = document.createElement('div');
  wordmarkWrap.className = 'vwel__wordmark-wrap';
  wordmarkWrap.innerHTML = VANTARA_WORDMARK_SVG;
  brandCopy.append(eyebrow, wordmarkWrap);

  hero.append(mark, brandCopy);

  const bottom = document.createElement('section');
  bottom.className = 'vwel__bottom';

  const options = document.createElement('div');
  options.className = 'vwel__options';

  const makeCard = ({ primary, iconSvg, title, badge, subtitle, onClick }) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `vwel__card ${primary ? 'vwel__card--primary' : 'vwel__card--secondary'}`;

    const ic = document.createElement('span');
    ic.className = 'vwel__icon';
    ic.innerHTML = iconSvg;

    const body = document.createElement('span');
    body.className = 'vwel__card-body';

    const head = document.createElement('span');
    head.className = 'vwel__card-head';
    const titleSpan = document.createElement('span');
    titleSpan.textContent = title;
    head.append(titleSpan);
    if (badge) {
      const b = document.createElement('span');
      b.className = 'vwel__badge';
      b.textContent = badge;
      head.append(b);
    }

    const sub = document.createElement('span');
    sub.className = 'vwel__card-sub';
    sub.textContent = subtitle;
    body.append(head, sub);

    const chev = document.createElement('span');
    chev.className = 'vwel__chev';
    chev.innerHTML = CHEVRON_RTL_SVG;

    btn.append(ic, body, chev);
    btn.addEventListener('click', () => onClick?.());
    return btn;
  };

  const serverCard = makeCard({
    primary: true,
    iconSvg: SERVER_SVG,
    title: 'التسجيل بخادم',
    badge: 'مستحسن',
    subtitle: 'أنشئ خادمك أو انضم إلى خادم',
    onClick: onServer,
  });

  const localCard = makeCard({
    primary: false,
    iconSvg: LOCAL_SVG,
    title: 'محليًا',
    badge: null,
    subtitle: 'أسرع، أبسط',
    onClick: onLocal,
  });

  options.append(serverCard, localCard);
  bottom.append(options);

  if (typeof onRestore === 'function') {
    const restoreBtn = document.createElement('button');
    restoreBtn.type = 'button';
    restoreBtn.className = 'vwel__restore';
    restoreBtn.innerHTML = `${RESTORE_SVG}<span>استعادة نسخة احتياطية سابقة</span>`;
    restoreBtn.addEventListener('click', () => onRestore());
    bottom.append(restoreBtn);
  }

  root.append(hero, bottom);

  // التسلسل الحركي الخماسي: مسطح أبيض -> الظل والطيّة -> صعود بسلاسة -> خط VANTARA السينمائي -> البطاقات
  const timers = [];
  const reduced = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
  if (reduced) {
    root.classList.add('vwel--flat', 'vwel--folded', 'vwel--risen', 'vwel--wordmark', 'vwel--ready');
  } else {
    timers.push(setTimeout(() => root.classList.add('vwel--flat'), 40));
    timers.push(setTimeout(() => root.classList.add('vwel--folded'), 560));
    timers.push(setTimeout(() => root.classList.add('vwel--risen'), 1180));
    timers.push(setTimeout(() => root.classList.add('vwel--wordmark'), 1460));
    timers.push(setTimeout(() => root.classList.add('vwel--ready'), 1820));
  }

  root.teardown = () => {
    for (const id of timers) clearTimeout(id);
    root.remove();
  };

  return root;
}
