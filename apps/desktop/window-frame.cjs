'use strict';
/**
 * نافذة فانتارا بلا حافة ويندوز (اختيار المالك، 1 يناير 2027): الصورة تبدأ من أعلى النافذة، والأزرار الثلاثة في الواجهة نفسها
 * (desktop/window-bar.js). ويندوز يبقى صاحب النافذة: التكبير من الحواف، واللصق بالجوانب، والظل، كلها كما كانت.
 */
const frameOptions = (platform = process.platform) => (platform === 'win32' ? { titleBarStyle: 'hidden' } : {});
/** معامل للواجهة: لا تُرسم أزرار فوق نافذة لها شريطها. */
const frameArguments = (platform = process.platform) => (platform === 'win32' ? ['--vantara-frame=own'] : []);

function createWindowControl({ window, screen, publish = () => {}, every = 8, timers = globalThis }) {
  const state = () => ({ maximized: window.isMaximized(), fullscreen: window.isFullScreen() });
  // الحدث نفسه هو الحالة الجديدة: النافذة داخل «دخل ملء الشاشة» ما زالت تقول القديمة على ويندوز (fullscreen.cjs)
  const NEWS = { maximize: { maximized: true }, unmaximize: { maximized: false }, 'enter-full-screen': { fullscreen: true }, 'leave-full-screen': { fullscreen: false } };
  for (const [name, news] of Object.entries(NEWS)) window.on?.(name, () => publish({ type: 'window/state', ...state(), ...news }));
  let drag = null;
  const stop = () => { if (drag) { timers.clearInterval(drag); drag = null; } };
  // أثناء الفيديو تغطي طبقة أدواته النافذة، فلا يصل السحب إلى ويندوز: تُنقل بالمؤشر نفسه حتى يُرفع
  const start = () => {
    stop();
    if (window.isFullScreen()) return;
    let grip = null; const from = screen.getCursorScreenPoint();
    drag = timers.setInterval(() => {
      if (window.isDestroyed?.()) return stop();
      const at = screen.getCursorScreenPoint();
      if (!grip) {
        if (Math.hypot(at.x - from.x, at.y - from.y) < 4) return;
        const was = window.getBounds(), share = (from.x - was.x) / was.width;
        // نافذة مكبّرة تعود إلى مقاسها تحت المؤشر، كما يفعل ويندوز
        if (window.isMaximized()) { window.unmaximize(); const now = window.getBounds(); grip = { x: Math.round(now.width * share), y: from.y - was.y }; } else grip = { x: from.x - was.x, y: from.y - was.y };
      }
      window.setPosition(at.x - grip.x, at.y - grip.y);
    }, every);
  };
  const actions = {
    state, minimize: () => window.minimize(), maximize: () => (window.isMaximized() ? window.unmaximize() : window.maximize()),
    close: () => window.close(), 'drag-start': start, 'drag-end': stop,
  };
  return ({ action } = {}) => {
    if (!Object.hasOwn(actions, action)) throw new Error('أمر النافذة غير معروف');
    return actions[action]() ?? state();
  };
}

module.exports = { frameOptions, frameArguments, createWindowControl };
