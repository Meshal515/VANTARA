// أزرار نافذة ويندوز داخل فانتارا (اختيار المالك، 1 يناير 2027: «أعتمد بلا حافة… وما تغطي على أي شيء»).
// النافذة نفسها في apps/desktop/window-frame.cjs. كل شاشة تفسح لها الركن بـ--win-pad (wide.css «نافذة بلا حافة»).
import { glyph } from '../v35/icons.js';
const ICON = { close: 'close', maximize: 'windowMax', restore: 'windowRestore', minimize: 'minus' };
const NAMES = { close: 'إغلاق', maximize: 'تكبير', restore: 'استعادة الحجم', minimize: 'تصغير' };

/** الأزرار الثلاثة: الإغلاق في الركن، ثم التكبير، ثم التصغير. `act(action)` ينفّذ. */
export function windowButtons(doc, act) {
  const box = doc.createElement('div'), buttons = {}; box.className = 'win-buttons'; box.dir = 'ltr';
  for (const action of ['close', 'maximize', 'minimize']) {
    const b = buttons[action] = doc.createElement('button');
    b.type = 'button'; b.className = `win-button win-button--${action}`; b.dataset.window = action; b.innerHTML = glyph(ICON[action]); b.title = NAMES[action]; b.setAttribute('aria-label', NAMES[action]);
    b.onclick = (e) => { e.stopPropagation(); act(action); };
    box.append(b);
  }
  const show = (maximized) => { const now = maximized ? 'restore' : 'maximize', b = buttons.maximize; if (b.dataset.look === now) return; b.dataset.look = now; b.innerHTML = glyph(ICON[now]); b.title = NAMES[now]; b.setAttribute('aria-label', NAMES[now]); };
  return { box, show };
}

export function mountWindowBar({ bridge, doc = globalThis.document }) {
  if (bridge?.ownFrame !== true || !doc?.body || typeof bridge.windowControl !== 'function' || doc.querySelector('.win-bar')) return null;
  const root = doc.documentElement, grip = doc.createElement('div'), ask = (action) => Promise.resolve(bridge.windowControl({ action })).catch(() => null);
  const { box, show } = windowButtons(doc, (action) => void ask(action));
  const paint = (state) => { if (!state) return; show(state.maximized === true); root.classList.toggle('win-full', state.fullscreen === true); };
  // المقبض أول ما في الصفحة: ما يُضغط بعده يستثني نفسه منه (app-region)
  grip.className = 'win-grip'; grip.setAttribute('aria-hidden', 'true'); box.classList.add('win-bar');
  root.classList.add('win-own'); doc.body.prepend(grip); doc.body.append(box);
  bridge.onEvent?.((event) => { if (event?.type === 'window/state') paint(event); });
  void ask('state').then(paint);
  return box;
}
