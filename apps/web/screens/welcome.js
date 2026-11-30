/**
 * VANTARA — شاشة الترحيب الرئيسية (Welcome Screen).
 *
 * تظهر فقط عند:
 * - التثبيت الجديد (لا توجد إقامة محفوظة).
 * - الخروج المتعمد من الخادم («الخروج من الخادم»).
 * - الرجوع من بوابة الحسابات المحلية أو الخوادم.
 * لا تظهر أبدًا للمستخدمين الحاليين المرتبطين بخادمهم بعد التحديث.
 *
 * التسلسل الحركي:
 * 1) ظهور الشعار المسطح (/icons/logo-mark.png).
 * 2) التحول إلى الشعار ذي الطيّة الداخلية (/icons/icon-512.png).
 * 3) ارتفاع الشعار وتصغيره.
 * 4) ظهور عبارة «مرحبًا بك في VANTARA».
 * 5) ظهور الخيارات بتتابع ناعم + إجراء استعادة البيانات بهدوء في الأسفل.
 */

const STYLE_ID = 'vantara-welcome-styles';

function ensureStyles() {
  if (typeof document === 'undefined' || document.getElementById(STYLE_ID)) return;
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
      justify-content: center;
      padding: calc(env(safe-area-inset-top, 0px) + 28px) 22px calc(env(safe-area-inset-bottom, 0px) + 24px);
      background: #060608;
      color: #f5f5f7;
      direction: rtl;
      font-family: 'Vantara Sans', system-ui, sans-serif;
      overflow: hidden;
    }
    .vwel__stage {
      width: 100%;
      max-width: 396px;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 18px;
    }
    .vwel__logo-wrap {
      position: relative;
      width: 104px;
      height: 104px;
      transform: translateY(52px) scale(1.16);
      transition: transform 620ms cubic-bezier(0.22, 1, 0.36, 1);
      will-change: transform;
    }
    .vwel--settled .vwel__logo-wrap {
      transform: translateY(0) scale(0.76);
    }
    .vwel__logo {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      object-fit: contain;
      border-radius: 24px;
      transition: opacity 420ms ease;
      will-change: opacity;
    }
    .vwel__logo--flat {
      opacity: 1;
      filter: brightness(0) invert(1);
    }
    .vwel__logo--folded { opacity: 0; }
    .vwel--morphed .vwel__logo--flat { opacity: 0; }
    .vwel--morphed .vwel__logo--folded { opacity: 1; }
    .vwel__title {
      margin: 0 0 6px;
      font-size: 24px;
      font-weight: 720;
      letter-spacing: -0.018em;
      color: #f5f5f7;
      text-align: center;
      opacity: 0;
      transform: translateY(10px);
      transition: opacity 360ms ease, transform 360ms cubic-bezier(0.22, 1, 0.36, 1);
    }
    .vwel--ready .vwel__title {
      opacity: 1;
      transform: none;
    }
    .vwel__options {
      width: 100%;
      display: flex;
      flex-direction: column;
      gap: 11px;
    }
    .vwel__card {
      width: 100%;
      display: flex;
      flex-direction: column;
      align-items: flex-start;
      gap: 5px;
      padding: 17px 19px;
      border-radius: 18px;
      border: 1px solid rgba(255, 255, 255, 0.1);
      background: rgba(255, 255, 255, 0.035);
      color: #f5f5f7;
      font: inherit;
      text-align: start;
      cursor: pointer;
      opacity: 0;
      transform: translateY(12px);
      transition: opacity 380ms ease, transform 380ms cubic-bezier(0.22, 1, 0.36, 1), background 160ms ease, border-color 160ms ease;
    }
    .vwel--ready .vwel__card--primary {
      opacity: 1;
      transform: none;
      transition-delay: 80ms;
    }
    .vwel--ready .vwel__card--secondary {
      opacity: 1;
      transform: none;
      transition-delay: 160ms;
    }
    .vwel__card:hover {
      background: rgba(255, 255, 255, 0.065);
      border-color: rgba(255, 255, 255, 0.2);
    }
    .vwel__card:active { transform: scale(0.988); }
    .vwel__card--primary {
      border-color: rgba(255, 255, 255, 0.26);
      background: rgba(255, 255, 255, 0.075);
    }
    .vwel__card-head {
      width: 100%;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      font-size: 16px;
      font-weight: 680;
    }
    .vwel__badge {
      font-size: 11px;
      font-weight: 700;
      padding: 3px 9px;
      border-radius: 999px;
      background: #f5f5f7;
      color: #060608;
    }
    .vwel__card-sub {
      font-size: 13px;
      color: rgba(245, 245, 247, 0.6);
      line-height: 1.45;
    }
    .vwel__restore {
      margin-top: 8px;
      border: 0;
      background: none;
      padding: 8px 14px;
      border-radius: 999px;
      color: rgba(245, 245, 247, 0.5);
      font: inherit;
      font-size: 12.5px;
      font-weight: 600;
      cursor: pointer;
      opacity: 0;
      transition: opacity 380ms ease 240ms, color 160ms ease, background 160ms ease;
    }
    .vwel--ready .vwel__restore { opacity: 1; }
    .vwel__restore:hover {
      color: #f5f5f7;
      background: rgba(255, 255, 255, 0.05);
    }
    @media (prefers-reduced-motion: reduce) {
      .vwel__logo-wrap, .vwel__logo, .vwel__title, .vwel__card, .vwel__restore {
        transition: none !important;
      }
    }
  `;
  document.head.appendChild(style);
}

export function screenWelcome({ onServer, onLocal, onRestore = null } = {}) {
  ensureStyles();
  const wrap = document.createElement('main');
  wrap.className = 'vwel';
  wrap.setAttribute('aria-label', 'مرحبًا بك في VANTARA');

  const stage = document.createElement('section');
  stage.className = 'vwel__stage';

  const logoWrap = document.createElement('div');
  logoWrap.className = 'vwel__logo-wrap';

  const flatLogo = document.createElement('img');
  flatLogo.className = 'vwel__logo vwel__logo--flat';
  flatLogo.src = '/icons/logo-mark.png';
  flatLogo.alt = 'VANTARA';

  const foldedLogo = document.createElement('img');
  foldedLogo.className = 'vwel__logo vwel__logo--folded';
  foldedLogo.src = '/icons/icon-512.png';
  foldedLogo.alt = 'VANTARA';

  logoWrap.append(flatLogo, foldedLogo);

  const title = document.createElement('h1');
  title.className = 'vwel__title';
  title.textContent = 'مرحبًا بك في VANTARA';

  const options = document.createElement('div');
  options.className = 'vwel__options';

  const serverBtn = document.createElement('button');
  serverBtn.type = 'button';
  serverBtn.className = 'vwel__card vwel__card--primary';
  serverBtn.dataset.choice = 'server';
  const serverHead = document.createElement('div');
  serverHead.className = 'vwel__card-head';
  serverHead.append(document.createTextNode('التسجيل بخادم — مستحسن'));
  const badge = document.createElement('span');
  badge.className = 'vwel__badge';
  badge.textContent = 'مستحسن';
  serverHead.replaceChildren(document.createTextNode('التسجيل بخادم'), badge);
  const serverSub = document.createElement('div');
  serverSub.className = 'vwel__card-sub';
  serverSub.textContent = 'أنشئ خادمك أو انضم إلى خادم';
  serverBtn.append(serverHead, serverSub);
  serverBtn.addEventListener('click', () => onServer?.());

  const localBtn = document.createElement('button');
  localBtn.type = 'button';
  localBtn.className = 'vwel__card vwel__card--secondary';
  localBtn.dataset.choice = 'local';
  const localHead = document.createElement('div');
  localHead.className = 'vwel__card-head';
  localHead.textContent = 'محليًا';
  const localSub = document.createElement('div');
  localSub.className = 'vwel__card-sub';
  localSub.textContent = 'أسرع، أبسط';
  localBtn.append(localHead, localSub);
  localBtn.addEventListener('click', () => onLocal?.());

  options.append(serverBtn, localBtn);
  stage.append(logoWrap, title, options);

  if (onRestore) {
    const restoreBtn = document.createElement('button');
    restoreBtn.type = 'button';
    restoreBtn.className = 'vwel__restore';
    restoreBtn.textContent = 'استعادة نسخة احتياطية سابقة';
    restoreBtn.addEventListener('click', () => onRestore());
    stage.append(restoreBtn);
  }

  wrap.append(stage);

  const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const timers = [];
  if (reduced) {
    wrap.classList.add('vwel--morphed', 'vwel--settled', 'vwel--ready');
  } else {
    timers.push(setTimeout(() => wrap.classList.add('vwel--morphed'), 220));
    timers.push(setTimeout(() => wrap.classList.add('vwel--settled'), 540));
    timers.push(setTimeout(() => wrap.classList.add('vwel--ready'), 820));
  }

  wrap.teardown = () => {
    for (const t of timers) clearTimeout(t);
  };
  return wrap;
}
