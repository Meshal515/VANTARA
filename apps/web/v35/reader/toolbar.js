// Extracted from reader.js (openSmartReader) by tools/agent/module-split.mjs factory.
// Closure inputs: stable = destructured once; live = read through $ctx getters so reassignments stay visible.
import { glyph } from '../icons.js';
import { READ_BACKGROUNDS } from '../../lib/tune/reading.js';

export function createReaderToolbar($ctx) {
  const { el, followScroll, following, readerTogetherSection, settings } = $ctx;
  // live: followAnchor, root

  // ───────────────────────── الشريط والإعدادات ─────────────────────────

  /** صفحتان معًا حين تكون الشاشة بالعرض وتتسع لهما. */
  const paintDouble = () => { $ctx.root.dataset.double = String(settings.mode === 'paged' && settings.double === true && innerWidth > innerHeight && innerWidth >= 700); };
  globalThis.addEventListener?.('resize', paintDouble);
  function applySettings() {
    $ctx.root.dataset.mode = settings.mode;
    $ctx.root.dataset.dir = settings.dir;
    paintDouble();
    $ctx.root.style.setProperty('--rd-w', settings.width === 'full' ? '100%' : `${settings.width}px`);
    $ctx.root.style.setProperty('--rd-bg', READ_BACKGROUNDS.find((b) => b.id === settings.bg)?.hex ?? '#000000');
    $ctx.volumeKeys?.set(settings.volume === true);
    $ctx.root.style.setProperty('--rd-dim', String(Math.round((1 - settings.dim / 100) * 100) / 100));
    if ($ctx.followAnchor && following()) followScroll($ctx.followAnchor.position, true, $ctx.followAnchor.at, $ctx.followAnchor.chapter);
    $ctx.root.dataset.fit = settings.fit;
    $ctx.root.style.setProperty('--rd-gap', `${settings.gap}px`);
    // اللمس: بلا تكبير، المتصفح لا يُكبّر الصفحة بإصبعين ولا بلمستين
    $ctx.root.dataset.pinch = String(settings.pinchZoom);
  }

  function setChrome(on) {
    readerTogetherSection().state.chrome = on;
    $ctx.root.classList.toggle('rd--chrome', on || readerTogetherSection().state.frameMode);
  }

  // ‹2› stateful statements in between stay in reader.js
  function sheetItem(icon, label, run, { pressed, trail } = {}) {
    const b = el('button', 'sheet-item');
    b.type = 'button';
    b.innerHTML = glyph(icon);
    b.append(el('span', null, label));
    if (trail) {
      const t = el('span', 'value', trail);
      t.style.cssText = 'margin-inline-start:auto;color:var(--text-3);font-size:var(--fs-meta)';
      b.append(t);
    }
    if (pressed !== undefined) {
      b.setAttribute('aria-pressed', String(pressed));
      if (pressed) b.insertAdjacentHTML('beforeend', `<span class="trail">${glyph('check', { size: 20 })}</span>`);
    }
    b.onclick = run;
    return b;
  }

  return { applySettings, setChrome, sheetItem, stopSettings: () => globalThis.removeEventListener?.('resize', paintDouble) };
}
